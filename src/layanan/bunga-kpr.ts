export interface AcuanBungaKpr {
  bank: string;
  jenis: string;
  /** Nama bank seperti yang biasa ditulis pengguna. */
  pola: string;
  ringkasan: string;
  /** Hari terakhir bunga ini berlaku (YYYY-MM-DD), atau null bila bank tidak menuliskannya. */
  berlaku_sampai: string | null;
  /** Situs bank menolak dibuka otomatis, jadi angkanya dari kutipan halaman resmi di mesin pencari. */
  belum_dibuka_langsung?: boolean;
  url: string;
}

export const TANGGAL_CEK_BUNGA_KPR = '2026-12-25';

/**
 * Bunga KPR yang ditulis bank di situs resminya. Tampil lebih dulu daripada hasil pencarian internet.
 * Bunga setelah masa tetap hanya dicantumkan bila bank menuliskannya.
 */
export const ACUAN_BUNGA_KPR_2026: readonly AcuanBungaKpr[] = [
  {
    bank: 'BP Tapera (FLPP Subsidi)',
    jenis: 'KPR Subsidi',
    pola: 'tapera|flpp|subsidi',
    ringkasan:
      'Bunga tetap 5% p.a. hingga 40 tahun, DP mulai 1%, batas harga Jabodetabek Rp185.000.000 (Kepmen PKP No. 1722/KPTS/M/2026).',
    berlaku_sampai: null,
    url: 'https://www.tapera.go.id/kpr-flpp/',
  },
  {
    bank: 'BCA',
    jenis: 'KPR Komersial',
    pola: 'bca',
    ringkasan: 'Bunga tetap 1 tahun mulai 2,81%, 3 tahun mulai 4,81%, 5 tahun mulai 5,81%. Setelah itu mengikuti pasar, saat dicek 11%.',
    berlaku_sampai: '2026-12-31',
    url: 'https://rumahsaya.bca.co.id/id/info-kpr/Sukubunga-kpr',
  },
  {
    bank: 'Bank Mandiri',
    jenis: 'KPR Komersial',
    pola: 'mandiri',
    ringkasan: 'Bunga tetap 1 tahun mulai 2,70%, 3 tahun 2,76%–9,75%, 5 tahun mulai 3,50%, tergantung kategori nasabah.',
    berlaku_sampai: '2026-12-31',
    url: 'https://www.bankmandiri.co.id/kpr-bunga-spesial',
  },
  {
    bank: 'BRI',
    jenis: 'KPR Komersial',
    pola: 'bri',
    ringkasan: 'Promo pameran perumahan: bunga tetap 1 tahun 1,31%, 3 tahun 3,00%–4,55%, 5 tahun 3,15%–6,85%.',
    berlaku_sampai: '2026-12-05',
    url: 'https://bri.co.id/web/guest/id/promo-detail/2677',
  },
  {
    bank: 'BTN',
    jenis: 'KPR Komersial & Subsidi',
    pola: 'btn',
    ringkasan:
      'Bunga tetap 1 tahun 3,85%, 3 tahun 5,45%, 5 tahun 7,55%. Pinjaman minimal Rp500 juta: 1 tahun 2,95%, 3 tahun 3,99%.',
    berlaku_sampai: null,
    url: 'https://www.btn.co.id/id/Individual/Kredit-Konsumer/Produk-Kredit/KPR-BTN-Platinum',
  },
  {
    bank: 'BNI',
    jenis: 'KPR Komersial',
    pola: 'bni',
    ringkasan:
      'Bunga tetap 1 tahun 3,75%–4,00%, 3 tahun mulai 3,50% (cicilan minimal 10 tahun), 5 tahun mulai 4,75% (cicilan minimal 15 tahun).',
    berlaku_sampai: '2026-09-30',
    url: 'https://www.bni.co.id/id-id/individu/pinjaman/bni-griya',
  },
  {
    bank: 'CIMB Niaga',
    jenis: 'KPR Komersial',
    pola: 'cimb|niaga',
    ringkasan: 'Bunga tetap 3 tahun 4,25% (rumah baru) atau 5,00% (rumah bekas), 5 tahun 5,25% atau 5,50%, 10 tahun 6,25% atau 6,75%.',
    berlaku_sampai: '2027-01-31',
    url: 'https://www.cimbniaga.co.id/id/personal/kpr/rate-kpr',
  },
  {
    bank: 'Danamon',
    jenis: 'KPR Komersial',
    pola: 'danamon',
    ringkasan: 'Bunga tetap 3 atau 5 tahun 3,75% (rumah baru dari pengembang rekanan) atau 4,75% (rumah bekas).',
    berlaku_sampai: '2026-12-31',
    belum_dibuka_langsung: true,
    url: 'https://www.danamon.co.id/id/Personal/Promo/Penawaran-Khusus/Promo-KPR/Promo-Spesial-Bunga-Ringan',
  },
  {
    bank: 'Maybank',
    jenis: 'KPR Komersial',
    pola: 'maybank',
    ringkasan: 'Bunga tetap 3 tahun 5,00% (rumah baru) atau 5,50% (rumah bekas), 5 tahun 5,25% atau 5,75%.',
    berlaku_sampai: null,
    belum_dibuka_langsung: true,
    url: 'https://www.maybank.co.id/id/loans/Mortgage/funnel',
  },
  {
    bank: 'Panin Bank',
    jenis: 'KPR Komersial',
    pola: 'panin',
    ringkasan: 'Bunga bertahap: tahun pertama 6,75% (rumah baru) atau 7,75% (rumah bekas), tahun ke-2 dan ke-3 7,75% atau 8,75%, lalu naik lagi.',
    berlaku_sampai: null,
    belum_dibuka_langsung: true,
    url: 'https://www.panin.co.id/id/KPRPanin',
  },
  {
    bank: 'Permata Bank',
    jenis: 'KPR Komersial',
    pola: 'permata ?bank|bank permata|(?:kpr|bunga) permata|permata ?kpr',
    ringkasan: 'Bunga tetap 3 tahun mulai 4,25%. Setelah itu bunga penjaminan LPS ditambah mulai 6,75%.',
    berlaku_sampai: null,
    belum_dibuka_langsung: true,
    url: 'https://www.permatabank.com/sites/default/files/2026-10/RIPLAY%20Umum%20KPR%20Keluarga%20ID_Ver.05.08.2026.pdf',
  },
  {
    bank: 'UOB Indonesia',
    jenis: 'KPR Komersial',
    pola: 'uob',
    ringkasan: 'Bunga tetap 3 tahun 4,99% (rumah baru) atau 5,25% (rumah bekas), 5 tahun 6,50% atau 6,75%.',
    berlaku_sampai: null,
    belum_dibuka_langsung: true,
    url: 'https://www.uob.co.id/personal/loan/home-loan/calculator.page',
  },
];

/** Bank yang dikenali, tetapi angka umumnya yang masih berlaku tidak ditemukan di situs resminya. */
const BANK_TANPA_CATATAN = [
  { bank: 'BSI', pola: 'bsi|bank syariah indonesia' },
  { bank: 'OCBC', pola: 'ocbc' },
  { bank: 'bank bjb', pola: 'bjb' },
] as const;

const menyebut = (pola: string, teks: string) => new RegExp(`\\b(?:${pola})\\b`, 'i').test(teks);

const POLA_SEMUA_BANK = [...ACUAN_BUNGA_KPR_2026, ...BANK_TANPA_CATATAN]
  .map((b) => b.pola)
  .filter((pola) => !pola.includes('subsidi'))
  .join('|');

export function menyebutBankKpr(teks: string): boolean {
  return menyebut(POLA_SEMUA_BANK, teks);
}

function tulisTanggal(tanggal: string): string {
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${tanggal}T00:00:00Z`));
}

function tulisMasaBerlaku(berlakuSampai: string | null, hariIni: string): string {
  if (berlakuSampai === null) return '';
  const sudahLewat = berlakuSampai < hariIni;
  if (!sudahLewat) return ` Berlaku sampai ${tulisTanggal(berlakuSampai)}.`;
  const tahunIni = hariIni.slice(0, 4);
  const tahunBerlaku = berlakuSampai.slice(0, 4);
  const saranCek =
    tahunIni > tahunBerlaku
      ? `cek pembaruan ${tahunIni} di situs resmi bank`
      : 'cek angka terbarunya di situs resmi bank';
  return ` Masa berlakunya sudah lewat (${tulisTanggal(berlakuSampai)}); gunakan hanya sebagai acuan awal dan ${saranCek}.`;
}

function tulisBarisBank(acuan: AcuanBungaKpr, hariIni: string): string {
  const catatanSumber = acuan.belum_dibuka_langsung
    ? ' Angka ini dari kutipan mesin pencari, jadi cek lagi di situs banknya.'
    : '';
  return `- ${acuan.bank} (${acuan.jenis}): ${acuan.ringkasan}${tulisMasaBerlaku(acuan.berlaku_sampai, hariIni)}${catatanSumber}`;
}

/**
 * Menampilkan bank yang disebut pengguna, atau semua bank bila tidak ada yang disebut.
 * Bila bank yang ditanyakan belum dicatat dan ada hasil internet, bank lain tidak ikut ditampilkan.
 */
export function susunAcuanBungaKpr(
  kueri: string,
  hariIni: string,
  adaHasilInternet = false,
): { kalimat: string[]; sumber: Array<{ judul: string; url: string }> } {
  const bankCocok = ACUAN_BUNGA_KPR_2026.filter((b) => menyebut(b.pola, kueri));
  const bankTanpaCatatan = BANK_TANPA_CATATAN.filter((b) => menyebut(b.pola, kueri)).map((b) => b.bank);
  const hanyaBankTanpaCatatan = bankCocok.length === 0 && bankTanpaCatatan.length > 0;
  const semuaBank = hanyaBankTanpaCatatan && adaHasilInternet ? [] : ACUAN_BUNGA_KPR_2026;
  const daftar = bankCocok.length > 0 ? bankCocok : semuaBank;

  return {
    kalimat: [
      ...(bankTanpaCatatan.length > 0
        ? [`Kami belum punya catatan bunga KPR ${bankTanpaCatatan.join(' dan ')} yang masih berlaku. Tanyakan langsung ke banknya.`]
        : []),
      ...(daftar.length > 0
        ? [
            `Ini bunga KPR per tahun dari situs resmi bank, dicek ${tulisTanggal(TANGGAL_CEK_BUNGA_KPR)}:`,
            ...daftar.map((b) => tulisBarisBank(b, hariIni)),
            'Setelah masa bunga tetap habis, bunga KPR biasa mengikuti pasar dan cicilan bisa naik. Tanyakan angkanya ke bank sebelum memilih.',
          ]
        : []),
    ],
    sumber: daftar.map((b) => ({ judul: `${b.bank} — ${b.jenis}`, url: b.url })),
  };
}
