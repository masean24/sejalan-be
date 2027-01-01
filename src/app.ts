import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { streamSSE } from 'hono/streaming';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { PengaturAgenSejalan } from './agen/pengatur.js';
import { PenyediaLlmGanda, type KlienLlmAbstrak } from './agen/penyedia-llm.js';
import { denganTenggatAi } from './agen/tenggat.js';
import { bacaEnv } from './basisdata/env.js';
import {
  verifikasiTokenPengguna,
  type IdentitasPengguna,
} from './basisdata/klien.js';
import { PenyimpananSupabase } from './basisdata/penyimpanan-supabase.js';
import {
  buatPesanNegoSchema,
  buatPesanSchema,
  buatRencanaSchema,
  buatTautanKeluargaSchema,
  cekSubsidiQuerySchema,
  eksporKontrakJsonSchema,
  gabungPasanganSchema,
  hitungSkenarioRequestSchema,
  jalankanAgenSchema,
  kirimMasukanKeluargaSchema,
  kirimPesanOpsiSchema,
  komparasiDpQuerySchema,
  komparasiSkemaRumahQuerySchema,
  kunciRencanaSchema,
  masukanPihakSchema,
  penawaranManualSchema,
  pengaturanPestaSchema,
  peristiwaResendSchema,
  persetujuanSchema,
  pilihVendorSchema,
  portalBalasVendorSchema,
  profilDanaSchema,
  queryHargaSchema,
  queryKatalogRumahSchema,
  queryOpsiVendorSchema,
  queryReferensiPasarSchema,
  rencanaKprSchema,
  tanyaAgenSchema,
  webhookEmailVendorSchema,
} from './kontrak/api.js';
import { GalatAplikasi, uuidSchema } from './kontrak/umum.js';
import { catatGalat } from './layanan/catatan-galat.js';
import { cekStatusResend, verifikasiRahasiaWebhookEmail } from './layanan/email-resend.js';
import { BATAS_PENCARIAN_HARIAN, LayananSejalan } from './layanan/inti.js';
import type { AntarmukaPencariPasar } from './layanan/pencarian-pasar.js';
import type { AntarmukaPenyimpanan, KonteksAkses } from './layanan/penyimpanan.js';
import { bacaJsonValid, parseDenganSkema, sukses } from './rute/bantu.js';
import {
  alamatPengirim,
  BATAS_PERMINTAAN,
  denganBatasTebakan,
  pastikanBelumLewatBatas,
  PenghitungPermintaan,
  type DaftarBatasPermintaan,
} from './rute/batas-permintaan.js';

export interface OpsiAplikasi {
  penyimpanan?: AntarmukaPenyimpanan;
  llm?: KlienLlmAbstrak;
  pencariPasar?: AntarmukaPencariPasar;
  verifikasiToken?: (token: string) => Promise<IdentitasPengguna>;
  asalDiizinkan?: string[];
  batasPermintaan?: Partial<DaftarBatasPermintaan>;
}

/** Isian terbesar yang sah (balasan vendor 10.000 huruf) jauh di bawah angka ini. */
const BATAS_UKURAN_ISI_BYTE = 100 * 1024;

type VariabelHono = {
  akses: KonteksAkses;
};

export function buatAplikasi(opsi: OpsiAplikasi = {}) {
  const env = bacaEnv();
  const penyimpanan = opsi.penyimpanan ?? new PenyimpananSupabase();
  const llm = opsi.llm ?? new PenyediaLlmGanda();
  const layanan = new LayananSejalan(penyimpanan, llm, opsi.pencariPasar);
  const agen = new PengaturAgenSejalan(layanan, llm);
  const verifikasiToken = opsi.verifikasiToken ?? verifikasiTokenPengguna;
  const asalDiizinkan = opsi.asalDiizinkan ?? env.asalWebsite;

  const batasPermintaan = { ...BATAS_PERMINTAAN, ...opsi.batasPermintaan };
  const permintaanPerAlamat = new PenghitungPermintaan(batasPermintaan.per_alamat);
  const permintaanPerPengguna = new PenghitungPermintaan(batasPermintaan.per_pengguna);
  const tebakanKodeSalah = new PenghitungPermintaan(batasPermintaan.kode_salah);

  const app = new Hono<{ Variables: VariabelHono }>();

  // 0. Header keamanan. API ini hanya mengembalikan JSON/SSE, jadi tidak boleh dibingkai atau memuat apa pun.
  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      crossOriginResourcePolicy: 'cross-origin', // Website berada di domain lain
      xFrameOptions: 'DENY',
      referrerPolicy: 'no-referrer',
    }),
  );

  // 1. CORS ketat tanpa wildcard '*' (01-ARSITEKTUR.md)
  app.use(
    '/api/*',
    cors({
      origin: (asal) => {
        if (!asal) return '';
        return asalDiizinkan.includes(asal) ? asal : '';
      },
      allowHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Kode-Portal'],
      exposeHeaders: ['Retry-After'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      maxAge: 600,
    }),
  );

  app.use(
    '/api/*',
    bodyLimit({
      maxSize: BATAS_UKURAN_ISI_BYTE,
      onError: (c) =>
        c.json({ ok: false, kode: 'DATA_TIDAK_VALID', pesan: 'Isi permintaan terlalu besar.' }, 413),
    }),
  );

  app.use('/api/*', async (c, next) => {
    const alamat = alamatPengirim(c);
    pastikanBelumLewatBatas(c, permintaanPerAlamat, alamat);
    permintaanPerAlamat.tambah(alamat);
    await denganTenggatAi(next);
  });

  // 2. Penangan galat global — selalu mengembalikan format { ok: false, kode, pesan }
  app.onError(async (err, c) => {
    await catatGalat(err, { metode: c.req.method, jalur: c.req.path });
    if (err instanceof GalatAplikasi) {
      return c.json(
        { ok: false, kode: err.kode, pesan: err.message },
        err.statusHttp as ContentfulStatusCode,
      );
    }
    return c.json(
      {
        ok: false,
        kode: 'KESALAHAN_SERVER',
        pesan: 'Terjadi kendala pada server. Silakan coba lagi beberapa saat.',
      },
      500,
    );
  });

  app.notFound((c) =>
    c.json(
      {
        ok: false,
        kode: 'TIDAK_DITEMUKAN',
        pesan: 'Jalur API yang diminta tidak tersedia.',
      },
      404,
    ),
  );

  // 3. Endpoint publik (tanpa token Bearer)
  app.get('/', (c) =>
    sukses(c, {
      layanan: 'Sejalan Backend API',
      versi_aplikasi: '0.5.0',
      kesehatan: '/api/kesehatan',
      kontrak: '/api/kontrak',
      katalog_rumah: '/api/rumah/katalog',
      referensi_cari: '/api/referensi/cari',
    }),
  );

  app.get('/api/kesehatan', async (c) => {
    const db = await penyimpanan.cekKesehatan();
    const sumberPublik = db.ok
      ? db.sumber
      : db.sumber.startsWith('supabase')
        ? 'supabase:gagal'
        : 'terganggu';
    const basisdataPublik = db.ok ? db : { ok: false, sumber: sumberPublik };
    const muatan = {
      status: db.ok ? 'sehat' : 'terganggu',
      versi_aplikasi: '0.5.0',
      basisdata: basisdataPublik,
      email_resend: { aktif: cekStatusResend().aktif },
      waktu: new Date().toISOString(),
    };
    if (!db.ok) {
      await catatGalat(
        new GalatAplikasi(
          'KESALAHAN_SERVER',
          'Koneksi basis data sedang terganggu.',
          503,
          db.sumber,
        ),
        { metode: c.req.method, jalur: c.req.path },
      );
      return c.json(
        {
          ok: false,
          kode: 'KESALAHAN_SERVER',
          pesan: 'Koneksi basis data sedang terganggu.',
          data: muatan,
        },
        503,
      );
    }
    return sukses(c, muatan);
  });

  app.get('/api/kontrak', (c) => sukses(c, eksporKontrakJsonSchema()));

  // Katalog rentang harga tipe rumah Jabodetabek (publik & bebas dipakai dengan/tanpa token)
  app.get('/api/rumah/katalog', (c) => {
    const query = parseDenganSkema(c.req.query(), queryKatalogRumahSchema);
    const hasil = layanan.cariKatalogRumah(query);
    return sukses(c, hasil);
  });

  // Pencarian referensi pasar hybrid (Gemini Search Grounding -> Tavily -> Fallback katalog & bunga KPR 2026)
  app.get('/api/referensi/cari', async (c) => {
    const query = parseDenganSkema(c.req.query(), queryReferensiPasarSchema);
    const hasil = await layanan.cariReferensiPasarLive(query, BATAS_PENCARIAN_HARIAN.tanpa_login);
    return sukses(c, hasil);
  });

  // Endpoint masukan keluarga via tautan hash sekali pakai (tanpa login)
  app.post('/api/keluarga/masukan', async (c) => {
    const body = await bacaJsonValid(c, kirimMasukanKeluargaSchema);
    const hasil = await denganBatasTebakan(c, tebakanKodeSalah, () =>
      layanan.kirimMasukanViaTautanKeluarga(body.kode, body.wajib, body.bisa_ditawar),
    );
    return sukses(c, hasil);
  });

  // Endpoint publik Portal Cosplay Vendor (/portal-vendor) — 0% data keuangan/rahasia
  app.get('/api/portal-vendor/ruang', async (c) => {
    // Header lebih aman karena alamat permintaan tersimpan di log. `?kode=` tetap diterima untuk website lama.
    const kode = c.req.header('X-Kode-Portal') ?? c.req.query('kode') ?? '';
    if (kode.trim().length < 8) {
      throw new GalatAplikasi('DATA_TIDAK_VALID', 'Parameter kode portal wajib diisi.', 400);
    }
    const ruang = await denganBatasTebakan(c, tebakanKodeSalah, () =>
      layanan.ambilRuangPortalVendor(kode),
    );
    return sukses(c, ruang);
  });

  app.post('/api/portal-vendor/balas', async (c) => {
    const body = await bacaJsonValid(c, portalBalasVendorSchema);
    const hasil = await denganBatasTebakan(c, tebakanKodeSalah, () =>
      layanan.terimaBalasanPortalVendor(body),
    );
    return sukses(c, hasil, 201);
  });

  // Endpoint publik Webhook Email Masuk Vendor (Resend / Email Inbound)
  app.post('/api/webhook/email-vendor', async (c) => {
    const teksMentah = await c.req.text();
    const sah = verifikasiRahasiaWebhookEmail(
      {
        rahasia: c.req.header('x-sejalan-webhook-secret'),
        svixId: c.req.header('svix-id'),
        svixTimestamp: c.req.header('svix-timestamp'),
        svixSignature: c.req.header('svix-signature'),
      },
      teksMentah,
    );
    if (!sah) {
      throw new GalatAplikasi('TIDAK_BERWENANG', 'Tanda tangan webhook email tidak valid.', 401);
    }
    let jsonMentah: unknown;
    try {
      jsonMentah = JSON.parse(teksMentah);
    } catch {
      throw new GalatAplikasi('DATA_TIDAK_VALID', 'Body webhook harus berupa JSON valid.', 400);
    }
    const peristiwaResend = peristiwaResendSchema.safeParse(jsonMentah);
    if (peristiwaResend.success) {
      const hasilResend = await layanan.terimaWebhookResend(peristiwaResend.data);
      return sukses(c, hasilResend, hasilResend.diabaikan ? 200 : 201);
    }
    const body = parseDenganSkema(jsonMentah, webhookEmailVendorSchema);
    const hasil = await layanan.terimaWebhookEmailVendor(body);
    return sukses(c, hasil, 201);
  });

  // 4. Middleware otorisasi Bearer Supabase Anonymous Auth untuk semua endpoint lain
  const jalurPublik = new Set([
    '/api/kesehatan',
    '/api/kontrak',
    '/api/rumah/katalog',
    '/api/referensi/cari',
    '/api/keluarga/masukan',
    '/api/portal-vendor/ruang',
    '/api/portal-vendor/balas',
    '/api/webhook/email-vendor',
  ]);

  app.use('/api/*', async (c, next) => {
    if (c.req.method === 'OPTIONS' || jalurPublik.has(c.req.path)) {
      await next();
      return;
    }

    const headerAuth = c.req.header('Authorization') ?? '';
    if (!headerAuth.startsWith('Bearer ')) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Header Authorization Bearer wajib disertakan dari sesi Supabase.',
        401,
      );
    }

    const token = headerAuth.slice('Bearer '.length).trim();
    if (!token) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Token sesi tidak boleh kosong.',
        401,
      );
    }

    const identitas = await verifikasiToken(token);
    pastikanBelumLewatBatas(c, permintaanPerPengguna, identitas.userId);
    permintaanPerPengguna.tambah(identitas.userId);
    c.set('akses', { userId: identitas.userId, tokenAkses: token });
    await next();
  });

  // 5. Endpoint Rencana, Pengaturan Pesta Kustom, Profil, KPR, Masukan, & Skenario (F1–F6, F12–F13)
  app.get('/api/rencana', async (c) => {
    const daftar = await layanan.daftarRencana(c.get('akses'));
    return sukses(c, { daftar });
  });

  app.post('/api/rencana', async (c) => {
    const body = await bacaJsonValid(c, buatRencanaSchema);
    const hasil = await layanan.buatRencana(c.get('akses'), body);
    return sukses(c, hasil, 201);
  });

  app.post('/api/rencana/gabung', async (c) => {
    const body = await bacaJsonValid(c, gabungPasanganSchema);
    const hasil = await denganBatasTebakan(c, tebakanKodeSalah, () =>
      layanan.gabungPasangan(c.get('akses'), body.kode, body.nama_baru),
    );
    return sukses(c, hasil);
  });

  app.post('/api/rencana/:id/undangan-pasangan', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const hasil = await layanan.buatUndanganPasangan(c.get('akses'), id);
    return sukses(c, hasil, 201);
  });

  app.post('/api/rencana/:id/portal-vendor/kode', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const hasil = await layanan.buatKodePortalVendor(c.get('akses'), id);
    return sukses(c, hasil, 201);
  });

  app.get('/api/rencana/:id', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const sebagai = c.req.query('sebagai') ?? null;
    const hasil = await layanan.ambilRencanaUntuk(c.get('akses'), id, sebagai);
    return sukses(c, hasil);
  });

  app.delete('/api/rencana/:id', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    return sukses(c, await layanan.hapusRencana(c.get('akses'), id));
  });

  app.put('/api/rencana/:id/pesta', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, pengaturanPestaSchema);
    const hasil = await layanan.simpanPengaturanPesta(c.get('akses'), id, body);
    return sukses(c, hasil);
  });

  app.put('/api/rencana/:id/profil', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, profilDanaSchema);
    const hasil = await layanan.simpanProfilDana(c.get('akses'), id, body);
    return sukses(c, hasil);
  });

  app.put('/api/rencana/:id/kpr', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, rencanaKprSchema);
    const hasil = await layanan.simpanRencanaKpr(c.get('akses'), id, body);
    return sukses(c, hasil);
  });

  app.put('/api/rencana/:id/masukan', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, masukanPihakSchema);
    const hasil = await layanan.simpanMasukan(c.get('akses'), id, body);
    return sukses(c, hasil);
  });

  app.post('/api/rencana/:id/skenario', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, hitungSkenarioRequestSchema);
    const hasil = await layanan.hitungSkenario(c.get('akses'), id, body);
    return sukses(c, hasil);
  });

  app.get('/api/rencana/:id/komparasi-dp', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const query = parseDenganSkema(c.req.query(), komparasiDpQuerySchema);
    const hasil = await layanan.komparasiUangMuka(c.get('akses'), id, query);
    return sukses(c, hasil);
  });

  app.get('/api/rencana/:id/komparasi-skema-rumah', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const query = parseDenganSkema(c.req.query(), komparasiSkemaRumahQuerySchema);
    const hasil = await layanan.komparasiSkemaHunian(c.get('akses'), id, query);
    return sukses(c, hasil);
  });

  app.get('/api/rencana/:id/rumah-terdekat', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    return sukses(c, await layanan.rumahTerdekat(c.get('akses'), id));
  });

  app.get('/api/rencana/:id/opsi-vendor', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const query = parseDenganSkema(c.req.query(), queryOpsiVendorSchema);
    return sukses(c, await layanan.ambilOpsiVendor(c.get('akses'), id, query));
  });

  app.get('/api/rencana/:id/ringkasan-keluarga', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const hasil = await layanan.ringkasanKeluarga(c.get('akses'), id);
    return sukses(c, hasil);
  });

  app.post('/api/rencana/:id/atur-ulang', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const hasil = await layanan.aturUlangDemo(c.get('akses'), id);
    return sukses(c, hasil);
  });

  app.post('/api/rencana/:id/tautan-keluarga', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, buatTautanKeluargaSchema);
    const hasil = await layanan.buatTautanKeluarga(
      c.get('akses'),
      id,
      body.nama,
      body.masa_berlaku_jam,
    );
    return sukses(c, hasil, 201);
  });

  // 6. Endpoint Data Harga, Vendor Simulasi, & Cek KPR Subsidi (F3, F7)
  app.get('/api/kpr/subsidi', async (c) => {
    const query = parseDenganSkema(c.req.query(), cekSubsidiQuerySchema);
    const hasil = await layanan.cekSubsidi(query);
    return sukses(c, hasil);
  });

  app.get('/api/harga', async (c) => {
    const query = parseDenganSkema(c.req.query(), queryHargaSchema);
    const hasil = await layanan.ambilHarga(query);
    return sukses(c, hasil);
  });

  const queryVendorSchema = queryHargaSchema.pick({ kota_kab: true });

  app.get('/api/vendor', async (c) => {
    const query = parseDenganSkema(c.req.query(), queryVendorSchema);
    const daftar = await penyimpanan.ambilDaftarVendor(query.kota_kab);
    return sukses(c, { daftar });
  });

  // 7. Endpoint Pesan Vendor, Penawaran Simulasi & Penawaran Manual (F8, F9)
  app.post('/api/rencana/:id/pesan', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, buatPesanSchema);
    const hasil = await layanan.buatDrafPesan(c.get('akses'), id, body);
    return sukses(c, hasil, 201);
  });

  app.post('/api/rencana/:id/pesan/nego', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, buatPesanNegoSchema);
    const hasil = await layanan.buatDrafNegosiasiLanjutan(c.get('akses'), id, body);
    return sukses(c, hasil, 201);
  });

  app.post('/api/pesan/:id/kirim', async (c) => {
    const pesanId = parseDenganSkema(c.req.param('id'), uuidSchema);
    const kunciIdempoten = c.req.header('Idempotency-Key') ?? '';
    const teksBody = await c.req.text();
    let bodyMentah: unknown = {};
    if (teksBody.trim().length > 0) {
      try {
        bodyMentah = JSON.parse(teksBody);
      } catch {
        throw new GalatAplikasi('DATA_TIDAK_VALID', 'Body JSON kirim pesan tidak valid.', 400);
      }
    }
    const body = parseDenganSkema(bodyMentah, kirimPesanOpsiSchema);
    const hasil = await layanan.kirimPesan(
      c.get('akses'),
      pesanId,
      kunciIdempoten,
      body,
    );
    return sukses(c, hasil);
  });

  app.post('/api/rencana/:id/kelompok-pesan/:kelompokId/kirim', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const kelompokId = parseDenganSkema(c.req.param('kelompokId'), uuidSchema);
    const kunciIdempoten = c.req.header('Idempotency-Key') ?? '';
    const hasil = await layanan.kirimKelompokPesan(c.get('akses'), id, kelompokId, kunciIdempoten);
    return sukses(c, hasil);
  });

  app.get('/api/rencana/:id/perbandingan-vendor', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    return sukses(c, await layanan.perbandinganVendor(c.get('akses'), id));
  });

  app.post('/api/rencana/:id/vendor-terpilih', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, pilihVendorSchema);
    return sukses(c, await layanan.pilihVendor(c.get('akses'), id, body));
  });

  app.get('/api/rencana/:id/penawaran', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const daftar = await layanan.ambilDaftarPenawaran(c.get('akses'), id);
    return sukses(c, { daftar });
  });

  app.post('/api/rencana/:id/penawaran-manual', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, penawaranManualSchema);
    const hasil = await layanan.terimaPenawaranManual(c.get('akses'), id, body);
    return sukses(c, hasil, 201);
  });

  // 8. Endpoint Persetujuan Dua Pihak, Kunci Rencana, & Buka Versi Baru (F11)
  app.post('/api/rencana/:id/persetujuan', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, persetujuanSchema);
    const hasil = await layanan.catatPersetujuan(c.get('akses'), id, body);
    return sukses(c, hasil, 201);
  });

  app.post('/api/rencana/:id/kunci', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, kunciRencanaSchema);
    const hasil = await layanan.kunciRencana(c.get('akses'), id, body.versi);
    return sukses(c, hasil);
  });

  app.post('/api/rencana/:id/buka-versi-baru', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const hasil = await layanan.bukaVersiBaru(c.get('akses'), id);
    return sukses(c, hasil);
  });

  // 9. Endpoint Agen AI (Dewan 3 Sub-Agen, Live SSE Streaming, Ko-Pilot What-If & Panel Jejak Tool Calling)
  app.post('/api/rencana/:id/agen/jalankan', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, jalankanAgenSchema);
    const hasil = await agen.jalankanLangkah(c.get('akses'), id, body);
    return sukses(c, hasil);
  });

  const JEDA_HEARTBEAT_SSE_MS = 15_000;

  function alirkanSse(
    c: Context<{ Variables: VariabelHono }>,
    jalankan: (
      kirimAcara: (acara: { tipe: string; data: unknown }) => Promise<void>,
    ) => Promise<unknown>,
    pesanGalatUmum: string,
  ) {
    const res = streamSSE(c, async (stream) => {
      let nomorAcara = 0;
      const penghenti = new AbortController();
      const batalkan = () => {
        if (!penghenti.signal.aborted) penghenti.abort();
      };
      stream.onAbort(batalkan);
      c.req.raw.signal?.addEventListener('abort', batalkan, { once: true });

      const detak = setInterval(() => {
        if (stream.aborted || penghenti.signal.aborted) return;
        void stream.write(': ping\n\n');
      }, JEDA_HEARTBEAT_SSE_MS);
      detak.unref?.();

      try {
        await denganTenggatAi(
          () =>
            jalankan(async (acara) => {
              if (stream.aborted || penghenti.signal.aborted) return;
              nomorAcara += 1;
              await stream.writeSSE({
                id: String(nomorAcara),
                event: acara.tipe,
                data: JSON.stringify(acara.data),
              });
            }),
          undefined,
          penghenti.signal,
        );
      } catch (err) {
        if (stream.aborted || penghenti.signal.aborted) return;
        await catatGalat(err, { metode: c.req.method, jalur: c.req.path });
        const status = err instanceof GalatAplikasi ? err.statusHttp : 500;
        const muatanGalat =
          err instanceof GalatAplikasi
            ? { ok: false, kode: err.kode, pesan: err.message, status }
            : {
                ok: false,
                kode: 'KESALAHAN_SERVER',
                pesan: pesanGalatUmum,
                status: 500,
              };
        if (!stream.aborted) {
          await stream.writeSSE({
            id: String(nomorAcara + 1),
            event: 'galat',
            data: JSON.stringify(muatanGalat),
          });
        }
      } finally {
        clearInterval(detak);
        c.req.raw.signal?.removeEventListener('abort', batalkan);
      }
    });

    c.header('X-Accel-Buffering', 'no');
    c.header('Cache-Control', 'no-cache, no-transform');
    res.headers.set('X-Accel-Buffering', 'no');
    res.headers.set('Cache-Control', 'no-cache, no-transform');
    return res;
  }

  app.post('/api/rencana/:id/agen/stream', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, jalankanAgenSchema);
    const akses = c.get('akses');

    return alirkanSse(
      c,
      (kirimAcara) => agen.jalankanLangkah(akses, id, body, kirimAcara),
      'Terjadi kendala saat menjalankan agen.',
    );
  });

  app.post('/api/rencana/:id/agen/tanya', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, tanyaAgenSchema);
    const hasil = await agen.tanyaKopilot(c.get('akses'), id, body);
    return sukses(c, hasil);
  });

  app.post('/api/rencana/:id/agen/tanya/stream', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, tanyaAgenSchema);
    const akses = c.get('akses');

    return alirkanSse(
      c,
      (kirimAcara) => agen.tanyaKopilot(akses, id, body, kirimAcara),
      'Terjadi kendala pada Ko-Pilot agen.',
    );
  });

  app.get('/api/rencana/:id/riwayat-agen', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const daftar = await layanan.ambilRiwayatAgen(c.get('akses'), id);
    return sukses(c, { daftar });
  });

  return app;
}

// Default export untuk runtime Vercel Hono zero-config (entrypoint: src/app.ts)
const aplikasiDefault = buatAplikasi();
export default aplikasiDefault;
