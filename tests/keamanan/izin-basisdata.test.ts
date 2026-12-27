import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import { PenyimpananSupabase } from '../../src/basisdata/penyimpanan-supabase.js';
import {
  buatSupabaseUji,
  KUNCI_PUBLIK_UJI,
  KUNCI_SERVER_UJI,
  URL_UJI,
} from '../bantuan/supabase-uji.js';

const RARA = '00000000-0000-4000-8000-00000000000a';
const BIMA = '00000000-0000-4000-8000-00000000000b';
const ORANG_LAIN = '00000000-0000-4000-8000-00000000000c';

type Pihak = { id: string; peran: string; masukan: { batas_rahasia?: number } | null };
type Rencana = { id: string; versi: number; status: string; pihak: Pihak[] };

const gagal = async () => {
  throw new Error('AI offline di CI');
};

function siapkanApp() {
  const penyimpanan = new PenyimpananSupabase();
  const app = buatAplikasi({
    penyimpanan,
    llm: new PenyediaLlmGanda(gagal, gagal, false),
    verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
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
    const json = (await res.json()) as { data: T; kode?: string; pesan?: string };
    return { status: res.status, ...json };
  };
  return { penyimpanan, minta };
}

const klienPengguna = (id: string) =>
  createClient(URL_UJI, KUNCI_PUBLIK_UJI, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${id}` } },
  });

/** Rencana dua perangkat: Rara pembuat, Bima bergabung lewat undangan. */
async function rencanaBerdua(minta: ReturnType<typeof siapkanApp>['minta']) {
  const buat = await minta<Rencana>('POST', '/api/rencana', RARA, { contoh: true });
  expect(buat.status, buat.pesan).toBe(201);
  const undangan = await minta<{ kode: string }>(
    'POST',
    `/api/rencana/${buat.data.id}/undangan-pasangan`,
    RARA,
  );
  const gabung = await minta('POST', '/api/rencana/gabung', BIMA, { kode: undangan.data.kode });
  expect(gabung.status, gabung.pesan).toBe(200);
  const milikRara = await minta<Rencana>('GET', `/api/rencana/${buat.data.id}`, RARA);
  const pihak = (peran: string) => milikRara.data.pihak.find((p) => p.peran === peran)!;
  return { id: buat.data.id, rencana: milikRara.data, a: pihak('calon_a'), b: pihak('calon_b') };
}

describe.each([
  ['sebelum migrasi 012', '202612240002_kunci_pilihan_sama.sql'],
  ['sesudah migrasi 012', undefined],
])('basis data %s', (_nama, sampaiMigrasi) => {
  const sudahDiperketat = sampaiMigrasi === undefined;
  let supabase: Awaited<ReturnType<typeof buatSupabaseUji>>;

  beforeAll(async () => {
    supabase = await buatSupabaseUji({ sampaiMigrasi });
    await supabase.tambahPengguna(RARA, BIMA, ORANG_LAIN);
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

  // Backend sekarang memakai fungsi migrasi 013, dan migrasi 012 sudah aktif lebih dulu di proyek hosted
  it.runIf(sudahDiperketat)('alur lengkap backend tetap berjalan: hitung, setujui berdua, kirim, periksa, kunci', async () => {
    const { minta } = siapkanApp();
    const { id, a, b } = await rencanaBerdua(minta);
    const baca = async () => (await minta<Rencana>('GET', `/api/rencana/${id}`, RARA)).data;
    const setujui = async (objek: string, objekId?: string) => {
      const { versi } = await baca();
      for (const [pengguna, pihak] of [[RARA, a], [BIMA, b]] as const) {
        const hasil = await minta('POST', `/api/rencana/${id}/persetujuan`, pengguna, {
          pihak_id: pihak.id,
          versi,
          objek,
          objek_id: objekId,
          keputusan: 'setuju',
        });
        expect(hasil.status, hasil.pesan).toBe(201);
      }
    };

    const pesta = await minta('PUT', `/api/rencana/${id}/pesta`, BIMA, {
      target_tamu: 300,
      harga_per_tamu: 200_000,
      kebutuhan_lain: 60_000_000,
    });
    expect(pesta.status, pesta.pesan).toBe(200);
    const masukan = await minta('PUT', `/api/rencana/${id}/masukan`, BIMA, {
      pihak_id: b.id,
      wajib: ['akad'],
      bisa_ditawar: [],
      batas_rahasia: 150_000_000,
    });
    expect(masukan.status, masukan.pesan).toBe(200);

    const langkah1 = await minta('POST', `/api/rencana/${id}/agen/jalankan`, RARA, {});
    expect(langkah1.status, langkah1.pesan).toBeLessThan(300);
    await setujui('batas_pesta');
    const langkah2 = await minta('POST', `/api/rencana/${id}/agen/jalankan`, RARA, {});
    expect(langkah2.status, langkah2.pesan).toBeLessThan(300);

    const draf = await supabase.db.query<{ id: string }>(
      `select id from public.pesan_vendor where rencana_id = $1 and status = 'draf'`,
      [id],
    );
    const pesanId = draf.rows[0]!.id;
    const tanpaIzin = await minta('POST', `/api/pesan/${pesanId}/kirim`, RARA);
    expect(tanpaIzin.kode).toBe('BELUM_DISETUJUI');
    await setujui('pesan_vendor', pesanId);
    const kirim = await minta<{ status: string }>('POST', `/api/pesan/${pesanId}/kirim`, RARA);
    expect(kirim.data?.status, kirim.pesan).toBe('terkirim');
    const ulang = await minta<{ status: string }>('POST', `/api/pesan/${pesanId}/kirim`, RARA);
    expect(ulang.data.status).toBe('SUDAH_TERKIRIM');
  }, 60_000);

  it('pengguna lain tidak bisa menulis lewat backend', async () => {
    const { minta, penyimpanan } = siapkanApp();
    const { id } = await rencanaBerdua(minta);
    const akses = { userId: ORANG_LAIN, tokenAkses: ORANG_LAIN };
    await expect(penyimpanan.ubahStatusRencana(akses, id, 'MENUNGGU_BATAS')).rejects.toMatchObject({
      statusHttp: 404,
    });
    const profil = { tabungan: 1, dana_darurat: 1, setoran_bulanan: 1, gaji_gabungan: 1, cicilan_lain: 0 };
    await expect(penyimpanan.simpanProfilDana(akses, id, profil)).rejects.toMatchObject({ statusHttp: 404 });
    expect((await minta('DELETE', `/api/rencana/${id}`, ORANG_LAIN)).status).toBe(404);
  }, 60_000);

  it(`T1/T2: tulis langsung lewat Data API ${sudahDiperketat ? 'ditolak' : 'masih diterima'}`, async () => {
    const { minta } = siapkanApp();
    const { id, rencana, b } = await rencanaBerdua(minta);
    const rara = klienPengguna(RARA);

    const setujuAtasNamaBima = await rara.from('persetujuan').insert({
      rencana_id: id,
      pihak_id: b.id,
      versi: rencana.versi,
      objek: 'batas_pesta',
      keputusan: 'setuju',
    });
    const ubahMode = await rara.from('rencana').update({ mode_demo: true }).eq('id', id);
    const ambilAlih = await klienPengguna(BIMA).from('rencana').update({ pemilik: BIMA }).eq('id', id);

    if (!sudahDiperketat) {
      expect(setujuAtasNamaBima.error).toBeNull(); // Bukti celah lama; ditutup oleh migrasi 012
      return;
    }
    for (const { error } of [setujuAtasNamaBima, ubahMode, ambilAlih]) expect(error?.code).toBe('42501');
    const terbaca = await rara.from('rencana').select('id, pemilik').eq('id', id).single();
    expect(terbaca.data).toEqual({ id, pemilik: RARA }); // Membaca tetap boleh
  }, 60_000);

  it('T2: batas rahasia Bima tetap tertutup walau mode_demo terlanjur diubah', async () => {
    const { minta } = siapkanApp();
    const { id, b } = await rencanaBerdua(minta);
    await supabase.db.query('update public.rencana set mode_demo = true where id = $1', [id]);
    const dibaca = await minta<Rencana>(
      'GET',
      `/api/rencana/${id}?sebagai_pihak_id=${b.id}`,
      RARA,
    );
    const bima = dibaca.data.pihak.find((p) => p.peran === 'calon_b')!;
    expect(bima.masukan).not.toHaveProperty('batas_rahasia');
  }, 60_000);

  it('T14: permintaan serentak tidak melewati batas kuota', async () => {
    const { penyimpanan } = siapkanApp();
    const hasil = await Promise.allSettled(
      Array.from({ length: 12 }, () => penyimpanan.pakaiKuotaHarian(ORANG_LAIN, 'atur_ulang', 5)),
    );
    expect(hasil.filter((h) => h.status === 'fulfilled').length).toBeLessThanOrEqual(5);
    const tercatat = await supabase.db.query<{ atur_ulang: number }>(
      'select atur_ulang from public.pemakaian where pemilik = $1',
      [ORANG_LAIN],
    );
    expect(tercatat.rows).toHaveLength(1);
    expect(tercatat.rows[0]!.atur_ulang).toBe(hasil.filter((h) => h.status === 'fulfilled').length);
    await penyimpanan.kembalikanKuotaHarian(ORANG_LAIN, 'atur_ulang');
  }, 60_000);
});

describe('fungsi kirim_pesan setelah migrasi 012', () => {
  it('T5: persetujuan tanpa nomor pesan tidak berlaku untuk pesan mana pun', async () => {
    const supabase = await buatSupabaseUji();
    await supabase.tambahPengguna(RARA);
    const satu = async (sql: string, nilai: unknown[]) =>
      (await supabase.db.query<{ id: string }>(sql, nilai)).rows[0]!.id;
    const rencanaId = await satu(
      `insert into public.rencana (pemilik, kota_kab, batas_tunggu_bulan) values ($1, 'Kab. Bogor', 24) returning id`,
      [RARA],
    );
    const pesanId = await satu(
      `insert into public.pesan_vendor (rencana_id, versi_rencana, jumlah_tamu, isi) values ($1, 1, 300, 'Halo vendor') returning id`,
      [rencanaId],
    );
    for (const peran of ['calon_a', 'calon_b']) {
      const pihakId = await satu(
        `insert into public.pihak (rencana_id, peran, nama) values ($1, $2, 'Nama') returning id`,
        [rencanaId, peran],
      );
      await satu(
        `insert into public.persetujuan (rencana_id, pihak_id, versi, objek, keputusan) values ($1, $2, 1, 'pesan_vendor', 'setuju') returning id`,
        [rencanaId, pihakId],
      );
    }
    const kirim = () => supabase.db.query(`select public.kirim_pesan($1, 'kunci', $2)`, [pesanId, RARA]);
    await expect(kirim()).rejects.toThrow('BELUM_DISETUJUI');
    await supabase.db.query('update public.persetujuan set objek_id = $1', [pesanId]);
    await expect(kirim()).resolves.toBeDefined();
    await supabase.db.close();
  }, 60_000);
});

describe('tenor rencana KPR di basis data', () => {
  it('subsidi boleh 40 tahun, KPR biasa tetap paling lama 30 tahun', async () => {
    const supabase = await buatSupabaseUji();
    await supabase.tambahPengguna(RARA);
    vi.stubEnv('SUPABASE_URL', URL_UJI);
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', KUNCI_PUBLIK_UJI);
    vi.stubEnv('SUPABASE_SECRET_KEY', KUNCI_SERVER_UJI);
    vi.stubGlobal('fetch', supabase.fetch);
    try {
      const { minta } = siapkanApp();
      const { data: rencana } = await minta<Rencana>('POST', '/api/rencana', RARA, { contoh: true });
      const simpan = await minta('PUT', `/api/rencana/${rencana.id}/kpr`, RARA, {
        jenis: 'subsidi',
        harga_rumah: 185_000_000,
        biaya_awal: 10_000_000,
        uang_muka_bp: 100,
        tenor_tahun: 40,
      });
      expect(simpan.status, simpan.pesan).toBe(200);
      const baca = await minta<{ rencana_kpr: unknown }>('GET', `/api/rencana/${rencana.id}`, RARA);
      expect(baca.data.rencana_kpr).toMatchObject({ jenis: 'subsidi', tenor_tahun: 40 });
      await expect(
        supabase.db.query(`update public.rencana_kpr set jenis = 'biasa' where rencana_id = $1`, [rencana.id]),
      ).rejects.toThrow('rencana_kpr_tenor_tahun_check');
      await expect(
        supabase.db.query('update public.rencana_kpr set tenor_tahun = 41 where rencana_id = $1', [rencana.id]),
      ).rejects.toThrow('rencana_kpr_tenor_tahun_check');
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      await supabase.db.close();
    }
  }, 60_000);
});

describe('data acuan KPR subsidi setelah semua migrasi', () => {
  it('basis data dan memori memakai aturan yang sama, dengan tenor sampai 40 tahun', async () => {
    const supabase = await buatSupabaseUji();
    const { rows } = await supabase.db.query(
      `select status_nikah as "statusNikah", wilayah, batas_gaji::int as "batasGaji",
              batas_harga_rumah::int as "batasHargaRumah", bunga_bp as "bungaBp",
              tenor_maks_tahun as "tenorMaksTahun", uang_muka_min_bp as "uangMukaMinBp",
              sumber_url as "sumberUrl", diambil_pada::text as "diambilPada",
              berlaku_mulai::text as "berlakuMulai", status
         from public.aturan_kpr where jenis = 'subsidi' order by batas_gaji desc`,
    );
    const memori = new PenyimpananMemori();
    expect(rows).toEqual([
      await memori.ambilAturanSubsidi('Kab. Bogor', 'menikah'),
      await memori.ambilAturanSubsidi('Kab. Bogor', 'belum_menikah'),
    ]);
    expect(rows).toMatchObject([
      { batasGaji: 14_000_000, tenorMaksTahun: 40, berlakuMulai: '2026-08-06' },
      { batasGaji: 12_000_000, tenorMaksTahun: 40, berlakuMulai: '2026-08-06' },
    ]);
    await supabase.db.close();
  }, 60_000);
});

describe('biaya_gedung di basis data setelah migrasi 018', () => {
  it('mengubah biaya_gedung menaikkan versi lewat trigger dan atur ulang mengembalikan nilai contoh', async () => {
    const supabase = await buatSupabaseUji();
    await supabase.tambahPengguna(RARA);
    vi.stubEnv('SUPABASE_URL', URL_UJI);
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', KUNCI_PUBLIK_UJI);
    vi.stubEnv('SUPABASE_SECRET_KEY', KUNCI_SERVER_UJI);
    vi.stubGlobal('fetch', supabase.fetch);
    try {
      const { minta } = siapkanApp();
      const buat = await minta<Rencana & { biaya_gedung: number; kebutuhan_lain: number }>(
        'POST',
        '/api/rencana',
        RARA,
        { contoh: true },
      );
      expect(buat.status, buat.pesan).toBe(201);
      expect(buat.data.biaya_gedung).toBe(25_000_000);
      expect(buat.data.kebutuhan_lain).toBe(35_000_000);

      const ubah = await minta<{ versi: number }>('PUT', `/api/rencana/${buat.data.id}/pesta`, RARA, {
        target_tamu: 300,
        harga_per_tamu: 200_000,
        biaya_gedung: 30_000_000,
        kebutuhan_lain: 35_000_000,
      });
      expect(ubah.status, ubah.pesan).toBe(200);
      expect(ubah.data.versi).toBe(buat.data.versi + 1);

      const sesudahUbah = await minta<{ biaya_gedung: number; kebutuhan_lain: number }>(
        'GET',
        `/api/rencana/${buat.data.id}`,
        RARA,
      );
      expect(sesudahUbah.data).toMatchObject({ biaya_gedung: 30_000_000, kebutuhan_lain: 35_000_000 });

      const reset = await minta<{ biaya_gedung: number; kebutuhan_lain: number; versi: number }>(
        'POST',
        `/api/rencana/${buat.data.id}/atur-ulang`,
        RARA,
      );
      expect(reset.status, reset.pesan).toBe(200);
      expect(reset.data).toMatchObject({
        biaya_gedung: 25_000_000,
        kebutuhan_lain: 35_000_000,
        versi: 1,
      });
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      await supabase.db.close();
    }
  }, 60_000);
});
