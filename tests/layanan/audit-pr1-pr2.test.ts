import { describe, expect, it } from 'vitest';
import { PengaturAgenSejalan } from '../../src/agen/pengatur.js';
import { PenyediaLlmGanda, type HasilLoopAlatLlm } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import type { NamaAlatAgen } from '../../src/kontrak/alat.js';
import {
  ekstrakBiayaDeterministik,
  hitungUlangNominalSatuanDanPersen,
} from '../../src/layanan/ekstraktor-biaya.js';
import { LayananSejalan } from '../../src/layanan/inti.js';

type Butir = { jenis: string; nilai: number | null };
const ringkas = (daftar: Butir[]) => daftar.map((b) => [b.jenis, b.nilai]);
const butir = (jenis: string, nilai: number | null, kutipan: string) => ({
  jenis,
  nilai,
  kutipan,
  perlu_ditanyakan: nilai === null,
});

describe('Harga per tamu yang kalimatnya juga menyebut isi paket', () => {
  it.each([
    'Paket katering Rp185.000/pax sudah termasuk crew service.',
    'Paket prasmanan Rp185.000 per pax belum termasuk konsumsi kru.',
  ])('tetap dikalikan jumlah tamu: %s', (teks) => {
    const harap = [['katering', 55_500_000]];
    expect(ringkas(ekstrakBiayaDeterministik(teks, 300).biaya)).toEqual(harap);
    expect(
      ringkas(hitungUlangNominalSatuanDanPersen([butir('Paket katering', 185_000, teks)], 300, teks)),
    ).toEqual(harap);
  });

  it('paket all-in yang menulis persen pajaknya tidak punya biaya tambahan', () => {
    const teks = 'Paket all-in Rp200.000 per tamu sudah termasuk pajak dan layanan 15%.';
    const harap = [['katering', 60_000_000]];
    expect(ringkas(ekstrakBiayaDeterministik(teks, 300).biaya)).toEqual(harap);
    for (const kutipanPajak of [teks, 'pajak dan layanan 15%']) {
      const hasil = hitungUlangNominalSatuanDanPersen(
        [butir('Paket katering', 200_000, teks), butir('Pajak dan layanan', 30_000, kutipanPajak)],
        300,
        teks,
      );
      expect(ringkas(hasil)).toEqual(harap);
    }
  });

  it.each([
    ['harga paket dinamai pajak', [butir('paket_all_in_termasuk_pajak', 200_000, 'Rp200.000 per tamu sudah termasuk pajak dan layanan')]],
    ['tidak ada butir sama sekali', []],
  ])('jawaban AI yang keliru untuk paket all-in dibetulkan: %s', (_, jawabanAi) => {
    const teks = 'Paket all-in Rp200.000 per tamu sudah termasuk pajak dan layanan.';
    expect(ringkas(hitungUlangNominalSatuanDanPersen(jawabanAi, 300, teks))).toEqual([['katering', 60_000_000]]);
  });

  it('pajak yang memang ditagih per tamu tetap menjadi biaya tambahan', () => {
    const teks = 'Pajak Rp20.000 per tamu.';
    expect(ringkas(hitungUlangNominalSatuanDanPersen([butir('Pajak', 20_000, teks)], 300, teks))).toEqual([
      ['layanan_pajak', 6_000_000],
    ]);
  });

  it('biaya persen di luar isi paket tidak ikut hilang', () => {
    const teks = 'Paket Rp200.000 per tamu sudah termasuk pramusaji, service charge 11% ditagih terpisah.';
    expect(ringkas(ekstrakBiayaDeterministik(teks, 300).biaya)).toEqual([
      ['katering', 60_000_000],
      ['layanan_pajak', 6_600_000],
    ]);
  });
});

describe('Harga dan persen dalam satu kalimat', () => {
  const harap = [
    ['katering', 55_500_000],
    ['layanan_pajak', 6_105_000],
  ];
  const teks = 'Paket prasmanan Rp185.000/pax belum termasuk service charge 11%.';

  it('pembaca cadangan menyimpan harga paket dan persennya', () => {
    expect(ringkas(ekstrakBiayaDeterministik(teks, 300).biaya)).toEqual(harap);
  });

  it('kutipan kalimat utuh dari AI tidak mengubah harga paket menjadi 11%', () => {
    expect(
      ringkas(hitungUlangNominalSatuanDanPersen([butir('Paket prasmanan', 185_000, teks)], 300, teks)),
    ).toEqual(harap);
  });

  it.each([
    ['dua butir dengan kutipan sama', ['Service charge', 'PB1']],
    ['satu butir gabungan', ['Service charge dan PB1']],
  ])('dua persen dalam satu kutipan dihitung masing-masing: %s', (_, jenis) => {
    const pajak = 'Harga belum termasuk service charge 11% dan PB1 10%.';
    const hasil = hitungUlangNominalSatuanDanPersen(
      [
        butir('Paket prasmanan', 185_000, 'Paket prasmanan Rp185.000/pax'),
        ...jenis.map((j) => butir(j, null, pajak)),
      ],
      300,
      `Paket prasmanan Rp185.000/pax. ${pajak}`,
    );
    expect(ringkas(hasil)).toEqual([...harap, ['layanan_pajak', 5_550_000]]);
    // Kutipan ikut dipisah, karena hitungan berikutnya membaca persen dari kutipan
    expect(hasil.slice(1).map((b) => b.kutipan.match(/\d+\s*%/)?.[0])).toEqual(['11%', '10%']);
  });
});

/** Aplikasi dengan AI tiruan yang memanggil satu alat dengan argumen tertentu. */
function siapkan(alat?: NamaAlatAgen, argumen: Record<string, unknown> = {}) {
  const prompt: string[] = [];
  const llm = new PenyediaLlmGanda(async () => '', async () => '', false);
  let hasilAlat: Record<string, unknown> | undefined;
  llm.jalankanLoopAlat = async (opsi): Promise<HasilLoopAlatLlm> => {
    prompt.push(opsi.promptPengguna);
    const pakai = alat !== undefined && opsi.alatDiizinkan.includes(alat);
    if (pakai) hasilAlat = await opsi.eksekutor(alat, argumen);
    return {
      berhasil: true,
      ringkasan: 'Selesai.',
      alatDipanggil: pakai ? [{ nama: alat, argumen }] : [],
      penyediaDipakai: 'agnes',
      modeCadangan: false,
    };
  };
  const layanan = new LayananSejalan(new PenyimpananMemori(), llm);
  return { layanan, agen: new PengaturAgenSejalan(layanan, llm), hasilAlat: () => hasilAlat, prompt };
}

const akses = { userId: 'tamu' };
const MASUKAN = {
  contoh: true,
  kota_kab: 'Kab. Bogor',
  batas_tunggu_bulan: 20,
  target_tamu: 300,
  harga_per_tamu: 200_000,
  kebutuhan_lain: 60_000_000,
  nama_calon_a: 'A',
  nama_calon_b: 'B',
};

describe('Biaya karangan AI tidak masuk ke simulasi pesta 300 tamu', () => {
  const biayaPesta = (hasil?: Record<string, unknown>) =>
    (hasil?.kondisi_saat_ini as { biaya_pesta: number } | undefined)?.biaya_pesta;

  it('di jalankan dan tanya, biaya_tambahan yang tidak ditulis pengguna diabaikan', async () => {
    const { layanan, agen, hasilAlat } = siapkan('cari_solusi_kompromi', { biaya_tambahan: 120_000_000 });
    const { id } = await layanan.buatRencana(akses, MASUKAN);
    await agen.jalankanLangkah(akses, id);
    expect(biayaPesta(hasilAlat())).toBe(120_000_000);
    await agen.tanyaKopilot(akses, id, { pertanyaan: 'Berapa biaya pesta untuk 300 tamu?' });
    expect(biayaPesta(hasilAlat())).toBe(120_000_000);
    expect(hasilAlat()?.catatan_argumen).toMatch(/diabaikan/);
  });

  it.each(['10 juta', '10jt', 'Rp10.000.000'])('biaya yang ditulis pengguna (%s) tetap bisa disimulasikan', async (tulisan) => {
    const { layanan, agen, hasilAlat } = siapkan('cari_solusi_kompromi', { biaya_tambahan: 10_000_000 });
    const { id } = await layanan.buatRencana(akses, MASUKAN);
    await agen.tanyaKopilot(akses, id, { pertanyaan: `Kalau ada tambahan dekorasi ${tulisan} bagaimana?` });
    expect(biayaPesta(hasilAlat())).toBe(130_000_000);
    expect(hasilAlat()).not.toHaveProperty('catatan_argumen');
  });

  it('total pesta diberikan jadi ke AI di jalankan dan tanya', async () => {
    const { layanan, agen, prompt } = siapkan();
    const { id } = await layanan.buatRencana(akses, MASUKAN);
    await agen.jalankanLangkah(akses, id);
    await agen.tanyaKopilot(akses, id, { pertanyaan: 'Berapa total pesta?' });
    expect(prompt).toHaveLength(2);
    for (const p of prompt) expect(p).toMatch(/Total biaya pesta 300 tamu menurut sistem: Rp\s?120\.000\.000/);
  });

  it('biaya_pesta karangan tidak dipakai saat membandingkan skema rumah', async () => {
    const { layanan, agen, hasilAlat } = siapkan('bandingkan_skema_beli_rumah', { biaya_pesta: 240_000_000 });
    const { id } = await layanan.buatRencana(akses, MASUKAN);
    await agen.tanyaKopilot(akses, id, { pertanyaan: 'Lebih baik KPR atau cash?' });
    expect(hasilAlat()?.biaya_pesta_acuan).toBe(120_000_000);
  });
});

describe('Rumah terdekat', () => {
  it('rumah subsidi hanya ditawarkan bila gaji gabungan memenuhi batas FLPP', async () => {
    const { layanan } = siapkan();
    const { id } = await layanan.buatRencana(akses, MASUKAN);
    const adaSubsidi = async (gaji_gabungan: number) => {
      await layanan.simpanProfilDana(akses, id, {
        tabungan: 180_000_000,
        dana_darurat: 30_000_000,
        setoran_bulanan: 500_000,
        gaji_gabungan,
        cicilan_lain: 0,
      });
      const { pilihan } = await layanan.rumahTerdekat(akses, id);
      return pilihan.some((p) => [...p.rumah, p.paling_mendekati].some((r) => r?.skema === 'subsidi'));
    };
    expect(await adaSubsidi(14_000_000)).toBe(true);
    expect(await adaSubsidi(14_000_001)).toBe(false);
  });

  it('temuan agen menyebut jumlah tamu yang benar-benar dihitung', async () => {
    const { layanan, agen } = siapkan();
    const { id } = await layanan.buatRencana(akses, MASUKAN);
    const hasil = await agen.jalankanLangkah(akses, id, { jumlah_tamu: 280 });
    const temuan = hasil.dewan_agen?.penjaga_hunian.temuan_angka.find((t) => /setelah pesta/.test(t));
    expect(temuan).toContain('setelah pesta 200 tamu');
  });

  it('wajib token, hanya untuk pemilik, dan tidak membawa batas_rahasia', async () => {
    const app = buatAplikasi({
      penyimpanan: new PenyimpananMemori(),
      llm: siapkan().layanan['llm'],
      verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
    });
    const kepala = (token: string) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
    const buat = await app.request('/api/rencana', { method: 'POST', headers: kepala('pemilik'), body: '{"contoh":true}' });
    const { data } = (await buat.json()) as { data: { id: string } };
    const jalur = `/api/rencana/${data.id}/rumah-terdekat`;

    expect((await app.request(jalur)).status).toBe(401);
    expect((await app.request(jalur, { headers: kepala('orang-lain') })).status).toBe(404);
    const res = await app.request(jalur, { headers: kepala('pemilik') });
    expect(res.status).toBe(200);
    expect(await res.text()).not.toMatch(/batas_rahasia|125000000/);
  });
});
