import { describe, expect, it } from 'vitest';
import {
  bagiBulatKeAtas,
  hitungBatasAnggaranPesta,
  hitungBiayaPesta,
  hitungDampakTambahanBiaya,
  hitungPersenBasisPoin,
  hitungSkenarioPesta,
} from '../../src/hitung/pesta.js';
import { hitungKpr } from '../../src/hitung/kpr.js';
import {
  cekKelayakanKprSubsidi,
  type AturanKprSubsidi,
} from '../../src/hitung/subsidi.js';

const DASAR_DEMO = {
  tabungan: 180_000_000,
  danaDarurat: 30_000_000,
  setoranBulanan: 5_000_000,
  gajiGabungan: 13_500_000,
  hargaRumah: 500_000_000,
  uangMukaBp: 2000, // 20% = Rp100 juta
  biayaAwal: 30_000_000, // Dana awal KPR = Rp130 juta
  batasTungguBulan: 20,
};

const ATURAN_FLPP_JABODETABEK_MENIKAH: AturanKprSubsidi = {
  wilayah: 'Jabodetabek',
  statusNikah: 'menikah',
  batasGaji: 14_000_000,
  batasHargaRumah: 185_000_000,
  bungaBp: 500,
  tenorMaksTahun: 40,
  uangMukaMinBp: 100,
  sumberUrl: 'https://www.tapera.go.id/kpr-flpp/',
  diambilPada: '2026-12-25',
  berlakuMulai: '2026-08-06',
  status: 'terverifikasi',
};

describe('Kasus wajib H1-H9 (04-RUMUS.md)', () => {
  it('H1: Pesta Rp120 juta -> sisa Rp30 juta, tepat 20 bulan (bukan 21)', () => {
    const hasil = hitungSkenarioPesta({
      ...DASAR_DEMO,
      biayaPesta: 120_000_000,
    });
    expect(hasil.sanggupDibayar).toBe(true);
    expect(hasil.sisaDana).toBe(30_000_000);
    expect(hasil.danaAwalKpr).toBe(130_000_000);
    expect(hasil.bulanMenunggu).toBe(20);
    expect(hasil.lewatBatasTunggu).toBe(false);
  });

  it('H2: Pesta Rp135 juta -> sisa Rp15 juta, 23 bulan (lewat batas 20 bulan)', () => {
    const hasil = hitungSkenarioPesta({
      ...DASAR_DEMO,
      biayaPesta: 135_000_000,
    });
    expect(hasil.sanggupDibayar).toBe(true);
    expect(hasil.sisaDana).toBe(15_000_000);
    expect(hasil.bulanMenunggu).toBe(23);
    expect(hasil.lewatBatasTunggu).toBe(true);
  });

  it('H3: Pesta Rp160 juta -> tidak sanggup, kurang Rp10 juta', () => {
    const hasil = hitungSkenarioPesta({
      ...DASAR_DEMO,
      biayaPesta: 160_000_000,
    });
    expect(hasil.sanggupDibayar).toBe(false);
    expect(hasil.sisaDana).toBe(-10_000_000);
    expect(hasil.kekuranganPesta).toBe(10_000_000);
    expect(hasil.bulanMenunggu).toBeNull();
    expect(hasil.statusWaktu).toBe('tidak_sanggup');
  });

  it('H4: Pinjaman Rp400 juta, 20 tahun, 7% (3 tahun) lalu 11% -> Rp3.101.196 lalu Rp4.008.736 (29,7%)', () => {
    const hasil = hitungKpr({
      pinjaman: 400_000_000,
      tenorTahun: 20,
      bungaPromoBp: 700,
      lamaPromoTahun: 3,
      bungaLanjutBp: 1100,
      gajiGabungan: DASAR_DEMO.gajiGabungan,
    });
    expect(hasil.cicilanAwal).toBe(3_101_196);
    expect(hasil.cicilanLanjut).toBe(4_008_736);
    expect(hasil.rasioAwalBp).toBe(2297); // 23,0%
    expect(hasil.rasioLanjutBp).toBe(2969); // 29,7%
    expect(hasil.lewatBatasRasio).toBe(false);
    expect(hasil.ujiKejutBunga).toHaveLength(2);
    expect(hasil.ujiKejutBunga[0]?.bungaLanjutBp).toBe(1200);
    expect(hasil.ujiKejutBunga[0]?.lewatBatasRasio).toBe(true);
  });

  it('H5: Pinjaman Rp450 juta, syarat sama -> Rp3.488.845 lalu Rp4.509.828 (33,4%, lewat batas)', () => {
    const hasil = hitungKpr({
      pinjaman: 450_000_000,
      tenorTahun: 20,
      bungaPromoBp: 700,
      lamaPromoTahun: 3,
      bungaLanjutBp: 1100,
      gajiGabungan: DASAR_DEMO.gajiGabungan,
    });
    expect(hasil.cicilanAwal).toBe(3_488_845);
    expect(hasil.cicilanLanjut).toBe(4_509_828);
    expect(hasil.rasioLanjutBp).toBe(3341); // 33,4%
    expect(hasil.lewatBatasRasio).toBe(true);
  });

  it('H6: Pinjaman Rp120 juta, bunga 0%, 10 tahun -> tepat Rp1.000.000 tanpa bagi nol', () => {
    const hasil = hitungKpr({
      pinjaman: 120_000_000,
      tenorTahun: 10,
      bungaPromoBp: 0,
      lamaPromoTahun: 10,
      bungaLanjutBp: 0,
      gajiGabungan: 10_000_000,
    });
    expect(hasil.cicilanAwal).toBe(1_000_000);
    expect(hasil.cicilanLanjut).toBe(1_000_000);
    expect(hasil.lewatBatasRasio).toBe(false);
  });

  it('H7: Setoran Rp0 dengan dana awal belum cukup -> belum bisa dihitung (null), bukan Infinity', () => {
    const hasil = hitungSkenarioPesta({
      ...DASAR_DEMO,
      setoranBulanan: 0,
      biayaPesta: 120_000_000,
    });
    expect(hasil.sanggupDibayar).toBe(true);
    expect(hasil.bulanMenunggu).toBeNull();
    expect(hasil.statusWaktu).toBe('belum_bisa_dihitung');
  });

  it('H8: Menikah, Kab. Bogor, gaji Rp14 juta, belum punya rumah -> mungkin memenuhi', () => {
    const hasil = cekKelayakanKprSubsidi(
      {
        wilayah: 'Kab. Bogor',
        gajiGabungan: 14_000_000,
        statusNikah: 'menikah',
        sudahPunyaRumah: false,
        hargaRumah: 185_000_000,
      },
      ATURAN_FLPP_JABODETABEK_MENIKAH,
    );
    expect(hasil.hasil).toBe('mungkin_memenuhi');
    expect(hasil.sumberUrl).toContain('tapera.go.id');
  });

  it('H9: Menikah, Kota Bekasi, gaji Rp15 juta -> tidak memenuhi karena di atas batas Rp14 juta', () => {
    const hasil = cekKelayakanKprSubsidi(
      {
        wilayah: 'Kota Bekasi',
        gajiGabungan: 15_000_000,
        statusNikah: 'menikah',
        sudahPunyaRumah: false,
        hargaRumah: 185_000_000,
      },
      ATURAN_FLPP_JABODETABEK_MENIKAH,
    );
    expect(hasil.hasil).toBe('tidak_memenuhi');
    expect(hasil.alasan.join(' ')).toContain('Rp14.000.000');
  });
});

describe('Kasus angka demo PRD & delta dampak kausal (Kasus 10-16)', () => {
  it('10: 500 tamu harga brosur -> Rp160 juta, tidak sanggup', () => {
    const biaya = hitungBiayaPesta({
      jumlahTamu: 500,
      hargaPerTamu: 200_000,
      kebutuhanLain: 60_000_000,
    });
    expect(biaya).toBe(160_000_000);
    expect(hitungSkenarioPesta({ ...DASAR_DEMO, biayaPesta: biaya }).sanggupDibayar).toBe(false);
  });

  it('11: 300 tamu + layanan&pajak 15% katering + listrik Rp2,5jt + lembur Rp3,5jt -> Rp135jt, 23 bulan', () => {
    const katering = 300 * 200_000;
    const tambahan = hitungPersenBasisPoin(katering, 1500) + 2_500_000 + 3_500_000;
    const biaya = hitungBiayaPesta({
      jumlahTamu: 300,
      hargaPerTamu: 200_000,
      kebutuhanLain: 60_000_000,
      biayaTambahan: tambahan,
    });
    expect(biaya).toBe(135_000_000);
    const sebelum = hitungSkenarioPesta({ ...DASAR_DEMO, biayaPesta: 120_000_000 });
    const sesudah = hitungSkenarioPesta({ ...DASAR_DEMO, biayaPesta: biaya });
    const dampak = hitungDampakTambahanBiaya(sebelum, sesudah);
    expect(dampak.selisihBiayaPesta).toBe(15_000_000);
    expect(dampak.tambahanBulanMenunggu).toBe(3);
    expect(dampak.ringkasan).toContain('3 bulan');
  });

  it('12: 250 tamu + layanan&pajak 15% + listrik Rp2,5jt tanpa lembur -> Rp120jt, 20 bulan', () => {
    const katering = 250 * 200_000;
    const tambahan = hitungPersenBasisPoin(katering, 1500) + 2_500_000;
    const biaya = hitungBiayaPesta({
      jumlahTamu: 250,
      hargaPerTamu: 200_000,
      kebutuhanLain: 60_000_000,
      biayaTambahan: tambahan,
    });
    expect(biaya).toBe(120_000_000);
    expect(hitungSkenarioPesta({ ...DASAR_DEMO, biayaPesta: biaya }).bulanMenunggu).toBe(20);
  });

  it('13: 200 tamu + layanan&pajak 15% + listrik Rp2,5jt tanpa lembur -> Rp108,5jt, 18 bulan', () => {
    const katering = 200 * 200_000;
    const tambahan = hitungPersenBasisPoin(katering, 1500) + 2_500_000;
    const biaya = hitungBiayaPesta({
      jumlahTamu: 200,
      hargaPerTamu: 200_000,
      kebutuhanLain: 60_000_000,
      biayaTambahan: tambahan,
    });
    expect(biaya).toBe(108_500_000);
    expect(hitungSkenarioPesta({ ...DASAR_DEMO, biayaPesta: biaya }).bulanMenunggu).toBe(18);
  });

  it('14: 250 tamu harga brosur -> Rp110jt, 18 bulan', () => {
    const biaya = hitungBiayaPesta({
      jumlahTamu: 250,
      hargaPerTamu: 200_000,
      kebutuhanLain: 60_000_000,
    });
    expect(biaya).toBe(110_000_000);
    expect(hitungSkenarioPesta({ ...DASAR_DEMO, biayaPesta: biaya }).bulanMenunggu).toBe(18);
  });

  it('15: 200 tamu harga brosur -> Rp100jt, 16 bulan', () => {
    const biaya = hitungBiayaPesta({
      jumlahTamu: 200,
      hargaPerTamu: 200_000,
      kebutuhanLain: 60_000_000,
    });
    expect(biaya).toBe(100_000_000);
    expect(hitungSkenarioPesta({ ...DASAR_DEMO, biayaPesta: biaya }).bulanMenunggu).toBe(16);
  });

  it('16: KPR Rp425 juta (DP 15%), syarat H4 -> Rp3.295.020 lalu Rp4.259.282 (31,6%)', () => {
    const hasil = hitungKpr({
      pinjaman: 425_000_000,
      tenorTahun: 20,
      bungaPromoBp: 700,
      lamaPromoTahun: 3,
      bungaLanjutBp: 1100,
      gajiGabungan: DASAR_DEMO.gajiGabungan,
    });
    expect(hasil.cicilanAwal).toBe(3_295_020);
    expect(hasil.cicilanLanjut).toBe(4_259_282);
    expect(hasil.rasioLanjutBp).toBe(3155); // 31,6%
    expect(hasil.lewatBatasRasio).toBe(true);
  });
});

describe('6 kasus batas pesta & 5 variasi KPR (Kasus 17-27)', () => {
  it('17: Tepat 0 bulan ketika sisa dana lebih besar dari dana awal KPR', () => {
    const hasil = hitungSkenarioPesta({
      ...DASAR_DEMO,
      tabungan: 300_000_000,
      biayaPesta: 100_000_000,
    });
    expect(hasil.bulanMenunggu).toBe(0);
    expect(hasil.statusWaktu).toBe('siap_sekarang');
  });

  it('18: Sisa dana tepat sama dengan dana awal KPR -> 0 bulan meski setoran Rp0', () => {
    const hasil = hitungSkenarioPesta({
      ...DASAR_DEMO,
      tabungan: 280_000_000, // boleh dipakai 250jt - pesta 120jt = 130jt == dana awal 130jt
      setoranBulanan: 0,
      biayaPesta: 120_000_000,
    });
    expect(hasil.bulanMenunggu).toBe(0);
    expect(hasil.statusWaktu).toBe('siap_sekarang');
  });

  it('19: Setoran lebih besar dari kekurangan dana awal -> tepat 1 bulan', () => {
    const hasil = hitungSkenarioPesta({
      ...DASAR_DEMO,
      tabungan: 279_000_000, // sisa 129jt, kurang 1jt < setoran 5jt
      biayaPesta: 120_000_000,
    });
    expect(hasil.bulanMenunggu).toBe(1);
  });

  it('20: Jumlah tamu 0 (akad sederhana) -> hanya kebutuhan lain', () => {
    const biaya = hitungBiayaPesta({
      jumlahTamu: 0,
      hargaPerTamu: 200_000,
      kebutuhanLain: 20_000_000,
    });
    expect(biaya).toBe(20_000_000);
    expect(hitungSkenarioPesta({ ...DASAR_DEMO, biayaPesta: biaya }).bulanMenunggu).toBe(0);
  });

  it('21: Gaji Rp0 -> rasio null dan melewati batas aman tanpa pembagian nol', () => {
    const hasil = hitungKpr({
      pinjaman: 200_000_000,
      tenorTahun: 15,
      bungaPromoBp: 700,
      lamaPromoTahun: 2,
      bungaLanjutBp: 1100,
      gajiGabungan: 0,
    });
    expect(hasil.rasioAwalBp).toBeNull();
    expect(hasil.rasioLanjutBp).toBeNull();
    expect(hasil.lewatBatasRasio).toBe(true);
  });

  it('22: Cicilan lain besar ikut dihitung ke rasio total', () => {
    const hasil = hitungKpr({
      pinjaman: 200_000_000,
      tenorTahun: 20,
      bungaPromoBp: 700,
      lamaPromoTahun: 3,
      bungaLanjutBp: 1100,
      gajiGabungan: 13_500_000,
      cicilanLain: 2_500_000,
    });
    // Cicilan lanjut sekitar 2 juta + cicilan lain 2,5 juta = ~4,5 juta (~33% > 30%)
    expect(hasil.lewatBatasRasio).toBe(true);
  });

  it('23: KPR tenor 5 tahun tanpa promo (lamaPromoTahun = 0)', () => {
    const hasil = hitungKpr({
      pinjaman: 300_000_000,
      tenorTahun: 5,
      bungaPromoBp: 0,
      lamaPromoTahun: 0,
      bungaLanjutBp: 1000,
      gajiGabungan: 30_000_000,
    });
    expect(hasil.cicilanAwal).toBe(hasil.cicilanLanjut);
    expect(hasil.cicilanLanjut).toBe(6_374_113);
  });

  it('24: KPR tenor 10 tahun tanpa promo', () => {
    const hasil = hitungKpr({
      pinjaman: 300_000_000,
      tenorTahun: 10,
      bungaPromoBp: 900,
      lamaPromoTahun: 0,
      bungaLanjutBp: 900,
      gajiGabungan: 20_000_000,
    });
    expect(hasil.cicilanAwal).toBe(hasil.cicilanLanjut);
    expect(hasil.cicilanLanjut).toBe(3_800_273);
  });

  it('25: KPR tenor 30 tahun dengan promo 5 tahun lalu 11%', () => {
    const hasil = hitungKpr({
      pinjaman: 400_000_000,
      tenorTahun: 30,
      bungaPromoBp: 650,
      lamaPromoTahun: 5,
      bungaLanjutBp: 1100,
      gajiGabungan: 15_000_000,
    });
    expect(hasil.cicilanAwal).toBeLessThan(hasil.cicilanLanjut);
    expect(hasil.tenorBulan).toBe(360);
    expect(hasil.sisaPinjamanSetelahPromo).toBeGreaterThan(0);
  });

  it('26: KPR subsidi FLPP bunga tetap 5% sepanjang tenor 20 tahun', () => {
    const hasil = hitungKpr({
      pinjaman: 180_000_000,
      tenorTahun: 20,
      bungaPromoBp: 500,
      lamaPromoTahun: 20,
      bungaLanjutBp: 500,
      gajiGabungan: 9_000_000,
    });
    expect(hasil.cicilanAwal).toBe(hasil.cicilanLanjut);
    expect(hasil.cicilanAwal).toBe(1_187_920);
    expect(hasil.ujiKejutBunga).toHaveLength(0); // Bunga tetap sepanjang tenor
  });

  it('27: Menolak input negatif dan pembagian nol di fungsi bantu', () => {
    expect(() => bagiBulatKeAtas(100, 0)).toThrow(RangeError);
    expect(() =>
      hitungSkenarioPesta({ ...DASAR_DEMO, biayaPesta: -1 }),
    ).toThrow(RangeError);
  });
});

describe('4 variasi KPR subsidi (Kasus 28-31)', () => {
  it('28: Status belum menikah dengan batas gaji lajang lebih rendah', () => {
    const aturanLajang: AturanKprSubsidi = {
      ...ATURAN_FLPP_JABODETABEK_MENIKAH,
      statusNikah: 'belum_menikah',
      batasGaji: 12_000_000,
    };
    const hasil = cekKelayakanKprSubsidi(
      {
        wilayah: 'Kota Depok',
        gajiGabungan: 13_000_000,
        statusNikah: 'belum_menikah',
        sudahPunyaRumah: false,
        hargaRumah: 180_000_000,
      },
      aturanLajang,
    );
    expect(hasil.hasil).toBe('tidak_memenuhi');
  });

  it('29: Sudah punya rumah -> tidak memenuhi meski gaji kecil', () => {
    const hasil = cekKelayakanKprSubsidi(
      {
        wilayah: 'Kab. Bogor',
        gajiGabungan: 8_000_000,
        statusNikah: 'menikah',
        sudahPunyaRumah: true,
        hargaRumah: 180_000_000,
      },
      ATURAN_FLPP_JABODETABEK_MENIKAH,
    );
    expect(hasil.hasil).toBe('tidak_memenuhi');
    expect(hasil.alasan.join(' ')).toContain('belum memiliki rumah');
  });

  it('30: Harga rumah di atas batas subsidi -> tidak memenuhi', () => {
    const hasil = cekKelayakanKprSubsidi(
      {
        wilayah: 'Kab. Bogor',
        gajiGabungan: 10_000_000,
        statusNikah: 'menikah',
        sudahPunyaRumah: false,
        hargaRumah: 500_000_000,
      },
      ATURAN_FLPP_JABODETABEK_MENIKAH,
    );
    expect(hasil.hasil).toBe('tidak_memenuhi');
    expect(hasil.alasan.join(' ')).toContain('Rp185.000.000');
  });

  it('31: Aturan berstatus perlu_dicek -> kembalikan perlu_dicek meski angka lolos', () => {
    const hasil = cekKelayakanKprSubsidi(
      {
        wilayah: 'Kab. Bogor',
        gajiGabungan: 12_000_000,
        statusNikah: 'menikah',
        sudahPunyaRumah: false,
        hargaRumah: 180_000_000,
      },
      { ...ATURAN_FLPP_JABODETABEK_MENIKAH, status: 'perlu_dicek' },
    );
    expect(hasil.hasil).toBe('perlu_dicek');
  });
});

describe('biayaGedung dan hitungBatasAnggaranPesta', () => {
  it('hitungBiayaPesta menyertakan biayaGedung dan default 0 bila tidak diisi', () => {
    expect(
      hitungBiayaPesta({
        jumlahTamu: 300,
        hargaPerTamu: 200_000,
        biayaGedung: 25_000_000,
        kebutuhanLain: 35_000_000,
      }),
    ).toBe(120_000_000);
    expect(
      hitungBiayaPesta({
        jumlahTamu: 300,
        hargaPerTamu: 200_000,
        kebutuhanLain: 60_000_000,
      }),
    ).toBe(120_000_000);
  });

  it('hitungBatasAnggaranPesta: kasus H1 menghasilkan tepat Rp120.000.000', () => {
    const hasil = hitungBatasAnggaranPesta({
      tabungan: DASAR_DEMO.tabungan,
      danaDarurat: DASAR_DEMO.danaDarurat,
      setoranBulanan: DASAR_DEMO.setoranBulanan,
      hargaRumah: DASAR_DEMO.hargaRumah,
      uangMukaBp: DASAR_DEMO.uangMukaBp,
      biayaAwal: DASAR_DEMO.biayaAwal,
      batasTungguBulan: DASAR_DEMO.batasTungguBulan,
    });
    expect(hasil).toEqual({
      danaBolehDipakai: 150_000_000,
      batasSesuaiTunggu: 120_000_000,
      batasAnggaranPesta: 120_000_000,
    });
  });

  it('hitungBatasAnggaranPesta: tabungan di bawah dana darurat menghasilkan 0', () => {
    const hasil = hitungBatasAnggaranPesta({
      ...DASAR_DEMO,
      tabungan: 20_000_000,
    });
    expect(hasil.danaBolehDipakai).toBe(0);
    expect(hasil.batasAnggaranPesta).toBe(0);
  });

  it('hitungBatasAnggaranPesta: bila dana awal sudah tercukupi, dibatasi danaBolehDipakai', () => {
    const hasil = hitungBatasAnggaranPesta({
      ...DASAR_DEMO,
      setoranBulanan: 15_000_000,
      batasTungguBulan: 24,
    });
    expect(hasil.danaBolehDipakai).toBe(150_000_000);
    expect(hasil.batasSesuaiTunggu).toBeGreaterThan(hasil.danaBolehDipakai);
    expect(hasil.batasAnggaranPesta).toBe(150_000_000);
  });
});
