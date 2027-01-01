import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import { LayananSejalan } from '../../src/layanan/inti.js';

type Json = Record<string, unknown>;
type Pihak = { id: string; peran: string; nama: string };
type Rencana = {
  id: string;
  versi: number;
  status: string;
  mode_demo: boolean;
  peran_saya: string | null;
  pihak: Pihak[];
  skenario: Array<{ id: string; jumlah_tamu: number; biaya_pesta: number; bulan_menunggu: number | null }>;
  pesan_vendor: Array<{ id: string; arah: string; status: string; putaran: number; saluran: string }>;
};

const RAHASIA_SVIX = `whsec_${Buffer.from('kunci-uji-audit-inti').toString('base64')}`;
const GEDUNG_BOGOR = '11111111-1111-4111-8111-111111111102';

const gagalLlm = async () => {
  throw new Error('AI offline di CI');
};

function headerSvix(isi: string, id = 'msg_audit_1', waktu = Math.floor(Date.now() / 1000)) {
  const kunci = Buffer.from(RAHASIA_SVIX.slice(6), 'base64');
  const tanda = createHmac('sha256', kunci).update(`${id}.${waktu}.${isi}`).digest('base64');
  return { 'svix-id': id, 'svix-timestamp': String(waktu), 'svix-signature': `v1,${tanda}` };
}

function siapkan() {
  const penyimpanan = new PenyimpananMemori();
  const llm = new PenyediaLlmGanda(gagalLlm, gagalLlm, false);
  const layanan = new LayananSejalan(penyimpanan, llm);
  const app = buatAplikasi({
    penyimpanan,
    llm,
    verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
    asalDiizinkan: ['http://localhost:3000'],
  });

  const minta = async <T = Json>(
    method: string,
    jalur: string,
    token: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ) => {
    const res = await app.request(jalur, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const teks = await res.text();
    const json = JSON.parse(teks) as { ok: boolean; data: T; kode?: string; pesan?: string };
    return { status: res.status, teks, ...json };
  };

  const baca = async (id: string, token = 'pemilik') =>
    (await minta<Rencana>('GET', `/api/rencana/${id}`, token)).data;

  const setujui = async (
    id: string,
    objek: 'batas_pesta' | 'pesan_vendor' | 'rencana_akhir',
    objekId?: string,
    tokenA = 'pemilik',
    tokenB = 'pemilik',
  ) => {
    const r = await baca(id, tokenA);
    for (const [peran, tok] of [
      ['calon_a', tokenA],
      ['calon_b', tokenB],
    ] as const) {
      const pihak = r.pihak.find((p) => p.peran === peran)!;
      const res = await minta('POST', `/api/rencana/${id}/persetujuan`, tok, {
        pihak_id: pihak.id,
        versi: r.versi,
        objek,
        ...(objekId ? { objek_id: objekId } : {}),
        keputusan: 'setuju',
      });
      expect(res.status, res.pesan).toBe(201);
    }
  };

  const buatRencanaNyataBerdua = async () => {
    const buat = await minta<Rencana>('POST', '/api/rencana', 'pemilik', {
      contoh: false,
      nama_calon_a: 'Alya',
      nama_calon_b: 'Bima',
      kota_kab: 'Kab. Bogor',
      target_tamu: 250,
      harga_per_tamu: 200_000,
      biaya_gedung: 20_000_000,
      kebutuhan_lain: 30_000_000,
      batas_tunggu_bulan: 20,
    });
    expect(buat.status).toBe(201);
    const id = buat.data.id;
    const und = await minta<{ kode: string }>('POST', `/api/rencana/${id}/undangan-pasangan`, 'pemilik');
    expect(und.status).toBe(201);
    const gab = await minta('POST', '/api/rencana/gabung', 'pasangan', { kode: und.data.kode });
    expect(gab.status).toBe(200);
    await minta('PUT', `/api/rencana/${id}/profil`, 'pemilik', {
      tabungan: 180_000_000,
      dana_darurat: 30_000_000,
      setoran_bulanan: 5_000_000,
      gaji_gabungan: 13_500_000,
      cicilan_lain: 0,
    });
    await minta('PUT', `/api/rencana/${id}/kpr`, 'pemilik', {
      harga_rumah: 500_000_000,
      biaya_awal: 30_000_000,
    });
    return { id, rencana: await baca(id) };
  };

  const buatRencanaTerkunci = async () => {
    const buat = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });
    const id = buat.data.id;
    await minta('POST', `/api/rencana/${id}/agen/jalankan`, 'pemilik', {});
    await setujui(id, 'batas_pesta');
    const susun = await minta<{ data: { draf_pesan: { id: string } } }>(
      'POST',
      `/api/rencana/${id}/agen/jalankan`,
      'pemilik',
      {},
    );
    const pesanId = susun.data.data.draf_pesan.id;
    await setujui(id, 'pesan_vendor', pesanId);
    await minta('POST', `/api/pesan/${pesanId}/kirim`, 'pemilik', {}, { 'Idempotency-Key': `k-${pesanId}` });
    await minta('POST', `/api/rencana/${id}/agen/jalankan`, 'pemilik', {});
    const siap = await baca(id);
    const skenarioAman = siap.skenario.find((s) => s.jumlah_tamu === 200)!;
    await setujui(id, 'rencana_akhir', skenarioAman.id);
    const kunci = await minta('POST', `/api/rencana/${id}/kunci`, 'pemilik', { versi: siap.versi });
    expect(kunci.status, kunci.pesan).toBe(200);
    return { id, rencana: await baca(id) };
  };

  return { app, penyimpanan, layanan, minta, baca, setujui, buatRencanaNyataBerdua, buatRencanaTerkunci };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('komparasi-skema-rumah & komparasi-dp: tenor_bulan, FLPP gaji > 14jt, biaya_renovasi', () => {
  it('tanpa query tenor_cash_bertahap_bulan memakai kpr.tenor_bulan (bukan default 36)', async () => {
    const { minta } = siapkan();
    const buat = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });
    const id = buat.data.id;
    await minta('PUT', `/api/rencana/${id}/kpr`, 'pemilik', {
      jenis: 'cash_bertahap',
      harga_rumah: 500_000_000,
      biaya_awal: 30_000_000,
      uang_muka_bp: 2000,
      tenor_bulan: 60,
    });

    const res = await minta<{
      perbandingan: Array<{ jenis: string; tenor_bulan: number; cicilan_lanjut: number }>;
    }>('GET', `/api/rencana/${id}/komparasi-skema-rumah`, 'pemilik');
    expect(res.status).toBe(200);
    const bertahap = res.data.perbandingan.find((p) => p.jenis === 'cash_bertahap')!;
    expect(bertahap.tenor_bulan).toBe(60);
    // Pinjaman 400jt / 60 bulan = 6.666.667 (bukan 11.111.112 untuk 36 bulan)
    expect(bertahap.cicilan_lanjut).toBeLessThan(7_000_000);
  });

  it('menolak kelayakan KPR Subsidi FLPP pada komparasi-skema-rumah jika gaji gabungan > Rp14 juta', async () => {
    const { minta } = siapkan();
    const buat = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });
    const id = buat.data.id;
    await minta('PUT', `/api/rencana/${id}/profil`, 'pemilik', {
      tabungan: 220_000_000,
      dana_darurat: 30_000_000,
      setoran_bulanan: 10_000_000,
      gaji_gabungan: 25_000_000,
      cicilan_lain: 0,
    });
    await minta('PUT', `/api/rencana/${id}/kpr`, 'pemilik', {
      jenis: 'biasa',
      kondisi_rumah: 'baru_developer',
      harga_rumah: 185_000_000,
      biaya_awal: 10_000_000,
      uang_muka_bp: 2000,
    });

    const res = await minta<{
      rekomendasi_terbaik: string;
      perbandingan: Array<{ jenis: string; layak_keseluruhan: boolean; risiko: string[] }>;
    }>('GET', `/api/rencana/${id}/komparasi-skema-rumah`, 'pemilik');
    expect(res.status).toBe(200);
    const subsidi = res.data.perbandingan.find((p) => p.jenis === 'subsidi')!;
    expect(subsidi.layak_keseluruhan).toBe(false);
    expect(res.data.rekomendasi_terbaik).not.toBe('subsidi');
  });

  it('menyertakan biaya_renovasi pada komparasi-dp dan terimaPenawaranManual, serta mendukung cash_bertahap', async () => {
    const { minta } = siapkan();
    const buat = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });
    const id = buat.data.id;
    await minta('PUT', `/api/rencana/${id}/kpr`, 'pemilik', {
      jenis: 'biasa',
      kondisi_rumah: 'rumah_second',
      harga_rumah: 500_000_000,
      biaya_awal: 30_000_000,
      biaya_renovasi: 30_000_000,
      uang_muka_bp: 2000,
    });

    const sk = await minta<{ skenario: Array<{ jumlah_tamu: number; bulan_menunggu: number }> }>(
      'POST',
      `/api/rencana/${id}/skenario`,
      'pemilik',
      {},
    );
    const bulanSkenario300 = sk.data.skenario.find((s) => s.jumlah_tamu === 300)!.bulan_menunggu;
    expect(bulanSkenario300).toBe(26);

    const dp = await minta<{
      perbandingan: Array<{ uang_muka_bp: number; dana_awal_kpr: number; bulan_menunggu: number }>;
    }>('GET', `/api/rencana/${id}/komparasi-dp`, 'pemilik');
    expect(dp.status).toBe(200);
    const dp20 = dp.data.perbandingan.find((p) => p.uang_muka_bp === 2000)!;
    expect(dp20.dana_awal_kpr).toBe(160_000_000);
    expect(dp20.bulan_menunggu).toBe(26);

    const manual = await minta<{ dampak_kpr: { bulanSebelum: number; bulanSesudah: number } }>(
      'POST',
      `/api/rencana/${id}/penawaran-manual`,
      'pemilik',
      {
        vendor_nama: 'Katering Uji',
        kategori: 'katering',
        isi_chat_penawaran: 'Paket prasmanan Rp200.000 per tamu. Biaya listrik genset Rp5.000.000.',
      },
    );
    expect(manual.status).toBe(201);
    expect(manual.data.dampak_kpr.bulanSebelum).toBe(26);
    expect(manual.data.dampak_kpr.bulanSesudah).toBe(27);

    // Cek cash_bertahap: tanpa bunga bank & tanpa uji kejut bunga
    await minta('PUT', `/api/rencana/${id}/kpr`, 'pemilik', {
      jenis: 'cash_bertahap',
      harga_rumah: 500_000_000,
      biaya_awal: 30_000_000,
      biaya_renovasi: 10_000_000,
      uang_muka_bp: 2000,
      tenor_bulan: 48,
    });
    const dpBertahap = await minta<{
      perbandingan: Array<{ uang_muka_bp: number; uji_kejut_bunga: unknown[]; cicilan_masa_promo: number; cicilan_setelah_promo: number }>;
    }>('GET', `/api/rencana/${id}/komparasi-dp`, 'pemilik');
    const baris20 = dpBertahap.data.perbandingan.find((p) => p.uang_muka_bp === 2000)!;
    expect(baris20.uji_kejut_bunga).toEqual([]);
    expect(baris20.cicilan_masa_promo).toBe(baris20.cicilan_setelah_promo);
  });
});

describe('GET /api/rencana/:id/opsi-vendor & susunVendor', () => {
  it('mendukung pratinjau ?kota_kab=, harga brosur jujur berbeda antar kandidat simulasi, dan Mode Nyata kandidat_simulasi kosong', async () => {
    const { minta, layanan } = siapkan();
    const demo = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });

    // 1. Pratinjau kota lain sebelum simpan
    const depok = await minta<{
      kota_kab: string;
      acuan_vendor_nyata: Array<{ kategori: string }>;
      kandidat_simulasi: Array<{ kota_kab: string }>;
    }>('GET', `/api/rencana/${demo.data.id}/opsi-vendor?kota_kab=Kota%20Depok&kategori=gedung`, 'pemilik');
    expect(depok.status).toBe(200);
    expect(depok.data.kota_kab).toBe('Kota Depok');
    expect(depok.data.acuan_vendor_nyata.length).toBeGreaterThan(0);
    expect(depok.data.kandidat_simulasi.every((k) => k.kota_kab === 'Kota Depok')).toBe(true);

    // 2. Kandidat simulasi Kab. Bogor memakai harga brosur pokok yang jujur & terdiferensiasi
    const bogor = await minta<{
      kandidat_simulasi: Array<{ nama: string; kategori: string; perkiraan_total_min: number | null }>;
      acuan_vendor_nyata: Array<{ kategori: string; alasan_kriteria: string }>;
    }>('GET', `/api/rencana/${demo.data.id}/opsi-vendor`, 'pemilik');
    expect(bogor.status).toBe(200);
    const kateringSim = bogor.data.kandidat_simulasi.filter((k) => k.kategori === 'katering');
    expect(new Set(kateringSim.map((k) => k.perkiraan_total_min)).size).toBeGreaterThanOrEqual(2);
    const gedungSim = bogor.data.kandidat_simulasi.find((k) => k.kategori === 'gedung')!;
    expect(gedungSim.perkiraan_total_min).toBe(28_000_000);

    // 3. Kategori non-katering/gedung dinilai terhadap sisa anggaran non-katering/gedung
    const woAcuan = bogor.data.acuan_vendor_nyata.find((a) => a.kategori === 'wo')!;
    expect(woAcuan.alasan_kriteria).toContain('sisa anggaran non-katering/gedung');

    // 4. Mode Nyata tanpa profil dana: kandidat_simulasi = [] dan sesuai_batas = false (tanpa hardcode 120jt)
    const nyata = await minta<Rencana>('POST', '/api/rencana', 'pemilik', {
      contoh: false,
      kota_kab: 'Kab. Bogor',
      target_tamu: 300,
    });
    const opsiNyata = await minta<{
      batas_anggaran_pesta: number | null;
      kandidat_simulasi: unknown[];
      kombinasi_paket: Array<{ sesuai_batas: boolean }>;
    }>('GET', `/api/rencana/${nyata.data.id}/opsi-vendor`, 'pemilik');
    expect(opsiNyata.status).toBe(200);
    expect(opsiNyata.data.batas_anggaran_pesta).toBeNull();
    expect(opsiNyata.data.kandidat_simulasi).toEqual([]);
    expect(opsiNyata.data.kombinasi_paket.every((p) => p.sesuai_batas === false)).toBe(true);

    // 5. susunVendor tidak double-count WO bila gedung sudah termasuk WO (Masjid Jami Baiturrahman Kab. Bogor)
    const paketBogor = await layanan.susunVendor('Kab. Bogor', 300, 120_000_000);
    const paketMasjid = paketBogor.kombinasi.find((k) =>
      k.rincian.some((r) => /sudah termasuk wo/i.test(r.catatan)),
    );
    expect(paketMasjid).toBeDefined();
    expect(paketMasjid!.rincian.some((r) => r.kategori === 'wo')).toBe(false);
  });
});

describe('vendor_pilihan Mode Demo, negosiasi lanjutan, cariBenturan, & aturUlangDemo', () => {
  it('vendor_pilihan gedung pada Mode Demo dengan saluran simulasi tidak dibajak ke Rasa Asri Catering', async () => {
    const { minta, setujui } = siapkan();
    const demo = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });
    const id = demo.data.id;
    await minta('POST', `/api/rencana/${id}/agen/jalankan`, 'pemilik', {});
    await setujui(id, 'batas_pesta');

    const susun = await minta<{ data: { draf_pesan: { id: string; vendor_id: string | null; vendor_nama_bebas: string } } }>(
      'POST',
      `/api/rencana/${id}/agen/jalankan`,
      'pemilik',
      {
        vendor_pilihan: {
          vendor_nama: 'Balai Kemuning Bogor',
          kategori: 'gedung',
          saluran: 'simulasi',
        },
      },
    );
    expect(susun.status, susun.pesan).toBe(200);
    const draf = susun.data.data.draf_pesan;
    expect(draf.vendor_id).toBeNull();
    expect(draf.vendor_nama_bebas).toBe('Balai Kemuning Bogor');

    await setujui(id, 'pesan_vendor', draf.id);
    const kirim = await minta<{
      penawaran: { vendor_nama: string; kategori: string; isi_asli: string };
    }>('POST', `/api/pesan/${draf.id}/kirim`, 'pemilik', {}, { 'Idempotency-Key': `vp-${draf.id}` });
    expect(kirim.status, kirim.pesan).toBe(200);
    expect(kirim.data.penawaran.vendor_nama).toBe('Balai Kemuning Bogor');
    expect(kirim.data.penawaran.kategori).toBe('gedung');
    expect(kirim.data.penawaran.isi_asli).toContain('Balai Kemuning Bogor');
    expect(kirim.data.penawaran.isi_asli).not.toContain('Rasa Asri');
  });

  it('buatDrafNegosiasiLanjutan menolak batas_rahasia/tabungan di catatan_tambahan dan mewarisi saluran simulasi di Mode Demo 1-vendor', async () => {
    const { minta, setujui } = siapkan();
    const demo = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });
    const id = demo.data.id;
    await minta('POST', `/api/rencana/${id}/agen/jalankan`, 'pemilik', {});
    await setujui(id, 'batas_pesta');

    const susun = await minta<{ data: { draf_pesan: { id: string } } }>(
      'POST',
      `/api/rencana/${id}/agen/jalankan`,
      'pemilik',
      { vendor_ids: [GEDUNG_BOGOR] },
    );
    const pesanId = susun.data.data.draf_pesan.id;
    await setujui(id, 'pesan_vendor', pesanId);
    await minta('POST', `/api/pesan/${pesanId}/kirim`, 'pemilik', {}, { 'Idempotency-Key': `g-${pesanId}` });
    await minta('POST', `/api/rencana/${id}/agen/jalankan`, 'pemilik', {});

    // Catatan mengandung batas rahasia (125000000) -> ditolak 400
    const bocor = await minta('POST', `/api/rencana/${id}/pesan/nego`, 'pemilik', {
      catatan_tambahan: 'Batas maksimal kami sebenarnya 125.000.000 ya kak.',
    });
    expect(bocor.status).toBe(400);

    // Tanpa saluran eksplisit -> mewarisi 'simulasi' dari pesan gedung sebelumnya
    const aman = await minta<{ draf_pesan: { saluran: string }; putaran: number }>(
      'POST',
      `/api/rencana/${id}/pesan/nego`,
      'pemilik',
      { catatan_tambahan: 'Mohon diskon paket gedungnya.' },
    );
    expect(aman.status).toBe(201);
    expect(aman.data.draf_pesan.saluran).toBe('simulasi');
    expect(aman.data.putaran).toBe(2);
  });

  it('cariBenturan menyaring skenario versi terkini, aturUlangDemo mengembalikan peran_saya, dan buatDrafPesan menaikkan putaran', async () => {
    const { minta, layanan, setujui } = siapkan();
    const demo = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });
    const id = demo.data.id;
    await minta('POST', `/api/rencana/${id}/skenario`, 'pemilik', {});
    await minta('PUT', `/api/rencana/${id}/pesta`, 'pemilik', {
      target_tamu: 500,
      harga_per_tamu: 200_000,
      biaya_gedung: 25_000_000,
      kebutuhan_lain: 35_000_000,
    });
    const benturan = await layanan.cariBenturan({ userId: 'pemilik' }, id);
    expect(benturan.biaya_acuan).toBe(160_000_000);
    expect(benturan.benturan.some((b) => b.kode === 'MELEWATI_DANA_TERSEDIA')).toBe(true);

    const reset = await minta<Rencana>('POST', `/api/rencana/${id}/atur-ulang`, 'pemilik', {});
    expect(reset.status).toBe(200);
    expect(reset.data.peran_saya).toBe('calon_a');

    // buatDrafPesan menaikkan putaran bila pesan ke vendor sama sudah terkirim
    await minta('POST', `/api/rencana/${id}/agen/jalankan`, 'pemilik', {});
    await setujui(id, 'batas_pesta');
    const p1 = await minta<{ id: string; putaran: number }>('POST', `/api/rencana/${id}/pesan`, 'pemilik', {
      saluran: 'portal_vendor',
      vendor_nama_bebas: 'Catering Melati',
      isi: 'Halo Catering Melati, mohon rincian harga untuk 300 tamu.',
    });
    expect(p1.data.putaran).toBe(1);
    await setujui(id, 'pesan_vendor', p1.data.id);
    await minta('POST', `/api/pesan/${p1.data.id}/kirim`, 'pemilik', {}, { 'Idempotency-Key': `p1-${p1.data.id}` });

    // Persetujuan pada pesan yang sudah terkirim ditolak 409
    const rKini = await minta<Rencana>('GET', `/api/rencana/${id}`, 'pemilik');
    const setujuUlang = await minta('POST', `/api/rencana/${id}/persetujuan`, 'pemilik', {
      pihak_id: rKini.data.pihak[0]!.id,
      versi: rKini.data.versi,
      objek: 'pesan_vendor',
      objek_id: p1.data.id,
      keputusan: 'setuju',
    });
    expect(setujuUlang.status).toBe(409);

    const p2 = await minta<{ id: string; putaran: number }>('POST', `/api/rencana/${id}/pesan`, 'pemilik', {
      saluran: 'portal_vendor',
      vendor_nama_bebas: 'Catering Melati',
      isi: 'Halo Catering Melati, ini pertanyaan lanjutan kami ya.',
    });
    expect(p2.data.putaran).toBe(2);
  });
});

describe('Immutabilitas TERKUNCI, isolasi Portal Vendor, & validasi ketat Webhook Resend', () => {
  it('menolak seluruh mutasi (skenario, persetujuan, penawaran-manual, tautan-keluarga, portal, webhook) saat TERKUNCI', async () => {
    const { minta, buatRencanaTerkunci } = siapkan();
    const { id, rencana } = await buatRencanaTerkunci();
    const kodePortal = (
      await minta<{ kode_portal: string }>('POST', `/api/rencana/${id}/portal-vendor/kode`, 'pemilik')
    ).data.kode_portal;

    expect((await minta('POST', `/api/rencana/${id}/skenario`, 'pemilik', {})).status).toBe(409);
    expect(
      (
        await minta('POST', `/api/rencana/${id}/persetujuan`, 'pemilik', {
          pihak_id: rencana.pihak[0]!.id,
          versi: rencana.versi,
          objek: 'rencana_akhir',
          keputusan: 'ubah',
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await minta('POST', `/api/rencana/${id}/penawaran-manual`, 'pemilik', {
          vendor_nama: 'Vendor Uji',
          kategori: 'katering',
          isi_chat_penawaran: 'Paket prasmanan Rp180.000 per tamu all-in.',
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await minta('POST', `/api/rencana/${id}/tautan-keluarga`, 'pemilik', {
          nama: 'Orang Tua',
        })
      ).status,
    ).toBe(409);
    expect(
      (await minta('GET', '/api/portal-vendor/ruang', '', undefined, { 'X-Kode-Portal': kodePortal }))
        .status,
    ).toBe(409);
    expect(
      (
        await minta('POST', '/api/portal-vendor/balas', '', {
          kode: kodePortal,
          vendor_nama: 'Vendor Uji',
          kategori: 'katering',
          isi_balasan: 'Halo, berikut penawaran kami Rp180.000 per tamu.',
        })
      ).status,
    ).toBe(409);

    vi.stubEnv('RESEND_WEBHOOK_SECRET', 'rahasia-terkunci');
    const wh = await minta(
      'POST',
      '/api/webhook/email-vendor',
      '',
      {
        from: 'sales@vendor.test',
        to: [`balas+${id}@sejalan.test`],
        subject: 'Re: Penawaran',
        text: 'Paket Rp180.000 per tamu.',
      },
      { 'x-sejalan-webhook-secret': 'rahasia-terkunci' },
    );
    expect(wh.status).toBe(409);
  });

  it('Portal Vendor mengisolasi total dari pesan simulasi (tidak membocorkan thread simulasi)', async () => {
    const { minta, setujui } = siapkan();
    const demo = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });
    const id = demo.data.id;
    await minta('POST', `/api/rencana/${id}/agen/jalankan`, 'pemilik', {});
    await setujui(id, 'batas_pesta');
    const susun = await minta<{ data: { draf_pesan: { id: string } } }>(
      'POST',
      `/api/rencana/${id}/agen/jalankan`,
      'pemilik',
      {},
    );
    const pesanSimId = susun.data.data.draf_pesan.id;
    await setujui(id, 'pesan_vendor', pesanSimId);
    await minta('POST', `/api/pesan/${pesanSimId}/kirim`, 'pemilik', {}, { 'Idempotency-Key': `sim-${pesanSimId}` });

    const kode = (
      await minta<{ kode_portal: string }>('POST', `/api/rencana/${id}/portal-vendor/kode`, 'pemilik')
    ).data.kode_portal;
    const ruang = await minta<{ vendor_nama: string | null; pesan: unknown[] }>(
      'GET',
      '/api/portal-vendor/ruang',
      '',
      undefined,
      { 'X-Kode-Portal': kode },
    );
    expect(ruang.status).toBe(200);
    expect(ruang.data.vendor_nama).toBeNull();
    expect(ruang.data.pesan).toEqual([]);
  });

  it('Webhook Resend memvalidasi rencana SEBELUM fetch API Resend, mewarisi vendor/putaran, dan memotong kutipan thread', async () => {
    const { app, minta, setujui, buatRencanaNyataBerdua } = siapkan();
    const demo = await minta<Rencana>('POST', '/api/rencana', 'pemilik', { contoh: true });
    const { id: nyataId } = await buatRencanaNyataBerdua();

    vi.stubEnv('RESEND_WEBHOOK_SECRET', RAHASIA_SVIX);
    vi.stubEnv('RESEND_API_KEY', 'kunci-uji');
    vi.stubEnv('RESEND_FROM_EMAIL', 'Sejalan <nego@sejalan.test>');
    vi.stubEnv('RESEND_REPLY_DOMAIN', 'sejalan.test');

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes('/emails/receiving/')) {
        return Response.json({
          text:
            'Baik Kak, paket all-in Rp185.000 per tamu sudah termasuk pajak.\n\nOn Tue, 1 Jan 2027, Sejalan wrote:\n> Apakah biaya tambahan Rp15.000.000 bisa diringkas?\n--- Dikirim melalui Sejalan',
          html: null,
        });
      }
      return Response.json({ id: 'resend-out-1' });
    });
    vi.stubGlobal('fetch', mockFetch);

    // 1. Webhook ke rencana demo -> diabaikan (200) TANPA memanggil API Resend!
    const isiDemo = JSON.stringify({
      type: 'email.received',
      data: {
        email_id: 'em-demo-1',
        from: 'penipu@example.test',
        to: [`balas+${demo.data.id}@sejalan.test`],
        subject: 'Re: Penawaran',
        message_id: '<m-demo-1@example.test>',
      },
    });
    const resDemo = await app.request('/api/webhook/email-vendor', {
      method: 'POST',
      headers: headerSvix(isiDemo, 'svix-1'),
      body: isiDemo,
    });
    expect(resDemo.status).toBe(200);
    expect(await resDemo.json()).toMatchObject({ data: { diabaikan: true } });
    expect(mockFetch).not.toHaveBeenCalled();

    // 2. Webhook ke rencana nyata yang BELUM pernah kirim email_resend -> diabaikan TANPA fetch!
    const isiBelumKirim = JSON.stringify({
      type: 'email.received',
      data: {
        email_id: 'em-nyata-0',
        from: 'sales@melati.test',
        to: [`balas+${nyataId}@sejalan.test`],
        subject: 'Re: Penawaran',
        message_id: '<m-nyata-0@melati.test>',
      },
    });
    const resBelum = await app.request('/api/webhook/email-vendor', {
      method: 'POST',
      headers: headerSvix(isiBelumKirim, 'svix-2'),
      body: isiBelumKirim,
    });
    expect(resBelum.status).toBe(200);
    expect(await resBelum.json()).toMatchObject({ data: { diabaikan: true } });
    expect(mockFetch).not.toHaveBeenCalled();

    // 3. Kirim email nyata 2 putaran lalu terima webhook -> putaran=2, vendor_nama='Catering Melati', kutipan hilang!
    await minta('POST', `/api/rencana/${nyataId}/agen/jalankan`, 'pemilik', {});
    await setujui(nyataId, 'batas_pesta', undefined, 'pemilik', 'pasangan');

    const d1 = await minta<{ id: string }>('POST', `/api/rencana/${nyataId}/pesan`, 'pemilik', {
      saluran: 'email_resend',
      email_tujuan: 'sales@melati.test',
      vendor_nama_bebas: 'Catering Melati',
      isi: 'Halo Catering Melati, mohon rincian paket 250 tamu ya.',
    });
    await setujui(nyataId, 'pesan_vendor', d1.data.id, 'pemilik', 'pasangan');
    expect(
      (await minta('POST', `/api/pesan/${d1.data.id}/kirim`, 'pemilik', {}, { 'Idempotency-Key': 'e-r1' }))
        .status,
    ).toBe(200);

    const d2 = await minta<{ id: string; putaran: number }>('POST', `/api/rencana/${nyataId}/pesan`, 'pemilik', {
      saluran: 'email_resend',
      email_tujuan: 'sales@melati.test',
      vendor_nama_bebas: 'Catering Melati',
      isi: 'Halo Catering Melati, apakah bisa nego paket all-in untuk 250 tamu?',
    });
    expect(d2.data.putaran).toBe(2);
    await setujui(nyataId, 'pesan_vendor', d2.data.id, 'pemilik', 'pasangan');
    expect(
      (await minta('POST', `/api/pesan/${d2.data.id}/kirim`, 'pemilik', {}, { 'Idempotency-Key': 'e-r2' }))
        .status,
    ).toBe(200);

    const isiSah = JSON.stringify({
      type: 'email.received',
      data: {
        email_id: 'em-nyata-ok',
        from: 'Admin Sales <sales@melati.test>',
        to: [`balas+${nyataId}@sejalan.test`],
        subject: 'Re: Penawaran',
        message_id: '<m-nyata-ok@melati.test>',
      },
    });
    const resOk = await app.request('/api/webhook/email-vendor', {
      method: 'POST',
      headers: headerSvix(isiSah, 'svix-3'),
      body: isiSah,
    });
    expect(resOk.status).toBe(201);
    const bodyOk = (await resOk.json()) as {
      data: { pesan: { putaran: number; vendor_nama_bebas: string; isi: string }; penawaran: { isi_asli: string } };
    };
    expect(bodyOk.data.pesan.putaran).toBe(2);
    expect(bodyOk.data.pesan.vendor_nama_bebas).toBe('Catering Melati');
    expect(bodyOk.data.penawaran.isi_asli).toContain('Rp185.000 per tamu');
    expect(bodyOk.data.penawaran.isi_asli).not.toContain('Rp15.000.000');
  });
});
