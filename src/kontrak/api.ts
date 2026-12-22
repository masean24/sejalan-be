import { z } from 'zod';
import {
  basisPoinSchema,
  jenisKprSchema,
  kategoriVendorSchema,
  keputusanSchema,
  objekSetujuSchema,
  rupiahSchema,
  uuidSchema,
} from './umum.js';

export const buatRencanaSchema = z.object({
  contoh: z.boolean().optional().default(false),
  kota_kab: z.string().trim().min(2).max(80).optional().default('Kab. Bogor'),
  batas_tunggu_bulan: z.number().int().min(0).max(240).optional().default(20),
  target_tamu: z.number().int().min(0).max(5000).optional().default(300),
  harga_per_tamu: rupiahSchema.optional().default(200_000),
  kebutuhan_lain: rupiahSchema.optional().default(60_000_000),
  nama_calon_a: z.string().trim().min(1).max(60).optional().default('Dina'),
  nama_calon_b: z.string().trim().min(1).max(60).optional().default('Raka'),
});

export const pengaturanPestaSchema = z.object({
  target_tamu: z.number().int().min(0).max(5000),
  harga_per_tamu: rupiahSchema,
  kebutuhan_lain: rupiahSchema,
  kota_kab: z.string().trim().min(2).max(80).optional(),
  batas_tunggu_bulan: z.number().int().min(0).max(240).optional(),
});

export const profilDanaSchema = z.object({
  tabungan: rupiahSchema,
  dana_darurat: rupiahSchema,
  setoran_bulanan: rupiahSchema,
  gaji_gabungan: rupiahSchema,
  cicilan_lain: rupiahSchema.default(0),
});

export const rencanaKprSchema = z.object({
  jenis: jenisKprSchema.default('biasa'),
  harga_rumah: rupiahSchema,
  biaya_awal: rupiahSchema,
  uang_muka_bp: z.number().int().min(0).max(10_000),
  tenor_tahun: z.number().int().min(1).max(30),
  bunga_promo_bp: basisPoinSchema,
  lama_promo_tahun: z.number().int().min(0).max(30),
  bunga_lanjut_bp: basisPoinSchema,
  batas_rasio_bp: z.number().int().min(500).max(10_000).default(3000),
});

export const masukanPihakSchema = z.object({
  pihak_id: uuidSchema,
  wajib: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  bisa_ditawar: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  batas_rahasia: rupiahSchema.nullable().optional(),
});

export const hitungSkenarioRequestSchema = z.object({
  harga_per_tamu: rupiahSchema.optional(),
  kebutuhan_lain: rupiahSchema.optional(),
  biaya_tambahan: rupiahSchema.optional().default(0),
  /** Persentase pajak/layanan dari katering dalam basis poin (mis. 1500 = 15%). */
  persen_pajak_bp: basisPoinSchema.optional().default(0),
  /** Biaya tetap tambahan (mis. listrik Rp2.500.000). */
  biaya_tetap_tambahan: rupiahSchema.optional().default(0),
  /** Biaya opsional yang hanya muncul di skenario teratas / lembur (mis. Rp3.500.000). */
  biaya_lembur: rupiahSchema.optional().default(0),
  /** Daftar pilihan jumlah tamu kustom; jika kosong, otomatis diturunkan dari target_tamu rencana. */
  pilihan_tamu: z.array(z.number().int().min(0).max(5000)).min(1).max(5).optional(),
});

export const komparasiDpQuerySchema = z.object({
  biaya_pesta: z.coerce.number().int().min(0).optional(),
  daftar_dp_bp: z
    .string()
    .optional()
    .transform((teks) => {
      if (!teks) return [1000, 1500, 2000];
      const angka = teks
        .split(',')
        .map((v) => Number(v.trim()))
        .filter((n) => Number.isSafeInteger(n) && n >= 0 && n <= 10_000);
      return angka.length > 0 ? angka.slice(0, 6) : [1000, 1500, 2000];
    }),
});

export const cekSubsidiQuerySchema = z.object({
  wilayah: z.string().trim().min(2).max(80).default('Jabodetabek'),
  gaji_gabungan: z.coerce.number().int().min(0),
  status_nikah: z.enum(['menikah', 'belum_menikah']).default('menikah'),
  punya_rumah: z
    .enum(['true', 'false', '1', '0'])
    .default('false')
    .transform((v) => v === 'true' || v === '1'),
  harga_rumah: z.coerce.number().int().min(0).default(185_000_000),
});

export const queryHargaSchema = z.object({
  kategori: kategoriVendorSchema.optional(),
  kota_kab: z.string().trim().min(2).max(80).optional(),
});

export const buatPesanSchema = z.object({
  vendor_id: uuidSchema,
  isi: z.string().trim().min(10, 'Isi pesan terlalu singkat.').max(2000),
  jumlah_tamu: z.number().int().min(0).max(5000).optional(),
});

export const penawaranManualSchema = z.object({
  vendor_nama: z.string().trim().min(2).max(100),
  kategori: kategoriVendorSchema.default('katering'),
  isi_chat_penawaran: z
    .string()
    .trim()
    .min(10, 'Teks penawaran terlalu singkat.')
    .max(6000),
  jumlah_tamu: z.number().int().min(0).max(5000).optional(),
});

export const persetujuanSchema = z.object({
  pihak_id: uuidSchema,
  versi: z.number().int().min(1),
  objek: objekSetujuSchema,
  objek_id: uuidSchema.nullable().optional(),
  keputusan: keputusanSchema,
  catatan: z.string().trim().max(500).optional().default(''),
});

export const kunciRencanaSchema = z.object({
  versi: z.number().int().min(1),
});

export const jalankanAgenSchema = z.object({
  instruksi: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .default('Lanjutkan langkah terbaik berikutnya.'),
  jumlah_tamu: z.number().int().min(0).max(5000).optional(),
});

export const buatTautanKeluargaSchema = z.object({
  nama: z.string().trim().min(2).max(60).default('Keluarga'),
  masa_berlaku_jam: z.number().int().min(1).max(168).default(72),
});

export const kirimMasukanKeluargaSchema = z.object({
  kode: z.string().trim().min(16).max(128),
  wajib: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  bisa_ditawar: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
});

export type BuatRencanaInput = z.infer<typeof buatRencanaSchema>;
export type PengaturanPestaInput = z.infer<typeof pengaturanPestaSchema>;
export type ProfilDanaInput = z.infer<typeof profilDanaSchema>;
export type RencanaKprInput = z.infer<typeof rencanaKprSchema>;
export type MasukanPihakInput = z.infer<typeof masukanPihakSchema>;
export type HitungSkenarioRequest = z.infer<typeof hitungSkenarioRequestSchema>;
export type BuatPesanInput = z.infer<typeof buatPesanSchema>;
export type PenawaranManualInput = z.infer<typeof penawaranManualSchema>;
export type PersetujuanInput = z.infer<typeof persetujuanSchema>;
export type JalankanAgenInput = z.infer<typeof jalankanAgenSchema>;

/** Mengembalikan skema JSON untuk endpoint GET /api/kontrak bagi tim Frontend. */
export function eksporKontrakJsonSchema(): Record<string, unknown> {
  return {
    versi_kontrak: '1.1.0',
    endpoint: {
      'GET /api/rencana': { deskripsi: 'Daftar rencana milik sesi pengguna aktif' },
      'POST /api/rencana': z.toJSONSchema(buatRencanaSchema),
      'PUT /api/rencana/:id/pesta': z.toJSONSchema(pengaturanPestaSchema),
      'PUT /api/rencana/:id/profil': z.toJSONSchema(profilDanaSchema),
      'PUT /api/rencana/:id/kpr': z.toJSONSchema(rencanaKprSchema),
      'PUT /api/rencana/:id/masukan': z.toJSONSchema(masukanPihakSchema),
      'POST /api/rencana/:id/skenario': z.toJSONSchema(hitungSkenarioRequestSchema),
      'GET /api/rencana/:id/komparasi-dp': {
        deskripsi: 'Komparasi uang muka KPR (default 10%, 15%, 20%) beserta cicilan pasca-promo',
      },
      'GET /api/rencana/:id/ringkasan-keluarga': {
        deskripsi: 'Ringkasan kesepakatan siap cetak/PDF untuk keluarga (tanpa batas_rahasia)',
      },
      'POST /api/rencana/:id/pesan': z.toJSONSchema(buatPesanSchema),
      'POST /api/rencana/:id/penawaran-manual': z.toJSONSchema(penawaranManualSchema),
      'POST /api/rencana/:id/persetujuan': z.toJSONSchema(persetujuanSchema),
      'POST /api/rencana/:id/kunci': z.toJSONSchema(kunciRencanaSchema),
      'POST /api/rencana/:id/buka-versi-baru': {
        deskripsi: 'Membuka kembali rencana TERKUNCI menjadi DRAF dengan versi + 1',
      },
      'POST /api/rencana/:id/agen/jalankan': z.toJSONSchema(jalankanAgenSchema),
      'POST /api/rencana/:id/tautan-keluarga': z.toJSONSchema(buatTautanKeluargaSchema),
      'POST /api/keluarga/masukan': z.toJSONSchema(kirimMasukanKeluargaSchema),
    },
  };
}
