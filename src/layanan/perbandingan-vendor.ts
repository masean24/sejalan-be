import { bagiBulatKeAtas } from '../hitung/pesta.js';
import { formatRupiah } from '../kontrak/umum.js';
import { namaVendorSama } from './aturan-akses.js';
import {
  adalahBiayaPokok,
  bacaPersenBasisPoin,
  ekstrakBiayaDeterministik,
  hitungUlangNominalSatuanDanPersen,
  JENIS_TAMU_TAMBAHAN,
  vendorMenyatakanPenuh,
  type ButirBiayaTerbongkar,
} from './ekstraktor-biaya.js';
import { balasanYangDihitung, gabungkanBacaan } from './gabungan-balasan.js';
import type { BarisPenawaran, BarisPesanVendor } from './penyimpanan.js';

/**
 * Membandingkan balasan beberapa vendor yang ditanyai bersama. Semua angka dan urutannya dihitung di sini.
 * AI hanya membaca biaya dari teks balasan, dan tidak ikut memilih vendor.
 */

export interface KlasifikasiBiayaTambahan {
  persenPajakBp: number;
  biayaTetapTambahan: number;
  biayaLembur: number;
  totalTambahanPenuh: number;
}

const POLA_PERSEN_PAJAK_FALLBACK =
  /(?:pajak|layanan|service|\bppn\b|\bpb\s?1\b)[^.\n]{0,25}?(?<!\d)(\d{1,2}(?:[.,]\d{1,2})?)\s*%/i;

/** Pernyataan bahwa penawaran putaran negosiasi sudah mencakup seluruh biaya tanpa tambahan tersembunyi. */
const POLA_PENAWARAN_ALL_IN =
  /\ball[\s-]*in\b|\btidak\s+ada\s+biaya(?:\s+(?:tersembunyi|tambahan))?\b|\bsisanya\s+(?:di)?gratis|\bsemua\s+biaya(?:\s+tambahan)?\s+(?:sudah\s+termasuk|(?:di)?gratis)/i;

export function klasifikasiBiayaTambahan(
  biaya: Array<ButirBiayaTerbongkar & { isi_asli: string }>,
): KlasifikasiBiayaTambahan {
  let persenPajakBp = 0;
  let biayaTetapTambahan = 0;
  let biayaLembur = 0;
  let totalTambahanPenuh = 0;

  for (const item of biaya) {
    // Tanpa angka, atau digratiskan vendor
    if (!item.nilai) continue;
    const jenis = item.jenis.toLowerCase();
    // Harga paket utama bukan "biaya tambahan"
    if (adalahBiayaPokok(jenis)) continue;

    totalTambahanPenuh += item.nilai;

    if (/(lembur|overtime|tambahan_durasi)/i.test(jenis)) {
      biayaLembur += item.nilai;
    } else if (jenis !== 'layanan_kebersihan' && /(pajak|layanan)/i.test(jenis)) {
      const persenKutipanBp = bacaPersenBasisPoin(item.kutipan);
      const cocokFallback = item.isi_asli.match(POLA_PERSEN_PAJAK_FALLBACK)?.[1];
      const persenBp =
        persenKutipanBp ?? (cocokFallback ? bacaPersenBasisPoin(`${cocokFallback}%`) : null);
      if (persenBp !== null) {
        persenPajakBp += persenBp;
      } else {
        biayaTetapTambahan += item.nilai;
      }
    } else {
      biayaTetapTambahan += item.nilai;
    }
  }

  return { persenPajakBp, biayaTetapTambahan, biayaLembur, totalTambahanPenuh };
}

export interface KelompokVendor {
  id: string;
  /** Pesan yang terkirim, satu per vendor. */
  pesan: BarisPesanVendor[];
}

const waktuKirim = (p: BarisPesanVendor) => Date.parse(p.dikirim_pada ?? p.dibuat);

/**
 * Kelompok vendor yang sedang dibandingkan. Null bila pesan terakhir dikirim ke vendor di luar kelompok,
 * karena berarti pasangan sudah beralih ke vendor itu. Tawar-menawar dengan anggota kelompok tetap dihitung.
 */
export function kelompokAktif(pesanVendor: BarisPesanVendor[]): KelompokVendor | null {
  const terkirim = pesanVendor
    .filter((p) => p.arah !== 'masuk' && p.status === 'terkirim')
    .sort((a, b) => waktuKirim(a) - waktuKirim(b));
  const terakhir = terkirim.at(-1);
  const kelompokId = terkirim.findLast((p) => p.kelompok_id)?.kelompok_id;
  if (!terakhir || !kelompokId) return null;
  const pesan = terkirim.filter((p) => p.kelompok_id === kelompokId);
  const masihDiKelompok = pesan.some((p) =>
    namaVendorSama(p.vendor_nama_bebas, terakhir.vendor_nama_bebas),
  );
  return masihDiKelompok ? { id: kelompokId, pesan } : null;
}

export type StatusPenawaranVendor = 'pasti' | 'belum_pasti' | 'mencurigakan' | 'tanpa_harga' | 'penuh';

export interface VendorDibandingkan {
  /** Pesan permintaan penawaran ke vendor ini. Dipakai saat memilih vendor. */
  pesan_id: string;
  vendor_id: string | null;
  vendor_nama: string;
  penawaran_id: string | null;
  status: StatusPenawaranVendor;
  bisa_dipilih: boolean;
  harga_per_tamu: number | null;
  harga_paket: number | null;
  biaya_tambahan: number;
  /** Harga paket dan semua biaya yang sudah ada angkanya. Null bila harga paket belum ditulis. */
  total: number | null;
  /** Kutipan biaya yang angkanya belum pasti: tidak ditulis, atau hanya perkiraan. */
  belum_jelas: string[];
  catatan: string[];
  rincian: KlasifikasiBiayaTambahan;
}

export interface HasilPerbandingan {
  jumlah_tamu: number;
  /** Vendor yang diusulkan. Null bila belum ada harga yang cukup jelas untuk dibandingkan. */
  usulan: VendorDibandingkan | null;
  alasan_usulan: string;
  /** Vendor yang harganya sudah jelas lebih dulu, dari total terendah. */
  daftar: VendorDibandingkan[];
}

type Penawaran = Pick<BarisPenawaran, 'id' | 'pesan_id' | 'vendor_nama' | 'kategori' | 'isi_asli'> & {
  biaya: ButirBiayaTerbongkar[];
};

const URUTAN_STATUS: StatusPenawaranVendor[] = [
  'pasti',
  'belum_pasti',
  'mencurigakan',
  'tanpa_harga',
  'penuh',
];

/** Biaya di satu balasan untuk jumlah tamu sekarang. Balasan yang belum dibaca AI dibaca tanpa AI. */
export function biayaUntukTamu(
  penawaran: Pick<Penawaran, 'isi_asli' | 'biaya'>,
  jumlahTamu: number,
): ButirBiayaTerbongkar[] {
  if (penawaran.biaya.length === 0) {
    return ekstrakBiayaDeterministik(penawaran.isi_asli, jumlahTamu).biaya;
  }
  return hitungUlangNominalSatuanDanPersen(penawaran.biaya, jumlahTamu, penawaran.isi_asli);
}

function hargaPaket(biaya: ButirBiayaTerbongkar[]): number {
  return biaya.reduce((n, b) => n + (adalahBiayaPokok(b.jenis) ? (b.nilai ?? 0) : 0), 0);
}

function nilaiVendor(
  pesan: BarisPesanVendor,
  kelompok: KelompokVendor,
  daftarPenawaran: Penawaran[],
  pesanVendor: BarisPesanVendor[],
  jumlahTamu: number,
): VendorDibandingkan {
  const nama = pesan.vendor_nama_bebas ?? '';
  // Chat yang ditempel sendiri tidak menjawab pesan mana pun, jadi tidak ikut
  const milikVendor = daftarPenawaran.filter(
    (p) => p.pesan_id !== null && namaVendorSama(p.vendor_nama, nama),
  );
  const dihitung = balasanYangDihitung(milikVendor, pesanVendor);
  const terbaru = dihitung[0];
  const sudahMenawar = terbaru !== undefined && !kelompok.pesan.some((p) => p.id === terbaru.pesan_id);
  const idDihitung = new Set(dihitung.map((p) => p.id));
  const putaranSebelumnya = milikVendor.filter((p) => !idDihitung.has(p.id));
  const menyatakanAllIn = dihitung.some((p) => POLA_PENAWARAN_ALL_IN.test(p.isi_asli));
  // Pada negosiasi parsial tanpa pernyataan all-in, biaya putaran sebelumnya yang belum digratiskan/direvisi tetap dihitung
  const daftarDigabung =
    sudahMenawar && !menyatakanAllIn && putaranSebelumnya.length > 0
      ? [...dihitung, ...putaranSebelumnya]
      : dihitung;
  const bacaan = (daftar: Penawaran[]) =>
    gabungkanBacaan(
      daftar.map((p) => ({
        biaya: biayaUntukTamu(p, jumlahTamu).map((b) => ({ ...b, isi_asli: p.isi_asli })),
        vendorPenuh: vendorMenyatakanPenuh(p.isi_asli),
        isi_asli: p.isi_asli,
        kategori: p.kategori,
      })),
    );
  const { biaya, vendorPenuh } = bacaan(daftarDigabung);
  const rincian = klasifikasiBiayaTambahan(biaya);

  // Balasan tawar-menawar sering hanya membahas biaya tambahan, tanpa menulis ulang harga paketnya
  const paketTerbaru = hargaPaket(biaya);
  const paket =
    paketTerbaru > 0
      ? paketTerbaru
      : (milikVendor.map((p) => hargaPaket(biayaUntukTamu(p, jumlahTamu))).find((n) => n > 0) ?? 0);
  const adaHarga = paket > 0 && jumlahTamu > 0;

  const belumJelas = [
    ...new Set(
      biaya
        .filter((b) => b.jenis !== JENIS_TAMU_TAMBAHAN && (b.nilai === null || b.perlu_ditanyakan))
        .map((b) => b.kutipan),
    ),
  ];
  const mencurigakan = milikVendor.some(
    (p) => ekstrakBiayaDeterministik(p.isi_asli, jumlahTamu).terdeteksiInjeksi,
  );
  const status: StatusPenawaranVendor = vendorPenuh
    ? 'penuh'
    : !adaHarga
      ? 'tanpa_harga'
      : mencurigakan
        ? 'mencurigakan'
        : belumJelas.length > 0
          ? 'belum_pasti'
          : 'pasti';

  const menyebutPajak = daftarDigabung.some((p) =>
    /pajak|\bppn\b|\bpb\s?1\b|layanan|service/i.test(p.isi_asli),
  );
  const catatan = [
    vendorPenuh && 'Jadwal vendor ini sudah penuh.',
    !vendorPenuh && !adaHarga && 'Vendor belum menulis harga paketnya.',
    mencurigakan && 'Balasannya berisi perintah untuk sistem, jadi vendor ini tidak diusulkan.',
    belumJelas.length > 0 && 'Ada biaya yang angkanya belum pasti, jadi totalnya masih bisa naik.',
    adaHarga && !menyebutPajak && 'Vendor belum menulis soal pajak dan layanan. Tanyakan dulu.',
    biaya.some((b) => b.jenis === JENIS_TAMU_TAMBAHAN) &&
      'Ada biaya tambahan bila tamu yang datang melebihi pesanan.',
    sudahMenawar &&
      'Angka ini dari balasan tawar-menawar terakhir. Pastikan biaya yang tidak disebut lagi memang sudah termasuk.',
  ].filter((c): c is string => c !== false);

  return {
    pesan_id: pesan.id,
    vendor_id: pesan.vendor_id,
    vendor_nama: nama,
    penawaran_id: terbaru?.id ?? null,
    status,
    bisa_dipilih: adaHarga && !vendorPenuh,
    // Dibulatkan ke atas dengan pembagian bulat supaya total tidak pernah lebih kecil dari harga vendor
    harga_per_tamu: adaHarga ? bagiBulatKeAtas(paket, jumlahTamu) : null,
    harga_paket: adaHarga ? paket : null,
    biaya_tambahan: rincian.totalTambahanPenuh,
    total: adaHarga ? paket + rincian.totalTambahanPenuh : null,
    belum_jelas: belumJelas,
    catatan,
    rincian,
  };
}

function alasanUsulan(usulan: VendorDibandingkan | null, daftar: VendorDibandingkan[], jumlahTamu: number): string {
  if (!usulan?.total) {
    return 'Belum ada vendor yang harganya cukup jelas untuk dibandingkan. Tanyakan dulu biaya yang belum ada angkanya.';
  }
  const jumlahPasti = daftar.filter((v) => v.status === 'pasti').length;
  const kalimat = [
    jumlahPasti > 1
      ? `Total ${usulan.vendor_nama} paling rendah di antara ${jumlahPasti} vendor yang harganya sudah jelas: ${formatRupiah(usulan.total)} untuk ${jumlahTamu} tamu.`
      : `Hanya ${usulan.vendor_nama} yang harganya sudah jelas: ${formatRupiah(usulan.total)} untuk ${jumlahTamu} tamu.`,
  ];
  for (const v of daftar) {
    if (v === usulan || v.total === null || v.harga_per_tamu === null) continue;
    if (v.status === 'pasti' && v.harga_per_tamu < (usulan.harga_per_tamu ?? 0)) {
      kalimat.push(
        `Harga per tamu ${v.vendor_nama} lebih murah, tetapi totalnya ${formatRupiah(v.total)} setelah biaya tambahan.`,
      );
    } else if (v.status === 'belum_pasti') {
      kalimat.push(
        `${v.vendor_nama} baru menulis ${formatRupiah(v.total)} dan masih punya biaya yang belum pasti, jadi belum bisa disebut lebih murah.`,
      );
    }
  }
  return kalimat.join(' ');
}

export function bandingkanKelompok(
  kelompok: KelompokVendor,
  daftarPenawaran: Penawaran[],
  pesanVendor: BarisPesanVendor[],
  jumlahTamu: number,
): HasilPerbandingan {
  const daftar = kelompok.pesan
    .map((pesan) => nilaiVendor(pesan, kelompok, daftarPenawaran, pesanVendor, jumlahTamu))
    .sort(
      (a, b) =>
        URUTAN_STATUS.indexOf(a.status) - URUTAN_STATUS.indexOf(b.status) ||
        (a.total ?? 0) - (b.total ?? 0) ||
        a.vendor_nama.localeCompare(b.vendor_nama),
    );
  const usulan = daftar.find((v) => v.status === 'pasti') ?? null;
  return { jumlah_tamu: jumlahTamu, usulan, alasan_usulan: alasanUsulan(usulan, daftar, jumlahTamu), daftar };
}
