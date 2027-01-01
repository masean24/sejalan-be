import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { bacaCsvHarga, resetCacheHarga } from '../../src/basisdata/harga-csv.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import {
  adalahGalatKolomHilang,
  PenyimpananSupabase,
} from '../../src/basisdata/penyimpanan-supabase.js';
import { bacaKatalogRumah } from '../../src/basisdata/rumah-csv.js';
import { MAKS_RENCANA_PER_PENGGUNA } from '../../src/layanan/aturan-akses.js';
import { samarkanPesan } from '../../src/layanan/catatan-galat.js';
import { dataContohDemoPrd } from '../../src/layanan/inti.js';
import { buatBalasanVendorSimulasi } from '../../src/vendor-simulasi/pemuat.js';
import {
  buatSupabaseUji,
  KUNCI_PUBLIK_UJI,
  KUNCI_SERVER_UJI,
  URL_UJI,
} from '../bantuan/supabase-uji.js';

const RARA = '00000000-0000-4000-8000-00000000000a';
const BIMA = '00000000-0000-4000-8000-00000000000b';
const AKSES_RARA = { userId: RARA, tokenAkses: RARA };
const AKSES_BIMA = { userId: BIMA, tokenAkses: BIMA };

const VENDOR_BARU_019 = [
  ['11111111-1111-4111-8111-111111111114', 'Sajian Nusantara Jakarta (Simulasi)', 'katering', 'DKI Jakarta', '01-katering-demo-lengkap'],
  ['11111111-1111-4111-8111-111111111115', 'Balai Anggrek Jakarta (Simulasi)', 'gedung', 'DKI Jakarta', '02-gedung-corkage-genset'],
  ['11111111-1111-4111-8111-111111111116', 'Dapur Pakuan Bogor (Simulasi)', 'katering', 'Kota Bogor', '21-katering-murah-di-awal'],
  ['11111111-1111-4111-8111-111111111117', 'Pendopo Pajajaran Bogor (Simulasi)', 'gedung', 'Kota Bogor', '02-gedung-corkage-genset'],
  ['11111111-1111-4111-8111-111111111118', 'Katering Serpong Asri (Simulasi)', 'katering', 'Kota Tangerang Selatan', '22-katering-listrik-menyesuaikan'],
  ['11111111-1111-4111-8111-111111111119', 'Gedung Seruni Bintaro (Simulasi)', 'gedung', 'Kota Tangerang Selatan', '15-lembur-lewat-jam'],
  ['11111111-1111-4111-8111-111111111120', 'Balai Margonda Depok (Simulasi)', 'gedung', 'Kota Depok', '02-gedung-corkage-genset'],
] as const;

const offline = async () => {
  throw new Error('AI offline di CI');
};

describe('Hardening Migrasi 019 & PenyimpananSupabase (PGlite 19 migrasi)', () => {
  let supabase: Awaited<ReturnType<typeof buatSupabaseUji>>;
  const penyimpanan = new PenyimpananSupabase();

  beforeAll(async () => {
    supabase = await buatSupabaseUji();
    await supabase.tambahPengguna(RARA, BIMA);
    vi.stubEnv('SUPABASE_URL', URL_UJI);
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', KUNCI_PUBLIK_UJI);
    vi.stubEnv('SUPABASE_SECRET_KEY', KUNCI_SERVER_UJI);
    vi.stubGlobal('fetch', supabase.fetch);
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await supabase.db.close();
  });

  async function buatRencanaTerkunci() {
    const r = await penyimpanan.buatRencana(AKSES_RARA, { ...dataContohDemoPrd(), mode_demo: true });
    await supabase.db.exec(`
      update public.rencana set status = 'MENUNGGU_BATAS' where id = '${r.id}';
      update public.rencana set status = 'MENYUSUN_PESAN' where id = '${r.id}';
      update public.rencana set status = 'MENUNGGU_IZIN_KIRIM' where id = '${r.id}';
      update public.rencana set status = 'MENUNGGU_BALASAN' where id = '${r.id}';
      update public.rencana set status = 'MEMERIKSA_BIAYA' where id = '${r.id}';
      update public.rencana set status = 'MENUNGGU_KUNCI' where id = '${r.id}';
      update public.rencana set status = 'TERKUNCI' where id = '${r.id}';
    `);
    return r;
  }

  it('immutabilitas TERKUNCI dijaga di trigger & RPC, dan bukaVersiBaru (TERKUNCI -> DRAF) tetap sah', async () => {
    const r = await buatRencanaTerkunci();
    const calonA = r.pihak.find((p) => p.peran === 'calon_a')!;

    await expect(
      supabase.db.query(`update public.rencana set biaya_gedung = 99000000 where id = $1`, [r.id]),
    ).rejects.toThrow('STATUS_TIDAK_SAH');

    await expect(
      supabase.db.query(`update public.profil_dana set tabungan = 999000000 where rencana_id = $1`, [r.id]),
    ).rejects.toThrow('STATUS_TIDAK_SAH');

    await expect(
      supabase.db.query(`update public.rencana_kpr set harga_rumah = 777000000 where rencana_id = $1`, [r.id]),
    ).rejects.toThrow('STATUS_TIDAK_SAH');

    await expect(
      supabase.db.query(`update public.masukan set wajib = array['ubah'] where pihak_id = $1`, [calonA.id]),
    ).rejects.toThrow('STATUS_TIDAK_SAH');

    await expect(
      penyimpanan.simpanDaftarSkenario(AKSES_RARA, r.id, r.versi, [
        {
          label: '300 tamu',
          jumlah_tamu: 300,
          biaya_pesta: 120_000_000,
          sisa_dana: 30_000_000,
          bulan_menunggu: 20,
          cicilan_awal: 3_000_000,
          cicilan_lanjut: 4_000_000,
          rasio_bp: 2963,
          alasan: 'aman',
          detail_hitung: {},
        },
      ]),
    ).rejects.toMatchObject({ kode: 'STATUS_TIDAK_SAH', statusHttp: 409 });

    // Draf pesan lama pada versi sama tetap ditolak kirim_pesan bila rencana sudah TERKUNCI
    const draf = await penyimpanan.buatDrafPesan(AKSES_RARA, {
      rencana_id: r.id,
      vendor_id: null,
      versi_rencana: r.versi,
      jumlah_tamu: 300,
      isi: 'Halo vendor, mohon rincian biaya paket.',
    });
    for (const peran of ['calon_a', 'calon_b'] as const) {
      const p = r.pihak.find((x) => x.peran === peran)!;
      await penyimpanan.catatPersetujuan(AKSES_RARA, {
        rencana_id: r.id,
        pihak_id: p.id,
        versi: r.versi,
        objek: 'pesan_vendor',
        objek_id: draf.id,
        keputusan: 'setuju',
        catatan: '',
      });
    }
    await expect(
      penyimpanan.kirimPesanAtomik(AKSES_RARA, draf.id, 'kunci-terkunci-1'),
    ).rejects.toMatchObject({ kode: 'STATUS_TIDAK_SAH', statusHttp: 409 });

    // Buka versi baru: TERKUNCI -> DRAF (versi naik menjadi 2), lalu edit kembali diizinkan!
    await penyimpanan.ubahStatusRencana(AKSES_RARA, r.id, 'DRAF');
    const terbuka = await penyimpanan.ambilRencanaLengkap(AKSES_RARA, r.id);
    expect(terbuka).toMatchObject({ status: 'DRAF', versi: 2 });

    const edit = await penyimpanan.simpanPengaturanPesta(AKSES_RARA, r.id, {
      target_tamu: 250,
      harga_per_tamu: 200_000,
      biaya_gedung: 20_000_000,
      kebutuhan_lain: 35_000_000,
    });
    expect(edit.versi).toBe(3);
  }, 60_000);

  it('kirim_pesan menolak pesan ditolak, arah masuk, dan anggota kelompok, serta izin fungsi 019 tetap terkunci', async () => {
    const r = await penyimpanan.buatRencana(AKSES_RARA, { ...dataContohDemoPrd(), mode_demo: true });
    const drafDitolak = await penyimpanan.buatDrafPesan(AKSES_RARA, {
      rencana_id: r.id,
      vendor_id: null,
      versi_rencana: r.versi,
      jumlah_tamu: 300,
      isi: 'Mohon rincian harga paket.',
    });
    await penyimpanan.tandaiPesanDitolak(AKSES_RARA, drafDitolak.id);
    await expect(
      penyimpanan.kirimPesanAtomik(AKSES_RARA, drafDitolak.id, 'kunci-ditolak'),
    ).rejects.toMatchObject({ kode: 'STATUS_TIDAK_SAH', statusHttp: 409 });

    const masuk = await penyimpanan.simpanBalasanVendorMasuk({
      rencana_id: r.id,
      vendor_nama: 'Vendor Masuk',
      kategori: 'katering',
      sumber: 'portal_vendor',
      isi_asli: 'Harga Rp180.000/tamu.',
      putaran: 1,
    });
    await expect(
      penyimpanan.kirimPesanAtomik(AKSES_RARA, masuk.pesan.id, 'kunci-masuk'),
    ).rejects.toMatchObject({ kode: 'STATUS_TIDAK_SAH', statusHttp: 409 });

    const kelompok = await penyimpanan.buatDrafKelompok(AKSES_RARA, {
      rencana_id: r.id,
      versi_rencana: r.versi,
      jumlah_tamu: 300,
      pesan: [
        {
          vendor_id: '11111111-1111-4111-8111-111111111101',
          vendor_nama_bebas: 'Rasa Asri Catering (Simulasi)',
          isi: 'Mohon rincian biaya.',
        },
      ],
    });
    await expect(
      penyimpanan.kirimPesanAtomik(AKSES_RARA, kelompok[0]!.id, 'kunci-kel'),
    ).rejects.toMatchObject({ kode: 'STATUS_TIDAK_SAH', statusHttp: 409 });

    const izin = await supabase.db.query<{ boleh: boolean }>(
      `select has_function_privilege(r, p.oid, 'execute') as boleh
         from unnest(array['anon', 'authenticated']) r, pg_proc p
        where p.proname in (
          'fn_naikkan_versi_rencana',
          'fn_naikkan_versi_pengaturan_rencana',
          'ganti_skenario',
          'kirim_pesan',
          'atur_ulang_rencana_contoh'
        )`,
    );
    expect(izin.rows.every((row) => row.boleh === false)).toBe(true);
  }, 60_000);

  it('indeks unik uq_pesan_vendor_email_masuk menolak email_message_id ganda pada arah masuk', async () => {
    const r = await penyimpanan.buatRencana(AKSES_RARA, { ...dataContohDemoPrd(), mode_demo: true });
    const msgId = '<unik-webhook-019@vendor.test>';
    await penyimpanan.simpanBalasanVendorMasuk({
      rencana_id: r.id,
      vendor_nama: 'Vendor Email',
      kategori: 'katering',
      sumber: 'email_resend',
      isi_asli: 'Penawaran paket Rp180.000/tamu.',
      putaran: 1,
      email_message_id: msgId,
    });
    await expect(
      penyimpanan.simpanBalasanVendorMasuk({
        rencana_id: r.id,
        vendor_nama: 'Vendor Email',
        kategori: 'katering',
        sumber: 'email_resend',
        isi_asli: 'Duplikat penawaran.',
        putaran: 1,
        email_message_id: msgId,
      }),
    ).rejects.toThrow();

    const indeks = await supabase.db.query<{ indexname: string }>(
      `select indexname from pg_indexes
        where schemaname = 'public'
          and indexname in ('uq_pesan_vendor_email_masuk', 'idx_rencana_demo_kedaluwarsa', 'idx_pemakaian_tanggal')
        order by indexname`,
    );
    expect(indeks.rows.map((x) => x.indexname)).toEqual([
      'idx_pemakaian_tanggal',
      'idx_rencana_demo_kedaluwarsa',
      'uq_pesan_vendor_email_masuk',
    ]);
  }, 60_000);

  it('atur_ulang_rencana_contoh menjaga biaya_gedung, mengisi pengguna_id calon_a, dan menolak jika pasangan sudah gabung', async () => {
    const r = await penyimpanan.buatRencana(AKSES_RARA, { ...dataContohDemoPrd(), mode_demo: true });
    const hasil = await penyimpanan.resetRencanaKeDemo(AKSES_RARA, r.id, dataContohDemoPrd());
    expect(hasil.biaya_gedung).toBe(25_000_000);
    expect(hasil.pihak.find((p) => p.peran === 'calon_a')?.pengguna_id).toBe(RARA);
    expect(hasil.pihak.find((p) => p.peran === 'calon_b')?.pengguna_id).toBeNull();

    // Meski mode_demo dipaksa true di DB setelah calon_b bergabung, atur_ulang_rencana_contoh tetap menolak
    const calonB = hasil.pihak.find((p) => p.peran === 'calon_b')!;
    await supabase.db.query(
      `update public.pihak set pengguna_id = $1 where id = $2`,
      [BIMA, calonB.id],
    );
    await expect(
      penyimpanan.resetRencanaKeDemo(AKSES_RARA, r.id, dataContohDemoPrd()),
    ).rejects.toMatchObject({ kode: 'TIDAK_BERWENANG', statusHttp: 403 });
  }, 60_000);

  it('7 vendor simulasi baru identik antara Migrasi 019 (Supabase) dan PenyimpananMemori, dengan templat sah', async () => {
    const memori = new PenyimpananMemori();
    const rapikan = (daftar: Awaited<ReturnType<typeof penyimpanan.ambilDaftarVendor>>) =>
      daftar.map(({ id, nama, kategori, kota_kab, simulasi, gaya_balasan }) => ({
        id,
        nama,
        kategori,
        kota_kab,
        simulasi,
        gaya_balasan,
      }));
    const dariDb = rapikan(await penyimpanan.ambilDaftarVendor());
    const dariMemori = rapikan(await memori.ambilDaftarVendor());

    expect(dariDb).toEqual(dariMemori);
    for (const [id, nama, kategori, kota, gaya] of VENDOR_BARU_019) {
      expect(dariDb).toContainEqual({
        id,
        nama,
        kategori,
        kota_kab: kota,
        simulasi: true,
        gaya_balasan: gaya,
      });
      const balasan = buatBalasanVendorSimulasi(gaya, 300);
      expect(balasan.isiAsli.length).toBeGreaterThan(20);
    }

    // Wildcard % dan _ pada kota_kab tidak membocorkan semua vendor/harga
    expect(await penyimpanan.ambilDaftarVendor('%%')).toEqual([]);
    expect(await penyimpanan.ambilDaftarVendor('Kota_Depok')).toEqual([]);
    expect(await penyimpanan.ambilDaftarVendor('DKI Jakarta')).toHaveLength(2);
    expect(await penyimpanan.ambilDaftarVendor('Kota Bogor')).toHaveLength(2);
    expect(await penyimpanan.ambilDaftarVendor('Kota Tangerang Selatan')).toHaveLength(2);
  }, 60_000);

  it('catatPersetujuan menangani klik ganda serentak (23505) tanpa HTTP 500', async () => {
    const r = await penyimpanan.buatRencana(AKSES_RARA, { ...dataContohDemoPrd(), mode_demo: true });
    const calonA = r.pihak.find((p) => p.peran === 'calon_a')!;
    const hasil = await Promise.all(
      Array.from({ length: 4 }, () =>
        penyimpanan.catatPersetujuan(AKSES_RARA, {
          rencana_id: r.id,
          pihak_id: calonA.id,
          versi: r.versi,
          objek: 'batas_pesta',
          objek_id: null,
          keputusan: 'setuju',
          catatan: 'klik ganda',
        }),
      ),
    );
    expect(new Set(hasil.map((h) => h.id)).size).toBe(1);
  }, 60_000);

  it('daftarRencanaMilik mengembalikan sampai 30 rencana & ambilInfoWebhookEmail mengembalikan pesan keluar terbaru', async () => {
    const r = await penyimpanan.buatRencana(AKSES_BIMA, { ...dataContohDemoPrd(), mode_demo: false });
    const draf = await penyimpanan.buatDrafPesan(AKSES_BIMA, {
      rencana_id: r.id,
      vendor_id: null,
      versi_rencana: r.versi,
      jumlah_tamu: 300,
      isi: 'Halo vendor, mohon penawaran untuk 300 tamu.',
      saluran: 'email_resend',
      email_tujuan: 'sales@melati.test',
      vendor_nama_bebas: 'Vendor Melati',
      putaran: 2,
    });
    for (const peran of ['calon_a', 'calon_b'] as const) {
      const p = r.pihak.find((x) => x.peran === peran)!;
      await penyimpanan.catatPersetujuan(AKSES_BIMA, {
        rencana_id: r.id,
        pihak_id: p.id,
        versi: r.versi,
        objek: 'pesan_vendor',
        objek_id: draf.id,
        keputusan: 'setuju',
        catatan: '',
      });
    }
    await penyimpanan.kirimPesanAtomik(AKSES_BIMA, draf.id, 'kunci-info-webhook-1');
    const info = await penyimpanan.ambilInfoWebhookEmail(r.id);
    expect(info).toMatchObject({
      mode_demo: false,
      pesan_email_keluar: [
        {
          putaran: 2,
          email_tujuan: 'sales@melati.test',
          vendor_nama_bebas: 'Vendor Melati',
        },
      ],
    });

    // Buat 24 rencana lagi (total milik BIMA = 25 > limit lama 20)
    for (let i = 0; i < 24; i++) {
      await penyimpanan.buatRencana(AKSES_BIMA, { ...dataContohDemoPrd(), mode_demo: true });
    }
    const daftar = await penyimpanan.daftarRencanaMilik(AKSES_BIMA);
    expect(daftar.length).toBeGreaterThanOrEqual(25);
    expect(daftar.length).toBeLessThanOrEqual(MAKS_RENCANA_PER_PENGGUNA);
    await supabase.db.exec(`delete from public.rencana where pemilik = '${BIMA}'`);
  }, 60_000);

  it('cekKesehatan menyembunyikan pesan galat DB mentah dan men-throttle DELETE demo 30 menit', async () => {
    const inst = new PenyimpananSupabase();
    const demoLama = await inst.buatRencana(AKSES_RARA, { ...dataContohDemoPrd(), mode_demo: true });
    await supabase.db.query(
      `update public.rencana set kedaluwarsa = now() - interval '1 day' where id = $1`,
      [demoLama.id],
    );
    const pertama = await inst.cekKesehatan();
    expect(pertama).toMatchObject({ ok: true, sumber: 'supabase', kedaluwarsa_dibersihkan: 1 });

    // Demo kedaluwarsa kedua dalam 30 menit tidak langsung memicu DELETE lagi
    const demoLama2 = await inst.buatRencana(AKSES_RARA, { ...dataContohDemoPrd(), mode_demo: true });
    await supabase.db.query(
      `update public.rencana set kedaluwarsa = now() - interval '1 day' where id = $1`,
      [demoLama2.id],
    );
    const kedua = await inst.cekKesehatan();
    expect(kedua).toMatchObject({ ok: true, sumber: 'supabase', kedaluwarsa_dibersihkan: 0 });

    // Saat query DB gagal, pesan mentah tidak muncul di sumber
    const fetchAsli = globalThis.fetch;
    vi.stubGlobal('fetch', async () =>
      Response.json({ code: '08006', message: 'rahasia_password_db_internal' }, { status: 500 }),
    );
    try {
      const gagal = await inst.cekKesehatan();
      expect(gagal).toEqual({ ok: false, sumber: 'supabase:gagal' });
      expect(JSON.stringify(gagal)).not.toContain('rahasia_password');
    } finally {
      vi.stubGlobal('fetch', fetchAsli);
    }
  }, 60_000);
});

describe('Unit hardening: adalahGalatKolomHilang, paritas Memori, catatan-galat, & cache CSV', () => {
  it('adalahGalatKolomHilang hanya menerima kode 42703 / PGRST204 dan menolak pelanggaran CHECK (23514)', () => {
    expect(
      adalahGalatKolomHilang(
        { code: '42703', message: 'column "biaya_gedung" of relation "rencana" does not exist' },
        'biaya_gedung',
      ),
    ).toBe(true);
    expect(
      adalahGalatKolomHilang(
        { code: 'PGRST204', message: "Could not find the 'biaya_gedung' column of 'rencana'" },
        'biaya_gedung',
      ),
    ).toBe(true);
    expect(
      adalahGalatKolomHilang(
        { code: '23514', message: 'new row violates check constraint "rencana_biaya_gedung_check"' },
        'biaya_gedung',
      ),
    ).toBe(false);
    expect(
      adalahGalatKolomHilang(
        { code: '23514', message: 'new row violates check constraint "rencana_kpr_tenor_bulan_check"' },
        'tenor_bulan',
      ),
    ).toBe(false);
    expect(
      adalahGalatKolomHilang({ code: '42501', message: 'permission denied for vendor_portal' }, 'vendor_portal'),
    ).toBe(false);
  });

  it('PenyimpananMemori selaras Supabase: filter versi skenario, reset di batas 30 + cabut token, prefix ambigu, & undangan lama dicabut', async () => {
    const memori = new PenyimpananMemori();
    const akses = { userId: RARA };
    const r = await memori.buatRencana(akses, { ...dataContohDemoPrd(), mode_demo: true });

    // 1. Skenario versi lama disaring saat versi naik
    await memori.simpanDaftarSkenario(akses, r.id, r.versi, [
      {
        label: '300 tamu',
        jumlah_tamu: 300,
        biaya_pesta: 120_000_000,
        sisa_dana: 30_000_000,
        bulan_menunggu: 20,
        cicilan_awal: 3_000_000,
        cicilan_lanjut: 4_000_000,
        rasio_bp: 2963,
        alasan: 'aman',
        detail_hitung: {},
      },
    ]);
    expect((await memori.ambilRencanaLengkap(akses, r.id))!.skenario).toHaveLength(1);
    await memori.simpanPengaturanPesta(akses, r.id, {
      target_tamu: 250,
      harga_per_tamu: 200_000,
      biaya_gedung: 25_000_000,
      kebutuhan_lain: 35_000_000,
    });
    expect((await memori.ambilRencanaLengkap(akses, r.id))!.skenario).toEqual([]);

    // 2. Reset demo di batas 30 rencana tetap berhasil, mengisi calon_a.pengguna_id, dan mencabut token lama
    await memori.buatPihakTautanKeluarga(akses, {
      rencana_id: r.id,
      nama: 'Ibu',
      kode_hash: 'hash-keluarga-lama',
      berlaku_sampai: new Date(Date.now() + 3_600_000).toISOString(),
    });
    await memori.simpanKodePortalVendor(
      akses,
      r.id,
      'hash-portal-lama',
      'Vendor Melati',
      new Date(Date.now() + 3_600_000).toISOString(),
    );
    for (let i = 1; i < MAKS_RENCANA_PER_PENGGUNA; i++) {
      await memori.buatRencana(akses, { ...dataContohDemoPrd(), mode_demo: true });
    }
    const reset = await memori.resetRencanaKeDemo(akses, r.id, dataContohDemoPrd());
    expect(reset.pihak.find((p) => p.peran === 'calon_a')?.pengguna_id).toBe(RARA);
    expect(await memori.ambilRuangPortalVendor('hash-portal-lama')).toBeNull();
    await expect(
      memori.simpanMasukanTautanKeluarga('hash-keluarga-lama', ['akad'], []),
    ).rejects.toMatchObject({ statusHttp: 401 });

    // 3. simpanKodeUndanganPasangan mencabut undangan lama
    const r2 = await memori.buatRencana({ userId: BIMA }, { ...dataContohDemoPrd(), mode_demo: false });
    const besok = new Date(Date.now() + 86_400_000).toISOString();
    await memori.simpanKodeUndanganPasangan({ userId: BIMA }, r2.id, 'undangan-lama', besok);
    await memori.simpanKodeUndanganPasangan({ userId: BIMA }, r2.id, 'undangan-baru', besok);
    await expect(
      memori.gabungPasanganDenganKode({ userId: RARA }, 'undangan-lama'),
    ).rejects.toMatchObject({ statusHttp: 401 });
    const gabung = await memori.gabungPasanganDenganKode({ userId: RARA }, 'undangan-baru');
    expect(gabung.rencana_id).toBe(r2.id);

    // 4. cariRencanaIdDariPrefix menolak prefix pendek / ambigu
    expect(await memori.cariRencanaIdDariPrefix('123')).toBeNull();
    expect(await memori.cariRencanaIdDariPrefix(r2.id.slice(0, 8))).toBe(r2.id);
  });

  it('samarkanPesan menyamarkan kode portal 17 karakter SJ-XXXX-XXXX-XXXX', () => {
    expect(samarkanPesan('Gagal membuka portal SJ-A1B2-C3D4-E5F6 untuk vendor')).toBe(
      'Gagal membuka portal <token> untuk vendor',
    );
    expect(samarkanPesan('Kode sj-1234-5678-90ab ditolak')).toBe('Kode <token> ditolak');
  });

  it('cache CSV harga & katalog rumah mengembalikan referensi cache yang sama dan dapat di-reset', () => {
    resetCacheHarga();
    const h1 = bacaCsvHarga();
    const h2 = bacaCsvHarga();
    expect(h1).toBe(h2);
    expect(h1.length).toBeGreaterThan(100);

    const k1 = bacaKatalogRumah();
    const k2 = bacaKatalogRumah();
    expect(k1).toBe(k2);
    expect(k1.length).toBeGreaterThan(40);
  });

  it('endpoint kesehatan pada app dengan penyimpanan sehat berjalan mulus', async () => {
    const app = buatAplikasi({
      penyimpanan: new PenyimpananMemori(),
      llm: new PenyediaLlmGanda(offline, offline, false),
      verifikasiToken: async (t) => ({ userId: t, isAnonymous: true }),
    });
    const res = await app.request('/api/kesehatan');
    expect(res.status).toBe(200);
  });
});
