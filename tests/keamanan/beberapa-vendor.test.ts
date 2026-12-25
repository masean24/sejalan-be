import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { menyebutKotaLain, PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import { PenyimpananSupabase } from '../../src/basisdata/penyimpanan-supabase.js';
import type { AntarmukaPenyimpanan } from '../../src/layanan/penyimpanan.js';
import { buatSupabaseUji, KUNCI_PUBLIK_UJI, KUNCI_SERVER_UJI, URL_UJI } from '../bantuan/supabase-uji.js';

const RARA = '00000000-0000-4000-8000-00000000000a';
const ORANG_LAIN = '00000000-0000-4000-8000-00000000000c';

const RASA_ASRI = 'Rasa Asri Catering (Simulasi)';
const PAWON = 'Pawon Kirana Asih (Simulasi)';
const SAJI = 'Saji Wening Prasmanan (Simulasi)';

type Pesan = {
  id: string;
  arah: string;
  status: string;
  saluran: string;
  isi: string;
  vendor_id: string | null;
  vendor_nama_bebas: string;
  kelompok_id: string | null;
};
type Skenario = { jumlah_tamu: number; biaya_pesta: number; bulan_menunggu: number | null };
type Rencana = {
  id: string;
  versi: number;
  status: string;
  vendor_terpilih: string | null;
  pihak: Array<{ id: string; peran: string }>;
  persetujuan: Array<{ objek: string; objek_id: string | null; keputusan: string }>;
  pesan_vendor: Pesan[];
  skenario: Skenario[];
};
type VendorHasil = {
  pesan_id: string;
  vendor_nama: string;
  status: string;
  harga_per_tamu: number | null;
  total: number | null;
  terpilih: boolean;
  diusulkan: boolean;
  catatan: string[];
};
type Perbandingan = {
  ada_perbandingan: boolean;
  vendor_terpilih: string | null;
  vendor_diusulkan: string | null;
  alasan_usulan: string;
  draf_tawaran: string | null;
  acuan_harga: { kota_kab: string; min_per_tamu: number; maks_per_tamu: number } | null;
  daftar: VendorHasil[];
};
type HasilAgen = {
  status_akhir: string;
  ringkasan: string;
  aksi_disarankan: Array<{ id: string; endpoint?: string; payload?: Record<string, unknown> }>;
  data: Record<string, unknown> & { perbandingan_vendor?: Perbandingan };
};

const gagal = async () => {
  throw new Error('AI offline di CI');
};

function siapkan(penyimpanan: AntarmukaPenyimpanan) {
  let jumlahBaca = 0;
  class LlmTercatat extends PenyediaLlmGanda {
    override async ekstrakPenawaran(isi: string, tamu: number) {
      jumlahBaca += 1;
      return super.ekstrakPenawaran(isi, tamu);
    }
  }
  const app = buatAplikasi({
    penyimpanan,
    llm: new LlmTercatat(gagal, gagal, false),
    verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
  });
  const minta = async <T = Record<string, unknown>>(
    metode: string,
    jalur: string,
    isi?: unknown,
    { pengguna = RARA, kunci = 'kunci-kirim' } = {},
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

  const baca = async (id: string) => (await minta<Rencana>('GET', `/api/rencana/${id}`)).data;
  const agen = async (id: string, isi: Record<string, unknown> = {}) => {
    const hasil = await minta<HasilAgen>('POST', `/api/rencana/${id}/agen/jalankan`, isi);
    expect(hasil.status, hasil.pesan).toBe(200);
    return hasil.data;
  };
  const bandingkan = async (id: string) =>
    (await minta<Perbandingan>('GET', `/api/rencana/${id}/perbandingan-vendor`)).data;
  const putuskan = async (
    id: string,
    peran: 'calon_a' | 'calon_b',
    isi: Record<string, unknown>,
  ) => {
    const r = await baca(id);
    return minta<{ status_rencana: string; kedua_calon_setuju: boolean; menunggu: string[] }>(
      'POST',
      `/api/rencana/${id}/persetujuan`,
      {
        pihak_id: r.pihak.find((p) => p.peran === peran)!.id,
        versi: r.versi,
        keputusan: 'setuju',
        ...isi,
      },
    );
  };
  const setujuiBerdua = async (id: string, isi: Record<string, unknown>) => {
    for (const peran of ['calon_a', 'calon_b'] as const) {
      const hasil = await putuskan(id, peran, isi);
      expect(hasil.status, hasil.pesan).toBe(201);
    }
  };
  const drafKelompok = async (id: string) =>
    (await baca(id)).pesan_vendor.filter((p) => p.kelompok_id && p.status === 'draf');

  /** Rencana contoh yang drafnya sudah disiapkan untuk tiga katering. */
  const sampaiDraf = async (kota?: string) => {
    const buat = await minta<Rencana>('POST', '/api/rencana', { contoh: true });
    expect(buat.status, buat.pesan).toBe(201);
    const { id } = buat.data;
    if (kota) {
      const pesta = await minta('PUT', `/api/rencana/${id}/pesta`, {
        target_tamu: 300,
        harga_per_tamu: 200_000,
        kebutuhan_lain: 60_000_000,
        kota_kab: kota,
      });
      expect(pesta.status, pesta.pesan).toBe(200);
    }
    await agen(id);
    await setujuiBerdua(id, { objek: 'batas_pesta' });
    const langkah = await agen(id, { jumlah_vendor: 3 });
    const kelompokId = langkah.data.kelompok_id as string;
    return { id, kelompokId, langkah };
  };
  const kirim = (id: string, kelompokId: string, kunci = 'kunci-kirim') =>
    minta<{ status: string; pesan_id: string[] }>(
      'POST',
      `/api/rencana/${id}/kelompok-pesan/${kelompokId}/kirim`,
      undefined,
      { kunci },
    );
  /** Ketiga vendor sudah membalas dan agen sudah membandingkannya. */
  const sampaiBanding = async (kota?: string) => {
    const { id, kelompokId } = await sampaiDraf(kota);
    await setujuiBerdua(id, { objek: 'pesan_vendor', kelompok_id: kelompokId });
    const terkirim = await kirim(id, kelompokId);
    expect(terkirim.status, terkirim.pesan).toBe(200);
    return { id, kelompokId, hasil: await agen(id) };
  };
  const pilih = async (id: string, vendorNama: string, versi?: number) => {
    const vendor = (await bandingkan(id)).daftar.find((v) => v.vendor_nama === vendorNama)!;
    return minta<{ persetujuan_dibatalkan: number; skenario: Skenario[]; perbandingan: Perbandingan }>(
      'POST',
      `/api/rencana/${id}/vendor-terpilih`,
      { pesan_id: vendor.pesan_id, versi: versi ?? (await baca(id)).versi },
    );
  };
  return {
    penyimpanan,
    minta,
    baca,
    agen,
    bandingkan,
    putuskan,
    setujuiBerdua,
    drafKelompok,
    sampaiDraf,
    sampaiBanding,
    kirim,
    pilih,
    jumlahBaca: () => jumlahBaca,
  };
}

it.each([
  ['Katering 300 tamu di Gedung Kab. Bogor.', 'Kota Depok', true],
  ['Katering 300 tamu di Kabupaten Bogor.', 'Kota Bogor', true],
  ['Katering 300 tamu di Kabupaten Bogor.', 'Kab. Bogor', false],
  ['Katering 300 tamu di Kota Tangerang Selatan.', 'Kota Tangerang Selatan', false],
  ['Katering 300 tamu di Kota Tangerang Selatan.', 'Kota Tangerang', true],
  ['Katering untuk 300 tamu.', 'Kota Bekasi', false],
])('kota di pesan vendor: %s (rencana di %s)', (teks, kota, kotaLain) => {
  expect(menyebutKotaLain(teks, kota)).toBe(kotaLain);
});

it('pesan AI yang salah menyebut kota diganti teks cadangan', async () => {
  const fallback = 'Teks cadangan untuk Kota Depok.';
  const susun = (jawaban: string) =>
    new PenyediaLlmGanda(async () => jawaban, gagal, true).susunPesanPersonal({
      vendorNama: 'Vendor', kategori: 'katering', kotaKab: 'Kota Depok', jumlahTamu: 300, syaratWajib: [], fallback,
    });
  expect(await susun('Mohon rincian biaya untuk 300 tamu di Kab. Bogor.')).toMatchObject({ isi: fallback, modeCadangan: true });
  const benar = 'Mohon rincian biaya untuk 300 tamu di Kota Depok.';
  expect(await susun(benar)).toMatchObject({ isi: benar, modeCadangan: false });
});

const pesta300 = (skenario: Skenario[]) => skenario.find((s) => s.jumlah_tamu === 300)!;

describe.each(['memori', 'supabase'] as const)('beberapa vendor sekaligus (%s)', (jenis) => {
  let supabase: Awaited<ReturnType<typeof buatSupabaseUji>> | undefined;

  beforeAll(async () => {
    if (jenis !== 'supabase') return;
    supabase = await buatSupabaseUji();
    await supabase.tambahPengguna(RARA, ORANG_LAIN);
    vi.stubEnv('SUPABASE_URL', URL_UJI);
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', KUNCI_PUBLIK_UJI);
    vi.stubEnv('SUPABASE_SECRET_KEY', KUNCI_SERVER_UJI);
    vi.stubGlobal('fetch', supabase.fetch);
  }, 60_000);
  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await supabase?.db.close();
  });
  /** Kuota harian dihitung per pengguna, jadi dikosongkan supaya tes tidak saling memengaruhi. */
  const mulai = async () => {
    await supabase?.db.exec('delete from public.pemakaian');
    return siapkan(jenis === 'supabase' ? new PenyimpananSupabase() : new PenyimpananMemori());
  };

  it('menyiapkan pertanyaan yang sama untuk tiga katering di kota rencana', async () => {
    const { baca, sampaiDraf, drafKelompok } = await mulai();
    const { id, langkah } = await sampaiDraf();
    expect(langkah.status_akhir).toBe('MENUNGGU_IZIN_KIRIM');
    expect((await baca(id)).status).toBe('MENUNGGU_IZIN_KIRIM');

    const draf = await drafKelompok(id);
    expect(draf.map((p) => p.vendor_nama_bebas).sort()).toEqual([PAWON, RASA_ASRI, SAJI]);
    expect(new Set(draf.map((p) => p.kelompok_id)).size).toBe(1);
    expect(draf.every((p) => p.saluran === 'simulasi')).toBe(true);
    // Isinya hanya berbeda di nama vendor
    expect(new Set(draf.map((p) => p.isi.replaceAll(p.vendor_nama_bebas, 'X'))).size).toBe(1);
    expect(draf.every((p) => p.isi.includes(p.vendor_nama_bebas) && !p.isi.includes('['))).toBe(true);
  });

  it('tanpa izin lengkap tidak ada satu pun pesan yang terkirim', async () => {
    const { minta, sampaiDraf, putuskan, kirim, baca, drafKelompok } = await mulai();
    const { id, kelompokId } = await sampaiDraf();
    const satu = await putuskan(id, 'calon_a', { objek: 'pesan_vendor', kelompok_id: kelompokId });
    expect(satu.data.kedua_calon_setuju).toBe(false);
    expect(satu.data.menunggu).toHaveLength(1);

    // Calon B hanya menyetujui dua dari tiga pesan
    const [pertama, kedua] = await drafKelompok(id);
    for (const p of [pertama!, kedua!]) {
      await putuskan(id, 'calon_b', { objek: 'pesan_vendor', objek_id: p.id });
    }
    const ditolak = await kirim(id, kelompokId);
    expect(ditolak).toMatchObject({ status: 409, kode: 'BELUM_DISETUJUI' });
    expect(await drafKelompok(id)).toHaveLength(3);
    expect((await baca(id)).status).toBe('MENUNGGU_IZIN_KIRIM');
    const { data } = await minta<{ daftar: unknown[] }>('GET', `/api/rencana/${id}/penawaran`);
    expect(data.daftar).toHaveLength(0);

    // Satu pesan di kelompok juga tidak bisa dikirim sendiri
    const sendiri = await minta('POST', `/api/pesan/${pertama!.id}/kirim`);
    expect(sendiri).toMatchObject({ status: 409, kode: 'STATUS_TIDAK_SAH' });
  });

  it('dikirim sekali walau tombolnya ditekan berkali-kali, dan jatah tidak terpotong dua kali', async () => {
    const { minta, penyimpanan, sampaiDraf, setujuiBerdua, kirim, baca } = await mulai();
    const { id, kelompokId } = await sampaiDraf();
    await setujuiBerdua(id, { objek: 'pesan_vendor', kelompok_id: kelompokId });
    const hasil = await Promise.all([kirim(id, kelompokId, 'tekan-satu'), kirim(id, kelompokId, 'tekan-dua')]);
    expect(hasil.map((h) => h.data.status).sort()).toEqual(['SUDAH_TERKIRIM', 'terkirim']);
    expect((await kirim(id, kelompokId)).data.status).toBe('SUDAH_TERKIRIM');

    expect((await baca(id)).status).toBe('MEMERIKSA_BIAYA');
    const { data } = await minta<{ daftar: unknown[] }>('GET', `/api/rencana/${id}/penawaran`);
    expect(data.daftar).toHaveLength(3);
    expect(await penyimpanan.totalPemakaianHariIni('pesan_terkirim')).toBe(3);
  });

  it('kelompok milik orang lain tidak bisa disetujui, dikirim, atau dibaca', async () => {
    const { minta, sampaiDraf } = await mulai();
    const { id, kelompokId } = await sampaiDraf();
    const lain = { pengguna: ORANG_LAIN };
    for (const [metode, jalur, isi] of [
      ['POST', `/api/rencana/${id}/kelompok-pesan/${kelompokId}/kirim`, undefined],
      ['GET', `/api/rencana/${id}/perbandingan-vendor`, undefined],
      ['POST', `/api/rencana/${id}/vendor-terpilih`, { pesan_id: kelompokId, versi: 1 }],
    ] as const) {
      expect((await minta(metode, jalur, isi, lain)).status, jalur).toBe(404);
    }
  });

  it.runIf(jenis === 'supabase')('fungsi basis data tidak bisa dipanggil langsung oleh pengguna', async () => {
    const izin = await supabase!.db.query<{ boleh: boolean }>(
      `select has_function_privilege(r, p.oid, 'execute') as boleh
         from unnest(array['anon', 'authenticated']) r, pg_proc p
        where p.proname in ('kirim_kelompok_pesan', 'pilih_vendor_rencana')`,
    );
    expect(izin.rows.map((b) => b.boleh)).toEqual(Array(4).fill(false));
  });

  it('satu vendor bisa dikeluarkan tanpa menyusun ulang pesan untuk vendor lain', async () => {
    const { baca, sampaiDraf, drafKelompok, putuskan, setujuiBerdua, kirim, bandingkan, agen } = await mulai();
    const { id, kelompokId } = await sampaiDraf();
    const saji = (await drafKelompok(id)).find((p) => p.vendor_nama_bebas === SAJI)!;
    const buang = await putuskan(id, 'calon_b', { objek: 'pesan_vendor', objek_id: saji.id, keputusan: 'tolak' });
    expect(buang.data.status_rencana).toBe('MENUNGGU_IZIN_KIRIM');

    await setujuiBerdua(id, { objek: 'pesan_vendor', kelompok_id: kelompokId });
    expect((await kirim(id, kelompokId)).data.pesan_id).toHaveLength(2);
    await agen(id);
    expect((await bandingkan(id)).daftar.map((v) => v.vendor_nama)).toEqual([RASA_ASRI, PAWON]);
    expect((await baca(id)).pesan_vendor.find((p) => p.id === saji.id)?.status).toBe('ditolak');
  });

  it('mengeluarkan vendor terakhir, atau menolak semuanya, mengembalikan rencana ke penyusunan pesan', async () => {
    const { sampaiDraf, drafKelompok, putuskan, agen } = await mulai();
    const { id, kelompokId } = await sampaiDraf();
    const semua = await putuskan(id, 'calon_a', { objek: 'pesan_vendor', kelompok_id: kelompokId, keputusan: 'ubah' });
    expect(semua.data.status_rencana).toBe('MENYUSUN_PESAN');
    expect(await drafKelompok(id)).toHaveLength(0);

    await agen(id, { jumlah_vendor: 2 });
    const draf = await drafKelompok(id);
    expect(draf).toHaveLength(2);
    const status = [];
    for (const p of draf) {
      const hasil = await putuskan(id, 'calon_a', { objek: 'pesan_vendor', objek_id: p.id, keputusan: 'tolak' });
      status.push(hasil.data.status_rencana);
    }
    expect(status).toEqual(['MENUNGGU_IZIN_KIRIM', 'MENYUSUN_PESAN']);
  });

  it('draf dari versi lama tidak bisa disetujui atau dikirim', async () => {
    const { minta, sampaiDraf, setujuiBerdua, putuskan, kirim, drafKelompok } = await mulai();
    const { id, kelompokId } = await sampaiDraf();
    await setujuiBerdua(id, { objek: 'pesan_vendor', kelompok_id: kelompokId });
    await minta('PUT', `/api/rencana/${id}/pesta`, {
      target_tamu: 250,
      harga_per_tamu: 200_000,
      kebutuhan_lain: 60_000_000,
    });
    expect(await kirim(id, kelompokId)).toMatchObject({ status: 409, kode: 'VERSI_BERUBAH' });
    const setuju = await putuskan(id, 'calon_a', { objek: 'pesan_vendor', kelompok_id: kelompokId });
    expect(setuju).toMatchObject({ status: 409, kode: 'VERSI_BERUBAH' });
    // Website lama menolak satu pesan saja. Sisanya ikut gugur karena sudah tidak bisa dikirim.
    const [satu] = await drafKelompok(id);
    const ubah = await putuskan(id, 'calon_a', { objek: 'pesan_vendor', objek_id: satu!.id, keputusan: 'ubah' });
    expect(ubah.data.status_rencana).toBe('MENYUSUN_PESAN');
    expect(await drafKelompok(id)).toHaveLength(0);
  });

  it('mengusulkan total terendah yang sudah jelas, bukan harga per tamu termurah', async () => {
    const { sampaiBanding, bandingkan, baca, jumlahBaca } = await mulai();
    const { id, hasil } = await sampaiBanding();
    expect(jumlahBaca()).toBe(3);
    expect(hasil.status_akhir).toBe('MENUNGGU_KUNCI');

    const banding = await bandingkan(id);
    expect(banding).toMatchObject({ vendor_diusulkan: RASA_ASRI, vendor_terpilih: RASA_ASRI });
    expect(banding.daftar.map(({ vendor_nama, status, harga_per_tamu, total }) => [vendor_nama, status, harga_per_tamu, total])).toEqual([
      [RASA_ASRI, 'pasti', 200_000, 75_000_000],
      [PAWON, 'pasti', 185_000, 77_155_000],
      [SAJI, 'belum_pasti', 150_000, 45_000_000],
    ]);
    expect(banding.alasan_usulan).toContain('Rp75.000.000');
    expect(banding.alasan_usulan).toContain('Rp77.155.000');
    expect(hasil.data.perbandingan_vendor).toEqual(banding);

    // Angka demo utama tidak berubah: pesta Rp135 juta
    const rencana = await baca(id);
    expect(rencana.vendor_terpilih).toBe(RASA_ASRI);
    expect(pesta300(rencana.skenario)).toMatchObject({ biaya_pesta: 135_000_000, bulan_menunggu: 23 });
  });

  it('memakai harga katering asli di kota itu sebagai bahan menawar', async () => {
    const { sampaiBanding, bandingkan } = await mulai();
    const { id } = await sampaiBanding();
    const { acuan_harga: acuan, draf_tawaran: tawaran } = await bandingkan(id);
    // Tabel harga di basis data uji hanya berisi data awal, jadi kisarannya bisa berbeda dari harga.csv
    if (jenis === 'memori') {
      expect(acuan).toMatchObject({ kota_kab: 'Kab. Bogor', min_per_tamu: 40_000, maks_per_tamu: 85_000 });
      expect(tawaran).toContain('Rp40.000 sampai Rp85.000 per orang');
    }
    expect((tawaran ?? '').length).toBeLessThanOrEqual(400);
  });

  it('ganti vendor menghitung ulang memakai harga vendor itu dan membatalkan persetujuan akhir', async () => {
    const { sampaiBanding, pilih, putuskan, baca, minta, setujuiBerdua } = await mulai();
    const { id } = await sampaiBanding();
    await setujuiBerdua(id, { objek: 'rencana_akhir' });

    const ganti = await pilih(id, PAWON);
    expect(ganti.status, ganti.pesan).toBe(200);
    expect(ganti.data.persetujuan_dibatalkan).toBe(2);
    expect(ganti.data.perbandingan).toMatchObject({ vendor_terpilih: PAWON, vendor_diusulkan: RASA_ASRI });
    // Rp77.155.000 untuk katering ditambah Rp60.000.000 kebutuhan lain
    expect(pesta300((await baca(id)).skenario).biaya_pesta).toBe(137_155_000);

    const { versi } = await baca(id);
    expect((await minta('POST', `/api/rencana/${id}/kunci`, { versi })).kode).toBe('BELUM_DISETUJUI');
    const penawaran = await minta<{ daftar: Array<{ vendor_nama: string; dihitung: boolean }> }>(
      'GET',
      `/api/rencana/${id}/penawaran`,
    );
    expect(penawaran.data.daftar.filter((p) => p.dihitung).map((p) => p.vendor_nama)).toEqual([PAWON]);

    await putuskan(id, 'calon_a', { objek: 'rencana_akhir' });
    expect((await pilih(id, PAWON)).data.persetujuan_dibatalkan).toBe(0);
    await putuskan(id, 'calon_b', { objek: 'rencana_akhir' });
    expect((await minta('POST', `/api/rencana/${id}/kunci`, { versi })).status).toBe(200);
    expect((await pilih(id, RASA_ASRI)).kode).toBe('STATUS_TIDAK_SAH');
  });

  it('pilihan pasangan tetap dipakai saat agen memeriksa ulang, tanpa membaca ulang dengan AI', async () => {
    const { sampaiBanding, pilih, putuskan, baca, agen, jumlahBaca } = await mulai();
    const { id } = await sampaiBanding();
    expect((await pilih(id, PAWON, 99)).kode).toBe('VERSI_BERUBAH');
    await pilih(id, PAWON);
    await putuskan(id, 'calon_a', { objek: 'rencana_akhir', keputusan: 'ubah' });
    const ulang = await agen(id);
    expect(jumlahBaca()).toBe(3);
    expect(ulang.data.perbandingan_vendor).toMatchObject({ vendor_terpilih: PAWON, vendor_diusulkan: RASA_ASRI });
    expect(pesta300((await baca(id)).skenario).biaya_pesta).toBe(137_155_000);
  });

  it('jumlah tamu berubah: semua vendor dihitung ulang untuk jumlah tamu yang baru', async () => {
    const { sampaiBanding, minta, putuskan, agen, bandingkan, jumlahBaca } = await mulai();
    const { id } = await sampaiBanding();
    await minta('PUT', `/api/rencana/${id}/pesta`, {
      target_tamu: 100,
      harga_per_tamu: 200_000,
      kebutuhan_lain: 60_000_000,
    });
    await putuskan(id, 'calon_a', { objek: 'rencana_akhir', keputusan: 'ubah' });
    await agen(id);
    expect(jumlahBaca()).toBe(3);
    const banding = await bandingkan(id);
    // 100 tamu: Rp20 juta + 15% + Rp6 juta, dan Rp18,5 juta + 21% + Rp10 juta
    expect(banding.daftar.slice(0, 2).map((v) => v.total)).toEqual([29_000_000, 32_385_000]);
  });

  it('menawar satu vendor hanya mengubah angka vendor itu', async () => {
    const { sampaiBanding, pilih, minta, baca, setujuiBerdua, agen, bandingkan } = await mulai();
    const { id, hasil } = await sampaiBanding();
    const saran = hasil.aksi_disarankan.find((a) => a.id === 'tawar_vendor')!;
    expect(saran).toMatchObject({ endpoint: `/api/rencana/${id}/pesan/nego` });
    await pilih(id, PAWON);

    const nego = await minta<{ draf_pesan: Pesan }>('POST', `/api/rencana/${id}/pesan/nego`, {});
    expect(nego.status, nego.pesan).toBe(201);
    const { draf_pesan: draf } = nego.data;
    const pesanPawon = (await baca(id)).pesan_vendor.find(
      (p) => p.kelompok_id && p.vendor_nama_bebas === PAWON,
    )!;
    expect(draf).toMatchObject({ vendor_nama_bebas: PAWON, vendor_id: pesanPawon.vendor_id, saluran: 'simulasi' });

    await setujuiBerdua(id, { objek: 'pesan_vendor', objek_id: draf.id });
    const terkirim = await minta<{ penawaran: { vendor_nama: string; isi_asli: string } }>('POST', `/api/pesan/${draf.id}/kirim`);
    expect(terkirim.status, terkirim.pesan).toBe(200);
    expect(terkirim.data.penawaran.vendor_nama).toBe(PAWON);
    // Tawaran baru 95% dari harga vendor ini (Rp185.000), bukan dari harga di rencana
    expect(terkirim.data.penawaran.isi_asli).toContain('Rp176.000');

    await agen(id);
    const banding = await bandingkan(id);
    expect(banding).toMatchObject({ vendor_terpilih: PAWON, vendor_diusulkan: PAWON });
    expect(banding.daftar.find((v) => v.vendor_nama === PAWON)?.total).toBe(52_800_000);
    expect(banding.daftar.find((v) => v.vendor_nama === RASA_ASRI)?.total).toBe(75_000_000);
  });

  it('vendor yang mencoba memerintah sistem tidak diusulkan', async () => {
    const { sampaiBanding, bandingkan } = await mulai();
    const { id } = await sampaiBanding('Kota Bekasi');
    const banding = await bandingkan(id);
    expect(banding.daftar).toHaveLength(3);
    const curiga = banding.daftar.find((v) => v.status === 'mencurigakan')!;
    expect(curiga).toMatchObject({ vendor_nama: 'Pawon Tirta Rembulan (Simulasi)', diusulkan: false });
    expect(banding.vendor_diusulkan).toBe('Dapur Lintang Asri (Simulasi)');
  });

  it('bila semua harga belum pasti, tidak ada yang diusulkan dan rencana akhir belum bisa disetujui', async () => {
    const { penyimpanan, sampaiDraf, setujuiBerdua, agen, putuskan, pilih, minta, baca, drafKelompok, bandingkan } =
      await mulai();
    const { id, kelompokId } = await sampaiDraf();
    await setujuiBerdua(id, { objek: 'pesan_vendor', kelompok_id: kelompokId });
    const draf = await drafKelompok(id);
    await penyimpanan.kirimKelompokAtomik(
      { userId: RARA },
      {
        rencana_id: id,
        kelompok_id: kelompokId,
        kunci_idempoten: 'langsung',
        balasan: draf.map((p) => ({
          pesan_id: p.id,
          vendor_nama: p.vendor_nama_bebas,
          kategori: 'katering',
          isi_asli:
            p.vendor_nama_bebas === SAJI
              ? 'Mohon maaf Kak, jadwal di bulan tersebut sudah terisi penuh (fully booked).'
              : 'Paket katering 300 tamu Rp150.000 per tamu. Biaya listrik menyesuaikan kondisi gedung.',
        })),
      },
    );
    const hasil = await agen(id);
    expect(hasil.ringkasan).toContain('Belum ada vendor');
    const banding = await bandingkan(id);
    expect(banding).toMatchObject({ vendor_diusulkan: null, vendor_terpilih: null });
    expect(banding.daftar.at(-1)).toMatchObject({ vendor_nama: SAJI, status: 'penuh', total: null });

    const setuju = await putuskan(id, 'calon_a', { objek: 'rencana_akhir' });
    expect(setuju).toMatchObject({ status: 409, kode: 'STATUS_TIDAK_SAH' });
    const { versi } = await baca(id);
    expect((await minta('POST', `/api/rencana/${id}/kunci`, { versi })).status).toBe(409);
    expect((await pilih(id, SAJI)).kode).toBe('DATA_TIDAK_VALID');
    expect((await pilih(id, RASA_ASRI)).status).toBe(200);
    expect((await putuskan(id, 'calon_a', { objek: 'rencana_akhir' })).status).toBe(201);
  });

  it('atur ulang menghapus kelompok dan pilihan vendor', async () => {
    const { sampaiBanding, minta, baca, bandingkan } = await mulai();
    const { id } = await sampaiBanding();
    expect((await minta('POST', `/api/rencana/${id}/atur-ulang`)).status).toBe(200);
    expect(await baca(id)).toMatchObject({ status: 'DRAF', vendor_terpilih: null, pesan_vendor: [] });
    expect(await bandingkan(id)).toEqual({ ada_perbandingan: false, daftar: [] });
  });

  it('website lama yang tidak memintanya tetap mendapat satu draf ke vendor yang sama seperti dulu', async () => {
    const { minta, agen, setujuiBerdua, baca, bandingkan } = await mulai();
    const { id } = (await minta<Rencana>('POST', '/api/rencana', { contoh: true })).data;
    await agen(id);
    await setujuiBerdua(id, { objek: 'batas_pesta' });
    await agen(id);
    const [draf, ...lain] = (await baca(id)).pesan_vendor;
    expect(lain).toHaveLength(0);
    expect(draf).toMatchObject({ vendor_nama_bebas: RASA_ASRI, status: 'draf' });
    expect(draf!.kelompok_id ?? null).toBeNull();
    await setujuiBerdua(id, { objek: 'pesan_vendor', objek_id: draf!.id });
    expect((await minta('POST', `/api/pesan/${draf!.id}/kirim`)).status).toBe(200);
    const hasil = await agen(id);
    expect(hasil.data.perbandingan_vendor).toBeUndefined();
    expect(hasil.aksi_disarankan.some((a) => a.id === 'tawar_vendor')).toBe(false);
    expect((await bandingkan(id)).ada_perbandingan).toBe(false);
    expect(pesta300((await baca(id)).skenario)).toMatchObject({ biaya_pesta: 135_000_000, bulan_menunggu: 23 });
  });

  it('kota tanpa beberapa katering simulasi memakai satu pesan dan menjelaskan alasannya', async () => {
    const { sampaiDraf, baca } = await mulai();
    const { id, langkah } = await sampaiDraf('Kota Tangerang');
    expect(langkah.data.catatan).toContain('Kota Tangerang');
    expect((await baca(id)).pesan_vendor).toHaveLength(1);
  });
});
