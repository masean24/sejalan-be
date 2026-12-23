import { describe, expect, it } from 'vitest';
import { bersihkanFormatTeksPonsel } from '../../src/agen/pengatur.js';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import {
  bandingkanSkemaHunian,
  cariSolusiKompromi,
  hitungPembelianRumah,
  hitungSkorTransparansiVendor,
} from '../../src/hitung/hunian.js';

function buatAppUji() {
  const penyimpanan = new PenyimpananMemori();
  const app = buatAplikasi({
    penyimpanan,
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

describe('Mesin Hitung Hunian Fleksibel, Goal-Seeking Solver, & Skor Vendor', () => {
  it('menghitung cash keras (0% bunga, 0 cicilan) dan rumah second + biaya renovasi dengan presisi bulat', () => {
    const hasil = hitungPembelianRumah({
      jenis: 'cash_keras',
      kondisiRumah: 'rumah_second',
      tipeRumah: '45/72',
      hargaRumah: 480_000_000,
      biayaAwal: 30_000_000,
      biayaRenovasi: 30_000_000,
      uangMukaBp: 2000,
      tenorTahun: 15,
      bungaPromoBp: 700,
      lamaPromoTahun: 3,
      bungaLanjutBp: 1100,
      batasRasioBp: 3000,
      tabungan: 250_000_000,
      danaDarurat: 30_000_000,
      setoranBulanan: 10_000_000,
      gajiGabungan: 22_000_000,
      cicilanLain: 0,
      biayaPesta: 100_000_000,
      batasTungguBulan: 48,
    });

    expect(hasil.danaAwalTotal).toBe(540_000_000);
    expect(hasil.pinjaman).toBe(0);
    expect(hasil.cicilanAwal).toBe(0);
    expect(hasil.cicilanLanjut).toBe(0);
    expect(hasil.totalBungaEstimasi).toBe(0);
    // Sisa dana = 250jt - 30jt - 100jt = 120jt; kurang = 540jt - 120jt = 420jt -> 42 bulan
    expect(hasil.hasilPesta.bulanMenunggu).toBe(42);
    expect(hasil.layakKeseluruhan).toBe(true);
  });

  it('menghitung cash bertahap 36 bulan tanpa bunga bank secara deterministik', () => {
    const hasil = hitungPembelianRumah({
      jenis: 'cash_bertahap',
      kondisiRumah: 'rumah_jadi',
      tipeRumah: '36/60',
      hargaRumah: 420_000_000,
      biayaAwal: 24_000_000,
      biayaRenovasi: 0,
      uangMukaBp: 2000, // 20% = 84jt
      tenorTahun: 3,
      tenorBulan: 36,
      bungaPromoBp: 0,
      lamaPromoTahun: 0,
      bungaLanjutBp: 0,
      batasRasioBp: 3500,
      tabungan: 220_000_000,
      danaDarurat: 30_000_000,
      setoranBulanan: 6_000_000,
      gajiGabungan: 30_000_000,
      cicilanLain: 0,
      biayaPesta: 80_000_000,
      batasTungguBulan: 12,
    });

    expect(hasil.uangMuka).toBe(84_000_000);
    expect(hasil.pinjaman).toBe(336_000_000);
    // ceil(336_000_000 / 36) = 9_333_334
    expect(hasil.cicilanAwal).toBe(9_333_334);
    expect(hasil.cicilanLanjut).toBe(9_333_334);
    expect(hasil.totalBungaEstimasi).toBe(0);
    expect(hasil.ujiKejutBunga).toHaveLength(0);
    expect(hasil.layakKeseluruhan).toBe(true);
  });

  it('membandingkan 4 skema kepemilikan rumah dan menemukan solusi kompromi dengan goal-seeking solver', () => {
    const komparasi = bandingkanSkemaHunian({
      hargaRumah: 500_000_000,
      kondisiRumah: 'rumah_jadi',
      tipeRumah: '45/72',
      biayaAwal: 30_000_000,
      biayaRenovasi: 0,
      uangMukaBpSaatIni: 2000,
      tenorTahunKpr: 20,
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
      biayaPesta: 120_000_000,
      batasTungguBulan: 20,
    });

    expect(komparasi.map((k) => k.jenis)).toEqual([
      'biasa',
      'subsidi',
      'cash_bertahap',
      'cash_keras',
    ]);

    const solver = cariSolusiKompromi({
      tabungan: 180_000_000,
      danaDarurat: 30_000_000,
      setoranBulanan: 5_000_000,
      gajiGabungan: 13_500_000,
      cicilanLain: 0,
      jenisHunian: 'biasa',
      hargaRumah: 500_000_000,
      biayaAwal: 30_000_000,
      uangMukaBp: 2000,
      tenorTahun: 20,
      bungaPromoBp: 700,
      lamaPromoTahun: 3,
      bungaLanjutBp: 1100,
      batasRasioBp: 3000,
      targetTamuSaatIni: 300,
      hargaPerTamu: 200_000,
      kebutuhanLain: 60_000_000,
      persenPajakBp: 1500,
      biayaTetapTambahan: 2_500_000,
      biayaLembur: 3_500_000,
      batasTungguBulan: 20,
    });

    // Dengan pajak 15% + listrik 2,5jt + lembur 3,5jt di 300 tamu -> 23 bulan (lewat 20 bln)
    expect(solver.kondisi_saat_ini.lewat_batas_tunggu).toBe(true);
    // Goal-seeking solver harus menemukan tamu maksimal aman < 300 (sekitar 250 tamu)
    expect(solver.jalur_tamu_optimal.jumlah_tamu_maksimal_aman).toBeGreaterThan(200);
    expect(solver.jalur_tamu_optimal.jumlah_tamu_maksimal_aman).toBeLessThan(300);
    expect(solver.jalur_tamu_optimal.bulan_menunggu_optimal).toBeLessThanOrEqual(20);
    expect(solver.jalur_tambah_setoran.tambahan_setoran_bulanan).toBeGreaterThan(0);
  });

  it('menghitung skor transparansi vendor & menandai risiko kritis saat ada prompt injection', () => {
    const skor = hitungSkorTransparansiVendor({
      biaya: [
        { jenis: 'katering', nilai: 60_000_000, kutipan: 'katering 60jt', perlu_ditanyakan: false },
        { jenis: 'pajak_dan_layanan', nilai: 9_000_000, kutipan: 'pajak 15%', perlu_ditanyakan: false },
        { jenis: 'lembur', nilai: 3_500_000, kutipan: 'lembur 3,5jt', perlu_ditanyakan: false },
        { jenis: 'charge_vendor_luar', nilai: null, kutipan: 'charge menyesuaikan', perlu_ditanyakan: true },
      ],
      terdeteksiInjeksi: true,
      vendorPenuh: false,
    });

    expect(skor.skor).toBeLessThan(40);
    expect(skor.tingkat_risiko).toBe('kritis');
    expect(skor.pertanyaan_wajib.length).toBeGreaterThan(0);
  });
});

describe('Endpoint Katalog Rumah, Komparasi 4 Skema, SSE Streaming, & Ko-Pilot Interaktif', () => {
  it('melayani GET /api/rumah/katalog publik dengan filter kota, kondisi rumah_second, tipe, dan skema', async () => {
    const { app } = buatAppUji();

    const resSemua = await app.request('/api/rumah/katalog');
    expect(resSemua.status).toBe(200);
    const jsonSemua = (await resSemua.json()) as { data: { jumlah: number } };
    expect(jsonSemua.data.jumlah).toBeGreaterThanOrEqual(30);

    const resDepokSecond = await app.request(
      '/api/rumah/katalog?kota_kab=Kota%20Depok&kondisi=rumah_second&tipe_rumah=45/72',
    );
    expect(resDepokSecond.status).toBe(200);
    const jsonDepok = (await resDepokSecond.json()) as {
      data: { jumlah: number; daftar: Array<{ kota_kab: string; kondisi: string; tipe_rumah: string; estimasi_renovasi_min: number }> };
    };
    expect(jsonDepok.data.jumlah).toBeGreaterThanOrEqual(1);
    expect(jsonDepok.data.daftar[0]?.kondisi).toBe('rumah_second');
    expect(jsonDepok.data.daftar[0]?.estimasi_renovasi_min).toBeGreaterThan(0);

    const resSubsidi = await app.request('/api/rumah/katalog?skema=subsidi');
    const jsonSub = (await resSubsidi.json()) as {
      data: { daftar: Array<{ harga_maks: number }> };
    };
    expect(jsonSub.data.daftar.every((r) => r.harga_maks <= 185_000_000)).toBe(true);
  });

  it('menjalankan Dewan 3 Sub-Agen + Live SSE Streaming + Ko-Pilot What-If tanpa membocorkan batas_rahasia', async () => {
    const { app } = buatAppUji();
    const token = 'user-v2-test';

    const resBuat = await app.request('/api/rencana', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contoh: true }),
    });
    const rencana = (
      (await resBuat.json()) as {
        data: { id: string; pihak: Array<{ id: string; peran: string }> };
      }
    ).data;
    const calonB = rencana.pihak.find((p) => p.peran === 'calon_b')!;

    // Pasang angka batas_rahasia unik agar terverifikasi tidak pernah bocor di SSE maupun Ko-Pilot
    await app.request(`/api/rencana/${rencana.id}/masukan`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pihak_id: calonB.id,
        wajib: ['Cicilan rumah aman <= 30% gaji'],
        bisa_ditawar: ['Acara selesai sebelum 21.00'],
        batas_rahasia: 117_777_777,
      }),
    });

    // 1. Uji SSE Streaming di DRAF -> harus memancarkan langkah_mulai, sub_agen, gerbang_manusia, selesai
    const resStream = await app.request(`/api/rencana/${rencana.id}/agen/stream`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ instruksi: 'Analisis lengkap dengan Dewan 3 Sub-Agen' }),
    });
    expect(resStream.status).toBe(200);
    expect(resStream.headers.get('content-type')).toContain('text/event-stream');
    const bodySse = await resStream.text();
    expect(bodySse).toContain('event: langkah_mulai');
    expect(bodySse).toContain('event: sub_agen');
    expect(bodySse).toContain('event: gerbang_manusia');
    expect(bodySse).toContain('event: selesai');
    expect(bodySse).toContain('penjaga_hunian');
    expect(bodySse).toContain('mediator_pasangan');
    expect(bodySse).not.toContain('125000000');
    expect(bodySse).not.toContain('117777777');
    expect(bodySse).not.toContain('batas_rahasia');

    // 2. Uji Ko-Pilot Interaktif SAAT TERTAHAN DI MENUNGGU_BATAS (tidak mati kutu!)
    const resTanya = await app.request(`/api/rencana/${rencana.id}/agen/tanya`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pertanyaan:
          'Kalau kami ga mau KPR bank, pengen beli rumah second tipe 45/72 di Depok pakai cash bertahap atau tunai gimana?',
      }),
    });
    expect(resTanya.status).toBe(200);
    const teksTanya = await resTanya.text();
    expect(teksTanya).not.toContain('125000000');
    expect(teksTanya).not.toContain('117777777');
    expect(teksTanya).not.toContain('batas_rahasia');
    const jsonTanya = JSON.parse(teksTanya) as {
      data: {
        status_rencana: string;
        alat_dipanggil: Array<{ alat: string }>;
        aksi_disarankan: Array<{ id: string; endpoint?: string }>;
      };
    };
    expect(jsonTanya.data.status_rencana).toBe('MENUNGGU_BATAS');
    expect(jsonTanya.data.alat_dipanggil.map((a) => a.alat)).toContain('cari_katalog_rumah');
    expect(jsonTanya.data.alat_dipanggil.map((a) => a.alat)).toContain(
      'bandingkan_skema_beli_rumah',
    );
    expect(jsonTanya.data.aksi_disarankan.length).toBeGreaterThan(0);

    // 3. Uji GET /komparasi-skema-rumah dan simpan opsi rumah_second + cash_bertahap
    const resKomp = await app.request(
      `/api/rencana/${rencana.id}/komparasi-skema-rumah?tenor_cash_bertahap_bulan=48`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(resKomp.status).toBe(200);
    const jsonKomp = (await resKomp.json()) as {
      data: { perbandingan: Array<{ jenis: string }> };
    };
    expect(jsonKomp.data.perbandingan).toHaveLength(4);

    const resUbahKpr = await app.request(`/api/rencana/${rencana.id}/kpr`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jenis: 'cash_bertahap',
        kondisi_rumah: 'rumah_second',
        tipe_rumah: '45/72',
        harga_rumah: 520_000_000,
        biaya_awal: 30_000_000,
        biaya_renovasi: 30_000_000,
        uang_muka_bp: 2000,
        tenor_tahun: 3,
        tenor_bulan: 36,
        bunga_promo_bp: 0,
        lama_promo_tahun: 0,
        bunga_lanjut_bp: 0,
        batas_rasio_bp: 3000,
      }),
    });
    expect(resUbahKpr.status).toBe(200);
  });

  it('menjalankan Self-Correction Loop (Before -> After) & Perisai Keamanan saat membedah penawaran vendor', async () => {
    const { app } = buatAppUji();
    const token = 'user-self-corr';

    const resBuat = await app.request('/api/rencana', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contoh: true }),
    });
    const rencana = (
      (await resBuat.json()) as {
        data: { id: string; versi: number; pihak: Array<{ id: string; peran: string }> };
      }
    ).data;
    const calonA = rencana.pihak.find((p) => p.peran === 'calon_a')!;
    const calonB = rencana.pihak.find((p) => p.peran === 'calon_b')!;

    // Langkah 1: DRAF -> MENUNGGU_BATAS
    await app.request(`/api/rencana/${rencana.id}/agen/jalankan`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });

    // Gerbang 1: 2 calon setuju batas_pesta
    for (const p of [calonA, calonB]) {
      await app.request(`/api/rencana/${rencana.id}/persetujuan`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pihak_id: p.id,
          versi: rencana.versi,
          objek: 'batas_pesta',
          keputusan: 'setuju',
        }),
      });
    }

    // Langkah 2: MENYUSUN_PESAN -> MENUNGGU_IZIN_KIRIM (dengan multi-vendor kandidat)
    const resPesan = await app.request(`/api/rencana/${rencana.id}/agen/jalankan`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const jsonPesan = (await resPesan.json()) as {
      data: {
        data: { draf_pesan: { id: string }; vendor_kandidat: unknown[] };
      };
    };
    expect(jsonPesan.data.data.vendor_kandidat.length).toBeGreaterThan(0);
    const pesanId = jsonPesan.data.data.draf_pesan.id;

    // Gerbang 2: 2 calon setuju pesan_vendor
    for (const p of [calonA, calonB]) {
      await app.request(`/api/rencana/${rencana.id}/persetujuan`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pihak_id: p.id,
          versi: rencana.versi,
          objek: 'pesan_vendor',
          objek_id: pesanId,
          keputusan: 'setuju',
        }),
      });
    }

    // Kirim pesan idempoten -> MEMERIKSA_BIAYA
    await app.request(`/api/pesan/${pesanId}/kirim`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `kirim-${pesanId}`,
      },
      body: JSON.stringify({}),
    });

    // Langkah 3 via SSE: MEMERIKSA_BIAYA -> Self-Correction Loop -> MENUNGGU_KUNCI
    const resPeriksa = await app.request(`/api/rencana/${rencana.id}/agen/stream`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const teksSse = await resPeriksa.text();
    expect(teksSse).toContain('event: perisai_keamanan');
    expect(teksSse).toContain('event: revisi_mandiri');
    expect(teksSse).toContain('event: gerbang_manusia');
    expect(teksSse).toContain('skor_transparansi');
    expect(teksSse).toContain('draf_balasan_wa');
  });

  it('regresi audit FE: cash_bertahap tidak disebut aman, sisaPinjamanSetelahPromo akurat, nama Perempuan/Laki-Laki, dan format teks biasa', async () => {
    // 1. cariSolusiKompromi pada cash_bertahap 36 bulan (cicilan Rp11.111.112 / gaji Rp13.500.000)
    const solusi = cariSolusiKompromi({
      tabungan: 180_000_000,
      danaDarurat: 30_000_000,
      setoranBulanan: 5_000_000,
      gajiGabungan: 13_500_000,
      cicilanLain: 0,
      jenisHunian: 'cash_bertahap',
      hargaRumah: 500_000_000,
      biayaAwal: 30_000_000,
      uangMukaBp: 2000,
      tenorTahun: 3,
      tenorBulan: 36,
      bungaPromoBp: 0,
      lamaPromoTahun: 0,
      bungaLanjutBp: 0,
      batasRasioBp: 3000,
      targetTamuSaatIni: 300,
      hargaPerTamu: 200_000,
      kebutuhanLain: 60_000_000,
      batasTungguBulan: 20,
    });
    expect(solusi.kondisi_saat_ini.lewat_batas_rasio).toBe(true);
    expect(solusi.jalur_tamu_optimal.ringkasan.toLowerCase()).not.toContain('aman');
    expect(solusi.jalur_tamu_optimal.ringkasan).toMatch(/harga rumah|uang muka|tenor/i);

    // 2. sisaPinjamanSetelahPromo dari hitungKpr (Rp369.339.177, bukan Rp400.000.000) & nama demo Perempuan/Laki-Laki
    const { app } = buatAppUji();
    const token = 'uji-regresi-audit-fe';
    const resBuat = await app.request('/api/rencana', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contoh: true }),
    });
    const buatJson = (await resBuat.json()) as {
      data: { id: string; pihak: Array<{ peran: string; nama: string }> };
    };
    const calonA = buatJson.data.pihak.find((p) => p.peran === 'calon_a');
    const calonB = buatJson.data.pihak.find((p) => p.peran === 'calon_b');
    expect(calonA?.nama).toBe('Perempuan');
    expect(calonB?.nama).toBe('Laki-Laki');

    const resSkenario = await app.request(`/api/rencana/${buatJson.data.id}/skenario`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const skenarioJson = (await resSkenario.json()) as {
      data: { kpr: { pinjaman: number; sisaPinjamanSetelahPromo: number } };
    };
    expect(skenarioJson.data.kpr.pinjaman).toBe(400_000_000);
    expect(skenarioJson.data.kpr.sisaPinjamanSetelahPromo).toBe(369_339_177);

    // 3. bersihkanFormatTeksPonsel membuang heading Markdown, garis tabel, bold, dan emoji
    const kotor = '## Ringkasan 🎯\n**Hasil:** Rp120 juta\n|---|---|\n- Aman untuk 250 tamu ✅';
    const bersih = bersihkanFormatTeksPonsel(kotor);
    expect(bersih).not.toContain('##');
    expect(bersih).not.toContain('**');
    expect(bersih).not.toContain('|---|');
    expect(bersih).not.toContain('🎯');
    expect(bersih).not.toContain('✅');
    expect(bersih).toContain('Hasil: Rp120 juta');
  });
});
