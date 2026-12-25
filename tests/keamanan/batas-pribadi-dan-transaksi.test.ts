import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananSupabase } from '../../src/basisdata/penyimpanan-supabase.js';
import { dataContohDemoPrd } from '../../src/layanan/inti.js';
import {
  buatSupabaseUji,
  KUNCI_PUBLIK_UJI,
  KUNCI_SERVER_UJI,
  URL_UJI,
} from '../bantuan/supabase-uji.js';

const RARA = '00000000-0000-4000-8000-00000000000a';
const BIMA = '00000000-0000-4000-8000-00000000000b';
const BATAS_BIMA = 97_654_321;
const BATAS_RARA = 150_000_000;

type Benturan = { kode: string; pihak_terkait: string };
type Skenario = { biaya_pesta: number; detail_hitung: { benturan: Benturan[] } };
type Pihak = { id: string; peran: string; nama: string };
type Rencana = { id: string; versi: number; pihak: Pihak[]; skenario: Skenario[] };

const offline = async () => {
  throw new Error('AI offline di CI');
};
const aksesRara = { userId: RARA, tokenAkses: RARA };

let supabase: Awaited<ReturnType<typeof buatSupabaseUji>>;
/** Permintaan ke basis data yang cocok akan digagalkan, untuk meniru gangguan sesaat. */
let gagalkan: ((permintaan: Request) => boolean) | null = null;

beforeAll(async () => {
  supabase = await buatSupabaseUji();
  await supabase.tambahPengguna(RARA, BIMA);
  vi.stubEnv('SUPABASE_URL', URL_UJI);
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', KUNCI_PUBLIK_UJI);
  vi.stubEnv('SUPABASE_SECRET_KEY', KUNCI_SERVER_UJI);
  vi.stubGlobal('fetch', async (masukan: RequestInfo | URL, init?: RequestInit) => {
    const permintaan = new Request(masukan, init);
    if (gagalkan?.(permintaan)) {
      return Response.json({ code: '57014', message: 'gangguan buatan' }, { status: 500 });
    }
    return supabase.fetch(permintaan);
  });
}, 60_000);
afterEach(() => {
  gagalkan = null;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await supabase.db.close();
});

const bacaTabel = (tabel: string) => (permintaan: Request) =>
  permintaan.method === 'GET' && new URL(permintaan.url).pathname.endsWith(`/${tabel}`);

function siapkanApp(llm = new PenyediaLlmGanda(offline, offline, false)) {
  const app = buatAplikasi({
    penyimpanan: new PenyimpananSupabase(),
    llm,
    verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
  });
  return async <T = Record<string, unknown>>(metode: string, jalur: string, pengguna: string, isi?: unknown) => {
    const res = await app.request(jalur, {
      method: metode,
      headers: { Authorization: `Bearer ${pengguna}`, 'Content-Type': 'application/json' },
      body: isi === undefined ? undefined : JSON.stringify(isi),
    });
    const teks = await res.text();
    const json = JSON.parse(teks) as { data: T; kode?: string; pesan?: string };
    return { status: res.status, teks, ...json };
  };
}

/** Rencana dua perangkat. Rara dan Bima masing-masing mengisi batas pribadinya sendiri. */
async function rencanaBerdua() {
  const minta = siapkanApp();
  const { data: baru } = await minta<Rencana>('POST', '/api/rencana', RARA, { contoh: true });
  const { data: undangan } = await minta<{ kode: string }>('POST', `/api/rencana/${baru.id}/undangan-pasangan`, RARA);
  await minta('POST', '/api/rencana/gabung', BIMA, { kode: undangan.kode });
  const pihak = (peran: string) => baru.pihak.find((p) => p.peran === peran)!;
  for (const [pengguna, milik, batas] of [
    [RARA, pihak('calon_a'), BATAS_RARA],
    [BIMA, pihak('calon_b'), BATAS_BIMA],
  ] as const) {
    const simpan = await minta('PUT', `/api/rencana/${baru.id}/masukan`, pengguna, {
      pihak_id: milik.id,
      wajib: ['akad'],
      bisa_ditawar: [],
      batas_rahasia: batas,
    });
    expect(simpan.status, simpan.pesan).toBe(200);
  }
  const hitung = async (pengguna: string, biayaPesta: number) => {
    const hasil = await minta<{ skenario: Skenario[] }>('POST', `/api/rencana/${baru.id}/skenario`, pengguna, {
      harga_per_tamu: 0,
      kebutuhan_lain: biayaPesta,
      pilihan_tamu: [1],
    });
    expect(hasil.status, hasil.pesan).toBeLessThan(300);
    return hasil.data.skenario;
  };
  return { minta, id: baru.id, hitung, namaRara: pihak('calon_a').nama, namaBima: pihak('calon_b').nama };
}

const peringatanPribadi = (skenario: Skenario[]) =>
  skenario.flatMap((s) => s.detail_hitung.benturan).filter((b) => b.kode === 'LEWAT_BATAS_PRIBADI');

describe('N1: batas pribadi pasangan tidak bisa ditebak dari peringatan', () => {
  it('jawaban untuk Rara sama saja di bawah maupun di atas batas Bima', async () => {
    const { hitung } = await rencanaBerdua();
    for (const biaya of [BATAS_BIMA, BATAS_BIMA + 1]) {
      expect(peringatanPribadi(await hitung(RARA, biaya)), `biaya ${biaya}`).toEqual([]);
    }
  }, 60_000);

  it('pemilik batas tetap diperingatkan, juga untuk skenario yang dihitung pasangannya', async () => {
    const { minta, id, hitung, namaRara, namaBima } = await rencanaBerdua();
    const daftarNama = (skenario: Skenario[]) => new Set(peringatanPribadi(skenario).map((b) => b.pihak_terkait));
    expect(daftarNama(await hitung(RARA, BATAS_RARA + 1))).toEqual(new Set([namaRara]));

    const baca = async (pengguna: string) =>
      (await minta<Rencana>('GET', `/api/rencana/${id}`, pengguna)).data.skenario;
    expect(daftarNama(await baca(BIMA))).toEqual(new Set([namaBima]));
    expect(daftarNama(await baca(RARA))).toEqual(new Set([namaRara]));

    const keluarga = await minta('GET', `/api/rencana/${id}/ringkasan-keluarga`, RARA);
    expect(keluarga.status, keluarga.pesan).toBe(200);
    expect(keluarga.teks).not.toContain('LEWAT_BATAS_PRIBADI');
  }, 60_000);

  it('peringatan pribadi tidak tersimpan di skenario maupun riwayat agen', async () => {
    const { id, hitung } = await rencanaBerdua();
    const llm = new PenyediaLlmGanda(offline, offline, false);
    const hasilAlat: string[] = [];
    llm.jalankanLoopAlat = async ({ eksekutor }) => {
      for (const alat of ['hitung_skenario', 'cari_benturan'] as const) {
        hasilAlat.push(JSON.stringify(await eksekutor(alat, {})));
      }
      return { berhasil: true, ringkasan: 'Selesai.', alatDipanggil: [], penyediaDipakai: 'agnes', modeCadangan: false };
    };
    const agen = await siapkanApp(llm)('POST', `/api/rencana/${id}/agen/jalankan`, BIMA, {});
    expect(agen.status, agen.pesan).toBeLessThan(300);
    expect(hasilAlat).toHaveLength(2);
    await hitung(BIMA, BATAS_RARA + 1);
    const { rows } = await supabase.db.query<{ isi: string }>(
      `select detail_hitung::text as isi from public.skenario where rencana_id = $1
       union all select hasil::text from public.riwayat_agen where rencana_id = $1`,
      [id],
    );
    expect(rows.length).toBeGreaterThanOrEqual(3); // Satu skenario dan catatan kedua alat
    for (const { isi } of rows) expect(isi).not.toMatch(/LEWAT_BATAS_PRIBADI|Batas dana pribadi/);
  }, 60_000);

  it('pesan vendor tidak ditolak karena memuat angka batas pasangan', async () => {
    const { minta, id } = await rencanaBerdua();
    const tulis = (pengguna: string) =>
      minta('POST', `/api/rencana/${id}/pesan`, pengguna, { isi: 'Apakah Rp97.654.321 sudah termasuk pajak?' });
    const olehRara = await tulis(RARA);
    expect(olehRara.status, olehRara.pesan).toBe(201);
    expect((await tulis(BIMA)).status).toBe(400); // Batasnya sendiri tetap dijaga
  }, 60_000);

  it('peringatan yang telanjur tersimpan tidak ikut terbaca, lalu dibersihkan migrasi', async () => {
    const lama = await buatSupabaseUji({ sampaiMigrasi: '202612240003_perketat_izin_tulis.sql' });
    await lama.tambahPengguna(RARA);
    const { rows } = await lama.db.query<{ id: string }>(
      `insert into public.rencana (pemilik, kota_kab, batas_tunggu_bulan) values ($1, 'Kab. Bogor', 20) returning id`,
      [RARA],
    );
    const benturan = [{ kode: 'LEWAT_BATAS_TUNGGU_KPR' }, { kode: 'LEWAT_BATAS_PRIBADI', pihak_terkait: 'Bima' }];
    await lama.db.query(
      `insert into public.skenario (rencana_id, versi, label, jumlah_tamu, biaya_pesta, sisa_dana, cicilan_awal, cicilan_lanjut, detail_hitung)
       values ($1, 1, 'x', 300, 1, 1, 1, 1, $2::jsonb)`,
      [rows[0]!.id, JSON.stringify({ sanggup_dibayar: true, benturan })],
    );
    await lama.migrasiSisa();
    const sesudah = await lama.db.query<{ detail_hitung: unknown }>('select detail_hitung from public.skenario');
    expect(sesudah.rows[0]!.detail_hitung).toEqual({
      sanggup_dibayar: true,
      benturan: [{ kode: 'LEWAT_BATAS_TUNGGU_KPR' }],
    });
    await lama.db.close();

    const { minta, id, hitung } = await rencanaBerdua();
    await hitung(RARA, 1);
    await supabase.db.query(
      `update public.skenario set detail_hitung = jsonb_set(detail_hitung, '{benturan}', $2::jsonb) where rencana_id = $1`,
      [id, JSON.stringify(benturan)],
    );
    const dibaca = await minta<Rencana>('GET', `/api/rencana/${id}`, RARA);
    expect(peringatanPribadi(dibaca.data.skenario)).toEqual([]);
  }, 60_000);
});

describe('N3: galat baca dilaporkan, bukan dianggap data kosong', () => {
  it.each(['pihak', 'profil_dana', 'rencana_kpr', 'skenario', 'persetujuan', 'pesan_vendor', 'masukan'])(
    'gagal membaca %s menghasilkan 500',
    async (tabel) => {
      const minta = siapkanApp();
      const { data } = await minta<Rencana>('POST', '/api/rencana', RARA, { contoh: true });
      gagalkan = bacaTabel(tabel);
      const hasil = await minta('GET', `/api/rencana/${data.id}`, RARA);
      expect(hasil.status).toBe(500);
      expect(hasil.teks).not.toContain('gangguan buatan');
    },
    60_000,
  );
});

describe('N4: mengganti isi berhasil seluruhnya atau tidak sama sekali', () => {
  const penyimpanan = new PenyimpananSupabase();
  const buatRencana = () => penyimpanan.buatRencana(aksesRara, { ...dataContohDemoPrd(), mode_demo: true });
  const biaya = (nilai: number) => ({ jenis: 'lembur', nilai, kutipan: 'Lembur', perlu_ditanyakan: false });
  const biayaTidakSah = { ...biaya(1), nilai: -1 }; // Ditolak oleh aturan tabel, setelah penghapusan berjalan

  async function penawaranBerisi(nilai: number) {
    const { id } = await buatRencana();
    const penawaran = await penyimpanan.simpanPenawaran(aksesRara, {
      rencana_id: id,
      pesan_id: null,
      vendor_nama: 'Vendor Uji',
      kategori: 'katering',
      sumber: 'manual',
      isi_asli: 'Lembur',
    });
    await penyimpanan.simpanDaftarBiaya(aksesRara, penawaran.id, [biaya(nilai)]);
    const nilaiTersimpan = async () =>
      (await penyimpanan.ambilPenawaranById(aksesRara, penawaran.id))!.biaya.map((b) => b.nilai);
    return { id: penawaran.id, nilaiTersimpan };
  }

  it('biaya lama tetap ada bila isi baru gagal disimpan', async () => {
    const { id, nilaiTersimpan } = await penawaranBerisi(5_000_000);
    await expect(penyimpanan.simpanDaftarBiaya(aksesRara, id, [biaya(7), biayaTidakSah])).rejects.toThrow();
    expect(await nilaiTersimpan()).toEqual([5_000_000]);
  }, 60_000);

  it('menyimpan biaya berkali-kali secara serentak tidak menggandakannya', async () => {
    const { id, nilaiTersimpan } = await penawaranBerisi(5_000_000);
    await Promise.all(
      Array.from({ length: 6 }, () => penyimpanan.simpanDaftarBiaya(aksesRara, id, [biaya(8_000_000)])),
    );
    expect(await nilaiTersimpan()).toEqual([8_000_000]);
    await penyimpanan.simpanDaftarBiaya(aksesRara, id, []);
    expect(await nilaiTersimpan()).toEqual([]);
  }, 60_000);

  it('enam hitungan skenario serentak tetap menghasilkan tiga skenario', async () => {
    const minta = siapkanApp();
    const { id } = await buatRencana();
    const hasil = await Promise.all(
      Array.from({ length: 6 }, () => minta('POST', `/api/rencana/${id}/skenario`, RARA, {})),
    );
    expect(hasil.map((h) => h.status).every((s) => s < 300)).toBe(true);
    expect((await penyimpanan.ambilRencanaLengkap(aksesRara, id))!.skenario).toHaveLength(3);
  }, 60_000);

  it('atur ulang mengembalikan isi contoh dengan ID dan urutan pihak yang sama', async () => {
    const awal = await buatRencana();
    await penyimpanan.simpanPengaturanPesta(aksesRara, awal.id, {
      target_tamu: 77,
      harga_per_tamu: 1,
      kebutuhan_lain: 1,
    });
    const hasil = await penyimpanan.resetRencanaKeDemo(aksesRara, awal.id, dataContohDemoPrd());
    const isi = (r: typeof awal) => ({
      id: r.id,
      versi: r.versi,
      target_tamu: r.target_tamu,
      profil_dana: r.profil_dana,
      rencana_kpr: r.rencana_kpr,
      pihak: r.pihak.map(({ peran, nama, masukan }) => ({ peran, nama, masukan })),
    });
    expect(isi(hasil)).toEqual(isi(awal));
  }, 60_000);

  it('rencana lama tetap utuh bila atur ulang gagal di tengah', async () => {
    const awal = await buatRencana();
    const contoh = dataContohDemoPrd();
    const rusak = { ...contoh, profil_dana: { ...contoh.profil_dana!, tabungan: -1 } };
    await expect(penyimpanan.resetRencanaKeDemo(aksesRara, awal.id, rusak)).rejects.toThrow();
    expect(await penyimpanan.ambilRencanaLengkap(aksesRara, awal.id)).toEqual(awal);
  }, 60_000);

  it('orang lain tidak bisa mengganti isi lewat fungsi, dan pengguna tidak bisa memanggilnya langsung', async () => {
    const { id } = await buatRencana();
    await expect(
      supabase.db.query(`select public.ganti_skenario($1, 1, $2, '[]'::jsonb)`, [id, BIMA]),
    ).rejects.toThrow('TIDAK_BERWENANG');
    await expect(
      supabase.db.query(`select public.atur_ulang_rencana_contoh($1, $2, '{}'::jsonb)`, [id, BIMA]),
    ).rejects.toThrow('TIDAK_BERWENANG');
    const izin = await supabase.db.query<{ boleh: boolean }>(
      `select has_function_privilege(r, f, 'execute') as boleh
         from unnest(array['anon', 'authenticated']) r,
              unnest(array['public.ganti_biaya(uuid, uuid, jsonb)',
                           'public.ganti_skenario(uuid, integer, uuid, jsonb)',
                           'public.atur_ulang_rencana_contoh(uuid, uuid, jsonb)']) f`,
    );
    expect(izin.rows.map((b) => b.boleh)).toEqual(Array(6).fill(false));
  }, 60_000);
});
