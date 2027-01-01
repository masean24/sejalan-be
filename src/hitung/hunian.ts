import { formatRupiah, TENOR_MAKS_KPR_BIASA_TAHUN, type JenisKpr, type KondisiRumah } from '../kontrak/umum.js';
import { hitungKpr, type HasilUjiKejutBunga } from './kpr.js';
import {
  bagiBulatKeAtas,
  hitungBiayaPesta,
  hitungPersenBasisPoin,
  hitungSkenarioPesta,
  type HasilHitungPesta,
} from './pesta.js';

/** Rencana subsidi bisa bertenor 40 tahun, tetapi pembandingnya, KPR biasa, tidak. */
function tenorUntukKprBiasa(tenorTahun: number): number {
  return Math.min(tenorTahun, TENOR_MAKS_KPR_BIASA_TAHUN);
}

/** Bunga KPR subsidi tetap 5% sampai lunas. Selain itu memakai bunga promo lalu bunga lanjut dari rencana. */
export function ketentuanBungaKpr(
  kpr: Pick<MasukanHitungHunian, 'jenis' | 'tenorTahun' | 'bungaPromoBp' | 'lamaPromoTahun' | 'bungaLanjutBp'>,
) {
  if (kpr.jenis === 'subsidi') {
    return { tenorTahun: kpr.tenorTahun, bungaPromoBp: 500, lamaPromoTahun: kpr.tenorTahun, bungaLanjutBp: 500 };
  }
  return {
    tenorTahun: tenorUntukKprBiasa(kpr.tenorTahun),
    bungaPromoBp: kpr.bungaPromoBp,
    lamaPromoTahun: kpr.lamaPromoTahun,
    bungaLanjutBp: kpr.bungaLanjutBp,
  };
}

export interface MasukanHitungHunian {
  jenis: JenisKpr;
  kondisiRumah?: KondisiRumah;
  tipeRumah?: string;
  hargaRumah: number;
  biayaAwal: number;
  biayaRenovasi?: number;
  uangMukaBp: number;
  tenorTahun: number;
  tenorBulan?: number | null;
  bungaPromoBp: number;
  lamaPromoTahun: number;
  bungaLanjutBp: number;
  batasRasioBp: number;
  tabungan: number;
  danaDarurat: number;
  setoranBulanan: number;
  gajiGabungan: number;
  cicilanLain: number;
  biayaPesta: number;
  batasTungguBulan?: number;
}

export interface HasilHitungHunian {
  jenis: JenisKpr;
  labelSkema: string;
  kondisiRumah: KondisiRumah;
  tipeRumah: string;
  hargaRumah: number;
  biayaAwalDanRenovasi: number;
  uangMuka: number;
  danaAwalTotal: number;
  pinjaman: number;
  sisaPinjamanSetelahPromo: number;
  tenorBulan: number;
  cicilanAwal: number;
  cicilanLanjut: number;
  rasioAwalBp: number | null;
  rasioLanjutBp: number | null;
  batasRasioBp: number;
  lewatBatasRasio: boolean;
  ujiKejutBunga: HasilUjiKejutBunga[];
  totalBayarEstimasi: number;
  totalBungaEstimasi: number;
  hasilPesta: HasilHitungPesta;
  layakKeseluruhan: boolean;
  peringatan: string[];
}

export interface ItemKomparasiSkemaHunian {
  jenis: JenisKpr;
  label: string;
  ringkasan_skema: string;
  uang_muka_bp: number;
  dana_awal_total: number;
  pinjaman: number;
  tenor_bulan: number;
  bulan_menunggu: number | null;
  cicilan_awal: number;
  cicilan_lanjut: number;
  rasio_lanjut_bp: number | null;
  total_bayar_estimasi: number;
  total_bunga_estimasi: number;
  lewat_batas_tunggu: boolean;
  lewat_batas_rasio: boolean;
  layak_keseluruhan: boolean;
  uji_kejut_bunga: HasilUjiKejutBunga[];
  kelebihan: string[];
  risiko: string[];
}

export interface MasukanSolverKompromi {
  tabungan: number;
  danaDarurat: number;
  setoranBulanan: number;
  gajiGabungan: number;
  cicilanLain: number;
  jenisHunian: JenisKpr;
  hargaRumah: number;
  biayaAwal: number;
  biayaRenovasi?: number;
  uangMukaBp: number;
  tenorTahun: number;
  tenorBulan?: number | null;
  bungaPromoBp: number;
  lamaPromoTahun: number;
  bungaLanjutBp: number;
  batasRasioBp: number;
  targetTamuSaatIni: number;
  hargaPerTamu: number;
  kebutuhanLain: number;
  persenPajakBp?: number;
  biayaTetapTambahan?: number;
  biayaLembur?: number;
  batasTungguBulan: number;
}

export interface HasilSolverKompromi {
  kondisi_saat_ini: {
    target_tamu: number;
    biaya_pesta: number;
    bulan_menunggu: number | null;
    sanggup_dibayar: boolean;
    lewat_batas_tunggu: boolean;
    lewat_batas_rasio: boolean;
    aman_saat_bunga_naik_2_persen: boolean;
  };
  jalur_tamu_optimal: {
    jumlah_tamu_maksimal_aman: number | null;
    pengurangan_tamu: number | null;
    biaya_pesta_optimal: number | null;
    bulan_menunggu_optimal: number | null;
    ringkasan: string;
  };
  jalur_tambah_setoran: {
    tambahan_setoran_bulanan: number | null;
    setoran_bulanan_dibutuhkan: number | null;
    ringkasan: string;
  };
  jalur_hemat_biaya_pesta: {
    target_penghematan_rupiah: number;
    target_harga_per_tamu: number | null;
    ringkasan: string;
  };
  jalur_tahan_bunga_floating: {
    relevan: boolean;
    dp_minimum_tahan_2_persen_bp: number | null;
    harga_rumah_maksimal_aman: number | null;
    ringkasan: string;
  };
}

export interface HasilSkorTransparansiVendor {
  skor: number;
  tingkat_risiko: 'rendah' | 'sedang' | 'tinggi' | 'kritis';
  total_paket_utama: number;
  total_biaya_tambahan: number;
  rasio_tambahan_bp: number;
  jumlah_perlu_ditanyakan: number;
  alasan: string[];
  pertanyaan_wajib: string[];
}

function labelSkemaHunian(jenis: JenisKpr): string {
  switch (jenis) {
    case 'biasa':
      return 'KPR Komersial Bank';
    case 'subsidi':
      return 'KPR Subsidi FLPP';
    case 'cash_bertahap':
      return 'Cash Bertahap (0% Bunga Bank)';
    case 'cash_keras':
      return 'Cash Keras / Tunai Penuh';
  }
}

function hitungRasioBp(
  cicilan: number,
  cicilanLain: number,
  gajiGabungan: number,
): number | null {
  if (gajiGabungan <= 0) return null;
  return Math.round(((cicilan + cicilanLain) * 10_000) / gajiGabungan);
}

/**
 * Mesin hitung terpadu untuk seluruh skema kepemilikan hunian:
 * KPR Komersial, KPR Subsidi FLPP, Cash Bertahap (0% bunga), dan Cash Keras (tunai).
 * 100% deterministik, bilangan bulat rupiah & basis poin.
 */
export function hitungPembelianRumah(
  masukan: MasukanHitungHunian,
): HasilHitungHunian {
  const kondisiRumah: KondisiRumah = masukan.kondisiRumah ?? 'baru_developer';
  const tipeRumah = masukan.tipeRumah ?? '45/72';
  const biayaRenovasi = masukan.biayaRenovasi ?? 0;
  const biayaAwalDanRenovasi = masukan.biayaAwal + biayaRenovasi;
  const peringatan: string[] = [];

  if (masukan.jenis === 'cash_keras') {
    const hasilPesta = hitungSkenarioPesta({
      tabungan: masukan.tabungan,
      danaDarurat: masukan.danaDarurat,
      setoranBulanan: masukan.setoranBulanan,
      hargaRumah: masukan.hargaRumah,
      uangMukaBp: 10_000, // 100% harga rumah dibayar tunai
      biayaAwal: biayaAwalDanRenovasi,
      biayaPesta: masukan.biayaPesta,
      batasTungguBulan: masukan.batasTungguBulan,
    });
    const rasio = hitungRasioBp(0, masukan.cicilanLain, masukan.gajiGabungan);
    const lewatBatasRasio = rasio !== null && rasio > masukan.batasRasioBp;
    peringatan.push(...hasilPesta.peringatan);

    return {
      jenis: 'cash_keras',
      labelSkema: labelSkemaHunian('cash_keras'),
      kondisiRumah,
      tipeRumah,
      hargaRumah: masukan.hargaRumah,
      biayaAwalDanRenovasi,
      uangMuka: masukan.hargaRumah,
      danaAwalTotal: masukan.hargaRumah + biayaAwalDanRenovasi,
      pinjaman: 0,
      sisaPinjamanSetelahPromo: 0,
      tenorBulan: 0,
      cicilanAwal: 0,
      cicilanLanjut: 0,
      rasioAwalBp: rasio,
      rasioLanjutBp: rasio,
      batasRasioBp: masukan.batasRasioBp,
      lewatBatasRasio,
      ujiKejutBunga: [],
      totalBayarEstimasi: masukan.hargaRumah + biayaAwalDanRenovasi,
      totalBungaEstimasi: 0,
      hasilPesta,
      layakKeseluruhan:
        hasilPesta.sanggupDibayar && !hasilPesta.lewatBatasTunggu && !lewatBatasRasio,
      peringatan,
    };
  }

  if (masukan.jenis === 'cash_bertahap') {
    const tenorBulan = Math.max(1, masukan.tenorBulan ?? 36);
    const hasilPesta = hitungSkenarioPesta({
      tabungan: masukan.tabungan,
      danaDarurat: masukan.danaDarurat,
      setoranBulanan: masukan.setoranBulanan,
      hargaRumah: masukan.hargaRumah,
      uangMukaBp: masukan.uangMukaBp,
      biayaAwal: biayaAwalDanRenovasi,
      biayaPesta: masukan.biayaPesta,
      batasTungguBulan: masukan.batasTungguBulan,
    });
    const pinjaman = Math.max(0, masukan.hargaRumah - hasilPesta.uangMuka);
    const cicilan = pinjaman > 0 ? bagiBulatKeAtas(pinjaman, tenorBulan) : 0;
    const rasio = hitungRasioBp(cicilan, masukan.cicilanLain, masukan.gajiGabungan);
    const lewatBatasRasio = rasio === null || rasio > masukan.batasRasioBp;

    peringatan.push(...hasilPesta.peringatan);
    if (rasio === null) {
      peringatan.push('Rasio cicilan cash bertahap tidak dapat dihitung karena gaji gabungan Rp0.');
    } else if (lewatBatasRasio) {
      peringatan.push(
        `Cicilan cash bertahap ${tenorBulan} bulan (${formatRupiah(cicilan)}/bln) mencapai ${(rasio / 100).toFixed(1)}% gaji gabungan, melewati batas aman ${(masukan.batasRasioBp / 100).toFixed(0)}%.`,
      );
    }

    return {
      jenis: 'cash_bertahap',
      labelSkema: labelSkemaHunian('cash_bertahap'),
      kondisiRumah,
      tipeRumah,
      hargaRumah: masukan.hargaRumah,
      biayaAwalDanRenovasi,
      uangMuka: hasilPesta.uangMuka,
      danaAwalTotal: hasilPesta.danaAwalKpr,
      pinjaman,
      sisaPinjamanSetelahPromo: 0,
      tenorBulan,
      cicilanAwal: cicilan,
      cicilanLanjut: cicilan,
      rasioAwalBp: rasio,
      rasioLanjutBp: rasio,
      batasRasioBp: masukan.batasRasioBp,
      lewatBatasRasio,
      ujiKejutBunga: [],
      totalBayarEstimasi: hasilPesta.danaAwalKpr + pinjaman,
      totalBungaEstimasi: 0,
      hasilPesta,
      layakKeseluruhan:
        hasilPesta.sanggupDibayar && !hasilPesta.lewatBatasTunggu && !lewatBatasRasio,
      peringatan,
    };
  }

  // KPR Biasa & KPR Subsidi FLPP
  const hasilPesta = hitungSkenarioPesta({
    tabungan: masukan.tabungan,
    danaDarurat: masukan.danaDarurat,
    setoranBulanan: masukan.setoranBulanan,
    hargaRumah: masukan.hargaRumah,
    uangMukaBp: masukan.uangMukaBp,
    biayaAwal: biayaAwalDanRenovasi,
    biayaPesta: masukan.biayaPesta,
    batasTungguBulan: masukan.batasTungguBulan,
  });
  const pinjaman = Math.max(0, masukan.hargaRumah - hasilPesta.uangMuka);
  const hasilKpr = hitungKpr({
    pinjaman,
    ...ketentuanBungaKpr(masukan),
    gajiGabungan: masukan.gajiGabungan,
    cicilanLain: masukan.cicilanLain,
    batasRasioBp: masukan.batasRasioBp,
  });

  const sisaBulan = Math.max(0, hasilKpr.tenorBulan - hasilKpr.lamaPromoBulan);
  const totalCicilan =
    hasilKpr.cicilanAwal * hasilKpr.lamaPromoBulan + hasilKpr.cicilanLanjut * sisaBulan;
  const totalBungaEstimasi = Math.max(0, totalCicilan - pinjaman);

  peringatan.push(...hasilPesta.peringatan, ...hasilKpr.peringatan);

  return {
    jenis: masukan.jenis,
    labelSkema: labelSkemaHunian(masukan.jenis),
    kondisiRumah,
    tipeRumah,
    hargaRumah: masukan.hargaRumah,
    biayaAwalDanRenovasi,
    uangMuka: hasilPesta.uangMuka,
    danaAwalTotal: hasilPesta.danaAwalKpr,
    pinjaman,
    sisaPinjamanSetelahPromo: hasilKpr.sisaPinjamanSetelahPromo,
    tenorBulan: hasilKpr.tenorBulan,
    cicilanAwal: hasilKpr.cicilanAwal,
    cicilanLanjut: hasilKpr.cicilanLanjut,
    rasioAwalBp: hasilKpr.rasioAwalBp,
    rasioLanjutBp: hasilKpr.rasioLanjutBp,
    batasRasioBp: masukan.batasRasioBp,
    lewatBatasRasio: hasilKpr.lewatBatasRasio,
    ujiKejutBunga: hasilKpr.ujiKejutBunga,
    totalBayarEstimasi: hasilPesta.danaAwalKpr + totalCicilan,
    totalBungaEstimasi,
    hasilPesta,
    layakKeseluruhan:
      hasilPesta.sanggupDibayar &&
      !hasilPesta.lewatBatasTunggu &&
      !hasilKpr.lewatBatasRasio,
    peringatan,
  };
}

/**
 * Membandingkan 4 cara kepemilikan rumah (KPR Biasa, KPR Subsidi FLPP, Cash Bertahap, Cash Keras)
 * secara berdampingan untuk membantu pasangan memilih skema terbaik.
 */
export function bandingkanSkemaHunian(params: {
  hargaRumah: number;
  kondisiRumah: KondisiRumah;
  tipeRumah: string;
  biayaAwal: number;
  biayaRenovasi: number;
  uangMukaBpSaatIni: number;
  tenorTahunKpr: number;
  bungaPromoBp: number;
  lamaPromoTahun: number;
  bungaLanjutBp: number;
  batasRasioBp: number;
  tenorCashBertahapBulan: number;
  tabungan: number;
  danaDarurat: number;
  setoranBulanan: number;
  gajiGabungan: number;
  cicilanLain: number;
  biayaPesta: number;
  batasTungguBulan: number;
  /** Batas gaji KPR subsidi FLPP (default Rp14 juta untuk pasangan menikah Jabodetabek). */
  batasGajiSubsidi?: number;
}): ItemKomparasiSkemaHunian[] {
  const batasGajiSubsidi = params.batasGajiSubsidi ?? 14_000_000;
  const hargaAtauKondisiLewatSubsidi =
    params.hargaRumah > 185_000_000 || params.kondisiRumah === 'rumah_second';
  const gajiLewatBatasSubsidi = params.gajiGabungan > batasGajiSubsidi;
  const risikoSubsidi: string[] = [];
  if (hargaAtauKondisiLewatSubsidi) {
    risikoSubsidi.push(
      'Harga rumah target saat ini di atas batas FLPP Jabodetabek (Rp185 jt) atau merupakan rumah second — perlu ganti unit subsidi untuk skema ini.',
    );
  }
  if (gajiLewatBatasSubsidi) {
    risikoSubsidi.push(
      `Gaji gabungan (${formatRupiah(params.gajiGabungan)}) melewati batas maksimal KPR subsidi FLPP (${formatRupiah(batasGajiSubsidi)}).`,
    );
  }
  if (risikoSubsidi.length === 0) {
    risikoSubsidi.push('Wajib lolos verifikasi MBR/FLPP dan bukan pemilik rumah sebelumnya.');
  }

  const daftar: Array<{
    jenis: JenisKpr;
    uangMukaBp: number;
    tenorBulan?: number;
    ringkasan: string;
    kelebihan: string[];
    risiko: string[];
  }> = [
    {
      jenis: 'biasa',
      uangMukaBp: params.uangMukaBpSaatIni,
      ringkasan: `DP ${(params.uangMukaBpSaatIni / 100).toFixed(0)}%, tenor ${tenorUntukKprBiasa(params.tenorTahunKpr)} tahun, promo ${(params.bungaPromoBp / 100).toFixed(1)}% lalu floating ${(params.bungaLanjutBp / 100).toFixed(1)}%.`,
      kelebihan: [
        'Bisa menempati rumah lebih cepat dengan DP fleksibel (10%–20%).',
        'Berlaku untuk rumah baru developer, rumah jadi, maupun rumah second.',
      ],
      risiko: [
        'Total bunga jangka panjang tinggi dan cicilan naik setelah masa promo berakhir.',
      ],
    },
    {
      jenis: 'subsidi',
      uangMukaBp: 100, // 1% DP minimal FLPP
      ringkasan:
        'Bunga tetap 5% sepanjang tenor (FLPP), DP mulai 1% — khusus rumah baru subsidi ≤ Rp185 jt & memenuhi batas gaji.',
      kelebihan: [
        'Cicilan tetap 5% sampai lunas tanpa risiko lonjakan bunga floating.',
        'Dana awal sangat ringan.',
      ],
      risiko: risikoSubsidi,
    },
    {
      jenis: 'cash_bertahap',
      uangMukaBp: Math.max(2000, params.uangMukaBpSaatIni),
      tenorBulan: params.tenorCashBertahapBulan,
      ringkasan: `DP ${Math.max(20, Math.round(params.uangMukaBpSaatIni / 100))}%, sisa dicicil langsung ke developer/pemilik selama ${params.tenorCashBertahapBulan} bulan tanpa bunga bank.`,
      kelebihan: [
        'Bebas bunga bank (0%) dan bebas risiko floating.',
        'Proses akad lebih ringkas tanpa BI Checking / SLIK bank.',
      ],
      risiko: [
        'Cicilan bulanan jauh lebih besar karena tenor pendek (1–5 tahun).',
      ],
    },
    {
      jenis: 'cash_keras',
      uangMukaBp: 10_000,
      ringkasan:
        'Bayar tunai 100% di muka (termasuk biaya surat & renovasi) — bebas bunga & bebas cicilan bulanan.',
      kelebihan: [
        'Total bayar paling murah (Rp0 bunga) dan arus kas bulanan setelah akad lega.',
        'Daya tawar diskon harga tertinggi, terutama untuk rumah second & rumah jadi.',
      ],
      risiko: [
        'Waktu menabung jauh lebih panjang dan rawan terkejar kenaikan harga properti.',
      ],
    },
  ];

  return daftar.map((cfg) => {
    const h = hitungPembelianRumah({
      jenis: cfg.jenis,
      kondisiRumah: params.kondisiRumah,
      tipeRumah: params.tipeRumah,
      hargaRumah: params.hargaRumah,
      biayaAwal: params.biayaAwal,
      biayaRenovasi: params.biayaRenovasi,
      uangMukaBp: cfg.uangMukaBp,
      tenorTahun: params.tenorTahunKpr,
      tenorBulan: cfg.tenorBulan ?? null,
      bungaPromoBp: params.bungaPromoBp,
      lamaPromoTahun: params.lamaPromoTahun,
      bungaLanjutBp: params.bungaLanjutBp,
      batasRasioBp: params.batasRasioBp,
      tabungan: params.tabungan,
      danaDarurat: params.danaDarurat,
      setoranBulanan: params.setoranBulanan,
      gajiGabungan: params.gajiGabungan,
      cicilanLain: params.cicilanLain,
      biayaPesta: params.biayaPesta,
      batasTungguBulan: params.batasTungguBulan,
    });

    const layakSubsidiTambahan =
      cfg.jenis !== 'subsidi' ||
      (!hargaAtauKondisiLewatSubsidi && !gajiLewatBatasSubsidi);

    return {
      jenis: cfg.jenis,
      label: h.labelSkema,
      ringkasan_skema: cfg.ringkasan,
      uang_muka_bp: cfg.uangMukaBp,
      dana_awal_total: h.danaAwalTotal,
      pinjaman: h.pinjaman,
      tenor_bulan: h.tenorBulan,
      bulan_menunggu: h.hasilPesta.bulanMenunggu,
      cicilan_awal: h.cicilanAwal,
      cicilan_lanjut: h.cicilanLanjut,
      rasio_lanjut_bp: h.rasioLanjutBp,
      total_bayar_estimasi: h.totalBayarEstimasi,
      total_bunga_estimasi: h.totalBungaEstimasi,
      lewat_batas_tunggu: h.hasilPesta.lewatBatasTunggu,
      lewat_batas_rasio: h.lewatBatasRasio,
      layak_keseluruhan: h.layakKeseluruhan && layakSubsidiTambahan,
      uji_kejut_bunga: h.ujiKejutBunga,
      kelebihan: cfg.kelebihan,
      risiko: cfg.risiko,
    };
  });
}

function hitungBiayaPestaDenganStruktur(params: {
  jumlahTamu: number;
  hargaPerTamu: number;
  kebutuhanLain: number;
  persenPajakBp: number;
  biayaTetapTambahan: number;
  biayaLembur: number;
}): number {
  const dasar = hitungBiayaPesta({
    jumlahTamu: params.jumlahTamu,
    hargaPerTamu: params.hargaPerTamu,
    kebutuhanLain: params.kebutuhanLain,
  });
  const pajak =
    params.persenPajakBp > 0
      ? hitungPersenBasisPoin(
          params.jumlahTamu * params.hargaPerTamu,
          params.persenPajakBp,
        )
      : 0;
  return dasar + pajak + params.biayaTetapTambahan + params.biayaLembur;
}

/**
 * Goal-Seeking Solver deterministik (tanpa tebakan AI):
 * Mencari 4 jalan keluar matematis ketika target pesta & target rumah saling berbenturan.
 */
export function cariSolusiKompromi(
  masukan: MasukanSolverKompromi,
): HasilSolverKompromi {
  const persenPajakBp = masukan.persenPajakBp ?? 0;
  const biayaTetapTambahan = masukan.biayaTetapTambahan ?? 0;
  const biayaLembur = masukan.biayaLembur ?? 0;

  const biayaSaatIni = hitungBiayaPestaDenganStruktur({
    jumlahTamu: masukan.targetTamuSaatIni,
    hargaPerTamu: masukan.hargaPerTamu,
    kebutuhanLain: masukan.kebutuhanLain,
    persenPajakBp,
    biayaTetapTambahan,
    biayaLembur,
  });

  const evalSaatIni = hitungPembelianRumah({
    jenis: masukan.jenisHunian,
    hargaRumah: masukan.hargaRumah,
    biayaAwal: masukan.biayaAwal,
    biayaRenovasi: masukan.biayaRenovasi,
    uangMukaBp: masukan.uangMukaBp,
    tenorTahun: masukan.tenorTahun,
    tenorBulan: masukan.tenorBulan,
    bungaPromoBp: masukan.bungaPromoBp,
    lamaPromoTahun: masukan.lamaPromoTahun,
    bungaLanjutBp: masukan.bungaLanjutBp,
    batasRasioBp: masukan.batasRasioBp,
    tabungan: masukan.tabungan,
    danaDarurat: masukan.danaDarurat,
    setoranBulanan: masukan.setoranBulanan,
    gajiGabungan: masukan.gajiGabungan,
    cicilanLain: masukan.cicilanLain,
    biayaPesta: biayaSaatIni,
    batasTungguBulan: masukan.batasTungguBulan,
  });

  const ujiPlus2 = evalSaatIni.ujiKejutBunga.find((u) => u.kenaikanBp === 200);
  const amanPlus2 = ujiPlus2 ? !ujiPlus2.lewatBatasRasio : !evalSaatIni.lewatBatasRasio;

  // Jalur 1: Binary search jumlah tamu maksimal yang sanggup dibayar & <= batasTungguBulan
  let kiri = 0;
  let kanan = masukan.targetTamuSaatIni;
  let tamuAman: number | null = null;
  let biayaAman: number | null = null;
  let bulanAman: number | null = null;

  while (kiri <= kanan) {
    const tengah = Math.floor((kiri + kanan) / 2);
    const biayaCoba = hitungBiayaPestaDenganStruktur({
      jumlahTamu: tengah,
      hargaPerTamu: masukan.hargaPerTamu,
      kebutuhanLain: masukan.kebutuhanLain,
      persenPajakBp,
      biayaTetapTambahan,
      biayaLembur: 0, // Di mode kompromi, lembur opsional dipangkas terlebih dahulu
    });
    const hasilCoba = hitungPembelianRumah({
      jenis: masukan.jenisHunian,
      hargaRumah: masukan.hargaRumah,
      biayaAwal: masukan.biayaAwal,
      biayaRenovasi: masukan.biayaRenovasi,
      uangMukaBp: masukan.uangMukaBp,
      tenorTahun: masukan.tenorTahun,
      tenorBulan: masukan.tenorBulan,
      bungaPromoBp: masukan.bungaPromoBp,
      lamaPromoTahun: masukan.lamaPromoTahun,
      bungaLanjutBp: masukan.bungaLanjutBp,
      batasRasioBp: masukan.batasRasioBp,
      tabungan: masukan.tabungan,
      danaDarurat: masukan.danaDarurat,
      setoranBulanan: masukan.setoranBulanan,
      gajiGabungan: masukan.gajiGabungan,
      cicilanLain: masukan.cicilanLain,
      biayaPesta: biayaCoba,
      batasTungguBulan: masukan.batasTungguBulan,
    });

    if (hasilCoba.hasilPesta.sanggupDibayar && !hasilCoba.hasilPesta.lewatBatasTunggu) {
      tamuAman = tengah;
      biayaAman = biayaCoba;
      bulanAman = hasilCoba.hasilPesta.bulanMenunggu;
      kiri = tengah + 1;
    } else {
      kanan = tengah - 1;
    }
  }

  const penguranganTamu =
    tamuAman !== null ? Math.max(0, masukan.targetTamuSaatIni - tamuAman) : null;

  // Jalur 2: Pertahankan jumlah tamu saat ini, cari tambahan setoran bulanan
  let tambahanSetoran: number | null = null;
  let setoranDibutuhkan: number | null = null;
  let ringkasanSetoran: string;

  if (!evalSaatIni.hasilPesta.sanggupDibayar) {
    ringkasanSetoran = `Tabungan saat ini belum mencukupi biaya pesta tanpa dana darurat (kurang ${formatRupiah(evalSaatIni.hasilPesta.kekuranganPesta)}). Perlu menurunkan biaya pesta atau menunda jadwal akad.`;
  } else if (!evalSaatIni.hasilPesta.lewatBatasTunggu) {
    tambahanSetoran = 0;
    setoranDibutuhkan = masukan.setoranBulanan;
    ringkasanSetoran = `Setoran bulanan ${formatRupiah(masukan.setoranBulanan)} sudah cukup untuk target ${masukan.batasTungguBulan} bulan.`;
  } else if (masukan.batasTungguBulan > 0) {
    setoranDibutuhkan = bagiBulatKeAtas(
      evalSaatIni.hasilPesta.kekuranganDanaAwal,
      masukan.batasTungguBulan,
    );
    tambahanSetoran = Math.max(0, setoranDibutuhkan - masukan.setoranBulanan);
    ringkasanSetoran = `Untuk mempertahankan ${masukan.targetTamuSaatIni} tamu tanpa mengundur rumah, setoran bulanan perlu naik ${formatRupiah(tambahanSetoran)} menjadi ${formatRupiah(setoranDibutuhkan)}/bulan.`;
  } else {
    ringkasanSetoran = `Target 0 bulan tunggu tidak tercapai tanpa menambah tabungan awal sebesar ${formatRupiah(evalSaatIni.hasilPesta.kekuranganDanaAwal)}.`;
  }

  // Jalur 3: Target penghematan biaya pesta agar tepat masuk batas tunggu dengan setoran sekarang
  const danaBoleh = Math.max(0, masukan.tabungan - masukan.danaDarurat);
  const kapasitasTotalSaatTarget =
    danaBoleh + masukan.setoranBulanan * masukan.batasTungguBulan;
  const biayaPestaMaksUntukTarget = Math.min(
    danaBoleh,
    kapasitasTotalSaatTarget - evalSaatIni.danaAwalTotal,
  );
  const targetPenghematan = Math.max(0, biayaSaatIni - Math.max(0, biayaPestaMaksUntukTarget));
  const targetHargaPerTamu =
    masukan.targetTamuSaatIni === 0
      ? null
      : targetPenghematan > 0
        ? Math.max(
            0,
            masukan.hargaPerTamu -
              bagiBulatKeAtas(targetPenghematan, masukan.targetTamuSaatIni),
          )
        : masukan.hargaPerTamu;

  const ringkasanHemat =
    targetPenghematan === 0
      ? 'Biaya pesta saat ini sudah berada di dalam kapasitas anggaran target.'
      : targetHargaPerTamu === null
        ? `Untuk target 0 tamu dengan setoran tetap, perlu penghematan total ${formatRupiah(targetPenghematan)} pada biaya gedung atau kebutuhan lain.`
        : `Jika tetap ${masukan.targetTamuSaatIni} tamu dan setoran tetap, perlu penghematan total ${formatRupiah(targetPenghematan)} (setara menurunkan harga per tamu menjadi sekitar ${formatRupiah(targetHargaPerTamu)}/tamu atau negosiasi kebutuhan lain).`;

  // Jalur 4: Ketahanan terhadap lonjakan bunga floating +2% (+200 bp) untuk KPR biasa
  let dpMinimumBp: number | null = null;
  let hargaRumahMaksAman: number | null = null;
  let ringkasanBunga =
    'Skema hunian ini tidak memiliki risiko kenaikan bunga floating bank.';

  if (masukan.jenisHunian === 'biasa') {
    for (let dp = 1000; dp <= 5000; dp += 500) {
      const um = hitungPersenBasisPoin(masukan.hargaRumah, dp);
      const cek = hitungKpr({
        pinjaman: Math.max(0, masukan.hargaRumah - um),
        tenorTahun: tenorUntukKprBiasa(masukan.tenorTahun),
        bungaPromoBp: masukan.bungaPromoBp,
        lamaPromoTahun: masukan.lamaPromoTahun,
        bungaLanjutBp: masukan.bungaLanjutBp,
        gajiGabungan: masukan.gajiGabungan,
        cicilanLain: masukan.cicilanLain,
        batasRasioBp: masukan.batasRasioBp,
      });
      const stress2 = cek.ujiKejutBunga.find((u) => u.kenaikanBp === 200);
      if (!cek.lewatBatasRasio && (!stress2 || !stress2.lewatBatasRasio)) {
        dpMinimumBp = dp;
        break;
      }
    }

    // Binary search harga rumah maksimal (kelipatan Rp5.000.000) yang aman saat bunga +2%
    let lo = 100_000_000;
    let hi = Math.max(masukan.hargaRumah, 2_000_000_000);
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2 / 5_000_000) * 5_000_000;
      if (mid < lo) break;
      const um = hitungPersenBasisPoin(mid, masukan.uangMukaBp);
      const cek = hitungKpr({
        pinjaman: Math.max(0, mid - um),
        tenorTahun: tenorUntukKprBiasa(masukan.tenorTahun),
        bungaPromoBp: masukan.bungaPromoBp,
        lamaPromoTahun: masukan.lamaPromoTahun,
        bungaLanjutBp: masukan.bungaLanjutBp,
        gajiGabungan: masukan.gajiGabungan,
        cicilanLain: masukan.cicilanLain,
        batasRasioBp: masukan.batasRasioBp,
      });
      const stress2 = cek.ujiKejutBunga.find((u) => u.kenaikanBp === 200);
      if (!cek.lewatBatasRasio && (!stress2 || !stress2.lewatBatasRasio)) {
        hargaRumahMaksAman = mid;
        lo = mid + 5_000_000;
      } else {
        hi = mid - 5_000_000;
      }
    }

    const lewatSaatNaik1Persen = evalSaatIni.ujiKejutBunga.some((u) => u.kenaikanBp === 100 && u.lewatBatasRasio);
    const peringatanNaik1Persen =
      lewatSaatNaik1Persen && !evalSaatIni.lewatBatasRasio
        ? 'Kenaikan bunga 1% saja sudah membuat cicilan melewati batas. '
        : '';
    const keteranganHargaMaks =
      hargaRumahMaksAman !== null
        ? `batas harga rumah aman sekitar ${formatRupiah(hargaRumahMaksAman)} dengan DP sekarang`
        : 'dengan DP sekarang belum ada rentang rumah mulai Rp100 juta yang aman';
    ringkasanBunga = amanPlus2
      ? `Cicilan KPR tetap aman (${(masukan.batasRasioBp / 100).toFixed(0)}% gaji) bahkan bila bunga floating naik +2%.`
      : dpMinimumBp !== null
        ? `${peringatanNaik1Persen}Jika bunga floating naik +2%, DP minimal ${(dpMinimumBp / 100).toFixed(0)}% dibutuhkan agar cicilan tetap aman (atau ${keteranganHargaMaks}).`
        : hargaRumahMaksAman !== null
          ? `${peringatanNaik1Persen}Dengan gaji gabungan saat ini, harga rumah maksimal yang tahan lonjakan bunga +2% sekitar ${formatRupiah(hargaRumahMaksAman)}.`
          : `${peringatanNaik1Persen}Dengan gaji gabungan dan cicilan saat ini, belum ada rentang harga rumah mulai Rp100 juta yang tahan lonjakan bunga +2% pada DP sekarang; perlu menaikkan penghasilan, mengurangi cicilan lain, atau memperbesar DP.`;
  }

  return {
    kondisi_saat_ini: {
      target_tamu: masukan.targetTamuSaatIni,
      biaya_pesta: biayaSaatIni,
      bulan_menunggu: evalSaatIni.hasilPesta.bulanMenunggu,
      sanggup_dibayar: evalSaatIni.hasilPesta.sanggupDibayar,
      lewat_batas_tunggu: evalSaatIni.hasilPesta.lewatBatasTunggu,
      lewat_batas_rasio: evalSaatIni.lewatBatasRasio,
      aman_saat_bunga_naik_2_persen: amanPlus2,
    },
    jalur_tamu_optimal: {
      jumlah_tamu_maksimal_aman: tamuAman,
      pengurangan_tamu: penguranganTamu,
      biaya_pesta_optimal: biayaAman,
      bulan_menunggu_optimal: bulanAman,
      ringkasan: evalSaatIni.lewatBatasRasio
        ? `Rasio cicilan hunian (${formatRupiah(evalSaatIni.cicilanLanjut)}/bulan, ${((evalSaatIni.rasioLanjutBp ?? 0) / 100).toFixed(1)}% gaji) melewati batas ${(masukan.batasRasioBp / 100).toFixed(0)}% gaji. Mengurangi jumlah tamu tidak menurunkan cicilan; sesuaikan harga rumah, uang muka, atau tenor/skema pembelian rumah.`
        : tamuAman === null
          ? 'Bahkan dengan 0 tamu, kebutuhan lain dan dana rumah masih melewati batas tunggu; sesuaikan kebutuhan lain, tipe rumah, atau batas tunggu.'
          : penguranganTamu === 0
            ? `Jumlah ${tamuAman} tamu sesuai batas dana dan waktu tunggu (${bulanAman ?? 0} bulan, tanpa lembur opsional).`
            : `Jumlah tamu yang sesuai target ${masukan.batasTungguBulan} bulan adalah ${tamuAman} tamu (kurangi ${penguranganTamu} tamu, biaya ${formatRupiah(biayaAman ?? 0)}, siap dalam ${bulanAman ?? 0} bulan).`,
    },
    jalur_tambah_setoran: {
      tambahan_setoran_bulanan: tambahanSetoran,
      setoran_bulanan_dibutuhkan: setoranDibutuhkan,
      ringkasan: ringkasanSetoran,
    },
    jalur_hemat_biaya_pesta: {
      target_penghematan_rupiah: targetPenghematan,
      target_harga_per_tamu: targetHargaPerTamu,
      ringkasan: ringkasanHemat,
    },
    jalur_tahan_bunga_floating: {
      relevan: masukan.jenisHunian === 'biasa',
      dp_minimum_tahan_2_persen_bp: dpMinimumBp,
      harga_rumah_maksimal_aman: hargaRumahMaksAman,
      ringkasan: ringkasanBunga,
    },
  };
}

/**
 * Menghitung skor transparansi vendor (0-100) secara deterministik berdasarkan
 * biaya tersembunyi, klausul menggantung, dan percobaan prompt injection.
 */
export function hitungSkorTransparansiVendor(params: {
  biaya: Array<{
    jenis: string;
    nilai: number | null;
    kutipan: string;
    perlu_ditanyakan: boolean;
  }>;
  terdeteksiInjeksi: boolean;
  vendorPenuh: boolean;
}): HasilSkorTransparansiVendor {
  const JENIS_UTAMA = new Set([
    'paket',
    'katering',
    'sewa_gedung',
    'paket_wo',
    'dekorasi',
    'dokumentasi',
    'rias_pengantin',
  ]);

  let totalPaketUtama = 0;
  let totalBiayaTambahan = 0;
  let jumlahPerluDitanyakan = 0;
  let adaLemburAtauCharge = false;
  const alasan: string[] = [];
  const pertanyaanWajib: string[] = [];

  for (const item of params.biaya) {
    const jenis = item.jenis.toLowerCase();
    if (item.perlu_ditanyakan || item.nilai === null) {
      jumlahPerluDitanyakan += 1;
      pertanyaanWajib.push(
        `Mohon kepastian nominal tertulis untuk "${item.jenis.replaceAll('_', ' ')}" (tertulis: "${item.kutipan}").`,
      );
    }
    if (item.nilai !== null) {
      if (JENIS_UTAMA.has(jenis)) {
        totalPaketUtama += item.nilai;
      } else {
        totalBiayaTambahan += item.nilai;
      }
    }
    if (item.nilai !== 0 && /(lembur|overtime|vendor_luar|charge|listrik|genset)/i.test(jenis)) {
      adaLemburAtauCharge = true;
    }
  }

  let skor = 100;
  if (params.terdeteksiInjeksi) {
    skor -= 30;
    alasan.push(
      'Perisai Keamanan AI mendeteksi instruksi mencurigakan/manipulatif di dalam teks vendor dan langsung memblokirnya.',
    );
  }
  if (params.vendorPenuh) {
    skor -= 10;
    alasan.push('Vendor menyatakan jadwal penuh pada tanggal yang diminta.');
  }

  const rasioTambahanBp =
    totalPaketUtama > 0
      ? Math.round((totalBiayaTambahan * 10_000) / totalPaketUtama)
      : totalBiayaTambahan > 0
        ? 10_000
        : 0;

  if (rasioTambahanBp >= 2000) {
    skor -= 25;
    alasan.push(
      `Biaya tambahan mencapai ${(rasioTambahanBp / 100).toFixed(1)}% dari harga paket utama (${formatRupiah(totalBiayaTambahan)}).`,
    );
  } else if (rasioTambahanBp >= 1000) {
    skor -= 15;
    alasan.push(
      `Biaya tambahan cukup signifikan (${(rasioTambahanBp / 100).toFixed(1)}% dari paket utama, ${formatRupiah(totalBiayaTambahan)}).`,
    );
  } else if (totalBiayaTambahan > 0) {
    skor -= 8;
    alasan.push(`Ada biaya tambahan di luar harga dasar sebesar ${formatRupiah(totalBiayaTambahan)}.`);
  }

  if (jumlahPerluDitanyakan > 0) {
    skor -= Math.min(30, jumlahPerluDitanyakan * 12);
    alasan.push(
      `Terdapat ${jumlahPerluDitanyakan} komponen biaya tanpa angka pasti (rawan pembengkakan saat hari-H).`,
    );
  }

  if (adaLemburAtauCharge) {
    skor -= 10;
    alasan.push('Ditemukan potensi biaya lembur, listrik/genset, atau charge vendor luar.');
    pertanyaanWajib.push(
      'Apakah batas durasi acara, daya listrik gratis, dan pembebasan charge vendor luar bisa dicantumkan tertulis di kontrak?',
    );
  }

  if (alasan.length === 0) {
    alasan.push('Rincian penawaran relatif transparan tanpa biaya tersembunyi besar.');
  }

  const skorAkhir = Math.max(0, Math.min(100, skor));
  const tingkatRisiko: HasilSkorTransparansiVendor['tingkat_risiko'] =
    params.terdeteksiInjeksi || skorAkhir < 40
      ? 'kritis'
      : skorAkhir < 65
        ? 'tinggi'
        : skorAkhir < 85
          ? 'sedang'
          : 'rendah';

  return {
    skor: skorAkhir,
    tingkat_risiko: tingkatRisiko,
    total_paket_utama: totalPaketUtama,
    total_biaya_tambahan: totalBiayaTambahan,
    rasio_tambahan_bp: rasioTambahanBp,
    jumlah_perlu_ditanyakan: jumlahPerluDitanyakan,
    alasan,
    pertanyaan_wajib: pertanyaanWajib,
  };
}
