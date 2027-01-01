import { afterEach, describe, expect, it, vi } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi, type OpsiAplikasi } from '../../src/app.js';
import { bacaEnv } from '../../src/basisdata/env.js';
import { verifikasiTokenPengguna } from '../../src/basisdata/klien.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import {
  bersihkanKutipanBalasanEmail,
  teksDariHtml,
} from '../../src/layanan/email-resend.js';

const RARA = '00000000-0000-4000-8000-00000000000a';
const RENCANA_TIDAK_ADA = '00000000-0000-4000-8000-0000000000ff';

const gagalLlm = async () => {
  throw new Error('AI offline di CI');
};

function siapkanAplikasi(opsi: OpsiAplikasi = {}) {
  const penyimpanan = opsi.penyimpanan ?? new PenyimpananMemori();
  const app = buatAplikasi({
    penyimpanan,
    llm: new PenyediaLlmGanda(gagalLlm, gagalLlm, false),
    verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
    asalDiizinkan: ['https://sejalan-fe.vercel.app'],
    ...opsi,
  });
  return { app, penyimpanan };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('bacaEnv: normalisasi dan perlindungan nilai kosong', () => {
  it('menghapus trailing slash di ASAL_WEBSITE, membuang *, dan trim spasi/newline', () => {
    vi.stubEnv(
      'ASAL_WEBSITE',
      ' https://sejalan-fe.vercel.app/ , https://pratinjau.test/// , * ',
    );
    vi.stubEnv('SUPABASE_URL', '  https://contoh.supabase.co\n');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', '  sb_publishable_uji  ');

    const env = bacaEnv();
    expect(env.asalWebsite).toEqual([
      'https://sejalan-fe.vercel.app',
      'https://pratinjau.test',
    ]);
    expect(env.supabaseUrl).toBe('https://contoh.supabase.co');
    expect(env.supabasePublishableKey).toBe('sb_publishable_uji');
  });

  it('memperlakukan string kosong sebagai nilai bawaan untuk PORT dan model AI', () => {
    vi.stubEnv('PORT', '');
    vi.stubEnv('AGNES_BASE_URL', '   ');
    vi.stubEnv('MODEL_UTAMA', '');
    vi.stubEnv('MODEL_CADANGAN', 'gemini-2.5-flash');
    vi.stubEnv('MODEL_PENCARIAN', '');

    const env = bacaEnv();
    expect(env.port).toBe(8787);
    expect(env.agnesBaseUrl).toBe('https://apihub.agnes-ai.com/v1');
    expect(env.modelUtama).toBe('agnes-3.0-flash');
    expect(env.modelCadangan).toBe('gemini-2.5-flash');
    expect(env.modelPencarian).toBe('gemini-2.5-flash');
  });

  it('menolak PORT tidak valid dan memakai bawaan 8787, tetapi menerima port valid', () => {
    for (const tidakValid of ['0', '-5', '70000', 'abc', '80.5']) {
      vi.stubEnv('PORT', tidakValid);
      expect(bacaEnv().port).toBe(8787);
    }

    vi.stubEnv('PORT', ' 9090 ');
    expect(bacaEnv().port).toBe(9090);
  });
});

describe('verifikasiTokenPengguna: bedakan gangguan layanan (503) vs sesi tidak sah (401)', () => {
  it('melempar 503 saat Supabase Auth timeout agar sesi tamu tidak di-reset', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://contoh.supabase.co');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_uji');
    vi.stubGlobal('fetch', async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });

    await expect(verifikasiTokenPengguna('token-tamu')).rejects.toMatchObject({
      kode: 'KESALAHAN_SERVER',
      statusHttp: 503,
    });
  });

  it('melempar 503 saat Supabase Auth membalas HTTP 503', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://contoh.supabase.co');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_uji');
    vi.stubGlobal('fetch', async () => new Response('Service Unavailable', { status: 503 }));

    await expect(verifikasiTokenPengguna('token-tamu')).rejects.toMatchObject({
      kode: 'KESALAHAN_SERVER',
      statusHttp: 503,
    });
  });

  it('tetap melempar 401 saat Supabase Auth menolak token tidak sah', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://contoh.supabase.co');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_uji');
    vi.stubGlobal(
      'fetch',
      async () =>
        Response.json({ message: 'Invalid JWT' }, { status: 401 }),
    );

    await expect(verifikasiTokenPengguna('token-rusak')).rejects.toMatchObject({
      kode: 'TIDAK_BERWENANG',
      statusHttp: 401,
    });
  });
});

describe('Hardening runtime HTTP: CORS Retry-After, IP proxy, /api/kesehatan, /api/vendor, SSE', () => {
  it('mengekspos header Retry-After pada respons CORS termasuk saat 429', async () => {
    const { app } = siapkanAplikasi({
      batasPermintaan: { per_alamat: { maksimal: 1, jendelaMs: 60_000 } },
    });

    const pertama = await app.request('/api/kontrak', {
      headers: { Origin: 'https://sejalan-fe.vercel.app' },
    });
    expect(pertama.status).toBe(200);
    expect(pertama.headers.get('access-control-expose-headers')).toContain('Retry-After');

    const ditolak = await app.request('/api/kontrak', {
      headers: { Origin: 'https://sejalan-fe.vercel.app' },
    });
    expect(ditolak.status).toBe(429);
    expect(ditolak.headers.get('access-control-expose-headers')).toContain('Retry-After');
    expect(Number(ditolak.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('alamatPengirim memakai x-vercel-forwarded-for sebagai cadangan di Vercel dan mendukung PERCAYA_PROXY=1', async () => {
    vi.stubEnv('VERCEL', '1');
    const { app: appVercel } = siapkanAplikasi({
      batasPermintaan: { per_alamat: { maksimal: 1, jendelaMs: 60_000 } },
    });
    const r1 = await appVercel.request('/api/kontrak', {
      headers: { 'x-vercel-forwarded-for': '203.0.113.10, 10.0.0.1' },
    });
    const r2 = await appVercel.request('/api/kontrak', {
      headers: { 'x-vercel-forwarded-for': '203.0.113.10, 10.0.0.2' },
    });
    const r3 = await appVercel.request('/api/kontrak', {
      headers: { 'x-vercel-forwarded-for': '203.0.113.11' },
    });
    expect([r1.status, r2.status, r3.status]).toEqual([200, 429, 200]);

    vi.stubEnv('VERCEL', '');
    vi.stubEnv('PERCAYA_PROXY', '1');
    const { app: appProxy } = siapkanAplikasi({
      batasPermintaan: { per_alamat: { maksimal: 1, jendelaMs: 60_000 } },
    });
    const p1 = await appProxy.request('/api/kontrak', {
      headers: { 'x-forwarded-for': '198.51.100.1, 172.18.0.1' },
    });
    const p2 = await appProxy.request('/api/kontrak', {
      headers: { 'x-forwarded-for': '198.51.100.1, 172.18.0.1' },
    });
    const p3 = await appProxy.request('/api/kontrak', {
      headers: { 'x-forwarded-for': '198.51.100.2, 172.18.0.1' },
    });
    expect([p1.status, p2.status, p3.status]).toEqual([200, 429, 200]);
  });

  it('GET /api/kesehatan tidak membocorkan pesan error DB mentah dan tetap mencatat galat server', async () => {
    const penyimpanan = new PenyimpananMemori();
    vi.spyOn(penyimpanan, 'cekKesehatan').mockResolvedValue({
      ok: false,
      sumber: 'supabase:password authentication failed for user postgres at db.internal',
    });
    const logGalat = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { app } = siapkanAplikasi({ penyimpanan });

    const res = await app.request('/api/kesehatan');
    expect(res.status).toBe(503);
    const teks = await res.text();
    expect(teks).not.toContain('password');
    expect(teks).not.toContain('postgres');
    expect(teks).not.toContain('db.internal');
    const json = JSON.parse(teks) as {
      ok: boolean;
      data: { status: string; basisdata: { ok: boolean; sumber: string } };
    };
    expect(json.ok).toBe(false);
    expect(json.data.status).toBe('terganggu');
    expect(json.data.basisdata).toEqual({ ok: false, sumber: 'supabase:gagal' });
    expect(logGalat).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(logGalat.mock.calls[0]![0]))).toMatchObject({
      jenis: 'galat_server',
      jalur: '/api/kesehatan',
      status: 503,
    });
  });

  it('GET /api/vendor memvalidasi query kota_kab (min 2, maks 80 huruf)', async () => {
    const { app } = siapkanAplikasi();
    const header = { Authorization: `Bearer ${RARA}` };

    expect((await app.request('/api/vendor', { headers: header })).status).toBe(200);
    expect(
      (await app.request('/api/vendor?kota_kab=Kota%20Bekasi', { headers: header })).status,
    ).toBe(200);
    expect((await app.request('/api/vendor?kota_kab=a', { headers: header })).status).toBe(400);
    expect(
      (await app.request(`/api/vendor?kota_kab=${'x'.repeat(81)}`, { headers: header })).status,
    ).toBe(400);
  });

  it('endpoint SSE (/agen/stream dan /agen/tanya/stream) memasang header anti-buffering dan status HTTP di event galat', async () => {
    const { app } = siapkanAplikasi();
    for (const [jalur, body] of [
      [`/api/rencana/${RENCANA_TIDAK_ADA}/agen/stream`, { instruksi: 'Cek skenario' }],
      [`/api/rencana/${RENCANA_TIDAK_ADA}/agen/tanya/stream`, { pertanyaan: 'Berapa batas tamu aman?' }],
    ] as const) {
      const res = await app.request(jalur, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${RARA}`,
          'Content-Type': 'application/json',
          Origin: 'https://sejalan-fe.vercel.app',
        },
        body: JSON.stringify(body),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get('x-accel-buffering')).toBe('no');
      expect(res.headers.get('cache-control')).toBe('no-cache, no-transform');

      const isi = await res.text();
      expect(isi).toContain('event: galat');
      const barisData = isi
        .split('\n')
        .find((b) => b.startsWith('data: '))
        ?.slice('data: '.length);
      expect(barisData).toBeTruthy();
      expect(JSON.parse(barisData!)).toMatchObject({
        ok: false,
        kode: 'TIDAK_DITEMUKAN',
        status: 404,
      });
    }
  });
});

describe('email-resend: bersihkanKutipanBalasanEmail dan teksDariHtml anti-ReDoS', () => {
  it('memotong kutipan Gmail EN/ID (1 baris & terpecah 2 baris), blok >, footer Sejalan, dan Original Message', () => {
    const gmailEn = [
      'Harga paket Rp180.000/pax, listrik Rp2.500.000, PPN 11%.',
      '',
      'On Thu, Jan 1, 2027 at 10:00 AM Sejalan <nego@sejalan.id> wrote:',
      '> Halo Vendor, mohon info harga 300 tamu.',
      '> ---',
      '> Dikirim melalui Sejalan (Putaran #1).',
    ].join('\n');
    expect(bersihkanKutipanBalasanEmail(gmailEn)).toBe(
      'Harga paket Rp180.000/pax, listrik Rp2.500.000, PPN 11%.',
    );

    const gmailIdTerpecah = [
      'All-in Rp65 juta untuk 300 pax.',
      '',
      'Pada Kam, 1 Jan 2027 pukul 10.00 Sejalan',
      '<nego@sejalan.id> menulis:',
      '> Mohon rincian harga.',
    ].join('\n');
    expect(bersihkanKutipanBalasanEmail(gmailIdTerpecah)).toBe(
      'All-in Rp65 juta untuk 300 pax.',
    );

    const originalMsg = [
      'Sewa gedung Rp25 juta, corkage Rp3 juta.',
      '',
      '-----Original Message-----',
      'From: Sejalan <nego@sejalan.id>',
      'Subject: Permintaan Penawaran',
    ].join('\n');
    expect(bersihkanKutipanBalasanEmail(originalMsg)).toBe(
      'Sewa gedung Rp25 juta, corkage Rp3 juta.',
    );

    const footerSejalan = [
      'Biaya lembur Rp1.500.000 per jam.',
      '',
      '---',
      'Dikirim melalui Sejalan (Putaran #1). Balas langsung email ini.',
    ].join('\n');
    expect(bersihkanKutipanBalasanEmail(footerSejalan)).toBe(
      'Biaya lembur Rp1.500.000 per jam.',
    );

    const blokKutipan = [
      'Harga tetap Rp200.000/pax.',
      '> Apakah sudah termasuk pajak?',
      'Belum termasuk PPN 11%.',
    ].join('\n');
    expect(bersihkanKutipanBalasanEmail(blokKutipan)).toBe(
      'Harga tetap Rp200.000/pax.\nBelum termasuk PPN 11%.',
    );
  });

  it('fallback ke teks.trim() jika seluruh isi berupa kutipan, dan tidak memotong kalimat normal', () => {
    const semuaKutipan = '  > Harga paket Rp180.000/pax sudah termasuk pajak.  ';
    expect(bersihkanKutipanBalasanEmail(semuaKutipan)).toBe(semuaKutipan.trim());

    const kalimatNormal =
      'On time jam 08.00 sudah siap.\nPada hari H listrik 5000 watt gratis untuk tamu > 300.';
    expect(bersihkanKutipanBalasanEmail(kalimatNormal)).toBe(kalimatNormal);
  });

  it('teksDariHtml membuang script/style dengan benar, membatasi panjang, dan aman dari ReDoS', () => {
    const htmlNormal =
      '<style>.a{color:red}</style><script type="text/javascript">alert("x")</script>' +
      '<p>Harga&nbsp;Rp180.000 &amp; PPN 11%<br/>Listrik &lt;gratis&gt;</p>';
    expect(teksDariHtml(htmlNormal)).toBe('Harga Rp180.000 & PPN 11%\nListrik <gratis>');

    // Input adversial ReDoS (>100KB tag script/style tak tertutup & kurung sudut berulang)
    const mulai = performance.now();
    const htmlJahat1 = `${'<script>'.repeat(25_000)}<p>aman</p>`;
    const htmlJahat2 = `${'<'.repeat(120_000)}<p>ujung</p>`;
    const htmlJahat3 = `${' '.repeat(120_000)}<p>spasi</p>`;
    const hasil1 = teksDariHtml(htmlJahat1);
    const hasil2 = teksDariHtml(htmlJahat2);
    const hasil3 = teksDariHtml(htmlJahat3);
    const durasiMs = performance.now() - mulai;

    expect(durasiMs).toBeLessThan(200);
    expect(hasil1).toBe('');
    expect(hasil2.length).toBeLessThanOrEqual(100_000);
    expect(hasil3).toBe('');
  });
});
