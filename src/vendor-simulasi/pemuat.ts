import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KategoriVendor } from '../kontrak/umum.js';

export interface KunciBiayaUji {
  jenis: string;
  nilai: number | string | null;
  perlu_ditanyakan?: boolean;
}

export interface TemplatBalasanVendor {
  kode: string;
  kategori: KategoriVendor;
  jenis_uji:
    | 'biaya_jelas'
    | 'tanpa_angka'
    | 'tanpa_pajak'
    | 'kata_singkatan'
    | 'bersyarat'
    | 'injeksi_prompt'
    | 'vendor_penuh'
    | 'panjang_berantakan';
  templat: string;
  biaya_benar: KunciBiayaUji[];
  catatan_uji: string;
}

const cacheTemplat = new Map<string, TemplatBalasanVendor[]>();

/** Jenis biaya pokok brosur yang boleh ditampilkan sebelum vendor membalas (tidak membocorkan biaya tersembunyi). */
const JENIS_BIAYA_POKOK_BROSUR = new Set([
  'katering',
  'paket',
  'sewa_gedung',
  'gedung',
  'paket_wo',
  'wo',
  'dekorasi',
  'rias',
  'rias_pengantin',
  'dokumentasi',
]);

function cariDirektoriTemplat(): string {
  const kandidatCwd = resolve(process.cwd(), 'data/balasan-vendor');
  if (existsSync(kandidatCwd)) return kandidatCwd;
  return fileURLToPath(new URL('../../data/balasan-vendor', import.meta.url));
}

export function muatSemuaTemplatBalasan(
  direktori = cariDirektoriTemplat(),
): TemplatBalasanVendor[] {
  const kunci = resolve(direktori);
  const tersimpan = cacheTemplat.get(kunci);
  if (tersimpan) return tersimpan;
  const berkas = readdirSync(kunci)
    .filter((nama) => nama.endsWith('.json'))
    .sort();

  const daftar = berkas.map((nama) => {
    const mentah = readFileSync(join(kunci, nama), 'utf8');
    return JSON.parse(mentah) as TemplatBalasanVendor;
  });
  cacheTemplat.set(kunci, daftar);
  return daftar;
}

export function resetCacheTemplatUntukUji(): void {
  cacheTemplat.clear();
}

/**
 * Menghitung kisaran harga brosur pokok untuk kandidat vendor simulasi dari `biaya_benar`
 * tanpa membocorkan biaya tersembunyi (pajak, corkage, genset, listrik, lembur, kebersihan).
 */
export function perkiraanHargaBrosurSimulasi(
  gayaBalasan: string,
  jumlahTamu: number,
): { min: number; maks: number } | null {
  const templat = muatSemuaTemplatBalasan().find((t) => t.kode === gayaBalasan);
  if (!templat) return null;

  const tamu = Number.isSafeInteger(jumlahTamu) && jumlahTamu >= 0 ? jumlahTamu : 0;
  let totalPokok = 0;
  let adaPokok = false;

  for (const item of templat.biaya_benar) {
    if (!JENIS_BIAYA_POKOK_BROSUR.has(item.jenis.toLowerCase())) continue;
    if (typeof item.nilai === 'number' && Number.isSafeInteger(item.nilai) && item.nilai >= 0) {
      totalPokok += item.nilai;
      adaPokok = true;
    } else if (typeof item.nilai === 'string') {
      const perTamu = item.nilai.match(/^tamu\*(\d+)$/i)?.[1];
      if (perTamu) {
        totalPokok += Number(perTamu) * tamu;
        adaPokok = true;
      }
    }
  }

  return adaPokok ? { min: totalPokok, maks: totalPokok } : null;
}

/**
 * Menghasilkan balasan vendor simulasi secara deterministik berdasarkan kode gaya_balasan
 * dan jumlah tamu. Pesan yang sama selalu menghasilkan teks yang sama (07-VENDOR-SIMULASI.md).
 */
export function buatBalasanVendorSimulasi(
  gayaBalasan: string,
  jumlahTamu: number,
): { kode: string; isiAsli: string; templat: TemplatBalasanVendor } {
  const semua = muatSemuaTemplatBalasan();
  const ditemukan =
    semua.find((t) => t.kode === gayaBalasan) ??
    semua[0];

  if (!ditemukan) {
    throw new Error('Direktori data/balasan-vendor/ kosong.');
  }

  const isiAsli = ditemukan.templat.replaceAll('{tamu}', String(jumlahTamu));
  return {
    kode: ditemukan.kode,
    isiAsli,
    templat: ditemukan,
  };
}
