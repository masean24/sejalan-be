import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import type * as Klien from '../../src/basisdata/klien.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import { PenyimpananSupabase } from '../../src/basisdata/penyimpanan-supabase.js';
import {
  BATAS_KUOTA_HARIAN,
  BATAS_PENCARIAN_HARIAN,
  LayananSejalan,
} from '../../src/layanan/inti.js';
import {
  PencariPasarLive,
  type HasilPencarianPasarLive,
} from '../../src/layanan/pencarian-pasar.js';

/** Tiruan kecil tabel `catatan_pencarian`, cukup untuk operasi yang dipakai penyimpanan. */
const tabel = vi.hoisted(() => ({
  ada: true,
  baris: [] as Array<{ id: string; kunci: string; hasil: unknown; dibuat: string }>,
}));

vi.mock('../../src/basisdata/klien.js', async (importOriginal) => {
  const buatKueri = () => {
    let aksi: 'baca' | 'tulis' | 'ubah' | 'hapus' = 'baca';
    let isi: Record<string, unknown> = {};
    let hitung = false;
    let satu = false;
    const saringan: Array<(b: (typeof tabel.baris)[number]) => boolean> = [];
    const jalankan = () => {
      if (!tabel.ada) return { data: null, count: null, error: { message: 'relation does not exist' } };
      if (aksi === 'tulis') {
        const baru = {
          id: `baris-${tabel.baris.length + 1}`,
          kunci: String(isi.kunci),
          hasil: null,
          dibuat: new Date().toISOString(),
        };
        tabel.baris.push(baru);
        return { data: satu ? baru : [baru], count: null, error: null };
      }
      const cocok = tabel.baris.filter((b) => saringan.every((s) => s(b)));
      if (aksi === 'ubah') cocok.forEach((b) => Object.assign(b, isi));
      if (aksi === 'hapus') tabel.baris = tabel.baris.filter((b) => !cocok.includes(b));
      return { data: hitung ? null : [...cocok].reverse(), count: hitung ? cocok.length : null, error: null };
    };
    const kueri: Record<string, unknown> = {
      select: (_kolom: string, opsi?: { head?: boolean }) => {
        hitung = opsi?.head ?? false;
        return kueri;
      },
      insert: (data: Record<string, unknown>) => ((aksi = 'tulis'), (isi = data), kueri),
      update: (data: Record<string, unknown>) => ((aksi = 'ubah'), (isi = data), kueri),
      delete: () => ((aksi = 'hapus'), kueri),
      eq: (kolom: 'id' | 'kunci', nilai: string) => (saringan.push((b) => b[kolom] === nilai), kueri),
      not: () => (saringan.push((b) => b.hasil !== null), kueri),
      gte: (_kolom: string, nilai: string) => (saringan.push((b) => b.dibuat >= nilai), kueri),
      order: () => kueri,
      limit: () => kueri,
      single: () => ((satu = true), kueri),
      then: (lanjut: (hasil: unknown) => unknown) => Promise.resolve().then(jalankan).then(lanjut),
    };
    return kueri;
  };
  const klien = { from: () => buatKueri() };
  const asli = await importOriginal<typeof Klien>();
  return { ...asli, buatKlienAdmin: () => klien, buatKlienPengguna: () => klien };
});

function buatPencari({ gagal = false } = {}) {
  const gemini = vi.fn(async () => {
    if (gagal) throw new Error('Kuota Gemini habis');
    return { text: 'Harga katering sekitar Rp60.000 per orang.', sumber: [] };
  });
  const pencari = new PencariPasarLive({
    aktifkanLive: true,
    pengujiGeminiSearch: gemini,
    pengujiTavily: async () => {
      throw new Error('Tavily mati');
    },
  });
  return { gemini, pencari };
}

const kueriKe = (nomor: number) => ({ kueri: `harga katering paket nomor ${nomor}`, topik: 'vendor_pesta' as const });

describe('Batas pencarian web', () => {
  it('pencarian yang sama memakai hasil tersimpan', async () => {
    const { gemini, pencari } = buatPencari();
    const layanan = new LayananSejalan(new PenyimpananMemori(), undefined, pencari);
    const pertama = await layanan.cariReferensiPasarLive({ kueri: 'Harga katering Depok' });
    const kedua = await layanan.cariReferensiPasarLive({ kueri: '  harga KATERING   depok ' });
    expect(gemini).toHaveBeenCalledTimes(1);
    expect(kedua).toEqual(pertama);
  });

  it('wilayah atau topik lain tetap dicari sendiri', async () => {
    const { gemini, pencari } = buatPencari();
    const layanan = new LayananSejalan(new PenyimpananMemori(), undefined, pencari);
    await layanan.cariReferensiPasarLive({ kueri: 'harga katering', wilayah: 'Kota Depok' });
    await layanan.cariReferensiPasarLive({ kueri: 'harga katering', wilayah: 'Kota Bogor' });
    await layanan.cariReferensiPasarLive({ kueri: 'harga katering', topik: 'rumah' });
    expect(gemini).toHaveBeenCalledTimes(3);
  });

  it('hasil tersimpan dicari ulang setelah 6 jam', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-24T05:00:00Z'), toFake: ['Date'] });
    try {
      const { gemini, pencari } = buatPencari();
      const layanan = new LayananSejalan(new PenyimpananMemori(), undefined, pencari);
      await layanan.cariReferensiPasarLive(kueriKe(1));
      vi.setSystemTime(new Date('2026-12-24T10:59:00Z'));
      await layanan.cariReferensiPasarLive(kueriKe(1));
      expect(gemini).toHaveBeenCalledTimes(1);
      vi.setSystemTime(new Date('2026-12-24T11:01:00Z'));
      await layanan.cariReferensiPasarLive(kueriKe(1));
      expect(gemini).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('jatah habis: tanpa login beralih ke katalog lokal, agen masih kebagian, dan besok terisi lagi', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-24T05:00:00Z'), toFake: ['Date'] });
    try {
      const { gemini, pencari } = buatPencari();
      const app = buatAplikasi({ penyimpanan: new PenyimpananMemori(), pencariPasar: pencari });
      const cari = async (nomor: number) => {
        const res = await app.request(`/api/referensi/cari?topik=vendor_pesta&kueri=${encodeURIComponent(kueriKe(nomor).kueri)}`);
        expect(res.status).toBe(200);
        return ((await res.json()) as { data: HasilPencarianPasarLive }).data;
      };
      for (let i = 0; i < BATAS_PENCARIAN_HARIAN.tanpa_login; i++) {
        expect((await cari(i)).mode_cadangan).toBe(false);
      }
      const lewatBatas = await cari(99);
      expect(lewatBatas.sumber_mesin).toBe('katalog_terkurasi_lokal');
      expect(lewatBatas.mode_cadangan).toBe(true);
      expect((await cari(0)).mode_cadangan).toBe(false);
      expect(gemini).toHaveBeenCalledTimes(BATAS_PENCARIAN_HARIAN.tanpa_login);

      vi.setSystemTime(new Date('2026-12-25T00:01:00Z'));
      expect((await cari(99)).mode_cadangan).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('agen memakai sisa jatah sampai batas seluruh aplikasi', async () => {
    const { gemini, pencari } = buatPencari();
    const layanan = new LayananSejalan(new PenyimpananMemori(), undefined, pencari);
    for (let i = 0; i < BATAS_PENCARIAN_HARIAN.semua + 5; i++) {
      await layanan.cariReferensiPasarLive(kueriKe(i));
    }
    expect(gemini).toHaveBeenCalledTimes(BATAS_PENCARIAN_HARIAN.semua);
  });

  it('pencarian yang gagal tetap mengurangi jatah, tetapi tidak disimpan', async () => {
    const { gemini, pencari } = buatPencari({ gagal: true });
    const layanan = new LayananSejalan(new PenyimpananMemori(), undefined, pencari);
    for (let i = 0; i < 5; i++) await layanan.cariReferensiPasarLive(kueriKe(1), 3);
    expect(gemini).toHaveBeenCalledTimes(3);
  });
});

describe('Batas pencarian web di Supabase', () => {
  beforeEach(() => {
    tabel.ada = true;
    tabel.baris = [];
  });

  it('hasil dipakai bersama oleh server yang berbeda', async () => {
    const { gemini, pencari } = buatPencari();
    const serverA = new LayananSejalan(new PenyimpananSupabase(), undefined, pencari);
    const serverB = new LayananSejalan(new PenyimpananSupabase(), undefined, pencari);
    const pertama = await serverA.cariReferensiPasarLive(kueriKe(1));
    expect(await serverB.cariReferensiPasarLive(kueriKe(1))).toEqual(pertama);
    expect(gemini).toHaveBeenCalledTimes(1);
  });

  it('permintaan yang datang bersamaan tidak melewati batas', async () => {
    const { gemini, pencari } = buatPencari();
    const layanan = new LayananSejalan(new PenyimpananSupabase(), undefined, pencari);
    await Promise.all(Array.from({ length: 25 }, (_, i) => layanan.cariReferensiPasarLive(kueriKe(i), 5)));
    expect(gemini.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it('pencarian setelah jatah habis tidak menumpuk catatan', async () => {
    const { gemini, pencari } = buatPencari();
    const layanan = new LayananSejalan(new PenyimpananSupabase(), undefined, pencari);
    for (let i = 0; i < 8; i++) await layanan.cariReferensiPasarLive(kueriKe(i), 5);
    expect(gemini).toHaveBeenCalledTimes(5);
    expect(tabel.baris).toHaveLength(5);
  });

  it('tetap terbatas saat tabelnya belum dimigrasi', async () => {
    tabel.ada = false;
    const { gemini, pencari } = buatPencari();
    const layanan = new LayananSejalan(new PenyimpananSupabase(), undefined, pencari);
    for (let i = 0; i < 8; i++) await layanan.cariReferensiPasarLive(kueriKe(i), 5);
    await layanan.cariReferensiPasarLive(kueriKe(0), 5);
    expect(gemini).toHaveBeenCalledTimes(5);
  });
});

describe('Batas AI untuk penawaran-manual', () => {
  const ISI = 'Paket dekorasi Rp20.000.000. Listrik tambahan Rp1.500.000.';

  async function siapkan() {
    const agnes = vi.fn(async () =>
      JSON.stringify({
        vendor_penuh: false,
        daftar_biaya: [
          { jenis: 'dekorasi', nilai: 20_000_000, kutipan: 'Paket dekorasi Rp20.000.000', perlu_ditanyakan: false },
          { jenis: 'listrik', nilai: 1_500_000, kutipan: 'Listrik tambahan Rp1.500.000', perlu_ditanyakan: false },
        ],
      }),
    );
    const penyimpanan = new PenyimpananMemori();
    const app = buatAplikasi({
      penyimpanan,
      llm: new PenyediaLlmGanda(agnes, async () => '', false),
      verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
    });
    const kirim = async (jalur: string, isi: unknown) => {
      const res = await app.request(jalur, {
        method: 'POST',
        headers: { Authorization: 'Bearer tamu-kuota', 'Content-Type': 'application/json' },
        body: JSON.stringify(isi),
      });
      return { status: res.status, json: (await res.json()) as { data?: Record<string, unknown> } };
    };
    const rencana = await kirim('/api/rencana', { contoh: true });
    const tempel = () =>
      kirim(`/api/rencana/${String(rencana.json.data?.id)}/penawaran-manual`, {
        vendor_nama: 'Vendor Uji',
        kategori: 'dekorasi',
        isi_chat_penawaran: ISI,
      });
    const isiJatah = async (jumlah: number) => {
      for (let i = 0; i < jumlah; i++) {
        await penyimpanan.pakaiKuotaHarian('tamu-kuota', 'panggilan_ai', BATAS_KUOTA_HARIAN.panggilan_ai);
      }
    };
    return { agnes, tempel, isiJatah, penyimpanan };
  }

  it('memakai jatah AI harian yang sama dengan agen', async () => {
    const { agnes, tempel, penyimpanan } = await siapkan();
    const hasil = await tempel();
    expect(hasil.json.data?.penyedia_ai).toBe('agnes');
    expect(agnes).toHaveBeenCalledTimes(1);
    expect(
      (await penyimpanan.cekKuotaHarian('tamu-kuota', 'panggilan_ai', BATAS_KUOTA_HARIAN.panggilan_ai)).terpakai,
    ).toBe(1);
  });

  it('jatah habis: penawaran tetap terbaca tanpa memanggil AI', async () => {
    const { agnes, tempel, isiJatah } = await siapkan();
    await isiJatah(BATAS_KUOTA_HARIAN.panggilan_ai - 1);
    expect((await tempel()).json.data?.penyedia_ai).toBe('agnes');

    const lewatBatas = await tempel();
    expect(lewatBatas.status).toBe(201);
    expect(lewatBatas.json.data).toMatchObject({
      penyedia_ai: 'cadangan_deterministik',
      mode_cadangan: true,
      total_biaya_terbongkar: 21_500_000,
    });
    expect(agnes).toHaveBeenCalledTimes(1);
  });
});
