import { namaVendorSama } from './aturan-akses.js';
import {
  adalahBiayaPokok,
  biayaTambahanGratis,
  pecahKalimat,
  SEMUA_BIAYA_TAMBAHAN,
  type ButirBiayaTerbongkar,
} from './ekstraktor-biaya.js';
import type { BarisPenawaran, BarisPesanVendor } from './penyimpanan.js';

type PenawaranRingkas = Pick<BarisPenawaran, 'id' | 'pesan_id' | 'vendor_nama'>;
type PesanRingkas = Pick<BarisPesanVendor, 'id' | 'arah' | 'status' | 'putaran' | 'dikirim_pada' | 'dibuat'> & {
  vendor_nama_bebas?: string | null;
};

/** Hasil baca satu balasan vendor. */
export interface BacaanBalasan<B extends ButirBiayaTerbongkar = ButirBiayaTerbongkar> {
  biaya: B[];
  vendorPenuh: boolean;
  /** Teks balasan, untuk membaca biaya yang digratiskan dan ralat. */
  isi_asli?: string;
  kategori?: string;
}

const rapikan = (teks: string) => teks.trim().replace(/\s+/g, ' ').toLowerCase();
const waktu = (p: PesanRingkas) => Date.parse(p.dikirim_pada ?? p.dibuat);

/**
 * Vendor sering membalas dalam beberapa pesan. Yang dihitung adalah semua balasan vendor yang sama
 * untuk pesan pasangan yang sama. Vendor lain adalah pilihan, bukan tambahan, jadi tidak ikut.
 * Chat yang ditempel di perbandingan vendor (tanpa `pesan_id`) juga tidak ikut.
 *
 * @param daftar Penawaran dari yang terbaru.
 * @param vendorDipakai Nama vendor yang dipakai di hitungan bila beberapa vendor ditanyai bersama.
 * @returns Balasan yang dihitung, dari yang terbaru. Kosong bila belum ada penawaran.
 */
export function balasanYangDihitung<P extends PenawaranRingkas>(
  daftar: P[],
  pesanVendor: PesanRingkas[],
  vendorDipakai: string | null = null,
): P[] {
  const menjawabPesan = daftar.filter((p) => p.pesan_id !== null);
  const dariVendorDipakai =
    vendorDipakai === null
      ? undefined
      : menjawabPesan.find((p) => namaVendorSama(p.vendor_nama, vendorDipakai));
  const terbaru = dariVendorDipakai ?? menjawabPesan[0] ?? daftar[0];
  if (!terbaru) return [];
  const kunci = kunciPutaran(terbaru, pesanVendor);
  if (kunci === null) return [terbaru];
  return daftar.filter(
    (p) =>
      p.id === terbaru.id ||
      (namaVendorSama(p.vendor_nama, terbaru.vendor_nama) &&
        kunciPutaran(p, pesanVendor) === kunci),
  );
}

/** Pesan pasangan yang dijawab oleh balasan ini. Null bila tidak diketahui. */
function kunciPutaran(penawaran: PenawaranRingkas, pesanVendor: PesanRingkas[]): string | null {
  const pesan = pesanVendor.find((p) => p.id === penawaran.pesan_id);
  if (!pesan) return null;
  // Vendor simulasi putaran pertama menempel langsung pada pesan pasangan
  if (pesan.arah !== 'masuk') return `${pesan.id}:${pesan.putaran}`;
  const pesanKeluar = pesanVendor.filter(
    (p) => p.arah !== 'masuk' && p.status === 'terkirim' && waktu(p) <= waktu(pesan),
  );
  // Prioritaskan pesan keluar untuk vendor yang sama agar pesan ke vendor lain tidak memutus rangkaian balasan
  const untukVendorSama = pesanKeluar.filter(
    (p) => Boolean(p.vendor_nama_bebas) && namaVendorSama(p.vendor_nama_bebas ?? null, penawaran.vendor_nama),
  );
  const kandidat = untukVendorSama.length > 0 ? untukVendorSama : pesanKeluar;
  const dijawab = kandidat.reduce<PesanRingkas | null>(
    (akhir, p) => (!akhir || waktu(p) >= waktu(akhir) ? p : akhir),
    null,
  );
  return dijawab ? `${dijawab.id}:${pesan.putaran}` : null;
}

/**
 * Menyatukan biaya dari beberapa balasan. Sebuah biaya tidak dihitung lagi bila di balasan yang lebih
 * baru vendor menggratiskannya atau menulis angka baru untuk hal yang sama. Biaya sejenis untuk hal
 * yang berbeda ("lembur" dan "lembur kru dekorasi") dijumlahkan.
 *
 * @param bacaan Hasil baca tiap balasan, dari yang terbaru.
 */
export function gabungkanBacaan<B extends ButirBiayaTerbongkar>(
  bacaan: Array<BacaanBalasan<B>>,
): BacaanBalasan<B> {
  const biaya: B[] = [];
  for (const [i, b] of bacaan.entries()) {
    // "Penuh" hanya berlaku bila sesudahnya vendor tidak menawarkan harga lagi
    if (b.vendorPenuh && biaya.length === 0) return { biaya: [], vendorPenuh: true };
    const digantikan = (lama: B) =>
      bacaan.slice(0, i).some((baru, j) => {
        const sebelumnya = bacaan.slice(j + 1).flatMap((x) => x.biaya);
        return digratiskanDi(baru, lama) || digantiAngkaBaru(baru, lama, sebelumnya);
      });
    biaya.push(...b.biaya.filter((x) => !digantikan(x)));
  }
  return { biaya, vendorPenuh: false };
}

/** Bidang vendor lain yang membuat dua biaya sejenis menjadi dua tagihan berbeda. */
const POLA_BIDANG: Array<[string, RegExp]> = [
  ['dekorasi', /\b(?:dekor\w*|pelaminan)\b/i],
  ['katering', /\b(?:katering|catering|prasmanan)\b/i],
  ['musik', /\b(?:musik|band|sound|entertainment|organ)\b/i],
  ['rias', /\b(?:rias|mua|make\s?up)\b/i],
  ['dokumentasi', /\b(?:foto\w*|video\w*|dokumentasi)\b/i],
  ['wo', /\b(?:wo|organizer)\b/i],
];
const POLA_PAJAK_ATAU_LAYANAN: Array<[string, RegExp]> = [
  ['pajak', /pajak|\bppn\b|\bpb\s?1\b/i],
  ['layanan', /layanan|service/i],
];
const POLA_ACARA: Array<[string, RegExp]> = [
  ['akad', /\bakad\b/i],
  ['resepsi', /\bresepsi\b/i],
];
const POLA_RALAT =
  /\b(?:salah|ralat|koreksi|revisi|seharusnya|harusnya|bukan|diganti|diubah|berubah|turun|naik|diskon|nego|(?:men)?jadi)\b/i;
const POLA_PEMBUKA_RALAT = /\b(?:salah|ralat|koreksi|revisi)\b/i;

const cocokkan = (daftar: Array<[string, RegExp]>, teks: string) =>
  daftar.filter(([, pola]) => pola.test(teks)).map(([nama]) => nama);

function kunciJenis(jenis: string): string {
  const rapi = jenis.trim().toLowerCase();
  return rapi === 'layanan_kebersihan' ? 'kebersihan' : rapi;
}

/** Vendor katering yang menulis "lembur kru katering" membicarakan lemburnya sendiri. */
function bidangLain(jenis: string, kutipan: string, kategori = ''): string {
  return cocokkan(POLA_BIDANG, kutipan)
    .filter((b) => b !== kategori && !kunciJenis(jenis).includes(b))
    .join('+');
}

function digratiskanDi(baru: BacaanBalasan, lama: ButirBiayaTerbongkar): boolean {
  const jenis = kunciJenis(lama.jenis);
  if (!baru.isi_asli || adalahBiayaPokok(jenis)) return false;
  return biayaTambahanGratis(baru.isi_asli).some((g) => {
    // "Sisanya gratis" tidak membatalkan pajak kecuali pajaknya disebut
    if (g.jenis === SEMUA_BIAYA_TAMBAHAN) return jenis !== 'layanan_pajak';
    if (kunciJenis(g.jenis) !== jenis) return false;
    const bidang = bidangLain(jenis, g.kutipan, baru.kategori);
    return bidang === '' || bidang === bidangLain(jenis, lama.kutipan, baru.kategori);
  });
}

function digantiAngkaBaru(
  baru: BacaanBalasan,
  lama: ButirBiayaTerbongkar,
  sebelumnya: ButirBiayaTerbongkar[],
): boolean {
  return baru.biaya.some((n) => {
    if (kunciJenis(n.jenis) !== kunciJenis(lama.jenis)) return false;
    // Biaya yang disebut ulang tanpa angka tidak menghapus angka yang sudah ditulis vendor
    if (n.nilai === null && lama.nilai !== null) return false;
    if (halSama(n, lama, baru.kategori)) return true;
    // Ralat menggantikan biaya sejenis, kecuali ada biaya lama yang persis dimaksud
    const adaYangPersis = sebelumnya.some(
      (x) => kunciJenis(x.jenis) === kunciJenis(n.jenis) && halSama(n, x, baru.kategori),
    );
    return kunciJenis(n.jenis) !== 'biaya_lain' && !adaYangPersis && adalahRalat(baru.isi_asli, n.kutipan);
  });
}

/** Dua biaya sejenis yang membicarakan tagihan yang sama. */
function halSama(a: ButirBiayaTerbongkar, b: ButirBiayaTerbongkar, kategori?: string): boolean {
  const jenis = kunciJenis(a.jenis);
  if (jenis === 'biaya_lain') return rapikan(a.kutipan) === rapikan(b.kutipan);
  if (adalahBiayaPokok(jenis)) return true;
  if (jenis === 'layanan_pajak') return beririsan(POLA_PAJAK_ATAU_LAYANAN, a.kutipan, b.kutipan);
  return (
    bidangLain(jenis, a.kutipan, kategori) === bidangLain(jenis, b.kutipan, kategori) &&
    beririsan(POLA_ACARA, a.kutipan, b.kutipan)
  );
}

/** Benar bila ada kelompok yang sama, atau salah satunya tidak menyebut kelompok apa pun. */
function beririsan(daftar: Array<[string, RegExp]>, a: string, b: string): boolean {
  const [dariA, dariB] = [cocokkan(daftar, a), cocokkan(daftar, b)];
  return dariA.length === 0 || dariB.length === 0 || dariA.some((x) => dariB.includes(x));
}

function adalahRalat(isiAsli: string | undefined, kutipan: string): boolean {
  const kalimat = pecahKalimat(isiAsli ?? '');
  const posisi = kalimat.findIndex((k) => rapikan(k).includes(rapikan(kutipan)));
  return POLA_RALAT.test(kalimat[posisi] ?? kutipan) || POLA_PEMBUKA_RALAT.test(kalimat[posisi - 1] ?? '');
}
