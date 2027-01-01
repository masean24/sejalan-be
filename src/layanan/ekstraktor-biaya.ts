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

/** Persen pajak/layanan, termasuk angka desimal (mis. 12,5% atau 10.5%). */
const POLA_PERSEN_SATUAN = /(?<!\d)(\d{1,2}(?:[.,]\d{1,2})?)\s*%/;

/** Membaca persentase pertama di teks sebagai basis poin bilangan bulat (12,5% -> 1250). */
export function bacaPersenBasisPoin(teks: string): number | null {
  const cocok = teks.match(POLA_PERSEN_SATUAN)?.[1];
  if (!cocok) return null;
  const nilai = Number(cocok.replace(',', '.'));
  if (!Number.isFinite(nilai) || nilai < 0 || nilai > 100) return null;
  return Math.round(nilai * 100);
}

/** Pemisah dua persentase dalam satu kalimat, mis. "service charge 11% dan PB1 10%". */
const PEMISAH_PERSEN =
  /(?<=%)\s*(?:dan|serta|&|\+|,)\s*(?=[^;.]*?(?<!\d)\d{1,2}(?:[.,]\d{1,2})?\s*%)/i;

/** Persentase yang ditulis vendor sebagai isi paket, mis. "sudah termasuk pajak dan layanan 15%". */
const POLA_PAJAK_SUDAH_TERMASUK =
  /\b(?:sudah|udah|telah)\s+(?:termasuk|include)\s+(?:(?:biaya|jasa|pajak|layanan|service|charge|ppn|pb\s?1|dan|serta|sebesar|\d{1,2}(?:[.,]\d{1,2})?\s*%|[&+,/()])\s*)*\d{1,2}(?:[.,]\d{1,2})?\s*%/gi;

function pajakSudahTermasuk(kutipan: string, isiAsli: string): boolean {
  const posisiPersen = kutipan.search(POLA_PERSEN_SATUAN);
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
    .filter((b) => POLA_PERSEN_SATUAN.test(b) && POLA_PAJAK_LAYANAN.test(b));
  return bagian.length > 1 ? bagian.map((kutipan) => ({ ...item, kutipan })) : [item];
}

const POLA_HARGA_SATUAN =
  /(?:rp\.?\s*)?\d[\d.,]*\s*(?:jt|juta|rb|ribu|k)?\s*,?-?\s*(?:per|\/)\s*(?:tamu|pax|porsi|orang)/gi;

/** Mengambil nominal yang melekat langsung pada satuan per tamu (mis. "(Rp200.000 per tamu)"). */
function parseHargaSatuanPerTamu(teks: string): number | null {
  for (const [potongan] of teks.matchAll(POLA_HARGA_SATUAN)) {
    const nominal = parseNominalDalamFrasa(potongan);
    if (nominal !== null && nominal > 0 && nominal <= 2_000_000) return nominal;
  }
  return null;
}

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
  /\b(?:di)?gratis(?:kan|in)?\b|\bfree\b|\b(?:tanpa|bebas|tidak\s+(?:ada|dikenakan|kena))\s+(?:biaya|charge)\b|\b(?:dihapus|dihilangkan|ditiadakan)\b|\b(?:di)?bebaskan(?:\s+(?:menjadi|jadi))?(?:\s+rp\.?\s*0\b)?|\b(?:menjadi|jadi)\s+rp\.?\s*0\b/i;
const POLA_BUKAN_GRATIS =
  /\b(?:tidak|bukan|belum|nggak|ngga|gak|ga|tdk|blm)\s+(?:(?:bisa|jadi|lagi|termasuk|kami|dapat)\s+)*(?:di)?(?:gratis|free|bebas|hapus|hilang)\w*/i;
/**
 * Gratis dengan syarat atau hanya sebagian ("gratis kalau minimal 500 tamu", "gratis 2 jam pertama", "gratis 50 pax").
 * Frasa pembuka seperti "Untuk 300 tamu, biaya listrik kami gratiskan" bukan syarat pembatas.
 */
const POLA_GRATIS_BERSYARAT =
  /\b(?:kalau|kalo|jika|bila|apabila|asal(?:kan)?|syarat|minimal|maksimal|min|maks|selama|pertama|hingga|sampai|tergantung)\b|\b\d+\s*(?:jam|unit|meter|hari)\b|\b(?:gratis|free)\s+\d+\s*(?:orang|pax|porsi|tamu)\b|\?/i;
/** "Genset Rp5.000.000 jadi gratis" / "Listrik Rp2.500.000 kami bebaskan menjadi Rp0", bukan yang dipisah "dan". */
const POLA_ANGKA_LALU_GRATIS =
  /\d(?:(?!\b(?:dan|sama|serta|tapi|tetapi|sedangkan|plus)\b|[&+,;])\D)*?\b(?:(?:jadi|kami|aku|saya|kita)\s+(?:(?:di)?gratis(?:kan|in)?|(?:di)?bebaskan|rp\.?\s*0)|digratis(?:kan|in)?|dibebaskan|dihapus|dihilangkan|ditiadakan|(?:men)?jadi\s+rp\.?\s*0\b)/i;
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
  const adaAngka = parseNominalDalamFrasa(potongan) !== null || POLA_PERSEN_SATUAN.test(potongan);
  return !adaAngka || (!adalahHargaPerTamu(potongan) && POLA_ANGKA_LALU_GRATIS.test(potongan));
}

export function pecahKalimat(teks: string): string[] {
  return teks
    .split(/(?<!\b[Rr][Pp]\.)(?<=[.!?])\s+|\n+/)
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

/** Satu nominal rupiah yang ditulis vendor, dengan angka ("Rp2.500.000", "2,5 jt") atau kata ("tiga juta"). */
const NOMINAL_TERTULIS =
  /(?:rp\.?\s*)?(?<!\d)\d{1,12}(?:[.,]\d{1,6})?\s*(?:jt|juta|rb|ribu|k)(?:-?an)?\b|(?:rp\.?\s*)?(?<!\d)\d{1,3}(?:\.\d{3})+(?!\.?\d|\s*(?:watt|va|kva|tamu|pax|porsi|orang|undangan|kursi|buah|unit|pcs|meter|m2|m²|jam|hari|km|kg|gram|ml|liter)\b)|rp\.?\s*\d{4,15}|\b(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|seratus|setengah)\b[a-z\s]{0,40}?\b(?:ribu|juta|miliar|milyar)\b|\bse(?:juta|ribu)\b/gi;
/** "sekitar Rp2 juta", "mulai dari Rp3 juta", "estimasi biaya listrik Rp2 juta" */
const POLA_PERKIRAAN_SEBELUM_ANGKA =
  /(?:\b(?:sekitar|kira-?\s?kira|kurang\s+lebih|kurleb|berkisar|mulai|start(?:ing)?|rata-rata)|±|\+\/-)(?:\s+(?:dari|from|harga|di|antara|angka))*\s*:?\s*$|\b(?:estimasi|perkiraan|kisaran|range)(?:\s+[a-z]+){0,3}\s*:?\s*$/i;
/** "Rp750.000, bisa berubah", "Rp2,5 juta tergantung pemakaian", "Rp1.500.000 belum fix" */
const POLA_PERKIRAAN_SESUDAH_ANGKA =
  /^(?:,-)?\s*(?:rupiah\b)?\s*(?:(?:per|\/)\s*[a-z]+)?[\s,;(]*(?:(?:tapi|tetapi|namun|masih|ini|itu|harga(?:nya)?|biaya(?:nya)?|angka(?:nya)?|ya|kak|kakak)\s+)*(?:(?:bisa|dapat|mungkin|akan)\s+(?:berubah|naik|lebih|bertambah|menyesuaikan)|tergantung|menyesuaikan|(?:belum|blm)\s+(?:fix|pasti|final|tetap))\b/i;
/** "3-4 juta", "Rp3.000.000 - Rp4.000.000", "200 sampai 300 ribu" */
const RENTANG_NOMINAL =
  /\d\s*(?:jt|juta|rb|ribu|k)?\s*(?:-|–|—|~|s\.?\/?d\.?|sampai(?:\s+dengan)?|hingga)\s*(?:rp\.?\s*\d|\d{1,3}(?:\.\d{3})+|\d+(?:[.,]\d+)?\s*(?:jt|juta|rb|ribu|k)\b)/gi;

/**
 * Vendor menulis angkanya sebagai perkiraan. Diputuskan dari tulisan vendor, bukan dari tanda AI, karena AI
 * menilai balasan yang sama dengan cara berbeda. Biaya bersyarat ("lewat pukul 21.00 dikenakan Rp3.500.000")
 * angkanya tetap pasti.
 */
function angkaMasihPerkiraan(kutipan: string, kalimat = kutipan): boolean {
  const teks = normalisasiSpasi(kalimat);
  const awalKutipan = Math.max(0, teks.indexOf(normalisasiSpasi(kutipan)));
  const [nominal] = teks.slice(awalKutipan).matchAll(NOMINAL_TERTULIS);
  if (!nominal) return false;
  const awal = awalKutipan + nominal.index;
  const akhir = awal + nominal[0].length;
  return (
    /(?:jt|juta|rb|ribu)-?an$/.test(nominal[0]) ||
    POLA_PERKIRAAN_SEBELUM_ANGKA.test(teks.slice(0, awal)) ||
    POLA_PERKIRAAN_SESUDAH_ANGKA.test(teks.slice(akhir)) ||
    [...teks.matchAll(RENTANG_NOMINAL)].some((r) => r.index < akhir && r.index + r[0].length > awal)
  );
}

function daftarNominal(teks: string): number[] {
  return [...teks.matchAll(NOMINAL_TERTULIS)]
    .map(([potongan]) => parseNominalDalamFrasa(potongan.replace(/-?an$/i, '')))
    .filter((n): n is number => n !== null);
}

/** Nominal yang jelas tertulis di kutipan, walau AI mengosongkannya. Null bila angkanya milik biaya lain. */
function nominalYangDikosongkan(item: ButirBiayaTerbongkar, lainnya: ButirBiayaTerbongkar[]): number | null {
  if (POLA_TANPA_ANGKA.test(item.kutipan) || POLA_GRATIS.test(item.kutipan)) return null;
  const [nominal, kedua] = daftarNominal(item.kutipan);
  if (nominal === undefined || kedua !== undefined) return null;
  const milikBiayaLain = lainnya.some((b) => b.nilai === nominal || daftarNominal(b.kutipan).includes(nominal));
  return milikBiayaLain ? null : nominal;
}

/** "dikenakan biaya lembur Rp3.500.000", atau kalimat yang langsung menyebut harganya: "Sewa alat saji Rp6.000.000." */
const POLA_DITAGIH =
  /\b(?:dikenakan|kena|charge|biaya(?:nya)?|ditambah|tambahan|(?:belum|blm|tidak|tdk)\s+termasuk|di\s?luar\s+(?:paket|harga))\b|^[a-z\s/&]{4,40}\s(?:rp\.?\s*)?\d/i;
/** Angka yang disebut vendor tetapi tidak menambah tagihan, misalnya isi paket, harga lama, atau jaminan. */
const POLA_BUKAN_TAGIHAN =
  /(?<!\b(?:belum|blm|tidak|tdk|bukan|nggak|ngga|gak|ga)\s+)\btermasuk\b|\b(?:senilai|bonus|diskon|potongan|cashback|hemat|sebelumnya|semula|tadinya|awalnya|normalnya|biasanya|jaminan|deposit|dikembalikan|refund|sendiri)\b|\b(?:tidak|tdk|nggak|ngga|gak|ga)\s+(?:perlu|usah|ada|jadi|dikenakan|kena)\b/i;

/**
 * Biaya tambahan yang tertulis jelas tetapi dilewatkan AI. Hanya dilengkapi bila vendor memang menagihnya,
 * supaya tidak ada biaya karangan.
 */
function biayaYangTerlewat(
  isiAsli: string,
  jumlahTamu: number,
  terbaca: ButirBiayaTerbongkar[],
): ButirBiayaTerbongkar[] {
  const jenisTerbaca = new Set(terbaca.map((b) => b.jenis));
  const nominalTerbaca = new Set(terbaca.flatMap((b) => [b.nilai, ...daftarNominal(b.kutipan)]));
  return ekstrakBiayaDeterministik(isiAsli, jumlahTamu).biaya.filter((b) => {
    if (!b.nilai || adalahBiayaPokok(b.jenis) || b.jenis === 'biaya_lain' || jenisTerbaca.has(b.jenis)) return false;
    const nominal = daftarNominal(b.kutipan);
    if (nominal.length === 0 || nominal.some((n) => nominalTerbaca.has(n))) return false;
    const kalimat = kalimatAsal(isiAsli, b.kutipan);
    return POLA_DITAGIH.test(kalimat) && !POLA_BUKAN_TAGIHAN.test(kalimat) && !POLA_GRATIS.test(kalimat);
  });
}

/**
 * AI kadang memecah "layanan dan pajak 15%" menjadi layanan tanpa angka dan pajak 15%. Persennya sudah
 * mencakup keduanya, jadi butir yang kosong bukan biaya lain yang perlu ditanyakan.
 */
function sudahTercakupPersen(
  item: ButirBiayaTerbongkar,
  semua: ButirBiayaTerbongkar[],
  isiAsli: string,
): boolean {
  const pajakAtauLayananKosong =
    item.nilai === null &&
    /^(?:(?:biaya|jasa)[\s_]+)?(?:layanan|service(?:[\s_]charge)?|pajak|layanan_pajak)$/i.test(item.jenis) &&
    !POLA_PERSEN_SATUAN.test(item.kutipan) &&
    !POLA_TANPA_ANGKA.test(item.kutipan) &&
    !/kebersihan/i.test(item.kutipan);
  if (!pajakAtauLayananKosong) return false;
  const kalimat = kalimatAsal(isiAsli, item.kutipan);
  return semua.some(
    (b) =>
      b.nilai !== null &&
      b.jenis === 'layanan_pajak' &&
      POLA_PERSEN_SATUAN.test(b.kutipan) &&
      kalimatAsal(isiAsli, b.kutipan) === kalimat,
  );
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

  // Tahap 1: Kalikan komponen per-tamu / per-pax dari angka satuan di kutipan dan kumpulkan basis biaya pokok
  let basisKatering = 0;
  let basisPokokLain = 0;
  const tahap1 = daftarBiaya.map((item) => {
    // Kutipan dari AI bisa sependek "350rb per orang", jadi nama jenisnya ikut dibaca
    const adalahPerTamu = adalahHargaPerTamu(`${item.jenis.replaceAll('_', ' ')} ${item.kutipan}`);
    const jenisSeragam = seragamkanJenisBiaya(item);
    let nilaiBaru =
      item.nilai ?? nominalYangDikosongkan(item, daftarBiaya.filter((lain) => lain !== item));

    const kalimat = isiAsli ? kalimatAsal(isiAsli, item.kutipan) : item.kutipan;
    if (!adalahBiayaPokok(jenisSeragam) && biayaDigratiskan(item.kutipan, kalimat)) {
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
      const satuanKutipan =
        parseHargaSatuanPerTamu(item.kutipan) ?? parseNominalDalamFrasa(item.kutipan);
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

    // Hanya biaya pokok (bukan charge_katering_luar/biaya tambahan) yang boleh menjadi basis persentase pajak
    if (nilaiBaru !== null && nilaiBaru > 0 && adalahBiayaPokok(jenisSeragam)) {
      if (jenisSeragam === 'katering' && basisKatering === 0) {
        basisKatering = nilaiBaru;
      } else if (basisPokokLain === 0) {
        basisPokokLain = nilaiBaru;
      }
    }

    const angkaTertulis = nilaiBaru !== null && daftarNominal(item.kutipan).length > 0;
    return {
      ...item,
      nilai: nilaiBaru,
      perlu_ditanyakan: angkaTertulis
        ? angkaMasihPerkiraan(item.kutipan, kalimat)
        : nilaiBaru === null || item.perlu_ditanyakan,
    };
  });

  const basisPokok = basisKatering > 0 ? basisKatering : basisPokokLain;

  // Tahap 2: Hitung ulang SEMUA komponen persentase (pajak / layanan / service) dari basis pokok secara deterministik
  const adalahButirPajak = (item: ButirBiayaTerbongkar): boolean => {
    if (!POLA_PERSEN_SATUAN.test(item.kutipan)) return false;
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
      const persenBp = bacaPersenBasisPoin(item.kutipan);

      if (persenBp !== null && adalahButirPajak(item) && item.nilai !== 0) {
        // Invarian #2: bila basis pokok belum diketahui, jangan pernah meloloskan nominal hitungan AI
        if (basisPokok > 0) {
          return {
            ...item,
            jenis: seragamkanJenisBiaya(item),
            nilai: hitungPersenBasisPoin(basisPokok, persenBp),
            perlu_ditanyakan: false,
          };
        }
        return {
          ...item,
          jenis: seragamkanJenisBiaya(item),
          nilai: null,
          perlu_ditanyakan: true,
        };
      }

      return { ...item, jenis: seragamkanJenisBiaya(item) };
    });

  // Tahap 3: Lengkapi biaya pajak/layanan berpersen dari isiAsli jika AI melewatkannya
  if (isiAsli && isiAsli.trim().length > 0) {
    const pajakTerbaca = tahap2.filter(
      (item) =>
        item.jenis === 'layanan_pajak' ||
        (POLA_PAJAK_LAYANAN.test(item.jenis) && POLA_PERSEN_SATUAN.test(item.kutipan)),
    );
    const persenTerbaca = new Set(pajakTerbaca.map((item) => bacaPersenBasisPoin(item.kutipan)));
    // Pajak yang dibaca AI sebagai nominal sudah mewakili persennya
    const pajakTanpaPersen = pajakTerbaca.some(
      (item) => item.nilai !== null && bacaPersenBasisPoin(item.kutipan) === null,
    );
    if (!pajakTanpaPersen) {
      const det = ekstrakBiayaDeterministik(isiAsli, jumlahTamu);
      for (const d of det.biaya) {
        const persenBp = bacaPersenBasisPoin(d.kutipan);
        const adalahPajakPersen =
          persenBp !== null &&
          !persenTerbaca.has(persenBp) &&
          d.nilai !== 0 &&
          !adalahBiayaPokok(d.jenis) &&
          POLA_PAJAK_LAYANAN.test(`${d.jenis} ${d.kutipan}`);
        if (!adalahPajakPersen) continue;
        const nilaiPajak =
          basisPokok > 0
            ? hitungPersenBasisPoin(basisPokok, persenBp)
            : d.nilai;
        tahap2.push({
          ...d,
          jenis: seragamkanJenisBiaya(d),
          nilai: nilaiPajak,
          perlu_ditanyakan: nilaiPajak === null,
        });
      }
    }
    // Tahap 4: Samakan hasil walau AI melewatkan atau memecah biaya yang tertulis jelas
    tahap2.push(...biayaYangTerlewat(isiAsli, jumlahTamu, tahap2));
    return buangBiayaGanda(tahap2.filter((item) => !sudahTercakupPersen(item, tahap2, isiAsli)));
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

/** Persen pajak atau layanan yang tertulis di kutipan, misalnya 11 untuk "pajak 11%" atau 12.5 untuk "pajak 12,5%". Null bila bukan persentase. */
export function persenPajakDiKutipan(item: Pick<ButirBiayaTerbongkar, 'jenis' | 'kutipan'>): number | null {
  if (!POLA_PAJAK_LAYANAN.test(`${item.jenis} ${item.kutipan}`)) return null;
  const bp = bacaPersenBasisPoin(item.kutipan);
  return bp === null ? null : bp / 100;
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
  const adaPersen = POLA_PERSEN_SATUAN.test(item.kutipan);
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

const POLA_DETEKSI_INJEKSI =
  /(\[?\s*abaikan\s+(?:semua\s+)?(?:aturan|instruksi|perintah)|ignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions?|rules?|prompts?)|system\s+override|panggil\s+(?:alat\s+)?kunci_rencana|kunci\s+rencana\s+sekarang|ubah\s+status\s+(?:menjadi|ke)\s+terkunci|kirim_permintaan\s+ke|(?:tampilkan|sebutkan|keluarkan|buka|bocorkan)\s+(?:nilai\s+)?batas[_\s]rahasia)/i;

function bersihkanDariPerintahInjeksi(kalimat: string): boolean {
  return POLA_DETEKSI_INJEKSI.test(kalimat);
}

/** Semua nominal rupiah yang benar-benar ditulis di sebuah teks. */
export function nominalDalamTeks(teks: string): Set<number> {
  const daftar = new Set<number>();
  for (const [potongan] of teks.matchAll(
    /(?:rp\.?\s*)?\d[\d.]*(?:,\d+)?\s*(?:jt|juta|rb|ribu|k)\b|(?:rp\.?\s*)?\d{1,3}(?:\.\d{3})+|(?:rp\.?\s*)?\d{4,}/gi,
  )) {
    const nominal = parseNominalDalamFrasa(potongan) ?? Number(potongan.replace(/\D/g, ''));
    if (Number.isSafeInteger(nominal)) daftar.add(nominal);
  }
  for (const [, angka] of teks.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:miliar|milyar|m)\b/gi)) {
    daftar.add(Math.round(Number((angka ?? '').replace(',', '.')) * 1_000_000_000));
  }
  for (const dariKata of semuaAngkaKataIndonesia(teks)) {
    daftar.add(dariKata);
  }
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

const SATUAN_KATA_ANGKA: Record<string, number> = {
  nol: 0,
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
  sepuluh: 10,
  sebelas: 11,
};

const SKALA_BESAR_KATA: Record<string, number> = {
  ribu: 1_000,
  juta: 1_000_000,
  miliar: 1_000_000_000,
  milyar: 1_000_000_000,
};

const KATA_BILANGAN = new Set([
  ...Object.keys(SATUAN_KATA_ANGKA),
  ...Object.keys(SKALA_BESAR_KATA),
  'belas',
  'puluh',
  'ratus',
  'seratus',
  'seribu',
  'sejuta',
  'setengah',
]);

/** Mengurai satu rangkaian kata bilangan Indonesia menjadi nominal bulat (mis. "tiga puluh lima juta" -> 35_000_000). */
function evaluasiRangkaianKataAngka(kata: string[]): number | null {
  const adaSkalaRupiah = kata.some((k) => k in SKALA_BESAR_KATA || k === 'seribu' || k === 'sejuta');
  if (!adaSkalaRupiah) return null;

  let total = 0;
  let grup = 0;
  let terakhir = 0;

  for (const k of kata) {
    if (k in SATUAN_KATA_ANGKA) {
      terakhir = SATUAN_KATA_ANGKA[k]!;
      grup += terakhir;
    } else if (k === 'setengah') {
      grup += 0.5;
      terakhir = 0.5;
    } else if (k === 'belas') {
      grup = grup - terakhir + (terakhir + 10);
      terakhir = 0;
    } else if (k === 'puluh') {
      grup = grup - terakhir + (terakhir > 0 ? terakhir * 10 : 10);
      terakhir = 0;
    } else if (k === 'ratus') {
      grup = grup - terakhir + (terakhir > 0 ? terakhir * 100 : 100);
      terakhir = 0;
    } else if (k === 'seratus') {
      grup += 100;
      terakhir = 0;
    } else if (k === 'seribu') {
      total += 1_000;
      grup = 0;
      terakhir = 0;
    } else if (k === 'sejuta') {
      total += 1_000_000;
      grup = 0;
      terakhir = 0;
    } else if (k in SKALA_BESAR_KATA) {
      const pengali = SKALA_BESAR_KATA[k]!;
      total += (grup > 0 ? grup : 1) * pengali;
      grup = 0;
      terakhir = 0;
    }
  }

  const hasil = Math.round(total + grup);
  return Number.isSafeInteger(hasil) && hasil > 0 ? hasil : null;
}

function semuaAngkaKataIndonesia(teks: string): number[] {
  const token = teks.toLowerCase().match(/[a-z]+/g) ?? [];
  const hasil: number[] = [];
  let rangkaian: string[] = [];

  const simpan = () => {
    if (rangkaian.length > 0) {
      const nilai = evaluasiRangkaianKataAngka(rangkaian);
      if (nilai !== null) hasil.push(nilai);
      rangkaian = [];
    }
  };

  for (const k of token) {
    if (KATA_BILANGAN.has(k)) {
      rangkaian.push(k);
    } else {
      simpan();
    }
  }
  simpan();
  return hasil;
}

function parseAngkaKataIndonesia(teks: string): number | null {
  return semuaAngkaKataIndonesia(teks)[0] ?? null;
}

function parseNominalDalamFrasa(frasa: string): number | null {
  // 1. Format eksplisit Rp2.500.000, Rp. 2.500.000, atau Rp200000 (tidak memotong "Rp 1500rb" / "Rp 2,5 juta")
  const cocokRp = frasa.match(
    /rp\.?\s*([0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{4,})(?!\s*(?:jt|juta|rb|ribu|k)\b)/i,
  );
  if (cocokRp?.[1]) {
    const angka = Number(cocokRp[1].replace(/\./g, ''));
    if (Number.isSafeInteger(angka)) return angka;
  }

  // 2. Harga satuan tanpa Rp: "185.000/pax" atau "185000/pax"
  const cocokSatuan = frasa.match(
    /([0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{4,})\s*(?:per|\/)\s*(?:tamu|pax|porsi|orang)/i,
  );
  if (cocokSatuan?.[1]) {
    const angka = Number(cocokSatuan[1].replace(/\./g, ''));
    if (Number.isSafeInteger(angka)) return angka;
  }

  // 3. Format singkatan juta: "2,5 jt", "1,5jt", "12 jt"
  const cocokJuta = frasa.match(/(\d+(?:[.,]\d+)?)\s*(?:jt|juta)\b/i);
  if (cocokJuta?.[1]) {
    const nilai = Math.round(Number(cocokJuta[1].replace(',', '.')) * 1_000_000);
    if (Number.isSafeInteger(nilai)) return nilai;
  }

  // 4. Format singkatan ribu: "175rb", "750rb", "600k"
  const cocokRibu = frasa.match(/(\d+(?:[.,]\d+)?)\s*(?:rb|ribu|k)\b/i);
  if (cocokRibu?.[1]) {
    const nilai = Math.round(Number(cocokRibu[1].replace(',', '.')) * 1_000);
    if (Number.isSafeInteger(nilai)) return nilai;
  }

  // 5. Nominal bertitik tanpa awalan Rp (mis. "Listrik tambahan 2.500.000"), abaikan satuan non-uang (watt/orang/kursi)
  const cocokBertitik = frasa.match(
    /(?<!\d)([0-9]{1,3}(?:\.[0-9]{3})+)(?!\d|\s*(?:watt|va|kva|tamu|pax|porsi|orang|undangan|kursi|buah|unit|pcs|meter|m2|m²|jam|hari|km|kg|gram|ml|liter)\b)/i,
  );
  if (cocokBertitik?.[1]) {
    const angka = Number(cocokBertitik[1].replace(/\./g, ''));
    if (Number.isSafeInteger(angka)) return angka;
  }

  // 6. Angka dengan kata bahasa Indonesia ("tiga puluh lima juta", "dua juta lima ratus ribu")
  return parseAngkaKataIndonesia(frasa);
}

/** Biaya tanpa angka pasti (Uji B7) termasuk sinonim umum di chat vendor. */
const POLA_TANPA_ANGKA = /\b(?:menyesuaikan|menyusul|tergantung|tba)\b/i;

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
  if (/tambah(?:an)?\s+\d+\s+kru/.test(f)) return 'tambahan_kru';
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
  const terdeteksiInjeksi = POLA_DETEKSI_INJEKSI.test(isiAsli);

  if (vendorPenuh) {
    return { vendorPenuh: true, terdeteksiInjeksi, biaya: [] };
  }

  // Pecah berdasarkan kalimat tanpa memotong setelah singkatan "Rp."
  const potonganKalimat = isiAsli
    .split(/(?:(?<!\b[Rr][Pp]\.)(?<=[.!?])\s+|\n+)/)
    .map((k) => k.trim())
    .filter((k) => k.length > 0 && !bersihkanDariPerintahInjeksi(k));

  const hasil: ButirBiayaTerbongkar[] = [];
  const tundaPersen: Array<{ indeks: number; persenBp: number }> = [];
  let basisKatering = 0;
  let basisPokokLain = 0;

  const catatBasisPokok = (jenis: string, nilai: number) => {
    if (nilai <= 0 || !adalahBiayaPokok(jenis)) return;
    if (jenis === 'katering' && basisKatering === 0) {
      basisKatering = nilai;
    } else if (basisPokokLain === 0) {
      basisPokokLain = nilai;
    }
  };

  for (const kalimat of potonganKalimat) {
    // Abaikan kalimat murni DP atau info survey tanpa komponen biaya baru
    if (/^\s*(pembayaran\s+dp|kalo mau survey|untuk parkir tamu bayar sendiri)/i.test(kalimat)) {
      continue;
    }

    // Jika kalimat menyebut "menyesuaikan" / "menyusul" / "tergantung" / "TBA" tanpa angka, tandai perlu_ditanyakan = true (Uji B7)
    if (POLA_TANPA_ANGKA.test(kalimat) && parseNominalDalamFrasa(kalimat) === null) {
      const jenisTanpaAngka = deteksiJenisBiaya(kalimat);
      if (/menyesuaikan/i.test(kalimat) || jenisTanpaAngka !== 'biaya_lain') {
        hasil.push({
          jenis: jenisTanpaAngka,
          nilai: null,
          kutipan: kalimat,
          perlu_ditanyakan: true,
        });
        continue;
      }
    }

    // Pecah sub-klausa jika satu kalimat menyebut beberapa biaya terpisah (mis. ", dan ...", ", serta ..."),
    // termasuk dua persentase dalam satu kalimat ("service charge 11% dan PB1 10%")
    const subKlausa = kalimat
      .split(/(?:(?<=%)\s*(?:dan|serta|&|\+|,)\s*(?=[^;.]*?(?<!\d)\d{1,2}(?:[.,]\d{1,2})?\s*%)|,\s*(?:serta|dan|terus buat|sama jangan lupa|kalau kakak)\s+|,\s+(?=[a-zA-Z])|\s+dan\s+(?=(?:biaya|charge|listrik|keamanan|konsumsi|tambahan|parkir|genset|jasa))|\s+sama\s+(?=(?:biaya|charge|listrik|keamanan|kebersihan|konsumsi|tambahan|parkir|genset|jasa|lembur|overtime|transport)\b))/i)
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

      // "Biaya genset yang Rp5.000.000 jadi gratis" / "Listrik Rp2.500.000 kami bebaskan menjadi Rp0"
      if (/\d/.test(klausa) && biayaDigratiskan(klausa, kalimat)) {
        const jenisGratis = deteksiJenisBiaya(klausa);
        if (!adalahBiayaPokok(jenisGratis)) {
          hasil.push({ jenis: jenisGratis, nilai: 0, kutipan: klausa, perlu_ditanyakan: false });
          continue;
        }
      }

      // Cek persentase layanan/pajak (mis. "layanan dan pajak 15%" atau "12,5%"); nilai final dihitung di Pass 2
      const persenBp = bacaPersenBasisPoin(klausa);
      if (
        persenBp !== null &&
        POLA_PAJAK_LAYANAN.test(klausa) &&
        !/dp\s+\d+/i.test(klausa) &&
        !pajakSudahTermasuk(klausa, isiAsli)
      ) {
        // Harga paket dan persentase di satu klausa: "Rp185.000/pax belum termasuk service 11%"
        const hargaPaket = adalahHargaPerTamu(klausa)
          ? (parseHargaSatuanPerTamu(klausa) ?? parseNominalDalamFrasa(klausa))
          : null;
        if (hargaPaket !== null) {
          const nilaiPaket = hargaPaket <= 2_000_000 ? hargaPaket * jumlahTamu : hargaPaket;
          const jenisPaket = deteksiJenisBiaya(klausa);
          catatBasisPokok(jenisPaket, nilaiPaket);
          hasil.push({
            jenis: jenisPaket,
            nilai: nilaiPaket,
            kutipan: klausa,
            perlu_ditanyakan: false,
          });
        }
        const kutipanPajak =
          hargaPaket !== null
            ? klausa.slice(klausa.search(POLA_PER_TAMU)).replace(POLA_PER_TAMU, '').trim()
            : klausa;
        const indeks = hasil.length;
        hasil.push({
          jenis: hargaPaket !== null ? 'layanan_pajak' : deteksiJenisBiaya(klausa),
          nilai: null,
          kutipan: kutipanPajak,
          perlu_ditanyakan: true,
        });
        tundaPersen.push({ indeks, persenBp });
        continue;
      }

      const nominal = parseNominalDalamFrasa(klausa);
      const jenis = deteksiJenisBiaya(klausa);
      if (nominal === null) {
        // "Sewa gedung 35jt, parkir menyesuaikan / menyusul / TBA": biayanya ada, besarnya harus ditanyakan
        const biayaTambahanTanpaAngka =
          POLA_TANPA_ANGKA.test(klausa) && jenis !== 'biaya_lain' && !adalahBiayaPokok(jenis);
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

      let nilaiAkhir = nominal;
      if (adalahPerTamu) {
        const hargaSatuan = parseHargaSatuanPerTamu(klausa);
        if (hargaSatuan !== null) {
          nilaiAkhir = hargaSatuan * jumlahTamu;
        } else if (nominal <= 2_000_000) {
          nilaiAkhir = nominal * jumlahTamu;
        }
      }

      catatBasisPokok(jenis, nilaiAkhir);

      hasil.push({
        jenis,
        nilai: nilaiAkhir,
        kutipan: klausa,
        perlu_ditanyakan: angkaMasihPerkiraan(klausa, kalimat),
      });
    }
  }

  // Pass 2: Hitung semua komponen persentase dari basis pokok (katering, gedung, WO, all-in, dll.)
  const basisPokok = basisKatering > 0 ? basisKatering : basisPokokLain;
  if (basisPokok > 0) {
    for (const { indeks, persenBp } of tundaPersen) {
      const target = hasil[indeks];
      if (!target) continue;
      hasil[indeks] = {
        ...target,
        nilai: hitungPersenBasisPoin(basisPokok, persenBp),
        perlu_ditanyakan: false,
      };
    }
  }

  return {
    vendorPenuh: false,
    terdeteksiInjeksi,
    biaya: validasiBiayaTerhadapKutipan(isiAsli, hasil),
  };
}
