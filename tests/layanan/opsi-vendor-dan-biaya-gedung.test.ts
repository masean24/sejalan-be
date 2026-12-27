import { describe, expect, it } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';

type Json = Record<string, unknown>;
type Pihak = { id: string; peran: string; masukan: { batas_rahasia?: number } | null };
type Skenario = {
  id: string;
  jumlah_tamu: number;
  biaya_pesta: number;
  bulan_menunggu: number | null;
  detail_hitung: { biaya_gedung?: number; sanggup_dibayar: boolean };
};
type Rencana = {
  id: string;
  versi: number;
  status: string;
  kota_kab: string;
  biaya_gedung: number;
  kebutuhan_lain: number;
  pihak: Pihak[];
  skenario: Skenario[];
};
type OpsiVendor = {
  rencana_id: string;
  kota_kab: string;
  jumlah_tamu: number;
  mode_demo: boolean;
  batas_anggaran_pesta: number | null;
  biaya_gedung_rencana: number;
  kebutuhan_lain_rencana: number;
  kandidat_simulasi: Array<{
    id: string;
    nama: string;
    kategori: string;
    masuk_kriteria: boolean | null;
    alasan_kriteria: string;
    bisa_ditanyai_bersama: boolean;
  }>;
  acuan_vendor_nyata: Array<{
    nama_item: string;
    kategori: string;
    masuk_kriteria: boolean | null;
    alasan_kriteria: string;
  }>;
  kombinasi_paket: Array<{ nama_paket: string; estimasi_min: number; sesuai_batas: boolean }>;
};

const KATERING_BOGOR_2 = '11111111-1111-4111-8111-111111111107';
const KATERING_BOGOR_3 = '11111111-1111-4111-8111-111111111108';
const GEDUNG_BOGOR = '11111111-1111-4111-8111-111111111102';
const KATERING_DEPOK = '11111111-1111-4111-8111-111111111104';

const gagalLlm = async () => {
  throw new Error('AI offline di CI');
};

function siapkan() {
  const penyimpanan = new PenyimpananMemori();
  const app = buatAplikasi({
    penyimpanan,
    llm: new PenyediaLlmGanda(gagalLlm, gagalLlm, false),
    verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
  });

  const minta = async <T = Json>(
    metode: string,
    jalur: string,
    pengguna: string,
    isi?: unknown,
  ) => {
    const res = await app.request(jalur, {
      method: metode,
      headers: {
        Authorization: `Bearer ${pengguna}`,
        ...(isi === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: isi === undefined ? undefined : JSON.stringify(isi),
    });
    const teks = await res.text();
    const json = JSON.parse(teks) as { ok: boolean; data: T; kode?: string; pesan?: string };
    return { status: res.status, teks, ...json };
  };

  const baca = async (id: string, pengguna = 'pemilik') =>
    (await minta<Rencana>('GET', `/api/rencana/${id}`, pengguna)).data;

  const setujuiBatas = async (id: string, penggunaA = 'pemilik', penggunaB = 'pemilik') => {
    const r = await baca(id, penggunaA);
    for (const [peran, pengguna] of [
      ['calon_a', penggunaA],
      ['calon_b', penggunaB],
    ] as const) {
      const pihak = r.pihak.find((p) => p.peran === peran)!;
      const res = await minta('POST', `/api/rencana/${id}/persetujuan`, pengguna, {
        pihak_id: pihak.id,
        versi: r.versi,
        objek: 'batas_pesta',
        keputusan: 'setuju',
      });
      expect(res.status, res.pesan).toBe(201);
    }
  };

  const demoSiapPilihVendor = async () => {
    const buat = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });
    expect(buat.status).toBe(201);
    const langkah1 = await minta('POST', `/api/rencana/${buat.data.id}/agen/jalankan`, 'pemilik', {});
    expect(langkah1.status).toBe(200);
    await setujuiBatas(buat.data.id);
    return buat.data;
  };

  const rencanaNyataSiapPilihVendor = async () => {
    const buat = await minta<Rencana>('POST', '/api/rencana', 'pemilik', {
      kota_kab: 'Kab. Bogor',
      target_tamu: 300,
      harga_per_tamu: 200_000,
      biaya_gedung: 20_000_000,
      kebutuhan_lain: 40_000_000,
      batas_tunggu_bulan: 20,
    });
    expect(buat.status).toBe(201);
    const undangan = await minta<{ kode: string }>(
      'POST',
      `/api/rencana/${buat.data.id}/undangan-pasangan`,
      'pemilik',
    );
    expect(undangan.status).toBe(201);
    const gabung = await minta('POST', '/api/rencana/gabung', 'pasangan', {
      kode: undangan.data.kode,
    });
    expect(gabung.status).toBe(200);
    await minta('PUT', `/api/rencana/${buat.data.id}/profil`, 'pemilik', {
      tabungan: 180_000_000,
      dana_darurat: 30_000_000,
      setoran_bulanan: 5_000_000,
      gaji_gabungan: 13_500_000,
      cicilan_lain: 0,
    });
    await minta('PUT', `/api/rencana/${buat.data.id}/kpr`, 'pemilik', {
      harga_rumah: 500_000_000,
      biaya_awal: 30_000_000,
    });
    const langkah1 = await minta('POST', `/api/rencana/${buat.data.id}/agen/jalankan`, 'pemilik', {});
    expect(langkah1.status).toBe(200);
    await setujuiBatas(buat.data.id, 'pemilik', 'pasangan');
    return buat.data;
  };

  return { minta, baca, demoSiapPilihVendor, rencanaNyataSiapPilihVendor };
}

describe('biaya_gedung (Opsi B)', () => {
  it('rencana contoh memecah biaya_gedung Rp25 juta + kebutuhan_lain Rp35 juta dengan total 300 tamu tetap Rp120 juta (20 bulan)', async () => {
    const { minta } = siapkan();
    const buat = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });
    expect(buat.status).toBe(201);
    expect(buat.data.biaya_gedung).toBe(25_000_000);
    expect(buat.data.kebutuhan_lain).toBe(35_000_000);

    const hitung = await minta<{ skenario: Skenario[] }>(
      'POST',
      `/api/rencana/${buat.data.id}/skenario`,
      'pemilik',
      {},
    );
    expect(hitung.status).toBe(200);
    const s300 = hitung.data.skenario.find((s) => s.jumlah_tamu === 300)!;
    expect(s300.biaya_pesta).toBe(120_000_000);
    expect(s300.bulan_menunggu).toBe(20);
    expect(s300.detail_hitung.biaya_gedung).toBe(25_000_000);
  });

  it('mengubah biaya_gedung menaikkan versi dan hitungan; tidak mengirimnya mempertahankan nilai lama', async () => {
    const { minta, baca } = siapkan();
    const buat = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });

    const ubah = await minta<{ versi: number }>('PUT', `/api/rencana/${buat.data.id}/pesta`, 'pemilik', {
      target_tamu: 300,
      harga_per_tamu: 200_000,
      biaya_gedung: 40_000_000,
      kebutuhan_lain: 35_000_000,
    });
    expect(ubah.status).toBe(200);
    expect(ubah.data.versi).toBe(buat.data.versi + 1);

    const hitung = await minta<{ skenario: Skenario[] }>(
      'POST',
      `/api/rencana/${buat.data.id}/skenario`,
      'pemilik',
      {},
    );
    expect(hitung.data.skenario.find((s) => s.jumlah_tamu === 300)?.biaya_pesta).toBe(135_000_000);

    const tanpaGedung = await minta<{ versi: number }>(
      'PUT',
      `/api/rencana/${buat.data.id}/pesta`,
      'pemilik',
      {
        target_tamu: 250,
        harga_per_tamu: 200_000,
        kebutuhan_lain: 35_000_000,
      },
    );
    expect(tanpaGedung.status).toBe(200);
    expect((await baca(buat.data.id)).biaya_gedung).toBe(40_000_000);
  });
});

describe('GET /api/rencana/:id/opsi-vendor', () => {
  it('mengembalikan kandidat simulasi, acuan nyata, kombinasi paket, filter kategori, tanpa membocorkan batas_rahasia', async () => {
    const { minta } = siapkan();
    const buat = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });
    // Set nilai batas rahasia unik untuk memastikan tidak bocor
    const pihakA = buat.data.pihak.find((p) => p.peran === 'calon_a')!;
    await minta('PUT', `/api/rencana/${buat.data.id}/masukan`, 'pemilik', {
      pihak_id: pihakA.id,
      wajib: ['Dana darurat aman'],
      bisa_ditawar: [],
      batas_rahasia: 123_456_789,
    });

    const semua = await minta<OpsiVendor>('GET', `/api/rencana/${buat.data.id}/opsi-vendor`, 'pemilik');
    expect(semua.status).toBe(200);
    expect(semua.data.batas_anggaran_pesta).toBe(120_000_000);
    expect(semua.data.biaya_gedung_rencana).toBe(25_000_000);
    expect(semua.data.kebutuhan_lain_rencana).toBe(35_000_000);
    expect(semua.data.kandidat_simulasi.length).toBeGreaterThanOrEqual(3);
    expect(semua.data.acuan_vendor_nyata.some((a) => a.kategori === 'gedung')).toBe(true);
    expect(semua.data.acuan_vendor_nyata.some((a) => a.kategori === 'katering')).toBe(true);
    expect(semua.data.kombinasi_paket.length).toBeGreaterThan(0);
    expect(semua.teks).not.toContain('123456789');
    expect(semua.teks).not.toContain('123.456.789');

    const gedung = await minta<OpsiVendor>(
      'GET',
      `/api/rencana/${buat.data.id}/opsi-vendor?kategori=gedung`,
      'pemilik',
    );
    expect(gedung.status).toBe(200);
    expect(gedung.data.kandidat_simulasi.every((v) => v.kategori === 'gedung')).toBe(true);
    expect(gedung.data.acuan_vendor_nyata.every((a) => a.kategori === 'gedung')).toBe(true);

    const orangLain = await minta('GET', `/api/rencana/${buat.data.id}/opsi-vendor`, 'penyusup');
    expect(orangLain.status).toBe(404);
  });
});

describe('Human memilih vendor sebelum agen menyusun draf chat', () => {
  it('vendor_ids 2 katering simulasi spesifik hanya membuat 2 draf untuk keduanya dengan kelompok_id sama', async () => {
    const { minta, demoSiapPilihVendor } = siapkan();
    const r = await demoSiapPilihVendor();

    const hasil = await minta<{
      status_akhir: string;
      data: { kelompok_id: string; draf_kelompok: Array<{ vendor_id: string; kelompok_id: string }> };
    }>('POST', `/api/rencana/${r.id}/agen/jalankan`, 'pemilik', {
      vendor_ids: [KATERING_BOGOR_2, KATERING_BOGOR_3],
    });
    expect(hasil.status, hasil.pesan).toBe(200);
    expect(hasil.data.status_akhir).toBe('MENUNGGU_IZIN_KIRIM');
    expect(hasil.data.data.draf_kelompok).toHaveLength(2);
    expect(hasil.data.data.draf_kelompok.map((d) => d.vendor_id)).toEqual([
      KATERING_BOGOR_2,
      KATERING_BOGOR_3,
    ]);
    expect(new Set(hasil.data.data.draf_kelompok.map((d) => d.kelompok_id)).size).toBe(1);
  });

  it('vendor_ids 1 vendor gedung membuat 1 draf khusus venue/gedung dan berhenti di gerbang manusia', async () => {
    const { minta, demoSiapPilihVendor } = siapkan();
    const r = await demoSiapPilihVendor();

    const hasil = await minta<{
      status_akhir: string;
      data: { draf_pesan: { vendor_id: string; vendor_nama_bebas: string; isi: string } };
    }>('POST', `/api/rencana/${r.id}/agen/jalankan`, 'pemilik', {
      vendor_ids: [GEDUNG_BOGOR],
    });
    expect(hasil.status, hasil.pesan).toBe(200);
    expect(hasil.data.status_akhir).toBe('MENUNGGU_IZIN_KIRIM');
    expect(hasil.data.data.draf_pesan.vendor_id).toBe(GEDUNG_BOGOR);
    expect(hasil.data.data.draf_pesan.isi.toLowerCase()).toMatch(/venue|gedung/);
    expect(hasil.data.data.draf_pesan.isi.toLowerCase()).toMatch(/corkage|katering luar/);
  });

  it('menolak vendor_ids dari kota berbeda atau beberapa vendor non-katering', async () => {
    const { minta, demoSiapPilihVendor } = siapkan();
    const r = await demoSiapPilihVendor();

    const bedaKota = await minta('POST', `/api/rencana/${r.id}/agen/jalankan`, 'pemilik', {
      vendor_ids: [KATERING_DEPOK],
    });
    expect(bedaKota.status).toBe(400);

    const campurGedung = await minta('POST', `/api/rencana/${r.id}/agen/jalankan`, 'pemilik', {
      vendor_ids: [GEDUNG_BOGOR, KATERING_BOGOR_2],
    });
    expect(campurGedung.status).toBe(400);
  });

  it('vendor_pilihan pada Mode Nyata menyusun draf personal tanpa data rahasia dan memvalidasi email_tujuan', async () => {
    const { minta, rencanaNyataSiapPilihVendor } = siapkan();
    const r = await rencanaNyataSiapPilihVendor();

    const bentrok = await minta('POST', `/api/rencana/${r.id}/agen/jalankan`, 'pemilik', {
      vendor_ids: [GEDUNG_BOGOR],
      vendor_pilihan: { vendor_nama: 'Aula Indah Bogor', kategori: 'gedung' },
    });
    expect(bentrok.status).toBe(400);

    const tanpaEmail = await minta('POST', `/api/rencana/${r.id}/agen/jalankan`, 'pemilik', {
      vendor_pilihan: {
        vendor_nama: 'Aula Indah Bogor',
        kategori: 'gedung',
        saluran: 'email_resend',
      },
    });
    expect(tanpaEmail.status).toBe(400);

    const portal = await minta<{
      status_akhir: string;
      data: { draf_pesan: { vendor_id: string | null; vendor_nama_bebas: string; saluran: string; isi: string } };
    }>('POST', `/api/rencana/${r.id}/agen/jalankan`, 'pemilik', {
      vendor_pilihan: {
        vendor_nama: 'Balai Kemuning Bogor',
        kategori: 'gedung',
        saluran: 'portal_vendor',
      },
    });
    expect(portal.status, portal.pesan).toBe(200);
    expect(portal.data.status_akhir).toBe('MENUNGGU_IZIN_KIRIM');
    expect(portal.data.data.draf_pesan.vendor_id).toBeNull();
    expect(portal.data.data.draf_pesan.vendor_nama_bebas).toBe('Balai Kemuning Bogor');
    expect(portal.data.data.draf_pesan.saluran).toBe('portal_vendor');
    expect(portal.data.data.draf_pesan.isi.toLowerCase()).toContain('corkage');
    expect(portal.data.data.draf_pesan.isi).not.toContain('180000000');
  });
});
