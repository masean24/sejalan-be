import { describe, expect, it } from 'vitest';
import { PengaturAgenSejalan } from '../../src/agen/pengatur.js';
import { PenyediaLlmGanda, type HasilLoopAlatLlm } from '../../src/agen/penyedia-llm.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import {
  ekstrakBiayaDeterministik,
  hitungUlangNominalSatuanDanPersen,
} from '../../src/layanan/ekstraktor-biaya.js';
import { LayananSejalan } from '../../src/layanan/inti.js';

const CHAT_VENDOR =
  'Halo kak, paket prasmanan Rp185.000/pax minimal 300 pax ya. Harga belum termasuk service charge 11% dan PB1 10%. Sewa genset wajib Rp4.500.000. Overtime per jam Rp1.750.000 setelah jam 2 siang.';

const ringkas = (daftar: Array<{ jenis: string; nilai: number | null }>) =>
  daftar.map((b) => [b.jenis, b.nilai]);

describe('Harga satuan dengan garis miring, misalnya Rp185.000/pax', () => {
  it('pembaca cadangan mengalikan harga dengan jumlah tamu sebelum menghitung persen', () => {
    expect(ringkas(ekstrakBiayaDeterministik(CHAT_VENDOR, 300).biaya)).toEqual([
      ['katering', 55_500_000],
      ['layanan_pajak', 6_105_000],
      ['layanan_pajak', 5_550_000],
      ['genset', 4_500_000],
      ['lembur', 1_750_000],
    ]);
  });

  it('jawaban LLM dihitung ulang dari total katering', () => {
    const butir = (jenis: string, nilai: number | null, kutipan: string) => ({
      jenis,
      nilai,
      kutipan,
      perlu_ditanyakan: nilai === null,
    });
    const hasil = hitungUlangNominalSatuanDanPersen(
      [
        butir('Paket prasmanan', 185_000, 'paket prasmanan Rp185.000/pax minimal 300 pax ya'),
        butir('Service charge', 20_350, 'Harga belum termasuk service charge 11%'),
        butir('PB1', 18_500, 'dan PB1 10%'),
      ],
      300,
      CHAT_VENDOR,
    );
    expect(ringkas(hasil)).toEqual([
      ['katering', 55_500_000],
      ['layanan_pajak', 6_105_000],
      ['layanan_pajak', 5_550_000],
      // Dua biaya ini dilewatkan AI, lalu dilengkapi dari teks balasannya
      ['genset', 4_500_000],
      ['lembur', 1_750_000],
    ]);
  });

  it.each([
    'Paket Rp185.000/pax.',
    'Paket Rp185.000 / orang.',
    'Paket 185rb/porsi.',
    'Paket 185.000/tamu.',
    'Paket Rp185.000 per pax.',
    'Paket Rp185.000 perpax.',
  ])('mengenali %s', (teks) => {
    expect(ringkas(ekstrakBiayaDeterministik(teks, 300).biaya)).toEqual([['katering', 55_500_000]]);
  });

  it('harga per orang untuk kru vendor tidak dikalikan jumlah tamu, tetapi ditanyakan', () => {
    expect(ringkas(ekstrakBiayaDeterministik('Konsumsi kru Rp50.000/orang.', 300).biaya)).toEqual([
      ['konsumsi_kru', null],
    ]);
  });

  it('garis miring selain harga per tamu tidak ikut dikalikan', () => {
    expect(ringkas(ekstrakBiayaDeterministik('Overtime Rp1.750.000/jam.', 300).biaya)).toEqual([
      ['lembur', 1_750_000],
    ]);
  });
});

describe('Angka pengguna tidak bisa ditimpa argumen alat dari LLM', () => {
  function siapkan(argumen: Record<string, unknown>) {
    const llm = new PenyediaLlmGanda(async () => '', async () => '', false);
    let hasilAlat: Record<string, unknown> | undefined;
    llm.jalankanLoopAlat = async (opsi): Promise<HasilLoopAlatLlm> => {
      const pakai = opsi.alatDiizinkan.includes('hitung_skenario');
      if (pakai) hasilAlat = await opsi.eksekutor('hitung_skenario', argumen);
      return {
        berhasil: true,
        ringkasan: 'Skenario sudah dihitung.',
        alatDipanggil: pakai
          ? [{ nama: 'hitung_skenario', argumen }]
          : [],
        penyediaDipakai: 'agnes',
        modeCadangan: false,
      };
    };
    const layanan = new LayananSejalan(new PenyimpananMemori(), llm);
    return {
      layanan,
      agen: new PengaturAgenSejalan(layanan, llm),
      akses: { userId: 'tamu' },
      hasilAlat: () => hasilAlat,
    };
  }

  const biaya = (skenario: unknown) =>
    (skenario as Array<{ jumlah_tamu: number; biaya_pesta: number }>).map((s) => [
      s.jumlah_tamu,
      s.biaya_pesta,
    ]);

  const demo = {
    contoh: true,
    kota_kab: 'Kab. Bogor',
    batas_tunggu_bulan: 20,
    target_tamu: 300,
    harga_per_tamu: 200_000,
    kebutuhan_lain: 60_000_000,
    nama_calon_a: 'Dina',
    nama_calon_b: 'Raka',
  };

  it.each([
    ['biaya tambahan karangan', { jumlah_tamu: 300, biaya_tambahan: 120_000_000 }],
    ['kebutuhan lain karangan', { jumlah_tamu: 300, kebutuhan_lain: 180_000_000 }],
    ['harga per tamu karangan', { jumlah_tamu: 300, harga_per_tamu: 900_000 }],
  ])('%s tidak masuk ke skenario tersimpan', async (_, argumen) => {
    const { layanan, agen, akses, hasilAlat } = siapkan(argumen);
    const r = await layanan.buatRencana(akses, demo);
    await agen.jalankanLangkah(akses, r.id);
    const tersimpan = await layanan.penyimpanan.ambilRencanaLengkap(akses, r.id);
    const benar = [
      [200, 100_000_000],
      [250, 110_000_000],
      [300, 120_000_000],
    ];
    expect(biaya(tersimpan?.skenario)).toEqual(benar);
    expect(biaya(hasilAlat()?.skenario)).toEqual(benar);
  });

  it('LLM yang tidak menulis harga tetap memakai angka pasangan, bukan angka contoh', async () => {
    const { layanan, agen, akses } = siapkan({ jumlah_tamu: 300 });
    const r = await layanan.buatRencana(akses, demo);
    await layanan.simpanPengaturanPesta(akses, r.id, {
      kota_kab: demo.kota_kab,
      batas_tunggu_bulan: demo.batas_tunggu_bulan,
      target_tamu: demo.target_tamu,
      harga_per_tamu: 150_000,
      biaya_gedung: 0,
      kebutuhan_lain: 40_000_000,
    });
    await agen.jalankanLangkah(akses, r.id);
    const tersimpan = await layanan.penyimpanan.ambilRencanaLengkap(akses, r.id);
    expect(biaya(tersimpan?.skenario)).toEqual([
      [200, 70_000_000],
      [250, 77_500_000],
      [300, 85_000_000],
    ]);
  });
});
