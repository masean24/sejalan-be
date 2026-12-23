import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { PengaturAgenSejalan } from './agen/pengatur.js';
import { PenyediaLlmGanda, type KlienLlmAbstrak } from './agen/penyedia-llm.js';
import { bacaEnv } from './basisdata/env.js';
import {
  verifikasiTokenPengguna,
  type IdentitasPengguna,
} from './basisdata/klien.js';
import { PenyimpananSupabase } from './basisdata/penyimpanan-supabase.js';
import {
  buatPesanSchema,
  buatRencanaSchema,
  buatTautanKeluargaSchema,
  cekSubsidiQuerySchema,
  eksporKontrakJsonSchema,
  hitungSkenarioRequestSchema,
  jalankanAgenSchema,
  kirimMasukanKeluargaSchema,
  komparasiDpQuerySchema,
  komparasiSkemaRumahQuerySchema,
  kunciRencanaSchema,
  masukanPihakSchema,
  penawaranManualSchema,
  pengaturanPestaSchema,
  persetujuanSchema,
  profilDanaSchema,
  queryHargaSchema,
  queryKatalogRumahSchema,
  rencanaKprSchema,
  tanyaAgenSchema,
} from './kontrak/api.js';
import { GalatAplikasi, uuidSchema } from './kontrak/umum.js';
import { LayananSejalan } from './layanan/inti.js';
import type { AntarmukaPenyimpanan, KonteksAkses } from './layanan/penyimpanan.js';
import { bacaJsonValid, parseDenganSkema, sukses } from './rute/bantu.js';

export interface OpsiAplikasi {
  penyimpanan?: AntarmukaPenyimpanan;
  llm?: KlienLlmAbstrak;
  verifikasiToken?: (token: string) => Promise<IdentitasPengguna>;
  asalDiizinkan?: string[];
}

type VariabelHono = {
  akses: KonteksAkses;
};

export function buatAplikasi(opsi: OpsiAplikasi = {}) {
  const env = bacaEnv();
  const penyimpanan = opsi.penyimpanan ?? new PenyimpananSupabase();
  const llm = opsi.llm ?? new PenyediaLlmGanda();
  const layanan = new LayananSejalan(penyimpanan, llm);
  const agen = new PengaturAgenSejalan(layanan, llm);
  const verifikasiToken = opsi.verifikasiToken ?? verifikasiTokenPengguna;
  const asalDiizinkan = opsi.asalDiizinkan ?? env.asalWebsite;

  const app = new Hono<{ Variables: VariabelHono }>();

  // 1. CORS ketat tanpa wildcard '*' (01-ARSITEKTUR.md)
  app.use(
    '/api/*',
    cors({
      origin: (asal) => {
        if (!asal) return '';
        return asalDiizinkan.includes(asal) ? asal : '';
      },
      allowHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      maxAge: 600,
    }),
  );

  // 2. Penangan galat global — selalu mengembalikan format { ok: false, kode, pesan }
  app.onError((err, c) => {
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
      versi_aplikasi: '0.3.0',
      kesehatan: '/api/kesehatan',
      kontrak: '/api/kontrak',
      katalog_rumah: '/api/rumah/katalog',
    }),
  );

  app.get('/api/kesehatan', async (c) => {
    const db = await penyimpanan.cekKesehatan();
    const muatan = {
      status: db.ok ? 'sehat' : 'terganggu',
      versi_aplikasi: '0.3.0',
      basisdata: db,
      waktu: new Date().toISOString(),
    };
    if (!db.ok) {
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

  // Endpoint masukan keluarga via tautan hash sekali pakai (tanpa login)
  app.post('/api/keluarga/masukan', async (c) => {
    const body = await bacaJsonValid(c, kirimMasukanKeluargaSchema);
    const hasil = await layanan.kirimMasukanViaTautanKeluarga(
      body.kode,
      body.wajib,
      body.bisa_ditawar,
    );
    return sukses(c, hasil);
  });

  // 4. Middleware otorisasi Bearer Supabase Anonymous Auth untuk semua endpoint lain
  const jalurPublik = new Set([
    '/api/kesehatan',
    '/api/kontrak',
    '/api/rumah/katalog',
    '/api/keluarga/masukan',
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

  app.get('/api/rencana/:id', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const sebagai = c.req.query('sebagai') ?? null;
    const hasil = await layanan.ambilRencanaUntuk(c.get('akses'), id, sebagai);
    return sukses(c, hasil);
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

  app.get('/api/vendor', async (c) => {
    const kotaKab = c.req.query('kota_kab');
    const daftar = await penyimpanan.ambilDaftarVendor(kotaKab);
    return sukses(c, { daftar });
  });

  // 7. Endpoint Pesan Vendor, Penawaran Simulasi & Penawaran Manual (F8, F9)
  app.post('/api/rencana/:id/pesan', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, buatPesanSchema);
    const hasil = await layanan.buatDrafPesan(c.get('akses'), id, body);
    return sukses(c, hasil, 201);
  });

  app.post('/api/pesan/:id/kirim', async (c) => {
    const pesanId = parseDenganSkema(c.req.param('id'), uuidSchema);
    const kunciIdempoten = c.req.header('Idempotency-Key') ?? '';
    const hasil = await layanan.kirimPesan(
      c.get('akses'),
      pesanId,
      kunciIdempoten,
    );
    return sukses(c, hasil);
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

  app.post('/api/rencana/:id/agen/stream', async (c) => {
    const id = parseDenganSkema(c.req.param('id'), uuidSchema);
    const body = await bacaJsonValid(c, jalankanAgenSchema);
    const akses = c.get('akses');

    return streamSSE(c, async (stream) => {
      let nomorAcara = 0;
      try {
        await agen.jalankanLangkah(akses, id, body, async (acara) => {
          nomorAcara += 1;
          await stream.writeSSE({
            id: String(nomorAcara),
            event: acara.tipe,
            data: JSON.stringify(acara.data),
          });
        });
      } catch (err) {
        const muatanGalat =
          err instanceof GalatAplikasi
            ? { ok: false, kode: err.kode, pesan: err.message }
            : {
                ok: false,
                kode: 'KESALAHAN_SERVER',
                pesan: 'Terjadi kendala saat menjalankan agen.',
              };
        await stream.writeSSE({
          id: String(nomorAcara + 1),
          event: 'galat',
          data: JSON.stringify(muatanGalat),
        });
      }
    });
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

    return streamSSE(c, async (stream) => {
      let nomorAcara = 0;
      try {
        await agen.tanyaKopilot(akses, id, body, async (acara) => {
          nomorAcara += 1;
          await stream.writeSSE({
            id: String(nomorAcara),
            event: acara.tipe,
            data: JSON.stringify(acara.data),
          });
        });
      } catch (err) {
        const muatanGalat =
          err instanceof GalatAplikasi
            ? { ok: false, kode: err.kode, pesan: err.message }
            : {
                ok: false,
                kode: 'KESALAHAN_SERVER',
                pesan: 'Terjadi kendala pada Ko-Pilot agen.',
              };
        await stream.writeSSE({
          id: String(nomorAcara + 1),
          event: 'galat',
          data: JSON.stringify(muatanGalat),
        });
      }
    });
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
