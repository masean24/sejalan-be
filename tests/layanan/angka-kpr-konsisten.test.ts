import { afterEach, describe, expect, it, vi } from 'vitest';
import { bersihkanFormatTeksPonsel, PengaturAgenSejalan } from '../../src/agen/pengatur.js';
import { PenyediaLlmGanda, type HasilLoopAlatLlm } from '../../src/agen/penyedia-llm.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import type { NamaAlatAgen } from '../../src/kontrak/alat.js';
import { formatRupiah } from '../../src/kontrak/umum.js';
import { LayananSejalan } from '../../src/layanan/inti.js';

const akses = { userId: 'tamu' };
type Json = Record<string, unknown>;

async function siapkan(ringkasan = 'Selesai.', alat?: NamaAlatAgen, argumen: Json = {}) {
  const prompt: string[] = [];
  const promptSistem: string[] = [];
  let hasilAlat: Json = {};
  const llm = new PenyediaLlmGanda(async () => '', async () => '', false);
  llm.jalankanLoopAlat = async (opsi): Promise<HasilLoopAlatLlm> => {
    prompt.push(opsi.promptPengguna);
    promptSistem.push(opsi.promptSistem);
    if (alat) hasilAlat = await opsi.eksekutor(alat, argumen);
    return {
      berhasil: ringkasan !== '',
      ringkasan,
      alatDipanggil: alat ? [{ nama: alat, argumen }] : [],
      penyediaDipakai: 'agnes',
      modeCadangan: false,
    };
  };
  const layanan = new LayananSejalan(new PenyimpananMemori(), llm);
  const agen = new PengaturAgenSejalan(layanan, llm);
  const buatRencana = () =>
    layanan.buatRencana(akses, {
      contoh: true,
      kota_kab: 'Kab. Bogor',
      batas_tunggu_bulan: 20,
      target_tamu: 300,
      harga_per_tamu: 200_000,
      kebutuhan_lain: 60_000_000,
      nama_calon_a: 'A',
      nama_calon_b: 'B',
    });
  const { id } = await buatRencana();
  const resmi = (await layanan.hitungSkenario(akses, id, {
    biaya_tambahan: 0,
    persen_pajak_bp: 0,
    biaya_tetap_tambahan: 0,
    biaya_lembur: 0,
  })).kpr;
  const tanya = (pertanyaan: string) => agen.tanyaKopilot(akses, id, { pertanyaan });
  return { layanan, agen, buatRencana, resmi, tanya, prompt, promptSistem, hasilAlat: () => hasilAlat };
}

const KARANGAN_AI = {
  pinjaman: 123_000_000,
  tenor_tahun: 7,
  bunga_promo_bp: 123,
  lama_promo_tahun: 1,
  bunga_lanjut_bp: 1234,
  gaji_gabungan: 99_000_000,
  cicilan_lain: 7_000_000,
};

describe('Cicilan KPR selalu sama dengan hitungan rencana', () => {
  it('angka yang dikarang AI diabaikan', async () => {
    const { tanya, hasilAlat, resmi } = await siapkan('Selesai.', 'hitung_kpr', KARANGAN_AI);
    await tanya('Berapa cicilan rumah kami setelah promo?');
    expect(hasilAlat()).toMatchObject({
      pinjaman: resmi.pinjaman,
      cicilanAwal: resmi.cicilanAwal,
      cicilanLanjut: resmi.cicilanLanjut,
      rasioLanjutBp: resmi.rasioLanjutBp,
    });
    expect(hasilAlat().catatan_argumen).toMatch(/diabaikan/);
  });

  it('alat bisa dipanggil tanpa mengisi angka apa pun', async () => {
    const { tanya, hasilAlat, resmi } = await siapkan('Selesai.', 'hitung_kpr');
    await tanya('Cicilan kami aman?');
    expect(hasilAlat().cicilanLanjut).toBe(resmi.cicilanLanjut);
    expect(hasilAlat()).not.toHaveProperty('catatan_argumen');
  });

  it.each([
    ['Kalau tenor 15 tahun?', { tenor_tahun: 15 }, { tenor_tahun: 15 }],
    ['Kalau bunga lanjutnya 12,5%?', { bunga_lanjut_bp: 1250 }, { bunga_lanjut_bp: 1250 }],
    ['Kalau bunga naik 2 persen?', { bunga_lanjut_bp: 1300 }, { bunga_lanjut_bp: 1300 }],
    ['Kalau harga rumahnya 1,2 miliar?', { harga_rumah: 1_200_000_000 }, { pinjaman: 960_000_000 }],
    ['Kalau harga rumah Rp600 juta dengan DP 30%?', { harga_rumah: 600_000_000, uang_muka_bp: 3000 }, { pinjaman: 420_000_000 }],
    ['Kalau rumah 600 juta dan DP 100 juta?', { harga_rumah: 600_000_000, uang_muka: 100_000_000 }, { pinjaman: 500_000_000 }],
  ])('angka yang ditulis pengguna tetap dipakai: %s', async (pertanyaan, argumen, harapan) => {
    const { tanya, hasilAlat } = await siapkan('Selesai.', 'hitung_kpr', argumen);
    await tanya(pertanyaan);
    expect(hasilAlat().dasar_hitung).toMatchObject(harapan);
    expect(hasilAlat()).not.toHaveProperty('catatan_argumen');
  });

  it.each<[NamaAlatAgen, Json]>([
    ['cari_solusi_kompromi', { harga_rumah: 999_000_000 }],
    ['bandingkan_skema_beli_rumah', { harga_rumah: 999_000_000 }],
    ['cek_kpr_subsidi', { harga_rumah: 150_000_000, gaji_gabungan: 5_000_000 }],
  ])('harga rumah dan gaji karangan juga diabaikan di %s', async (alat, argumen) => {
    const { tanya, hasilAlat } = await siapkan('Selesai.', alat, argumen);
    await tanya('Apakah rumah kami aman?');
    expect(hasilAlat().catatan_argumen).toMatch(/harga_rumah/);
  });

  it('cicilan resmi diberikan jadi ke AI di jalankan dan tanya', async () => {
    const { agen, buatRencana, tanya, prompt, resmi } = await siapkan();
    await tanya('Apakah cicilan kami aman?');
    await agen.jalankanLangkah(akses, (await buatRencana()).id);
    expect(prompt).toHaveLength(2);
    for (const isi of prompt) {
      expect(isi).toContain(formatRupiah(resmi.cicilanAwal));
      expect(isi).toContain(formatRupiah(resmi.cicilanLanjut));
    }
  });

  it('waktu menunggu dan dampak bunga naik juga diberikan jadi, bukan ditebak AI', async () => {
    const { layanan, agen, buatRencana, tanya, prompt, resmi } = await siapkan();
    await tanya('Apakah target rumah kami aman?');
    const { id } = await buatRencana();
    await agen.jalankanLangkah(akses, id, { jumlah_tamu: 350 });
    const { kondisi_saat_ini: kondisi350 } = await layanan.cariSolusiKompromiRencana(akses, id, { target_tamu: 350 });
    expect(kondisi350.lewat_batas_tunggu).toBe(true);
    expect(prompt[0]).toContain('terkumpul dalam 20 bulan, masih di dalam batas tunggu 20 bulan');
    expect(prompt[1]).toContain(`terkumpul dalam ${kondisi350.bulan_menunggu} bulan, melewati batas tunggu 20 bulan`);
    for (const isi of prompt) {
      for (const uji of resmi.ujiKejutBunga) {
        expect(uji.lewatBatasRasio).toBe(true);
        expect(isi).toContain(`naik ${uji.kenaikanBp / 100}%, cicilan menjadi ${formatRupiah(uji.cicilanLanjut)}`);
      }
    }
  });
});

describe('Gaya jawaban AI', () => {
  it.each([
    ['Berdasarkan data sistem, cicilan kalian Rp4 juta.', 'Cicilan kalian Rp4 juta.'],
    ['Menurut data rencana yang tertulis: cicilan kalian Rp4 juta.', 'Cicilan kalian Rp4 juta.'],
    ['Menjawab dari data sistem: biaya pesta Rp120 juta.', 'Biaya pesta Rp120 juta.'],
    ['Menurut Bank Indonesia, bunga acuan naik.', 'Menurut Bank Indonesia, bunga acuan naik.'],
    ['Total pesta 300 tamu menurut sistem Rp120 juta.', 'Total pesta 300 tamu Rp120 juta.'],
    ['Berdasarkan data BI, bunga acuan naik.', 'Berdasarkan data BI, bunga acuan naik.'],
  ])('pembuka yang tidak perlu dibuang: %s', (mentah, rapi) => {
    expect(bersihkanFormatTeksPonsel(mentah)).toBe(rapi);
  });

  it('aturan sapaan ada di kedua prompt, dan baris data tidak berisi perintah yang bisa ikut tersalin', async () => {
    const { agen, buatRencana, tanya, prompt, promptSistem } = await siapkan('Berdasarkan data sistem, **aman**.');
    expect((await tanya('Apakah rumah kami aman?')).jawaban).toBe('Aman.');
    const langkah = await agen.jalankanLangkah(akses, (await buatRencana()).id);
    expect(langkah.ringkasan).toBe('Aman.');
    for (const isi of promptSistem) expect(isi).toMatch(/Sapa pengguna dengan "kalian"/);
    for (const isi of prompt) expect(isi).not.toMatch(/jangan (menambah|menghitung)/i);
  });
});

describe('Jawaban saat AI tidak menulis apa pun', () => {
  it.each<[string, NamaAlatAgen | undefined]>([
    ['Berapa cicilan rumah kami setelah promo?', undefined],
    ['Apakah gaji kami sanggup?', undefined],
    ['Berapa cicilan rumah kami?', 'hitung_kpr'],
    ['Ada yang bentrok?', 'cari_benturan'],
  ])('tetap berisi angka cicilan: %s (%s)', async (pertanyaan, alat) => {
    const { tanya, resmi } = await siapkan('', alat);
    const { jawaban } = await tanya(pertanyaan);
    expect(jawaban).toContain(formatRupiah(resmi.cicilanLanjut));
    expect(jawaban).not.toMatch(/Simulasi selesai/);
    if (!alat) expect(jawaban).toContain('terkumpul dalam 20 bulan, masih di dalam batas tunggu 20 bulan');
  });
});

describe('Simulasi menyebut kenaikan bunga terkecil yang sudah tidak aman', () => {
  it('rencana contoh sudah lewat batas saat bunga naik 1%', async () => {
    const { layanan, buatRencana } = await siapkan();
    const { id } = await buatRencana();
    const { jalur_tahan_bunga_floating: jalur } = await layanan.cariSolusiKompromiRencana(akses, id);
    expect(jalur.ringkasan).toMatch(/^Kenaikan bunga 1% saja sudah membuat cicilan melewati batas\./);
  });
});

describe('Uang yang dihitung sendiri oleh AI', () => {
  const AMAN = 'Cicilan kalian Rp4.008.736 per bulan, masih aman.';

  it.each([
    ['selisih karangan', `${AMAN} Ruang napas kalian tinggal Rp274.804 per bulan. Dana awal siap di Kab. Bogor.`, `${AMAN} Dana awal siap di Kab. Bogor.`],
    ['poin karangan', `${AMAN}\n- Sisa kalian Rp274.804.\n- Batasnya Rp4.050.000.`, `${AMAN}\n- Batasnya Rp4.050.000.`],
    ['pembulatan wajar', 'Cicilannya Rp4 jt, naik dari Rp3,1 juta.', 'Cicilannya Rp4 jt, naik dari Rp3,1 juta.'],
    ['angka dari pertanyaan', 'Hadiah Rp7,5 juta bisa dipakai.', 'Hadiah Rp7,5 juta bisa dipakai.'],
  ])('%s', async (_, mentah, harapan) => {
    const { tanya } = await siapkan(mentah);
    expect((await tanya('Kami dapat hadiah 7,5 juta, apakah cicilan aman?')).jawaban).toBe(harapan);
  });

  it('angka dari hasil alat boleh disebut', async () => {
    const kalimat = 'Setelah promo cicilannya Rp4.382.542.';
    const { tanya } = await siapkan(kalimat, 'hitung_kpr', { tenor_tahun: 15 });
    expect((await tanya('Kalau tenor 15 tahun?')).jawaban).toBe(kalimat);
  });

  it('bila semua kalimatnya karangan, jawaban cadangan yang dipakai', async () => {
    const { tanya, resmi } = await siapkan('Sisa kalian Rp274.804.');
    const { jawaban } = await tanya('Apakah cicilan kami aman?');
    expect(jawaban).not.toContain('274.804');
    expect(jawaban).toContain(formatRupiah(resmi.cicilanLanjut));
  });

  it('bila kalimat pembuka terbuang, jawabannya diganti utuh, bukan dibiarkan terpotong', async () => {
    const { tanya } = await siapkan('Cicilannya jadi Rp4.700.000. Angka terakhir setara 32% gaji gabungan.');
    const hasil = await tanya('Kalau tenornya 15 tahun, cicilannya jadi berapa?');
    expect(hasil.jawaban).not.toMatch(/4\.700\.000|Angka terakhir/);
    expect(hasil.jawaban).toContain('selama 15 tahun');
    expect(hasil.jawaban).toContain(formatRupiah(4_382_542));
    expect(hasil.mode_cadangan).toBe(true);
    expect(hasil.alat_dipanggil).toEqual([
      expect.objectContaining({ alat: 'hitung_kpr', sumber_pemicu: 'orkestrator_deterministik' }),
    ]);
  });

  it('AI yang hanya berjanji menghitung diganti hasil hitungan sistem', async () => {
    const { tanya } = await siapkan('Untuk cek tenor 10 tahun, saya hitung dulu cicilannya.', 'cari_solusi_kompromi');
    const hasil = await tanya('Kalau tenornya 10 tahun, sanggup tidak?');
    expect(hasil.jawaban).not.toMatch(/hitung dulu/);
    expect(hasil.jawaban).toMatch(/selama 10 tahun.*melewati batas 30%/);
    expect(hasil.mode_cadangan).toBe(true);
  });

  it.each([
    ['Kalau bunga naik 2%, cicilannya berapa?', 4_500_821],
    ['Kalau harga rumah Rp600 juta dengan DP 30%, cicilannya berapa?', 4_209_173],
  ])('jawaban cadangan menghitung angka yang ditanyakan: %s', async (pertanyaan, cicilan) => {
    const { tanya } = await siapkan('');
    expect((await tanya(pertanyaan)).jawaban).toContain(formatRupiah(cicilan));
  });

  it.each(['Kalau tamunya jadi 350 orang, rumah kami aman?', 'Berapa total biaya pesta untuk 350 tamu?'])(
    'jawaban cadangan memakai jumlah tamu yang ditanyakan: %s',
    async (pertanyaan) => {
      const { tanya } = await siapkan('');
      const { jawaban } = await tanya(pertanyaan);
      expect(jawaban).toContain('350 tamu');
      expect(jawaban).not.toContain('pesta 300 tamu');
    },
  );

  it('harga per tamu tidak dikira jumlah tamu', async () => {
    const { tanya } = await siapkan('');
    expect((await tanya('Kalau harga per tamu 250 ribu, rumah kami aman?')).jawaban).toContain('pesta 300 tamu');
  });

  it('berlaku juga untuk ringkasan agen/jalankan', async () => {
    const { agen, buatRencana } = await siapkan(`${AMAN} Sisa kalian Rp274.804.`);
    expect((await agen.jalankanLangkah(akses, (await buatRencana()).id)).ringkasan).toBe(AMAN);
  });
});

describe('Isi jawaban cadangan sesuai pertanyaan', () => {
  it('total pesta ikut disebut bila ditanyakan, tanpa daftar rumah yang tidak diminta', async () => {
    const { tanya, resmi } = await siapkan('', 'cari_katalog_rumah');
    const { jawaban } = await tanya('Berapa total biaya pesta kami untuk 300 tamu, dan apakah target rumah masih aman?');
    expect(jawaban).toContain(`Total biaya pesta 300 tamu: ${formatRupiah(120_000_000)}`);
    expect(jawaban).toContain(formatRupiah(resmi.cicilanLanjut));
    expect(jawaban).not.toMatch(/Ditemukan \d+ opsi rumah/);
  });

  it('perbandingan cara beli hanya muncul bila ditanyakan', async () => {
    const { tanya } = await siapkan('', 'bandingkan_skema_beli_rumah');
    expect((await tanya('Gaji kami sanggup bayar cicilan rumah ini?')).jawaban).not.toMatch(/Perbandingan/);
    expect((await tanya('Lebih baik KPR atau cash bertahap?')).jawaban).toMatch(/Perbandingan/);
  });

  it('pilihan rumah tetap muncul bila dicari', async () => {
    const { tanya } = await siapkan('', 'cari_katalog_rumah');
    expect((await tanya('Ada rumah second di Depok?')).jawaban).toMatch(/Ditemukan \d+ opsi rumah/);
  });
});

describe('Alat di luar izin pada jalur Agnes', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('tidak dijalankan dan tidak dicatat', async () => {
    vi.stubEnv('AGNES_API_KEY', 'kunci-uji');
    vi.stubEnv('AGNES_BASE_URL', 'https://agnes.contoh.test/v1');
    const permintaan: string[] = [];
    vi.stubGlobal('fetch', async (_: unknown, init: RequestInit) => {
      permintaan.push(String(init.body));
      const panggilan = (id: string, name: string) => ({ id, type: 'function', function: { name, arguments: '{}' } });
      const message =
        permintaan.length === 1
          ? { role: 'assistant', content: null, tool_calls: [panggilan('a', 'kunci_rencana'), panggilan('b', 'hitung_kpr')] }
          : { role: 'assistant', content: 'Selesai.' };
      return new Response(JSON.stringify({ choices: [{ index: 0, message }] }), {
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const eksekutor = vi.fn(async () => ({ ok: true }));
    const hasil = await new PenyediaLlmGanda().jalankanLoopAlat({
      promptSistem: 's',
      promptPengguna: 'p',
      alatDiizinkan: ['hitung_kpr'],
      eksekutor,
    });
    expect(hasil.penyediaDipakai).toBe('agnes');
    expect(eksekutor.mock.calls).toEqual([['hitung_kpr', {}]]);
    expect(hasil.alatDipanggil.map((a) => a.nama)).toEqual(['hitung_kpr']);
    expect(permintaan[1]).toContain('tidak diizinkan');
  });
});
