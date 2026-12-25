import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Tenggat bersama untuk semua panggilan AI dalam satu permintaan. Vercel memutus permintaan pada detik
 * ke-60, jadi AI berhenti lebih awal supaya jawaban cadangan masih sempat disusun dan disimpan.
 */
export const TENGGAT_AI_MS = 45_000;

/** Sisa waktu di bawah ini tidak cukup untuk satu jawaban AI. */
const SISA_WAKTU_MINIMAL_MS = 1_000;

const tenggatPermintaan = new AsyncLocalStorage<number>();

export function denganTenggatAi<T>(jalankan: () => T, lamaMs = TENGGAT_AI_MS): T {
  return tenggatPermintaan.run(Date.now() + lamaMs, jalankan);
}

/** Memakai tenggat permintaan yang sedang berjalan, atau membuat yang baru bila dipanggil di luar permintaan. */
export function pastikanAdaTenggatAi<T>(jalankan: () => T): T {
  return tenggatPermintaan.getStore() === undefined ? denganTenggatAi(jalankan) : jalankan();
}

/** Batas waktu satu panggilan: batasnya sendiri atau sisa waktu permintaan, mana yang lebih pendek. */
export function batasWaktuPanggilan(batasMs: number, label: string): number {
  const tenggat = tenggatPermintaan.getStore();
  if (tenggat === undefined) return batasMs;
  const sisaMs = tenggat - Date.now();
  if (sisaMs < SISA_WAKTU_MINIMAL_MS) {
    throw new Error(`${label} dilewati karena waktu AI untuk permintaan ini sudah habis.`);
  }
  return Math.min(batasMs, sisaMs);
}

export function denganBatasWaktu<T>(janji: Promise<T>, batasMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const pengatur = setTimeout(() => {
      reject(new Error(`${label} melewati batas waktu ${batasMs}ms.`));
    }, batasMs);

    janji
      .then((hasil) => {
        clearTimeout(pengatur);
        resolve(hasil);
      })
      .catch((err) => {
        clearTimeout(pengatur);
        reject(err);
      });
  });
}
