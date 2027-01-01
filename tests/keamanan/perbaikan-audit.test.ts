import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import { samarkanPesan } from '../../src/layanan/catatan-galat.js';
import { verifikasiRahasiaWebhookEmail } from '../../src/layanan/email-resend.js';
import { BATAS_BALASAN_PER_PESAN, BATAS_HARIAN_APLIKASI } from '../../src/layanan/inti.js';

type Rencana = {
  id: string;
  versi: number;
  status: string;
  mode_demo: boolean;
  pihak: Array<{ id: string; peran: string }>;
};
type Ruang = { vendor_nama: string | null; pesan: Array<Record<string, unknown>> };

const RAHASIA_SVIX = `whsec_${Buffer.from('kunci-uji-webhook-email').toString('base64')}`;
const ISI_BALASAN = 'Harga paket Rp180.000 per tamu sudah termasuk pajak dan listrik.';

const gagal = async () => {
  throw new Error('AI offline di CI');
};

function siapkan() {
  const penyimpanan = new PenyimpananMemori();
  const app = buatAplikasi({
    penyimpanan,
    llm: new PenyediaLlmGanda(gagal, gagal, false),
    verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
    asalDiizinkan: ['https://website.test'],
  });
  const minta = async <T = Record<string, unknown>>(
    metode: string,
    jalur: string,
    pengguna: string,
    isi?: unknown,
    kunci = 'kunci-kirim',
  ) => {
    const res = await app.request(jalur, {
      method: metode,
      headers: {
        Authorization: `Bearer ${pengguna}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': kunci,
      },
      body: isi === undefined ? undefined : JSON.stringify(isi),
    });
    return { status: res.status, ...((await res.json()) as { data: T; kode?: string; pesan?: string }) };
  };
  const baca = async (id: string) => (await minta<Rencana>('GET', `/api/rencana/${id}`, 'rara')).data;
  const contoh = async () =>
    (await minta<Rencana>('POST', '/api/rencana', 'rara', { contoh: true })).data;
  const undang = async (id: string) =>
    (await minta<{ kode: string; berlaku_sampai: string }>(
      'POST',
      `/api/rencana/${id}/undangan-pasangan`,
      'rara',
    )).data;
  const setujui = async (id: string, objek: string, objekId?: string) => {
    const r = await baca(id);
    for (const peran of ['calon_a', 'calon_b']) {
      const pengguna = peran === 'calon_b' && !r.mode_demo ? 'bima' : 'rara';
      const hasil = await minta('POST', `/api/rencana/${id}/persetujuan`, pengguna, {
        pihak_id: r.pihak.find((p) => p.peran === peran)!.id,
        versi: r.versi,
        objek,
        objek_id: objekId,
        keputusan: 'setuju',
      });
      expect(hasil.status, hasil.pesan).toBe(201);
    }
  };
  /** Rencana yang sudah boleh menulis pesan vendor. */
  const siapKirim = async (berdua = true) => {
    const { id } = await contoh();
    if (berdua) await minta('POST', '/api/rencana/gabung', 'bima', { kode: (await undang(id)).kode });
    await minta('POST', `/api/rencana/${id}/agen/jalankan`, 'rara', {});
    await setujui(id, 'batas_pesta');
    await minta('POST', `/api/rencana/${id}/agen/jalankan`, 'rara', {});
    return id;
  };
  const drafDisetujui = async (id: string, isi: Record<string, unknown>) => {
    const draf = await minta<{ id: string }>('POST', `/api/rencana/${id}/pesan`, 'rara', {
      isi: 'Halo, mohon info harga paket untuk acara kami.',
      ...isi,
    });
    expect(draf.status, draf.pesan).toBe(201);
    await setujui(id, 'pesan_vendor', draf.data.id);
    return draf.data.id;
  };
  const kirim = (pesanId: string, kunci?: string) =>
    minta<{ status: string; perlu_kode_portal_baru: boolean }>(
      'POST',
      `/api/pesan/${pesanId}/kirim`,
      'rara',
      undefined,
      kunci,
    );
  const buatKodePortal = async (id: string) =>
    (await minta<{ kode_portal: string }>('POST', `/api/rencana/${id}/portal-vendor/kode`, 'rara')).data
      .kode_portal;
  const ruang = async (kode: string) =>
    (await minta<Ruang>('GET', `/api/portal-vendor/ruang?kode=${kode}`, '')).data;
  const balas = (kode: string, tambahan = {}) =>
    minta('POST', '/api/portal-vendor/balas', '', { kode, isi_balasan: ISI_BALASAN, ...tambahan });
  return {
    app, penyimpanan, minta, baca, contoh, undang, setujui, siapKirim, drafDisetujui, kirim,
    buatKodePortal, ruang, balas,
  };
}

/** Mengaktifkan Resend tiruan. `jawab` menentukan balasan untuk setiap panggilan keluar. */
function pasangResend(jawab: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  vi.stubEnv('RESEND_API_KEY', 'kunci-uji');
  vi.stubEnv('RESEND_FROM_EMAIL', 'Sejalan <nego@sejalan.test>');
  vi.stubEnv('RESEND_REPLY_DOMAIN', 'sejalan.test');
  const tiruan = vi.fn(async (url: string | URL | Request, init?: RequestInit) => jawab(String(url), init));
  vi.stubGlobal('fetch', tiruan);
  return tiruan;
}

function headerSvix(isi: string, id = 'msg_uji', waktu = Math.floor(Date.now() / 1000)) {
  const kunci = Buffer.from(RAHASIA_SVIX.slice(6), 'base64');
  const tanda = createHmac('sha256', kunci).update(`${id}.${waktu}.${isi}`).digest('base64');
  return { 'svix-id': id, 'svix-timestamp': String(waktu), 'svix-signature': `v1,${tanda}` };
}

let catatanGalat: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  for (const nama of ['RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'RESEND_WEBHOOK_SECRET', 'ALERT_WEBHOOK_URL']) {
    vi.stubEnv(nama, '');
  }
  catatanGalat = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('T3 dan T15: webhook email', () => {
  const kirimWebhook = (app: ReturnType<typeof siapkan>['app'], isi: string, header: Record<string, string>) =>
    app.request('/api/webhook/email-vendor', { method: 'POST', headers: header, body: isi });

  it('menolak semua email selama rahasianya belum dipasang', async () => {
    const res = await kirimWebhook(siapkan().app, '{}', {});
    expect(res.status).toBe(401);
  });

  it('cocok dengan contoh resmi Svix, dan menolak isi, waktu, atau tanda tangan yang salah', () => {
    vi.useFakeTimers({ now: 1731705121_000 });
    vi.stubEnv('RESEND_WEBHOOK_SECRET', 'whsec_plJ3nmyCDGBKInavdOK15jsl');
    const isi = '{"event_type":"ping","data":{"success":true}}';
    const header = {
      svixId: 'msg_loFOjxBNrRLzqYUf',
      svixTimestamp: '1731705121',
      svixSignature: 'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=',
    };
    expect(verifikasiRahasiaWebhookEmail(header, isi)).toBe(true);
    expect(verifikasiRahasiaWebhookEmail(header, `${isi} `)).toBe(false);
    expect(verifikasiRahasiaWebhookEmail({ ...header, svixSignature: 'v1,salah' }, isi)).toBe(false);
    vi.setSystemTime(1731705121_000 + 6 * 60_000);
    expect(verifikasiRahasiaWebhookEmail(header, isi)).toBe(false);
  });

  it('mengambil isi email dari Resend dan tidak menyimpan email yang sama dua kali', async () => {
    const { app, siapKirim, drafDisetujui, kirim, penyimpanan } = siapkan();
    const id = await siapKirim();
    vi.stubEnv('RESEND_WEBHOOK_SECRET', RAHASIA_SVIX);
    const resend = pasangResend((url) =>
      url.includes('/emails/receiving/')
        ? Response.json({ text: null, html: `<p>${ISI_BALASAN}</p>` })
        : Response.json({ id: 'email-keluar-1' }),
    );
    const pesanKeluarId = await drafDisetujui(id, {
      saluran: 'email_resend',
      email_tujuan: 'sales@melati.test',
      vendor_nama_bebas: 'Melati',
    });
    expect((await kirim(pesanKeluarId, 'kunci-kirim-email-1')).status).toBe(200);
    const isi = JSON.stringify({
      type: 'email.received',
      data: {
        email_id: 'email-uji-0001',
        from: 'Melati <sales@melati.test>',
        to: [`balas+${id}@sejalan.test`],
        subject: 'Re: Penawaran',
        message_id: '<pesan-1@melati.test>',
      },
    });
    expect((await kirimWebhook(app, isi, headerSvix(isi))).status).toBe(201);
    expect(
      resend.mock.calls.some(
        ([url]) => url === 'https://api.resend.com/emails/receiving/email-uji-0001',
      ),
    ).toBe(true);
    const kedua = await kirimWebhook(app, isi, headerSvix(isi, 'msg_ulang'));
    expect(kedua.status).toBe(200);
    expect(await kedua.json()).toMatchObject({ data: { diabaikan: true } });
    const pesan = await penyimpanan.ambilRencanaLengkap({ userId: 'rara' }, id);
    expect(pesan!.pesan_vendor.filter((p) => p.arah === 'masuk')).toHaveLength(1);
    expect(pesan!.pesan_vendor.at(-1)).toMatchObject({ isi: ISI_BALASAN, vendor_nama_bebas: 'Melati' });
  });

  it('menjawab 200 untuk peristiwa lain supaya Resend tidak mengulang', async () => {
    vi.stubEnv('RESEND_WEBHOOK_SECRET', RAHASIA_SVIX);
    const isi = JSON.stringify({ type: 'email.delivered', data: {} });
    expect((await kirimWebhook(siapkan().app, isi, headerSvix(isi))).status).toBe(200);
  });
});

describe('T5 dan T8: persetujuan dan kunci kirim terikat ke satu pesan', () => {
  it('menolak persetujuan tanpa nomor pesan atau untuk pesan rencana lain', async () => {
    const { minta, baca, siapKirim, drafDisetujui } = siapkan();
    const pertama = await siapKirim(false);
    const kedua = await siapKirim(false);
    const pesanLain = await drafDisetujui(kedua, {});
    const r = await baca(pertama);
    const isi = { pihak_id: r.pihak[0]!.id, versi: r.versi, objek: 'pesan_vendor', keputusan: 'tolak' };
    const jalur = `/api/rencana/${pertama}/persetujuan`;
    expect((await minta('POST', jalur, 'rara', isi)).status).toBe(400);
    expect((await minta('POST', jalur, 'rara', { ...isi, objek_id: pesanLain })).status).toBe(404);
  });

  it('kunci yang sama pada pesan berbeda tidak membuat pesan kedua dianggap terkirim', async () => {
    const { siapKirim, drafDisetujui, kirim } = siapkan();
    for (const id of [await siapKirim(false), await siapKirim(false)]) {
      const hasil = await kirim(await drafDisetujui(id, {}), 'kunci-sama');
      expect(hasil.data.status, hasil.pesan).toBe('terkirim');
    }
  });
});

describe('T6 dan T7: portal vendor', () => {
  it('hanya menampilkan percakapan vendor pemilik kode, tanpa kolom internal', async () => {
    const { siapKirim, drafDisetujui, kirim, buatKodePortal, ruang, balas } = siapkan();
    const id = await siapKirim();
    const kode = await buatKodePortal(id);
    expect((await balas(kode)).status).toBe(409);

    const pertama = await kirim(
      await drafDisetujui(id, { saluran: 'portal_vendor', vendor_nama_bebas: 'Vendor Melati' }),
    );
    expect(pertama.data.perlu_kode_portal_baru).toBe(false);
    // Nama yang diketik di portal tidak dipakai: vendor tidak bisa menyamar sebagai vendor lain
    expect((await balas(kode, { vendor_nama: 'Vendor Kenanga' })).status).toBe(201);

    const kedua = await kirim(
      await drafDisetujui(id, { saluran: 'portal_vendor', vendor_nama_bebas: 'Vendor Kenanga' }),
    );
    expect(kedua.data.perlu_kode_portal_baru).toBe(true);

    const isi = await ruang(kode);
    expect(isi.vendor_nama).toBe('Vendor Melati');
    expect(isi.pesan.map((p) => p.vendor_nama_bebas)).toEqual(['Vendor Melati', 'Vendor Melati']);
    for (const p of isi.pesan) {
      for (const kolom of ['email_tujuan', 'kunci_idempoten', 'email_message_id', 'vendor_id']) {
        expect(p).not.toHaveProperty(kolom);
      }
    }
    expect((await ruang(await buatKodePortal(id))).vendor_nama).toBe('Vendor Kenanga');
  });

  it('membatasi jumlah balasan untuk satu pesan', async () => {
    const { siapKirim, drafDisetujui, kirim, buatKodePortal, balas } = siapkan();
    const id = await siapKirim();
    await kirim(await drafDisetujui(id, { saluran: 'portal_vendor', vendor_nama_bebas: 'Vendor Melati' }));
    const kode = await buatKodePortal(id);
    for (let i = 0; i < BATAS_BALASAN_PER_PESAN; i++) expect((await balas(kode)).status).toBe(201);
    expect((await balas(kode)).status).toBe(429);
  });
});

describe('T9 dan T12: email asli', () => {
  const EMAIL = { saluran: 'email_resend', email_tujuan: 'sales@melati.test', vendor_nama_bebas: 'Melati' };

  it('ditolak bila belum diaktifkan atau pasangan belum bergabung', async () => {
    const { siapKirim, drafDisetujui, kirim } = siapkan();
    const berdua = await drafDisetujui(await siapKirim(), EMAIL);
    expect((await kirim(berdua)).status).toBe(400);
    const resend = pasangResend(() => Response.json({ id: 'x' }));
    const sendirian = await drafDisetujui(await siapKirim(false), EMAIL);
    expect((await kirim(sendirian)).status).toBe(403);
    expect(resend).not.toHaveBeenCalled();
  });

  it('email yang gagal kembali menjadi draf, kuota kembali, dan bisa dikirim ulang tanpa izin baru', async () => {
    const { siapKirim, drafDisetujui, kirim, baca, penyimpanan } = siapkan();
    const id = await siapKirim();
    const pesanId = await drafDisetujui(id, EMAIL);
    let hidup = false;
    const resend = pasangResend(() =>
      hidup ? Response.json({ id: 'email-1' }) : new Response('domain not verified', { status: 403 }),
    );

    const gagalKirim = await kirim(pesanId);
    expect(gagalKirim).toMatchObject({ status: 502, kode: 'KESALAHAN_SERVER' });
    expect(gagalKirim.pesan).not.toContain('domain');
    expect((await baca(id)).status).toBe('MENUNGGU_IZIN_KIRIM');
    expect((await penyimpanan.ambilPesanById({ userId: 'rara' }, pesanId))!.status).toBe('draf');
    expect(await penyimpanan.totalPemakaianHariIni('email_terkirim')).toBe(0);
    expect(await penyimpanan.totalPemakaianHariIni('pesan_terkirim')).toBe(0);

    hidup = true;
    expect((await kirim(pesanId)).data.status).toBe('terkirim');
    const kunci = resend.mock.calls.map(([, init]) => new Headers(init?.headers).get('Idempotency-Key'));
    expect(kunci[0]).toContain(pesanId);
    expect(kunci[1]).toBe(kunci[0]);
  });

  it('berhenti saat batas email seluruh aplikasi tercapai', async () => {
    const { siapKirim, drafDisetujui, kirim, penyimpanan } = siapkan();
    const pesanId = await drafDisetujui(await siapKirim(), EMAIL);
    const resend = pasangResend(() => Response.json({ id: 'x' }));
    for (let i = 0; i < BATAS_HARIAN_APLIKASI.email_terkirim; i++) {
      await penyimpanan.pakaiKuotaHarian(`pengguna-${i}`, 'email_terkirim', 1);
    }
    expect((await kirim(pesanId)).status).toBe(429);
    expect(resend).not.toHaveBeenCalled();
  });
});

describe('T10, T11, dan T16: rencana dua perangkat', () => {
  it('pembuat rencana tidak bisa memakai undangannya sendiri', async () => {
    const { minta, contoh, undang } = siapkan();
    const { kode } = await undang((await contoh()).id);
    expect((await minta('POST', '/api/rencana/gabung', 'rara', { kode })).status).toBe(403);
    expect((await minta('POST', '/api/rencana/gabung', 'bima', { kode })).status).toBe(200);
    expect((await minta('POST', '/api/rencana/gabung', 'bima', { kode })).status).toBe(200);
    expect((await minta('POST', '/api/rencana/gabung', 'lain', { kode })).status).toBe(403);
  });

  it('undangan kedaluwarsa setelah 7 hari', async () => {
    const { minta, contoh, undang } = siapkan();
    const undangan = await undang((await contoh()).id);
    expect(undangan.berlaku_sampai).toBeTruthy();
    vi.useFakeTimers({ now: Date.now() + 8 * 86_400_000 });
    const hasil = await minta('POST', '/api/rencana/gabung', 'bima', { kode: undangan.kode });
    expect(hasil.status).toBe(401);
  });

  it('atur ulang ditolak setelah pasangan bergabung, tanpa memotong kuota', async () => {
    const { minta, siapKirim, penyimpanan } = siapkan();
    const id = await siapKirim();
    expect((await minta('POST', `/api/rencana/${id}/atur-ulang`, 'rara')).status).toBe(403);
    expect(await penyimpanan.totalPemakaianHariIni('atur_ulang')).toBe(0);
  });
});

describe('T13: catatan galat', () => {
  it('galat server tercatat tanpa data pribadi dan tidak bocor ke pengguna', async () => {
    const { app, penyimpanan } = siapkan();
    vi.stubEnv('ALERT_WEBHOOK_URL', 'https://peringatan.test/kait');
    const peringatan = vi.fn(async () => new Response('ok'));
    vi.stubGlobal('fetch', peringatan);
    vi.spyOn(penyimpanan, 'daftarRencanaMilik').mockRejectedValue(
      new Error('gagal untuk rara@contoh.test tabungan 100000000'),
    );
    const res = await app.request('/api/rencana?rahasia=1', { headers: { Authorization: 'Bearer rara' } });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('tabungan');
    const baris = String(catatanGalat.mock.calls[0]![0]);
    expect(JSON.parse(baris)).toMatchObject({ jenis: 'galat_server', jalur: '/api/rencana', status: 500 });
    expect(baris).not.toMatch(/rara@|100000000|rahasia/);
    expect(peringatan).toHaveBeenCalledTimes(1);
    await app.request('/api/rencana', { headers: { Authorization: 'Bearer rara' } });
    expect(peringatan).toHaveBeenCalledTimes(1);
  });

  it('penolakan biasa tidak dicatat, dan token disamarkan', async () => {
    await siapkan().app.request('/api/rencana');
    expect(catatanGalat).not.toHaveBeenCalled();
    // Dirakit saat tes berjalan supaya pemindai rahasia GitHub tidak mengira ini kunci asli
    const kunciPalsu = ['sk', 'live', 'a1b2c3d4'.repeat(3)].join('_');
    expect(samarkanPesan(`kunci ${kunciPalsu} di https://a.test/x`)).toBe(
      'kunci <token> di <tautan>',
    );
  });
});

describe('T14: batas AI seluruh aplikasi', () => {
  it('menolak pengguna baru saat jatah hari ini habis, dan mengembalikan jatahnya', async () => {
    const { minta, contoh, penyimpanan } = siapkan();
    const { id } = await contoh();
    vi.spyOn(penyimpanan, 'totalPemakaianHariIni').mockResolvedValue(BATAS_HARIAN_APLIKASI.panggilan_ai + 1);
    const hasil = await minta('POST', `/api/rencana/${id}/agen/jalankan`, 'rara', {});
    expect(hasil).toMatchObject({ status: 429, kode: 'BATAS_PEMAKAIAN' });
    vi.restoreAllMocks();
    expect(await penyimpanan.totalPemakaianHariIni('panggilan_ai')).toBe(0);
  });
});

describe('T17: pengerasan HTTP', () => {
  it('memasang header keamanan tanpa merusak CORS, juga pada jawaban galat', async () => {
    const { app } = siapkan();
    for (const jalur of ['/api/kontrak', '/api/rencana', '/tidak-ada']) {
      const res = await app.request(jalur, { headers: { Origin: 'https://website.test' } });
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
      if (jalur.startsWith('/api')) {
        expect(res.headers.get('access-control-allow-origin')).toBe('https://website.test');
      }
    }
  });

  it('menolak isi yang terlalu besar sebelum diproses', async () => {
    const res = await siapkan().app.request('/api/rencana', {
      method: 'POST',
      headers: { Authorization: 'Bearer rara', Origin: 'https://website.test', 'Content-Length': '200000' },
      body: 'x'.repeat(200_000),
    });
    expect(res.status).toBe(413);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://website.test');
  });

  it('halaman kesehatan tidak menampilkan alamat pengirim email', async () => {
    const res = await siapkan().app.request('/api/kesehatan');
    expect(((await res.json()) as { data: { email_resend: unknown } }).data.email_resend).toEqual({ aktif: false });
  });
});
