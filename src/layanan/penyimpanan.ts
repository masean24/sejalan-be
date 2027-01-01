import type { HasilPencarianPasarLive } from './pencarian-pasar.js';
import type {
  ArahPesan,
  JenisKpr,
  KategoriVendor,
  Keputusan,
  KondisiRumah,
  ObjekSetuju,
  PeranPihak,
  SaluranPesan,
  StatusData,
  StatusPesan,
  StatusRencana,
} from '../kontrak/umum.js';
import type { AturanKprSubsidi, StatusNikah } from '../hitung/subsidi.js';
import type { BarisHarga } from '../basisdata/harga-csv.js';
import type { RencanaLengkapInternal } from './privasi.js';
import type { ButirBiayaTerbongkar } from './ekstraktor-biaya.js';

export interface BarisVendor {
  id: string;
  nama: string;
  kategori: KategoriVendor;
  kota_kab: string;
  simulasi: boolean;
  gaya_balasan: string;
}

export interface BarisPesanVendor {
  id: string;
  rencana_id: string;
  vendor_id: string | null;
  versi_rencana: number;
  jumlah_tamu: number;
  isi: string;
  status: StatusPesan;
  arah: ArahPesan;
  putaran: number;
  saluran: SaluranPesan;
  email_tujuan: string | null;
  vendor_nama_bebas: string | null;
  email_message_id: string | null;
  kunci_idempoten: string | null;
  dikirim_pada: string | null;
  /** Sama untuk pesan yang disusun dan dikirim bersama ke beberapa vendor. */
  kelompok_id?: string | null;
  dibuat: string;
}

/** Balasan vendor simulasi untuk satu pesan di kelompok. */
export interface BalasanKelompok {
  pesan_id: string;
  vendor_nama: string;
  kategori: KategoriVendor;
  isi_asli: string;
}

export interface BarisPenawaran {
  id: string;
  rencana_id: string;
  pesan_id: string | null;
  vendor_nama: string;
  kategori: KategoriVendor;
  sumber: 'simulasi' | 'manual' | 'portal_vendor' | 'email_resend';
  isi_asli: string;
  diterima_pada: string;
  biaya: Array<ButirBiayaTerbongkar & { id: string }>;
}

export interface BarisRiwayatAgen {
  id: string;
  rencana_id: string;
  langkah_ke: number;
  sub_tugas: string;
  alat: string;
  masukan: unknown;
  hasil: unknown;
  durasi_ms: number;
  galat: string | null;
  mode_cadangan: boolean;
  dibuat: string;
}

export interface BarisSkenario {
  id: string;
  rencana_id: string;
  versi: number;
  label: string;
  jumlah_tamu: number;
  biaya_pesta: number;
  sisa_dana: number;
  bulan_menunggu: number | null;
  cicilan_awal: number;
  cicilan_lanjut: number;
  rasio_bp: number | null;
  alasan: string;
  detail_hitung: Record<string, unknown>;
}

export interface KonteksAkses {
  userId: string;
  tokenAkses?: string;
}

export type JenisKuota = 'panggilan_ai' | 'pesan_terkirim' | 'atur_ulang' | 'email_terkirim';

export interface BalasanVendorMasuk {
  rencana_id: string;
  vendor_nama: string;
  kategori: KategoriVendor;
  sumber: 'simulasi' | 'portal_vendor' | 'email_resend';
  isi_asli: string;
  putaran: number;
  email_pengirim?: string | null;
  email_message_id?: string | null;
  /** Jumlah balasan dari luar yang diterima untuk satu pesan terkirim. Kosong = tidak dibatasi. */
  batas_per_putaran?: number;
}

export interface RingkasanRencanaMilik {
  id: string;
  mode_demo: boolean;
  status: StatusRencana;
  versi: number;
  kota_kab: string;
  target_tamu: number;
  batas_tunggu_bulan: number;
  dibuat: string;
}

export interface AntarmukaPenyimpanan {
  cekKesehatan(): Promise<{ ok: boolean; sumber: string; kedaluwarsa_dibersihkan?: number }>;

  daftarRencanaMilik(akses: KonteksAkses): Promise<RingkasanRencanaMilik[]>;

  buatRencana(
    akses: KonteksAkses,
    data: {
      mode_demo?: boolean;
      kota_kab: string;
      batas_tunggu_bulan: number;
      target_tamu?: number;
      harga_per_tamu?: number;
      biaya_gedung?: number;
      kebutuhan_lain?: number;
      pihak: Array<{
        peran: PeranPihak;
        nama: string;
        masukan?: {
          wajib: string[];
          bisa_ditawar: string[];
          batas_rahasia: number | null;
        };
      }>;
      profil_dana?: {
        tabungan: number;
        dana_darurat: number;
        setoran_bulanan: number;
        gaji_gabungan: number;
        cicilan_lain: number;
      };
      rencana_kpr?: {
        jenis: JenisKpr;
        kondisi_rumah?: KondisiRumah;
        tipe_rumah?: string;
        harga_rumah: number;
        biaya_awal: number;
        biaya_renovasi?: number;
        uang_muka_bp: number;
        tenor_tahun: number;
        tenor_bulan?: number | null;
        bunga_promo_bp: number;
        lama_promo_tahun: number;
        bunga_lanjut_bp: number;
        batas_rasio_bp: number;
      };
    },
  ): Promise<RencanaLengkapInternal>;

  simpanPengaturanPesta(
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
  ): Promise<{ versi: number }>;

  ambilRencanaLengkap(
    akses: KonteksAkses,
    rencanaId: string,
  ): Promise<RencanaLengkapInternal | null>;

  ubahStatusRencana(
    akses: KonteksAkses,
    rencanaId: string,
    statusBaru: StatusRencana,
  ): Promise<void>;

  tambahSusunUlang(akses: KonteksAkses, rencanaId: string): Promise<number>;

  simpanProfilDana(
    akses: KonteksAkses,
    rencanaId: string,
    profil: {
      tabungan: number;
      dana_darurat: number;
      setoran_bulanan: number;
      gaji_gabungan: number;
      cicilan_lain: number;
    },
  ): Promise<{ versi: number }>;

  simpanRencanaKpr(
    akses: KonteksAkses,
    rencanaId: string,
    kpr: {
      jenis: JenisKpr;
      kondisi_rumah?: KondisiRumah;
      tipe_rumah?: string;
      harga_rumah: number;
      biaya_awal: number;
      biaya_renovasi?: number;
      uang_muka_bp: number;
      tenor_tahun: number;
      tenor_bulan?: number | null;
      bunga_promo_bp: number;
      lama_promo_tahun: number;
      bunga_lanjut_bp: number;
      batas_rasio_bp: number;
    },
  ): Promise<{ versi: number }>;

  simpanMasukanPihak(
    akses: KonteksAkses,
    rencanaId: string,
    masukan: {
      pihak_id: string;
      wajib: string[];
      bisa_ditawar: string[];
      batas_rahasia?: number | null;
    },
  ): Promise<{ versi: number }>;

  simpanDaftarSkenario(
    akses: KonteksAkses,
    rencanaId: string,
    versi: number,
    daftar: Array<Omit<BarisSkenario, 'id' | 'rencana_id' | 'versi'>>,
  ): Promise<BarisSkenario[]>;

  ambilAturanSubsidi(
    wilayah: string,
    statusNikah: StatusNikah,
  ): Promise<AturanKprSubsidi | null>;

  ambilDaftarHarga(filter: {
    kategori?: KategoriVendor;
    kota_kab?: string;
  }): Promise<BarisHarga[]>;

  ambilDaftarVendor(kotaKab?: string): Promise<BarisVendor[]>;
  ambilVendorById(vendorId: string): Promise<BarisVendor | null>;

  buatDrafPesan(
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
  ): Promise<BarisPesanVendor>;

  perbaruiMetadataPesan(
    pesanId: string,
    meta: {
      saluran?: SaluranPesan;
      email_tujuan?: string | null;
      vendor_nama_bebas?: string | null;
      email_message_id?: string | null;
    },
  ): Promise<void>;

  ambilPesanById(
    akses: KonteksAkses,
    pesanId: string,
  ): Promise<BarisPesanVendor | null>;

  kirimPesanAtomik(
    akses: KonteksAkses,
    pesanId: string,
    kunciIdempoten: string,
  ): Promise<{ status: 'terkirim' | 'SUDAH_TERKIRIM'; pesan_id: string }>;

  /** Menyimpan satu draf untuk tiap vendor sekaligus, dengan kelompok yang sama. */
  buatDrafKelompok(
    akses: KonteksAkses,
    data: {
      rencana_id: string;
      versi_rencana: number;
      jumlah_tamu: number;
      pesan: Array<{ vendor_id: string; vendor_nama_bebas: string; isi: string }>;
    },
  ): Promise<BarisPesanVendor[]>;

  /** Mengirim semua draf di kelompok beserta balasan simulasinya. Satu syarat gagal, semuanya batal. */
  kirimKelompokAtomik(
    akses: KonteksAkses,
    data: {
      rencana_id: string;
      kelompok_id: string;
      kunci_idempoten: string;
      balasan: BalasanKelompok[];
    },
  ): Promise<{ status: 'terkirim' | 'SUDAH_TERKIRIM' }>;

  /** Mencatat vendor yang dipakai di hitungan, dan membatalkan persetujuan akhir untuk vendor lama. */
  pilihVendorRencana(
    akses: KonteksAkses,
    rencanaId: string,
    versi: number,
    vendorNama: string,
  ): Promise<{ persetujuan_dibatalkan: number }>;

  /** Mengembalikan pesan yang gagal dikirim menjadi draf. Persetujuannya tetap berlaku. */
  kembalikanPesanKeDraf(pesanId: string): Promise<void>;

  simpanPenawaran(
    akses: KonteksAkses,
    data: {
      rencana_id: string;
      pesan_id: string | null;
      vendor_nama: string;
      kategori: KategoriVendor;
      sumber: 'simulasi' | 'manual' | 'portal_vendor' | 'email_resend';
      isi_asli: string;
    },
  ): Promise<BarisPenawaran>;

  ambilDaftarPenawaran(
    akses: KonteksAkses,
    rencanaId: string,
  ): Promise<BarisPenawaran[]>;

  ambilPenawaranById(
    akses: KonteksAkses,
    penawaranId: string,
  ): Promise<BarisPenawaran | null>;

  simpanDaftarBiaya(
    akses: KonteksAkses,
    penawaranId: string,
    daftar: ButirBiayaTerbongkar[],
  ): Promise<Array<ButirBiayaTerbongkar & { id: string }>>;

  catatPersetujuan(
    akses: KonteksAkses,
    data: {
      rencana_id: string;
      pihak_id: string;
      versi: number;
      objek: ObjekSetuju;
      objek_id: string | null;
      keputusan: Keputusan;
      catatan: string;
    },
  ): Promise<{ id: string }>;

  kunciRencanaAtomik(
    akses: KonteksAkses,
    rencanaId: string,
    versi: number,
  ): Promise<{ status: 'TERKUNCI'; versi: number }>;

  resetRencanaKeDemo(
    akses: KonteksAkses,
    rencanaId: string,
    dataDemo: Parameters<AntarmukaPenyimpanan['buatRencana']>[1],
  ): Promise<RencanaLengkapInternal>;

  /** Menghapus rencana milik sesi ini beserta seluruh isinya. */
  hapusRencana(akses: KonteksAkses, rencanaId: string): Promise<void>;

  catatRiwayatAgen(data: {
    rencana_id: string;
    langkah_ke: number;
    sub_tugas: string;
    alat: string;
    masukan: unknown;
    hasil: unknown;
    durasi_ms: number;
    galat?: string | null;
    mode_cadangan?: boolean;
  }): Promise<BarisRiwayatAgen>;

  ambilRiwayatAgen(
    akses: KonteksAkses,
    rencanaId: string,
  ): Promise<BarisRiwayatAgen[]>;

  tandaiPesanDitolak(akses: KonteksAkses, pesanId: string): Promise<void>;

  cekKuotaHarian(
    pemilik: string,
    jenis: JenisKuota,
    batasMaksimal: number,
  ): Promise<{ terpakai: number; batas: number }>;

  pakaiKuotaHarian(
    pemilik: string,
    jenis: JenisKuota,
    batasMaksimal: number,
  ): Promise<{ terpakai: number; batas: number }>;

  /** Mengembalikan satu jatah yang sudah dipotong, misalnya karena emailnya gagal terkirim. */
  kembalikanKuotaHarian(pemilik: string, jenis: JenisKuota): Promise<void>;

  /** Pemakaian hari ini oleh semua pengguna. */
  totalPemakaianHariIni(jenis: JenisKuota): Promise<number>;

  /** Hasil pencarian pasar yang sama sejak waktu tertentu, atau null bila belum ada. */
  ambilHasilPencarian(kunci: string, sejak: Date): Promise<HasilPencarianPasarLive | null>;

  /** Memesan satu jatah pencarian web hari ini untuk seluruh aplikasi. Null bila jatahnya habis. */
  pesanJatahPencarian(kunci: string, batasHarian: number): Promise<string | null>;

  simpanHasilPencarian(id: string, hasil: HasilPencarianPasarLive): Promise<void>;

  buatPihakTautanKeluarga(
    akses: KonteksAkses,
    data: {
      rencana_id: string;
      nama: string;
      kode_hash: string;
      berlaku_sampai: string;
    },
  ): Promise<{ pihak_id: string }>;

  simpanMasukanTautanKeluarga(
    kodeHash: string,
    wajib: string[],
    bisaDitawar: string[],
  ): Promise<{ rencana_id: string; pihak_id: string; nama: string }>;

  simpanKodeUndanganPasangan(
    akses: KonteksAkses,
    rencanaId: string,
    kodeHash: string,
    berlakuSampai: string,
  ): Promise<{ pihak_id: string; nama: string }>;

  gabungPasanganDenganKode(
    akses: KonteksAkses,
    kodeHash: string,
    namaBaru?: string,
  ): Promise<{ rencana_id: string; pihak_id: string; peran: 'calon_b'; nama: string }>;

  simpanKodePortalVendor(
    akses: KonteksAkses,
    rencanaId: string,
    kodeHash: string,
    vendorNama: string | null,
    berlakuSampai: string,
  ): Promise<void>;

  ambilRuangPortalVendor(kodeHash: string): Promise<{
    rencana_id: string;
    mode_demo: boolean;
    status: StatusRencana;
    kota_kab: string;
    target_tamu: number;
    nama_pasangan: string;
    vendor_portal: string | null;
    pesan: BarisPesanVendor[];
  } | null>;

  /** Mengikat kode portal yang belum punya vendor. Mengembalikan false bila kodenya milik vendor lain. */
  ikatVendorPortal(rencanaId: string, vendorNama: string): Promise<boolean>;

  simpanBalasanVendorMasuk(
    data: BalasanVendorMasuk,
  ): Promise<{ pesan: BarisPesanVendor; penawaran: BarisPenawaran }>;

  /** Penyedia email bisa mengirim webhook yang sama lebih dari sekali. */
  adaEmailMasuk(emailMessageId: string): Promise<boolean>;

  /** Info status, mode, dan riwayat email keluar untuk validasi webhook email masuk. */
  ambilInfoWebhookEmail(rencanaId: string): Promise<{
    status: StatusRencana;
    mode_demo: boolean;
    pesan_email_keluar: Array<{
      putaran: number;
      email_tujuan: string | null;
      vendor_nama_bebas: string | null;
    }>;
  } | null>;

  cariRencanaIdDariPrefix(prefix: string): Promise<string | null>;
}

export type StatusAturanData = StatusData;
