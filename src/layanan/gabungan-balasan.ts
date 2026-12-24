import { namaVendorSama } from './aturan-akses.js';
import type { ButirBiayaTerbongkar } from './ekstraktor-biaya.js';
import type { BarisPenawaran, BarisPesanVendor } from './penyimpanan.js';

type PenawaranRingkas = Pick<BarisPenawaran, 'id' | 'pesan_id' | 'vendor_nama'>;
type PesanRingkas = Pick<BarisPesanVendor, 'id' | 'arah' | 'status' | 'putaran' | 'dikirim_pada' | 'dibuat'>;

/** Hasil baca satu balasan vendor. */
export interface BacaanBalasan<B extends ButirBiayaTerbongkar = ButirBiayaTerbongkar> {
  biaya: B[];
  vendorPenuh: boolean;
}

const rapikan = (teks: string) => teks.trim().replace(/\s+/g, ' ').toLowerCase();
const waktu = (p: PesanRingkas) => Date.parse(p.dikirim_pada ?? p.dibuat);

/**
 * Vendor sering membalas dalam beberapa pesan. Yang dihitung adalah semua balasan vendor yang sama
 * untuk pesan pasangan yang sama. Vendor lain adalah pilihan, bukan tambahan, jadi tidak ikut.
 * Chat yang ditempel di perbandingan vendor (tanpa `pesan_id`) juga tidak ikut.
 *
 * @param daftar Penawaran dari yang terbaru.
 * @returns Balasan yang dihitung, dari yang terbaru. Kosong bila belum ada penawaran.
 */
export function balasanYangDihitung<P extends PenawaranRingkas>(
  daftar: P[],
  pesanVendor: PesanRingkas[],
): P[] {
  const terbaru = daftar.find((p) => p.pesan_id !== null) ?? daftar[0];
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
  const dijawab = pesanVendor
    .filter((p) => p.arah !== 'masuk' && p.status === 'terkirim' && waktu(p) <= waktu(pesan))
    .reduce<PesanRingkas | null>((akhir, p) => (!akhir || waktu(p) >= waktu(akhir) ? p : akhir), null);
  return dijawab ? `${dijawab.id}:${pesan.putaran}` : null;
}

/**
 * Menyatukan biaya dari beberapa balasan. Untuk jenis yang sama, angka terbaru menggantikan yang lama.
 * Jenis "biaya_lain" menampung hal yang berbeda-beda, jadi hanya kutipan yang sama yang digantikan.
 *
 * @param bacaan Hasil baca tiap balasan, dari yang terbaru.
 */
export function gabungkanBacaan<B extends ButirBiayaTerbongkar>(
  bacaan: Array<BacaanBalasan<B>>,
): BacaanBalasan<B> {
  const biaya: B[] = [];
  const sudahAda = new Set<string>();
  for (const b of bacaan) {
    // "Penuh" hanya berlaku bila sesudahnya vendor tidak menawarkan harga lagi
    if (b.vendorPenuh && biaya.length === 0) return { biaya: [], vendorPenuh: true };
    const baru = b.biaya.filter((x) => !sudahAda.has(kunciJenis(x)));
    biaya.push(...baru);
    for (const x of baru) sudahAda.add(kunciJenis(x));
  }
  return { biaya, vendorPenuh: false };
}

function kunciJenis(b: ButirBiayaTerbongkar): string {
  const jenis = b.jenis.trim().toLowerCase();
  return jenis === 'biaya_lain' ? `${jenis}:${rapikan(b.kutipan)}` : jenis;
}
