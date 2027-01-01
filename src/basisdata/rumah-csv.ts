import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JenisKpr, KondisiRumah, StatusData } from '../kontrak/umum.js';

export interface ItemKatalogRumah {
  kota_kab: string;
  kecamatan_contoh: string;
  tipe_rumah: string;
  luas_bangunan_m2: number;
  luas_tanah_m2: number;
  kamar_tidur: number;
  kamar_mandi: number;
  kondisi: KondisiRumah;
  harga_min: number;
  harga_maks: number;
  estimasi_biaya_awal_bp: number;
  estimasi_renovasi_min: number;
  cocok_skema: JenisKpr[];
  status: StatusData;
  sumber_url: string;
  diambil_pada: string;
  catatan: string;
}

export interface FilterKatalogRumah {
  kota_kab?: string;
  kondisi?: KondisiRumah;
  tipe_rumah?: string;
  harga_min?: number;
  harga_maks?: number;
  skema?: JenisKpr;
  kamar_tidur_min?: number;
}

/** Harga berstatus perkiraan tidak berasal dari halaman yang ditautkan, jadi judul tautannya tidak boleh mengklaim begitu. */
export function judulSumberRumah(
  rumah: Pick<ItemKatalogRumah, 'kota_kab' | 'tipe_rumah' | 'status'>,
): string {
  return rumah.status === 'terverifikasi'
    ? `${rumah.kota_kab} — Tipe ${rumah.tipe_rumah}`
    : 'Acuan tren harga rumah Bank Indonesia (harga katalog adalah perkiraan)';
}

let cacheKatalog: ItemKatalogRumah[] | null = null;

function cariJalurCsvRumah(): string {
  const kandidatCwd = resolve(process.cwd(), 'data/rumah/katalog-rumah.csv');
  if (existsSync(kandidatCwd)) return kandidatCwd;
  return fileURLToPath(new URL('../../data/rumah/katalog-rumah.csv', import.meta.url));
}

export function bacaKatalogRumah(jalurBerkas?: string): ItemKatalogRumah[] {
  if (jalurBerkas === undefined && cacheKatalog) {
    return cacheKatalog;
  }
  const target = jalurBerkas ?? cariJalurCsvRumah();
  const isi = readFileSync(target, 'utf8');
  const baris = isi
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (baris.length < 2) return [];

  const hasil: ItemKatalogRumah[] = [];
  for (let i = 1; i < baris.length; i++) {
    const barisIni = baris[i];
    if (!barisIni) continue;
    const kolom = barisIni.split(',');
    if (kolom.length < 15) {
      throw new Error(`Baris katalog rumah ke-${i + 1} tidak memiliki minimal 15 kolom.`);
    }
    const punyaKolomSumber = kolom.length >= 17;
    const [
      kota_kab,
      kecamatan_contoh,
      tipe_rumah,
      lbStr,
      ltStr,
      ktStr,
      kmStr,
      kondisi,
      hargaMinStr,
      hargaMaksStr,
      biayaAwalBpStr,
      renovMinStr,
      skemaStr,
      status,
    ] = kolom;

    const sumber_url = punyaKolomSumber
      ? (kolom[14] ?? 'https://sikumbang.tapera.go.id/')
      : 'https://sikumbang.tapera.go.id/';
    const diambil_pada = punyaKolomSumber ? (kolom[15] ?? '2026-12-23') : '2026-12-23';
    const sisaCatatan = punyaKolomSumber ? kolom.slice(16) : kolom.slice(14);

    hasil.push({
      kota_kab: kota_kab ?? '',
      kecamatan_contoh: kecamatan_contoh ?? '',
      tipe_rumah: tipe_rumah ?? '',
      luas_bangunan_m2: Number(lbStr),
      luas_tanah_m2: Number(ltStr),
      kamar_tidur: Number(ktStr),
      kamar_mandi: Number(kmStr),
      kondisi: kondisi as KondisiRumah,
      harga_min: Number(hargaMinStr),
      harga_maks: Number(hargaMaksStr),
      estimasi_biaya_awal_bp: Number(biayaAwalBpStr),
      estimasi_renovasi_min: Number(renovMinStr),
      cocok_skema: (skemaStr ?? 'biasa')
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean) as JenisKpr[],
      status: status as StatusData,
      sumber_url,
      diambil_pada,
      catatan: sisaCatatan.join(','),
    });
  }

  if (jalurBerkas === undefined) {
    cacheKatalog = hasil;
  }
  return hasil;
}

export function cariKatalogRumah(filter: FilterKatalogRumah = {}) {
  const semua = bacaKatalogRumah();
  const kotaNorm = filter.kota_kab?.trim().toLowerCase();
  const tipeNorm = filter.tipe_rumah?.trim().toLowerCase();

  const daftar = semua.filter((item) => {
    if (kotaNorm && !item.kota_kab.toLowerCase().includes(kotaNorm)) {
      return false;
    }
    if (filter.kondisi && item.kondisi !== filter.kondisi) {
      return false;
    }
    if (tipeNorm && !item.tipe_rumah.toLowerCase().includes(tipeNorm)) {
      return false;
    }
    if (filter.harga_maks !== undefined && item.harga_min > filter.harga_maks) {
      return false;
    }
    if (filter.harga_min !== undefined && item.harga_maks < filter.harga_min) {
      return false;
    }
    if (filter.skema && !item.cocok_skema.includes(filter.skema)) {
      return false;
    }
    if (
      filter.kamar_tidur_min !== undefined &&
      item.kamar_tidur < filter.kamar_tidur_min
    ) {
      return false;
    }
    return true;
  });

  const daftarHargaMin = daftar.map((d) => d.harga_min);
  const daftarHargaMaks = daftar.map((d) => d.harga_maks);

  return {
    status_ketersediaan: daftar.length > 0 ? 'tersedia' : 'belum_ada_data',
    jumlah: daftar.length,
    ringkasan_rentang:
      daftar.length > 0
        ? {
            harga_terendah: Math.min(...daftarHargaMin),
            harga_tertinggi: Math.max(...daftarHargaMaks),
            daftar_kota_tersedia: [...new Set(daftar.map((d) => d.kota_kab))],
            daftar_tipe_tersedia: [...new Set(daftar.map((d) => d.tipe_rumah))],
          }
        : null,
    daftar,
  };
}
