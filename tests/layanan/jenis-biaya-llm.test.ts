import { describe, expect, it } from 'vitest';
import { PengaturAgenSejalan } from '../../src/agen/pengatur.js';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import { adalahBiayaPokok, hitungUlangNominalSatuanDanPersen, seragamkanJenisBiaya } from '../../src/layanan/ekstraktor-biaya.js';
import { LayananSejalan } from '../../src/layanan/inti.js';

// Jawaban asli Agnes AI pada 22 Desember 2026 untuk balasan vendor demo.
const JAWABAN_AGNES = JSON.stringify({
  vendor_penuh: false,
  daftar_biaya: [
    { jenis: 'Biaya katering per tamu', nilai: 200_000, kutipan: 'harga brosur Rp200.000 per tamu', perlu_ditanyakan: false },
    { jenis: 'Pajak', nilai: 15, kutipan: 'pajak 15% dari total katering', perlu_ditanyakan: false },
    { jenis: 'Listrik tambahan', nilai: 2_500_000, kutipan: 'Listrik tambahan dikenakan Rp2.500.000', perlu_ditanyakan: false },
    { jenis: 'Biaya lembur', nilai: 3_500_000, kutipan: 'dikenakan biaya lembur Rp3.500.000', perlu_ditanyakan: false },
  ],
});

function siapkan(jawaban: string) {
  const llm = new PenyediaLlmGanda(async () => jawaban, async () => jawaban, false);
  // Ringkasan Gerbang 3 wajib berupa kalimat (JSON mentah kini ditolak dan memicu mode_cadangan)
  llm.susunRingkasanLangkah = async ({ ringkasanData }) => ({
    ringkasan: ringkasanData.replace(/<\/?data_vendor>/gi, ''),
    penyediaDipakai: 'agnes',
    modeCadangan: false,
  });
  const layanan = new LayananSejalan(new PenyimpananMemori(), llm);
  return { layanan, agen: new PengaturAgenSejalan(layanan, llm), akses: { userId: 'tamu' } };
}

describe('Nama jenis biaya bebas dari LLM', () => {
  it('menyamakan nama bebas dengan jenis yang dikenal', () => {
    const j = (jenis: string, kutipan = '') => seragamkanJenisBiaya({ jenis, kutipan });
    expect(j('Biaya katering per tamu')).toBe('katering');
    expect(j('Paket katering')).toBe('katering');
    expect(j('Pajak', 'pajak 15% dari total katering')).toBe('layanan_pajak');
    expect(j('service charge', 'service 10%')).toBe('layanan_pajak');
    expect(j('Charge katering luar')).toBe('charge_katering_luar');
    expect(j('biaya_lembur')).toBe('lembur');
    expect(j('Sewa gedung')).toBe('sewa_gedung');
    expect(adalahBiayaPokok(j('Listrik tambahan'))).toBe(false);
  });

  it('demo tetap Rp135 juta dan 23 bulan saat Agnes berhasil membaca balasan', async () => {
    const { layanan, agen, akses } = siapkan(JAWABAN_AGNES);
    const r = await layanan.buatRencana(akses, {
      contoh: true, kota_kab: 'Kab. Bogor', batas_tunggu_bulan: 20, target_tamu: 300,
      harga_per_tamu: 200_000, kebutuhan_lain: 60_000_000, nama_calon_a: 'Dina', nama_calon_b: 'Raka',
    });
    const calon = r.pihak.filter((p) => p.peran !== 'keluarga');
    const setujui = async (objek: 'batas_pesta' | 'pesan_vendor', objek_id: string | null) => {
      for (const p of calon) {
        await layanan.catatPersetujuan(akses, r.id, { pihak_id: p.id, versi: 1, objek, objek_id, keputusan: 'setuju', catatan: '' });
      }
    };

    await agen.jalankanLangkah(akses, r.id);
    await setujui('batas_pesta', null);
    const susun = await agen.jalankanLangkah(akses, r.id);
    const pesanId = (susun.data?.draf_pesan as { id: string }).id;
    await setujui('pesan_vendor', pesanId);
    await layanan.kirimPesan(akses, pesanId, 'kunci-uji');
    const hasil = await agen.jalankanLangkah(akses, r.id);

    expect(hasil.mode_cadangan).toBe(false);
    expect(hasil.data?.biaya_tambahan_rupiah).toBe(15_000_000);
    const skenario = hasil.data?.skenario as Array<{ jumlah_tamu: number; biaya_pesta: number; bulan_menunggu: number }>;
    expect(skenario.map((s) => [s.jumlah_tamu, s.biaya_pesta, s.bulan_menunggu])).toEqual([
      [200, 108_500_000, 18],
      [250, 120_000_000, 20],
      [300, 135_000_000, 23],
    ]);
  });

  it('satu kalimat pajak yang dipecah AI menjadi dua butir hanya dihitung sekali', () => {
    const butir = (jenis: string, nilai: number | null, kutipan: string) => ({ jenis, nilai, kutipan, perlu_ditanyakan: false });
    const kalimat = 'Harga belum termasuk layanan dan pajak 15% dari total katering';
    const hasil = hitungUlangNominalSatuanDanPersen(
      [
        butir('Katering per tamu', 200_000, 'harga brosur Rp200.000 per tamu'),
        butir('Layanan katering', 15, kalimat),
        butir('Pajak', 15, 'pajak 15% dari total katering'),
        // dua biaya berbeda dari kalimat berbeda tetap dihitung keduanya
        butir('Transport', 500_000, 'Transport kru Rp500.000'),
        butir('Transport', 500_000, 'Transport alat Rp500.000'),
      ],
      300,
    );
    expect(hasil.map((b) => [b.jenis, b.nilai])).toEqual([
      ['katering', 60_000_000],
      ['layanan_pajak', 9_000_000],
      ['transport', 500_000],
      ['transport', 500_000],
    ]);
  });

  it('dampak KPR penawaran manual tidak menghitung harga paket sebagai biaya tambahan', async () => {
    const isi = 'Paket katering Rp200.000 per tamu. Genset Rp2.500.000.';
    const { layanan, akses } = siapkan(JSON.stringify({
      vendor_penuh: false,
      daftar_biaya: [
        { jenis: 'Paket katering', nilai: 200_000, kutipan: 'Paket katering Rp200.000 per tamu', perlu_ditanyakan: false },
        { jenis: 'Genset', nilai: 2_500_000, kutipan: 'Genset Rp2.500.000', perlu_ditanyakan: false },
      ],
    }));
    const r = await layanan.buatRencana(akses, {
      contoh: true, kota_kab: 'Kab. Bogor', batas_tunggu_bulan: 20, target_tamu: 300,
      harga_per_tamu: 200_000, kebutuhan_lain: 60_000_000, nama_calon_a: 'Dina', nama_calon_b: 'Raka',
    });
    const h = await layanan.terimaPenawaranManual(akses, r.id, { vendor_nama: 'Uji', kategori: 'katering', isi_chat_penawaran: isi });
    expect(h.dampak_kpr?.selisihBiayaPesta).toBe(2_500_000);
  });

  it('menghitung ulang pajak berpersen dan harga per tamu yang salah dari AI serta melengkapi pajak yang terlewat', () => {
    const isi = 'Katering Rp200.000 per tamu, belum termasuk pajak 15% dari total katering.';
    const butir = (jenis: string, nilai: number | null, kutipan: string) => ({ jenis, nilai, kutipan, perlu_ditanyakan: false });

    // Kasus 1: AI mengisi pajak Rp11.250.000 -> wajib dikoreksi jadi Rp9.000.000
    const kasus1 = hitungUlangNominalSatuanDanPersen(
      [
        butir('katering', 60_000_000, 'Katering Rp200.000 per tamu'),
        butir('layanan_pajak', 11_250_000, 'pajak 15% dari total katering'),
      ],
      300,
      isi,
    );
    expect(kasus1.map((b) => [b.jenis, b.nilai])).toEqual([
      ['katering', 60_000_000],
      ['layanan_pajak', 9_000_000],
    ]);

    // Kasus 2: AI melewatkan pajak sama sekali -> pajak Rp9.000.000 dilengkapi dari isiAsli
    const kasus2 = hitungUlangNominalSatuanDanPersen(
      [butir('katering', 200_000, 'Katering Rp200.000 per tamu')],
      300,
      isi,
    );
    expect(kasus2.map((b) => [b.jenis, b.nilai])).toEqual([
      ['katering', 60_000_000],
      ['layanan_pajak', 9_000_000],
    ]);

    // Kasus 3: AI mengisi harga paket Rp75.000.000 -> wajib dikoreksi jadi Rp60.000.000 (pajak tetap Rp9.000.000)
    const kasus3 = hitungUlangNominalSatuanDanPersen(
      [
        butir('katering', 75_000_000, 'Katering Rp200.000 per tamu'),
        butir('layanan_pajak', 11_250_000, 'pajak 15% dari total katering'),
      ],
      300,
      isi,
    );
    expect(kasus3.map((b) => [b.jenis, b.nilai])).toEqual([
      ['katering', 60_000_000],
      ['layanan_pajak', 9_000_000],
    ]);
  });
});
