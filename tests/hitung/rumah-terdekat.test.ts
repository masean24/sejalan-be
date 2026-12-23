import { describe, expect, it } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import { bacaKatalogRumah } from '../../src/basisdata/rumah-csv.js';
import { cariRumahTerdekat, type MasukanRumahTerdekat } from '../../src/hitung/rumah-terdekat.js';

/** Pasangan contoh di PRD bagian 3 dan 4. */
const DASAR: MasukanRumahTerdekat = {
  katalog: bacaKatalogRumah(),
  kotaKab: 'Kab. Bogor',
  jenisHunian: 'biasa',
  uangMukaBp: 2000,
  tenorTahun: 20,
  bungaPromoBp: 700,
  lamaPromoTahun: 3,
  bungaLanjutBp: 1100,
  batasRasioBp: 3000,
  tabungan: 180_000_000,
  danaDarurat: 30_000_000,
  setoranBulanan: 5_000_000,
  gajiGabungan: 13_500_000,
  cicilanLain: 0,
  biayaPesta: 120_000_000,
  batasTungguBulan: 20,
};

describe('rumah terdekat dengan budget nikah', () => {
  it('semua rumah yang ditampilkan memenuhi batas tunggu dan batas cicilan, dari yang termahal', () => {
    const h = cariRumahTerdekat(DASAR);
    expect(h.rumah).toHaveLength(3);
    for (const r of h.rumah) {
      expect(r.bulan_menunggu).toBeLessThanOrEqual(20);
      expect(r.rasio_lanjut_bp).toBeLessThanOrEqual(3000);
      expect(r.dana_awal).toBe(
        Math.round(r.harga_acuan * 0.2) + r.biaya_awal + r.estimasi_renovasi_min,
      );
    }
    const harga = h.rumah.map((r) => r.harga_acuan);
    expect(harga).toEqual([...harga].sort((a, b) => b - a));
    expect(h.paling_mendekati).toBeNull();
  });

  it('pesta yang lebih mahal tidak pernah menambah pilihan rumah', () => {
    const [hemat, mahal] = [90_000_000, 135_000_000].map((biayaPesta) =>
      cariRumahTerdekat({ ...DASAR, biayaPesta }),
    );
    expect(mahal!.jumlah_terjangkau).toBeLessThan(hemat!.jumlah_terjangkau);
    expect(mahal!.rumah[0]!.harga_acuan).toBeLessThanOrEqual(hemat!.rumah[0]!.harga_acuan);
  });

  it('bila tidak ada yang terjangkau, menunjukkan rumah yang paling mendekati', () => {
    const h = cariRumahTerdekat({ ...DASAR, setoranBulanan: 500_000, batasTungguBulan: 6, biayaPesta: 150_000_000 });
    expect(h).toMatchObject({ jumlah_terjangkau: 0, rumah: [] });
    expect(h.paling_mendekati).toMatchObject({ kota_kab: 'Kab. Bogor', tipe_rumah: '30/60', lewat_batas_tunggu: true });
  });

  it('rumah subsidi memakai skema subsidi, dan rumah yang tidak mendukung cara belinya dilewati', () => {
    const semua = cariRumahTerdekat({ ...DASAR, jenisHunian: 'cash_bertahap', gajiGabungan: 60_000_000, tabungan: 900_000_000, tenorBulan: 60 }, 99);
    expect(semua.rumah.find((r) => r.tipe_rumah === '30/60')?.skema).toBe('subsidi');
    expect(semua.rumah.filter((r) => r.skema !== 'subsidi').every((r) => r.cocok_skema.includes('cash_bertahap'))).toBe(true);
    expect(semua.rumah.some((r) => r.kondisi === 'rumah_second')).toBe(false);
  });
});

interface JawabanRumah {
  pilihan: { jumlah_tamu: number; jumlah_terjangkau: number; rumah: unknown[] }[];
}

describe('GET /api/rencana/:id/rumah-terdekat', () => {
  it('memberi pilihan rumah untuk tiap skenario pesta, dan agen mencatat pencariannya', async () => {
    const mati = async () => {
      throw new Error('LLM offline di CI');
    };
    const app = buatAplikasi({
      penyimpanan: new PenyimpananMemori(),
      llm: new PenyediaLlmGanda(mati, mati, false),
      verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
      asalDiizinkan: ['http://localhost:3000'],
    });
    const minta = async <T>(metode: string, jalur: string, isi?: unknown) => {
      const res = await app.request(jalur, {
        method: metode,
        headers: { Authorization: 'Bearer pengguna-1', 'Content-Type': 'application/json' },
        body: isi === undefined ? undefined : JSON.stringify(isi),
      });
      return { status: res.status, isi: (await res.json()) as { data: T } };
    };
    const { id } = (await minta<{ id: string }>('POST', '/api/rencana', { contoh: true })).isi.data;

    const agen = (await minta<{ data: { rumah_terdekat: JawabanRumah } }>('POST', `/api/rencana/${id}/agen/jalankan`, {})).isi.data;
    expect(agen.data.rumah_terdekat.pilihan).toHaveLength(3);

    const { status, isi } = await minta<JawabanRumah>('GET', `/api/rencana/${id}/rumah-terdekat`);
    expect(status).toBe(200);
    expect(isi.data.pilihan.map((p) => p.jumlah_tamu)).toEqual([200, 250, 300]);
    expect(isi.data.pilihan.every((p) => p.rumah.length > 0)).toBe(true);
    expect(isi.data.pilihan[0]!.jumlah_terjangkau).toBeGreaterThanOrEqual(isi.data.pilihan[2]!.jumlah_terjangkau);

    const riwayat = (await minta<unknown>('GET', `/api/rencana/${id}/riwayat-agen`)).isi.data;
    expect(JSON.stringify(riwayat)).toContain('Mencari rumah yang masih terjangkau setelah pesta');
  });
});
