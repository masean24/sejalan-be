import type { Context } from 'hono';
import { GalatAplikasi } from '../kontrak/umum.js';

export interface AturanBatas {
  maksimal: number;
  jendelaMs: number;
}

/**
 * Website membuka ulang rencana setiap 4 detik dan portal vendor setiap 5 detik, dan banyak orang bisa
 * memakai satu jaringan Wi-Fi. Batas per alamat karena itu jauh lebih longgar daripada per pengguna.
 */
export const BATAS_PERMINTAAN = {
  per_alamat: { maksimal: 1_200, jendelaMs: 60_000 },
  per_pengguna: { maksimal: 300, jendelaMs: 60_000 },
  kode_salah: { maksimal: 30, jendelaMs: 10 * 60_000 },
} as const satisfies Record<string, AturanBatas>;

export type DaftarBatasPermintaan = Record<keyof typeof BATAS_PERMINTAAN, AturanBatas>;

const MAKS_KUNCI_TERSIMPAN = 10_000;

/**
 * Penghitung permintaan di memori proses. Di Vercel setiap proses punya hitungannya sendiri, jadi ini
 * penahan banjir permintaan, bukan pengganti kuota harian yang tersimpan di basis data.
 */
export class PenghitungPermintaan {
  private readonly catatan = new Map<string, { jumlah: number; habisPada: number }>();

  constructor(private readonly aturan: AturanBatas) {}

  private ambil(kunci: string): { jumlah: number; habisPada: number } | undefined {
    const catatan = this.catatan.get(kunci);
    if (catatan && catatan.habisPada <= Date.now()) {
      this.catatan.delete(kunci);
      return undefined;
    }
    return catatan;
  }

  private rapikan(): void {
    if (this.catatan.size < MAKS_KUNCI_TERSIMPAN) return;
    const sekarang = Date.now();
    for (const [kunci, { habisPada }] of this.catatan) {
      if (habisPada <= sekarang) this.catatan.delete(kunci);
    }
    // Semua masih berlaku: buang yang paling lama dicatat supaya memori tidak terus tumbuh
    for (const kunci of this.catatan.keys()) {
      if (this.catatan.size < MAKS_KUNCI_TERSIMPAN) break;
      this.catatan.delete(kunci);
    }
  }

  tambah(kunci: string): void {
    const catatan = this.ambil(kunci);
    if (catatan) {
      catatan.jumlah += 1;
      return;
    }
    this.rapikan();
    this.catatan.set(kunci, { jumlah: 1, habisPada: Date.now() + this.aturan.jendelaMs });
  }

  /** Detik sampai boleh mencoba lagi, atau 0 bila batasnya belum tercapai. */
  detikMenunggu(kunci: string): number {
    const catatan = this.ambil(kunci);
    if (!catatan || catatan.jumlah < this.aturan.maksimal) return 0;
    return Math.max(1, Math.ceil((catatan.habisPada - Date.now()) / 1000));
  }
}

function ambilIpPertama(nilai: string | undefined): string | undefined {
  const pertama = nilai?.split(',')[0]?.trim();
  return pertama && pertama.length > 0 ? pertama : undefined;
}

/** Alamat pengirim. Vercel mengisi x-real-ip/x-vercel-forwarded-for sendiri; proxy mandiri memakai PERCAYA_PROXY=1. */
export function alamatPengirim(c: Context): string {
  const lingkungan = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
  const alamatLangsung = lingkungan?.incoming?.socket?.remoteAddress;
  const diVercel = process.env.VERCEL === '1';
  if (diVercel) {
    const alamatVercel =
      c.req.header('x-real-ip')?.trim() ||
      ambilIpPertama(c.req.header('x-vercel-forwarded-for'));
    return alamatVercel ?? 'tidak-dikenal';
  }
  if (process.env.PERCAYA_PROXY === '1') {
    const alamatProxy =
      ambilIpPertama(c.req.header('x-forwarded-for')) ?? c.req.header('x-real-ip')?.trim();
    return alamatProxy || alamatLangsung || 'tidak-dikenal';
  }
  return alamatLangsung ?? 'tidak-dikenal';
}

export function pastikanBelumLewatBatas(
  c: Context,
  penghitung: PenghitungPermintaan,
  kunci: string,
  pesan = 'Terlalu banyak permintaan. Tunggu sebentar, lalu coba lagi.',
): void {
  const detik = penghitung.detikMenunggu(kunci);
  if (detik === 0) return;
  c.header('Retry-After', String(detik));
  throw new GalatAplikasi('BATAS_PEMAKAIAN', pesan, 429);
}

/** Membuka sesuatu dengan kode rahasia. Hanya kode salah yang dihitung, jadi pemakaian biasa tidak terganggu. */
export async function denganBatasTebakan<T>(
  c: Context,
  penghitung: PenghitungPermintaan,
  buka: () => Promise<T>,
): Promise<T> {
  const alamat = alamatPengirim(c);
  pastikanBelumLewatBatas(
    c,
    penghitung,
    alamat,
    'Terlalu banyak kode yang salah. Tunggu beberapa menit, lalu coba lagi.',
  );
  try {
    return await buka();
  } catch (galat) {
    const kodeSalah =
      galat instanceof GalatAplikasi && (galat.statusHttp === 401 || galat.statusHttp === 404);
    if (kodeSalah) penghitung.tambah(alamat);
    throw galat;
  }
}
