import { afterEach, describe, expect, it, vi } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';

type Json = Record<string, unknown>;
type Rencana = {
  id: string;
  versi: number;
  mode_demo: boolean;
  target_tamu: number;
  profil_dana: unknown;
  rencana_kpr: unknown;
  pihak: Array<{ id: string; peran: string }>;
  skenario: Array<{ id: string; jumlah_tamu: number; detail_hitung: { sanggup_dibayar: boolean } }>;
};

function siapkan() {
  const penyimpanan = new PenyimpananMemori();
  const gagal = async () => {
    throw new Error('AI offline di CI');
  };
  const app = buatAplikasi({
    penyimpanan,
    llm: new PenyediaLlmGanda(gagal, gagal, false),
    verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
  });
  const minta = async (method: string, jalur: string, token: string, body?: unknown, kunci?: string) => {
    const res = await app.request(jalur, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(kunci ? { 'Idempotency-Key': kunci } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json()) as { data: Json; kode?: string };
    return { status: res.status, kode: json.kode, data: json.data };
  };
  const baca = async (id: string, token = 'a') =>
    (await minta('GET', `/api/rencana/${id}`, token)).data as unknown as Rencana;
  const contoh = async () =>
    (await minta('POST', '/api/rencana', 'a', { contoh: true })).data as unknown as Rencana;
  const setujui = (r: Rencana, peran: string, objek: string, objekId?: string) =>
    minta('POST', `/api/rencana/${r.id}/persetujuan`, 'a', {
      pihak_id: r.pihak.find((p) => p.peran === peran)?.id,
      versi: r.versi,
      objek,
      objek_id: objekId,
      keputusan: 'setuju',
    });
  const agen = (id: string) => minta('POST', `/api/rencana/${id}/agen/jalankan`, 'a', {});

  /** Rencana contoh sampai draf pesan siap disetujui. */
  const sampaiDraf = async () => {
    const r = await contoh();
    await agen(r.id);
    for (const p of ['calon_a', 'calon_b']) await setujui(r, p, 'batas_pesta');
    const hasil = await agen(r.id);
    const draf = (hasil.data.data as { draf_pesan: { id: string } }).draf_pesan;
    return { r, draf };
  };
  return { penyimpanan, minta, baca, contoh, setujui, agen, sampaiDraf };
}

afterEach(() => vi.useRealTimers());

describe('T1-01: yang dikirim sama dengan yang disetujui', () => {
  it('menolak penerima yang diganti setelah disetujui berdua', async () => {
    const { minta, setujui, sampaiDraf } = siapkan();
    const { r, draf } = await sampaiDraf();
    for (const p of ['calon_a', 'calon_b']) await setujui(r, p, 'pesan_vendor', draf.id);

    const ganti = await minta(
      'POST',
      `/api/pesan/${draf.id}/kirim`,
      'a',
      { saluran: 'email_resend', email_tujuan: 'orang-lain@contoh.test' },
      'kirim-ganti',
    );
    expect(ganti).toMatchObject({ status: 409, kode: 'BELUM_DISETUJUI' });

    const sama = await minta('POST', `/api/pesan/${draf.id}/kirim`, 'a', undefined, 'kirim-asli');
    expect(sama.data).toMatchObject({ status: 'terkirim', saluran: 'simulasi' });
  });

  it('persetujuan pesan harus menyebut pesannya', async () => {
    const { setujui, sampaiDraf } = siapkan();
    const { r } = await sampaiDraf();
    expect((await setujui(r, 'calon_a', 'pesan_vendor')).status).toBe(400);
  });
});

describe('T1-02: rencana terkunci hanya bila pilihannya sama', () => {
  it('menolak kunci saat kedua calon memilih skenario berbeda', async () => {
    const { penyimpanan, minta, baca, setujui, agen, sampaiDraf } = siapkan();
    const { r, draf } = await sampaiDraf();
    for (const p of ['calon_a', 'calon_b']) await setujui(r, p, 'pesan_vendor', draf.id);
    await minta('POST', `/api/pesan/${draf.id}/kirim`, 'a', undefined, 'kirim-kunci');
    await agen(r.id);
    const siap = await baca(r.id);
    const [satu, dua] = siap.skenario;

    expect((await setujui(siap, 'calon_a', 'rencana_akhir', satu!.id)).status).toBe(201);
    expect((await setujui(siap, 'calon_b', 'rencana_akhir', dua!.id)).status).toBe(201);
    const kunci = () => minta('POST', `/api/rencana/${r.id}/kunci`, 'a', { versi: siap.versi });
    expect(await kunci()).toMatchObject({ status: 409, kode: 'BELUM_DISETUJUI' });
    // Lapis kedua, meniru fungsi SQL kunci_rencana
    await expect(
      penyimpanan.kunciRencanaAtomik({ userId: 'a' }, r.id, siap.versi),
    ).rejects.toMatchObject({ kode: 'BELUM_DISETUJUI' });

    await setujui(siap, 'calon_b', 'rencana_akhir', satu!.id);
    expect((await kunci()).data.status).toBe('TERKUNCI');
  });
});

describe('T1-03 dan T1-11: masa simpan dan hapus data', () => {
  it('hanya rencana contoh yang dihapus setelah 7 hari', async () => {
    const { penyimpanan, minta, contoh } = siapkan();
    const demo = await contoh();
    const nyata = (await minta('POST', '/api/rencana', 'a', { nama_calon_a: 'Alya' })).data;
    vi.useFakeTimers({ now: Date.now() + 8 * 86_400_000, toFake: ['Date'] });
    expect((await penyimpanan.cekKesehatan()).kedaluwarsa_dibersihkan).toBe(1);
    expect((await minta('GET', `/api/rencana/${demo.id}`, 'a')).status).toBe(404);
    expect((await minta('GET', `/api/rencana/${nyata.id}`, 'a')).status).toBe(200);
  });

  it('atur ulang tidak menimpa rencana sungguhan', async () => {
    const { minta, baca } = siapkan();
    const r = (await minta('POST', '/api/rencana', 'a', { kota_kab: 'Kota Depok' })).data;
    expect((await minta('POST', `/api/rencana/${r.id}/atur-ulang`, 'a')).status).toBe(403);
    expect(await baca(String(r.id))).toMatchObject({ mode_demo: false, kota_kab: 'Kota Depok' });
  });

  it('hanya pembuat yang bisa menghapus, dan tautannya ikut mati', async () => {
    const { minta } = siapkan();
    const r = (await minta('POST', '/api/rencana', 'a', {})).data;
    const undangan = (await minta('POST', `/api/rencana/${r.id}/undangan-pasangan`, 'a')).data;
    const portal = (await minta('POST', `/api/rencana/${r.id}/portal-vendor/kode`, 'a')).data;
    await minta('POST', '/api/rencana/gabung', 'b', { kode: undangan.kode });

    expect((await minta('DELETE', `/api/rencana/${r.id}`, 'orang-lain')).status).toBe(404);
    expect((await minta('DELETE', `/api/rencana/${r.id}`, 'b')).status).toBe(403);
    expect((await minta('DELETE', `/api/rencana/${r.id}`, 'a')).status).toBe(200);
    expect((await minta('GET', `/api/rencana/${r.id}`, 'b')).status).toBe(404);
    const ruang = `/api/portal-vendor/ruang?kode=${String(portal.kode_portal)}`;
    expect((await minta('GET', ruang, 'vendor')).status).toBe(404);
  });
});

describe('T1-06: portal tahu apakah ini rencana contoh', () => {
  it('mengirim mode_demo ke ruang portal', async () => {
    const { minta, contoh } = siapkan();
    const demo = await contoh();
    const nyata = (await minta('POST', '/api/rencana', 'a', {})).data;
    for (const [id, harapan] of [[demo.id, true], [nyata.id, false]] as const) {
      const { data } = await minta('POST', `/api/rencana/${String(id)}/portal-vendor/kode`, 'a');
      const ruang = await minta('GET', `/api/portal-vendor/ruang?kode=${String(data.kode_portal)}`, 'v');
      expect(ruang.data.mode_demo).toBe(harapan);
    }
  });
});

describe('T1-07: dana darurat dijaga di backend', () => {
  it('menolak persetujuan yang memakai dana darurat', async () => {
    const { minta, baca, contoh, setujui, agen } = siapkan();
    const r = await contoh();
    await agen(r.id);
    await minta('PUT', `/api/rencana/${r.id}/pesta`, 'a', {
      target_tamu: 900,
      harga_per_tamu: 500_000,
      kebutuhan_lain: 60_000_000,
    });
    await minta('POST', `/api/rencana/${r.id}/skenario`, 'a', {});
    const baru = await baca(r.id);
    const mahal = baru.skenario.find((s) => s.jumlah_tamu === 900)!;
    expect(mahal.detail_hitung.sanggup_dibayar).toBe(false);
    expect((await setujui(baru, 'calon_a', 'batas_pesta')).status).toBe(400);
    expect((await setujui(baru, 'calon_a', 'rencana_akhir', mahal.id)).status).toBe(400);
  });

  it('menolak pilihan yang tidak ada di versi ini', async () => {
    const { contoh, setujui, agen } = siapkan();
    const r = await contoh();
    await agen(r.id);
    const acak = '99999999-9999-4999-8999-999999999999';
    expect((await setujui(r, 'calon_a', 'rencana_akhir', acak)).status).toBe(400);
  });
});

describe('T1-08: rencana sungguhan tidak diisi angka karangan', () => {
  it('profil kosong sampai diisi, lalu bisa dihitung', async () => {
    const { minta, baca, agen } = siapkan();
    const r = (await minta('POST', '/api/rencana', 'a', {})).data;
    expect(await baca(String(r.id))).toMatchObject({ profil_dana: null, rencana_kpr: null });
    expect((await agen(String(r.id))).status).toBe(400);

    await minta('PUT', `/api/rencana/${r.id}/profil`, 'a', {
      tabungan: 200_000_000,
      dana_darurat: 30_000_000,
      setoran_bulanan: 6_000_000,
      gaji_gabungan: 18_000_000,
    });
    await minta('PUT', `/api/rencana/${r.id}/kpr`, 'a', { harga_rumah: 500_000_000, biaya_awal: 30_000_000 });
    expect((await agen(String(r.id))).data.status_akhir).toBe('MENUNGGU_BATAS');
  });
});
