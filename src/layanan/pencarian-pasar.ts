import { GoogleGenAI } from '@google/genai';
import { batasWaktuPanggilan, denganBatasWaktu } from '../agen/tenggat.js';
import { bacaEnv } from '../basisdata/env.js';
import { bacaCsvHarga, judulSumberHarga, type BarisHarga } from '../basisdata/harga-csv.js';
import { bacaKatalogRumah, judulSumberRumah } from '../basisdata/rumah-csv.js';
import { formatRupiah } from '../kontrak/umum.js';
import { menyebutBankKpr, susunAcuanBungaKpr } from './bunga-kpr.js';

export type TopikPencarianPasar = 'rumah' | 'vendor_pesta' | 'bunga_kpr' | 'umum';

export interface SumberReferensiPasar {
  judul: string;
  url: string;
  domain: string;
}

export interface HasilPencarianPasarLive {
  kueri: string;
  topik: TopikPencarianPasar;
  wilayah: string | null;
  ringkasan: string;
  sumber: SumberReferensiPasar[];
  sumber_mesin:
    | 'gemini_google_search'
    | 'tavily_search'
    | 'katalog_terkurasi_lokal';
  mode_cadangan: boolean;
  diambil_pada: string;
  catatan_verifikasi: string;
}

export interface AntarmukaPencariPasar {
  cari(input: {
    kueri: string;
    topik?: TopikPencarianPasar;
    wilayah?: string;
    /** Lewati pencarian web dan langsung pakai katalog lokal, mis. saat jatah harian habis. */
    hanyaKatalogLokal?: boolean;
  }): Promise<HasilPencarianPasarLive>;
}

const KATA_WILAYAH_JABODETABEK = [
  'Kab. Bogor',
  'Kota Bogor',
  'Kota Depok',
  'Kota Bekasi',
  'Kab. Bekasi',
  'Kota Tangerang Selatan',
  'Kota Tangerang',
  'Kab. Tangerang',
  'DKI Jakarta',
] as const;

export function sanitasiKueriPublik(kueri: string): string {
  return kueri
    .replace(/\b(batas[_\s]?rahasia|tabungan\s+pribadi|gaji\s+gabungan|gaji\s+pasangan|cicilan\s+lain)\b/gi, '')
    .replace(/Rp\.?\s?\d{1,3}(?:[.\s]\d{3}){2,}/gi, '')
    .replace(/(?:Rp\.?\s?)?\b\d+(?:[.,]\d+)?\s*(?:juta|jt|miliar|milyar)\b/gi, '')
    .replace(/\b\d{8,12}\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function ekstrakDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

function saringDanDeduplikasiSumber(
  daftar: Array<{ judul?: string | null; url?: string | null }>,
  maks = 5,
): SumberReferensiPasar[] {
  const sudah = new Set<string>();
  const hasil: SumberReferensiPasar[] = [];

  for (const item of daftar) {
    const url = (item.url ?? '').trim();
    if (!url.startsWith('https://')) continue;
    if (sudah.has(url)) continue;
    sudah.add(url);
    const domain = ekstrakDomain(url);
    hasil.push({
      judul: (item.judul ?? '').trim() || domain,
      url,
      domain,
    });
    if (hasil.length >= maks) break;
  }
  return hasil;
}

const POLA_KATA_INGGRIS = /\b(the|and|of|for|with|from|is|are|to|in|these|this|which|per person|sources?|prices?)\b/gi;
const POLA_KATA_INDONESIA = /\b(yang|dan|di|untuk|dengan|dari|adalah|ini|ke|atau|mulai|harga|sekitar|per orang|sampai|hingga)\b/gi;

function berbahasaInggris(teks: string): boolean {
  const jumlahKataInggris = teks.match(POLA_KATA_INGGRIS)?.length ?? 0;
  const jumlahKataIndonesia = teks.match(POLA_KATA_INDONESIA)?.length ?? 0;
  return jumlahKataInggris > jumlahKataIndonesia;
}

/** Potongan pendek di sekitar angka pertama, dikutip apa adanya supaya angkanya tidak berubah. */
function kutipanHalaman(isi: string, maksKarakter = 160): string {
  const bersih = isi
    .replace(/[\u200B-\u200F\u2060-\u2064\uFEFF\\]/g, '')
    .replace(/[#*|_`>]+|-{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const posisiAngka = Math.max(bersih.search(/Rp\s?\.?\s?\d|\d\s?%/i), 0);
  const awal = posisiAngka <= 60 ? 0 : bersih.indexOf(' ', posisiAngka - 60) + 1;
  const sisa = bersih.slice(awal);
  const terpotong = sisa.length > maksKarakter;
  const spasiTerakhir = sisa.lastIndexOf(' ', maksKarakter);
  const batasPotong = spasiTerakhir > 0 ? spasiTerakhir : maksKarakter;
  const potongan = terpotong ? sisa.slice(0, batasPotong) : sisa;
  return `${awal > 0 ? '…' : ''}${potongan}${terpotong ? '…' : ''}`;
}

/** Rumah123 melarang scraping dan pembuatan basis data properti (docs/rencana/06), jadi tidak dipakai sebagai sumber. */
const DOMAIN_DIKECUALIKAN = ['rumah123.com'];
const POLA_SITUS_DIKECUALIKAN = /\brumah123\b/i;

function domainDikecualikan(url: string): boolean {
  const domain = ekstrakDomain(url).toLowerCase();
  return DOMAIN_DIKECUALIKAN.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/** Alamat sumber Gemini berupa tautan pengalihan Google, jadi situs aslinya hanya terlihat dari judul. */
function memakaiSitusDikecualikan(hasil: ResponsGeminiGrounding): boolean {
  return (
    POLA_SITUS_DIKECUALIKAN.test(hasil.text) ||
    hasil.sumber.some((s) => domainDikecualikan(s.url) || POLA_SITUS_DIKECUALIKAN.test(s.judul))
  );
}

/** Skripsi dan jurnal sering memuat harga bertahun-tahun lalu tanpa tanggal yang jelas. */
const POLA_KARYA_ILMIAH = /\b(?:skripsi|tesis|disertasi|jurnal|prosiding|makalah|pdf free download)\b/i;
/** Angka di kalimat seperti ini adalah biaya KPR, dan mudah dikira harga rumahnya. */
const POLA_BIAYA_KPR = /\b(?:dp|uang muka|biaya akad|cicilan|angsuran)\b/i;

interface HalamanTavily {
  title?: string;
  url?: string;
  content?: string;
}

/** Menu situs yang ikut terbaca biasanya deretan kata berhuruf besar atau kata yang berulang, bukan kalimat. */
function kutipanBerantakan(kutipan: string): boolean {
  const kata = kutipan.match(/\p{L}{2,}/gu) ?? [];
  const jumlahHurufKecil = kata.filter((k) => /^\p{Ll}/u.test(k)).length;
  const adaKataBerulang = /(?<!\p{L})(\p{L}{2,}) \1(?!\p{L})/iu.test(kutipan);
  return adaKataBerulang || jumlahHurufKecil < kata.length * 0.4;
}

const PENGALI_SATUAN: Record<string, number> = {
  ribu: 1_000, rb: 1_000, juta: 1_000_000, jt: 1_000_000, miliar: 1_000_000_000,
};

function bacaNominal(angka: string, satuan: string | undefined): number | null {
  if (satuan) {
    const adalahDesimal = /^\d+[.,]\d{1,2}$/.test(angka);
    const nilai = Number(adalahDesimal ? angka.replace(',', '.') : angka.replace(/[.,]/g, ''));
    return Math.round(nilai * (PENGALI_SATUAN[satuan.toLowerCase()] ?? 1));
  }
  return /^\d{1,3}(?:[.,]\d{3})+$/.test(angka) ? Number(angka.replace(/[.,]/g, '')) : null;
}

interface KonteksPencarian {
  kueri: string;
  topik: TopikPencarianPasar;
  wilayah: string | null;
}

const JENIS_VENDOR = [
  { nama: 'gedung', pola: 'gedung|venue|aula|ballroom' },
  { nama: 'katering', pola: 'katering|catering|prasmanan' },
  { nama: 'dekorasi', pola: 'dekorasi|dekor' },
  { nama: 'dokumentasi', pola: 'dokumentasi|fotografi|foto' },
  { nama: 'rias', pola: 'rias|mua|make\\s?up' },
  { nama: 'wo', pola: 'wo|wedding organizer' },
  { nama: 'lain', pola: 'mc|seni musik|souvenir|pariwisata' },
];

function deteksiJenisVendor(teks: string): string | null {
  return JENIS_VENDOR.find((j) => new RegExp(`\\b(?:${j.pola})\\b`, 'i').test(teks))?.nama ?? null;
}

/** Satu vendor per jenis bila jenisnya tidak disebut, supaya acuan tidak hanya berisi gedung dan katering. */
function pilihAcuanVendor(daftarHarga: BarisHarga[], kueri: string): BarisHarga[] {
  const jenisDicari = deteksiJenisVendor(kueri);
  const sesuaiJenis = daftarHarga.filter((h) => h.kategori === jenisDicari);
  if (sesuaiJenis.length > 0) return sesuaiJenis.slice(0, 5);
  return daftarHarga.filter((h, urutan) => daftarHarga.findIndex((x) => x.kategori === h.kategori) === urutan);
}

function tulisRentangRupiah(hargaMin: number, hargaMaks: number): string {
  return hargaMin === hargaMaks ? formatRupiah(hargaMin) : `${formatRupiah(hargaMin)}–${formatRupiah(hargaMaks)}`;
}

const POLA_HARGA = 'Rp\\s?\\.?\\s?(\\d(?:[\\d.,]*\\d)?)(?:\\s?(ribu|rb|juta|jt|miliar)\\b)?';
/** Label tepat sebelum harga di halaman daftar vendor, misalnya "Gedung Kab. Bogor Rp12.500.000". */
const POLA_LABEL_HARGA = new RegExp(
  `\\b(${JENIS_VENDOR.map((j) => j.pola).join('|')})\\W+(?:di\\s+)?((?:kab\\.|kabupaten|kota)\\s+\\p{L}+(?:\\s+\\p{L}+)?)\\W*$`,
  'iu',
);
const POLA_HARGA_SETELAH_DISKON = new RegExp(`^\\s*\\d{1,2}\\s?%\\s*${POLA_HARGA}`, 'i');

function wilayahSama(wilayahHalaman: string, wilayahDicari: string | null): boolean {
  if (!wilayahDicari) return true;
  const rapikan = (teks: string) => teks.toLowerCase().replace(/^kabupaten\s/, 'kab. ').replace(/^dki\s/, '').replace(/\s+/g, ' ');
  const dicari = rapikan(wilayahDicari);
  const menyebutKotaAtauKabupaten = /^(kota|kab\.)\s/.test(dicari);
  return menyebutKotaAtauKabupaten ? rapikan(wilayahHalaman) === dicari : rapikan(wilayahHalaman).includes(dicari);
}

interface HargaHalaman {
  nominal: number;
  label: { jenis: string | null; wilayah: string } | null;
}

function bacaHargaHalaman(isi: string): HargaHalaman[] {
  const panjangIsi = isi.trimEnd().length;
  return [...isi.matchAll(new RegExp(POLA_HARGA, 'gi'))].flatMap((cocok): HargaHalaman[] => {
    const akhir = cocok.index + cocok[0].length;
    const sebelumnya = isi.slice(Math.max(cocok.index - 60, 0), cocok.index);
    const bukanHargaJual =
      /\b(hemat|diskon|potongan|cashback|dp|uang muka|biaya akad|cicilan|angsuran)\W*(?:mulai\s+(?:dari\s+)?)?$/i.test(
        sebelumnya,
      ) || /^\s*(?:\/|per)\s*(?:m2|m²|meter|bulan|bln)/i.test(isi.slice(akhir));
    const mungkinTerpotong = akhir >= panjangIsi;
    const nominal = bacaNominal(cocok[1] ?? '', cocok[2]);
    if (nominal === null || bukanHargaJual || mungkinTerpotong) return [];

    const label = sebelumnya.match(POLA_LABEL_HARGA);
    if (!label) return [{ nominal, label: null }];

    const diskon = isi.slice(akhir).match(POLA_HARGA_SETELAH_DISKON);
    const diskonUtuh = diskon !== null && akhir + diskon[0].length < panjangIsi;
    const hargaDibayar = diskonUtuh ? bacaNominal(diskon[1] ?? '', diskon[2]) : null;
    return [
      {
        nominal: hargaDibayar ?? nominal,
        label: { jenis: deteksiJenisVendor(label[1] ?? ''), wilayah: label[2] ?? '' },
      },
    ];
  });
}

/**
 * Rentang harga di halaman, tanpa memasangkannya ke nama tempat karena susunan teksnya tidak bisa dipastikan.
 * Bila halaman menulis jenis vendor dan kota di depan harga, hanya harga yang sesuai pencarian yang dipakai.
 */
function rentangHargaHalaman(isi: string, konteks: KonteksPencarian): string {
  const semuaHarga = bacaHargaHalaman(isi);
  const halamanBerlabel = semuaHarga.some((h) => h.label);
  const jenisDicari = deteksiJenisVendor(konteks.kueri);
  const daftarHarga = semuaHarga
    .filter(
      ({ label }) =>
        !halamanBerlabel ||
        (label !== null && label.jenis === jenisDicari && wilayahSama(label.wilayah, konteks.wilayah)),
    )
    .map((h) => h.nominal);
  if (daftarHarga.length === 0) return '';

  const termurah = Math.min(...daftarHarga);
  const termahal = Math.max(...daftarHarga);
  // Selisih sebesar ini biasanya campuran harga per orang dan harga per paket
  const satuanTercampur = termahal > termurah * 10;
  if (satuanTercampur) return '';
  const rentang =
    termurah === termahal ? formatRupiah(termurah) : `${formatRupiah(termurah)} sampai ${formatRupiah(termahal)}`;
  const keterangan = halamanBerlabel
    ? ` ${jenisDicari}${konteks.wilayah ? ` di ${konteks.wilayah}` : ''} yang`
    : ' yang';
  return `harga${keterangan} tertulis di halaman ${rentang}`;
}

const OFFSET_WIB_MS = 7 * 60 * 60 * 1000;

const NAMA_BULAN = [
  'januari', 'februari', 'maret', 'april', 'mei', 'juni',
  'juli', 'agustus', 'september', 'oktober', 'november', 'desember',
];

const PETA_BULAN: Record<string, number> = {
  januari: 0, jan: 0, january: 0,
  februari: 1, feb: 1, february: 1,
  maret: 2, mar: 2, march: 2,
  april: 3, apr: 3,
  mei: 4, may: 4,
  juni: 5, jun: 5, june: 5,
  juli: 6, jul: 6, july: 6,
  agustus: 7, agu: 7, agt: 7, aug: 7, august: 7,
  september: 8, sep: 8, sept: 8,
  oktober: 9, okt: 9, oct: 9, october: 9,
  november: 10, nov: 10, nop: 10,
  desember: 11, des: 11, dec: 11, december: 11,
};

const POLA_NAMA_BULAN = Object.keys(PETA_BULAN)
  .sort((a, b) => b.length - a.length)
  .join('|');

const POLA_TANGGAL_BERAKHIR = new RegExp(
  `(?:hingga|sampai|s\\.?/?d\\.?|berakhir|until|through)\\s+(?:dengan\\s+|pada\\s+)?(\\d{1,2})\\s+(${POLA_NAMA_BULAN})[.,]?\\s+(20\\d{2})`,
  'gi',
);
const POLA_TANGGAL_BERAKHIR_ANGKA =
  /(?:hingga|sampai|s\.?\/?d\.?|berakhir|until|through)\s+(?:dengan\s+|pada\s+)?(\d{1,2})[/-](\d{1,2})[/-](20\d{2})/gi;

function tanggalWib(sekarang = new Date()): string {
  return new Date(sekarang.getTime() + OFFSET_WIB_MS).toISOString().slice(0, 10);
}

function labelBulanTahunWib(sekarang = new Date()): string {
  const wib = new Date(sekarang.getTime() + OFFSET_WIB_MS);
  const bulan = NAMA_BULAN[wib.getUTCMonth()] ?? 'januari';
  return `${bulan.charAt(0).toUpperCase()}${bulan.slice(1)} ${wib.getUTCFullYear()}`;
}

function promoSudahBerakhir(teks: string, sekarang: Date): boolean {
  const batasAkhir: number[] = [];
  for (const [, hariStr, bulanStr, tahunStr] of teks.matchAll(POLA_TANGGAL_BERAKHIR)) {
    const bulanIdx = PETA_BULAN[(bulanStr ?? '').toLowerCase()];
    const hari = Number(hariStr);
    const tahun = Number(tahunStr);
    if (bulanIdx !== undefined && hari >= 1 && hari <= 31) {
      batasAkhir.push(Date.UTC(tahun, bulanIdx, hari + 1) - OFFSET_WIB_MS);
    }
  }
  for (const [, hariStr, bulanStr, tahunStr] of teks.matchAll(POLA_TANGGAL_BERAKHIR_ANGKA)) {
    const hari = Number(hariStr);
    const bulanIdx = Number(bulanStr) - 1;
    const tahun = Number(tahunStr);
    if (bulanIdx >= 0 && bulanIdx <= 11 && hari >= 1 && hari <= 31) {
      batasAkhir.push(Date.UTC(tahun, bulanIdx, hari + 1) - OFFSET_WIB_MS);
    }
  }
  return batasAkhir.length > 0 && Math.max(...batasAkhir) <= sekarang.getTime();
}

/** Tahun lalu masih dianggap baru sampai akhir Maret (WIB), supaya hasil pencarian tidak kosong setiap awal tahun. */
function hanyaMenyebutTahunLampau(teks: string, sekarang: Date): boolean {
  const daftarTahun = (teks.match(/\b20[12]\d\b/g) ?? []).map(Number);
  const wib = new Date(sekarang.getTime() + OFFSET_WIB_MS);
  const masihMasaTenggang = wib.getUTCMonth() < 3;
  const tahunTerlama = wib.getUTCFullYear() - (masihMasaTenggang ? 1 : 0);
  return daftarTahun.length > 0 && Math.max(...daftarTahun) < tahunTerlama;
}

function teksUsang(teks: string, sekarang: Date): boolean {
  return hanyaMenyebutTahunLampau(teks, sekarang) || promoSudahBerakhir(teks, sekarang);
}

/** Tahun terbit di alamat artikel, misalnya /2022/07/, /20220716/, atau -juli-2022. */
const POLA_TAHUN_DI_ALAMAT =
  /(?<![\da-z])(20[12]\d)(?:(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))?(?![\da-z])/gi;

/** Judul yang menyebut tahun baru lebih dipercaya, karena halaman lama sering diperbarui tanpa mengganti alamatnya. */
function artikelUsang(judul: string, url: string, sekarang: Date): boolean {
  if (teksUsang(judul, sekarang)) return true;
  const judulMenyebutTahun = /\b20[12]\d\b/.test(judul);
  if (judulMenyebutTahun || !URL.canParse(url)) return false;
  const tahunAlamat = [...new URL(url).pathname.matchAll(POLA_TAHUN_DI_ALAMAT)].map((cocok) => cocok[1]);
  return hanyaMenyebutTahunLampau(tahunAlamat.join(' '), sekarang);
}

const PEMBUKA_HASIL_INTERNET = 'Ini yang ditemukan di internet:';

/**
 * Ringkasan Tavily dipakai bila berbahasa Indonesia dan tidak bersumber dari artikel usang. Selain itu, ringkasan disusun
 * dari judul dan kutipan halaman yang masih baru, dan hanya halaman itu yang dicantumkan sebagai sumber.
 */
function susunHasilTavily(
  jawaban: string,
  halaman: HalamanTavily[],
  konteks: KonteksPencarian,
): ResponsTavily {
  const sekarang = new Date();
  const adaArtikelUsang = halaman.some((h) => artikelUsang(h.title ?? '', h.url ?? '', sekarang));
  const jawabanLayak =
    jawaban !== '' && !berbahasaInggris(jawaban) && !teksUsang(jawaban, sekarang) && !adaArtikelUsang;
  if (jawabanLayak) {
    return {
      answer: jawaban,
      sumber: saringDanDeduplikasiSumber(halaman.map((h) => ({ judul: h.title, url: h.url }))),
    };
  }

  const judulTerpakai = new Set<string>();
  const halamanLayak = halaman
    .filter((h) => (h.url ?? '').startsWith('https://'))
    .map((h) => ({
      url: h.url ?? '',
      judul: (h.title ?? '').replace(/\s+/g, ' ').trim() || ekstrakDomain(h.url ?? ''),
      isi: h.content ?? '',
      kutipan: kutipanHalaman(h.content ?? ''),
    }))
    .filter((h) => {
      const bungaLama = konteks.topik === 'bunga_kpr' && hanyaMenyebutTahunLampau(h.kutipan, sekarang);
      return (
        !artikelUsang(h.judul, h.url, sekarang) &&
        !promoSudahBerakhir(h.kutipan, sekarang) &&
        !bungaLama &&
        !POLA_KARYA_ILMIAH.test(h.judul)
      );
    })
    .filter((h) => {
      const kunciJudul = h.judul.toLowerCase();
      if (judulTerpakai.has(kunciJudul)) return false;
      judulTerpakai.add(kunciJudul);
      return true;
    });
  if (halamanLayak.length === 0) return { answer: '', sumber: [] };

  const daftarTampil = halamanLayak.slice(0, 3).map((h) => {
    const biayaDikiraHarga = konteks.topik === 'rumah' && POLA_BIAYA_KPR.test(h.kutipan);
    const kutipanLayak = !berbahasaInggris(h.kutipan) && !kutipanBerantakan(h.kutipan) && !biayaDikiraHarga;
    const hargaHalaman = konteks.topik === 'bunga_kpr' ? '' : rentangHargaHalaman(h.isi, konteks);
    return { judul: h.judul, kutipan: kutipanLayak ? h.kutipan : hargaHalaman };
  });
  const adaKutipan = daftarTampil.some((h) => h.kutipan);
  return {
    answer: [
      PEMBUKA_HASIL_INTERNET,
      ...daftarTampil.map((h) => (h.kutipan ? `- ${h.judul}: ${h.kutipan}` : `- ${h.judul}`)),
      adaKutipan
        ? 'Angka ini belum tentu tepat dan bisa berubah. Tanyakan dulu ke vendor, penjual rumah, atau bank sebelum memutuskan.'
        : 'Buka halamannya untuk melihat harga dan rinciannya.',
    ].join('\n'),
    sumber: saringDanDeduplikasiSumber(halamanLayak),
  };
}

/** Untuk bunga KPR, angka dari situs resmi bank tampil dulu dan hasil internet hanya menjadi tambahan. */
function dahulukanBankResmi(hasil: HasilPencarianPasarLive): HasilPencarianPasarLive {
  if (hasil.topik !== 'bunga_kpr') return hasil;
  const acuan = susunAcuanBungaKpr(hasil.kueri, hasil.diambil_pada, true);
  const teksInternet = hasil.ringkasan.replace(PEMBUKA_HASIL_INTERNET, '').trim();
  return {
    ...hasil,
    ringkasan: [
      ...acuan.kalimat,
      'Tambahan dari internet, angkanya bisa berbeda dengan situs bank:',
      teksInternet,
    ].join('\n'),
    sumber: saringDanDeduplikasiSumber([...acuan.sumber, ...hasil.sumber], acuan.sumber.length + hasil.sumber.length),
  };
}

function deteksiTopikDariKueri(kueri: string, topikBawaan?: TopikPencarianPasar): TopikPencarianPasar {
  if (topikBawaan && topikBawaan !== 'umum') return topikBawaan;
  const teks = kueri.toLowerCase();
  if (/(bunga|promo\s+kpr|flpp|floating|fixed)/.test(teks) || menyebutBankKpr(teks)) {
    return 'bunga_kpr';
  }
  if (/(katering|catering|gedung|venue|dekorasi|wo|wedding|pernikahan|rias|dokumentasi)/.test(teks)) {
    return 'vendor_pesta';
  }
  if (/(rumah|cluster|kpr|apartemen|tipe\s+\d{2}\/|second|indent|subsidi)/.test(teks)) {
    return 'rumah';
  }
  return 'umum';
}

function deteksiWilayahJabodetabek(teks: string): string | null {
  const rendah = teks.toLowerCase().replace(/\bkab(?:upaten)?\.?\s+/g, 'kab. ');
  return (
    // Nama lengkap didahulukan, karena "Kota Bogor" dan "Kab. Bogor" adalah wilayah yang berbeda
    KATA_WILAYAH_JABODETABEK.find((w) => rendah.includes(w.toLowerCase())) ??
    KATA_WILAYAH_JABODETABEK.find((w) =>
      rendah.includes(w.toLowerCase().replace(/^(kota|kab\.)\s+/i, '')),
    ) ?? null
  );
}

interface ResponsGeminiGrounding {
  text: string;
  sumber: SumberReferensiPasar[];
}

interface ResponsTavily {
  answer: string;
  sumber: SumberReferensiPasar[];
}

export interface OpsiPencariPasar {
  aktifkanLive?: boolean;
  pengujiGeminiSearch?: (prompt: string) => Promise<ResponsGeminiGrounding>;
  pengujiTavily?: (kueri: string) => Promise<ResponsTavily>;
}

/**
 * Layanan Pencarian Referensi Pasar Hybrid (3 tingkat, read-only, tanpa scraping HTML):
 * Tier 1: Gemini Google Search Grounding (URL & kutipan resmi langsung dari Google Search)
 * Tier 2: Tavily Search API (opsional bila TAVILY_API_KEY diisi)
 * Tier 3: Fallback Lokal Terkurasi (katalog rumah + harga vendor + acuan bunga KPR 2026)
 */
export class PencariPasarLive implements AntarmukaPencariPasar {
  private readonly aktifkanLive: boolean;
  private readonly pengujiGeminiSearch?: (
    prompt: string,
  ) => Promise<ResponsGeminiGrounding>;
  private readonly pengujiTavily?: (kueri: string) => Promise<ResponsTavily>;

  constructor(opsi: OpsiPencariPasar = {}) {
    this.aktifkanLive = opsi.aktifkanLive ?? process.env.VITEST !== 'true';
    this.pengujiGeminiSearch = opsi.pengujiGeminiSearch;
    this.pengujiTavily = opsi.pengujiTavily;
  }

  private async panggilGeminiSearch(
    prompt: string,
  ): Promise<ResponsGeminiGrounding> {
    if (this.pengujiGeminiSearch) {
      return this.pengujiGeminiSearch(prompt);
    }
    const env = bacaEnv();
    if (!env.googleApiKey) {
      throw new Error('GOOGLE_API_KEY belum diisi untuk Google Search Grounding.');
    }
    const ai = new GoogleGenAI({ apiKey: env.googleApiKey });
    const respons = await denganBatasWaktu(
      ai.models.generateContent({
        model: env.modelPencarian,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      }),
      batasWaktuPanggilan(12_000, 'Gemini Search Grounding'),
      'Gemini Search Grounding',
    );

    const teks = (respons.text ?? '').trim();
    const kandidat = respons.candidates?.[0];
    const chunks = kandidat?.groundingMetadata?.groundingChunks ?? [];
    const sumber = saringDanDeduplikasiSumber(
      chunks.map((c) => ({
        judul: c.web?.title,
        url: c.web?.uri,
      })),
      chunks.length,
    );

    if (!teks) {
      throw new Error('Gemini Search Grounding mengembalikan jawaban kosong.');
    }
    return { text: teks, sumber };
  }

  private async panggilTavily(kueri: string, konteks: KonteksPencarian): Promise<ResponsTavily> {
    if (this.pengujiTavily) {
      return this.pengujiTavily(kueri);
    }
    const env = bacaEnv();
    if (!env.tavilyApiKey) {
      throw new Error('TAVILY_API_KEY belum diisi.');
    }
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: env.tavilyApiKey,
        query: kueri,
        search_depth: 'basic',
        include_answer: true,
        max_results: 5,
        exclude_domains: DOMAIN_DIKECUALIKAN,
      }),
      signal: AbortSignal.timeout(batasWaktuPanggilan(10_000, 'Tavily Search')),
    });

    if (!res.ok) {
      throw new Error(`Tavily Search mengembalikan status ${res.status}.`);
    }

    const json = (await res.json()) as {
      answer?: string;
      results?: HalamanTavily[];
    };
    const jawabanMentah = (json.answer ?? '').trim();
    const jawaban = POLA_SITUS_DIKECUALIKAN.test(jawabanMentah) ? '' : jawabanMentah;
    const halaman = (json.results ?? []).filter((h) => !domainDikecualikan(h.url ?? ''));
    const hasil = susunHasilTavily(jawaban, halaman, konteks);
    if (!hasil.answer) {
      throw new Error('Tavily Search tidak mengembalikan ringkasan yang layak ditampilkan.');
    }
    return hasil;
  }

  private bangunFallbackLokal(
    kueriBersih: string,
    topik: TopikPencarianPasar,
    wilayah: string | null,
    tanggal: string,
  ): HasilPencarianPasarLive {
    const teks = kueriBersih.toLowerCase();
    const kandidatSumber: Array<{ judul: string; url: string }> = [];
    const kalimat: string[] = [];

    if (topik === 'bunga_kpr') {
      const acuan = susunAcuanBungaKpr(teks, tanggal);
      kalimat.push(...acuan.kalimat);
      kandidatSumber.push(...acuan.sumber);
    } else if (topik === 'vendor_pesta') {
      const semuaHarga = bacaCsvHarga().filter((h) => h.kategori !== 'lain');
      const wilayahCocok = deteksiWilayahJabodetabek(wilayah ?? kueriBersih);
      const terfilter = wilayahCocok
        ? semuaHarga.filter(
            (h) => h.kota_kab.toLowerCase() === wilayahCocok.toLowerCase(),
          )
        : semuaHarga;
      const jenisDicari = deteksiJenisVendor(teks);
      const jenisAdaDiDaerahLain = semuaHarga.some((h) => h.kategori === jenisDicari);
      const jenisAdaDiWilayah = terfilter.some((h) => h.kategori === jenisDicari);
      const jenisBelumAdaDiWilayah = jenisAdaDiDaerahLain && !jenisAdaDiWilayah;
      const pakaiDataWilayah = terfilter.length > 0 && !jenisBelumAdaDiWilayah;
      const sampel = pilihAcuanVendor(pakaiDataWilayah ? terfilter : semuaHarga, teks);

      if (wilayah && !wilayahCocok) {
        kalimat.push(
          `Pencarian live untuk wilayah "${wilayah}" sedang tidak aktif, sehingga sistem menampilkan kisaran acuan vendor pernikahan Jabodetabek terkurasi sebagai pembanding awal:`,
        );
      } else {
        kalimat.push(
          `Kisaran acuan vendor pernikahan${wilayahCocok && pakaiDataWilayah ? ` di ${wilayahCocok}` : ' Jabodetabek'} dari dataset terkurasi:`,
        );
      }
      if (wilayahCocok && jenisBelumAdaDiWilayah) {
        kalimat.push(`Belum ada acuan ${jenisDicari} untuk ${wilayahCocok}. Harga di bawah ini dari daerah lain, jadi hanya untuk gambaran.`);
      }
      if (sampel.some((s) => s.status === 'terverifikasi')) {
        kalimat.push('Harga diambil dari halaman yang ditautkan dan bisa berubah. Tanyakan lagi ke vendornya. Sejalan tidak bekerja sama dengan vendor ini.');
      }
      if (sampel.some((s) => s.status !== 'terverifikasi')) {
        kalimat.push('Nama bertanda (Contoh) bukan vendor sungguhan dan harganya perkiraan.');
      }
      for (const s of sampel) {
        kalimat.push(
          `- ${s.nama_item} (${s.kategori}, ${s.kota_kab}): ${tulisRentangRupiah(s.harga_min, s.harga_maks)} ${s.satuan.replaceAll('_', ' ')}. ${s.catatan}.`,
        );
        kandidatSumber.push({
          judul: judulSumberHarga(s),
          url: s.sumber_url,
        });
      }
    } else {
      const semuaRumah = bacaKatalogRumah();
      const wilayahCocok = deteksiWilayahJabodetabek(wilayah ?? kueriBersih);
      const kondisiCocok = teks.includes('second') || teks.includes('bekas')
        ? 'rumah_second'
        : teks.includes('indent')
          ? 'indent'
          : teks.includes('jadi')
            ? 'rumah_jadi'
            : undefined;
      const terfilter = semuaRumah.filter((r) => {
        if (wilayahCocok && r.kota_kab.toLowerCase() !== wilayahCocok.toLowerCase()) {
          return false;
        }
        if (kondisiCocok && r.kondisi !== kondisiCocok) return false;
        return true;
      });
      const sampel = (terfilter.length > 0 ? terfilter : semuaRumah).slice(0, 4);

      if (wilayah && !wilayahCocok) {
        kalimat.push(
          `Wilayah "${wilayah}" berada di luar katalog terkurasi Jabodetabek dan pencarian web live sedang tidak aktif. Sebagai pembanding awal, berikut acuan katalog terkurasi Jabodetabek (verifikasi harga wilayah tujuan langsung ke portal resmi):`,
        );
      } else {
        kalimat.push(
          `Berikut referensi harga rumah${wilayahCocok ? ` di ${wilayahCocok}` : ' Jabodetabek'} dari katalog terkurasi Sejalan:`,
        );
      }
      for (const r of sampel) {
        kalimat.push(
          `- Tipe ${r.tipe_rumah} (${r.kota_kab}, ${r.kondisi.replaceAll('_', ' ')}): ${formatRupiah(r.harga_min)}–${formatRupiah(r.harga_maks)}.`,
        );
        kandidatSumber.push({
          judul: judulSumberRumah(r),
          url: r.sumber_url,
        });
      }
      kandidatSumber.push({
        judul: 'SiKumbang BP Tapera (Rumah Subsidi FLPP)',
        url: 'https://sikumbang.tapera.go.id/',
      });
    }

    return {
      kueri: kueriBersih,
      topik,
      wilayah: wilayah ?? deteksiWilayahJabodetabek(kueriBersih),
      ringkasan: kalimat.join('\n'),
      sumber: saringDanDeduplikasiSumber(kandidatSumber, topik === 'rumah' ? 5 : kandidatSumber.length),
      sumber_mesin: 'katalog_terkurasi_lokal',
      mode_cadangan: true,
      diambil_pada: tanggal,
      catatan_verifikasi:
        'Angka adalah referensi awal terkurasi (bukan penawaran mengikat). Masukkan angka pilihan ke mesin hitung Sejalan untuk simulasi presisi.',
    };
  }

  async cari(input: {
    kueri: string;
    topik?: TopikPencarianPasar;
    wilayah?: string;
    hanyaKatalogLokal?: boolean;
  }): Promise<HasilPencarianPasarLive> {
    const sekarang = new Date();
    const tanggal = tanggalWib(sekarang);
    const bulanTahunAktif = labelBulanTahunWib(sekarang);
    const kueriBersih = sanitasiKueriPublik(input.kueri);
    const topik = deteksiTopikDariKueri(kueriBersih, input.topik);
    const wilayah = input.wilayah?.trim() || deteksiWilayahJabodetabek(kueriBersih);

    if (kueriBersih.length < 3) {
      return this.bangunFallbackLokal(input.kueri.trim(), topik, wilayah, tanggal);
    }

    const promptGrounding = `Kamu adalah peneliti pasar properti dan pernikahan Indonesia untuk aplikasi Sejalan.
Tanggal hari ini: ${tanggal} (${bulanTahunAktif}, WIB). Prioritaskan informasi terbaru (${bulanTahunAktif}).
Kueri pengguna: "${kueriBersih}"${wilayah ? `\nWilayah fokus: ${wilayah}` : ''}\nTopik: ${topik}.

ATURAN MUTLAK:
1. Cari menggunakan Google Search dan rangkum HANYA kisaran harga/suku bunga yang benar-benar muncul di hasil pencarian.
2. JANGAN mengarang angka atau promo bank yang tidak ada di hasil pencarian.
3. Jawab dengan teks biasa yang pendek (maksimal 4–5 kalimat atau poin strip \`-\`) dalam bahasa Indonesia sederhana. JANGAN pakai judul Markdown (#), tabel (|---|), bold (**), atau emoji.
4. Akhiri dengan catatan singkat bahwa angka ini adalah referensi awal untuk disimulasikan kembali di Sejalan.
5. JANGAN memakai atau menyebut ${DOMAIN_DIKECUALIKAN.join(', ')}. Tambahkan ${DOMAIN_DIKECUALIKAN.map((d) => `-site:${d}`).join(' ')} di setiap pencarian.`;

    if (this.aktifkanLive && !input.hanyaKatalogLokal) {
      // Tier 1: Gemini Google Search Grounding
      try {
        const hasilGemini = await this.panggilGeminiSearch(promptGrounding);
        if (memakaiSitusDikecualikan(hasilGemini)) {
          throw new Error('Jawaban Gemini memakai situs yang dikecualikan.');
        }
        if (topik === 'bunga_kpr' && teksUsang(hasilGemini.text, new Date())) {
          throw new Error('Jawaban Gemini memakai bunga KPR yang sudah lama.');
        }
        return dahulukanBankResmi({
          kueri: kueriBersih,
          topik,
          wilayah,
          ringkasan: hasilGemini.text,
          sumber: hasilGemini.sumber.slice(0, 5),
          sumber_mesin: 'gemini_google_search',
          mode_cadangan: false,
          diambil_pada: tanggal,
          catatan_verifikasi:
            'Diambil langsung melalui Google Search Grounding (read-only). Pastikan memverifikasi penawaran resmi ke bank/vendor sebelum akad.',
        });
      } catch {
        // lanjut ke Tier 2
      }

      // Tier 2: Tavily Search API (opsional)
      try {
        const kueriTavily = wilayah ? `${kueriBersih} ${wilayah} Indonesia` : `${kueriBersih} Indonesia`;
        const hasilTavily = await this.panggilTavily(kueriTavily, { kueri: kueriBersih, topik, wilayah });
        return dahulukanBankResmi({
          kueri: kueriBersih,
          topik,
          wilayah,
          ringkasan: hasilTavily.answer,
          sumber: hasilTavily.sumber,
          sumber_mesin: 'tavily_search',
          mode_cadangan: false,
          diambil_pada: tanggal,
          catatan_verifikasi:
            'Diambil melalui pencarian web Tavily (read-only). Pastikan memverifikasi penawaran resmi ke bank/vendor sebelum akad.',
        });
      } catch {
        // lanjut ke Tier 3
      }
    }

    // Tier 3: Fallback Lokal Terkurasi
    return this.bangunFallbackLokal(kueriBersih, topik, wilayah, tanggal);
  }
}
