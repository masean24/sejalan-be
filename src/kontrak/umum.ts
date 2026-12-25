import { z } from 'zod';

export const STATUS_RENCANA = [
  'DRAF',
  'MENUNGGU_BATAS',
  'MENYUSUN_PESAN',
  'MENUNGGU_IZIN_KIRIM',
  'MENUNGGU_BALASAN',
  'MEMERIKSA_BIAYA',
  'MENUNGGU_KUNCI',
  'TERKUNCI',
] as const;

export type StatusRencana = (typeof STATUS_RENCANA)[number];

export const PERAN_PIHAK = ['calon_a', 'calon_b', 'keluarga'] as const;
export type PeranPihak = (typeof PERAN_PIHAK)[number];

export const JENIS_KPR = [
  'biasa',
  'subsidi',
  'cash_keras',
  'cash_bertahap',
] as const;
export type JenisKpr = (typeof JENIS_KPR)[number];

export const KONDISI_RUMAH = [
  'baru_developer',
  'rumah_jadi',
  'rumah_second',
  'indent',
] as const;
export type KondisiRumah = (typeof KONDISI_RUMAH)[number];

export const KATEGORI_VENDOR = [
  'gedung',
  'katering',
  'wo',
  'dekorasi',
  'dokumentasi',
  'rias',
  'lain',
] as const;
export type KategoriVendor = (typeof KATEGORI_VENDOR)[number];

export const STATUS_DATA = [
  'terverifikasi',
  'perkiraan',
  'contoh',
  'perlu_dicek',
] as const;
export type StatusData = (typeof STATUS_DATA)[number];

export const OBJEK_SETUJU = [
  'batas_pesta',
  'pesan_vendor',
  'rencana_akhir',
] as const;
export type ObjekSetuju = (typeof OBJEK_SETUJU)[number];

export const KEPUTUSAN = ['setuju', 'ubah', 'tolak'] as const;
export type Keputusan = (typeof KEPUTUSAN)[number];

export const STATUS_PESAN = ['draf', 'terkirim', 'ditolak'] as const;
export type StatusPesan = (typeof STATUS_PESAN)[number];

export const SALURAN_PESAN = ['simulasi', 'portal_vendor', 'email_resend'] as const;
export type SaluranPesan = (typeof SALURAN_PESAN)[number];

export const ARAH_PESAN = ['keluar', 'masuk'] as const;
export type ArahPesan = (typeof ARAH_PESAN)[number];

export const KODE_GALAT = [
  'STATUS_TIDAK_SAH',
  'VERSI_BERUBAH',
  'BELUM_DISETUJUI',
  'SUDAH_TERKIRIM',
  'BATAS_SUSUN_ULANG',
  'BATAS_PEMAKAIAN',
  'DATA_TIDAK_VALID',
  'TIDAK_DITEMUKAN',
  'TIDAK_BERWENANG',
  'KESALAHAN_SERVER',
] as const;
export type KodeGalat = (typeof KODE_GALAT)[number];

export const PERPINDAHAN_STATUS_SAH: Record<StatusRencana, readonly StatusRencana[]> = {
  DRAF: ['MENUNGGU_BATAS'],
  MENUNGGU_BATAS: ['MENYUSUN_PESAN', 'DRAF'],
  MENYUSUN_PESAN: ['MENUNGGU_IZIN_KIRIM'],
  MENUNGGU_IZIN_KIRIM: ['MENUNGGU_BALASAN', 'MENYUSUN_PESAN'],
  MENUNGGU_BALASAN: ['MEMERIKSA_BIAYA', 'MENUNGGU_IZIN_KIRIM'],
  MEMERIKSA_BIAYA: ['MENUNGGU_KUNCI', 'MENUNGGU_BATAS', 'MENUNGGU_IZIN_KIRIM'],
  MENUNGGU_KUNCI: ['TERKUNCI', 'MEMERIKSA_BIAYA', 'MENUNGGU_IZIN_KIRIM'],
  TERKUNCI: ['DRAF'],
};

export function bolehPindahStatus(dari: StatusRencana, ke: StatusRencana): boolean {
  return PERPINDAHAN_STATUS_SAH[dari].includes(ke);
}

export class GalatAplikasi extends Error {
  public readonly kode: KodeGalat;
  public readonly statusHttp: number;
  public readonly detail?: unknown;

  constructor(
    kode: KodeGalat,
    pesan: string,
    statusHttp = 400,
    detail?: unknown,
  ) {
    super(pesan);
    this.name = 'GalatAplikasi';
    this.kode = kode;
    this.statusHttp = statusHttp;
    this.detail = detail;
  }
}

export const statusRencanaSchema = z.enum(STATUS_RENCANA);
export const peranPihakSchema = z.enum(PERAN_PIHAK);
export const jenisKprSchema = z.enum(JENIS_KPR);

/** Tenor 40 tahun hanya untuk KPR subsidi (Kepmen PKP No. 1722/KPTS/M/2026). */
export const TENOR_MAKS_SUBSIDI_TAHUN = 40;
export const TENOR_MAKS_KPR_BIASA_TAHUN = 30;
export const PESAN_TENOR_KPR_BIASA = `Tenor KPR biasa paling lama ${TENOR_MAKS_KPR_BIASA_TAHUN} tahun. Tenor sampai ${TENOR_MAKS_SUBSIDI_TAHUN} tahun hanya untuk KPR subsidi.`;

export function tenorMelewatiBatasKprBiasa(jenis: JenisKpr, tenorTahun: number): boolean {
  return jenis === 'biasa' && tenorTahun > TENOR_MAKS_KPR_BIASA_TAHUN;
}

export const kondisiRumahSchema = z.enum(KONDISI_RUMAH);
export const kategoriVendorSchema = z.enum(KATEGORI_VENDOR);
export const statusDataSchema = z.enum(STATUS_DATA);
export const objekSetujuSchema = z.enum(OBJEK_SETUJU);
export const keputusanSchema = z.enum(KEPUTUSAN);
export const statusPesanSchema = z.enum(STATUS_PESAN);
export const saluranPesanSchema = z.enum(SALURAN_PESAN);

/** Semua angka uang adalah bilangan bulat rupiah tidak negatif. */
export const rupiahSchema = z
  .number()
  .int('Nominal uang harus berupa bilangan bulat rupiah.')
  .min(0, 'Nominal uang tidak boleh negatif.');

/** Persentase dan bunga disimpan dalam basis poin (7% = 700, 100% = 10000). */
export const basisPoinSchema = z
  .number()
  .int('Persentase harus berupa bilangan bulat basis poin.')
  .min(0, 'Persentase tidak boleh negatif.')
  .max(100_000, 'Persentase basis poin terlalu besar.');

export const uuidSchema = z.string().uuid('Format pengenal (UUID) tidak valid.');

export const WILAYAH_JABODETABEK = [
  'DKI Jakarta',
  'Kota Bogor',
  'Kab. Bogor',
  'Kota Depok',
  'Kota Tangerang',
  'Kab. Tangerang',
  'Kota Tangerang Selatan',
  'Kota Bekasi',
  'Kab. Bekasi',
] as const;

export function formatRupiah(nominal: number): string {
  const negatif = nominal < 0;
  const absolut = Math.abs(Math.round(nominal));
  const terformat = absolut.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return negatif ? `-Rp${terformat}` : `Rp${terformat}`;
}
