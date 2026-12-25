import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi, type OpsiAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import { PenyimpananSupabase } from '../../src/basisdata/penyimpanan-supabase.js';
import { eksporKontrakJsonSchema } from '../../src/kontrak/api.js';
import { MAKS_RENCANA_PER_PENGGUNA, rentangUuidDariAwalan } from '../../src/layanan/aturan-akses.js';
import { buatSupabaseUji, KUNCI_PUBLIK_UJI, KUNCI_SERVER_UJI, URL_UJI } from '../bantuan/supabase-uji.js';

const RARA = '00000000-0000-4000-8000-00000000000a';
const BIMA = '00000000-0000-4000-8000-00000000000b';

const gagal = async () => {
  throw new Error('AI offline di CI');
};

function siapkan(opsi: OpsiAplikasi = {}) {
  const app = buatAplikasi({
    penyimpanan: new PenyimpananMemori(),
    llm: new PenyediaLlmGanda(gagal, gagal, false),
    verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
    ...opsi,
  });
  const minta = async <T = Record<string, unknown>>(
    metode: string,
    jalur: string,
    pengguna: string | null,
    isi?: unknown,
    kepala: Record<string, string> = {},
  ) => {
    const res = await app.request(jalur, {
      method: metode,
      headers: {
        ...(pengguna ? { Authorization: `Bearer ${pengguna}` } : {}),
        'Content-Type': 'application/json',
        ...kepala,
      },
      body: isi === undefined ? undefined : JSON.stringify(isi),
    });
    const json = (await res.json()) as { data: T; kode?: string; pesan?: string };
    return { status: res.status, kepala: res.headers, ...json };
  };
  return { app, minta };
}

describe('N9: batas permintaan', () => {
  const aturan = { maksimal: 5, jendelaMs: 60_000 };

  it('permintaan ke-(batas+1) dari satu pengguna ditolak, pengguna lain tidak terganggu', async () => {
    const { minta } = siapkan({ batasPermintaan: { per_pengguna: aturan } });
    for (let i = 0; i < aturan.maksimal; i++) {
      expect((await minta('GET', '/api/rencana', RARA)).status).toBe(200);
    }
    const ditolak = await minta('GET', '/api/rencana', RARA);
    expect(ditolak).toMatchObject({ status: 429, kode: 'BATAS_PEMAKAIAN' });
    expect(Number(ditolak.kepala.get('retry-after'))).toBeGreaterThan(0);
    expect((await minta('GET', '/api/rencana', BIMA)).status).toBe(200);
  });

  it('jalur tanpa login dibatasi per alamat, dan terbuka lagi setelah jendelanya lewat', async () => {
    const { minta } = siapkan({ batasPermintaan: { per_alamat: { maksimal: 2, jendelaMs: 50 } } });
    const status = async () => (await minta('GET', '/api/rumah/katalog', null)).status;
    expect([await status(), await status(), await status()]).toEqual([200, 200, 429]);
    await new Promise((lanjut) => setTimeout(lanjut, 70));
    expect(await status()).toBe(200);
  });

  it('di Vercel pengirim dikenali dari x-real-ip, bukan dari header yang bisa dipalsukan', async () => {
    vi.stubEnv('VERCEL', '1');
    const { minta } = siapkan({ batasPermintaan: { per_alamat: { maksimal: 1, jendelaMs: 60_000 } } });
    const dari = async (alamat: string, palsu: string) =>
      (
        await minta('GET', '/api/rumah/katalog', null, undefined, {
          'x-real-ip': alamat,
          'x-forwarded-for': palsu,
        })
      ).status;
    expect(await dari('10.0.0.1', '1.1.1.1')).toBe(200);
    expect(await dari('10.0.0.1', '2.2.2.2')).toBe(429);
    expect(await dari('10.0.0.2', '1.1.1.1')).toBe(200);
    vi.unstubAllEnvs();
  });

  it('tebakan kode dihentikan, sedangkan membuka kode yang benar tidak dihitung', async () => {
    const { minta } = siapkan({ batasPermintaan: { kode_salah: { maksimal: 3, jendelaMs: 60_000 } } });
    const rencana = await minta<{ id: string }>('POST', '/api/rencana', RARA, { contoh: true });
    const kode = await minta<{ kode_portal: string }>(
      'POST',
      `/api/rencana/${rencana.data.id}/portal-vendor/kode`,
      RARA,
    );
    const buka = async (k: string) => (await minta('GET', `/api/portal-vendor/ruang?kode=${k}`, null)).status;
    for (let i = 0; i < 6; i++) expect(await buka(kode.data.kode_portal)).toBe(200);
    expect(await buka('SJ-SALAH-0001')).toBe(404);
    expect(
      (await minta('POST', '/api/keluarga/masukan', null, { kode: 'k'.repeat(48), wajib: ['akad'] })).status,
    ).toBe(401);
    expect((await minta('POST', '/api/rencana/gabung', BIMA, { kode: 'k'.repeat(32) })).status).toBe(401);
    expect(await buka('SJ-SALAH-0002')).toBe(429);
  });
});

describe('T7-3: kode portal lewat header', () => {
  it('header diterima, alamat lama tetap jalan, dan CORS mengizinkan headernya', async () => {
    const { app, minta } = siapkan({ asalDiizinkan: ['https://web.test'] });
    const rencana = await minta<{ id: string }>('POST', '/api/rencana', RARA, { contoh: true });
    const { data } = await minta<{ kode_portal: string }>(
      'POST',
      `/api/rencana/${rencana.data.id}/portal-vendor/kode`,
      RARA,
    );
    const lewatHeader = await minta('GET', '/api/portal-vendor/ruang', null, undefined, {
      'X-Kode-Portal': data.kode_portal,
    });
    expect(lewatHeader.status).toBe(200);
    expect((await minta('GET', `/api/portal-vendor/ruang?kode=${data.kode_portal}`, null)).status).toBe(200);
    const izin = await app.request('/api/portal-vendor/ruang', {
      method: 'OPTIONS',
      headers: { Origin: 'https://web.test', 'Access-Control-Request-Method': 'GET' },
    });
    expect(izin.headers.get('access-control-allow-headers')).toContain('X-Kode-Portal');
  });
});

describe('N16: kontrak memuat semua endpoint', () => {
  it('daftar di /api/kontrak sama persis dengan rute yang terpasang', () => {
    const { app } = siapkan();
    const rute = app.routes
      .filter((r) => r.method !== 'ALL' && r.path.startsWith('/api/'))
      .map((r) => `${r.method} ${r.path}`);
    const { endpoint } = eksporKontrakJsonSchema() as { endpoint: Record<string, unknown> };
    expect(Object.keys(endpoint).sort()).toEqual([...new Set(rute)].sort());
  });
});

describe('batas yang tersimpan di basis data', () => {
  let supabase: Awaited<ReturnType<typeof buatSupabaseUji>>;
  const penyimpanan = new PenyimpananSupabase();
  const akses = { userId: RARA, tokenAkses: RARA };

  beforeAll(async () => {
    supabase = await buatSupabaseUji();
    await supabase.tambahPengguna(RARA, BIMA);
    vi.stubEnv('SUPABASE_URL', URL_UJI);
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', KUNCI_PUBLIK_UJI);
    vi.stubEnv('SUPABASE_SECRET_KEY', KUNCI_SERVER_UJI);
    vi.stubGlobal('fetch', supabase.fetch);
  }, 60_000);
  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await supabase.db.close();
  });

  const buatRencana = async (minta: ReturnType<typeof siapkan>['minta'], pengguna = RARA) => {
    const hasil = await minta<{ id: string }>('POST', '/api/rencana', pengguna, { contoh: true });
    expect(hasil.status, hasil.pesan).toBe(201);
    return hasil.data.id;
  };

  it('N10: jumlah pemakaian menghitung semua pengguna, lebih dari 1.000 baris', async () => {
    await supabase.db.exec(`
      insert into auth.users (id) select gen_random_uuid() from generate_series(1, 1500);
      insert into public.pemakaian (pemilik, tanggal, panggilan_ai)
        select id, (now() at time zone 'utc')::date, 1 from auth.users where id not in ('${RARA}', '${BIMA}');
      insert into public.pemakaian (pemilik, tanggal, panggilan_ai)
        values ('${RARA}', (now() at time zone 'utc')::date - 1, 40);
    `);
    expect(await penyimpanan.totalPemakaianHariIni('panggilan_ai')).toBe(1500);
    expect(await penyimpanan.totalPemakaianHariIni('email_terkirim')).toBe(0);
  });

  it('N10: pengguna biasa tidak bisa memanggil fungsi hitungannya', async () => {
    const res = await supabase.fetch(`${URL_UJI}/rest/v1/rpc/jumlah_pemakaian_harian`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${RARA}` },
      body: JSON.stringify({ p_tanggal: '2026-12-25', p_jenis: 'panggilan_ai' }),
    });
    expect(res.status).toBe(403);
  });

  it('N11: sepuluh susun ulang serentak hanya berhasil tiga kali', async () => {
    const { minta } = siapkan({ penyimpanan });
    const id = await buatRencana(minta);
    const hasil = await Promise.allSettled(
      Array.from({ length: 10 }, () => penyimpanan.tambahSusunUlang(akses, id)),
    );
    const berhasil = hasil.flatMap((h) => (h.status === 'fulfilled' ? [h.value] : []));
    expect(berhasil.sort()).toEqual([1, 2, 3]);
    const { rows } = await supabase.db.query('select jumlah_susun_ulang from public.rencana where id = $1', [id]);
    expect(rows).toEqual([{ jumlah_susun_ulang: 3 }]);
  });

  it('N12: rencana lama tetap ditemukan setelah 150 rencana baru, awalan ganda ditolak', async () => {
    const lama = 'abcdef12-0000-4000-8000-000000000001';
    await supabase.db.exec(`
      insert into public.rencana (id, pemilik, kota_kab, batas_tunggu_bulan, dibuat)
        values ('${lama}', '${BIMA}', 'Kota Depok', 20, now() - interval '30 days');
      insert into public.rencana (id, pemilik, kota_kab, batas_tunggu_bulan)
        select ('11111111-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '${BIMA}', 'Kota Depok', 20
          from generate_series(1, 150) n;
    `);
    expect(await penyimpanan.cariRencanaIdDariPrefix('ABCDEF12')).toBe(lama);
    expect(await penyimpanan.cariRencanaIdDariPrefix('11111111')).toBeNull();
    expect(await penyimpanan.cariRencanaIdDariPrefix('99999999')).toBeNull();
    expect(rentangUuidDariAwalan('--------')).toBeNull();
    await supabase.db.exec(`delete from public.rencana where pemilik = '${BIMA}'`);
  });

  it('N22: tautan keluarga hanya bisa dipakai sekali, juga bila dikirim serentak', async () => {
    const { minta } = siapkan({ penyimpanan });
    const id = await buatRencana(minta);
    const { data } = await minta<{ kode: string }>('POST', `/api/rencana/${id}/tautan-keluarga`, RARA, {
      nama: 'Ibu',
    });
    const kirim = (wajib: string) =>
      minta('POST', '/api/keluarga/masukan', null, { kode: data.kode, wajib: [wajib] });
    const serentak = await Promise.all([kirim('akad di masjid'), kirim('ditimpa orang lain')]);
    expect(serentak.map((h) => h.status).sort()).toEqual([200, 401]);
    const ulang = await kirim('ditimpa lagi');
    expect(ulang).toMatchObject({ status: 401, pesan: expect.stringContaining('sudah dipakai') });
    const { rows } = await supabase.db.query<{ jumlah: number }>(
      `select count(*)::int as jumlah from public.masukan m join public.pihak p on p.id = m.pihak_id
        where p.rencana_id = $1 and p.nama = 'Ibu'`,
      [id],
    );
    expect(rows[0]!.jumlah).toBe(1);
  });

  it('kode portal yang kedaluwarsa ditolak, kode tanpa masa berlaku tetap terbuka', async () => {
    const { minta } = siapkan({ penyimpanan });
    const id = await buatRencana(minta);
    const { data } = await minta<{ kode_portal: string; berlaku_sampai: string }>(
      'POST',
      `/api/rencana/${id}/portal-vendor/kode`,
      RARA,
    );
    expect(new Date(data.berlaku_sampai).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    const buka = () =>
      minta('GET', '/api/portal-vendor/ruang', null, undefined, { 'X-Kode-Portal': data.kode_portal });
    const atur = (nilai: string) =>
      supabase.db.exec(`update public.rencana set kode_portal_vendor_berlaku_sampai = ${nilai} where id = '${id}'`);
    expect((await buka()).status).toBe(200);
    await atur(`now() - interval '1 minute'`);
    expect(await buka()).toMatchObject({ status: 401, pesan: expect.stringContaining('kedaluwarsa') });
    await atur('null');
    expect((await buka()).status).toBe(200);
  });

  it.each([
    ['basis data', () => penyimpanan],
    ['memori', () => new PenyimpananMemori()],
  ])('N9: jumlah rencana per pengguna dibatasi (%s)', async (_nama, buatPenyimpanan) => {
    const { minta } = siapkan({ penyimpanan: buatPenyimpanan() });
    for (let i = 0; i < MAKS_RENCANA_PER_PENGGUNA; i++) await buatRencana(minta, BIMA);
    const lebih = await minta('POST', '/api/rencana', BIMA, { contoh: true });
    expect(lebih).toMatchObject({ status: 429, kode: 'BATAS_PEMAKAIAN' });
    const { data } = await minta<{ daftar: Array<{ id: string }> }>('GET', '/api/rencana', BIMA);
    const satuRencana = data.daftar[0]!.id;
    expect((await minta('DELETE', `/api/rencana/${satuRencana}`, BIMA)).status).toBe(200);
    await buatRencana(minta, BIMA);
  }, 30_000);
});

describe('N15: Supabase yang menggantung tidak ditunggu selamanya', () => {
  it('setiap permintaan ke Supabase membawa batas waktu', async () => {
    vi.stubEnv('SUPABASE_URL', URL_UJI);
    vi.stubEnv('SUPABASE_SECRET_KEY', KUNCI_SERVER_UJI);
    const batas = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());
    vi.stubGlobal('fetch', async (_: unknown, init: RequestInit) => {
      init.signal?.throwIfAborted();
      return Response.json([]);
    });
    await expect(new PenyimpananSupabase().totalPemakaianHariIni('panggilan_ai')).rejects.toMatchObject({
      statusHttp: 500,
    });
    expect(batas).toHaveBeenCalledWith(10_000);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});
