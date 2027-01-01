import { formatRupiah } from '../kontrak/umum.js';

export interface MasukanBiayaPesta {
  jumlahTamu: number;
  hargaPerTamu: number;
  biayaGedung?: number;
  kebutuhanLain: number;
  biayaTambahan?: number;
}

export interface MasukanBatasAnggaranPesta {
  tabungan: number;
  danaDarurat: number;
  setoranBulanan: number;
  hargaRumah: number;
  uangMukaBp: number;
  biayaAwal: number;
  batasTungguBulan: number;
}

export interface HasilBatasAnggaranPesta {
  danaBolehDipakai: number;
  batasSesuaiTunggu: number;
  batasAnggaranPesta: number;
}

export interface MasukanHitungPesta {
  tabungan: number;
  danaDarurat: number;
  setoranBulanan: number;
  hargaRumah: number;
  uangMukaBp: number;
  biayaAwal: number;
  biayaPesta: number;
  batasTungguBulan?: number;
}

export interface HasilHitungPesta {
  biayaPesta: number;
  danaBolehDipakai: number;
  sisaDana: number;
  sanggupDibayar: boolean;
  kekuranganPesta: number;
  uangMuka: number;
  danaAwalKpr: number;
  kekuranganDanaAwal: number;
  bulanMenunggu: number | null;
  statusWaktu: 'siap_sekarang' | 'terhitung' | 'tidak_sanggup' | 'belum_bisa_dihitung';
  lewatBatasTunggu: boolean;
  peringatan: string[];
}

export interface DampakTambahanBiaya {
  selisihBiayaPesta: number;
  bulanSebelum: number | null;
  bulanSesudah: number | null;
  tambahanBulanMenunggu: number | null;
  ringkasan: string;
}

function pastikanBilanganBulatTakNegatif(nilai: number, nama: string): void {
  if (!Number.isSafeInteger(nilai) || nilai < 0) {
    throw new RangeError(`${nama} harus berupa bilangan bulat tidak negatif.`);
  }
}

/**
 * Menghitung persentase dalam basis poin terhadap nominal rupiah.
 * Aturan 04-RUMUS.md: kalikan dulu, lalu bagi 10000, lalu bulatkan sekali di akhir.
 */
export function hitungPersenBasisPoin(nominal: number, basisPoin: number): number {
  pastikanBilanganBulatTakNegatif(nominal, 'nominal');
  pastikanBilanganBulatTakNegatif(basisPoin, 'basisPoin');
  return Math.round((nominal * basisPoin) / 10_000);
}

/**
 * Pembagian bulat ke atas tanpa aritmetika pecahan desimal.
 * Sesuai 04-RUMUS.md: Math.floor((kurang + setoran - 1) / setoran).
 */
export function bagiBulatKeAtas(pembilang: number, penyebut: number): number {
  pastikanBilanganBulatTakNegatif(pembilang, 'pembilang');
  if (!Number.isSafeInteger(penyebut) || penyebut <= 0) {
    throw new RangeError('Penyebut harus bilangan bulat lebih besar dari nol.');
  }
  if (pembilang === 0) return 0;
  return Math.floor((pembilang + penyebut - 1) / penyebut);
}

export function hitungBiayaPesta(masukan: MasukanBiayaPesta): number {
  const biayaGedung = masukan.biayaGedung ?? 0;
  const biayaTambahan = masukan.biayaTambahan ?? 0;
  pastikanBilanganBulatTakNegatif(masukan.jumlahTamu, 'jumlahTamu');
  pastikanBilanganBulatTakNegatif(masukan.hargaPerTamu, 'hargaPerTamu');
  pastikanBilanganBulatTakNegatif(biayaGedung, 'biayaGedung');
  pastikanBilanganBulatTakNegatif(masukan.kebutuhanLain, 'kebutuhanLain');
  pastikanBilanganBulatTakNegatif(biayaTambahan, 'biayaTambahan');

  return (
    masukan.jumlahTamu * masukan.hargaPerTamu +
    biayaGedung +
    masukan.kebutuhanLain +
    biayaTambahan
  );
}

/**
 * Menghitung batas maksimal anggaran pesta yang tidak mengganggu dana darurat
 * sekaligus tidak melewati batas bulan menunggu dana awal rumah.
 */
export function hitungBatasAnggaranPesta(
  masukan: MasukanBatasAnggaranPesta,
): HasilBatasAnggaranPesta {
  pastikanBilanganBulatTakNegatif(masukan.tabungan, 'tabungan');
  pastikanBilanganBulatTakNegatif(masukan.danaDarurat, 'danaDarurat');
  pastikanBilanganBulatTakNegatif(masukan.setoranBulanan, 'setoranBulanan');
  pastikanBilanganBulatTakNegatif(masukan.hargaRumah, 'hargaRumah');
  pastikanBilanganBulatTakNegatif(masukan.uangMukaBp, 'uangMukaBp');
  pastikanBilanganBulatTakNegatif(masukan.biayaAwal, 'biayaAwal');
  pastikanBilanganBulatTakNegatif(masukan.batasTungguBulan, 'batasTungguBulan');

  const danaBolehDipakai = Math.max(0, masukan.tabungan - masukan.danaDarurat);
  const uangMuka = hitungPersenBasisPoin(masukan.hargaRumah, masukan.uangMukaBp);
  const danaAwalKpr = uangMuka + masukan.biayaAwal;
  const kapasitasTabung = masukan.setoranBulanan * masukan.batasTungguBulan;
  const batasSesuaiTunggu = Math.max(0, danaBolehDipakai + kapasitasTabung - danaAwalKpr);
  const batasAnggaranPesta = Math.min(danaBolehDipakai, batasSesuaiTunggu);

  return { danaBolehDipakai, batasSesuaiTunggu, batasAnggaranPesta };
}

/**
 * Fungsi murni penghitung keterjangkauan pesta dan waktu menuju dana awal KPR.
 * Dana darurat tidak pernah terpakai oleh skenario.
 */
export function hitungSkenarioPesta(masukan: MasukanHitungPesta): HasilHitungPesta {
  pastikanBilanganBulatTakNegatif(masukan.tabungan, 'tabungan');
  pastikanBilanganBulatTakNegatif(masukan.danaDarurat, 'danaDarurat');
  pastikanBilanganBulatTakNegatif(masukan.setoranBulanan, 'setoranBulanan');
  pastikanBilanganBulatTakNegatif(masukan.hargaRumah, 'hargaRumah');
  pastikanBilanganBulatTakNegatif(masukan.uangMukaBp, 'uangMukaBp');
  pastikanBilanganBulatTakNegatif(masukan.biayaAwal, 'biayaAwal');
  pastikanBilanganBulatTakNegatif(masukan.biayaPesta, 'biayaPesta');

  const danaBolehDipakai = masukan.tabungan - masukan.danaDarurat;
  const sisaDana = danaBolehDipakai - masukan.biayaPesta;
  const uangMuka = hitungPersenBasisPoin(masukan.hargaRumah, masukan.uangMukaBp);
  const danaAwalKpr = uangMuka + masukan.biayaAwal;
  const peringatan: string[] = [];

  if (sisaDana < 0) {
    const kekuranganPesta = -sisaDana;
    peringatan.push(
      `Pesta tidak sanggup dibayar tanpa mengganggu dana darurat. Kurang ${formatRupiah(kekuranganPesta)}.`,
    );
    return {
      biayaPesta: masukan.biayaPesta,
      danaBolehDipakai,
      sisaDana,
      sanggupDibayar: false,
      kekuranganPesta,
      uangMuka,
      danaAwalKpr,
      kekuranganDanaAwal: danaAwalKpr,
      bulanMenunggu: null,
      statusWaktu: 'tidak_sanggup',
      lewatBatasTunggu: true,
      peringatan,
    };
  }

  const kekuranganDanaAwal = Math.max(0, danaAwalKpr - sisaDana);

  if (kekuranganDanaAwal === 0) {
    return {
      biayaPesta: masukan.biayaPesta,
      danaBolehDipakai,
      sisaDana,
      sanggupDibayar: true,
      kekuranganPesta: 0,
      uangMuka,
      danaAwalKpr,
      kekuranganDanaAwal: 0,
      bulanMenunggu: 0,
      statusWaktu: 'siap_sekarang',
      lewatBatasTunggu: false,
      peringatan,
    };
  }

  if (masukan.setoranBulanan === 0) {
    peringatan.push(
      'Waktu kesiapan dana awal KPR belum bisa dihitung karena setoran bulanan Rp0.',
    );
    return {
      biayaPesta: masukan.biayaPesta,
      danaBolehDipakai,
      sisaDana,
      sanggupDibayar: true,
      kekuranganPesta: 0,
      uangMuka,
      danaAwalKpr,
      kekuranganDanaAwal,
      bulanMenunggu: null,
      statusWaktu: 'belum_bisa_dihitung',
      lewatBatasTunggu: true,
      peringatan,
    };
  }

  const bulanMenunggu = bagiBulatKeAtas(kekuranganDanaAwal, masukan.setoranBulanan);
  const lewatBatasTunggu =
    masukan.batasTungguBulan !== undefined && bulanMenunggu > masukan.batasTungguBulan;

  if (lewatBatasTunggu && masukan.batasTungguBulan !== undefined) {
    peringatan.push(
      `Waktu menunggu dana awal KPR (${bulanMenunggu} bulan) melewati batas target ${masukan.batasTungguBulan} bulan.`,
    );
  }

  return {
    biayaPesta: masukan.biayaPesta,
    danaBolehDipakai,
    sisaDana,
    sanggupDibayar: true,
    kekuranganPesta: 0,
    uangMuka,
    danaAwalKpr,
    kekuranganDanaAwal,
    bulanMenunggu,
    statusWaktu: 'terhitung',
    lewatBatasTunggu,
    peringatan,
  };
}

/**
 * Menghitung dampak kausal (jejak angka) dari kenaikan biaya pesta terhadap
 * waktu tunda KPR secara deterministik tanpa AI.
 */
export function hitungDampakTambahanBiaya(
  sebelum: HasilHitungPesta,
  sesudah: HasilHitungPesta,
): DampakTambahanBiaya {
  const selisihBiayaPesta = sesudah.biayaPesta - sebelum.biayaPesta;
  const tambahanBulanMenunggu =
    sebelum.bulanMenunggu !== null && sesudah.bulanMenunggu !== null
      ? sesudah.bulanMenunggu - sebelum.bulanMenunggu
      : null;

  let ringkasan: string;
  if (!sesudah.sanggupDibayar) {
    ringkasan =
      selisihBiayaPesta > 0
        ? `Kenaikan biaya ${formatRupiah(selisihBiayaPesta)} membuat pesta melewati batas dana yang boleh dipakai (kurang ${formatRupiah(sesudah.kekuranganPesta)}).`
        : selisihBiayaPesta < 0
          ? `Meski hemat ${formatRupiah(Math.abs(selisihBiayaPesta))}, biaya pesta masih melewati batas dana yang boleh dipakai (kurang ${formatRupiah(sesudah.kekuranganPesta)}).`
          : `Biaya pesta sebelumnya memang sudah melewati batas dana yang boleh dipakai (kurang ${formatRupiah(sesudah.kekuranganPesta)}).`;
  } else if (tambahanBulanMenunggu !== null && tambahanBulanMenunggu > 0) {
    ringkasan = `Biaya tambahan ${formatRupiah(selisihBiayaPesta)} menunda kesiapan dana awal KPR selama ${tambahanBulanMenunggu} bulan (dari ${sebelum.bulanMenunggu} menjadi ${sesudah.bulanMenunggu} bulan).`;
  } else if (tambahanBulanMenunggu !== null && tambahanBulanMenunggu < 0) {
    ringkasan = `Penghematan ${formatRupiah(Math.abs(selisihBiayaPesta))} mempercepat kesiapan dana awal KPR sebesar ${Math.abs(tambahanBulanMenunggu)} bulan (dari ${sebelum.bulanMenunggu} menjadi ${sesudah.bulanMenunggu} bulan).`;
  } else if (tambahanBulanMenunggu === 0) {
    ringkasan = `Perubahan biaya ${formatRupiah(selisihBiayaPesta)} tidak mengubah target waktu siap KPR (${sesudah.bulanMenunggu} bulan).`;
  } else {
    ringkasan = `Selisih biaya pesta ${formatRupiah(selisihBiayaPesta)}; waktu kesiapan KPR belum dapat dibandingkan karena setoran Rp0 atau dana tidak cukup.`;
  }

  return {
    selisihBiayaPesta,
    bulanSebelum: sebelum.bulanMenunggu,
    bulanSesudah: sesudah.bulanMenunggu,
    tambahanBulanMenunggu,
    ringkasan,
  };
}
