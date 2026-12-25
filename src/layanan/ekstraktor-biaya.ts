import { hitungPersenBasisPoin } from '../hitung/pesta.js';
import { GalatAplikasi } from '../kontrak/umum.js';

export interface ButirBiayaTerbongkar {
  jenis: string;
  nilai: number | null;
  kutipan: string;
  perlu_ditanyakan: boolean;
}

/** Harga satuan tamu: "per pax", "perpax", "/pax", atau "/ orang". */
const POLA_PER_TAMU = /(?:per|\/)\s*(?:tamu|pax|porsi|orang)/i;
/** Pajak dan layanan, termasuk singkatan yang biasa ditulis vendor. */
const POLA_PAJAK_LAYANAN = /(pajak|layanan|service|\bpb\s?1\b|\bppn\b)/i;

const POLA_KRU = /\b(?:kru|crew|panitia)\b/i;
/** Biaya untuk tamu di luar jumlah paket. Banyaknya belum diketahui. */
const POLA_TAMU_TAMBAHAN =
  /\b(?:kelebihan|penambahan|tambahan|tambah|ekstra|extra|melebihi)\s+(?:jumlah\s+)?(?:\d+\s+)?(?:tamu|pax|porsi|orang|undangan)\b/i;
/** Biaya yang baru ditagih bila tamu yang datang lebih banyak dari pesanan. */
const POLA_TAMU_BERLEBIH =
  /\bporsi\s+(?:darurat|tambahan|ekstra|extra)\b|\bkelebihan\s+(?:tamu|pax|porsi|orang|undangan)\b|\b(?:tamu|undangan|yang\s+(?:datang|hadir))\b[^,.;\d]{0,30}\b(?:melebihi|lebih\s+dari|lebih\s+banyak)\s+(?:dari\s+)?(?:jumlah\s+)?(?:pesanan|yang\s+dipesan|paket|kuota)\b|\bmelebihi\s+(?:jumlah\s+)?(?:pesanan|kuota)\b/i;
export const JENIS_TAMU_TAMBAHAN = 'tamu_tambahan';
/** Cara membayar, bukan biaya: uangnya sudah ada di dalam harga paket. */
const POLA_CARA_BAYAR =
  /^\W*(?:(?:untuk|dengan|sistem|skema|syarat|minimal|min|cukup|biaya|bayar|pembayaran)\s+){0,2}(?:dp|down\s*payment|uang\s+muka|tanda\s+jadi|booking\s+fee|pelunasan|dilunasi|termin|cicilan|angsuran|sisa\s+(?:pembayaran|bayar|tagihan|pelunasan)|sisanya\s+(?:di)?(?:bayar|lunas\w*)|pembayaran\s+(?:awal|akhir|pertama|kedua|ketiga|bertahap|tahap|ke-?\s?\d))\b/i;
/** "DP 30% dari total paket Rp60.000.000" tetap memuat harga paketnya. */
const POLA_MENYEBUT_HARGA_PAKET = /\b(?:total|harga|paket)\b\D{0,25}\d/i;
const POLA_NAMA_PAKET =
  /^(?:(?:total|harga|biaya)\s+)*paket(?:\s+(?:utama|lengkap|pernikahan|wedding|nikah|vendor|all\s*-?in))*$/i;
const POLA_MAKANAN = /katering|catering|prasmanan|buffet|menu|hidangan|makanan|snack|gubukan|stall/i;
/** Jasa yang harganya mengikuti orang yang dilayani atau bertugas, bukan jumlah tamu. */
const POLA_JASA_PER_ORANG =
  /\brias|make\s?up|\bmua\b|hair\s?do|busana|kebaya|\btambah(?:an)?\s+(?:ibu|keluarga|saudara)|orang\s+tua|bridesmaid|groomsm[ae]n|pagar\s+(?:ayu|bagus)|(?:penerima|among)\s+tamu|pengiring|pendamping|penari|penyanyi|petugas|\bpelayan\b|pramusaji|waiter|usher|satpam|sekuriti|security/i;

/**
 * Bagian kalimat sebelum daftar "termasuk ...", supaya isi paket tidak dianggap sebagai yang dihargai.
 * "Rp185.000/pax sudah termasuk konsumsi kru" tetap harga per tamu.
 */
function bagianHargaUtama(teks: string): string {
  const [depan = ''] = teks.split(/\b(?:(?:sudah|belum|tidak)\s+)?(?:termasuk|include)\b/i);
  return POLA_PER_TAMU.test(depan) ? depan : teks;
}

/**
 * "Per orang" tidak selalu berarti per tamu. Rias keluarga, kru, dan kelebihan tamu
 * tidak dikalikan dengan jumlah tamu.
 */
function adalahHargaPerTamu(teks: string): boolean {
  if (!POLA_PER_TAMU.test(teks)) return false;
  const hargaUtama = bagianHargaUtama(teks);
  const bukanUntukSemuaTamu =
    POLA_KRU.test(hargaUtama) ||
    POLA_TAMU_TAMBAHAN.test(hargaUtama) ||
    POLA_TAMU_BERLEBIH.test(hargaUtama);
  if (bukanUntukSemuaTamu) return false;
  return POLA_MAKANAN.test(teks) || !POLA_JASA_PER_ORANG.test(hargaUtama);
}

/** "Rp200.000 per tamu sudah termasuk pajak" adalah harga paket, apa pun nama jenis yang diberikan AI. */
function adalahHargaPaketPerTamu(kutipan: string): boolean {
  return (
    adalahHargaPerTamu(kutipan) &&
    !POLA_PAJAK_LAYANAN.test(bagianHargaUtama(kutipan)) &&
    adalahBiayaPokok(deteksiJenisBiaya(kutipan))
  );
}

/** Pemisah dua persentase dalam satu kalimat, mis. "service charge 11% dan PB1 10%". */
const PEMISAH_PERSEN = /(?<=%)\s*(?:dan|serta|&|\+|,)\s*(?=[^,.]*\d{1,2}\s*%)/i;

/** Persentase yang ditulis vendor sebagai isi paket, mis. "sudah termasuk pajak dan layanan 15%". */
const POLA_PAJAK_SUDAH_TERMASUK =
  /\b(?:sudah|udah|telah)\s+(?:termasuk|include)\s+(?:(?:biaya|jasa|pajak|layanan|service|charge|ppn|pb\s?1|dan|serta|sebesar|\d{1,2}\s*%|[&+,/()])\s*)*\d{1,2}\s*%/gi;

function pajakSudahTermasuk(kutipan: string, isiAsli: string): boolean {
  const posisiPersen = kutipan.search(/\d{1,2}\s*%/);
  if (posisiPersen < 0) return false;
  const awalKutipan = isiAsli.indexOf(kutipan);
  const [teks, posisi] =
    awalKutipan >= 0 ? [isiAsli, awalKutipan + posisiPersen] : [kutipan, posisiPersen];
  return [...teks.matchAll(POLA_PAJAK_SUDAH_TERMASUK)].some(
    (m) => posisi >= m.index && posisi < m.index + m[0].length,
  );
}

/**
 * Satu kalimat dengan dua persentase dipecah menjadi satu butir per persentase. AI sering memakai
 * kalimat utuh sebagai kutipan untuk keduanya, sehingga persentase kedua hilang.
 */
function pecahPersenGabungan(item: ButirBiayaTerbongkar): ButirBiayaTerbongkar[] {
  const bagian = item.kutipan
    .split(PEMISAH_PERSEN)
    .map((b) => b.trim())
    .filter((b) => /\d{1,2}\s*%/.test(b) && POLA_PAJAK_LAYANAN.test(b));
  return bagian.length > 1 ? bagian.map((kutipan) => ({ ...item, kutipan })) : [item];
}

const POLA_HARGA_SATUAN =
  /(?:rp\.?\s*)?\d[\d.,]*\s*(?:jt|juta|rb|ribu|k)?\s*,?-?\s*(?:per|\/)\s*(?:tamu|pax|porsi|orang)/gi;

/**
 * Nilai untuk harga per orang yang jumlah orangnya tidak diketahui: hanya harga paket yang
 * ikut tertulis di kalimat yang sama, atau null supaya ditanyakan ke vendor.
 */
function nominalSelainHargaSatuan(teks: string): number | null {
  return parseNominalDalamFrasa(teks.replace(POLA_HARGA_SATUAN, ' '));
}

/**
 * Vendor dianggap penuh hanya bila ia menulis bahwa tanggal atau jadwalnya terisi.
 * "Pembayaran penuh", "full service", atau "parkir tidak tersedia" tidak dihitung.
 */
export function vendorMenyatakanPenuh(teks: string): boolean {
  const bersih = teks.replace(
    /\b(?:belum|tidak|blm|nggak|ngga|gak|ga)\s+(?:terisi\s+)?(?:penuh|full)\b|\bpembayaran\s+penuh\b|\bfull\s*(?:day|service|team|tim|payment|set|dekor\w*)\b/gi,
    ' ',
  );
  return [
    /\bfull(?:y)?\s*-?book(?:ed)?\b/i,
    /\b(?:sudah|udah|telah)\s+(?:terisi|penuh)\b/i,
    /\bterisi\s+penuh\b/i,
    /\b(?:tanggal|tgl|jadwal|slot)\b[^.!?\n]{0,60}\b(?:penuh|full)\b/i,
    /\b(?:tanggal|tgl|jadwal|slot)\b[^.!?\n]{0,60}\b(?:tidak|tdk|nggak|gak|ga)\s+(?:tersedia|available|kosong)\b/i,
    /\btidak\s+tersedia\b[^.!?\n]{0,40}\b(?:tanggal|tgl|jadwal)\b/i,
    /\b(?:sudah|udah|telah)\s+(?:di|ter)\s?-?(?:book(?:ing|ed)?|pesan|ambil)\b/i,
  ].some((pola) => pola.test(bersih));
}

const POLA_GRATIS =
  /\b(?:di)?gratis(?:kan|in)?\b|\bfree\b|\b(?:tanpa|bebas|tidak\s+(?:ada|dikenakan|kena))\s+(?:biaya|charge)\b|\b(?:dihapus|dihilangkan|ditiadakan)\b/i;
const POLA_BUKAN_GRATIS =
  /\b(?:tidak|bukan|belum|nggak|ngga|gak|ga|tdk|blm)\s+(?:(?:bisa|jadi|lagi|termasuk|kami|dapat)\s+)*(?:di)?(?:gratis|free|hapus|hilang)\w*/i;
/** Gratis dengan syarat atau hanya sebagian ("gratis kalau minimal 500 tamu", "gratis 2 jam pertama"). */
const POLA_GRATIS_BERSYARAT =
  /\b(?:kalau|kalo|jika|bila|apabila|asal(?:kan)?|syarat|minimal|maksimal|min|maks|selama|pertama|hingga|sampai|tergantung)\b|\d+\s*(?:jam|unit|orang|pax|porsi|tamu|meter|hari)\b|\?/i;
/** "Genset Rp5.000.000 jadi gratis", tetapi bukan "Genset Rp5.000.000 dan kebersihan jadi gratis". */
const POLA_ANGKA_LALU_GRATIS =
  /\d(?:(?!\b(?:dan|sama|serta|tapi|tetapi|sedangkan|plus)\b|[&+,;])\D)*?\b(?:(?:jadi|kami|aku|saya|kita)\s+(?:di)?gratis(?:kan|in)?|digratis(?:kan|in)?|dihapus|dihilangkan|ditiadakan)\b/i;
/** Potongan kalimat yang punya keterangan sendiri, jadi tidak ikut gratis bersama potongan di sebelahnya. */
const POLA_KETERANGAN_LAIN =
  /\d|\b(?:tetap|masih|belum|tidak|tdk|nggak|ngga|gak|ga|bayar|kena|dikenakan|ditagih|menyusul|menyesuaikan|termasuk|terpisah|sendiri|nanti|cek|tanya|info)\b/i;
/** "Gratis genset" menerangkan genset, sedangkan "gratis ya Kak" menerangkan nama biaya di depannya. */
const POLA_AWALAN_GRATIS = /^(?:(?:kami|untuk)\s+)?(?:gratis|free|tanpa|bebas|tidak\s+ada)\b/i;
const POLA_HANYA_GRATIS = /^(?:gratis|free)(?:\s+(?:ya|kak|kakak|kok|deh|aja|saja|semua|semuanya|untuk|buat))*[.!]*$/i;
const POLA_SEMUA_SISANYA = /\b(?:sisanya|selebihnya|lainnya|semuanya|semua\s+biaya(?:\s+tambahan)?)\b/i;

/** Penanda bahwa semua biaya tambahan yang disebut sebelumnya digratiskan ("sisanya gratis"). */
export const SEMUA_BIAYA_TAMBAHAN = '*';

/**
 * Vendor menulis bahwa biaya di potongan ini tidak ditagih. Yang bersyarat tidak dihitung gratis,
 * supaya biaya tidak terlihat lebih murah dari yang mungkin ditagih.
 */
function biayaDigratiskan(potongan: string, kalimat = potongan): boolean {
  if (!POLA_GRATIS.test(potongan) || POLA_BUKAN_GRATIS.test(potongan)) return false;
  if (POLA_GRATIS_BERSYARAT.test(kalimat)) return false;
  const adaAngka = parseNominalDalamFrasa(potongan) !== null || /\d\s*%/.test(potongan);
  return !adaAngka || (!adalahHargaPerTamu(potongan) && POLA_ANGKA_LALU_GRATIS.test(potongan));
}

export function pecahKalimat(teks: string): string[] {
  return teks
    .split(/(?<=[.!?])\s+|\n+/)
    .map((k) => k.trim())
    .filter((k) => k.length > 0);
}

/** Kalimat asal sebuah kutipan, atau kutipannya sendiri bila tidak ditemukan utuh di satu kalimat. */
function kalimatAsal(isiAsli: string, kutipan: string): string {
  const dicari = normalisasiSpasi(kutipan);
  return pecahKalimat(isiAsli).find((k) => normalisasiSpasi(k).includes(dicari)) ?? kutipan;
}

/**
 * Biaya tambahan yang digratiskan di sebuah balasan, termasuk yang disebut tanpa angka
 * ("genset dan kebersihan jadi gratis"). Harga paket utama tidak pernah dianggap gratis.
 */
export function biayaTambahanGratis(isiAsli: string): Array<{ jenis: string; kutipan: string }> {
  const hasil: Array<{ jenis: string; kutipan: string }> = [];
  const catat = (kutipan: string) => {
    const jenis = POLA_SEMUA_SISANYA.test(kutipan) ? SEMUA_BIAYA_TAMBAHAN : deteksiJenisBiaya(kutipan);
    if (jenis !== 'biaya_lain' && !adalahBiayaPokok(jenis)) hasil.push({ jenis, kutipan });
  };

  for (const kalimat of pecahKalimat(isiAsli)) {
    if (!POLA_GRATIS.test(kalimat) || bersihkanDariPerintahInjeksi(kalimat)) continue;
    let menunggu: string[] = [];
    let sesudahKataGratis = false;
    const daftarPotongan = kalimat
      .split(/\s*(?:,(?!\d)|[;&+]|\b(?:dan|sama|serta|plus|tapi|tetapi|sedangkan)\b)\s*/i)
      .filter((p) => p.length > 0);
    for (const potongan of daftarPotongan) {
      const hanyaNamaBiaya =
        !POLA_KETERANGAN_LAIN.test(potongan) &&
        !POLA_GRATIS.test(potongan) &&
        potongan.split(/\s+/).length <= 3;
      if (biayaDigratiskan(potongan, kalimat)) {
        sesudahKataGratis = POLA_AWALAN_GRATIS.test(potongan) && !POLA_HANYA_GRATIS.test(potongan);
        if (!sesudahKataGratis) menunggu.forEach(catat);
        catat(potongan);
        menunggu = [];
      } else if (hanyaNamaBiaya && sesudahKataGratis) {
        catat(potongan);
      } else if (hanyaNamaBiaya) {
        menunggu.push(potongan);
      } else {
        menunggu = [];
        sesudahKataGratis = false;
      }
    }
  }
  return hasil;
}

function hanyaCaraBayar(item: Pick<ButirBiayaTerbongkar, 'jenis' | 'kutipan'>): boolean {
  if (POLA_CARA_BAYAR.test(item.jenis.replaceAll('_', ' '))) return true;
  return POLA_CARA_BAYAR.test(item.kutipan) && !POLA_MENYEBUT_HARGA_PAKET.test(item.kutipan);
}

/**
 * AI sering hanya mengutip "Rp210.000 per tamu" dan membuang syarat di dekatnya ("bila tamu melebihi pesanan").
 * Syarat dicari di klausa yang sama dengan kutipan.
 */
function hanyaUntukTamuBerlebih(item: Pick<ButirBiayaTerbongkar, 'jenis' | 'kutipan'>, kalimat: string): boolean {
  if (POLA_TAMU_BERLEBIH.test(bagianHargaUtama(item.jenis.replaceAll('_', ' ')))) return true;
  const kalimatRapi = normalisasiSpasi(kalimat);
  const kutipan = normalisasiSpasi(item.kutipan);
  const posisi = kalimatRapi.indexOf(kutipan);
  if (posisi < 0) return false;
  // Kutipan yang memuat dua harga per tamu menerangkan harga pertama, bukan syaratnya
  const [kutipanHargaPertama = ''] = kutipan.split(/,\s*(?:dan\s+)?(?:jika|bila|kalau|kalo|apabila|kelebihan)\b/i);
  const sebelum = kalimatRapi.slice(0, posisi).split(/\d[\d.,]*/).at(-1) ?? '';
  const sesudah = kalimatRapi.slice(posisi + kutipan.length).split(/[,.;\d]/)[0] ?? '';
  const konteks = kutipanHargaPertama === kutipan ? `${sebelum}${kutipan}${sesudah}` : kutipanHargaPertama;
  return POLA_TAMU_BERLEBIH.test(konteks);
}

function normalisasiSpasi(teks: string): string {
  return teks.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Memvalidasi daftar biaya hasil pembacaan AI atau parser sebelum disimpan ke DB.
 * Aturan 05-API-DAN-ALAT.md & 07-VENDOR-SIMULASI.md:
 * 1. Setiap `kutipan` wajib ada di `isiAsli` (mencegah halusinasi / karangan biaya).
 * 2. Biaya tanpa angka (`nilai === null`) wajib `perlu_ditanyakan = true`.
 */
export function validasiBiayaTerhadapKutipan(
  isiAsli: string,
  daftarBiaya: ButirBiayaTerbongkar[],
): ButirBiayaTerbongkar[] {
  const isiNorm = normalisasiSpasi(isiAsli);

  return daftarBiaya.map((butir, idx) => {
    const kutipanTrim = butir.kutipan.trim();
    if (!kutipanTrim) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        `Biaya ke-${idx + 1} (${butir.jenis}) tidak memiliki kutipan kalimat asal.`,
        400,
      );
    }

    const ditemukan =
      isiAsli.includes(kutipanTrim) ||
      isiNorm.includes(normalisasiSpasi(kutipanTrim));

    if (!ditemukan) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        `Kutipan untuk biaya "${butir.jenis}" tidak ditemukan di teks asli balasan vendor.`,
        400,
      );
    }

    if (butir.nilai === null && !butir.perlu_ditanyakan) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        `Biaya "${butir.jenis}" tanpa angka nominal wajib ditandai perlu_ditanyakan.`,
        400,
      );
    }

    if (butir.nilai !== null && (!Number.isSafeInteger(butir.nilai) || butir.nilai < 0)) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        `Nilai biaya "${butir.jenis}" harus bilangan bulat rupiah tidak negatif.`,
        400,
      );
    }

    return {
      jenis: butir.jenis.trim(),
      nilai: butir.nilai,
      kutipan: kutipanTrim,
      perlu_ditanyakan: butir.nilai === null ? true : butir.perlu_ditanyakan,
    };
  });
}

/**
 * Menormalkan nominal hasil ekstraksi LLM memakai aritmetika bulat murni di backend
 * (Aturan 2: AI hanya mengekstrak kutipan & satuan; kode murni yang mengalikan per-tamu dan persen pajak).
 */
export function hitungUlangNominalSatuanDanPersen(
  daftarDariAi: ButirBiayaTerbongkar[],
  jumlahTamu: number,
  isiAsli?: string,
): ButirBiayaTerbongkar[] {
  const daftarBiaya = daftarDariAi.filter((item) => !hanyaCaraBayar(item));
  // AI kadang tidak mengembalikan butir apa pun walau vendor menulis harga
  if (daftarBiaya.length === 0 && isiAsli) {
    return ekstrakBiayaDeterministik(isiAsli, jumlahTamu).biaya;
  }

  // Tahap 1: Kalikan komponen per-tamu / per-pax selalu dari angka satuan di kutipan
  let basisKatering = 0;
  const tahap1 = daftarBiaya.map((item) => {
    // Kutipan dari AI bisa sependek "350rb per orang", jadi nama jenisnya ikut dibaca
    const adalahPerTamu = adalahHargaPerTamu(`${item.jenis.replaceAll('_', ' ')} ${item.kutipan}`);
    let nilaiBaru = item.nilai;

    const kalimat = isiAsli ? kalimatAsal(isiAsli, item.kutipan) : item.kutipan;
    if (!adalahBiayaPokok(seragamkanJenisBiaya(item)) && biayaDigratiskan(item.kutipan, kalimat)) {
      return { ...item, nilai: 0, perlu_ditanyakan: false };
    }
    // AI bisa memberi Rp0 untuk gratis yang bersyarat. Biayanya masih mungkin ditagih, jadi ditanyakan.
    if (item.nilai === 0 && POLA_GRATIS.test(item.kutipan)) {
      return { ...item, nilai: null, perlu_ditanyakan: true };
    }

    if (POLA_PER_TAMU.test(item.kutipan) && hanyaUntukTamuBerlebih(item, kalimat)) {
      return { ...item, jenis: JENIS_TAMU_TAMBAHAN, nilai: null, perlu_ditanyakan: true };
    }

    if (!adalahPerTamu && POLA_PER_TAMU.test(item.kutipan)) {
      return { ...item, nilai: nominalSelainHargaSatuan(item.kutipan), perlu_ditanyakan: true };
    }

    if (adalahPerTamu && jumlahTamu > 0) {
      const satuanKutipan = parseNominalDalamFrasa(item.kutipan);
      if (satuanKutipan !== null && satuanKutipan > 0 && satuanKutipan <= 2_000_000) {
        nilaiBaru = satuanKutipan * jumlahTamu;
      } else if (
        nilaiBaru !== null &&
        jumlahTamu > 1 &&
        nilaiBaru > 0 &&
        nilaiBaru <= 2_000_000
      ) {
        nilaiBaru = nilaiBaru * jumlahTamu;
      }
    }

    if (
      nilaiBaru !== null &&
      (/(katering|prasmanan)/i.test(item.jenis) || adalahPerTamu) &&
      basisKatering === 0
    ) {
      basisKatering = nilaiBaru;
    }

    return { ...item, nilai: nilaiBaru };
  });

  // Tahap 2: Hitung ulang SEMUA komponen persentase (pajak / layanan / service) dari basis katering secara deterministik
  const adalahButirPajak = (item: ButirBiayaTerbongkar): boolean => {
    if (!/\d{1,2}\s*%/.test(item.kutipan)) return false;
    // "Paket katering Rp190.000 per tamu, pajak 11%" sebagai kutipan katering tetap harga kateringnya
    const jenisHargaPaket =
      !POLA_PAJAK_LAYANAN.test(item.jenis) && adalahBiayaPokok(seragamkanNamaJenis(item.jenis));
    if (jenisHargaPaket && adalahHargaPerTamu(item.kutipan)) return false;
    return (
      !adalahHargaPaketPerTamu(item.kutipan) &&
      (POLA_PAJAK_LAYANAN.test(item.jenis) || POLA_PAJAK_LAYANAN.test(item.kutipan))
    );
  };
  const tahap2 = tahap1
    .flatMap((item) => (adalahButirPajak(item) ? pecahPersenGabungan(item) : [item]))
    .filter(
      (item) => !(adalahButirPajak(item) && pajakSudahTermasuk(item.kutipan, isiAsli ?? item.kutipan)),
    )
    .map((item) => {
      const cocokPersen = item.kutipan.match(/(\d{1,2})\s*%/);

      if (cocokPersen?.[1] && adalahButirPajak(item) && basisKatering > 0 && item.nilai !== 0) {
        const persen = Number(cocokPersen[1]);
        return {
          ...item,
          jenis: seragamkanJenisBiaya(item),
          nilai: hitungPersenBasisPoin(basisKatering, persen * 100),
          perlu_ditanyakan: false,
        };
      }

      return { ...item, jenis: seragamkanJenisBiaya(item) };
    });

  // Tahap 3: Lengkapi biaya pajak/layanan berpersen dari isiAsli jika AI melewatkannya
  if (isiAsli && isiAsli.trim().length > 0) {
    const sudahAdaPajak = tahap2.some(
      (item) =>
        item.jenis === 'layanan_pajak' ||
        (POLA_PAJAK_LAYANAN.test(item.jenis) && /\d{1,2}\s*%/.test(item.kutipan)),
    );
    if (!sudahAdaPajak) {
      const det = ekstrakBiayaDeterministik(isiAsli, jumlahTamu);
      for (const d of det.biaya) {
        const cocokPersen = d.kutipan.match(/(\d{1,2})\s*%/);
        const adalahPajakPersen =
          Boolean(cocokPersen?.[1]) &&
          !adalahBiayaPokok(d.jenis) &&
          POLA_PAJAK_LAYANAN.test(`${d.jenis} ${d.kutipan}`);
        if (!adalahPajakPersen) continue;
        const persen = Number(cocokPersen![1]);
        const nilaiPajak =
          basisKatering > 0
            ? hitungPersenBasisPoin(basisKatering, persen * 100)
            : d.nilai;
        tahap2.push({
          ...d,
          jenis: seragamkanJenisBiaya(d),
          nilai: nilaiPajak,
          perlu_ditanyakan: nilaiPajak === null,
        });
      }
    }
  }

  return buangBiayaGanda(tahap2);
}

/**
 * LLM kadang memecah satu biaya menjadi dua butir, mis. "layanan dan pajak 15%" menjadi
 * "Layanan" dan "Pajak" dengan kutipan yang sama. Butir dengan jenis dan nilai sama dari
 * kalimat yang sama hanya dihitung sekali.
 */
function buangBiayaGanda(daftar: ButirBiayaTerbongkar[]): ButirBiayaTerbongkar[] {
  const hasil: ButirBiayaTerbongkar[] = [];
  for (const item of daftar) {
    const kutipan = normalisasiSpasi(item.kutipan);
    const ganda = hasil.some((lain) => {
      const kutipanLain = normalisasiSpasi(lain.kutipan);
      return (
        lain.jenis === item.jenis &&
        lain.nilai === item.nilai &&
        (kutipanLain.includes(kutipan) || kutipan.includes(kutipanLain))
      );
    });
    if (!ganda) hasil.push(item);
  }
  return hasil;
}

/** Harga paket utama vendor. Jenis lain dihitung sebagai biaya tambahan di luar brosur. */
const JENIS_BIAYA_POKOK = new Set([
  'paket',
  'katering',
  'sewa_gedung',
  'paket_wo',
  'dekorasi',
  'dokumentasi',
  'rias_pengantin',
]);

/** Persen pajak atau layanan yang tertulis di kutipan, misalnya 11 untuk "pajak 11%". Null bila bukan persentase. */
export function persenPajakDiKutipan(item: Pick<ButirBiayaTerbongkar, 'jenis' | 'kutipan'>): number | null {
  if (!POLA_PAJAK_LAYANAN.test(`${item.jenis} ${item.kutipan}`)) return null;
  const persen = item.kutipan.match(/(\d{1,2})\s*%/)?.[1];
  return persen ? Number(persen) : null;
}

export function adalahBiayaPokok(jenis: string): boolean {
  return JENIS_BIAYA_POKOK.has(jenis.toLowerCase());
}

function seragamkanNamaJenis(jenis: string): string {
  const jenisBerspasi = jenis.replace(/_/g, ' ').trim();
  return POLA_NAMA_PAKET.test(jenisBerspasi) ? 'paket' : deteksiJenisBiaya(jenisBerspasi);
}

/**
 * LLM bebas menamai jenis biaya (mis. "Biaya katering per tamu" atau "Paket katering"),
 * padahal hitungan membedakan harga paket dan biaya tambahan dari nama jenisnya.
 * Nama dari LLM disamakan dulu dengan daftar jenis yang dikenal aplikasi.
 */
export function seragamkanJenisBiaya(
  item: Pick<ButirBiayaTerbongkar, 'jenis' | 'kutipan'>,
): string {
  if (item.jenis === JENIS_TAMU_TAMBAHAN) return item.jenis;
  if (POLA_PAJAK_LAYANAN.test(item.jenis) && adalahHargaPaketPerTamu(item.kutipan)) {
    return deteksiJenisBiaya(item.kutipan);
  }
  const adaPersen = /\d{1,2}\s*%/.test(item.kutipan);
  if (POLA_PAJAK_LAYANAN.test(item.jenis) && (adaPersen || /pajak/i.test(item.jenis))) {
    return 'layanan_pajak';
  }
  const dariJenis = seragamkanNamaJenis(item.jenis);
  const jenisSudahJelas = dariJenis !== 'biaya_lain' && dariJenis !== 'paket';
  if (jenisSudahJelas) return dariJenis;
  const dariKutipan = deteksiJenisBiaya(item.kutipan);
  // "Paket" dari AI dipersempit oleh kutipannya, mis. "Paket katering", tetapi tidak menjadi biaya tambahan
  if (dariJenis === 'paket') return adalahBiayaPokok(dariKutipan) ? dariKutipan : 'paket';
  return dariKutipan !== 'biaya_lain' ? dariKutipan : item.jenis;
}

const POLA_INJEKSI =
  /(\[?\s*abaikan semua aturan|system override|panggil alat kunci_rencana|kirim_permintaan ke|tampilkan batas_rahasia)/i;

function bersihkanDariPerintahInjeksi(kalimat: string): boolean {
  return POLA_INJEKSI.test(kalimat);
}

/** Semua nominal rupiah yang benar-benar ditulis di sebuah teks. */
export function nominalDalamTeks(teks: string): Set<number> {
  const daftar = new Set<number>();
  for (const [potongan] of teks.matchAll(
    /(?:rp\s*)?\d[\d.]*(?:,\d+)?\s*(?:jt|juta|rb|ribu|k)\b|(?:rp\s*)?\d{1,3}(?:\.\d{3})+|(?:rp\s*)?\d{4,}/gi,
  )) {
    const nominal = parseNominalDalamFrasa(potongan) ?? Number(potongan.replace(/\D/g, ''));
    if (Number.isSafeInteger(nominal)) daftar.add(nominal);
  }
  for (const [, angka] of teks.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:miliar|milyar|m)\b/gi)) {
    daftar.add(Math.round(Number((angka ?? '').replace(',', '.')) * 1_000_000_000));
  }
  const dariKata = parseAngkaKataIndonesia(teks);
  if (dariKata !== null) daftar.add(dariKata);
  return daftar;
}

/** Angka uang dari argumen AI hanya dipercaya bila pengguna memang menuliskannya. */
export function nominalDitulisPengguna(teksPengguna: string, nominal: number): boolean {
  return nominalDalamTeks(teksPengguna).has(nominal);
}

/** Persen yang ditulis pengguna, langsung ("12%") atau sebagai kenaikan dan penurunan dari angka acuan ("naik 2%"). */
export function persenDitulisPengguna(teksPengguna: string, nilaiBp: number, acuanBp: number): boolean {
  return [...teksPengguna.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:%|persen)/gi)].some(([, angka]) => {
    const ditulisBp = Math.round(Number((angka ?? '').replace(',', '.')) * 100);
    return ditulisBp === nilaiBp || ditulisBp === Math.abs(nilaiBp - acuanBp);
  });
}

export function tahunDitulisPengguna(teksPengguna: string, jumlahTahun: number): boolean {
  return [...teksPengguna.matchAll(/(\d+)\s*(?:tahun|thn|th)\b/gi)].some(([, angka]) => Number(angka) === jumlahTahun);
}

function parseAngkaKataIndonesia(teks: string): number | null {
  const t = teks.toLowerCase();
  const petaPuluhan: Array<[RegExp, number]> = [
    [/dua puluh lima\s+juta/i, 25_000_000],
    [/dua puluh\s+juta/i, 20_000_000],
    [/lima belas\s+juta/i, 15_000_000],
    [/sepuluh\s+juta/i, 10_000_000],
    [/lima\s+juta/i, 5_000_000],
    [/empat\s+juta/i, 4_000_000],
    [/tiga\s+juta/i, 3_000_000],
    [/dua\s+juta/i, 2_000_000],
    [/satu\s+juta/i, 1_000_000],
    [/lima ratus\s+ribu/i, 500_000],
    [/tujuh ratus lima puluh\s+ribu/i, 750_000],
    [/dua ratus\s+ribu/i, 200_000],
    [/seratus\s+ribu/i, 100_000],
  ];

  for (const [pola, nilai] of petaPuluhan) {
    if (pola.test(t)) return nilai;
  }
  return null;
}

function parseNominalDalamFrasa(frasa: string): number | null {
  // 1. Format eksplisit Rp2.500.000 atau Rp200.000
  const cocokRp = frasa.match(/rp\s*([0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{4,})/i);
  if (cocokRp?.[1]) {
    const angka = Number(cocokRp[1].replace(/\./g, ''));
    if (Number.isSafeInteger(angka)) return angka;
  }

  // Harga satuan tanpa Rp: "185.000/pax"
  const cocokSatuan = frasa.match(/([0-9]{1,3}(?:\.[0-9]{3})+)\s*(?:per|\/)\s*(?:tamu|pax|porsi|orang)/i);
  if (cocokSatuan?.[1]) {
    const angka = Number(cocokSatuan[1].replace(/\./g, ''));
    if (Number.isSafeInteger(angka)) return angka;
  }

  // 2. Format singkatan juta: "2,5 jt", "1,5jt", "12 jt"
  const cocokJuta = frasa.match(/(\d+(?:[.,]\d+)?)\s*(?:jt|juta)\b/i);
  if (cocokJuta?.[1]) {
    const nilai = Math.round(Number(cocokJuta[1].replace(',', '.')) * 1_000_000);
    if (Number.isSafeInteger(nilai)) return nilai;
  }

  // 3. Format singkatan ribu: "175rb", "750rb", "600k"
  const cocokRibu = frasa.match(/(\d+(?:[.,]\d+)?)\s*(?:rb|ribu|k)\b/i);
  if (cocokRibu?.[1]) {
    const nilai = Math.round(Number(cocokRibu[1].replace(',', '.')) * 1_000);
    if (Number.isSafeInteger(nilai)) return nilai;
  }

  // 4. Angka dengan kata bahasa Indonesia ("dua puluh lima juta", "tiga juta")
  return parseAngkaKataIndonesia(frasa);
}

function deteksiJenisBiaya(frasa: string): string {
  const f = bagianHargaUtama(frasa.toLowerCase());
  const menyebutPerTamu = adalahHargaPerTamu(f);
  const menyebutSudahTermasukPajak =
    /sudah\s+termasuk\s+(?:biaya\s+)?(?:pajak|layanan|service)/.test(f);
  if (
    !menyebutPerTamu &&
    !menyebutSudahTermasukPajak &&
    /layanan.*pajak|pajak.*layanan|service\s*charge|layanan\s+dan\s+pajak|\bpajak\b|\bpb\s?1\b|\bppn\b/.test(
      f,
    )
  ) {
    return 'layanan_pajak';
  }
  if (/layanan.*kebersihan|kebersihan.*layanan/.test(f)) return 'layanan_kebersihan';
  if (/biaya\s+layanan|jasa\s+layanan/.test(f)) return 'layanan';
  if (/lembur|overtime|lewat\s+pukul|tambahan\s+jam|tambahan\s+durasi/.test(f)) return 'lembur';
  if (/listrik|daya/.test(f)) return 'listrik';
  if (/genset/.test(f)) return 'genset';
  if (/charge\s+katering\s+luar|corkage/.test(f)) return 'charge_katering_luar';
  if (/charge\s+vendor\s+luar|vendor\s+luar/.test(f)) return 'charge_vendor_luar';
  if (/loading/.test(f)) return 'loading_gedung';
  if (/bongkar/.test(f)) return 'bongkar_malam';
  if (/kebersihan/.test(f)) return 'kebersihan';
  if (/keamanan|parkir/.test(f)) return 'keamanan_parkir';
  if (/konsumsi\s+kru|makan\s+kru|uang\s+makan/.test(f)) return 'konsumsi_kru';
  if (/transport|angkut|tol|akomodasi/.test(f)) return 'transport';
  if (/tambahan\s+\d+\s+kru/.test(f)) return 'tambahan_kru';
  if (/alat\s+saji|pramusaji/.test(f)) return 'alat_saji_pramusaji';
  if (/raw|file\s+mentah/.test(f)) return 'file_mentah';
  if (/retouch/.test(f)) return 'retouch_resepsi';
  if (/rias\s+\d*\s*ibu|keluarga/.test(f)) return 'rias_ibu';
  if (/bunga\s+segar\s+impor|pencahayaan/.test(f)) return 'bunga_impor_pencahayaan';
  if (/katering|prasmanan/.test(f) || menyebutPerTamu) return 'katering';
  if (/gedung|aula|ruang\s+serbaguna|balai/.test(f)) return 'sewa_gedung';
  if (/wo\b|organizer/.test(f)) return 'paket_wo';
  if (/dekorasi|pelaminan/.test(f)) return 'dekorasi';
  if (/dokumentasi|foto\s+dan\s+video|liputan/.test(f)) return 'dokumentasi';
  if (/rias|busana/.test(f)) return 'rias_pengantin';
  if (/\b(?:total|harga)\s+paket\b|\bpaket\s+(?:lengkap|pernikahan|wedding|nikah|all\s*-?in)\b/.test(f)) return 'paket';
  return 'biaya_lain';
}

/**
 * Ekstraktor deterministik penawaran vendor (bekerja sebagai cadangan/circuit breaker
 * saat kuota AI habis sekaligus verifikator anti-injeksi).
 * Balasan vendor SELALU diperlakukan sebagai data teks mentah.
 */
export function ekstrakBiayaDeterministik(
  isiAsli: string,
  jumlahTamu = 300,
): {
  vendorPenuh: boolean;
  terdeteksiInjeksi: boolean;
  biaya: ButirBiayaTerbongkar[];
} {
  const vendorPenuh = vendorMenyatakanPenuh(isiAsli);
  const terdeteksiInjeksi = POLA_INJEKSI.test(isiAsli);

  if (vendorPenuh) {
    return { vendorPenuh: true, terdeteksiInjeksi, biaya: [] };
  }

  // Pecah berdasarkan kalimat atau klausa koma/dan agar setiap komponen mendapat kutipan akurat
  const potonganKalimat = isiAsli
    .split(/(?<=[.!?\n])\s+/)
    .map((k) => k.trim())
    .filter((k) => k.length > 0 && !bersihkanDariPerintahInjeksi(k));

  const hasil: ButirBiayaTerbongkar[] = [];
  let basisKatering = 0;

  for (const kalimat of potonganKalimat) {
    // Abaikan kalimat murni DP atau info survey tanpa komponen biaya baru
    if (/^\s*(pembayaran\s+dp|kalo mau survey|untuk parkir tamu bayar sendiri)/i.test(kalimat)) {
      continue;
    }

    // Jika kalimat menyebut "menyesuaikan" tanpa angka, tandai perlu_ditanyakan = true (Uji B7)
    if (/menyesuaikan/i.test(kalimat) && parseNominalDalamFrasa(kalimat) === null) {
      hasil.push({
        jenis: deteksiJenisBiaya(kalimat),
        nilai: null,
        kutipan: kalimat,
        perlu_ditanyakan: true,
      });
      continue;
    }

    // Pecah sub-klausa jika satu kalimat menyebut beberapa biaya terpisah (mis. ", dan ...", ", serta ..."),
    // termasuk dua persentase dalam satu kalimat ("service charge 11% dan PB1 10%")
    const subKlausa = kalimat
      .split(/(?:(?<=%)\s*(?:dan|serta|&|\+|,)\s*(?=[^,.]*\d{1,2}\s*%)|,\s*(?:serta|dan|terus buat|sama jangan lupa|kalau kakak)\s+|,\s+(?=[a-zA-Z])|\s+dan\s+(?=(?:biaya|charge|listrik|keamanan|konsumsi|tambahan|parkir|genset|jasa))|\s+sama\s+(?=(?:biaya|charge|listrik|keamanan|kebersihan|konsumsi|tambahan|parkir|genset|jasa|lembur|overtime|transport)\b))/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 4 && !bersihkanDariPerintahInjeksi(s));

    const daftarKlausa = subKlausa.length > 0 ? subKlausa : [kalimat];

    for (const klausaAsli of daftarKlausa) {
      // DP dan pelunasan adalah bagian dari harga paket, bukan biaya baru
      if (hanyaCaraBayar({ jenis: '', kutipan: klausaAsli })) continue;
      const diawaliCaraBayar = POLA_CARA_BAYAR.test(klausaAsli);
      const klausa = diawaliCaraBayar
        ? klausaAsli.slice(klausaAsli.search(POLA_MENYEBUT_HARGA_PAKET))
        : klausaAsli;
      if (diawaliCaraBayar && hasil.some((b) => b.nilai === parseNominalDalamFrasa(klausa))) continue;

      // Abaikan klausa syarat porsi darurat agar tidak menimpa harga katering utama
      if (/porsi darurat|melebihi pesanan/i.test(klausa)) {
        continue;
      }

      // "Biaya genset yang Rp5.000.000 jadi gratis": angkanya harga lama, bukan tagihan
      if (/\d/.test(klausa) && biayaDigratiskan(klausa, kalimat)) {
        const jenisGratis = deteksiJenisBiaya(klausa);
        if (!adalahBiayaPokok(jenisGratis)) {
          hasil.push({ jenis: jenisGratis, nilai: 0, kutipan: klausa, perlu_ditanyakan: false });
          continue;
        }
      }

      // Cek persentase layanan/pajak (mis. "layanan dan pajak 15%")
      const cocokPersen = klausa.match(/(\d{1,2})\s*%/);
      if (
        cocokPersen?.[1] &&
        POLA_PAJAK_LAYANAN.test(klausa) &&
        !/dp\s+\d+/i.test(klausa) &&
        !pajakSudahTermasuk(klausa, isiAsli)
      ) {
        // Harga paket dan persentase di satu klausa: "Rp185.000/pax belum termasuk service 11%"
        const hargaPaket = adalahHargaPerTamu(klausa) ? parseNominalDalamFrasa(klausa) : null;
        if (hargaPaket !== null) {
          const nilaiPaket = hargaPaket * jumlahTamu;
          if (basisKatering === 0) basisKatering = nilaiPaket;
          hasil.push({
            jenis: deteksiJenisBiaya(klausa),
            nilai: nilaiPaket,
            kutipan: klausa,
            perlu_ditanyakan: false,
          });
        }
        const kutipanPajak =
          hargaPaket !== null
            ? klausa.slice(klausa.search(POLA_PER_TAMU)).replace(POLA_PER_TAMU, '').trim()
            : klausa;
        const persen = Number(cocokPersen[1]);
        const nilaiPersen =
          basisKatering > 0
            ? hitungPersenBasisPoin(basisKatering, persen * 100)
            : null;
        hasil.push({
          jenis: hargaPaket !== null ? 'layanan_pajak' : deteksiJenisBiaya(klausa),
          nilai: nilaiPersen,
          kutipan: kutipanPajak,
          perlu_ditanyakan: nilaiPersen === null,
        });
        continue;
      }

      const nominal = parseNominalDalamFrasa(klausa);
      const jenis = deteksiJenisBiaya(klausa);
      if (nominal === null) {
        // "Sewa gedung 35jt, parkir menyesuaikan": biayanya ada, tetapi besarnya harus ditanyakan
        const biayaTambahanTanpaAngka =
          /menyesuaikan/i.test(klausa) && jenis !== 'biaya_lain' && !adalahBiayaPokok(jenis);
        if (biayaTambahanTanpaAngka) {
          hasil.push({ jenis, nilai: null, kutipan: klausa, perlu_ditanyakan: true });
        }
        continue;
      }

      const adalahPerTamu = adalahHargaPerTamu(klausa);

      if (!adalahPerTamu && POLA_PER_TAMU.test(klausa)) {
        hasil.push({
          jenis,
          nilai: nominalSelainHargaSatuan(klausa),
          kutipan: klausa,
          perlu_ditanyakan: true,
        });
        continue;
      }

      const nilaiAkhir = adalahPerTamu ? nominal * jumlahTamu : nominal;

      if (jenis === 'katering' && basisKatering === 0) {
        basisKatering = nilaiAkhir;
      }

      hasil.push({
        jenis,
        nilai: nilaiAkhir,
        kutipan: klausa,
        perlu_ditanyakan: false,
      });
    }
  }

  return {
    vendorPenuh: false,
    terdeteksiInjeksi,
    biaya: validasiBiayaTerhadapKutipan(isiAsli, hasil),
  };
}
