import { describe, expect, it } from 'vitest';
import { PengaturAgenSejalan } from '../../src/agen/pengatur.js';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import { bandingkanSkemaHunian } from '../../src/hitung/hunian.js';
import { hitungKpr } from '../../src/hitung/kpr.js';
import { rencanaKprSchema } from '../../src/kontrak/api.js';
import { formatRupiah, PESAN_TENOR_KPR_BIASA } from '../../src/kontrak/umum.js';
import { LayananSejalan } from '../../src/layanan/inti.js';

const akses = { userId: 'tamu' };
const KPR_SUBSIDI_40 = {
  jenis: 'subsidi',
  harga_rumah: 185_000_000,
  biaya_awal: 10_000_000,
  uang_muka_bp: 100,
  tenor_tahun: 40,
} as const;
/** 40 tahun, bunga tetap 5%, gaji Rp13.500.000 seperti rencana contoh. */
const cicilanSubsidi40 = (pinjaman: number) =>
  hitungKpr({
    pinjaman,
    tenorTahun: 40,
    bungaPromoBp: 500,
    lamaPromoTahun: 40,
    bungaLanjutBp: 500,
    gajiGabungan: 13_500_000,
  }).cicilanLanjut;

async function siapkan(kpr: Record<string, unknown> = {}) {
  const llm = new PenyediaLlmGanda(async () => '', async () => '', false);
  const layanan = new LayananSejalan(new PenyimpananMemori(), llm);
  const { id } = await layanan.buatRencana(akses, {
    contoh: true,
    kota_kab: 'Kab. Bogor',
    batas_tunggu_bulan: 20,
    target_tamu: 300,
    harga_per_tamu: 200_000,
    kebutuhan_lain: 60_000_000,
    nama_calon_a: 'A',
    nama_calon_b: 'B',
  });
  if (kpr.jenis) await layanan.simpanRencanaKpr(akses, id, rencanaKprSchema.parse(kpr));
  const agen = new PengaturAgenSejalan(layanan, llm);
  return { layanan, id, tanya: (pertanyaan: string) => agen.tanyaKopilot(akses, id, { pertanyaan }) };
}

describe('tenor 40 tahun hanya untuk KPR subsidi', () => {
  it.each([
    ['subsidi', 40, true],
    ['subsidi', 41, false],
    ['biasa', 30, true],
    ['biasa', 31, false],
    // Isian tenor tidak tampil untuk cara beli tunai, jadi sisa tenor subsidi tidak boleh menggagalkan simpan
    ['cash_bertahap', 40, true],
  ])('%s %i tahun diterima: %s', (jenis, tenor_tahun, diterima) => {
    expect(rencanaKprSchema.safeParse({ ...KPR_SUBSIDI_40, jenis, tenor_tahun }).success).toBe(diterima);
  });

  it('penolakannya menjelaskan batas tiap jenis KPR', () => {
    const hasil = rencanaKprSchema.safeParse({ ...KPR_SUBSIDI_40, jenis: 'biasa' });
    expect(hasil.error?.issues).toEqual([
      expect.objectContaining({ path: ['tenor_tahun'], message: PESAN_TENOR_KPR_BIASA }),
    ]);
  });

  it('cicilan 40 tahun sesuai rumus anuitas', () => {
    // 100 juta, 5% per tahun, 480 bulan
    const bunga = 0.05 / 12;
    const harapan = (100_000_000 * bunga) / (1 - (1 + bunga) ** -480);
    expect(Math.abs(cicilanSubsidi40(100_000_000) - harapan)).toBeLessThanOrEqual(1);
  });

  it('pembanding KPR biasa tetap dihitung 30 tahun', () => {
    const perbandingan = bandingkanSkemaHunian({
      hargaRumah: 185_000_000,
      kondisiRumah: 'baru_developer',
      tipeRumah: '30/60',
      biayaAwal: 10_000_000,
      biayaRenovasi: 0,
      uangMukaBpSaatIni: 1000,
      tenorTahunKpr: 40,
      bungaPromoBp: 700,
      lamaPromoTahun: 3,
      bungaLanjutBp: 1100,
      batasRasioBp: 3000,
      tenorCashBertahapBulan: 36,
      tabungan: 180_000_000,
      danaDarurat: 30_000_000,
      setoranBulanan: 5_000_000,
      gajiGabungan: 13_500_000,
      cicilanLain: 0,
      biayaPesta: 100_000_000,
      batasTungguBulan: 20,
    });
    const skema = (jenis: string) => perbandingan.find((p) => p.jenis === jenis)!;
    expect(skema('biasa').tenor_bulan).toBe(360);
    expect(skema('biasa').ringkasan_skema).toContain('tenor 30 tahun');
    expect(skema('subsidi').tenor_bulan).toBe(480);
  });

  it('perbandingan DP rencana subsidi memakai bunga tetap 5%, bukan bunga KPR biasa', async () => {
    const { layanan, id } = await siapkan(KPR_SUBSIDI_40);
    const { perbandingan } = await layanan.komparasiUangMuka(akses, id, { daftar_dp_bp: [1000] });
    const [dp10] = perbandingan;
    expect(dp10!.cicilan_masa_promo).toBe(cicilanSubsidi40(dp10!.pinjaman));
    expect(dp10!.cicilan_setelah_promo).toBe(cicilanSubsidi40(dp10!.pinjaman));
  });

  it('pertanyaan tenor 40 tahun dihitung untuk subsidi dan dijelaskan batasnya untuk KPR biasa', async () => {
    const pertanyaan = 'Kalau tenornya 40 tahun, cicilannya berapa?';
    const subsidi = await (await siapkan({ ...KPR_SUBSIDI_40, tenor_tahun: 20 })).tanya(pertanyaan);
    expect(subsidi.jawaban).toContain('selama 40 tahun');
    expect(subsidi.jawaban).toContain(formatRupiah(cicilanSubsidi40(183_150_000)));

    const biasa = await (await siapkan()).tanya(pertanyaan);
    expect(biasa.jawaban).toContain(PESAN_TENOR_KPR_BIASA);
    expect(biasa.jawaban).not.toContain('selama 40 tahun');
  });
});
