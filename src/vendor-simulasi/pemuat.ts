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

let cacheTemplat: TemplatBalasanVendor[] | null = null;

function cariDirektoriTemplat(): string {
  const kandidatCwd = resolve(process.cwd(), 'data/balasan-vendor');
  if (existsSync(kandidatCwd)) return kandidatCwd;
  return fileURLToPath(new URL('../../data/balasan-vendor', import.meta.url));
}

export function muatSemuaTemplatBalasan(
  direktori = cariDirektoriTemplat(),
): TemplatBalasanVendor[] {
  if (cacheTemplat) return cacheTemplat;
  const berkas = readdirSync(direktori)
    .filter((nama) => nama.endsWith('.json'))
    .sort();

  cacheTemplat = berkas.map((nama) => {
    const mentah = readFileSync(join(direktori, nama), 'utf8');
    return JSON.parse(mentah) as TemplatBalasanVendor;
  });
  return cacheTemplat;
}

export function resetCacheTemplatUntukUji(): void {
  cacheTemplat = null;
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
