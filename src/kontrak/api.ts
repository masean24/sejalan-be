import { z } from 'zod';
import {
  basisPoinSchema,
  jenisKprSchema,
  kategoriVendorSchema,
  keputusanSchema,
  kondisiRumahSchema,
  objekSetujuSchema,
  rupiahSchema,
  PESAN_TENOR_KPR_BIASA,
  saluranPesanSchema,
  TENOR_MAKS_SUBSIDI_TAHUN,
  tenorMelewatiBatasKprBiasa,
  uuidSchema,
} from './umum.js';

export const buatRencanaSchema = z.object({
  contoh: z.boolean().optional().default(false),
  kota_kab: z.string().trim().min(2).max(80).optional().default('Kab. Bogor'),
  batas_tunggu_bulan: z.number().int().min(0).max(240).optional().default(20),
  target_tamu: z.number().int().min(0).max(5000).optional().default(300),
  harga_per_tamu: rupiahSchema.optional().default(200_000),
  biaya_gedung: rupiahSchema.optional(),
  kebutuhan_lain: rupiahSchema.optional().default(60_000_000),
  nama_calon_a: z.string().trim().min(1).max(60).optional().default('Perempuan'),
  nama_calon_b: z.string().trim().min(1).max(60).optional().default('Laki-Laki'),
});

export const pengaturanPestaSchema = z.object({
  target_tamu: z.number().int().min(0).max(5000),
  harga_per_tamu: rupiahSchema,
  biaya_gedung: rupiahSchema.optional(),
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
  kondisi_rumah: kondisiRumahSchema.optional().default('baru_developer'),
  tipe_rumah: z.string().trim().min(2).max(60).optional().default('45/72'),
  harga_rumah: rupiahSchema,
  biaya_awal: rupiahSchema,
  biaya_renovasi: rupiahSchema.optional().default(0),
  uang_muka_bp: z.number().int().min(0).max(10_000).default(2000),
  tenor_tahun: z.number().int().min(1).max(TENOR_MAKS_SUBSIDI_TAHUN).default(20),
  tenor_bulan: z.number().int().min(1).max(360).nullable().optional().default(null),
  bunga_promo_bp: basisPoinSchema.default(700),
  lama_promo_tahun: z.number().int().min(0).max(30).default(3),
  bunga_lanjut_bp: basisPoinSchema.default(1100),
  batas_rasio_bp: z.number().int().min(500).max(10_000).default(3000),
}).refine((kpr) => !tenorMelewatiBatasKprBiasa(kpr.jenis, kpr.tenor_tahun), {
  path: ['tenor_tahun'],
  message: PESAN_TENOR_KPR_BIASA,
});

export const queryKatalogRumahSchema = z.object({
  kota_kab: z.string().trim().min(2).max(80).optional(),
  kondisi: kondisiRumahSchema.optional(),
  tipe_rumah: z.string().trim().min(2).max(60).optional(),
  harga_min: z.coerce.number().int().min(0).optional(),
  harga_maks: z.coerce.number().int().min(0).optional(),
  skema: jenisKprSchema.optional(),
  kamar_tidur_min: z.coerce.number().int().min(1).max(10).optional(),
});

export const queryReferensiPasarSchema = z.object({
  kueri: z.string().trim().min(3, 'Kueri pencarian terlalu singkat.').max(200),
  topik: z
    .enum(['rumah', 'vendor_pesta', 'bunga_kpr', 'umum'])
    .optional()
    .default('umum'),
  wilayah: z.string().trim().min(2).max(80).optional(),
});

export const komparasiSkemaRumahQuerySchema = z.object({
  biaya_pesta: z.coerce.number().int().min(0).optional(),
  tenor_cash_bertahap_bulan: z.coerce.number().int().min(6).max(120).optional(),
});

export const tanyaAgenSchema = z.object({
  pertanyaan: z.string().trim().min(3, 'Pertanyaan terlalu singkat.').max(1500),
  sebagai_pihak_id: uuidSchema.nullable().optional(),
  nada_negosiasi: z
    .enum(['sopan_tegas', 'hemat_maksimal', 'minta_rincian'])
    .optional()
    .default('sopan_tegas'),
});

export const masukanPihakSchema = z.object({
  pihak_id: uuidSchema,
  wajib: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  bisa_ditawar: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  batas_rahasia: rupiahSchema.nullable().optional(),
});

export const hitungSkenarioRequestSchema = z.object({
  harga_per_tamu: rupiahSchema.optional(),
  biaya_gedung: rupiahSchema.optional(),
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

export const queryOpsiVendorSchema = z.object({
  kategori: kategoriVendorSchema.optional(),
  jumlah_tamu: z.coerce.number().int().min(0).max(5000).optional(),
  kota_kab: z.string().trim().min(2).max(80).optional(),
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
  vendor_id: uuidSchema.nullable().optional(),
  vendor_nama_bebas: z.string().trim().min(2).max(100).optional(),
  email_tujuan: z.string().trim().email('Format email vendor tidak valid.').optional(),
  saluran: saluranPesanSchema.optional().default('simulasi'),
  isi: z.string().trim().min(10, 'Isi pesan terlalu singkat.').max(2000),
  jumlah_tamu: z.number().int().min(0).max(5000).optional(),
});

/** Penerima selalu diambil dari draf yang disetujui. Isian di sini hanya dicocokkan, dan ditolak bila berbeda. */
export const kirimPesanOpsiSchema = z.object({
  saluran: saluranPesanSchema.optional(),
  email_tujuan: z.string().trim().email('Format email vendor tidak valid.').optional(),
  vendor_nama_bebas: z.string().trim().min(2).max(100).optional(),
});

export const buatPesanNegoSchema = z.object({
  penawaran_id: uuidSchema.optional(),
  nada: z
    .enum(['sopan_tegas', 'hemat_maksimal', 'minta_rincian'])
    .optional()
    .default('sopan_tegas'),
  catatan_tambahan: z.string().trim().max(400).optional(),
  /** Kosong berarti portal vendor, atau simulasi untuk vendor yang ditanyai bersama. */
  saluran: saluranPesanSchema.optional(),
  email_tujuan: z.string().trim().email('Format email vendor tidak valid.').optional(),
});

/** Vendor ditunjuk lewat pesan permintaan penawarannya, dari daftar di perbandingan vendor. */
export const pilihVendorSchema = z.object({
  pesan_id: uuidSchema,
  versi: z.number().int().min(1),
});

export const gabungPasanganSchema = z.object({
  kode: z.string().trim().min(8).max(128),
  nama_baru: z.string().trim().min(1).max(60).optional(),
});

export const portalBalasVendorSchema = z.object({
  kode: z.string().trim().min(8).max(128),
  vendor_nama: z.string().trim().min(2).max(100).default('Vendor Katering'),
  kategori: kategoriVendorSchema.default('katering'),
  isi_balasan: z.string().trim().min(5, 'Isi balasan terlalu singkat.').max(6000),
});

export const webhookEmailVendorSchema = z.object({
  rencana_id: uuidSchema.optional(),
  from: z.string().trim().min(3).max(200),
  to: z.union([z.string(), z.array(z.string())]).optional(),
  subject: z.string().trim().max(300).optional().default(''),
  text: z.string().trim().min(5).max(10_000),
  kategori: kategoriVendorSchema.optional().default('katering'),
});

/** Amplop webhook Resend, apa pun jenis peristiwanya. */
export const peristiwaResendSchema = z.object({ type: z.string().min(1), data: z.unknown().optional() });

/** Data peristiwa `email.received` dari Resend. Isi emailnya tidak ikut dan diambil terpisah. */
export const emailMasukResendSchema = z.object({
  email_id: z.string().trim().regex(/^[A-Za-z0-9_-]{8,100}$/, 'Nomor email tidak valid.'),
  from: z.string().trim().min(3).max(320),
  to: z.union([z.string(), z.array(z.string())]).optional(),
  subject: z.string().trim().max(1000).nullish().transform((s) => (s ?? '').slice(0, 300)),
  message_id: z.string().trim().min(3).max(500).nullish(),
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

export const persetujuanSchema = z
  .object({
    pihak_id: uuidSchema,
    versi: z.number().int().min(1),
    objek: objekSetujuSchema,
    objek_id: uuidSchema.nullable().optional(),
    /** Memutuskan semua pesan di satu kelompok vendor sekaligus. Dicatat untuk tiap pesannya. */
    kelompok_id: uuidSchema.optional(),
    keputusan: keputusanSchema,
    catatan: z.string().trim().max(500).optional().default(''),
  })
  .refine((p) => p.kelompok_id === undefined || (p.objek === 'pesan_vendor' && !p.objek_id), {
    message: 'kelompok_id hanya untuk pesan vendor, dan tidak dipakai bersama objek_id.',
    path: ['kelompok_id'],
  });

export const kunciRencanaSchema = z.object({
  versi: z.number().int().min(1),
});

export const jalankanAgenSchema = z
  .object({
    instruksi: z
      .string()
      .trim()
      .max(1000)
      .optional()
      .default('Lanjutkan langkah terbaik berikutnya.'),
    jumlah_tamu: z.number().int().min(0).max(5000).optional(),
    /** Banyaknya katering simulasi yang ditanyai sekaligus saat menyusun pesan. Hanya untuk rencana contoh. */
    jumlah_vendor: z.number().int().min(1).max(3).optional(),
    /** Daftar ID vendor simulasi yang dipilih manusia sebelum agen menyusun draf pesan. */
    vendor_ids: z.array(uuidSchema).min(1).max(3).optional(),
    /** Vendor pilihan manual (mis. dari acuan pasar atau vendor sungguhan di Mode Nyata). */
    vendor_pilihan: z
      .object({
        vendor_nama: z.string().trim().min(2).max(100),
        kategori: kategoriVendorSchema.optional().default('katering'),
        saluran: saluranPesanSchema.optional(),
        email_tujuan: z.string().trim().email('Format email vendor tidak valid.').optional(),
      })
      .optional(),
  })
  .refine((v) => !(v.vendor_ids && v.vendor_pilihan), {
    message: 'Pilih salah satu: vendor_ids atau vendor_pilihan.',
    path: ['vendor_ids'],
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
export type PilihVendorInput = z.infer<typeof pilihVendorSchema>;
export type PersetujuanInput = z.infer<typeof persetujuanSchema>;
export type JalankanAgenInput = z.infer<typeof jalankanAgenSchema>;
export type TanyaAgenInput = z.infer<typeof tanyaAgenSchema>;
export type QueryKatalogRumahInput = z.infer<typeof queryKatalogRumahSchema>;
export type QueryOpsiVendorInput = z.infer<typeof queryOpsiVendorSchema>;

/** Mengembalikan skema JSON untuk endpoint GET /api/kontrak bagi tim Frontend. */
export function eksporKontrakJsonSchema(): Record<string, unknown> {
  return {
    versi_kontrak: '2.4.0',
    endpoint: {
      'GET /api/kesehatan': { deskripsi: 'Publik: keadaan server, basis data, dan email' },
      'GET /api/kontrak': { deskripsi: 'Publik: daftar endpoint ini' },
      'GET /api/rencana': { deskripsi: 'Daftar rencana milik sesi pengguna aktif (calon_a maupun calon_b)' },
      'POST /api/rencana': z.toJSONSchema(buatRencanaSchema),
      'GET /api/rencana/:id': {
        deskripsi:
          'Rencana lengkap sesuai yang boleh dilihat pengguna. `?sebagai=<pihak_id>` untuk melihat sebagai salah satu calon di rencana contoh',
      },
      'DELETE /api/rencana/:id': {
        deskripsi: 'Hapus rencana beserta seluruh isinya. Hanya untuk pembuat rencana',
      },
      'POST /api/rencana/:id/atur-ulang': {
        deskripsi: 'Mengembalikan rencana contoh ke keadaan awal. Hanya untuk pembuat rencana contoh',
      },
      'POST /api/rencana/:id/undangan-pasangan': {
        deskripsi: 'Buat kode undangan 2 perangkat agar pasangan bergabung sebagai calon_b (Mode Nyata)',
      },
      'POST /api/rencana/gabung': z.toJSONSchema(gabungPasanganSchema),
      'PUT /api/rencana/:id/pesta': z.toJSONSchema(pengaturanPestaSchema),
      'PUT /api/rencana/:id/profil': z.toJSONSchema(profilDanaSchema),
      'PUT /api/rencana/:id/kpr': z.toJSONSchema(rencanaKprSchema),
      'PUT /api/rencana/:id/masukan': z.toJSONSchema(masukanPihakSchema),
      'POST /api/rencana/:id/skenario': z.toJSONSchema(hitungSkenarioRequestSchema),
      'GET /api/rencana/:id/opsi-vendor': {
        deskripsi:
          'Opsi kandidat vendor simulasi (kosong pada Mode Nyata), acuan vendor nyata, dan kombinasi paket (gedung + katering + WO) yang dinilai terhadap batas anggaran pesta tanpa membocorkan batas rahasia; mendukung query opsional `?kota_kab=` untuk pratinjau kota sebelum menyimpan',
        query: z.toJSONSchema(queryOpsiVendorSchema, { io: 'input' }),
      },
      'GET /api/rencana/:id/komparasi-dp': {
        deskripsi: 'Komparasi uang muka KPR (default 10%, 15%, 20%) beserta cicilan pasca-promo',
      },
      'GET /api/rencana/:id/komparasi-skema-rumah': {
        deskripsi:
          'Komparasi 4 cara beli rumah: KPR Komersial, KPR Subsidi FLPP, Cash Bertahap (0% bunga), dan Cash Keras (tunai)',
      },
      'GET /api/rencana/:id/rumah-terdekat': {
        deskripsi:
          'Rumah katalog yang masih terjangkau setelah tiap skenario pesta (dana awal siap sebelum batas menunggu dan cicilan di bawah batas rasio), dari yang harganya paling dekat dengan batas kemampuan',
      },
      'GET /api/rumah/katalog': {
        deskripsi:
          'Katalog rentang harga tipe rumah Jabodetabek menurut kota, ukuran/tipe, kondisi (baru/jadi/second/indent), dan skema bayar beserta sumber_url & tanggal pengambilan',
      },
      'GET /api/referensi/cari': {
        deskripsi:
          'Pencarian referensi pasar hybrid (Gemini Google Search Grounding -> Tavily -> fallback katalog & acuan bunga KPR 2026) read-only dengan tautan sumber',
      },
      'GET /api/rencana/:id/ringkasan-keluarga': {
        deskripsi: 'Ringkasan kesepakatan siap cetak/PDF untuk keluarga (tanpa batas_rahasia)',
      },
      'GET /api/harga': { query: z.toJSONSchema(queryHargaSchema, { io: 'input' }) },
      'GET /api/vendor': { deskripsi: 'Daftar vendor simulasi, bisa disaring dengan `?kota_kab=`' },
      'GET /api/kpr/subsidi': { query: z.toJSONSchema(cekSubsidiQuerySchema, { io: 'input' }) },
      'POST /api/rencana/:id/pesan': z.toJSONSchema(buatPesanSchema),
      'POST /api/rencana/:id/pesan/nego': z.toJSONSchema(buatPesanNegoSchema),
      'POST /api/pesan/:id/kirim': z.toJSONSchema(kirimPesanOpsiSchema),
      'POST /api/rencana/:id/kelompok-pesan/:kelompokId/kirim': {
        deskripsi:
          'Mengirim semua pesan di satu kelompok vendor simulasi sekaligus, setelah kedua calon menyetujui semuanya. Wajib header `Idempotency-Key`',
      },
      'GET /api/rencana/:id/perbandingan-vendor': {
        deskripsi:
          'Total sebenarnya dari tiap vendor yang ditanyai bersama, vendor yang diusulkan beserta alasannya, dan acuan harga asli di kota itu',
      },
      'POST /api/rencana/:id/vendor-terpilih': z.toJSONSchema(pilihVendorSchema),
      'POST /api/rencana/:id/portal-vendor/kode': {
        deskripsi: 'Buat kode ruang Portal Cosplay Vendor (/portal-vendor) untuk demo saling balas live',
      },
      'GET /api/portal-vendor/ruang': {
        deskripsi:
          'Publik via kode portal: ambil thread pesan aman untuk cosplay vendor (0% data rahasia). Kirim kodenya lewat header `X-Kode-Portal`; `?kode=` masih diterima',
      },
      'POST /api/portal-vendor/balas': z.toJSONSchema(portalBalasVendorSchema),
      'POST /api/webhook/email-vendor': z.toJSONSchema(webhookEmailVendorSchema),
      'GET /api/rencana/:id/penawaran': { deskripsi: 'Balasan vendor beserta rincian biayanya' },
      'POST /api/rencana/:id/penawaran-manual': z.toJSONSchema(penawaranManualSchema),
      'POST /api/rencana/:id/persetujuan': z.toJSONSchema(persetujuanSchema),
      'POST /api/rencana/:id/kunci': z.toJSONSchema(kunciRencanaSchema),
      'POST /api/rencana/:id/buka-versi-baru': {
        deskripsi: 'Membuka kembali rencana TERKUNCI menjadi DRAF dengan versi + 1',
      },
      'POST /api/rencana/:id/agen/jalankan': z.toJSONSchema(jalankanAgenSchema),
      'POST /api/rencana/:id/agen/stream': {
        deskripsi:
          'Streaming SSE real-time proses berpikir Dewan 3 Sub-Agen, tool calling, perisai anti-injeksi, self-correction, dan gerbang manusia',
      },
      'POST /api/rencana/:id/agen/tanya': z.toJSONSchema(tanyaAgenSchema),
      'POST /api/rencana/:id/agen/tanya/stream': {
        deskripsi: 'Streaming SSE untuk Ko-Pilot interaktif what-if, katalog rumah, dan negosiasi vendor',
      },
      'GET /api/rencana/:id/riwayat-agen': {
        deskripsi: 'Jejak kerja agen: alat yang dipakai, masukan, hasil, dan lamanya',
      },
      'POST /api/rencana/:id/tautan-keluarga': z.toJSONSchema(buatTautanKeluargaSchema),
      'POST /api/keluarga/masukan': z.toJSONSchema(kirimMasukanKeluargaSchema),
    },
  };
}
