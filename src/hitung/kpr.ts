export interface MasukanHitungKpr {
  pinjaman: number;
  tenorTahun: number;
  bungaPromoBp: number;
  lamaPromoTahun: number;
  bungaLanjutBp: number;
  gajiGabungan: number;
  cicilanLain?: number;
  batasRasioBp?: number;
}

export interface HasilUjiKejutBunga {
  kenaikanBp: number;
  bungaLanjutBp: number;
  cicilanLanjut: number;
  rasioLanjutBp: number | null;
  lewatBatasRasio: boolean;
}

export interface HasilHitungKpr {
  pinjaman: number;
  tenorBulan: number;
  lamaPromoBulan: number;
  cicilanAwal: number;
  sisaPinjamanSetelahPromo: number;
  cicilanLanjut: number;
  rasioAwalBp: number | null;
  rasioLanjutBp: number | null;
  batasRasioBp: number;
  lewatBatasRasio: boolean;
  ujiKejutBunga: HasilUjiKejutBunga[];
  peringatan: string[];
}

function pastikanBulatTakNegatif(nilai: number, nama: string): void {
  if (!Number.isSafeInteger(nilai) || nilai < 0) {
    throw new RangeError(`${nama} harus berupa bilangan bulat tidak negatif.`);
  }
}

function hitungAnuitasMentah(
  pokok: number,
  bungaTahunanBp: number,
  jumlahBulan: number,
): number {
  if (pokok <= 0 || jumlahBulan <= 0) return 0;
  if (bungaTahunanBp === 0) {
    return pokok / jumlahBulan;
  }
  const i = bungaTahunanBp / 10_000 / 12;
  return (pokok * i) / (1 - Math.pow(1 + i, -jumlahBulan));
}

function hitungSisaPokokSetelahPromo(
  pokok: number,
  bungaTahunanBp: number,
  cicilanMentah: number,
  bulanPromo: number,
): number {
  if (bulanPromo <= 0 || pokok <= 0) return pokok;
  if (bungaTahunanBp === 0) {
    return Math.max(0, pokok - cicilanMentah * bulanPromo);
  }
  const i = bungaTahunanBp / 10_000 / 12;
  const faktor = Math.pow(1 + i, bulanPromo);
  return Math.max(0, pokok * faktor - (cicilanMentah * (faktor - 1)) / i);
}

function hitungRasioBp(
  cicilanKpr: number,
  cicilanLain: number,
  gajiGabungan: number,
): number | null {
  if (gajiGabungan <= 0) return null;
  return Math.round(((cicilanKpr + cicilanLain) * 10_000) / gajiGabungan);
}

/**
 * Menghitung cicilan KPR masa promo, sisa pokok, cicilan setelah promo,
 * rasio cicilan terhadap gaji gabungan, serta uji kejut bunga floating (+1% & +2%).
 * Penilaian kelayakan selalu menggunakan cicilan setelah promo (04-RUMUS.md).
 */
export function hitungKpr(masukan: MasukanHitungKpr): HasilHitungKpr {
  const cicilanLain = masukan.cicilanLain ?? 0;
  const batasRasioBp = masukan.batasRasioBp ?? 3000;

  pastikanBulatTakNegatif(masukan.pinjaman, 'pinjaman');
  pastikanBulatTakNegatif(masukan.bungaPromoBp, 'bungaPromoBp');
  pastikanBulatTakNegatif(masukan.lamaPromoTahun, 'lamaPromoTahun');
  pastikanBulatTakNegatif(masukan.bungaLanjutBp, 'bungaLanjutBp');
  pastikanBulatTakNegatif(masukan.gajiGabungan, 'gajiGabungan');
  pastikanBulatTakNegatif(cicilanLain, 'cicilanLain');
  pastikanBulatTakNegatif(batasRasioBp, 'batasRasioBp');

  if (!Number.isSafeInteger(masukan.tenorTahun) || masukan.tenorTahun <= 0) {
    throw new RangeError('tenorTahun harus bilangan bulat lebih besar dari nol.');
  }

  const tenorBulan = masukan.tenorTahun * 12;
  const lamaPromoBulan = Math.min(masukan.lamaPromoTahun * 12, tenorBulan);
  const sisaBulan = tenorBulan - lamaPromoBulan;

  let cicilanAwalMentah: number;
  let sisaPinjamanMentah: number;
  let cicilanLanjutMentah: number;

  if (lamaPromoBulan === 0) {
    cicilanAwalMentah = hitungAnuitasMentah(
      masukan.pinjaman,
      masukan.bungaLanjutBp,
      tenorBulan,
    );
    sisaPinjamanMentah = masukan.pinjaman;
    cicilanLanjutMentah = cicilanAwalMentah;
  } else if (sisaBulan === 0) {
    cicilanAwalMentah = hitungAnuitasMentah(
      masukan.pinjaman,
      masukan.bungaPromoBp,
      tenorBulan,
    );
    sisaPinjamanMentah = 0;
    cicilanLanjutMentah = cicilanAwalMentah;
  } else {
    cicilanAwalMentah = hitungAnuitasMentah(
      masukan.pinjaman,
      masukan.bungaPromoBp,
      tenorBulan,
    );
    sisaPinjamanMentah = hitungSisaPokokSetelahPromo(
      masukan.pinjaman,
      masukan.bungaPromoBp,
      cicilanAwalMentah,
      lamaPromoBulan,
    );
    cicilanLanjutMentah = hitungAnuitasMentah(
      sisaPinjamanMentah,
      masukan.bungaLanjutBp,
      sisaBulan,
    );
  }

  const cicilanAwal = Math.round(cicilanAwalMentah);
  const sisaPinjamanSetelahPromo = Math.round(sisaPinjamanMentah);
  const cicilanLanjut = Math.round(cicilanLanjutMentah);

  const rasioAwalBp = hitungRasioBp(cicilanAwal, cicilanLain, masukan.gajiGabungan);
  const rasioLanjutBp = hitungRasioBp(cicilanLanjut, cicilanLain, masukan.gajiGabungan);
  const lewatBatasRasio = rasioLanjutBp === null || rasioLanjutBp > batasRasioBp;

  const peringatan: string[] = [];
  if (rasioLanjutBp === null) {
    peringatan.push('Rasio cicilan tidak dapat dihitung karena gaji gabungan Rp0.');
  } else if (rasioLanjutBp > batasRasioBp) {
    const persenRasio = (rasioLanjutBp / 100).toFixed(1).replace('.', ',');
    const persenBatas = (batasRasioBp / 100).toFixed(1).replace('.', ',');
    peringatan.push(
      `Cicilan setelah promo mencapai ${persenRasio}% gaji gabungan, melewati batas aman ${persenBatas}%.`,
    );
  }

  // Uji kejut kenaikan bunga floating +1% (+100 bp) dan +2% (+200 bp) untuk KPR non-flat
  const ujiKejutBunga: HasilUjiKejutBunga[] =
    sisaBulan > 0 && masukan.pinjaman > 0
      ? [100, 200].map((kenaikanBp) => {
          const bungaUjiBp = masukan.bungaLanjutBp + kenaikanBp;
          const cicilanUji = Math.round(
            hitungAnuitasMentah(sisaPinjamanMentah, bungaUjiBp, sisaBulan),
          );
          const rasioUjiBp = hitungRasioBp(
            cicilanUji,
            cicilanLain,
            masukan.gajiGabungan,
          );
          return {
            kenaikanBp,
            bungaLanjutBp: bungaUjiBp,
            cicilanLanjut: cicilanUji,
            rasioLanjutBp: rasioUjiBp,
            lewatBatasRasio: rasioUjiBp === null || rasioUjiBp > batasRasioBp,
          };
        })
      : [];

  return {
    pinjaman: masukan.pinjaman,
    tenorBulan,
    lamaPromoBulan,
    cicilanAwal,
    sisaPinjamanSetelahPromo,
    cicilanLanjut,
    rasioAwalBp,
    rasioLanjutBp,
    batasRasioBp,
    lewatBatasRasio,
    ujiKejutBunga,
    peringatan,
  };
}
