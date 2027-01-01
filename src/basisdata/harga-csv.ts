import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KategoriVendor, StatusData } from '../kontrak/umum.js';

export interface BarisHarga {
  kategori: KategoriVendor;
  kota_kab: string;
  nama_item: string;
  harga_min: number;
  harga_maks: number;
  satuan: string;
  sumber_url: string;
  diambil_pada: string;
  status: StatusData;
  catatan: string;
}

/** Harga terverifikasi berasal dari halaman yang ditautkan. Nama vendor dan harga perkiraan tidak, jadi judul tautannya harus mengatakannya. */
export function judulSumberHarga(
  harga: Pick<BarisHarga, 'kota_kab' | 'kategori' | 'nama_item' | 'status'>,
): string {
  return harga.status === 'terverifikasi'
    ? `${harga.nama_item} (${harga.kota_kab})`
    : `${harga.kota_kab} — Acuan ${harga.kategori} (rujukan umum, harga adalah perkiraan)`;
}

let cacheHarga: BarisHarga[] | null = null;

export function resetCacheHarga(): void {
  cacheHarga = null;
}

function cariJalurCsvHarga(): string {
  const kandidatCwd = resolve(process.cwd(), 'data/harga/harga.csv');
  if (existsSync(kandidatCwd)) return kandidatCwd;
  return fileURLToPath(new URL('../../data/harga/harga.csv', import.meta.url));
}

export function bacaCsvHarga(jalurBerkas?: string): BarisHarga[] {
  if (jalurBerkas === undefined && cacheHarga) {
    return cacheHarga;
  }
  const jalurBawaan = jalurBerkas === undefined ? cariJalurCsvHarga() : undefined;
  const target = jalurBerkas ?? jalurBawaan!;
  const isi = readFileSync(target, 'utf8');
  const baris = isi
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (baris.length < 2) return [];

  const hasil: BarisHarga[] = [];
  for (let idx = 1; idx < baris.length; idx++) {
    const barisSekarang = baris[idx];
    if (!barisSekarang) continue;
    const kolom = barisSekarang.split(',');
    if (kolom.length < 10) {
      throw new Error(`Baris CSV ke-${idx + 1} tidak memiliki 10 kolom.`);
    }
    const [
      kategori,
      kota_kab,
      nama_item,
      hargaMinStr,
      hargaMaksStr,
      satuan,
      sumber_url,
      diambil_pada,
      status,
      ...sisaCatatan
    ] = kolom;

    const harga_min = Number(hargaMinStr);
    const harga_maks = Number(hargaMaksStr);
    if (
      !Number.isSafeInteger(harga_min) ||
      !Number.isSafeInteger(harga_maks) ||
      harga_maks < harga_min
    ) {
      throw new Error(`Rentang harga tidak valid pada baris CSV ke-${idx + 1}.`);
    }

    hasil.push({
      kategori: kategori as KategoriVendor,
      kota_kab: kota_kab ?? '',
      nama_item: nama_item ?? '',
      harga_min,
      harga_maks,
      satuan: satuan ?? '',
      sumber_url: sumber_url ?? '',
      diambil_pada: diambil_pada ?? '',
      status: status as StatusData,
      catatan: sisaCatatan.join(','),
    });
  }
  if (jalurBerkas === undefined) {
    cacheHarga = hasil;
  }
  return hasil;
}
