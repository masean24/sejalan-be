import { formatRupiah, type StatusData } from '../kontrak/umum.js';

export type StatusNikah = 'menikah' | 'belum_menikah';
export type HasilKelayakanSubsidi =
  | 'mungkin_memenuhi'
  | 'tidak_memenuhi'
  | 'perlu_dicek';

export interface AturanKprSubsidi {
  wilayah: string;
  statusNikah: StatusNikah;
  batasGaji: number;
  batasHargaRumah: number | null;
  bungaBp: number;
  tenorMaksTahun: number;
  uangMukaMinBp: number;
  sumberUrl: string;
  diambilPada: string;
  berlakuMulai: string;
  status: StatusData;
}

export interface MasukanCekSubsidi {
  wilayah: string;
  gajiGabungan: number;
  statusNikah: StatusNikah;
  sudahPunyaRumah: boolean;
  hargaRumah: number;
}

export interface HasilCekSubsidi {
  hasil: HasilKelayakanSubsidi;
  alasan: string[];
  sumberUrl: string | null;
  diambilPada: string | null;
  berlakuMulai: string | null;
  statusAturan: StatusData | null;
  catatanPenting: string;
}

const CATATAN_PERKIRAAN =
  'Hasil ini adalah pengecekan awal berdasarkan data acuan. Sejalan tidak mengajukan KPR dan tidak menjanjikan persetujuan bank atau BP Tapera.';

/**
 * Memeriksa kelayakan awal KPR Subsidi (FLPP) secara deterministik berdasarkan
 * baris aturan dari tabel `aturan_kpr`.
 */
export function cekKelayakanKprSubsidi(
  masukan: MasukanCekSubsidi,
  aturan: AturanKprSubsidi | null,
): HasilCekSubsidi {
  if (!aturan) {
    return {
      hasil: 'perlu_dicek',
      alasan: [
        `Belum ada data aturan KPR subsidi untuk wilayah "${masukan.wilayah}" (${masukan.statusNikah}).`,
      ],
      sumberUrl: null,
      diambilPada: null,
      berlakuMulai: null,
      statusAturan: null,
      catatanPenting: CATATAN_PERKIRAAN,
    };
  }

  const alasanGagal: string[] = [];
  const alasanLolos: string[] = [];

  if (masukan.sudahPunyaRumah) {
    alasanGagal.push(
      'KPR subsidi FLPP hanya diperuntukkan bagi penerima yang belum memiliki rumah sendiri.',
    );
  } else {
    alasanLolos.push('Syarat belum memiliki rumah terpenuhi.');
  }

  if (masukan.gajiGabungan > aturan.batasGaji) {
    alasanGagal.push(
      `Gaji gabungan (${formatRupiah(masukan.gajiGabungan)}) melewati batas maksimal ${formatRupiah(aturan.batasGaji)} untuk ${aturan.wilayah}.`,
    );
  } else {
    alasanLolos.push(
      `Gaji gabungan (${formatRupiah(masukan.gajiGabungan)}) masih dalam batas maksimal ${formatRupiah(aturan.batasGaji)}.`,
    );
  }

  if (aturan.batasHargaRumah !== null) {
    if (masukan.hargaRumah > aturan.batasHargaRumah) {
      alasanGagal.push(
        `Harga rumah (${formatRupiah(masukan.hargaRumah)}) melebihi batas harga rumah subsidi ${formatRupiah(aturan.batasHargaRumah)} di ${aturan.wilayah}.`,
      );
    } else {
      alasanLolos.push(
        `Harga rumah (${formatRupiah(masukan.hargaRumah)}) sesuai batas maksimal ${formatRupiah(aturan.batasHargaRumah)}.`,
      );
    }
  }

  if (alasanGagal.length > 0) {
    return {
      hasil: 'tidak_memenuhi',
      alasan: alasanGagal,
      sumberUrl: aturan.sumberUrl,
      diambilPada: aturan.diambilPada,
      berlakuMulai: aturan.berlakuMulai,
      statusAturan: aturan.status,
      catatanPenting: CATATAN_PERKIRAAN,
    };
  }

  if (aturan.status === 'perlu_dicek' || aturan.batasHargaRumah === null) {
    return {
      hasil: 'perlu_dicek',
      alasan: [
        ...alasanLolos,
        'Sebagian aturan acuan masih berstatus perlu dicek langsung ke BP Tapera atau Kementerian PKP.',
      ],
      sumberUrl: aturan.sumberUrl,
      diambilPada: aturan.diambilPada,
      berlakuMulai: aturan.berlakuMulai,
      statusAturan: aturan.status,
      catatanPenting: CATATAN_PERKIRAAN,
    };
  }

  return {
    hasil: 'mungkin_memenuhi',
    alasan: alasanLolos,
    sumberUrl: aturan.sumberUrl,
    diambilPada: aturan.diambilPada,
    berlakuMulai: aturan.berlakuMulai,
    statusAturan: aturan.status,
    catatanPenting: CATATAN_PERKIRAAN,
  };
}
