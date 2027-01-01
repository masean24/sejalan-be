import type { ItemKatalogRumah } from '../basisdata/rumah-csv.js';
import type { JenisKpr } from '../kontrak/umum.js';
import { hitungPembelianRumah } from './hunian.js';
import { hitungPersenBasisPoin } from './pesta.js';

export interface MasukanRumahTerdekat {
  katalog: ItemKatalogRumah[];
  kotaKab: string;
  jenisHunian: JenisKpr;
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
  batasTungguBulan: number;
  /** Batas gaji FLPP. Rumah subsidi dilewati bila gaji gabungan melebihinya. */
  batasGajiSubsidi?: number | null;
}

export interface RumahTerdekat extends ItemKatalogRumah {
  skema: JenisKpr;
  /** Harga atas katalog, supaya rumah yang disebut terjangkau tetap terjangkau di harga tertingginya. */
  harga_acuan: number;
  biaya_awal: number;
  dana_awal: number;
  bulan_menunggu: number | null;
  cicilan_awal: number;
  cicilan_lanjut: number;
  rasio_lanjut_bp: number | null;
  lewat_batas_tunggu: boolean;
  lewat_batas_rasio: boolean;
}

export interface HasilRumahTerdekat {
  jumlah_terjangkau: number;
  rumah: RumahTerdekat[];
  /** Diisi hanya bila tidak ada rumah yang terjangkau. */
  paling_mendekati: RumahTerdekat | null;
}

/** Rumah seharga batas subsidi hanya dijual lewat KPR subsidi. Rumah lain mengikuti cara beli yang dipilih pasangan. */
function skemaUntuk(rumah: ItemKatalogRumah, jenis: JenisKpr): JenisKpr | null {
  if (rumah.cocok_skema[0] === 'subsidi') return 'subsidi';
  return rumah.cocok_skema.includes(jenis) ? jenis : null;
}

/**
 * Rumah di katalog yang masih terjangkau setelah pesta dibayar, dari yang harganya paling dekat dengan batas kemampuan.
 * Terjangkau berarti dana awalnya siap sebelum batas menunggu dan cicilannya di bawah batas rasio gaji.
 */
export function cariRumahTerdekat(masukan: MasukanRumahTerdekat, jumlah = 3): HasilRumahTerdekat {
  const { katalog, kotaKab, jenisHunian, batasGajiSubsidi, ...dana } = masukan;
  const gajiLewatBatasSubsidi = batasGajiSubsidi != null && dana.gajiGabungan > batasGajiSubsidi;

  const dihitung = katalog.flatMap((rumah) => {
    if (/unit tercatat habis/i.test(rumah.catatan)) return [];
    const skema = skemaUntuk(rumah, jenisHunian);
    if (!skema || (skema === 'subsidi' && gajiLewatBatasSubsidi)) return [];
    const hargaAcuan = rumah.harga_maks;
    const biayaAwal = hitungPersenBasisPoin(hargaAcuan, rumah.estimasi_biaya_awal_bp);
    const h = hitungPembelianRumah({
      ...dana,
      jenis: skema,
      kondisiRumah: rumah.kondisi,
      tipeRumah: rumah.tipe_rumah,
      hargaRumah: hargaAcuan,
      biayaAwal,
      biayaRenovasi: rumah.estimasi_renovasi_min,
    });
    const hasil: RumahTerdekat = {
      ...rumah,
      skema,
      harga_acuan: hargaAcuan,
      biaya_awal: biayaAwal,
      dana_awal: h.danaAwalTotal,
      bulan_menunggu: h.hasilPesta.bulanMenunggu,
      cicilan_awal: h.cicilanAwal,
      cicilan_lanjut: h.cicilanLanjut,
      rasio_lanjut_bp: h.rasioLanjutBp,
      lewat_batas_tunggu: h.hasilPesta.lewatBatasTunggu,
      lewat_batas_rasio: h.lewatBatasRasio,
    };
    return [{ hasil, layak: h.layakKeseluruhan }];
  });

  const kotaSama = (r: RumahTerdekat) => (r.kota_kab === kotaKab ? 0 : 1);
  const terjangkau = dihitung
    .filter((x) => x.layak)
    .map((x) => x.hasil)
    .sort((a, b) => kotaSama(a) - kotaSama(b) || b.harga_acuan - a.harga_acuan);

  const mendekati = dihitung
    .map((x) => x.hasil)
    .sort(
      (a, b) =>
        Number(a.lewat_batas_rasio) - Number(b.lewat_batas_rasio) ||
        a.dana_awal - b.dana_awal ||
        kotaSama(a) - kotaSama(b),
    )[0];

  return {
    jumlah_terjangkau: terjangkau.length,
    rumah: terjangkau.slice(0, jumlah),
    paling_mendekati: terjangkau.length ? null : (mendekati ?? null),
  };
}
