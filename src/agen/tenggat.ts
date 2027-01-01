import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Tenggat bersama untuk semua panggilan AI dalam satu permintaan. Vercel memutus permintaan pada detik
 * ke-60, jadi AI berhenti lebih awal supaya jawaban cadangan masih sempat disusun dan disimpan.
 */
export const TENGGAT_AI_MS = 45_000;

/** Sisa waktu di bawah ini tidak cukup untuk satu jawaban AI. */
const SISA_WAKTU_MINIMAL_MS = 1_000;

/** Jeda singkat per instance hangat saat penyedia mengalami timeout/5xx/429 agar tidak mengulang kegagalan. */
export const COOLDOWN_PENYEDIA_MS = 30_000;

export type PenyediaLlmJarakJauh = 'agnes' | 'gemini';

interface KonteksTenggatAi {
  tenggatMs: number;
  signal?: AbortSignal;
  penyediaGagal: Set<PenyediaLlmJarakJauh>;
}

interface CatatanCooldownPenyedia {
  dicatatPada: number;
  sampai: number;
}

const tenggatPermintaan = new AsyncLocalStorage<KonteksTenggatAi>();
const cooldownPenyedia = new Map<PenyediaLlmJarakJauh, CatatanCooldownPenyedia>();

export function denganTenggatAi<T>(
  jalankan: () => T,
  lamaMs = TENGGAT_AI_MS,
  signal?: AbortSignal,
): T {
  return tenggatPermintaan.run(
    {
      tenggatMs: Date.now() + lamaMs,
      signal,
      penyediaGagal: new Set(),
    },
    jalankan,
  );
}

/** Memakai tenggat permintaan yang sedang berjalan, atau membuat yang baru bila dipanggil di luar permintaan. */
export function pastikanAdaTenggatAi<T>(jalankan: () => T): T {
  return tenggatPermintaan.getStore() === undefined ? denganTenggatAi(jalankan) : jalankan();
}

/** Mengembalikan AbortSignal klien/permintaan yang sedang aktif (mis. saat koneksi SSE ditutup). */
export function sinyalTenggatAktif(): AbortSignal | undefined {
  return tenggatPermintaan.getStore()?.signal;
}

/** Menandai penyedia sedang bermasalah di permintaan aktif dan jeda singkat instance hangat. */
export function tandaiPenyediaGagal(
  penyedia: PenyediaLlmJarakJauh,
  lamaCooldownMs = COOLDOWN_PENYEDIA_MS,
): void {
  const konteks = tenggatPermintaan.getStore();
  if (konteks) {
    konteks.penyediaGagal.add(penyedia);
  }
  const sekarang = Date.now();
  cooldownPenyedia.set(penyedia, {
    dicatatPada: sekarang,
    sampai: sekarang + lamaCooldownMs,
  });
}

/** Benar bila penyedia gagal di permintaan ini atau masih dalam masa jeda singkat akibat gangguan jaringan/5xx/429. */
export function apakahPenyediaSedangGagal(penyedia: PenyediaLlmJarakJauh): boolean {
  const konteks = tenggatPermintaan.getStore();
  if (konteks?.penyediaGagal.has(penyedia)) {
    return true;
  }
  const jeda = cooldownPenyedia.get(penyedia);
  if (!jeda) return false;
  const sekarang = Date.now();
  // Bila jam melompat mundur (mis. setelah fake timers di pengujian) atau jeda sudah habis, bersihkan otomatis
  if (sekarang < jeda.dicatatPada || sekarang >= jeda.sampai) {
    cooldownPenyedia.delete(penyedia);
    return false;
  }
  return true;
}

/** Mengosongkan status jeda penyedia agar antar kasus uji tidak saling memengaruhi. */
export function resetStatusPenyediaUntukUji(): void {
  cooldownPenyedia.clear();
  tenggatPermintaan.getStore()?.penyediaGagal.clear();
}

/**
 * Membedakan galat gangguan penyedia (jaringan, timeout, 429, 5xx) dari galat logika/format keluaran
 * atau pembatalan klien, sehingga jeda circuit breaker tidak terpicu oleh masukan/jawaban buruk.
 */
export function adalahGalatGangguanPenyedia(err: unknown): boolean {
  if (sinyalTenggatAktif()?.aborted) return false;
  if (!err || typeof err !== 'object') return false;

  const status = (err as { status?: unknown; statusCode?: unknown }).status ??
    (err as { statusCode?: unknown }).statusCode;
  if (typeof status === 'number' && (status === 429 || status >= 500)) {
    return true;
  }

  const nama = err instanceof Error ? err.name : '';
  if (
    nama === 'TimeoutError' ||
    nama === 'APIConnectionError' ||
    nama === 'APIConnectionTimeoutError' ||
    nama === 'RateLimitError' ||
    nama === 'InternalServerError'
  ) {
    return true;
  }

  const pesan = err instanceof Error ? err.message : String(err);
  if (/waktu AI untuk permintaan ini sudah habis|dibatalkan/i.test(pesan)) {
    return false;
  }
  return /melewati batas waktu|timed?\s*out|etimedout|econnreset|econnrefused|enotfound|fetch failed|network|socket hang up|rate limit|too many requests|service unavailable|overloaded|bad gateway|gateway timeout|\b(?:429|500|502|503|504)\b/i.test(
    pesan,
  );
}

/** Batas waktu satu panggilan: batasnya sendiri atau sisa waktu permintaan, mana yang lebih pendek. */
export function batasWaktuPanggilan(batasMs: number, label: string): number {
  const konteks = tenggatPermintaan.getStore();
  if (!konteks) return batasMs;
  if (konteks.signal?.aborted) {
    throw new Error(`${label} dibatalkan karena koneksi klien terputus.`);
  }
  const sisaMs = konteks.tenggatMs - Date.now();
  if (sisaMs < SISA_WAKTU_MINIMAL_MS) {
    throw new Error(`${label} dilewati karena waktu AI untuk permintaan ini sudah habis.`);
  }
  return Math.min(batasMs, sisaMs);
}

export function denganBatasWaktu<T>(
  janji: Promise<T>,
  batasMs: number,
  label: string,
  signal?: AbortSignal,
): Promise<T> {
  const sinyalAktif = signal ?? tenggatPermintaan.getStore()?.signal;
  if (sinyalAktif?.aborted) {
    janji.catch(() => {});
    return Promise.reject(new Error(`${label} dibatalkan karena koneksi klien terputus.`));
  }

  return new Promise<T>((resolve, reject) => {
    let selesai = false;
    const bersihkan = () => {
      clearTimeout(pengatur);
      sinyalAktif?.removeEventListener('abort', saatDibatalkan);
    };
    const saatDibatalkan = () => {
      if (selesai) return;
      selesai = true;
      bersihkan();
      reject(new Error(`${label} dibatalkan karena koneksi klien terputus.`));
    };
    const pengatur = setTimeout(() => {
      if (selesai) return;
      selesai = true;
      bersihkan();
      reject(new Error(`${label} melewati batas waktu ${batasMs}ms.`));
    }, batasMs);

    sinyalAktif?.addEventListener('abort', saatDibatalkan, { once: true });

    janji
      .then((hasil) => {
        if (selesai) return;
        selesai = true;
        bersihkan();
        resolve(hasil);
      })
      .catch((err) => {
        if (selesai) return;
        selesai = true;
        bersihkan();
        reject(err);
      });
  });
}
