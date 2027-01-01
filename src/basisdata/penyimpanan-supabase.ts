import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { awalHariIni, CatatanPencarianMemori } from './catatan-pencarian-memori.js';
import { bacaCsvHarga, type BarisHarga } from './harga-csv.js';
import type { AturanKprSubsidi, StatusNikah } from '../hitung/subsidi.js';
import {
  GalatAplikasi,
  type ArahPesan,
  type JenisKpr,
  type KategoriVendor,
  type KodeGalat,
  type KondisiRumah,
  type SaluranPesan,
  type StatusRencana,
} from '../kontrak/umum.js';
import type { ButirBiayaTerbongkar } from '../layanan/ekstraktor-biaya.js';
import type { HasilPencarianPasarLive } from '../layanan/pencarian-pasar.js';
import {
  type AntarmukaPenyimpanan,
  type BalasanVendorMasuk,
  type BarisPenawaran,
  type BarisPesanVendor,
  type BarisRiwayatAgen,
  type BarisSkenario,
  type BarisVendor,
  type JenisKuota,
  type KonteksAkses,
} from '../layanan/penyimpanan.js';
import type { DataPihakLengkap, RencanaLengkapInternal } from '../layanan/privasi.js';
import {
  galatBalasanTerlaluBanyak,
  galatKodePortalKedaluwarsa,
  galatRencanaTerlaluBanyak,
  galatTautanKeluargaTidakBerlaku,
  galatUndanganSudahDipakai,
  MAKS_RENCANA_PER_PENGGUNA,
  MAKS_SUSUN_ULANG,
  namaVendorSama,
  pastikanUndanganBolehDipakai,
  rentangUuidDariAwalan,
  sudahKedaluwarsa,
} from '../layanan/aturan-akses.js';
import { buatKlienAdmin, buatKlienPengguna } from './klien.js';

function petakanGalatPostgres(pesan: string): GalatAplikasi {
  const daftarKode: Array<[KodeGalat, number]> = [
    ['STATUS_TIDAK_SAH', 409],
    ['VERSI_BERUBAH', 409],
    ['BELUM_DISETUJUI', 409],
    ['SUDAH_TERKIRIM', 409],
    ['BATAS_SUSUN_ULANG', 409],
    ['BATAS_PEMAKAIAN', 429],
    ['DATA_TIDAK_VALID', 400],
    ['TIDAK_DITEMUKAN', 404],
    ['TIDAK_BERWENANG', 403],
  ];

  for (const [kode, statusHttp] of daftarKode) {
    if (pesan.includes(kode)) {
      const bersih = pesan.replace(new RegExp(`^.*${kode}:\\s*`), '').trim();
      return new GalatAplikasi(kode, bersih || pesan, statusHttp);
    }
  }

  return new GalatAplikasi(
    'KESALAHAN_SERVER',
    'Terjadi kendala saat mengakses basis data.',
    500,
    pesan, // Hanya untuk catatan server, tidak ikut ke respons
  );
}

/** Galat baca tidak boleh dianggap "datanya kosong", karena peringatan dan angka ikut hilang tanpa tanda. */
function pastikanTerbaca(...daftarHasil: Array<{ error: { message: string } | null }>): void {
  const galatBaca = daftarHasil.find((hasil) => hasil.error)?.error;
  if (galatBaca) throw petakanGalatPostgres(galatBaca.message);
}

function kolomRencanaKpr(kpr: NonNullable<RencanaLengkapInternal['rencana_kpr']>) {
  return {
    jenis: kpr.jenis,
    kondisi_rumah: kpr.kondisi_rumah ?? 'baru_developer',
    tipe_rumah: kpr.tipe_rumah ?? '45/72',
    harga_rumah: kpr.harga_rumah,
    biaya_awal: kpr.biaya_awal,
    biaya_renovasi: kpr.biaya_renovasi ?? 0,
    uang_muka_bp: kpr.uang_muka_bp,
    tenor_tahun: kpr.tenor_tahun,
    tenor_bulan: kpr.tenor_bulan ?? null,
    bunga_promo_bp: kpr.bunga_promo_bp,
    lama_promo_tahun: kpr.lama_promo_tahun,
    bunga_lanjut_bp: kpr.bunga_lanjut_bp,
    batas_rasio_bp: kpr.batas_rasio_bp,
  };
}

const MAKS_PERCOBAAN_KUOTA = 12;
const JEDA_BERSIHKAN_DEMO_MS = 30 * 60_000;
const KODE_KOLOM_HILANG = new Set(['42703', 'PGRST204']);

/** Hanya cocok bila galat benar-benar kolom tidak ditemukan, bukan pelanggaran CHECK/trigger. */
export function adalahGalatKolomHilang(
  error: { code?: string | null; message?: string | null } | null | undefined,
  ...namaKolom: string[]
): boolean {
  if (!error || !error.code || !KODE_KOLOM_HILANG.has(error.code)) return false;
  const pesan = error.message ?? '';
  return namaKolom.some((kolom) => pesan.includes(kolom));
}

function escapePolaLike(teks: string): string {
  return teks.replace(/[\\%_]/g, '\\$&');
}

/**
 * Implementasi produksi penyimpanan berbasis Supabase Postgres + RLS.
 * Membaca memakai klien pengguna agar RLS tetap aktif. Menulis selalu lewat `klienTulis`: RLS dulu
 * memastikan pengguna ini peserta rencana, lalu server yang menulis. Peran `authenticated` sendiri
 * tidak punya izin tulis, supaya aturan persetujuan tidak bisa dilewati lewat Data API.
 */
export class PenyimpananSupabase implements AntarmukaPenyimpanan {
  /** Dipakai bila tabel `catatan_pencarian` belum dimigrasi atau sedang tidak terjangkau. */
  private readonly catatanPencarianCadangan = new CatatanPencarianMemori();
  private pembersihanDemoTerakhir = 0;

  private klienUntuk(akses: KonteksAkses): SupabaseClient {
    if (akses.tokenAkses) {
      return buatKlienPengguna(akses.tokenAkses);
    }
    return buatKlienAdmin();
  }

  async cekKesehatan(): Promise<{
    ok: boolean;
    sumber: string;
    kedaluwarsa_dibersihkan?: number;
  }> {
    const admin = buatKlienAdmin();
    const { error } = await admin.from('aturan_kpr').select('id').limit(1);
    if (error) {
      return { ok: false, sumber: 'supabase:gagal' };
    }
    // Pembersihan ringan data demo yang sudah melewati masa kedaluwarsa (08-KEAMANAN-DAN-DEMO.md),
    // dibatasi maksimal 1x per 30 menit per instance supaya poling /api/kesehatan tidak memicu DELETE berulang.
    // Rencana pasangan sungguhan (mode_demo = false) tidak pernah dihapus di sini.
    const sekarang = Date.now();
    let jumlahTerhapus = 0;
    if (sekarang - this.pembersihanDemoTerakhir >= JEDA_BERSIHKAN_DEMO_MS) {
      this.pembersihanDemoTerakhir = sekarang;
      const { data: terhapus, error: errHapus } = await admin
        .from('rencana')
        .delete()
        .eq('mode_demo', true)
        .lt('kedaluwarsa', new Date(sekarang).toISOString())
        .select('id');
      if (!errHapus) {
        jumlahTerhapus = terhapus?.length ?? 0;
      }
    }

    return {
      ok: true,
      sumber: 'supabase',
      kedaluwarsa_dibersihkan: jumlahTerhapus,
    };
  }

  async daftarRencanaMilik(akses: KonteksAkses) {
    const klien = this.klienUntuk(akses);
    const { data, error } = await klien
      .from('rencana')
      .select('id, status, versi, kota_kab, target_tamu, batas_tunggu_bulan, dibuat, mode_demo')
      .order('dibuat', { ascending: false })
      .limit(MAKS_RENCANA_PER_PENGGUNA);
    if (error) {
      // Fallback jika kolom mode_demo (migrasi 007) belum diterapkan
      if (adalahGalatKolomHilang(error, 'mode_demo')) {
        const { data: dataLama, error: errLama } = await klien
          .from('rencana')
          .select('id, status, versi, kota_kab, target_tamu, batas_tunggu_bulan, dibuat')
          .order('dibuat', { ascending: false })
          .limit(MAKS_RENCANA_PER_PENGGUNA);
        if (errLama) throw petakanGalatPostgres(errLama.message);
        return (dataLama ?? []).map((r) => ({
          id: r.id as string,
          mode_demo: true,
          status: r.status as StatusRencana,
          versi: Number(r.versi),
          kota_kab: r.kota_kab as string,
          target_tamu: Number(r.target_tamu),
          batas_tunggu_bulan: Number(r.batas_tunggu_bulan),
          dibuat: r.dibuat as string,
        }));
      }
      throw petakanGalatPostgres(error.message);
    }
    return (data ?? []).map((r) => ({
      id: r.id as string,
      mode_demo: r.mode_demo !== false,
      status: r.status as StatusRencana,
      versi: Number(r.versi),
      kota_kab: r.kota_kab as string,
      target_tamu: Number(r.target_tamu),
      batas_tunggu_bulan: Number(r.batas_tunggu_bulan),
      dibuat: r.dibuat as string,
    }));
  }

  private async pastikanPemilik(
    akses: KonteksAkses,
    rencanaId: string,
  ): Promise<{ id: string; versi: number; status: StatusRencana; jumlah_susun_ulang: number }> {
    const klien = this.klienUntuk(akses);
    const { data, error } = await klien
      .from('rencana')
      .select('id, versi, status, jumlah_susun_ulang, pemilik')
      .eq('id', rencanaId)
      .maybeSingle();

    if (error) throw petakanGalatPostgres(error.message);
    if (!data) {
      throw new GalatAplikasi(
        'TIDAK_DITEMUKAN',
        'Rencana tidak ditemukan atau bukan milik sesi Anda.',
        404,
      );
    }
    return {
      id: data.id as string,
      versi: Number(data.versi),
      status: data.status as StatusRencana,
      jumlah_susun_ulang: Number(data.jumlah_susun_ulang),
    };
  }

  async buatRencana(
    akses: KonteksAkses,
    data: Parameters<AntarmukaPenyimpanan['buatRencana']>[1],
  ): Promise<RencanaLengkapInternal> {
    const admin = buatKlienAdmin();

    const muatanRencana = {
      pemilik: akses.userId,
      mode_demo: data.mode_demo ?? true,
      kota_kab: data.kota_kab,
      batas_tunggu_bulan: data.batas_tunggu_bulan,
      target_tamu: data.target_tamu ?? 300,
      harga_per_tamu: data.harga_per_tamu ?? 200_000,
      biaya_gedung: data.biaya_gedung ?? 0,
      kebutuhan_lain: data.kebutuhan_lain ?? 60_000_000,
    };

    let muatanAktif: Record<string, unknown> = muatanRencana;

    let { data: rencanaBaru, error: errRencana } = await admin
      .from('rencana')
      .insert(muatanAktif)
      .select('*')
      .single();

    if (adalahGalatKolomHilang(errRencana, 'biaya_gedung')) {
      const { biaya_gedung: biayaGedung, ...muatanTanpaGedung } = muatanRencana;
      muatanAktif = {
        ...muatanTanpaGedung,
        kebutuhan_lain: muatanTanpaGedung.kebutuhan_lain + biayaGedung,
      };
      const resTanpaGedung = await admin
        .from('rencana')
        .insert(muatanAktif)
        .select('*')
        .single();
      rencanaBaru = resTanpaGedung.data;
      errRencana = resTanpaGedung.error;
    }

    if (adalahGalatKolomHilang(errRencana, 'mode_demo')) {
      const { mode_demo: _abaikan, ...muatanDasar } = muatanAktif;
      void _abaikan;
      muatanAktif = muatanDasar;
      const resDasar = await admin.from('rencana').insert(muatanAktif).select('*').single();
      rencanaBaru = resDasar.data;
      errRencana = resDasar.error;
    }

    if (errRencana || !rencanaBaru) {
      throw petakanGalatPostgres(errRencana?.message ?? 'Gagal membuat rencana.');
    }

    const rencanaId = rencanaBaru.id as string;

    // Ditulis dulu, baru dihitung, supaya permintaan serentak tidak bisa bersama-sama melewati batas
    const { count: jumlahRencana, error: errJumlah } = await admin
      .from('rencana')
      .select('id', { count: 'exact', head: true })
      .eq('pemilik', akses.userId);
    const melewatiBatas = jumlahRencana !== null && jumlahRencana > MAKS_RENCANA_PER_PENGGUNA;
    if (errJumlah || melewatiBatas) {
      await admin.from('rencana').delete().eq('id', rencanaId);
      throw errJumlah ? petakanGalatPostgres(errJumlah.message) : galatRencanaTerlaluBanyak();
    }

    for (const p of data.pihak) {
      const muatanPihak: Record<string, unknown> = {
        rencana_id: rencanaId,
        peran: p.peran,
        nama: p.nama,
      };
      if (p.peran === 'calon_a') {
        muatanPihak.pengguna_id = akses.userId;
      }

      let { data: pihakBaru, error: errPihak } = await admin
        .from('pihak')
        .insert(muatanPihak)
        .select('id')
        .single();

      if (adalahGalatKolomHilang(errPihak, 'pengguna_id')) {
        const resLama = await admin
          .from('pihak')
          .insert({ rencana_id: rencanaId, peran: p.peran, nama: p.nama })
          .select('id')
          .single();
        pihakBaru = resLama.data;
        errPihak = resLama.error;
      }

      if (errPihak || !pihakBaru) {
        throw petakanGalatPostgres(errPihak?.message ?? 'Gagal menambah pihak.');
      }

      if (p.masukan) {
        // Pakai admin karena kolom batas_rahasia dibatasi di level Postgres
        const { error: errMasukan } = await admin.from('masukan').insert({
          pihak_id: pihakBaru.id,
          wajib: p.masukan.wajib,
          bisa_ditawar: p.masukan.bisa_ditawar,
          batas_rahasia: p.masukan.batas_rahasia,
        });
        if (errMasukan) throw petakanGalatPostgres(errMasukan.message);
      }
    }

    if (data.profil_dana) {
      const { error } = await admin.from('profil_dana').insert({
        rencana_id: rencanaId,
        ...data.profil_dana,
      });
      if (error) throw petakanGalatPostgres(error.message);
    }

    if (data.rencana_kpr) {
      await this.sisipkanAtauPerbaruiRencanaKpr(admin, rencanaId, data.rencana_kpr, 'insert');
    }

    const lengkap = await this.ambilRencanaLengkap(akses, rencanaId);
    if (!lengkap) {
      throw new GalatAplikasi('KESALAHAN_SERVER', 'Gagal membaca rencana baru.', 500);
    }
    return lengkap;
  }

  /** Klien server untuk menulis, hanya setelah pengguna terbukti peserta rencana ini. */
  private async klienTulis(akses: KonteksAkses, rencanaId: string): Promise<SupabaseClient> {
    await this.pastikanPemilik(akses, rencanaId);
    return buatKlienAdmin();
  }

  async ambilRencanaLengkap(
    akses: KonteksAkses,
    rencanaId: string,
  ): Promise<RencanaLengkapInternal | null> {
    const klien = this.klienUntuk(akses);
    const admin = buatKlienAdmin();

    const { data: rencana, error: errRencana } = await klien
      .from('rencana')
      .select('*')
      .eq('id', rencanaId)
      .maybeSingle();

    if (errRencana) throw petakanGalatPostgres(errRencana.message);
    if (!rencana) return null;

    const [
      pihakRes,
      profilRes,
      kprRes,
      skenarioRes,
      persetujuanRes,
      pesanRes,
    ] = await Promise.all([
      klien.from('pihak').select('*').eq('rencana_id', rencanaId).order('dibuat'),
      klien.from('profil_dana').select('*').eq('rencana_id', rencanaId).maybeSingle(),
      klien.from('rencana_kpr').select('*').eq('rencana_id', rencanaId).maybeSingle(),
      klien
        .from('skenario')
        .select('*')
        .eq('rencana_id', rencanaId)
        .eq('versi', rencana.versi)
        .order('jumlah_tamu'),
      klien.from('persetujuan').select('*').eq('rencana_id', rencanaId).order('dibuat'),
      klien.from('pesan_vendor').select('*').eq('rencana_id', rencanaId).order('dibuat'),
    ]);

    pastikanTerbaca(pihakRes, profilRes, kprRes, skenarioRes, persetujuanRes, pesanRes);

    const pihakRows = (pihakRes.data ?? []) as Array<Record<string, unknown>>;
    const pihakIds = pihakRows.map((p) => p.id as string);

    // Membaca masukan (termasuk batas_rahasia) lewat admin setelah kepemilikan diverifikasi,
    // lalu WAJIB disaring lewat tampilanUntuk() sebelum dikembalikan ke pengguna atau AI.
    const masukanMap = new Map<
      string,
      { wajib: string[]; bisa_ditawar: string[]; batas_rahasia: number | null }
    >();
    if (pihakIds.length > 0) {
      const masukanRes = await admin
        .from('masukan')
        .select('pihak_id, wajib, bisa_ditawar, batas_rahasia')
        .in('pihak_id', pihakIds);
      pastikanTerbaca(masukanRes);

      for (const m of (masukanRes.data ?? []) as Array<Record<string, unknown>>) {
        masukanMap.set(m.pihak_id as string, {
          wajib: (m.wajib as string[]) ?? [],
          bisa_ditawar: (m.bisa_ditawar as string[]) ?? [],
          batas_rahasia:
            m.batas_rahasia === null || m.batas_rahasia === undefined
              ? null
              : Number(m.batas_rahasia),
        });
      }
    }

    const pihakLengkap: DataPihakLengkap[] = pihakRows.map((p) => ({
      id: p.id as string,
      rencana_id: p.rencana_id as string,
      peran: p.peran as DataPihakLengkap['peran'],
      nama: p.nama as string,
      pengguna_id: (p.pengguna_id as string | null | undefined) ?? null,
      berlaku_sampai: (p.berlaku_sampai as string | null) ?? null,
      masukan: masukanMap.get(p.id as string) ?? null,
    }));

    return {
      id: rencana.id as string,
      pemilik: rencana.pemilik as string,
      mode_demo: rencana.mode_demo !== false,
      status: rencana.status as string,
      versi: Number(rencana.versi),
      kota_kab: rencana.kota_kab as string,
      batas_tunggu_bulan: Number(rencana.batas_tunggu_bulan),
      target_tamu: Number(rencana.target_tamu ?? 300),
      harga_per_tamu: Number(rencana.harga_per_tamu ?? 200_000),
      biaya_gedung: Number(rencana.biaya_gedung ?? 0),
      kebutuhan_lain: Number(rencana.kebutuhan_lain ?? 60_000_000),
      jumlah_susun_ulang: Number(rencana.jumlah_susun_ulang),
      vendor_terpilih: (rencana.vendor_terpilih as string | null | undefined) ?? null,
      kedaluwarsa: rencana.kedaluwarsa as string,
      dibuat: rencana.dibuat as string,
      pihak: pihakLengkap,
      profil_dana: profilRes.data
        ? {
            tabungan: Number(profilRes.data.tabungan),
            dana_darurat: Number(profilRes.data.dana_darurat),
            setoran_bulanan: Number(profilRes.data.setoran_bulanan),
            gaji_gabungan: Number(profilRes.data.gaji_gabungan),
            cicilan_lain: Number(profilRes.data.cicilan_lain),
          }
        : null,
      rencana_kpr: kprRes.data
        ? {
            jenis: kprRes.data.jenis as JenisKpr,
            kondisi_rumah:
              (kprRes.data.kondisi_rumah as KondisiRumah | undefined) ?? 'baru_developer',
            tipe_rumah: (kprRes.data.tipe_rumah as string | undefined) ?? '45/72',
            harga_rumah: Number(kprRes.data.harga_rumah),
            biaya_awal: Number(kprRes.data.biaya_awal),
            biaya_renovasi: Number(kprRes.data.biaya_renovasi ?? 0),
            uang_muka_bp: Number(kprRes.data.uang_muka_bp),
            tenor_tahun: Number(kprRes.data.tenor_tahun),
            tenor_bulan:
              kprRes.data.tenor_bulan === null || kprRes.data.tenor_bulan === undefined
                ? null
                : Number(kprRes.data.tenor_bulan),
            bunga_promo_bp: Number(kprRes.data.bunga_promo_bp),
            lama_promo_tahun: Number(kprRes.data.lama_promo_tahun),
            bunga_lanjut_bp: Number(kprRes.data.bunga_lanjut_bp),
            batas_rasio_bp: Number(kprRes.data.batas_rasio_bp),
          }
        : null,
      skenario: (skenarioRes.data ?? []) as Array<Record<string, unknown>>,
      persetujuan: (persetujuanRes.data ?? []).map((ps) => ({
        id: ps.id as string,
        pihak_id: ps.pihak_id as string,
        versi: Number(ps.versi),
        objek: ps.objek as string,
        objek_id: (ps.objek_id as string | null) ?? null,
        keputusan: ps.keputusan as string,
        catatan: (ps.catatan as string) ?? '',
        dibuat: ps.dibuat as string,
      })),
      pesan_vendor: (pesanRes.data ?? []) as Array<Record<string, unknown>>,
    };
  }

  async ubahStatusRencana(
    akses: KonteksAkses,
    rencanaId: string,
    statusBaru: StatusRencana,
  ): Promise<void> {
    const klien = await this.klienTulis(akses, rencanaId);
    const { error } = await klien
      .from('rencana')
      .update({ status: statusBaru })
      .eq('id', rencanaId);
    if (error) throw petakanGalatPostgres(error.message);
  }

  /**
   * Angka hanya ditulis bila nilainya masih sama seperti saat dibaca. Tanpa ini, dua permintaan serentak
   * bisa sama-sama membaca 2 lalu keduanya menulis 3.
   */
  async tambahSusunUlang(akses: KonteksAkses, rencanaId: string): Promise<number> {
    const admin = buatKlienAdmin();
    for (let percobaan = 0; percobaan <= MAKS_SUSUN_ULANG; percobaan++) {
      const { jumlah_susun_ulang: saatIni } = await this.pastikanPemilik(akses, rencanaId);
      if (saatIni >= MAKS_SUSUN_ULANG) break;
      const { data: terubah, error } = await admin
        .from('rencana')
        .update({ jumlah_susun_ulang: saatIni + 1 })
        .eq('id', rencanaId)
        .eq('jumlah_susun_ulang', saatIni)
        .select('id');
      if (error) throw petakanGalatPostgres(error.message);
      if ((terubah ?? []).length > 0) return saatIni + 1;
    }
    throw new GalatAplikasi(
      'BATAS_SUSUN_ULANG',
      `Agen sudah menyusun ulang maksimal ${MAKS_SUSUN_ULANG} kali. Silakan ubah syarat secara manual.`,
      409,
    );
  }

  async simpanPengaturanPesta(
    akses: KonteksAkses,
    rencanaId: string,
    pengaturan: {
      target_tamu: number;
      harga_per_tamu: number;
      biaya_gedung?: number;
      kebutuhan_lain: number;
      kota_kab?: string;
      batas_tunggu_bulan?: number;
    },
  ): Promise<{ versi: number }> {
    const saatIni = await this.pastikanPemilik(akses, rencanaId);
    if (saatIni.status === 'TERKUNCI') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Rencana sudah terkunci. Buka versi baru terlebih dahulu untuk mengubah pengaturan pesta.',
        409,
      );
    }
    const klien = buatKlienAdmin();
    const muatan: Record<string, unknown> = {
      target_tamu: pengaturan.target_tamu,
      harga_per_tamu: pengaturan.harga_per_tamu,
      kebutuhan_lain: pengaturan.kebutuhan_lain,
      diubah: new Date().toISOString(),
    };
    if (pengaturan.biaya_gedung !== undefined) {
      muatan.biaya_gedung = pengaturan.biaya_gedung;
    }
    if (pengaturan.kota_kab !== undefined) muatan.kota_kab = pengaturan.kota_kab;
    if (pengaturan.batas_tunggu_bulan !== undefined) {
      muatan.batas_tunggu_bulan = pengaturan.batas_tunggu_bulan;
    }
    let { error } = await klien
      .from('rencana')
      .update(muatan)
      .eq('id', rencanaId);
    if (adalahGalatKolomHilang(error, 'biaya_gedung')) {
      const { biaya_gedung: biayaGedung, ...muatanTanpaGedung } = muatan;
      const resTanpaGedung = await klien
        .from('rencana')
        .update({
          ...muatanTanpaGedung,
          kebutuhan_lain: Number(muatanTanpaGedung.kebutuhan_lain) + Number(biayaGedung ?? 0),
        })
        .eq('id', rencanaId);
      error = resTanpaGedung.error;
    }
    if (error) throw petakanGalatPostgres(error.message);
    const terbaru = await this.pastikanPemilik(akses, rencanaId);
    return { versi: terbaru.versi };
  }

  async simpanProfilDana(
    akses: KonteksAkses,
    rencanaId: string,
    profil: NonNullable<RencanaLengkapInternal['profil_dana']>,
  ): Promise<{ versi: number }> {
    const klien = await this.klienTulis(akses, rencanaId);
    const { error } = await klien
      .from('profil_dana')
      .upsert(
        { rencana_id: rencanaId, ...profil, diubah: new Date().toISOString() },
        { onConflict: 'rencana_id' },
      );
    if (error) throw petakanGalatPostgres(error.message);
    const terbaru = await this.pastikanPemilik(akses, rencanaId);
    return { versi: terbaru.versi };
  }

  private async sisipkanAtauPerbaruiRencanaKpr(
    klien: SupabaseClient,
    rencanaId: string,
    kpr: NonNullable<RencanaLengkapInternal['rencana_kpr']>,
    mode: 'insert' | 'upsert',
  ): Promise<void> {
    const muatanLengkap = {
      rencana_id: rencanaId,
      ...kolomRencanaKpr(kpr),
      ...(mode === 'upsert' ? { diubah: new Date().toISOString() } : {}),
    };

    const { error } =
      mode === 'insert'
        ? await klien.from('rencana_kpr').insert(muatanLengkap)
        : await klien.from('rencana_kpr').upsert(muatanLengkap, { onConflict: 'rencana_id' });

    if (!error) return;

    if (
      adalahGalatKolomHilang(
        error,
        'kondisi_rumah',
        'tipe_rumah',
        'biaya_renovasi',
        'tenor_bulan',
      )
    ) {
      const muatanDasar = {
        rencana_id: rencanaId,
        jenis: kpr.jenis,
        harga_rumah: kpr.harga_rumah,
        biaya_awal: kpr.biaya_awal,
        uang_muka_bp: kpr.uang_muka_bp,
        tenor_tahun: kpr.tenor_tahun,
        bunga_promo_bp: kpr.bunga_promo_bp,
        lama_promo_tahun: kpr.lama_promo_tahun,
        bunga_lanjut_bp: kpr.bunga_lanjut_bp,
        batas_rasio_bp: kpr.batas_rasio_bp,
        ...(mode === 'upsert' ? { diubah: new Date().toISOString() } : {}),
      };
      const { error: errDasar } =
        mode === 'insert'
          ? await klien.from('rencana_kpr').insert(muatanDasar)
          : await klien.from('rencana_kpr').upsert(muatanDasar, { onConflict: 'rencana_id' });
      if (errDasar) throw petakanGalatPostgres(errDasar.message);
      return;
    }

    throw petakanGalatPostgres(error.message);
  }

  async simpanRencanaKpr(
    akses: KonteksAkses,
    rencanaId: string,
    kpr: NonNullable<RencanaLengkapInternal['rencana_kpr']>,
  ): Promise<{ versi: number }> {
    const klien = await this.klienTulis(akses, rencanaId);
    await this.sisipkanAtauPerbaruiRencanaKpr(klien, rencanaId, kpr, 'upsert');
    const terbaru = await this.pastikanPemilik(akses, rencanaId);
    return { versi: terbaru.versi };
  }

  async simpanMasukanPihak(
    akses: KonteksAkses,
    rencanaId: string,
    masukan: {
      pihak_id: string;
      wajib: string[];
      bisa_ditawar: string[];
      batas_rahasia?: number | null;
    },
  ): Promise<{ versi: number }> {
    await this.pastikanPemilik(akses, rencanaId);
    const klien = this.klienUntuk(akses);
    const admin = buatKlienAdmin();

    const { data: pihak, error: errPihak } = await klien
      .from('pihak')
      .select('id')
      .eq('id', masukan.pihak_id)
      .eq('rencana_id', rencanaId)
      .maybeSingle();
    if (errPihak) throw petakanGalatPostgres(errPihak.message);

    if (!pihak) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Pihak tidak ditemukan pada rencana ini.', 404);
    }

    const muatan: Record<string, unknown> = {
      pihak_id: masukan.pihak_id,
      wajib: masukan.wajib,
      bisa_ditawar: masukan.bisa_ditawar,
      diubah: new Date().toISOString(),
    };
    if (masukan.batas_rahasia !== undefined) {
      muatan.batas_rahasia = masukan.batas_rahasia;
    }

    const { error } = await admin
      .from('masukan')
      .upsert(muatan, { onConflict: 'pihak_id' });
    if (error) throw petakanGalatPostgres(error.message);

    const terbaru = await this.pastikanPemilik(akses, rencanaId);
    return { versi: terbaru.versi };
  }

  async simpanDaftarSkenario(
    akses: KonteksAkses,
    rencanaId: string,
    versi: number,
    daftar: Array<Omit<BarisSkenario, 'id' | 'rencana_id' | 'versi'>>,
  ): Promise<BarisSkenario[]> {
    const { data, error } = await buatKlienAdmin().rpc('ganti_skenario', {
      p_rencana_id: rencanaId,
      p_versi: versi,
      p_pemilik: akses.userId,
      p_daftar: daftar,
    });
    if (error) throw petakanGalatPostgres(error.message);
    return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      id: row.id as string,
      rencana_id: row.rencana_id as string,
      versi: Number(row.versi),
      label: row.label as string,
      jumlah_tamu: Number(row.jumlah_tamu),
      biaya_pesta: Number(row.biaya_pesta),
      sisa_dana: Number(row.sisa_dana),
      bulan_menunggu:
        row.bulan_menunggu === null ? null : Number(row.bulan_menunggu),
      cicilan_awal: Number(row.cicilan_awal),
      cicilan_lanjut: Number(row.cicilan_lanjut),
      rasio_bp: row.rasio_bp === null ? null : Number(row.rasio_bp),
      alasan: (row.alasan as string) ?? '',
      detail_hitung: (row.detail_hitung as Record<string, unknown>) ?? {},
    }));
  }

  async ambilAturanSubsidi(
    wilayah: string,
    statusNikah: StatusNikah,
  ): Promise<AturanKprSubsidi | null> {
    const admin = buatKlienAdmin();
    const target = /jakarta|bogor|depok|tangerang|bekasi|jabodetabek/i.test(wilayah)
      ? 'Jabodetabek'
      : wilayah;

    const { data, error } = await admin
      .from('aturan_kpr')
      .select('*')
      .eq('jenis', 'subsidi')
      .eq('wilayah', target)
      .eq('status_nikah', statusNikah)
      .maybeSingle();

    if (error) throw petakanGalatPostgres(error.message);
    if (!data) return null;
    return {
      wilayah: data.wilayah as string,
      statusNikah: data.status_nikah as StatusNikah,
      batasGaji: Number(data.batas_gaji),
      batasHargaRumah:
        data.batas_harga_rumah === null ? null : Number(data.batas_harga_rumah),
      bungaBp: Number(data.bunga_bp),
      tenorMaksTahun: Number(data.tenor_maks_tahun),
      uangMukaMinBp: Number(data.uang_muka_min_bp),
      sumberUrl: data.sumber_url as string,
      diambilPada: String(data.diambil_pada),
      berlakuMulai: String(data.berlaku_mulai),
      status: data.status as AturanKprSubsidi['status'],
    };
  }

  async ambilDaftarHarga(filter: {
    kategori?: KategoriVendor;
    kota_kab?: string;
  }): Promise<BarisHarga[]> {
    const admin = buatKlienAdmin();
    let query = admin.from('harga').select('*');
    if (filter.kategori) query = query.eq('kategori', filter.kategori);
    if (filter.kota_kab) query = query.ilike('kota_kab', escapePolaLike(filter.kota_kab));

    const { data, error } = await query;
    if (!error && data) {
      return data.map((row) => ({
        kategori: row.kategori as KategoriVendor,
        kota_kab: row.kota_kab as string,
        nama_item: row.nama_item as string,
        harga_min: Number(row.harga_min),
        harga_maks: Number(row.harga_maks),
        satuan: row.satuan as string,
        sumber_url: row.sumber_url as string,
        diambil_pada: String(row.diambil_pada),
        status: row.status as BarisHarga['status'],
        catatan: (row.catatan as string) ?? '',
      }));
    }

    // Fallback membaca CSV lokal hanya bila query basis data gagal
    return bacaCsvHarga().filter((b) => {
      if (filter.kategori && b.kategori !== filter.kategori) return false;
      if (filter.kota_kab && b.kota_kab.toLowerCase() !== filter.kota_kab.toLowerCase()) {
        return false;
      }
      return true;
    });
  }

  async ambilDaftarVendor(kotaKab?: string): Promise<BarisVendor[]> {
    const admin = buatKlienAdmin();
    let q = admin.from('vendor').select('*').eq('simulasi', true);
    if (kotaKab) q = q.ilike('kota_kab', escapePolaLike(kotaKab));
    // Vendor pertama dipakai agen sebagai pilihan bawaan, jadi urutannya harus tetap
    const { data, error } = await q.order('id');
    if (error) throw petakanGalatPostgres(error.message);
    return (data ?? []) as BarisVendor[];
  }

  async ambilVendorById(vendorId: string): Promise<BarisVendor | null> {
    const admin = buatKlienAdmin();
    const { data, error } = await admin
      .from('vendor')
      .select('*')
      .eq('id', vendorId)
      .maybeSingle();
    if (error) throw petakanGalatPostgres(error.message);
    return (data as BarisVendor | null) ?? null;
  }

  async buatDrafPesan(
    akses: KonteksAkses,
    data: {
      rencana_id: string;
      vendor_id: string | null;
      versi_rencana: number;
      jumlah_tamu: number;
      isi: string;
      putaran?: number;
      saluran?: SaluranPesan;
      email_tujuan?: string | null;
      vendor_nama_bebas?: string | null;
    },
  ): Promise<BarisPesanVendor> {
    const klien = await this.klienTulis(akses, data.rencana_id);
    const muatanLengkap = {
      rencana_id: data.rencana_id,
      vendor_id: data.vendor_id,
      versi_rencana: data.versi_rencana,
      jumlah_tamu: data.jumlah_tamu,
      isi: data.isi,
      status: 'draf',
      arah: 'keluar',
      putaran: data.putaran ?? 1,
      saluran: data.saluran ?? 'simulasi',
      email_tujuan: data.email_tujuan ?? null,
      vendor_nama_bebas: data.vendor_nama_bebas ?? null,
    };

    let { data: row, error } = await klien
      .from('pesan_vendor')
      .insert(muatanLengkap)
      .select('*')
      .single();

    if (adalahGalatKolomHilang(error, 'saluran', 'putaran')) {
      const resDasar = await klien
        .from('pesan_vendor')
        .insert({
          rencana_id: data.rencana_id,
          vendor_id: data.vendor_id,
          versi_rencana: data.versi_rencana,
          jumlah_tamu: data.jumlah_tamu,
          isi: data.isi,
          status: 'draf',
        })
        .select('*')
        .single();
      row = resDasar.data;
      error = resDasar.error;
    }

    if (error || !row) throw petakanGalatPostgres(error?.message ?? 'Gagal membuat draf.');
    return {
      ...(row as BarisPesanVendor),
      arah: ((row as Record<string, unknown>).arah as ArahPesan | undefined) ?? 'keluar',
      putaran: Number((row as Record<string, unknown>).putaran ?? 1),
      saluran:
        ((row as Record<string, unknown>).saluran as SaluranPesan | undefined) ?? 'simulasi',
      email_tujuan: ((row as Record<string, unknown>).email_tujuan as string | null) ?? null,
      vendor_nama_bebas:
        ((row as Record<string, unknown>).vendor_nama_bebas as string | null) ?? null,
      email_message_id:
        ((row as Record<string, unknown>).email_message_id as string | null) ?? null,
    };
  }

  async perbaruiMetadataPesan(
    pesanId: string,
    meta: {
      saluran?: SaluranPesan;
      email_tujuan?: string | null;
      vendor_nama_bebas?: string | null;
      email_message_id?: string | null;
    },
  ): Promise<void> {
    const admin = buatKlienAdmin();
    const { error } = await admin.from('pesan_vendor').update(meta).eq('id', pesanId);
    if (
      error &&
      !adalahGalatKolomHilang(
        error,
        'saluran',
        'email_tujuan',
        'vendor_nama_bebas',
        'email_message_id',
      )
    ) {
      throw petakanGalatPostgres(error.message);
    }
  }

  async ambilPesanById(
    akses: KonteksAkses,
    pesanId: string,
  ): Promise<BarisPesanVendor | null> {
    const klien = this.klienUntuk(akses);
    const { data, error } = await klien
      .from('pesan_vendor')
      .select('*')
      .eq('id', pesanId)
      .maybeSingle();
    if (error) throw petakanGalatPostgres(error.message);
    return (data as BarisPesanVendor | null) ?? null;
  }

  async kirimPesanAtomik(
    akses: KonteksAkses,
    pesanId: string,
    kunciIdempoten: string,
  ): Promise<{ status: 'terkirim' | 'SUDAH_TERKIRIM'; pesan_id: string }> {
    const admin = buatKlienAdmin();
    const { data, error } = await admin.rpc('kirim_pesan', {
      p_pesan_id: pesanId,
      p_kunci_idempoten: kunciIdempoten,
      p_pemilik: akses.userId,
    });
    if (error) throw petakanGalatPostgres(error.message);
    const hasil = data as { status: 'terkirim' | 'SUDAH_TERKIRIM'; pesan_id: string };
    return hasil;
  }

  async buatDrafKelompok(
    akses: KonteksAkses,
    data: Parameters<AntarmukaPenyimpanan['buatDrafKelompok']>[1],
  ): Promise<BarisPesanVendor[]> {
    const klien = await this.klienTulis(akses, data.rencana_id);
    const kelompokId = randomUUID();
    // Satu perintah insert, jadi tidak ada kelompok yang tersimpan sebagian
    const { data: baris, error } = await klien
      .from('pesan_vendor')
      .insert(
        data.pesan.map((p) => ({
          ...p,
          rencana_id: data.rencana_id,
          versi_rencana: data.versi_rencana,
          jumlah_tamu: data.jumlah_tamu,
          status: 'draf',
          arah: 'keluar',
          putaran: 1,
          saluran: 'simulasi',
          kelompok_id: kelompokId,
        })),
      )
      .select('*');
    if (error) throw petakanGalatPostgres(error.message);
    return (baris ?? []) as BarisPesanVendor[];
  }

  async kirimKelompokAtomik(
    akses: KonteksAkses,
    data: Parameters<AntarmukaPenyimpanan['kirimKelompokAtomik']>[1],
  ): Promise<{ status: 'terkirim' | 'SUDAH_TERKIRIM' }> {
    const { data: hasil, error } = await buatKlienAdmin().rpc('kirim_kelompok_pesan', {
      p_rencana_id: data.rencana_id,
      p_kelompok_id: data.kelompok_id,
      p_kunci_idempoten: data.kunci_idempoten,
      p_pemilik: akses.userId,
      p_balasan: data.balasan,
    });
    if (error) throw petakanGalatPostgres(error.message);
    return hasil as { status: 'terkirim' | 'SUDAH_TERKIRIM' };
  }

  async pilihVendorRencana(
    akses: KonteksAkses,
    rencanaId: string,
    versi: number,
    vendorNama: string,
  ): Promise<{ persetujuan_dibatalkan: number }> {
    const { data, error } = await buatKlienAdmin().rpc('pilih_vendor_rencana', {
      p_rencana_id: rencanaId,
      p_versi: versi,
      p_pemilik: akses.userId,
      p_vendor_nama: vendorNama,
    });
    if (error) throw petakanGalatPostgres(error.message);
    return data as { persetujuan_dibatalkan: number };
  }

  async kembalikanPesanKeDraf(pesanId: string): Promise<void> {
    const admin = buatKlienAdmin();
    const { data: pesan, error } = await admin
      .from('pesan_vendor')
      .update({ status: 'draf', kunci_idempoten: null, dikirim_pada: null })
      .eq('id', pesanId)
      .select('rencana_id')
      .single();
    if (error || !pesan) throw petakanGalatPostgres(error?.message ?? 'Gagal mengembalikan draf.');
    const { error: errStatus } = await admin
      .from('rencana')
      .update({ status: 'MENUNGGU_IZIN_KIRIM' })
      .eq('id', pesan.rencana_id)
      .eq('status', 'MENUNGGU_BALASAN');
    if (errStatus) throw petakanGalatPostgres(errStatus.message);
  }

  async simpanPenawaran(
    akses: KonteksAkses,
    data: {
      rencana_id: string;
      pesan_id: string | null;
      vendor_nama: string;
      kategori: KategoriVendor;
      sumber: 'simulasi' | 'manual' | 'portal_vendor' | 'email_resend';
      isi_asli: string;
    },
  ): Promise<BarisPenawaran> {
    await this.pastikanPemilik(akses, data.rencana_id);
    const admin = buatKlienAdmin();
    const { data: row, error } = await admin
      .from('penawaran')
      .insert(data)
      .select('*')
      .single();
    if (error || !row) throw petakanGalatPostgres(error?.message ?? 'Gagal menyimpan penawaran.');
    return {
      ...(row as Omit<BarisPenawaran, 'biaya'>),
      biaya: [],
    };
  }

  async ambilDaftarPenawaran(
    akses: KonteksAkses,
    rencanaId: string,
  ): Promise<BarisPenawaran[]> {
    const klien = this.klienUntuk(akses);
    const { data, error } = await klien
      .from('penawaran')
      .select('*, biaya(*)')
      .eq('rencana_id', rencanaId)
      .order('dibuat', { ascending: false });
    if (error) throw petakanGalatPostgres(error.message);
    return (data ?? []).map((p) => ({
      id: p.id as string,
      rencana_id: p.rencana_id as string,
      pesan_id: (p.pesan_id as string | null) ?? null,
      vendor_nama: p.vendor_nama as string,
      kategori: p.kategori as KategoriVendor,
      sumber: p.sumber as 'simulasi' | 'manual',
      isi_asli: p.isi_asli as string,
      diterima_pada: p.diterima_pada as string,
      biaya: ((p.biaya as Array<Record<string, unknown>>) ?? []).map((b) => ({
        id: b.id as string,
        jenis: b.jenis as string,
        nilai: b.nilai === null ? null : Number(b.nilai),
        kutipan: b.kutipan as string,
        perlu_ditanyakan: Boolean(b.perlu_ditanyakan),
      })),
    }));
  }

  async ambilPenawaranById(
    akses: KonteksAkses,
    penawaranId: string,
  ): Promise<BarisPenawaran | null> {
    const klien = this.klienUntuk(akses);
    const { data, error } = await klien
      .from('penawaran')
      .select('*, biaya(*)')
      .eq('id', penawaranId)
      .maybeSingle();
    if (error) throw petakanGalatPostgres(error.message);
    if (!data) return null;
    return {
      id: data.id as string,
      rencana_id: data.rencana_id as string,
      pesan_id: (data.pesan_id as string | null) ?? null,
      vendor_nama: data.vendor_nama as string,
      kategori: data.kategori as KategoriVendor,
      sumber: data.sumber as 'simulasi' | 'manual',
      isi_asli: data.isi_asli as string,
      diterima_pada: data.diterima_pada as string,
      biaya: ((data.biaya as Array<Record<string, unknown>>) ?? []).map((b) => ({
        id: b.id as string,
        jenis: b.jenis as string,
        nilai: b.nilai === null ? null : Number(b.nilai),
        kutipan: b.kutipan as string,
        perlu_ditanyakan: Boolean(b.perlu_ditanyakan),
      })),
    };
  }

  async simpanDaftarBiaya(
    akses: KonteksAkses,
    penawaranId: string,
    daftar: ButirBiayaTerbongkar[],
  ): Promise<Array<ButirBiayaTerbongkar & { id: string }>> {
    const penawaran = await this.ambilPenawaranById(akses, penawaranId);
    if (!penawaran) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Penawaran tidak ditemukan.', 404);
    }
    const { data, error } = await buatKlienAdmin().rpc('ganti_biaya', {
      p_penawaran_id: penawaranId,
      p_pemilik: akses.userId,
      p_daftar: daftar,
    });
    if (error) throw petakanGalatPostgres(error.message);
    return ((data ?? []) as Array<Record<string, unknown>>).map((b) => ({
      id: b.id as string,
      jenis: b.jenis as string,
      nilai: b.nilai === null ? null : Number(b.nilai),
      kutipan: b.kutipan as string,
      perlu_ditanyakan: Boolean(b.perlu_ditanyakan),
    }));
  }

  async tandaiPesanDitolak(akses: KonteksAkses, pesanId: string): Promise<void> {
    const pesan = await this.ambilPesanById(akses, pesanId);
    if (!pesan) return;
    const klien = await this.klienTulis(akses, pesan.rencana_id);
    const { error } = await klien
      .from('pesan_vendor')
      .update({ status: 'ditolak' })
      .eq('id', pesanId)
      .eq('status', 'draf');
    if (error) throw petakanGalatPostgres(error.message);
  }

  async catatPersetujuan(
    akses: KonteksAkses,
    data: Parameters<AntarmukaPenyimpanan['catatPersetujuan']>[1],
  ): Promise<{ id: string }> {
    const klien = await this.klienTulis(akses, data.rencana_id);
    // Hindari perilaku ambigu PostgREST upsert dengan NULLS NOT DISTINCT pada objek_id = null
    const cariIdAda = async (): Promise<string | undefined> => {
      let qCari = klien
        .from('persetujuan')
        .select('id')
        .eq('rencana_id', data.rencana_id)
        .eq('versi', data.versi)
        .eq('pihak_id', data.pihak_id)
        .eq('objek', data.objek);

      qCari =
        data.objek_id === null
          ? qCari.is('objek_id', null)
          : qCari.eq('objek_id', data.objek_id);

      const { data: sudahAda, error: errCari } = await qCari.maybeSingle();
      if (errCari) throw petakanGalatPostgres(errCari.message);
      return sudahAda?.id as string | undefined;
    };

    const perbaruiAda = async (id: string): Promise<{ id: string }> => {
      const { error: errUpd } = await klien
        .from('persetujuan')
        .update({ keputusan: data.keputusan, catatan: data.catatan })
        .eq('id', id);
      if (errUpd) throw petakanGalatPostgres(errUpd.message);
      return { id };
    };

    const idAda = await cariIdAda();
    if (idAda) return perbaruiAda(idAda);

    const { data: row, error } = await klien
      .from('persetujuan')
      .insert(data)
      .select('id')
      .single();
    if (error?.code === '23505') {
      const idBentrok = await cariIdAda();
      if (idBentrok) return perbaruiAda(idBentrok);
    }
    if (error || !row) throw petakanGalatPostgres(error?.message ?? 'Gagal mencatat persetujuan.');
    return { id: row.id as string };
  }

  async kunciRencanaAtomik(
    akses: KonteksAkses,
    rencanaId: string,
    versi: number,
  ): Promise<{ status: 'TERKUNCI'; versi: number }> {
    const admin = buatKlienAdmin();
    const { data, error } = await admin.rpc('kunci_rencana', {
      p_rencana_id: rencanaId,
      p_versi: versi,
      p_pemilik: akses.userId,
    });
    if (error) throw petakanGalatPostgres(error.message);
    const hasil = data as { status: 'TERKUNCI'; versi: number };
    return hasil;
  }

  async hapusRencana(akses: KonteksAkses, rencanaId: string): Promise<void> {
    await this.pastikanPemilik(akses, rencanaId);
    const admin = buatKlienAdmin();
    // Tabel lain ikut terhapus lewat on delete cascade
    const { data, error } = await admin
      .from('rencana')
      .delete()
      .eq('id', rencanaId)
      .eq('pemilik', akses.userId)
      .select('id');
    if (error) throw petakanGalatPostgres(error.message);
    if (!data || data.length === 0) {
      throw new GalatAplikasi('TIDAK_BERWENANG', 'Hanya pembuat rencana yang bisa menghapusnya.', 403);
    }
  }

  async resetRencanaKeDemo(
    akses: KonteksAkses,
    rencanaId: string,
    dataDemo: Parameters<AntarmukaPenyimpanan['buatRencana']>[1],
  ): Promise<RencanaLengkapInternal> {
    // Hapus dan isi ulang berjalan dalam satu transaksi, jadi rencana lama tetap utuh bila gagal di tengah
    const { error } = await buatKlienAdmin().rpc('atur_ulang_rencana_contoh', {
      p_rencana_id: rencanaId,
      p_pemilik: akses.userId,
      p_data: {
        kota_kab: dataDemo.kota_kab,
        batas_tunggu_bulan: dataDemo.batas_tunggu_bulan,
        target_tamu: dataDemo.target_tamu ?? 300,
        harga_per_tamu: dataDemo.harga_per_tamu ?? 200_000,
        biaya_gedung: dataDemo.biaya_gedung ?? 0,
        kebutuhan_lain: dataDemo.kebutuhan_lain ?? 60_000_000,
        pihak: dataDemo.pihak,
        profil_dana: dataDemo.profil_dana ?? null,
        rencana_kpr: dataDemo.rencana_kpr ? kolomRencanaKpr(dataDemo.rencana_kpr) : null,
      },
    });
    if (error) throw petakanGalatPostgres(error.message);

    const hasil = await this.ambilRencanaLengkap(akses, rencanaId);
    if (!hasil) throw new GalatAplikasi('KESALAHAN_SERVER', 'Gagal memuat ulang demo.', 500);
    return hasil;
  }

  async catatRiwayatAgen(data: {
    rencana_id: string;
    langkah_ke: number;
    sub_tugas: string;
    alat: string;
    masukan: unknown;
    hasil: unknown;
    durasi_ms: number;
    galat?: string | null;
    mode_cadangan?: boolean;
  }): Promise<BarisRiwayatAgen> {
    const admin = buatKlienAdmin();
    const { data: row, error } = await admin
      .from('riwayat_agen')
      .insert({
        rencana_id: data.rencana_id,
        langkah_ke: data.langkah_ke,
        sub_tugas: data.sub_tugas,
        alat: data.alat,
        masukan: data.masukan ?? {},
        hasil: data.hasil ?? {},
        durasi_ms: data.durasi_ms,
        galat: data.galat ?? null,
        mode_cadangan: Boolean(data.mode_cadangan),
      })
      .select('*')
      .single();
    if (error || !row) {
      throw petakanGalatPostgres(error?.message ?? 'Gagal mencatat riwayat agen.');
    }
    return row as BarisRiwayatAgen;
  }

  async ambilRiwayatAgen(
    akses: KonteksAkses,
    rencanaId: string,
  ): Promise<BarisRiwayatAgen[]> {
    const klien = this.klienUntuk(akses);
    const { data, error } = await klien
      .from('riwayat_agen')
      .select('*')
      .eq('rencana_id', rencanaId)
      .order('dibuat', { ascending: true });
    if (error) throw petakanGalatPostgres(error.message);
    return (data ?? []) as BarisRiwayatAgen[];
  }

  async cekKuotaHarian(
    pemilik: string,
    jenis: JenisKuota,
    batasMaksimal: number,
  ): Promise<{ terpakai: number; batas: number }> {
    const admin = buatKlienAdmin();
    const hariIni = new Date().toISOString().slice(0, 10);
    const { data: ada, error } = await admin
      .from('pemakaian')
      .select('*')
      .eq('pemilik', pemilik)
      .eq('tanggal', hariIni)
      .maybeSingle();
    if (error) throw petakanGalatPostgres(error.message);

    const saatIni = ada ? Number(ada[jenis] ?? 0) : 0;
    if (saatIni >= batasMaksimal) {
      throw new GalatAplikasi(
        'BATAS_PEMAKAIAN',
        'Kuota pemakaian harian untuk sesi demo ini sudah tercapai. Hitungan pesta dan KPR tetap dapat digunakan.',
        429,
      );
    }
    return { terpakai: saatIni, batas: batasMaksimal };
  }

  /**
   * Mengubah hitungan hanya bila nilainya masih sama seperti saat dibaca, lalu mencoba lagi bila
   * didahului permintaan lain. Tanpa ini, permintaan serentak bisa melewati batas harian.
   */
  private async ubahKuotaHarian(
    pemilik: string,
    jenis: JenisKuota,
    hitungBaru: (saatIni: number) => number | null,
  ): Promise<number | null> {
    const admin = buatKlienAdmin();
    const hariIni = new Date().toISOString().slice(0, 10);

    for (let percobaan = 0; percobaan < MAKS_PERCOBAAN_KUOTA; percobaan++) {
      const { data: ada, error } = await admin
        .from('pemakaian')
        .select('*')
        .eq('pemilik', pemilik)
        .eq('tanggal', hariIni)
        .maybeSingle();
      if (error) throw petakanGalatPostgres(error.message);

      const saatIni = ada ? Number(ada[jenis] ?? 0) : 0;
      const baru = hitungBaru(saatIni);
      if (baru === null) return null;

      if (ada) {
        const { data: terubah, error: errUbah } = await admin
          .from('pemakaian')
          .update({ [jenis]: baru })
          .eq('id', ada.id)
          .eq(jenis, saatIni)
          .select('id');
        if (errUbah) throw petakanGalatPostgres(errUbah.message);
        if ((terubah ?? []).length > 0) return baru;
      } else {
        const { error: errBuat } = await admin
          .from('pemakaian')
          .insert({ pemilik, tanggal: hariIni, [jenis]: baru });
        if (!errBuat) return baru;
        const didahuluiPermintaanLain = errBuat.code === '23505';
        if (!didahuluiPermintaanLain) throw petakanGalatPostgres(errBuat.message);
      }
      await new Promise((lanjut) => setTimeout(lanjut, Math.random() * 40 * (percobaan + 1)));
    }

    throw new GalatAplikasi(
      'BATAS_PEMAKAIAN',
      'Terlalu banyak permintaan bersamaan. Coba lagi sebentar.',
      429,
    );
  }

  async pakaiKuotaHarian(
    pemilik: string,
    jenis: JenisKuota,
    batasMaksimal: number,
  ): Promise<{ terpakai: number; batas: number }> {
    const terpakai = await this.ubahKuotaHarian(pemilik, jenis, (saatIni) =>
      saatIni >= batasMaksimal ? null : saatIni + 1,
    );
    if (terpakai === null) {
      throw new GalatAplikasi(
        'BATAS_PEMAKAIAN',
        'Kuota pemakaian harian untuk sesi demo ini sudah tercapai. Hitungan pesta dan KPR tetap dapat digunakan.',
        429,
      );
    }
    return { terpakai, batas: batasMaksimal };
  }

  async kembalikanKuotaHarian(pemilik: string, jenis: JenisKuota): Promise<void> {
    await this.ubahKuotaHarian(pemilik, jenis, (saatIni) => (saatIni > 0 ? saatIni - 1 : null));
  }

  async totalPemakaianHariIni(jenis: JenisKuota): Promise<number> {
    const { data, error } = await buatKlienAdmin().rpc('jumlah_pemakaian_harian', {
      p_tanggal: new Date().toISOString().slice(0, 10),
      p_jenis: jenis,
    });
    if (error) throw petakanGalatPostgres(error.message);
    return Number(data ?? 0);
  }

  async ambilHasilPencarian(kunci: string, sejak: Date): Promise<HasilPencarianPasarLive | null> {
    const { data, error } = await buatKlienAdmin()
      .from('catatan_pencarian')
      .select('hasil')
      .eq('kunci', kunci)
      .not('hasil', 'is', null)
      .gte('dibuat', sejak.toISOString())
      .order('dibuat', { ascending: false })
      .limit(1);
    if (error) return this.catatanPencarianCadangan.ambil(kunci, sejak);
    return (data?.[0]?.hasil as HasilPencarianPasarLive | undefined) ?? null;
  }

  /**
   * Catatan ditulis dulu, baru dihitung. Dengan urutan ini, banyak permintaan yang datang
   * bersamaan tidak bisa bersama-sama melewati batas.
   */
  async pesanJatahPencarian(kunci: string, batasHarian: number): Promise<string | null> {
    const admin = buatKlienAdmin();
    const { data: catatan, error: galatTulis } = await admin
      .from('catatan_pencarian')
      .insert({ kunci })
      .select('id')
      .single();
    if (galatTulis || !catatan) return this.catatanPencarianCadangan.pesan(kunci, batasHarian);

    const { count, error: galatHitung } = await admin
      .from('catatan_pencarian')
      .select('id', { count: 'exact', head: true })
      .gte('dibuat', awalHariIni().toISOString());
    const jatahTersedia = !galatHitung && count !== null && count <= batasHarian;
    if (jatahTersedia) return catatan.id as string;

    await admin.from('catatan_pencarian').delete().eq('id', catatan.id);
    return null;
  }

  async simpanHasilPencarian(id: string, hasil: HasilPencarianPasarLive): Promise<void> {
    if (this.catatanPencarianCadangan.simpan(id, hasil)) return;
    // Gagal menyimpan hanya berarti pencarian berikutnya tidak bisa memakai ulang hasil ini
    await buatKlienAdmin().from('catatan_pencarian').update({ hasil }).eq('id', id);
  }

  async buatPihakTautanKeluarga(
    akses: KonteksAkses,
    data: {
      rencana_id: string;
      nama: string;
      kode_hash: string;
      berlaku_sampai: string;
    },
  ): Promise<{ pihak_id: string }> {
    await this.pastikanPemilik(akses, data.rencana_id);
    const admin = buatKlienAdmin();
    const { data: row, error } = await admin
      .from('pihak')
      .insert({
        rencana_id: data.rencana_id,
        peran: 'keluarga',
        nama: data.nama,
        kode_hash: data.kode_hash,
        berlaku_sampai: data.berlaku_sampai,
      })
      .select('id')
      .single();
    if (error || !row) throw petakanGalatPostgres(error?.message ?? 'Gagal membuat tautan.');
    return { pihak_id: row.id as string };
  }

  async simpanMasukanTautanKeluarga(
    kodeHash: string,
    wajib: string[],
    bisaDitawar: string[],
  ): Promise<{ rencana_id: string; pihak_id: string; nama: string }> {
    const admin = buatKlienAdmin();
    const { data: pihak, error } = await admin
      .from('pihak')
      .select('id, rencana_id, nama, berlaku_sampai')
      .eq('kode_hash', kodeHash)
      .eq('peran', 'keluarga')
      .maybeSingle();

    if (error) throw petakanGalatPostgres(error.message);
    if (!pihak) throw galatTautanKeluargaTidakBerlaku();
    if (pihak.berlaku_sampai && new Date(String(pihak.berlaku_sampai)).getTime() < Date.now()) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Tautan masukan keluarga sudah kedaluwarsa.',
        401,
      );
    }

    // Kode dicabut lebih dulu, jadi dari dua kiriman serentak hanya satu yang tersimpan
    const { data: dicabut, error: errCabut } = await admin
      .from('pihak')
      .update({ kode_hash: null })
      .eq('id', pihak.id)
      .eq('kode_hash', kodeHash)
      .select('id');
    if (errCabut) throw petakanGalatPostgres(errCabut.message);
    if ((dicabut ?? []).length === 0) throw galatTautanKeluargaTidakBerlaku();

    const { error: errUpsert } = await admin.from('masukan').upsert(
      {
        pihak_id: pihak.id,
        wajib,
        bisa_ditawar: bisaDitawar,
        batas_rahasia: null,
        diubah: new Date().toISOString(),
      },
      { onConflict: 'pihak_id' },
    );
    if (errUpsert) {
      // Masukan belum tersimpan, jadi keluarga harus bisa mencoba lagi dengan tautan yang sama
      await admin.from('pihak').update({ kode_hash: kodeHash }).eq('id', pihak.id);
      throw petakanGalatPostgres(errUpsert.message);
    }

    return {
      rencana_id: pihak.rencana_id as string,
      pihak_id: pihak.id as string,
      nama: pihak.nama as string,
    };
  }

  async simpanKodeUndanganPasangan(
    akses: KonteksAkses,
    rencanaId: string,
    kodeHash: string,
    berlakuSampai: string,
  ): Promise<{ pihak_id: string; nama: string }> {
    await this.pastikanPemilik(akses, rencanaId);
    const admin = buatKlienAdmin();
    const { error: errMode } = await admin
      .from('rencana')
      .update({ mode_demo: false })
      .eq('id', rencanaId);
    if (errMode) throw petakanGalatPostgres(errMode.message);
    const { data: calonB, error } = await admin
      .from('pihak')
      .select('id, nama')
      .eq('rencana_id', rencanaId)
      .eq('peran', 'calon_b')
      .single();
    if (error || !calonB) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Data pasangan tidak ditemukan.', 404);
    }
    const { error: errUpd } = await admin
      .from('pihak')
      .update({ kode_undangan_hash: kodeHash, berlaku_sampai: berlakuSampai })
      .eq('id', calonB.id);
    if (errUpd) throw petakanGalatPostgres(errUpd.message);
    return { pihak_id: calonB.id as string, nama: calonB.nama as string };
  }

  async gabungPasanganDenganKode(
    akses: KonteksAkses,
    kodeHash: string,
    namaBaru?: string,
  ): Promise<{ rencana_id: string; pihak_id: string; peran: 'calon_b'; nama: string }> {
    const admin = buatKlienAdmin();
    const { data: calonB, error } = await admin
      .from('pihak')
      .select('id, rencana_id, nama, pengguna_id, berlaku_sampai')
      .eq('kode_undangan_hash', kodeHash)
      .eq('peran', 'calon_b')
      .maybeSingle();
    if (error) throw petakanGalatPostgres(error.message);
    if (!calonB) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Kode undangan pasangan tidak ditemukan atau tidak sah.',
        401,
      );
    }
    const { data: rencana, error: errRencana } = await admin
      .from('rencana')
      .select('pemilik')
      .eq('id', calonB.rencana_id)
      .single();
    if (errRencana) throw petakanGalatPostgres(errRencana.message);
    pastikanUndanganBolehDipakai({
      pemilikRencana: rencana.pemilik as string,
      penggunaCalonB: calonB.pengguna_id as string | null,
      berlakuSampai: calonB.berlaku_sampai as string | null,
      penggunaId: akses.userId,
    });
    const namaAkhir = namaBaru && namaBaru.trim() ? namaBaru.trim() : (calonB.nama as string);
    // Syarat pengguna_id mencegah dua perangkat memakai undangan yang sama pada saat bersamaan
    const ubahPihak = admin
      .from('pihak')
      .update({ pengguna_id: akses.userId, nama: namaAkhir })
      .eq('id', calonB.id);
    const { data: terubah, error: errUpd } = await (calonB.pengguna_id
      ? ubahPihak.eq('pengguna_id', akses.userId)
      : ubahPihak.is('pengguna_id', null)
    ).select('id');
    if (errUpd) throw petakanGalatPostgres(errUpd.message);
    if ((terubah ?? []).length === 0) throw galatUndanganSudahDipakai();
    const { error: errMode } = await admin
      .from('rencana')
      .update({ mode_demo: false })
      .eq('id', calonB.rencana_id);
    if (errMode) throw petakanGalatPostgres(errMode.message);

    return {
      rencana_id: calonB.rencana_id as string,
      pihak_id: calonB.id as string,
      peran: 'calon_b',
      nama: namaAkhir,
    };
  }

  async simpanKodePortalVendor(
    akses: KonteksAkses,
    rencanaId: string,
    kodeHash: string,
    vendorNama: string | null,
    berlakuSampai: string,
  ): Promise<void> {
    const admin = await this.klienTulis(akses, rencanaId);
    const { error } = await admin
      .from('rencana')
      .update({
        kode_portal_vendor_hash: kodeHash,
        kode_portal_vendor_berlaku_sampai: berlakuSampai,
        vendor_portal: vendorNama,
      })
      .eq('id', rencanaId);
    if (error) throw petakanGalatPostgres(error.message);
  }

  async ikatVendorPortal(rencanaId: string, vendorNama: string): Promise<boolean> {
    const admin = buatKlienAdmin();
    const { error } = await admin
      .from('rencana')
      .update({ vendor_portal: vendorNama })
      .eq('id', rencanaId)
      .not('kode_portal_vendor_hash', 'is', null)
      .is('vendor_portal', null);
    if (error) {
      if (adalahGalatKolomHilang(error, 'vendor_portal')) return true;
      throw petakanGalatPostgres(error.message);
    }
    const { data, error: errBaca } = await admin
      .from('rencana')
      .select('vendor_portal')
      .eq('id', rencanaId)
      .maybeSingle();
    if (errBaca) throw petakanGalatPostgres(errBaca.message);
    const vendorTerikat = (data?.vendor_portal as string | null | undefined) ?? null;
    return vendorTerikat === null || namaVendorSama(vendorTerikat, vendorNama);
  }

  async adaEmailMasuk(emailMessageId: string): Promise<boolean> {
    const { data, error } = await buatKlienAdmin()
      .from('pesan_vendor')
      .select('id')
      .eq('email_message_id', emailMessageId)
      .eq('arah', 'masuk')
      .limit(1);
    if (error) throw petakanGalatPostgres(error.message);
    return (data ?? []).length > 0;
  }

  async ambilInfoWebhookEmail(rencanaId: string) {
    const admin = buatKlienAdmin();
    const { data: rencana, error: errR } = await admin
      .from('rencana')
      .select('status, mode_demo')
      .eq('id', rencanaId)
      .maybeSingle();
    if (errR) throw petakanGalatPostgres(errR.message);
    if (!rencana) return null;

    const { data: pesanRows, error: errP } = await admin
      .from('pesan_vendor')
      .select('putaran, email_tujuan, vendor_nama_bebas')
      .eq('rencana_id', rencanaId)
      .eq('arah', 'keluar')
      .eq('saluran', 'email_resend')
      .eq('status', 'terkirim')
      .order('dikirim_pada', { ascending: false });
    if (errP) throw petakanGalatPostgres(errP.message);

    return {
      status: rencana.status as StatusRencana,
      mode_demo: rencana.mode_demo !== false,
      pesan_email_keluar: ((pesanRows ?? []) as Array<Record<string, unknown>>).map((p) => ({
        putaran: Number(p.putaran ?? 1),
        email_tujuan: (p.email_tujuan as string | null) ?? null,
        vendor_nama_bebas: (p.vendor_nama_bebas as string | null) ?? null,
      })),
    };
  }

  async ambilRuangPortalVendor(kodeHash: string) {
    const admin = buatKlienAdmin();
    const { data: rencana, error } = await admin
      .from('rencana')
      .select('*')
      .eq('kode_portal_vendor_hash', kodeHash)
      .maybeSingle();
    if (error) throw petakanGalatPostgres(error.message);
    if (!rencana) return null;
    const berlakuSampai = rencana.kode_portal_vendor_berlaku_sampai as string | null | undefined;
    if (sudahKedaluwarsa(berlakuSampai)) throw galatKodePortalKedaluwarsa();

    const [pihakRes, pesanRes] = await Promise.all([
      admin
        .from('pihak')
        .select('peran, nama')
        .eq('rencana_id', rencana.id)
        .in('peran', ['calon_a', 'calon_b']),
      admin
        .from('pesan_vendor')
        .select('*')
        .eq('rencana_id', rencana.id)
        .or('status.eq.terkirim,arah.eq.masuk')
        .order('dibuat', { ascending: true }),
    ]);

    pastikanTerbaca(pihakRes, pesanRes);

    const daftarPihak = (pihakRes.data ?? []) as Array<{ peran: string; nama: string }>;
    const a = daftarPihak.find((p) => p.peran === 'calon_a')?.nama ?? 'Pasangan A';
    const b = daftarPihak.find((p) => p.peran === 'calon_b')?.nama ?? 'Pasangan B';

    return {
      rencana_id: rencana.id as string,
      mode_demo: rencana.mode_demo !== false,
      status: rencana.status as StatusRencana,
      kota_kab: rencana.kota_kab as string,
      target_tamu: Number(rencana.target_tamu ?? 300),
      nama_pasangan: `${a} & ${b}`,
      vendor_portal: (rencana.vendor_portal as string | null | undefined) ?? null,
      pesan: (pesanRes.data ?? []) as BarisPesanVendor[],
    };
  }

  private async hitungBalasanSejakPesanTerakhir(
    admin: SupabaseClient,
    rencanaId: string,
  ): Promise<number> {
    const { data: terakhir, error: errTerakhir } = await admin
      .from('pesan_vendor')
      .select('dikirim_pada')
      .eq('rencana_id', rencanaId)
      .eq('arah', 'keluar')
      .eq('status', 'terkirim')
      .order('dikirim_pada', { ascending: false })
      .limit(1);
    if (errTerakhir) throw petakanGalatPostgres(errTerakhir.message);

    let kueri = admin
      .from('pesan_vendor')
      .select('id', { count: 'exact', head: true })
      .eq('rencana_id', rencanaId)
      .eq('arah', 'masuk')
      .in('saluran', ['portal_vendor', 'email_resend']);
    const sejak = terakhir?.[0]?.dikirim_pada as string | undefined;
    if (sejak) kueri = kueri.gte('dibuat', sejak);
    const { count, error } = await kueri;
    if (error || count === null) {
      throw petakanGalatPostgres(error?.message ?? 'Gagal menghitung balasan vendor.');
    }
    return count;
  }

  async simpanBalasanVendorMasuk(
    data: BalasanVendorMasuk,
  ): Promise<{ pesan: BarisPesanVendor; penawaran: BarisPenawaran }> {
    const admin = buatKlienAdmin();
    const { data: rencana, error: errR } = await admin
      .from('rencana')
      .select('id, versi, status, target_tamu')
      .eq('id', data.rencana_id)
      .maybeSingle();
    if (errR) throw petakanGalatPostgres(errR.message);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }

    const sekarang = new Date().toISOString();
    const { data: pesanRow, error: errP } = await admin
      .from('pesan_vendor')
      .insert({
        rencana_id: data.rencana_id,
        vendor_id: null,
        versi_rencana: Number(rencana.versi),
        jumlah_tamu: Number(rencana.target_tamu ?? 300),
        isi: data.isi_asli,
        status: 'terkirim',
        arah: 'masuk',
        putaran: data.putaran,
        saluran: data.sumber,
        email_tujuan: data.email_pengirim ?? null,
        vendor_nama_bebas: data.vendor_nama,
        email_message_id: data.email_message_id ?? null,
        dikirim_pada: sekarang,
      })
      .select('*')
      .single();
    if (errP || !pesanRow) {
      throw petakanGalatPostgres(errP?.message ?? 'Gagal menyimpan balasan vendor.');
    }

    if (data.batas_per_putaran !== undefined) {
      // Dihitung setelah disimpan, supaya kiriman serentak tidak bisa sama-sama lolos
      const jumlah = await this.hitungBalasanSejakPesanTerakhir(admin, data.rencana_id);
      if (jumlah > data.batas_per_putaran) {
        await admin.from('pesan_vendor').delete().eq('id', pesanRow.id);
        throw galatBalasanTerlaluBanyak();
      }
    }

    const { data: pnRow, error: errPn } = await admin
      .from('penawaran')
      .insert({
        rencana_id: data.rencana_id,
        pesan_id: pesanRow.id,
        vendor_nama: data.vendor_nama,
        kategori: data.kategori,
        sumber: data.sumber,
        isi_asli: data.isi_asli,
      })
      .select('*')
      .single();
    if (errPn || !pnRow) {
      throw petakanGalatPostgres(errPn?.message ?? 'Gagal menyimpan penawaran masuk.');
    }

    if (rencana.status === 'MENUNGGU_BALASAN' || rencana.status === 'MENUNGGU_KUNCI') {
      await admin
        .from('rencana')
        .update({ status: 'MEMERIKSA_BIAYA' })
        .eq('id', data.rencana_id);
    }

    return {
      pesan: pesanRow as BarisPesanVendor,
      penawaran: { ...(pnRow as Omit<BarisPenawaran, 'biaya'>), biaya: [] },
    };
  }

  async cariRencanaIdDariPrefix(prefix: string): Promise<string | null> {
    const rentang = rentangUuidDariAwalan(prefix);
    if (!rentang) return null;
    const { data, error } = await buatKlienAdmin()
      .from('rencana')
      .select('id')
      .gte('id', rentang.awal)
      .lte('id', rentang.akhir)
      .limit(2);
    if (error) throw petakanGalatPostgres(error.message);
    // Dua rencana dengan awalan sama: lebih baik ditolak daripada masuk ke rencana orang lain
    return data?.length === 1 ? (data[0]!.id as string) : null;
  }
}
