import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { bacaCsvHarga } from '../../src/basisdata/harga-csv.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import { bacaKatalogRumah } from '../../src/basisdata/rumah-csv.js';
import { WILAYAH_JABODETABEK } from '../../src/kontrak/umum.js';
import { ACUAN_BUNGA_KPR_2026 } from '../../src/layanan/bunga-kpr.js';
import {
  PencariPasarLive,
  sanitasiKueriPublik,
} from '../../src/layanan/pencarian-pasar.js';

function buatAppUji(pencariPasar?: PencariPasarLive) {
  const penyimpanan = new PenyimpananMemori();
  const app = buatAplikasi({
    penyimpanan,
    pencariPasar,
    llm: new PenyediaLlmGanda(
      async () => {
        throw new Error('Agnes offline di CI');
      },
      async () => {
        throw new Error('Gemini offline di CI');
      },
      false,
    ),
    verifikasiToken: async (token) => ({
      userId: token,
      isAnonymous: true,
    }),
    asalDiizinkan: ['http://localhost:3000'],
  });
  return { app, penyimpanan };
}

describe('ringkasan Tavily selalu berbahasa Indonesia', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const JAWABAN_INGGRIS =
    'The sources provide a range of prices for catering services in Depok, starting from Rp. 20,000 per person.';

  async function cariLewatTavily(
    answer: string,
    results: Array<{ title: string; url: string; content: string }>,
    topik: 'vendor_pesta' | 'bunga_kpr' | 'rumah' = 'vendor_pesta',
    kueri = 'harga katering pernikahan Kota Depok',
  ) {
    vi.stubEnv('TAVILY_API_KEY', 'kunci-uji');
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ answer, results })));
    const pencari = new PencariPasarLive({
      aktifkanLive: true,
      pengujiGeminiSearch: async () => {
        throw new Error('Kuota Gemini habis');
      },
    });
    return pencari.cari({ kueri, topik });
  }

  it('jawaban Inggris diganti kutipan halaman sumber dengan angka apa adanya', async () => {
    const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [
      {
        title: 'Katering Depok',
        url: 'https://contoh.test/a',
        content: `## Paket\n${'Kami melayani acara keluarga di Depok. '.repeat(5)}Harga prasmanan mulai **Rp 45.000** per orang untuk 300 tamu.`,
      },
      { title: 'Wedding Guide', url: 'https://contoh.test/b', content: 'The best prices for weddings are from Rp 20,000 per person.' },
      { title: 'Tidak aman', url: 'http://contoh.test/c', content: 'Harga mulai Rp 1.000 per orang.' },
    ]);

    expect(hasil.sumber_mesin).toBe('tavily_search');
    expect(hasil.ringkasan).not.toMatch(/\b(the|sources|prices|from)\b/i);
    expect(hasil.ringkasan).toMatch(/^- Katering Depok: .*Rp 45\.000 per orang/m);
    expect(hasil.ringkasan).toMatch(/^- Wedding Guide: harga yang tertulis di halaman Rp20\.000$/m);
    expect(hasil.ringkasan).not.toContain('Tidak aman');
    expect(hasil.ringkasan).toContain('Angka ini belum tentu tepat dan bisa berubah');
    expect(hasil.sumber).toHaveLength(2);
  });

  it('kutipan tetap pendek walau diawali teks panjang tanpa spasi', async () => {
    const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [
      { title: 'A', url: 'https://contoh.test/a', content: `${'x'.repeat(400)} harga mulai dari sini` },
    ]);
    const barisHalaman = hasil.ringkasan.split('\n').find((baris) => baris.startsWith('- A'));
    expect(barisHalaman?.length).toBeLessThanOrEqual(170);
  });

  const halaman = (title: string, content: string, jalur: string) => ({ title, content, url: `https://contoh.test/${jalur}` });
  const PROMO_MANDIRI = halaman(
    'BI Rate Naik, Cek Suku Bunga KPR Terbaru BCA hingga BTN',
    'Bank Mandiri Super promo \\- suku bunga fixed 4,55% 5 tahun dengan minimum tenor 15 tahun',
    'mandiri',
  );

  it('promo lama tidak ditampilkan di ringkasan maupun sumber', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T05:00:00Z') });
    const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [
      halaman('Simak Promo Bunga KPR Mulai 2,65% di Bulan Februari 2022 dari BCA', 'Bank ini menawarkan promo bunga KPR mulai 2,65%.', 'a'),
      halaman('Promo Bunga KPR BCA Diperpanjang hingga 31 Desember 2025!', 'Bunga berjenjang dengan pilihan 3,58% untuk tahun pertama', 'b'),
      halaman('Promo KPR spesial', 'Bunga 2,1% berlaku sampai 30 November 2026 untuk rumah baru', 'c'),
      PROMO_MANDIRI,
    ]);
    expect(hasil.ringkasan).toContain('- BI Rate Naik, Cek Suku Bunga KPR Terbaru BCA hingga BTN: Bank Mandiri Super promo - suku bunga fixed 4,55%');
    expect(hasil.ringkasan).not.toMatch(/2022|2025|2,1%/);
    expect(hasil.sumber.map((s) => s.url)).toEqual(['https://contoh.test/mandiri']);
  });

  it('awal Januari halaman tahun sebelumnya masih dipakai, kecuali promonya sudah berakhir', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-03T05:00:00Z') });
    const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [
      halaman('Harga Katering Depok 2026', 'Harga prasmanan mulai Rp 45.000 per orang', 'a'),
      halaman('Promo Katering hingga 31 Desember 2026', 'Harga prasmanan mulai Rp 30.000 per orang', 'b'),
    ]);
    expect(hasil.sumber.map((s) => s.url)).toEqual(['https://contoh.test/a']);
  });

  it('ringkasan Indonesia yang isinya hanya tahun lampau tidak dipakai', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T05:00:00Z') });
    const hasil = await cariLewatTavily('Promo bunga KPR BCA mulai 2,65% untuk tahun 2022 dan berlaku di semua cabang.', [PROMO_MANDIRI]);
    expect(hasil.ringkasan).not.toContain('2022');
    expect(hasil.ringkasan).toContain('4,55%');
  });

  describe('bunga KPR mendahulukan situs resmi bank', () => {
    const ARTIKEL_2022 = {
      title: 'Suku Bunga KPR Terbaru 10 Bank Besar',
      url: 'https://contoh.test/read/20220716/90/1555700/suku-bunga-kpr-terbaru',
      content: 'Bunga KPR bank besar mulai 4,50% untuk tahun pertama',
    };
    const cariBunga = (kueri: string, daftar = [PROMO_MANDIRI], jawaban = JAWABAN_INGGRIS) =>
      cariLewatTavily(jawaban, daftar, 'bunga_kpr', kueri);

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T05:00:00Z') });
    });

    it('angka resmi tampil sebelum hasil internet, di ringkasan dan di sumber', async () => {
      const hasil = await cariBunga('bunga kpr mandiri');
      const { ringkasan } = hasil;
      expect(ringkasan.indexOf('- Bank Mandiri (KPR Komersial)')).toBeGreaterThan(-1);
      expect(ringkasan.indexOf('- Bank Mandiri (KPR Komersial)')).toBeLessThan(ringkasan.indexOf('Tambahan dari internet'));
      expect(ringkasan.indexOf('Tambahan dari internet')).toBeLessThan(ringkasan.indexOf('4,55%'));
      expect(ringkasan).not.toContain('Ini yang ditemukan di internet:');
      expect(hasil.sumber.map((s) => s.domain)).toEqual(['bankmandiri.co.id', 'contoh.test']);
      expect(hasil.mode_cadangan).toBe(false);
    });

    it('jawaban Gemini juga ditaruh setelah angka resmi', async () => {
      const hasil = await new PencariPasarLive({
        aktifkanLive: true,
        pengujiGeminiSearch: async () => ({
          text: 'Promo Panin mulai 7,75% tahun 2026.',
          sumber: [{ judul: 'Panin', url: 'https://contoh.test/panin', domain: 'contoh.test' }],
        }),
      }).cari({ kueri: 'bunga kpr panin', topik: 'bunga_kpr' });
      expect(hasil.sumber_mesin).toBe('gemini_google_search');
      expect(hasil.ringkasan).toMatch(/- Panin Bank[\s\S]+Tambahan dari internet[\s\S]+Promo Panin mulai 7,75%/);
      expect(hasil.sumber[0]?.domain).toBe('panin.co.id');
    });

    it('jawaban Gemini yang memakai bunga lama tidak dipakai', async () => {
      const hasil = await new PencariPasarLive({
        aktifkanLive: true,
        pengujiGeminiSearch: async () => ({ text: 'Promo BCA mulai 2,65% pada tahun 2022.', sumber: [] }),
        pengujiTavily: async () => {
          throw new Error('Tavily offline');
        },
      }).cari({ kueri: 'bunga kpr bca', topik: 'bunga_kpr' });
      expect(hasil.sumber_mesin).toBe('katalog_terkurasi_lokal');
      expect(hasil.ringkasan).not.toContain('2,65%');
    });

    it.each([
      ['tanggal rapat', ARTIKEL_2022.url],
      ['folder tahun dan bulan', 'https://contoh.test/2022/07/bunga-kpr/'],
      ['tahun di akhir alamat', 'https://contoh.test/bunga-kpr-juli-2022'],
    ])('artikel lama disaring dari alamat tautannya: %s', async (_, url) => {
      const hasil = await cariBunga('bunga kpr mandiri', [{ ...ARTIKEL_2022, url }, PROMO_MANDIRI]);
      expect(hasil.ringkasan).not.toContain('10 Bank Besar');
      expect(hasil.sumber.map((s) => s.url)).not.toContain(url);
      expect(hasil.ringkasan).toContain('4,55%');
    });

    it.each([
      ['judulnya menyebut tahun ini', 'Bunga KPR 2026', 'https://contoh.test/2022/07/bunga-kpr/'],
      ['alamatnya bertahun ini', 'Bunga KPR', 'https://contoh.test/read/20260716/bunga-kpr'],
      ['angkanya nomor artikel', 'Bunga KPR', 'https://contoh.test/artikel/20159988/bunga-kpr'],
    ])('halaman tetap dipakai bila %s', async (_, title, url) => {
      const hasil = await cariBunga('bunga kpr mandiri', [{ ...ARTIKEL_2022, title, url }]);
      expect(hasil.sumber.map((s) => s.url)).toContain(url);
    });

    it('ringkasan otomatis tidak dipakai bila salah satu sumbernya artikel lama', async () => {
      const jawaban = 'Bunga KPR dari bank besar mulai 4,50% untuk tahun pertama dan naik setelahnya.';
      expect((await cariBunga('bunga kpr mandiri', [PROMO_MANDIRI], jawaban)).ringkasan).toContain(jawaban);
      expect((await cariBunga('bunga kpr mandiri', [ARTIKEL_2022, PROMO_MANDIRI], jawaban)).ringkasan).not.toContain(jawaban);
    });

    it('bank yang belum dicatat tidak disusul daftar bank lain', async () => {
      const hasil = await cariBunga('bunga kpr bsi');
      expect(hasil.ringkasan).toContain('Kami belum punya catatan bunga KPR BSI');
      expect(hasil.ringkasan).not.toContain('- BCA (');
      expect(hasil.sumber.map((s) => s.domain)).toEqual(['contoh.test']);
    });

    it('topik lain tidak ikut memuat daftar bank', async () => {
      const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [halaman('Katering Depok', 'Harga mulai Rp 45.000 per orang', 'a')]);
      expect(hasil.ringkasan).not.toContain('situs resmi bank');
    });
  });

  it('semua halaman sudah lama memakai acuan lokal', async () => {
    const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [halaman('Harga katering 2019', 'Harga mulai Rp 20.000 per orang', 'a')]);
    expect(hasil.sumber_mesin).toBe('katalog_terkurasi_lokal');
  });

  it.each([
    ['daftar wilayah', 'Daftar Gedung Rekanan Wedding Planner Indonesia di Kota Bogor & Kabupaten Bogor (1000 Porsi paket priority) Bogor Bogor Tengah 01. Gedung Wanita'],
    ['judul berderet', 'Menu Prasmanan Pernikahan Terbaik Harga 20 Ribuan di Rumah dan Gedung Jasa Catering Terbaik Paket Prasmanan Harga'],
  ])('kutipan berantakan hanya ditampilkan judulnya: %s', async (_, isi) => {
    const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [halaman('Gedung Bogor', isi, 'a')]);
    expect(hasil.ringkasan.split('\n')).toEqual([
      'Ini yang ditemukan di internet:',
      '- Gedung Bogor',
      'Buka halamannya untuk melihat harga dan rinciannya.',
    ]);
  });

  it.each([
    ['rentang tanpa angka diskon', 'Gedung Gedung Wanita Rp24.000.000 6% Hemat Rp1.500.000 Aula Taman Rp19.800.000 Paket', 'Rp19.800.000 sampai Rp24.000.000'],
    ['satu harga', 'Gedung Gedung Wanita Bogor Rp 22,5 juta Paket Lengkap', 'Rp22.500.000'],
    ['harga di ujung yang mungkin terpotong diabaikan', 'Gedung Gedung Wanita Rp20.000.000 Gedung Kota Rp19.800', 'Rp20.000.000'],
    ['harga satu digit', 'Gedung Gedung Wanita Rp5 juta Gedung Kota Rp 8 juta Bogor', 'Rp5.000.000 sampai Rp8.000.000'],
    ['format ribuan dengan koma', 'Venue Venue Paket Menu Rp. 20,000 Paket Menu Rp. 45,000 Bogor', 'Rp20.000 sampai Rp45.000'],
  ])('harga dari halaman yang kutipannya berantakan tetap ditampilkan: %s', async (_, isi, harga) => {
    const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [halaman('Gedung Bogor', isi, 'a')]);
    const barisHalaman = hasil.ringkasan.split('\n')[1]?.replace(/\u00a0/g, '');
    expect(barisHalaman).toBe(`- Gedung Bogor: harga yang tertulis di halaman ${harga}`);
    expect(hasil.ringkasan).toContain('Angka ini belum tentu tepat');
  });

  it.each([
    ['satuannya tercampur', 'Gedung Gedung Wanita Rp25.000.000 Katering Rp45.000 Bogor', 'vendor_pesta' as const],
    ['topiknya bunga KPR', 'KPR KPR BCA Plafon Rp500.000.000 Bank', 'bunga_kpr' as const],
  ])('harga tidak ditampilkan bila %s', async (_, isi, topik) => {
    const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [halaman('Halaman A', isi, 'a')], topik);
    // Dicocokkan sebagai satu baris utuh, jadi tidak boleh ada harga di belakang judulnya
    expect(hasil.ringkasan.split('\n')).toContain('- Halaman A');
  });

  // Susunan dan angka mengikuti halaman daftar vendor asli, nama usahanya fiktif
  const DAFTAR_VENDOR_CAMPURAN = [
    'PILIH GEDUNG CATERING PILIH CATERING GEDUNG 20% Tirta Contoh Gedung Kab. Bogor Rp12.500.000 20% Rp10.000.000 Hemat Rp2.500.000',
    '21% Gedung Serbaguna Contoh Gedung Kab. Bogor Rp9.750.000 21% Rp7.750.000 Hemat Rp2.000.000',
    '24% Gedung Kencana Contoh Gedung Kota Bogor Rp10.250.000 24% Rp7.750.000 Hemat Rp2.500.000',
    '28% Kebun Contoh Gedung Kota Bogor Rp125.000 28% Rp90.000 Hemat Rp35.000',
    '10% Taman Contoh Cibubur Gedung Kota Depok Rp106.800.000 10% Rp96.200.000 Hemat Rp10.600.000',
    '9% Saung Contoh Gedung Kab. Bogor Rp22.050.000 9% Rp20.050.000 Hemat Rp2.000.000 LIHAT SEMUA GEDUNG',
    'DOKUMENTASI 15% Foto Contoh Dokumentasi Kab. Bogor Rp5.300.000 15% Rp4.500.000 Hemat Rp800.000',
    'CATERING Dapur Contoh Catering Kab. Bogor Rp12.000 Rasa Contoh Catering Kota Depok Rp70.000 LIHAT SEMUA CATERING',
    'MUA & ATTIRE Rias Contoh MUA Kab. Bogor Rp10.800.000 9% Rp9.800.000 Hemat Rp1.000.000 Sanggar Contoh MUA Kab. Bogor Rp0',
    'DEKORASI Dekor Contoh Dekorasi Kota Jakarta Utara Rp12.500.000 60% Rp5.000.000 Hemat Rp7.500.000 LIHAT SEMUA',
  ].join(' ');

  it.each([
    ['vendor gedung pernikahan di Kab. Bogor', 'harga gedung di Kab. Bogor yang tertulis di halaman Rp7.750.000 sampai Rp20.050.000'],
    ['venue nikah Kota Depok', 'harga gedung di Kota Depok yang tertulis di halaman Rp96.200.000'],
    ['catering pernikahan Kota Depok', 'harga katering di Kota Depok yang tertulis di halaman Rp70.000'],
    ['makeup pengantin Kab. Bogor', 'harga rias di Kab. Bogor yang tertulis di halaman Rp9.800.000'],
    ['dekorasi pernikahan DKI Jakarta', 'harga dekorasi di DKI Jakarta yang tertulis di halaman Rp5.000.000'],
  ])('halaman campuran hanya memakai harga sesuai jenis vendor dan kota: %s', async (kueri, harga) => {
    const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [halaman('Daftar Vendor', DAFTAR_VENDOR_CAMPURAN, 'a')], 'vendor_pesta', kueri);
    expect(hasil.ringkasan.split('\n')[1]).toBe(`- Daftar Vendor: ${harga}`);
  });

  it.each([
    ['kotanya tidak ada di halaman', 'vendor gedung pernikahan Kota Bekasi'],
    ['harga per orang dan per paket tercampur', 'vendor gedung pernikahan Kota Bogor'],
    ['jenis vendornya tidak disebut', 'vendor pernikahan Kab. Bogor'],
  ])('halaman campuran tidak menampilkan harga bila %s', async (_, kueri) => {
    const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [halaman('Daftar Vendor', DAFTAR_VENDOR_CAMPURAN, 'a')], 'vendor_pesta', kueri);
    expect(hasil.ringkasan.split('\n')[1]).toBe('- Daftar Vendor');
  });

  it('judul yang sama hanya ditampilkan sekali', async () => {
    const isi = 'Sewa gedung pernikahan di Bogor untuk 500 tamu mulai Rp 25.000.000';
    const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [
      halaman('Mantenbaru | Wedding Organizer', isi, 'a'),
      halaman('mantenbaru |  Wedding Organizer ', isi, 'b'),
      halaman('Gedung Lain', isi, 'c'),
    ]);
    expect(hasil.ringkasan.match(/mantenbaru/gi)).toHaveLength(1);
    expect(hasil.sumber.map((s) => s.url)).toEqual(['https://contoh.test/a', 'https://contoh.test/c']);
  });

  it('jawaban yang sudah berbahasa Indonesia tidak diubah', async () => {
    const jawaban = 'Harga rumah tipe 36 di Bandung berkisar antara Rp145 juta sampai Rp610 juta menurut Inti Property.';
    const hasil = await cariLewatTavily(jawaban, [{ title: 'A', url: 'https://contoh.test/a', content: 'x' }]);
    expect(hasil.ringkasan).toBe(jawaban);
  });

  describe('kutipan pencarian rumah', () => {
    const cariRumah = (...daftar: Array<ReturnType<typeof halaman>>) =>
      cariLewatTavily('', daftar, 'rumah', 'rumah second Kota Depok');

    it('DP, biaya akad, dan cicilan tidak ditampilkan seolah harga rumah', async () => {
      const { ringkasan } = await cariRumah(
        halaman('Rumah Second Beji', 'Biaya notaris dan administrasi lainnya. DP: Mulai dari Rp48,8 Juta (estimasi) belum termasuk biaya akad: Mulai dari Rp49,9 Juta dari bank pilihan.', 'dp'),
        halaman('Rumah Second Sawangan', 'Rumah dijual Rp 850 Juta di Sawangan. Cicilan mulai Rp5,1 juta per bulan untuk tenor panjang, dan DP bisa dicicil.', 'cicilan'),
      );
      expect(ringkasan).toContain('- Rumah Second Beji\n');
      expect(ringkasan).toMatch(/- Rumah Second Sawangan: harga yang tertulis di halaman Rp\s?850\.000\.000\n/);
      expect(ringkasan).not.toMatch(/48,8|49,9|5,1/);
    });

    it('harga per meter persegi tidak dicampur ke rentang harga rumah', async () => {
      const { ringkasan } = await cariRumah(
        halaman('Rumah Depok', 'Rumah Dijual Kota Depok Rp 900 Juta Rp 300 Juta/m² Rumah Baru Kota Depok Rp 950 Juta Lihat Semua', 'meter'),
      );
      expect(ringkasan).toMatch(/Rp\s?900\.000\.000 sampai Rp\s?950\.000\.000/);
    });

    it('karya ilmiah tidak dipakai sebagai acuan harga', async () => {
      const hasil = await cariRumah(
        halaman('Faktor Penentu Harga Rumah di Kota Bogor - PDF Free Download', 'Harga rumah di atas Rp 200 juta lebih banyak ditawarkan untuk kalangan menengah.', 'ilmiah'),
        halaman('Rumah Depok', 'Harga rumah di Depok mulai Rp 700 juta untuk tipe kecil.', 'rumah'),
      );
      expect(hasil.sumber.map((s) => s.judul)).toEqual(['Rumah Depok']);
      expect(hasil.ringkasan).not.toContain('200 juta');
    });
  });

  describe('tanpa Rumah123', () => {
    const RUMAH123 = { title: 'Rumah Siap Huni | Rumah123', url: 'https://www.rumah123.com/jual/bogor/rumah/', content: 'Harga rumah mulai Rp733.000.000 di pusat kota' };
    const PINHOME = { title: 'Rumah Bogor | Pinhome', url: 'https://www.pinhome.id/bogor', content: 'Harga rumah mulai Rp600.000.000 di pusat kota' };
    const JAWABAN_INDONESIA = 'Harga rumah di Kota Bogor mulai dari Rp600 juta untuk tipe kecil.';

    it('Tavily diminta tidak mencari di Rumah123', async () => {
      vi.stubEnv('TAVILY_API_KEY', 'kunci-uji');
      const permintaan = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ answer: JAWABAN_INDONESIA, results: [PINHOME] })));
      vi.stubGlobal('fetch', permintaan);
      await new PencariPasarLive({
        aktifkanLive: true,
        pengujiGeminiSearch: async () => {
          throw new Error('Kuota Gemini habis');
        },
      }).cari({ kueri: 'harga rumah di Kota Bogor', topik: 'rumah' });
      expect(JSON.parse(String(permintaan.mock.calls[0]?.[1].body))).toMatchObject({ exclude_domains: ['rumah123.com'] });
    });

    it.each([
      ['ringkasan disusun dari halaman', JAWABAN_INGGRIS],
      ['ringkasan Tavily dipakai', JAWABAN_INDONESIA],
    ])('halaman Rumah123 yang tetap terkirim dibuang saat %s', async (_, jawaban) => {
      const subdomain = { ...RUMAH123, title: 'Lain', url: 'https://m.rumah123.com/a' };
      const hasil = await cariLewatTavily(jawaban, [RUMAH123, subdomain, PINHOME]);
      expect(hasil.sumber.map((s) => s.domain)).toEqual(['pinhome.id']);
      expect(hasil.ringkasan).not.toMatch(/rumah123|733/i);
    });

    it('ringkasan Tavily yang menyebut Rumah123 tidak dipakai', async () => {
      const hasil = await cariLewatTavily('Harga rumah di Bogor mulai dari Rp733 juta menurut Rumah123.', [PINHOME]);
      expect(hasil.ringkasan).toContain('Rumah Bogor | Pinhome');
      expect(hasil.ringkasan).not.toContain('Rumah123');
    });

    it('hasil yang seluruhnya Rumah123 memakai katalog lokal', async () => {
      const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [RUMAH123]);
      expect(hasil.sumber_mesin).toBe('katalog_terkurasi_lokal');
    });

    it('situs lain yang namanya mirip tidak ikut dibuang', async () => {
      const hasil = await cariLewatTavily(JAWABAN_INGGRIS, [{ ...PINHOME, url: 'https://bukanrumah123.com/a' }]);
      expect(hasil.sumber).toHaveLength(1);
    });
  });

  it('jawaban Inggris tanpa halaman sumber memakai acuan lokal berbahasa Indonesia', async () => {
    const hasil = await cariLewatTavily(JAWABAN_INGGRIS, []);
    expect(hasil.sumber_mesin).toBe('katalog_terkurasi_lokal');
    expect(hasil.ringkasan).not.toContain('The sources');
  });
});

describe('Opsi C: Dataset Pasar Terkurasi & Live Grounded Search', () => {
  it('seluruh 52 baris katalog-rumah.csv memiliki sumber_url https valid & 3 FLPP terverifikasi', () => {
    const katalog = bacaKatalogRumah();
    expect(katalog).toHaveLength(52);

    for (const item of katalog) {
      expect(item.sumber_url.startsWith('https://')).toBe(true);
      expect(item.sumber_url).not.toContain('rumah123.com');
      expect(item.diambil_pada).toMatch(/^2026-12-2[345]$/);
      expect(item.harga_maks).toBeGreaterThanOrEqual(item.harga_min);
    }

    const subsidi = katalog.filter((x) => x.cocok_skema.includes('subsidi'));
    expect(subsidi).toHaveLength(3);
    for (const s of subsidi) {
      expect(s.status).toBe('terverifikasi');
      expect(s.sumber_url).toBe('https://sikumbang.tapera.go.id/');
      expect(s.catatan).toContain('1722/KPTS/M/2026');
    }
  });

  it('18 harga pengembang menunjuk halaman proyeknya, bertanggal, dan ada di kesembilan wilayah', () => {
    const dariPengembang = bacaKatalogRumah().filter(
      (x) => x.status === 'terverifikasi' && !x.cocok_skema.includes('subsidi'),
    );
    expect(dariPengembang).toHaveLength(18);
    expect(new Set(dariPengembang.map((x) => x.kota_kab)).size).toBe(9);
    for (const r of dariPengembang) {
      expect(r.sumber_url).toMatch(/^https:\/\/sikumbang\.tapera\.go\.id\/lokasi-perumahan\/[A-Z]{3}\d{10}T\d{3}$/);
      expect(r.tipe_rumah).toBe(`${r.luas_bangunan_m2}/${r.luas_tanah_m2}`);
      expect(r.harga_min).toBe(r.harga_maks);
      expect(r.harga_min).toBeGreaterThan(185_000_000);
      expect(r.kamar_mandi).toBeGreaterThan(0);
      expect(r.kondisi).toBe('baru_developer');
      expect(r.catatan).toMatch(/terakhir diubah \d{1,2} \p{L}+ 202[56]/u);
    }
  });

  it('tidak ada data yang masih menyebut aturan harga rumah subsidi yang sudah dicabut', () => {
    const teks = [...bacaKatalogRumah(), ...bacaCsvHarga()].map((x) => x.catatan ?? '').join(' ');
    expect(teks + JSON.stringify(ACUAN_BUNGA_KPR_2026)).not.toContain('689/KPTS');
    const flpp = ACUAN_BUNGA_KPR_2026.find((x) => x.jenis === 'KPR Subsidi')!;
    expect(flpp.ringkasan).toContain('40 tahun');
    expect(flpp.url).toBe('https://www.tapera.go.id/kpr-flpp/');
  });

  it('seluruh 123 baris harga.csv tidak memakai URL placeholder sejalan.demo', () => {
    const harga = bacaCsvHarga();
    expect(harga).toHaveLength(123);

    for (const baris of harga) {
      expect(baris.sumber_url.startsWith('https://')).toBe(true);
      expect(baris.sumber_url).not.toContain('sejalan.demo');
      expect(baris.sumber_url).not.toContain('rumah123.com');
      expect(baris.diambil_pada).toMatch(/^2026-12-2[345]$/);
      expect(baris.harga_maks).toBeGreaterThanOrEqual(baris.harga_min);
    }

    expect(harga.filter((h) => h.nama_item.includes('(Contoh)'))).toEqual([]);
  });

  it('15 harga rumah di harga.csv berasal dari halaman proyek asli dan bertanggal', () => {
    const rumah = bacaCsvHarga().filter((h) => h.kategori === 'lain');
    expect(rumah).toHaveLength(15);
    expect(new Set(rumah.map((r) => r.sumber_url)).size).toBe(15);
    for (const r of rumah) {
      expect(r.sumber_url).toMatch(/^https:\/\/sikumbang\.tapera\.go\.id\/lokasi-perumahan\/[A-Z]{3}\d{10}T\d{3}$/);
      expect(r.status).toBe('terverifikasi');
      expect(r.harga_min).toBe(r.harga_maks);
      expect(r.catatan).toMatch(/terakhir diubah \d{1,2} \p{L}+ 202[456]/u);
      const rumahSubsidi = r.nama_item.includes('Rumah subsidi');
      expect(r.harga_maks <= 185_000_000, r.nama_item).toBe(rumahSubsidi);
    }
  });

  it('vendor bernama asli selalu punya halaman harga sendiri, dan nama rekaan selalu ditandai', () => {
    const vendor = bacaCsvHarga().filter((h) => h.kategori !== 'lain');
    for (const v of vendor) {
      const namaRekaan = v.nama_item.includes('(Contoh)');
      expect(v.status, v.nama_item).toBe(namaRekaan ? 'perkiraan' : 'terverifikasi');
      if (!namaRekaan) {
        const { hostname, pathname } = new URL(v.sumber_url);
        const situsSatuVendor = ['trekara-id.vercel.app', 'maeeradecor.id', 'nyhendrawan.com', 'cateringtangerangkota.com', 'www.anggidekorasi.biz.id', 'rhmnidvideography.blogspot.com'].includes(hostname);
        expect(situsSatuVendor || pathname.length > 1, v.nama_item).toBe(true);
        expect(v.sumber_url).not.toContain('bridestory.com');
      }
    }
    // Vendor yang bisa dikirimi pesan tetap simulasi, jadi namanya tidak boleh sama dengan usaha asli
    const namaAsli = vendor.filter((v) => v.status === 'terverifikasi').map((v) => v.nama_item);
    expect(namaAsli.some((nama) => nama.includes('(Simulasi)'))).toBe(false);
  });

  it('setiap daerah Jabodetabek punya acuan semua jenis vendor bernama asli', () => {
    const jenisPerDaerah = (kota: string) =>
      new Set(bacaCsvHarga().filter((h) => h.kota_kab === kota && h.status === 'terverifikasi').map((h) => h.kategori));
    for (const kota of WILAYAH_JABODETABEK) {
      for (const jenis of ['gedung', 'katering', 'wo', 'dekorasi', 'dokumentasi', 'rias'] as const) {
        expect(jenisPerDaerah(kota).has(jenis), `${jenis} ${kota}`).toBe(true);
      }
    }
  });

  it('sanitasiKueriPublik menghapus kata dan nominal sensitif sebelum pencarian eksternal', () => {
    const hasil = sanitasiKueriPublik(
      'promo KPR BCA batas_rahasia Rp125.000.000 tabungan pribadi 180000000',
    );
    expect(hasil).not.toMatch(/batas_rahasia/i);
    expect(hasil).not.toMatch(/tabungan\s+pribadi/i);
    expect(hasil).not.toContain('125.000.000');
    expect(hasil).not.toContain('180000000');
    expect(hasil).toContain('promo KPR BCA');
  });

  it('PencariPasarLive Tier 1 memakai Gemini Google Search Grounding dan mendeduplikasi sumber', async () => {
    const pencari = new PencariPasarLive({
      aktifkanLive: true,
      pengujiGeminiSearch: async () => ({
        text: 'Promo KPR BCA fixed 1 tahun mulai 2,49% p.a. dengan floating sekitar 11%.',
        sumber: [
          {
            judul: 'BCA KPR',
            url: 'https://www.bca.co.id/id/Individu/produk/pinjaman/KPR',
            domain: 'bca.co.id',
          },
        ],
      }),
    });

    const hasil = await pencari.cari({
      kueri: 'promo bunga KPR BCA 2026',
      topik: 'bunga_kpr',
    });
    expect(hasil.sumber_mesin).toBe('gemini_google_search');
    expect(hasil.mode_cadangan).toBe(false);
    expect(hasil.sumber.map((s) => s.url)).toEqual([
      'https://rumahsaya.bca.co.id/id/info-kpr/Sukubunga-kpr',
      'https://www.bca.co.id/id/Individu/produk/pinjaman/KPR',
    ]);
  });

  describe('hasil Gemini tanpa Rumah123', () => {
    const alihan = (nomor: number) => `https://vertexaisearch.cloud.google.com/grounding-api-redirect/${nomor}`;
    const sumber = (judul: string, nomor: number) => ({ judul, url: alihan(nomor), domain: 'vertexaisearch.cloud.google.com' });
    const SUMBER_LAIN = [1, 2, 3, 4, 5].map((nomor) => sumber(`situs${nomor}.test`, nomor));
    const TEKS = 'Harga rumah di Kota Bogor mulai sekitar Rp600 juta.';

    async function cariLewatGemini(text: string, daftarSumber: typeof SUMBER_LAIN) {
      const prompt: string[] = [];
      const pencari = new PencariPasarLive({
        aktifkanLive: true,
        pengujiGeminiSearch: async (isi) => {
          prompt.push(isi);
          return { text, sumber: daftarSumber };
        },
        pengujiTavily: async () => ({ answer: 'Jawaban dari Tavily.', sumber: [] }),
      });
      return { hasil: await pencari.cari({ kueri: 'harga rumah di Kota Bogor', topik: 'rumah' }), prompt };
    }

    it.each([
      ['judul sumbernya Rumah123', TEKS, [sumber('rumah123.com', 9)]],
      ['Rumah123 ada di urutan setelah lima sumber pertama', TEKS, [...SUMBER_LAIN, sumber('rumah123.com', 9)]],
      ['alamat sumbernya Rumah123', TEKS, [{ judul: 'Rumah Bogor', url: 'https://www.rumah123.com/a', domain: 'rumah123.com' }]],
      ['teksnya menyebut Rumah123', 'Menurut Rumah123, harganya Rp733 juta.', SUMBER_LAIN],
    ])('jawaban ditolak dan pindah ke Tavily bila %s', async (_, text, daftarSumber) => {
      const { hasil } = await cariLewatGemini(text, daftarSumber);
      expect(hasil.sumber_mesin).toBe('tavily_search');
      expect(hasil.ringkasan).toBe('Jawaban dari Tavily.');
    });

    it('jawaban tanpa Rumah123 tetap dipakai dengan paling banyak lima sumber', async () => {
      const { hasil, prompt } = await cariLewatGemini(TEKS, [...SUMBER_LAIN, sumber('bukanrumah123.com', 6)]);
      expect(hasil.sumber_mesin).toBe('gemini_google_search');
      expect(hasil.ringkasan).toBe(TEKS);
      expect(hasil.sumber).toHaveLength(5);
      expect(prompt[0]).toContain('-site:rumah123.com');
    });
  });

  it('PencariPasarLive Tier 2 otomatis failover ke Tavily saat Gemini gagal', async () => {
    const pencari = new PencariPasarLive({
      aktifkanLive: true,
      pengujiGeminiSearch: async () => {
        throw new Error('Kuota Gemini habis');
      },
      pengujiTavily: async () => ({
        answer: 'Kisaran rumah tipe 36/72 di Bandung sekitar Rp450 juta–Rp650 juta.',
        sumber: [
          {
            judul: 'Indeks Rumah Bandung',
            url: 'https://indeks.contoh.test/bandung',
            domain: 'indeks.contoh.test',
          },
        ],
      }),
    });

    const hasil = await pencari.cari({
      kueri: 'harga rumah tipe 36 Bandung',
      topik: 'rumah',
      wilayah: 'Bandung',
    });
    expect(hasil.sumber_mesin).toBe('tavily_search');
    expect(hasil.mode_cadangan).toBe(false);
    expect(hasil.sumber[0]?.domain).toBe('indeks.contoh.test');
  });

  it('PencariPasarLive Tier 3 fallback ke acuan lokal terkurasi saat semua live search gagal', async () => {
    const pencari = new PencariPasarLive({
      aktifkanLive: true,
      pengujiGeminiSearch: async () => {
        throw new Error('Offline');
      },
      pengujiTavily: async () => {
        throw new Error('Offline');
      },
    });

    const hasil = await pencari.cari({
      kueri: 'cek promo suku bunga KPR BCA Mandiri BTN',
      topik: 'bunga_kpr',
    });
    expect(hasil.sumber_mesin).toBe('katalog_terkurasi_lokal');
    expect(hasil.mode_cadangan).toBe(true);
    expect(hasil.sumber.length).toBeGreaterThanOrEqual(3);
    expect(hasil.ringkasan).toContain('BCA');
    expect(hasil.ringkasan).toContain('Mandiri');
    expect(hasil.ringkasan).toContain('BTN');
  });

  it.each([
    ['rumah di Kota Bogor', 'Kota Bogor'],
    ['rumah di Kabupaten Bekasi', 'Kab. Bekasi'],
    ['rumah di Kab Tangerang', 'Kab. Tangerang'],
    ['rumah di Kota Tangerang Selatan', 'Kota Tangerang Selatan'],
    ['rumah di Bogor', 'Kab. Bogor'],
  ])('kota dan kabupaten bernama sama tidak tertukar: %s', async (kueri, wilayah) => {
    const hasil = await new PencariPasarLive({ aktifkanLive: false }).cari({ kueri, topik: 'rumah' });
    expect(hasil.wilayah).toBe(wilayah);
    const barisRumah = hasil.ringkasan.split('\n').filter((baris) => baris.startsWith('- '));
    expect(barisRumah.length).toBeGreaterThan(0);
    for (const baris of barisRumah) expect(baris).toContain(`(${wilayah},`);
  });

  it.each([
    ['dekorasi pernikahan Kota Bogor', 'dekorasi, Kota Bogor'],
    ['rias pengantin Kab. Tangerang', 'rias, Kab. Tangerang'],
    ['MUA Kota Tangerang Selatan', 'rias, Kota Tangerang Selatan'],
    ['dekorasi pernikahan DKI Jakarta', 'dekorasi, DKI Jakarta'],
    ['gedung pernikahan Kota Tangerang Selatan', 'gedung, Kota Tangerang Selatan'],
    ['katering pernikahan Kab. Bekasi', 'katering, Kab. Bekasi'],
    ['wedding organizer DKI Jakarta', 'wo, DKI Jakarta'],
    ['dokumentasi pernikahan Kota Bogor', 'dokumentasi, Kota Bogor'],
    ['dekorasi pernikahan Kab. Tangerang', 'dekorasi, Kab. Tangerang'],
  ])('acuan per jenis vendor hanya berisi daerah yang dicari: %s', async (kueri, label) => {
    const hasil = await new PencariPasarLive({ aktifkanLive: false }).cari({ kueri, topik: 'vendor_pesta' });
    const barisVendor = hasil.ringkasan.split('\n').filter((baris) => baris.startsWith('- '));
    expect(barisVendor.length).toBeGreaterThan(0);
    for (const baris of barisVendor) expect(baris).toContain(`(${label})`);
    expect(hasil.ringkasan).not.toContain('Belum ada acuan');
  });

  it('acuan vendor menampilkan satu nama per jenis bila jenisnya tidak disebut', async () => {
    const hasil = await new PencariPasarLive({ aktifkanLive: false }).cari({ kueri: 'vendor pernikahan Kota Bekasi', topik: 'vendor_pesta' });
    for (const jenis of ['gedung', 'katering', 'wo', 'dekorasi', 'dokumentasi', 'rias']) {
      expect(hasil.ringkasan.split(`(${jenis}, Kota Bekasi)`)).toHaveLength(2);
    }
    expect(hasil.sumber).toHaveLength(6);
  });

  it.each([
    ['vendor gedung pernikahan di Kab. Bogor', 'Gedung Serbaguna Zam Zam Tirta', false],
    ['harga katering pernikahan', 'Jagarasa Catering', false],
    ['dekorasi pernikahan Kota Depok', 'Trekara', false],
  ])(
    'acuan vendor cadangan membedakan vendor asli dan nama contoh: %s',
    async (kueri, namaVendor, namaRekaan) => {
      const pencari = new PencariPasarLive({
        aktifkanLive: true,
        pengujiGeminiSearch: async () => {
          throw new Error('Gemini offline');
        },
        pengujiTavily: async () => {
          throw new Error('Tavily offline');
        },
      });
      const hasil = await pencari.cari({ kueri, topik: 'vendor_pesta' });
      const barisVendor = hasil.ringkasan.split('\n').filter((baris) => baris.startsWith('- '));

      expect(barisVendor.length).toBeGreaterThan(0);
      expect(barisVendor[0]).toContain(namaVendor);
      for (const baris of barisVendor) expect(baris.includes('(Contoh)')).toBe(namaRekaan);
      expect(hasil.ringkasan.includes('bukan vendor sungguhan')).toBe(namaRekaan);
      expect(hasil.ringkasan.includes('Sejalan tidak bekerja sama dengan vendor ini')).toBe(!namaRekaan);
      expect(hasil.sumber.length).toBeGreaterThan(0);
      for (const sumber of hasil.sumber) expect(sumber.judul.includes('harga adalah perkiraan')).toBe(namaRekaan);
    },
  );

  it('GET /api/referensi/cari (publik) & Ko-Pilot memanggil cari_referensi_pasar_live tanpa membocorkan batas_rahasia', async () => {
    const pencari = new PencariPasarLive({
      aktifkanLive: true,
      pengujiGeminiSearch: async () => ({
        text: 'Promo KPR BCA fixed 1 tahun mulai 2,49%, Mandiri mulai 2,70%, BTN mulai 2,80%.',
        sumber: [
          {
            judul: 'BCA KPR Resmi',
            url: 'https://www.bca.co.id/id/Individu/produk/pinjaman/KPR',
            domain: 'bca.co.id',
          },
          {
            judul: 'BTN KPR Resmi',
            url: 'https://www.btn.co.id/',
            domain: 'btn.co.id',
          },
        ],
      }),
    });

    const { app } = buatAppUji(pencari);

    // Publik tanpa token Bearer
    const resCari = await app.request(
      '/api/referensi/cari?kueri=promo%20bunga%20KPR%20BCA%202026&topik=bunga_kpr',
    );
    expect(resCari.status).toBe(200);
    const jsonCari = (await resCari.json()) as {
      ok: boolean;
      data: { sumber_mesin: string; sumber: Array<{ url: string }> };
    };
    expect(jsonCari.ok).toBe(true);
    expect(jsonCari.data.sumber_mesin).toBe('gemini_google_search');
    // Satu halaman resmi BCA ditambah dua sumber dari Gemini
    expect(jsonCari.data.sumber).toHaveLength(3);

    // Buat rencana dengan batas_rahasia unik
    const resBuat = await app.request('/api/rencana', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tamu-ref-live',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ contoh: true }),
    });
    const jsonBuat = (await resBuat.json()) as {
      data: { id: string; pihak: Array<{ id: string; peran: string }> };
    };
    const rencanaId = jsonBuat.data.id;
    const calonA = jsonBuat.data.pihak.find((p) => p.peran === 'calon_a')!;

    await app.request(`/api/rencana/${rencanaId}/masukan`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer tamu-ref-live',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pihak_id: calonA.id,
        wajib: ['Akad pagi'],
        bisa_ditawar: [],
        batas_rahasia: 117_777_777,
      }),
    });

    // Tanya Ko-Pilot soal promo bunga KPR
    const resTanya = await app.request(`/api/rencana/${rencanaId}/agen/tanya`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tamu-ref-live',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pertanyaan: 'Cek promo bunga KPR BCA Mandiri BTN terbaru',
      }),
    });
    expect(resTanya.status).toBe(200);
    const teksMentah = await resTanya.text();
    expect(teksMentah).not.toContain('117777777');
    expect(teksMentah).not.toContain('batas_rahasia');

    const jsonTanya = JSON.parse(teksMentah) as {
      ok: boolean;
      data: {
        alat_dipanggil: Array<{ alat: string }>;
        sumber_referensi: Array<{ url: string; domain: string }>;
      };
    };
    expect(jsonTanya.ok).toBe(true);
    expect(
      jsonTanya.data.alat_dipanggil.some(
        (a) => a.alat === 'cari_referensi_pasar_live',
      ),
    ).toBe(true);
    expect(jsonTanya.data.sumber_referensi.length).toBeGreaterThanOrEqual(2);
    expect(jsonTanya.data.sumber_referensi[0]?.url).toContain('bca.co.id');
  });
});
