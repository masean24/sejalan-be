import { describe, expect, it } from 'vitest';
import { PengaturAgenSejalan } from '../../src/agen/pengatur.js';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import {
  ekstrakBiayaDeterministik,
  hitungUlangNominalSatuanDanPersen,
} from '../../src/layanan/ekstraktor-biaya.js';
import { LayananSejalan } from '../../src/layanan/inti.js';

const akses = { userId: 'tamu' };

const ringkas = (
  daftar: Array<{ jenis: string; nilai: number | null; perlu_ditanyakan: boolean }>,
) => daftar.map((b) => [b.jenis, b.nilai, b.perlu_ditanyakan]);

const BALASAN_DEMO =
  'Halo Kak, terima kasih sudah menghubungi Rasa Asri Catering (Simulasi). Untuk paket katering 300 tamu, harga brosur Rp200.000 per tamu. Harga belum termasuk layanan dan pajak 15% dari total katering. Listrik tambahan dikenakan Rp2.500.000. Apabila acara berlangsung lewat pukul 21.00 dikenakan biaya lembur Rp3.500.000.';

/** Jawaban AI tiruan. Butir biayanya benar, dan `vendor_penuh` bisa dibuat salah. */
const jawabanAi = (vendorPenuh: boolean, biaya: unknown[]) => async () =>
  JSON.stringify({ vendor_penuh: vendorPenuh, daftar_biaya: biaya });

const BIAYA_DEMO = [
  { jenis: 'katering', nilai: 200_000, kutipan: 'harga brosur Rp200.000 per tamu', perlu_ditanyakan: false },
  { jenis: 'layanan_pajak', nilai: null, kutipan: 'Harga belum termasuk layanan dan pajak 15% dari total katering', perlu_ditanyakan: true },
  { jenis: 'listrik', nilai: 2_500_000, kutipan: 'Listrik tambahan dikenakan Rp2.500.000', perlu_ditanyakan: false },
  { jenis: 'lembur', nilai: 3_500_000, kutipan: 'dikenakan biaya lembur Rp3.500.000', perlu_ditanyakan: false },
];

interface Putaran {
  iterasi: number;
  strategi: string;
  biaya_sebelum: number;
  biaya_sesudah: number;
  bulan_sebelum: number | null;
  bulan_sesudah: number | null;
  lolos_batas: boolean;
}

/** Menjalankan rencana contoh sampai agen selesai memeriksa biaya vendor. */
async function jalankanSampaiBiayaDiperiksa(
  llm: PenyediaLlmGanda,
  { batasTungguBulan = 20, setoranBulanan = 5_000_000 } = {},
) {
  const layanan = new LayananSejalan(new PenyimpananMemori(), llm);
  const agen = new PengaturAgenSejalan(layanan, llm);
  const r = await layanan.buatRencana(akses, {
    contoh: true,
    kota_kab: 'Kab. Bogor',
    batas_tunggu_bulan: batasTungguBulan,
    target_tamu: 300,
    harga_per_tamu: 200_000,
    kebutuhan_lain: 60_000_000,
    nama_calon_a: 'Dina',
    nama_calon_b: 'Raka',
  });
  await layanan.simpanPengaturanPesta(akses, r.id, {
    kota_kab: 'Kab. Bogor',
    batas_tunggu_bulan: batasTungguBulan,
    target_tamu: 300,
    harga_per_tamu: 200_000,
    biaya_gedung: 0,
    kebutuhan_lain: 60_000_000,
  });
  await layanan.simpanProfilDana(akses, r.id, {
    tabungan: 180_000_000,
    dana_darurat: 30_000_000,
    setoran_bulanan: setoranBulanan,
    gaji_gabungan: 13_500_000,
    cicilan_lain: 0,
  });
  const setujui = async (objek: 'batas_pesta' | 'pesan_vendor', objekId: string | null) => {
    for (const pihak of r.pihak.filter((p) => p.peran !== 'keluarga')) {
      const kini = await layanan.penyimpanan.ambilRencanaLengkap(akses, r.id);
      await layanan.catatPersetujuan(akses, r.id, {
        pihak_id: pihak.id,
        versi: kini!.versi,
        objek,
        objek_id: objekId,
        keputusan: 'setuju',
        catatan: '',
      });
    }
  };
  await agen.jalankanLangkah(akses, r.id);
  await setujui('batas_pesta', null);
  const susun = await agen.jalankanLangkah(akses, r.id);
  const draf = susun.data?.draf_pesan as { id: string };
  await setujui('pesan_vendor', draf.id);
  await layanan.kirimPesan(akses, draf.id, `kirim-${draf.id}`);
  const hasil = await agen.jalankanLangkah(akses, r.id);
  return { hasil, jejak: hasil.data?.jejak_koreksi as Putaran[] };
}

const llmDemo = (vendorPenuh = false) =>
  new PenyediaLlmGanda(jawabanAi(vendorPenuh, BIAYA_DEMO), async () => '', false);

describe('Jejak penyusunan ulang', () => {
  it('waktu tunggu tiap putaran dihitung dari biaya putaran itu sendiri', async () => {
    const { jejak } = await jalankanSampaiBiayaDiperiksa(llmDemo());
    // Dana awal rumah Rp130 juta, dana yang boleh dipakai Rp150 juta, setoran Rp5 juta per bulan.
    for (const p of jejak) {
      expect(p.bulan_sesudah).toBe(Math.ceil((130_000_000 - (150_000_000 - p.biaya_sesudah)) / 5_000_000));
      expect(p.lolos_batas).toBe(p.bulan_sesudah! <= 20);
    }
    expect(jejak.map((p) => [p.biaya_sesudah, p.bulan_sesudah, p.lolos_batas])).toEqual([
      [135_000_000, 23, false],
      [131_500_000, 23, false],
      [120_000_000, 20, true],
    ]);
  });

  it('berhenti begitu ada putaran yang lolos', async () => {
    // Setoran Rp2 juta: Rp135 juta siap dalam 58 bulan, dan Rp131,5 juta dalam 56 bulan.
    const { jejak } = await jalankanSampaiBiayaDiperiksa(llmDemo(), {
      batasTungguBulan: 56,
      setoranBulanan: 2_000_000,
    });
    expect(jejak.map((p) => [p.biaya_sesudah, p.bulan_sesudah, p.lolos_batas])).toEqual([
      [135_000_000, 58, false],
      [131_500_000, 56, true],
    ]);
  });
});

describe('Jejak saat tidak ada jumlah tamu yang lolos', () => {
  it('biaya dan waktu tunggu tidak kembali naik di putaran terakhir', async () => {
    const { jejak } = await jalankanSampaiBiayaDiperiksa(llmDemo(), {
      batasTungguBulan: 20,
      setoranBulanan: 1_000_000,
    });
    const [sebelum, terakhir] = jejak.slice(-2) as [Putaran, Putaran];
    expect(terakhir.strategi).toMatch(/negosiasi/i);
    expect(terakhir.lolos_batas).toBe(false);
    expect([terakhir.biaya_sesudah, terakhir.bulan_sesudah]).toEqual([
      sebelum.biaya_sesudah,
      sebelum.bulan_sesudah,
    ]);
  });
});

describe('Vendor hanya disebut penuh bila vendornya menulis begitu', () => {
  it('jawaban AI "penuh" ditolak bila tidak ada di balasan vendor', async () => {
    const hasil = await llmDemo(true).ekstrakPenawaran(BALASAN_DEMO, 300);
    expect(hasil.penyediaDipakai).toBe('agnes');
    expect(hasil.vendorPenuh).toBe(false);
  });

  it('jejak agen tidak menyebut vendor penuh pada balasan contoh', async () => {
    const { jejak } = await jalankanSampaiBiayaDiperiksa(llmDemo(true));
    expect(jejak[0]!.strategi).not.toMatch(/penuh/i);
  });

  it.each([
    'Mohon maaf Kak, tanggal tersebut sudah terisi penuh.',
    'Maaf kak tgl segitu udah full booked ya.',
    'Mohon maaf, untuk tanggal itu jadwal kami tidak tersedia.',
    'Maaf ya kak, tanggal 12 sudah dibooking klien lain.',
  ])('tetap mengenali: %s', async (teks) => {
    const llm = new PenyediaLlmGanda(jawabanAi(true, []), async () => '', false);
    expect((await llm.ekstrakPenawaran(teks, 300)).vendorPenuh).toBe(true);
  });

  it.each([
    'Paket full service Rp20.000.000 dengan pembayaran penuh H-7.',
    'Paket Rp20.000.000. Parkir valet tidak tersedia.',
    'Tanggal masih kosong kak, belum penuh. Paket Rp20.000.000.',
  ])('tidak salah paham: %s', async (teks) => {
    const llm = new PenyediaLlmGanda(jawabanAi(true, []), async () => '', false);
    expect((await llm.ekstrakPenawaran(teks, 300)).vendorPenuh).toBe(false);
  });
});

describe('Harga per orang yang bukan untuk tamu', () => {
  it.each([
    [
      'rias keluarga',
      'Paket rias pengantin Rp10.000.000. Tambah rias ibu Rp400.000 per orang.',
      [['rias_pengantin', 10_000_000, false], ['rias_ibu', null, true]],
    ],
    [
      'rias dengan satuan pax',
      'Paket rias pengantin Rp10.000.000. Rias ibu 400rb/pax.',
      [['rias_pengantin', 10_000_000, false], ['rias_ibu', null, true]],
    ],
    [
      'kelebihan tamu',
      'Sewa gedung Rp40.000.000. Kelebihan tamu dikenakan Rp50.000 per orang.',
      [['sewa_gedung', 40_000_000, false], ['biaya_lain', null, true]],
    ],
    [
      'makan kru',
      'Paket WO Rp11.000.000. Uang makan kru Rp50.000 per orang.',
      [['paket_wo', 11_000_000, false], ['konsumsi_kru', null, true]],
    ],
  ])('%s ditandai perlu ditanyakan, tidak dikali jumlah tamu', (_, teks, harap) => {
    expect(ringkas(ekstrakBiayaDeterministik(teks, 300).biaya)).toEqual(harap);
  });

  it('aturan yang sama berlaku untuk jawaban AI dengan kutipan pendek', () => {
    const hasil = hitungUlangNominalSatuanDanPersen(
      [
        { jenis: 'Paket rias pengantin', nilai: 12_000_000, kutipan: 'Rp12.000.000', perlu_ditanyakan: false },
        { jenis: 'Rias keluarga', nilai: 350_000, kutipan: '350rb per orang', perlu_ditanyakan: false },
      ],
      300,
      'MUA dan busana pengantin Rp12.000.000, rias keluarga 350rb per orang.',
    );
    expect(ringkas(hasil)).toEqual([
      ['rias_pengantin', 12_000_000, false],
      ['rias_ibu', null, true],
    ]);
  });

  it('jenis biaya dari AI yang memakai garis bawah tetap dikenali', () => {
    const hasil = hitungUlangNominalSatuanDanPersen(
      [{ jenis: 'konsumsi_kru', nilai: 50_000, kutipan: '50rb/orang', perlu_ditanyakan: false }],
      300,
    );
    expect(hasil.map((b) => [b.nilai, b.perlu_ditanyakan])).toEqual([[null, true]]);
  });

  it.each([
    ['Harga Rp185.000 per pax dengan pelayanan terbaik.', 55_500_000],
    ['Harga Rp150.000 per pax belum termasuk pramusaji.', 45_000_000],
    ['Harga Rp185.000/pax sudah termasuk konsumsi kru.', 55_500_000],
    ['Paket prasmanan Rp170.000 per orang.', 51_000_000],
    ['Paket buffet Rp150.000 per pax, sudah termasuk alat makan dan pramusaji.', 45_000_000],
    ['Harga Rp185.000 per tamu.', 55_500_000],
    ['Menu keluarga Rp100.000 per orang.', 30_000_000],
  ])('harga makanan tamu tetap dikalikan: %s', (teks, harap) => {
    expect(ekstrakBiayaDeterministik(teks, 300).biaya[0]?.nilai).toBe(harap);
  });
});
