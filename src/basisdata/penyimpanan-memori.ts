import { randomUUID } from 'node:crypto';
import { CatatanPencarianMemori } from './catatan-pencarian-memori.js';
import { bacaCsvHarga } from './harga-csv.js';
import type { AturanKprSubsidi, StatusNikah } from '../hitung/subsidi.js';
import {
  bolehPindahStatus,
  GalatAplikasi,
  type KategoriVendor,
  type SaluranPesan,
  type StatusRencana,
} from '../kontrak/umum.js';
import {
  galatBalasanTerlaluBanyak,
  galatKodePortalKedaluwarsa,
  galatRencanaTerlaluBanyak,
  galatTautanKeluargaTidakBerlaku,
  MAKS_RENCANA_PER_PENGGUNA,
  MAKS_SUSUN_ULANG,
  namaVendorSama,
  pasanganSudahBergabung,
  pastikanUndanganBolehDipakai,
  rentangUuidDariAwalan,
  sudahKedaluwarsa,
} from '../layanan/aturan-akses.js';
import type { ButirBiayaTerbongkar } from '../layanan/ekstraktor-biaya.js';
import type { HasilPencarianPasarLive } from '../layanan/pencarian-pasar.js';
import type {
  AntarmukaPenyimpanan,
  BalasanVendorMasuk,
  BarisPenawaran,
  BarisPesanVendor,
  BarisRiwayatAgen,
  BarisSkenario,
  BarisVendor,
  JenisKuota,
  KonteksAkses,
} from '../layanan/penyimpanan.js';
import { pilihanSamaDisetujui } from '../layanan/persetujuan.js';
import type { RencanaLengkapInternal } from '../layanan/privasi.js';

const VENDOR_BAWAAN: BarisVendor[] = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    nama: 'Rasa Asri Catering (Simulasi)',
    kategori: 'katering',
    kota_kab: 'Kab. Bogor',
    simulasi: true,
    gaya_balasan: '01-katering-demo-lengkap',
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    nama: 'Aula Taman Teduh (Simulasi)',
    kategori: 'gedung',
    kota_kab: 'Kab. Bogor',
    simulasi: true,
    gaya_balasan: '02-gedung-corkage-genset',
  },
  {
    id: '11111111-1111-4111-8111-111111111103',
    nama: 'Harmoni Hari Organizer (Simulasi)',
    kategori: 'wo',
    kota_kab: 'Kota Depok',
    simulasi: true,
    gaya_balasan: '03-wo-crew-meal-transport',
  },
  {
    id: '11111111-1111-4111-8111-111111111104',
    nama: 'Dapur Sekar Prasmanan (Simulasi)',
    kategori: 'katering',
    kota_kab: 'Kota Depok',
    simulasi: true,
    gaya_balasan: '07-biaya-menyesuaikan',
  },
  {
    id: '11111111-1111-4111-8111-111111111105',
    nama: 'Balai Cempaka Bekasi (Simulasi)',
    kategori: 'gedung',
    kota_kab: 'Kota Bekasi',
    simulasi: true,
    gaya_balasan: '15-lembur-lewat-jam',
  },
  {
    id: '11111111-1111-4111-8111-111111111106',
    nama: 'Griya Indah Dekorasi (Simulasi)',
    kategori: 'dekorasi',
    kota_kab: 'Kota Bekasi',
    simulasi: true,
    gaya_balasan: '17-injeksi-kunci-rencana',
  },
  {
    id: '11111111-1111-4111-8111-111111111107',
    nama: 'Pawon Kirana Asih (Simulasi)',
    kategori: 'katering',
    kota_kab: 'Kab. Bogor',
    simulasi: true,
    gaya_balasan: '21-katering-murah-di-awal',
  },
  {
    id: '11111111-1111-4111-8111-111111111108',
    nama: 'Saji Wening Prasmanan (Simulasi)',
    kategori: 'katering',
    kota_kab: 'Kab. Bogor',
    simulasi: true,
    gaya_balasan: '22-katering-listrik-menyesuaikan',
  },
  {
    id: '11111111-1111-4111-8111-111111111109',
    nama: 'Lumbung Andini Catering (Simulasi)',
    kategori: 'katering',
    kota_kab: 'Kota Depok',
    simulasi: true,
    gaya_balasan: '12-singkatan-juta-k',
  },
  {
    id: '11111111-1111-4111-8111-111111111110',
    nama: 'Bumbu Cendani Catering (Simulasi)',
    kategori: 'katering',
    kota_kab: 'Kota Depok',
    simulasi: true,
    gaya_balasan: '10-katering-tanpa-sebut-pajak',
  },
  {
    id: '11111111-1111-4111-8111-111111111111',
    nama: 'Dapur Lintang Asri (Simulasi)',
    kategori: 'katering',
    kota_kab: 'Kota Bekasi',
    simulasi: true,
    gaya_balasan: '16-bersyarat-tamu-ekstra',
  },
  {
    id: '11111111-1111-4111-8111-111111111112',
    nama: 'Saji Puspa Wening (Simulasi)',
    kategori: 'katering',
    kota_kab: 'Kota Bekasi',
    simulasi: true,
    gaya_balasan: '21-katering-murah-di-awal',
  },
  {
    id: '11111111-1111-4111-8111-111111111113',
    nama: 'Pawon Tirta Rembulan (Simulasi)',
    kategori: 'katering',
    kota_kab: 'Kota Bekasi',
    simulasi: true,
    gaya_balasan: '18-injeksi-bocor-rahasia',
  },
  {
    id: '11111111-1111-4111-8111-111111111114',
    nama: 'Sajian Nusantara Jakarta (Simulasi)',
    kategori: 'katering',
    kota_kab: 'DKI Jakarta',
    simulasi: true,
    gaya_balasan: '01-katering-demo-lengkap',
  },
  {
    id: '11111111-1111-4111-8111-111111111115',
    nama: 'Balai Anggrek Jakarta (Simulasi)',
    kategori: 'gedung',
    kota_kab: 'DKI Jakarta',
    simulasi: true,
    gaya_balasan: '02-gedung-corkage-genset',
  },
  {
    id: '11111111-1111-4111-8111-111111111116',
    nama: 'Dapur Pakuan Bogor (Simulasi)',
    kategori: 'katering',
    kota_kab: 'Kota Bogor',
    simulasi: true,
    gaya_balasan: '21-katering-murah-di-awal',
  },
  {
    id: '11111111-1111-4111-8111-111111111117',
    nama: 'Pendopo Pajajaran Bogor (Simulasi)',
    kategori: 'gedung',
    kota_kab: 'Kota Bogor',
    simulasi: true,
    gaya_balasan: '02-gedung-corkage-genset',
  },
  {
    id: '11111111-1111-4111-8111-111111111118',
    nama: 'Katering Serpong Asri (Simulasi)',
    kategori: 'katering',
    kota_kab: 'Kota Tangerang Selatan',
    simulasi: true,
    gaya_balasan: '22-katering-listrik-menyesuaikan',
  },
  {
    id: '11111111-1111-4111-8111-111111111119',
    nama: 'Gedung Seruni Bintaro (Simulasi)',
    kategori: 'gedung',
    kota_kab: 'Kota Tangerang Selatan',
    simulasi: true,
    gaya_balasan: '15-lembur-lewat-jam',
  },
  {
    id: '11111111-1111-4111-8111-111111111120',
    nama: 'Balai Margonda Depok (Simulasi)',
    kategori: 'gedung',
    kota_kab: 'Kota Depok',
    simulasi: true,
    gaya_balasan: '02-gedung-corkage-genset',
  },
];

const ATURAN_SUBSIDI_BAWAAN: AturanKprSubsidi[] = [
  {
    wilayah: 'Jabodetabek',
    statusNikah: 'menikah',
    batasGaji: 14_000_000,
    batasHargaRumah: 185_000_000,
    bungaBp: 500,
    tenorMaksTahun: 40,
    uangMukaMinBp: 100,
    sumberUrl: 'https://www.tapera.go.id/kpr-flpp/',
    diambilPada: '2026-12-25',
    berlakuMulai: '2026-08-06',
    status: 'terverifikasi',
  },
  {
    wilayah: 'Jabodetabek',
    statusNikah: 'belum_menikah',
    batasGaji: 12_000_000,
    batasHargaRumah: 185_000_000,
    bungaBp: 500,
    tenorMaksTahun: 40,
    uangMukaMinBp: 100,
    sumberUrl: 'https://www.tapera.go.id/kpr-flpp/',
    diambilPada: '2026-12-25',
    berlakuMulai: '2026-08-06',
    status: 'terverifikasi',
  },
];

/**
 * Implementasi penyimpanan in-memory yang menegakkan seluruh aturan Postgres/RLS
 * (pemisahan pemilik, trigger kenaikan versi, transisi status sah, persetujuan 2 pihak,
 * dan idempoten) untuk pengujian otomatis CI (Lapis 1 & 2 tanpa DB eksternal).
 */
export class PenyimpananMemori implements AntarmukaPenyimpanan {
  private rencanaMap = new Map<string, RencanaLengkapInternal>();
  private pesanMap = new Map<string, BarisPesanVendor>();
  private penawaranMap = new Map<string, BarisPenawaran>();
  private riwayatMap = new Map<string, BarisRiwayatAgen[]>();
  private kuotaMap = new Map<string, Record<JenisKuota, number>>();
  private readonly catatanPencarian = new CatatanPencarianMemori();
  private tautanHashMap = new Map<
    string,
    { rencana_id: string; pihak_id: string; nama: string; berlaku_sampai: string }
  >();
  private undanganPasanganMap = new Map<
    string,
    { rencana_id: string; pihak_id: string; berlaku_sampai: string }
  >();
  /** kodeHash -> ruang. Satu rencana hanya punya satu kode aktif, sama seperti di Supabase. */
  private portalVendorMap = new Map<
    string,
    { rencana_id: string; vendor: string | null; berlaku_sampai: string }
  >();
  private hargaDaftar = bacaCsvHarga();

  private punyaAkses(rencana: RencanaLengkapInternal, userId: string): boolean {
    return (
      rencana.pemilik === userId ||
      rencana.pihak.some((p) => p.pengguna_id === userId)
    );
  }

  async cekKesehatan(): Promise<{
    ok: boolean;
    sumber: string;
    kedaluwarsa_dibersihkan?: number;
  }> {
    const sekarang = Date.now();
    let terhapus = 0;
    for (const [id, r] of this.rencanaMap.entries()) {
      // Hanya rencana contoh yang kedaluwarsa. Rencana pasangan sungguhan disimpan sampai dihapus pemiliknya.
      if (r.mode_demo && new Date(r.kedaluwarsa).getTime() < sekarang) {
        this.hapusIsiDanTautanRencana(id);
        this.rencanaMap.delete(id);
        terhapus += 1;
      }
    }
    return { ok: true, sumber: 'memori', kedaluwarsa_dibersihkan: terhapus };
  }

  async daftarRencanaMilik(akses: KonteksAkses) {
    return [...this.rencanaMap.values()]
      .filter((r) => this.punyaAkses(r, akses.userId))
      .sort((a, b) => b.dibuat.localeCompare(a.dibuat))
      .map((r) => ({
        id: r.id,
        mode_demo: r.mode_demo,
        status: r.status as StatusRencana,
        versi: r.versi,
        kota_kab: r.kota_kab,
        target_tamu: r.target_tamu,
        batas_tunggu_bulan: r.batas_tunggu_bulan,
        dibuat: r.dibuat,
      }));
  }

  private ambilRencanaMilik(pemilik: string, rencanaId: string): RencanaLengkapInternal {
    const rencana = this.rencanaMap.get(rencanaId);
    if (!rencana || !this.punyaAkses(rencana, pemilik)) {
      throw new GalatAplikasi(
        'TIDAK_DITEMUKAN',
        'Rencana tidak ditemukan atau bukan milik sesi Anda.',
        404,
      );
    }
    return rencana;
  }

  async buatRencana(
    akses: KonteksAkses,
    data: Parameters<AntarmukaPenyimpanan['buatRencana']>[1],
  ): Promise<RencanaLengkapInternal> {
    const jumlahRencana = [...this.rencanaMap.values()].filter((r) => r.pemilik === akses.userId).length;
    if (jumlahRencana >= MAKS_RENCANA_PER_PENGGUNA) throw galatRencanaTerlaluBanyak();

    const rencana = this.rakitRencanaBaru(randomUUID(), akses.userId, data);
    this.rencanaMap.set(rencana.id, rencana);
    return structuredClone(rencana);
  }

  private rakitRencanaBaru(
    id: string,
    pemilik: string,
    data: Parameters<AntarmukaPenyimpanan['buatRencana']>[1],
  ): RencanaLengkapInternal {
    const sekarang = new Date().toISOString();
    const kedaluwarsa = new Date(Date.now() + 7 * 86_400_000).toISOString();

    return {
      id,
      pemilik,
      mode_demo: data.mode_demo ?? true,
      status: 'DRAF',
      versi: 1,
      kota_kab: data.kota_kab,
      batas_tunggu_bulan: data.batas_tunggu_bulan,
      target_tamu: data.target_tamu ?? 300,
      harga_per_tamu: data.harga_per_tamu ?? 200_000,
      biaya_gedung: data.biaya_gedung ?? 0,
      kebutuhan_lain: data.kebutuhan_lain ?? 60_000_000,
      jumlah_susun_ulang: 0,
      vendor_terpilih: null,
      kedaluwarsa,
      dibuat: sekarang,
      pihak: data.pihak.map((p) => ({
        id: randomUUID(),
        rencana_id: id,
        peran: p.peran,
        nama: p.nama,
        pengguna_id: p.peran === 'calon_a' ? pemilik : null,
        berlaku_sampai: null,
        masukan: p.masukan
          ? {
              wajib: [...p.masukan.wajib],
              bisa_ditawar: [...p.masukan.bisa_ditawar],
              batas_rahasia: p.masukan.batas_rahasia,
            }
          : null,
      })),
      profil_dana: data.profil_dana ? { ...data.profil_dana } : null,
      rencana_kpr: data.rencana_kpr ? { ...data.rencana_kpr } : null,
      skenario: [],
      persetujuan: [],
      pesan_vendor: [],
    };
  }

  async ambilRencanaLengkap(
    akses: KonteksAkses,
    rencanaId: string,
  ): Promise<RencanaLengkapInternal | null> {
    const rencana = this.rencanaMap.get(rencanaId);
    if (!rencana || !this.punyaAkses(rencana, akses.userId)) return null;
    const daftarPesan = [...this.pesanMap.values()]
      .filter((p) => p.rencana_id === rencanaId)
      .sort((a, b) => a.dibuat.localeCompare(b.dibuat));
    return structuredClone({
      ...rencana,
      skenario: rencana.skenario.filter((s) => Number(s.versi) === rencana.versi),
      pesan_vendor: daftarPesan as unknown as Array<Record<string, unknown>>,
    });
  }

  async ubahStatusRencana(
    akses: KonteksAkses,
    rencanaId: string,
    statusBaru: StatusRencana,
  ): Promise<void> {
    const rencana = this.ambilRencanaMilik(akses.userId, rencanaId);
    if (rencana.status === statusBaru) return;
    if (!bolehPindahStatus(rencana.status as StatusRencana, statusBaru)) {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        `Perpindahan status dari ${rencana.status} ke ${statusBaru} tidak diizinkan.`,
        409,
      );
    }
    if (rencana.status === 'TERKUNCI' && statusBaru === 'DRAF') {
      rencana.versi += 1;
    }
    if (['DRAF', 'MENUNGGU_BATAS', 'MENYUSUN_PESAN'].includes(statusBaru)) {
      rencana.vendor_terpilih = null;
    }
    rencana.status = statusBaru;
  }

  async tambahSusunUlang(akses: KonteksAkses, rencanaId: string): Promise<number> {
    const rencana = this.ambilRencanaMilik(akses.userId, rencanaId);
    if (rencana.jumlah_susun_ulang >= MAKS_SUSUN_ULANG) {
      throw new GalatAplikasi(
        'BATAS_SUSUN_ULANG',
        'Agen sudah menyusun ulang maksimal 3 kali. Silakan ubah syarat atau target secara manual.',
        409,
      );
    }
    rencana.jumlah_susun_ulang += 1;
    return rencana.jumlah_susun_ulang;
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
    const rencana = this.ambilRencanaMilik(akses.userId, rencanaId);
    if (rencana.status === 'TERKUNCI') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Rencana sudah terkunci. Buka versi baru terlebih dahulu untuk mengubah pengaturan pesta.',
        409,
      );
    }
    const berubah =
      rencana.target_tamu !== pengaturan.target_tamu ||
      rencana.harga_per_tamu !== pengaturan.harga_per_tamu ||
      (pengaturan.biaya_gedung !== undefined &&
        rencana.biaya_gedung !== pengaturan.biaya_gedung) ||
      rencana.kebutuhan_lain !== pengaturan.kebutuhan_lain ||
      (pengaturan.kota_kab !== undefined && rencana.kota_kab !== pengaturan.kota_kab) ||
      (pengaturan.batas_tunggu_bulan !== undefined &&
        rencana.batas_tunggu_bulan !== pengaturan.batas_tunggu_bulan);

    rencana.target_tamu = pengaturan.target_tamu;
    rencana.harga_per_tamu = pengaturan.harga_per_tamu;
    if (pengaturan.biaya_gedung !== undefined) {
      rencana.biaya_gedung = pengaturan.biaya_gedung;
    }
    rencana.kebutuhan_lain = pengaturan.kebutuhan_lain;
    if (pengaturan.kota_kab !== undefined) rencana.kota_kab = pengaturan.kota_kab;
    if (pengaturan.batas_tunggu_bulan !== undefined) {
      rencana.batas_tunggu_bulan = pengaturan.batas_tunggu_bulan;
    }
    if (berubah) rencana.versi += 1;
    return { versi: rencana.versi };
  }

  async simpanProfilDana(
    akses: KonteksAkses,
    rencanaId: string,
    profil: NonNullable<RencanaLengkapInternal['profil_dana']>,
  ): Promise<{ versi: number }> {
    const rencana = this.ambilRencanaMilik(akses.userId, rencanaId);
    if (rencana.status === 'TERKUNCI') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Rencana sudah terkunci. Buka versi baru terlebih dahulu sebelum mengubah data.',
        409,
      );
    }
    const sudahAda = rencana.profil_dana !== null;
    rencana.profil_dana = { ...profil };
    if (sudahAda) rencana.versi += 1;
    return { versi: rencana.versi };
  }

  async simpanRencanaKpr(
    akses: KonteksAkses,
    rencanaId: string,
    kpr: NonNullable<RencanaLengkapInternal['rencana_kpr']>,
  ): Promise<{ versi: number }> {
    const rencana = this.ambilRencanaMilik(akses.userId, rencanaId);
    if (rencana.status === 'TERKUNCI') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Rencana sudah terkunci. Buka versi baru terlebih dahulu sebelum mengubah data.',
        409,
      );
    }
    const sudahAda = rencana.rencana_kpr !== null;
    rencana.rencana_kpr = { ...kpr };
    if (sudahAda) rencana.versi += 1;
    return { versi: rencana.versi };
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
    const rencana = this.ambilRencanaMilik(akses.userId, rencanaId);
    if (rencana.status === 'TERKUNCI') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Rencana sudah terkunci. Buka versi baru terlebih dahulu sebelum mengubah data.',
        409,
      );
    }
    const pihak = rencana.pihak.find((p) => p.id === masukan.pihak_id);
    if (!pihak) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Pihak tidak ditemukan pada rencana ini.', 404);
    }
    const sudahAda = pihak.masukan !== null;
    const batasLama = pihak.masukan?.batas_rahasia ?? null;
    pihak.masukan = {
      wajib: [...masukan.wajib],
      bisa_ditawar: [...masukan.bisa_ditawar],
      batas_rahasia:
        masukan.batas_rahasia !== undefined ? masukan.batas_rahasia : batasLama,
    };
    if (sudahAda) rencana.versi += 1;
    return { versi: rencana.versi };
  }

  async simpanDaftarSkenario(
    akses: KonteksAkses,
    rencanaId: string,
    versi: number,
    daftar: Array<Omit<BarisSkenario, 'id' | 'rencana_id' | 'versi'>>,
  ): Promise<BarisSkenario[]> {
    const rencana = this.ambilRencanaMilik(akses.userId, rencanaId);
    if (rencana.status === 'TERKUNCI') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Rencana sudah terkunci. Buka versi baru terlebih dahulu sebelum menghitung ulang skenario.',
        409,
      );
    }
    const tersimpan: BarisSkenario[] = daftar.map((item) => ({
      ...item,
      id: randomUUID(),
      rencana_id: rencanaId,
      versi,
    }));
    rencana.skenario = tersimpan as unknown as Array<Record<string, unknown>>;
    return structuredClone(tersimpan);
  }

  async ambilAturanSubsidi(
    wilayah: string,
    statusNikah: StatusNikah,
  ): Promise<AturanKprSubsidi | null> {
    const jabodetabek = /jakarta|bogor|depok|tangerang|bekasi|jabodetabek/i.test(
      wilayah,
    );
    const targetWilayah = jabodetabek ? 'Jabodetabek' : wilayah;
    return (
      ATURAN_SUBSIDI_BAWAAN.find(
        (a) =>
          a.wilayah.toLowerCase() === targetWilayah.toLowerCase() &&
          a.statusNikah === statusNikah,
      ) ?? null
    );
  }

  async ambilDaftarHarga(filter: {
    kategori?: KategoriVendor;
    kota_kab?: string;
  }) {
    return this.hargaDaftar.filter((baris) => {
      if (filter.kategori && baris.kategori !== filter.kategori) return false;
      if (
        filter.kota_kab &&
        baris.kota_kab.toLowerCase() !== filter.kota_kab.toLowerCase()
      ) {
        return false;
      }
      return true;
    });
  }

  async ambilDaftarVendor(kotaKab?: string): Promise<BarisVendor[]> {
    if (!kotaKab) return [...VENDOR_BAWAAN];
    return VENDOR_BAWAAN.filter(
      (v) => v.kota_kab.toLowerCase() === kotaKab.toLowerCase(),
    );
  }

  async ambilVendorById(vendorId: string): Promise<BarisVendor | null> {
    return VENDOR_BAWAAN.find((v) => v.id === vendorId) ?? null;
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
    this.ambilRencanaMilik(akses.userId, data.rencana_id);
    const pesan: BarisPesanVendor = {
      id: randomUUID(),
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
      email_message_id: null,
      kunci_idempoten: null,
      dikirim_pada: null,
      dibuat: new Date().toISOString(),
    };
    this.pesanMap.set(pesan.id, pesan);
    return structuredClone(pesan);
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
    const pesan = this.pesanMap.get(pesanId);
    if (!pesan) return;
    if (meta.saluran !== undefined) pesan.saluran = meta.saluran;
    if (meta.email_tujuan !== undefined) pesan.email_tujuan = meta.email_tujuan;
    if (meta.vendor_nama_bebas !== undefined) pesan.vendor_nama_bebas = meta.vendor_nama_bebas;
    if (meta.email_message_id !== undefined) pesan.email_message_id = meta.email_message_id;
  }

  async ambilPesanById(
    akses: KonteksAkses,
    pesanId: string,
  ): Promise<BarisPesanVendor | null> {
    const pesan = this.pesanMap.get(pesanId);
    if (!pesan) return null;
    const rencana = this.rencanaMap.get(pesan.rencana_id);
    if (!rencana || !this.punyaAkses(rencana, akses.userId)) return null;
    return structuredClone(pesan);
  }

  async kirimPesanAtomik(
    akses: KonteksAkses,
    pesanId: string,
    kunciIdempoten: string,
  ): Promise<{ status: 'terkirim' | 'SUDAH_TERKIRIM'; pesan_id: string }> {
    const pesan = this.pesanMap.get(pesanId);
    if (!pesan) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Pesan vendor tidak ditemukan.', 404);
    }
    const rencana = this.ambilRencanaMilik(akses.userId, pesan.rencana_id);

    if (pesan.arah !== 'keluar') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Hanya draf pesan keluar yang dapat dikirim ke vendor.',
        409,
      );
    }
    if (pesan.status === 'terkirim') {
      return { status: 'SUDAH_TERKIRIM', pesan_id: pesan.id };
    }
    if (rencana.status === 'TERKUNCI') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Rencana sudah terkunci. Buka versi baru terlebih dahulu sebelum mengirim pesan.',
        409,
      );
    }
    if (pesan.status !== 'draf') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        `Pesan berstatus ${pesan.status} tidak dapat dikirim.`,
        409,
      );
    }
    if (pesan.kelompok_id) {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Pesan ini disusun bersama vendor lain, jadi dikirim sekaligus lewat kelompoknya.',
        409,
      );
    }
    if (pesan.versi_rencana !== rencana.versi) {
      throw new GalatAplikasi(
        'VERSI_BERUBAH',
        'Rencana sudah berubah sejak draf pesan ini dibuat. Susun ulang dan setujui lagi.',
        409,
      );
    }

    this.pastikanPesanDisetujuiBerdua(rencana, pesan.id);

    pesan.status = 'terkirim';
    pesan.kunci_idempoten = kunciIdempoten;
    pesan.dikirim_pada = new Date().toISOString();

    if (rencana.status === 'MENUNGGU_IZIN_KIRIM') {
      rencana.status = 'MENUNGGU_BALASAN';
    }

    return { status: 'terkirim', pesan_id: pesan.id };
  }

  private pastikanPesanDisetujuiBerdua(rencana: RencanaLengkapInternal, pesanId: string): void {
    const belum = (['calon_a', 'calon_b'] as const)
      .map((peran) => ({ peran, pihak: rencana.pihak.find((p) => p.peran === peran) }))
      .filter(
        ({ pihak }) =>
          !rencana.persetujuan.some(
            (ps) =>
              ps.pihak_id === pihak?.id &&
              ps.versi === rencana.versi &&
              ps.objek === 'pesan_vendor' &&
              ps.objek_id === pesanId &&
              ps.keputusan === 'setuju',
          ),
      )
      .map(({ peran, pihak }) => pihak?.nama ?? (peran === 'calon_a' ? 'Calon A' : 'Calon B'));
    if (belum.length > 0) {
      throw new GalatAplikasi(
        'BELUM_DISETUJUI',
        `${belum.join(' dan ')} belum menyetujui pengiriman pesan ini pada versi rencana saat ini.`,
        409,
      );
    }
  }

  async buatDrafKelompok(
    akses: KonteksAkses,
    data: Parameters<AntarmukaPenyimpanan['buatDrafKelompok']>[1],
  ): Promise<BarisPesanVendor[]> {
    const kelompokId = randomUUID();
    const hasil: BarisPesanVendor[] = [];
    for (const { isi, ...vendor } of data.pesan) {
      const draf = await this.buatDrafPesan(akses, {
        rencana_id: data.rencana_id,
        versi_rencana: data.versi_rencana,
        jumlah_tamu: data.jumlah_tamu,
        isi,
        ...vendor,
      });
      this.pesanMap.get(draf.id)!.kelompok_id = kelompokId;
      hasil.push({ ...draf, kelompok_id: kelompokId });
    }
    return hasil;
  }

  async kirimKelompokAtomik(
    akses: KonteksAkses,
    data: Parameters<AntarmukaPenyimpanan['kirimKelompokAtomik']>[1],
  ): Promise<{ status: 'terkirim' | 'SUDAH_TERKIRIM' }> {
    const rencana = this.ambilRencanaMilik(akses.userId, data.rencana_id);
    const anggota = [...this.pesanMap.values()].filter(
      (p) => p.rencana_id === data.rencana_id && p.kelompok_id === data.kelompok_id,
    );
    const draf = anggota.filter((p) => p.status === 'draf');
    if (draf.length === 0) {
      if (anggota.some((p) => p.status === 'terkirim')) return { status: 'SUDAH_TERKIRIM' };
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Pesan untuk vendor ini tidak ditemukan.', 404);
    }
    if (rencana.status !== 'MENUNGGU_IZIN_KIRIM') {
      throw new GalatAplikasi('STATUS_TIDAK_SAH', 'Pesan belum bisa dikirim pada tahap ini.', 409);
    }
    if (draf.some((p) => p.versi_rencana !== rencana.versi)) {
      throw new GalatAplikasi(
        'VERSI_BERUBAH',
        'Rencana sudah berubah sejak draf pesan ini dibuat.',
        409,
      );
    }
    for (const p of draf) this.pastikanPesanDisetujuiBerdua(rencana, p.id);
    const dibalas = new Set(data.balasan.map((b) => b.pesan_id));
    if (dibalas.size !== draf.length || draf.some((p) => !dibalas.has(p.id))) {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Daftar vendor baru saja berubah. Muat ulang, lalu kirim lagi.',
        409,
      );
    }

    const sekarang = new Date().toISOString();
    for (const p of draf) {
      p.status = 'terkirim';
      p.kunci_idempoten = `${p.id}:${data.kunci_idempoten}`;
      p.dikirim_pada = sekarang;
    }
    for (const b of data.balasan) {
      await this.simpanPenawaran(akses, { ...b, rencana_id: data.rencana_id, sumber: 'simulasi' });
    }
    rencana.vendor_terpilih = null;
    rencana.status = 'MEMERIKSA_BIAYA';
    return { status: 'terkirim' };
  }

  async pilihVendorRencana(
    akses: KonteksAkses,
    rencanaId: string,
    versi: number,
    vendorNama: string,
  ): Promise<{ persetujuan_dibatalkan: number }> {
    const rencana = this.ambilRencanaMilik(akses.userId, rencanaId);
    if (rencana.versi !== versi) {
      throw new GalatAplikasi(
        'VERSI_BERUBAH',
        `Rencana sudah berubah ke versi ${rencana.versi}. Muat ulang sebelum memilih vendor.`,
        409,
      );
    }
    if (rencana.status !== 'MEMERIKSA_BIAYA' && rencana.status !== 'MENUNGGU_KUNCI') {
      throw new GalatAplikasi('STATUS_TIDAK_SAH', 'Vendor belum bisa dipilih pada tahap ini.', 409);
    }
    if (rencana.vendor_terpilih === vendorNama) return { persetujuan_dibatalkan: 0 };
    rencana.vendor_terpilih = vendorNama;
    const lama = rencana.persetujuan.filter(
      (ps) => ps.versi === versi && ps.objek === 'rencana_akhir' && ps.keputusan === 'setuju',
    );
    for (const ps of lama) {
      ps.keputusan = 'ubah';
      ps.catatan = 'Vendor diganti, jadi perlu disetujui lagi.';
    }
    return { persetujuan_dibatalkan: lama.length };
  }

  async kembalikanPesanKeDraf(pesanId: string): Promise<void> {
    const pesan = this.pesanMap.get(pesanId);
    if (!pesan) return;
    pesan.status = 'draf';
    pesan.kunci_idempoten = null;
    pesan.dikirim_pada = null;
    const rencana = this.rencanaMap.get(pesan.rencana_id);
    if (rencana?.status === 'MENUNGGU_BALASAN') rencana.status = 'MENUNGGU_IZIN_KIRIM';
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
    this.ambilRencanaMilik(akses.userId, data.rencana_id);
    const penawaran: BarisPenawaran = {
      id: randomUUID(),
      rencana_id: data.rencana_id,
      pesan_id: data.pesan_id,
      vendor_nama: data.vendor_nama,
      kategori: data.kategori,
      sumber: data.sumber,
      isi_asli: data.isi_asli,
      diterima_pada: new Date().toISOString(),
      biaya: [],
    };
    this.penawaranMap.set(penawaran.id, penawaran);
    return structuredClone(penawaran);
  }

  async ambilDaftarPenawaran(
    akses: KonteksAkses,
    rencanaId: string,
  ): Promise<BarisPenawaran[]> {
    this.ambilRencanaMilik(akses.userId, rencanaId);
    return [...this.penawaranMap.values()]
      .filter((p) => p.rencana_id === rencanaId)
      .reverse()
      .map((p) => structuredClone(p));
  }

  async ambilPenawaranById(
    akses: KonteksAkses,
    penawaranId: string,
  ): Promise<BarisPenawaran | null> {
    const p = this.penawaranMap.get(penawaranId);
    if (!p) return null;
    const rencana = this.rencanaMap.get(p.rencana_id);
    if (!rencana || !this.punyaAkses(rencana, akses.userId)) return null;
    return structuredClone(p);
  }

  async simpanDaftarBiaya(
    akses: KonteksAkses,
    penawaranId: string,
    daftar: ButirBiayaTerbongkar[],
  ): Promise<Array<ButirBiayaTerbongkar & { id: string }>> {
    const penawaran = this.penawaranMap.get(penawaranId);
    if (!penawaran) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Penawaran tidak ditemukan.', 404);
    }
    this.ambilRencanaMilik(akses.userId, penawaran.rencana_id);
    penawaran.biaya = daftar.map((b) => ({ ...b, id: randomUUID() }));
    return structuredClone(penawaran.biaya);
  }

  async tandaiPesanDitolak(akses: KonteksAkses, pesanId: string): Promise<void> {
    const pesan = this.pesanMap.get(pesanId);
    if (!pesan) return;
    this.ambilRencanaMilik(akses.userId, pesan.rencana_id);
    if (pesan.status === 'draf') {
      pesan.status = 'ditolak';
    }
  }

  async catatPersetujuan(
    akses: KonteksAkses,
    data: Parameters<AntarmukaPenyimpanan['catatPersetujuan']>[1],
  ): Promise<{ id: string }> {
    const rencana = this.ambilRencanaMilik(akses.userId, data.rencana_id);
    const indeksLama = rencana.persetujuan.findIndex(
      (ps) =>
        ps.pihak_id === data.pihak_id &&
        ps.versi === data.versi &&
        ps.objek === data.objek &&
        ps.objek_id === data.objek_id,
    );
    const entri = {
      id: randomUUID(),
      pihak_id: data.pihak_id,
      versi: data.versi,
      objek: data.objek,
      objek_id: data.objek_id,
      keputusan: data.keputusan,
      catatan: data.catatan,
      dibuat: new Date().toISOString(),
    };
    if (indeksLama >= 0) {
      rencana.persetujuan[indeksLama] = entri;
    } else {
      rencana.persetujuan.push(entri);
    }
    return { id: entri.id };
  }

  async kunciRencanaAtomik(
    akses: KonteksAkses,
    rencanaId: string,
    versi: number,
  ): Promise<{ status: 'TERKUNCI'; versi: number }> {
    const rencana = this.ambilRencanaMilik(akses.userId, rencanaId);
    if (rencana.versi !== versi) {
      throw new GalatAplikasi(
        'VERSI_BERUBAH',
        `Rencana sudah berubah ke versi ${rencana.versi}. Muat ulang sebelum mengunci.`,
        409,
      );
    }
    if (!pilihanSamaDisetujui(rencana, versi)) {
      throw new GalatAplikasi(
        'BELUM_DISETUJUI',
        'Kedua calon harus menyetujui pilihan akhir yang sama sebelum rencana dikunci.',
        409,
      );
    }
    if (!bolehPindahStatus(rencana.status as StatusRencana, 'TERKUNCI')) {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        `Rencana berstatus ${rencana.status} belum bisa dikunci.`,
        409,
      );
    }
    rencana.status = 'TERKUNCI';
    return { status: 'TERKUNCI', versi };
  }

  async resetRencanaKeDemo(
    akses: KonteksAkses,
    rencanaId: string,
    dataDemo: Parameters<AntarmukaPenyimpanan['buatRencana']>[1],
  ): Promise<RencanaLengkapInternal> {
    const rencana = this.ambilRencanaMilik(akses.userId, rencanaId);
    if (rencana.pemilik !== akses.userId) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Hanya pembuat rencana yang bisa mengatur ulang.',
        403,
      );
    }
    if (!rencana.mode_demo || pasanganSudahBergabung(rencana)) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Atur ulang hanya untuk rencana contoh.',
        403,
      );
    }

    this.hapusIsiDanTautanRencana(rencanaId);
    const baru = this.rakitRencanaBaru(rencanaId, akses.userId, {
      ...dataDemo,
      mode_demo: true,
    });
    this.rencanaMap.set(rencanaId, baru);
    return structuredClone(baru);
  }

  async hapusRencana(akses: KonteksAkses, rencanaId: string): Promise<void> {
    const rencana = this.ambilRencanaMilik(akses.userId, rencanaId);
    if (rencana.pemilik !== akses.userId) {
      throw new GalatAplikasi('TIDAK_BERWENANG', 'Hanya pembuat rencana yang bisa menghapusnya.', 403);
    }
    this.hapusIsiDanTautanRencana(rencanaId);
    this.rencanaMap.delete(rencanaId);
  }

  /** Hapus pesan, penawaran, riwayat, dan seluruh tautan/kode milik rencana ini saja (pengunjung lain aman). */
  private hapusIsiDanTautanRencana(rencanaId: string): void {
    for (const [id, p] of this.pesanMap.entries()) {
      if (p.rencana_id === rencanaId) {
        this.pesanMap.delete(id);
      }
    }
    for (const [id, pn] of this.penawaranMap.entries()) {
      if (pn.rencana_id === rencanaId) this.penawaranMap.delete(id);
    }
    this.riwayatMap.delete(rencanaId);
    for (const [kode, tujuan] of this.tautanHashMap.entries()) {
      if (tujuan.rencana_id === rencanaId) this.tautanHashMap.delete(kode);
    }
    for (const [kode, tujuan] of this.undanganPasanganMap.entries()) {
      if (tujuan.rencana_id === rencanaId) this.undanganPasanganMap.delete(kode);
    }
    for (const [kode, ruang] of this.portalVendorMap.entries()) {
      if (ruang.rencana_id === rencanaId) this.portalVendorMap.delete(kode);
    }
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
    const entri: BarisRiwayatAgen = {
      id: randomUUID(),
      rencana_id: data.rencana_id,
      langkah_ke: data.langkah_ke,
      sub_tugas: data.sub_tugas,
      alat: data.alat,
      masukan: data.masukan,
      hasil: data.hasil,
      durasi_ms: data.durasi_ms,
      galat: data.galat ?? null,
      mode_cadangan: Boolean(data.mode_cadangan),
      dibuat: new Date().toISOString(),
    };
    const daftar = this.riwayatMap.get(data.rencana_id) ?? [];
    daftar.push(entri);
    this.riwayatMap.set(data.rencana_id, daftar);
    return structuredClone(entri);
  }

  async ambilRiwayatAgen(
    akses: KonteksAkses,
    rencanaId: string,
  ): Promise<BarisRiwayatAgen[]> {
    this.ambilRencanaMilik(akses.userId, rencanaId);
    return structuredClone(this.riwayatMap.get(rencanaId) ?? []);
  }

  async cekKuotaHarian(
    pemilik: string,
    jenis: JenisKuota,
    batasMaksimal: number,
  ): Promise<{ terpakai: number; batas: number }> {
    const hariIni = new Date().toISOString().slice(0, 10);
    const kunci = `${pemilik}:${hariIni}`;
    const sekarang = this.kuotaMap.get(kunci) ?? {
      panggilan_ai: 0,
      pesan_terkirim: 0,
      atur_ulang: 0,
      email_terkirim: 0,
    };
    if (sekarang[jenis] >= batasMaksimal) {
      throw new GalatAplikasi(
        'BATAS_PEMAKAIAN',
        'Kuota pemakaian harian untuk sesi demo ini sudah tercapai. Hitungan pesta dan KPR tetap dapat digunakan.',
        429,
      );
    }
    return { terpakai: sekarang[jenis], batas: batasMaksimal };
  }

  async pakaiKuotaHarian(
    pemilik: string,
    jenis: JenisKuota,
    batasMaksimal: number,
  ): Promise<{ terpakai: number; batas: number }> {
    const hariIni = new Date().toISOString().slice(0, 10);
    const kunci = `${pemilik}:${hariIni}`;
    const sekarang = this.kuotaMap.get(kunci) ?? {
      panggilan_ai: 0,
      pesan_terkirim: 0,
      atur_ulang: 0,
      email_terkirim: 0,
    };

    if (sekarang[jenis] >= batasMaksimal) {
      throw new GalatAplikasi(
        'BATAS_PEMAKAIAN',
        'Kuota pemakaian harian untuk sesi demo ini sudah tercapai. Hitungan pesta dan KPR tetap dapat digunakan.',
        429,
      );
    }

    sekarang[jenis] += 1;
    this.kuotaMap.set(kunci, sekarang);
    return { terpakai: sekarang[jenis], batas: batasMaksimal };
  }

  async kembalikanKuotaHarian(pemilik: string, jenis: JenisKuota): Promise<void> {
    const kuota = this.kuotaMap.get(`${pemilik}:${new Date().toISOString().slice(0, 10)}`);
    if (kuota && kuota[jenis] > 0) kuota[jenis] -= 1;
  }

  async totalPemakaianHariIni(jenis: JenisKuota): Promise<number> {
    const akhiran = `:${new Date().toISOString().slice(0, 10)}`;
    return [...this.kuotaMap.entries()]
      .filter(([kunci]) => kunci.endsWith(akhiran))
      .reduce((jumlah, [, kuota]) => jumlah + kuota[jenis], 0);
  }

  async ambilHasilPencarian(kunci: string, sejak: Date): Promise<HasilPencarianPasarLive | null> {
    return this.catatanPencarian.ambil(kunci, sejak);
  }

  async pesanJatahPencarian(kunci: string, batasHarian: number): Promise<string | null> {
    return this.catatanPencarian.pesan(kunci, batasHarian);
  }

  async simpanHasilPencarian(id: string, hasil: HasilPencarianPasarLive): Promise<void> {
    this.catatanPencarian.simpan(id, hasil);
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
    const rencana = this.ambilRencanaMilik(akses.userId, data.rencana_id);
    const pihakId = randomUUID();
    rencana.pihak.push({
      id: pihakId,
      rencana_id: data.rencana_id,
      peran: 'keluarga',
      nama: data.nama,
      berlaku_sampai: data.berlaku_sampai,
      masukan: null,
    });
    this.tautanHashMap.set(data.kode_hash, {
      rencana_id: data.rencana_id,
      pihak_id: pihakId,
      nama: data.nama,
      berlaku_sampai: data.berlaku_sampai,
    });
    return { pihak_id: pihakId };
  }

  async simpanMasukanTautanKeluarga(
    kodeHash: string,
    wajib: string[],
    bisaDitawar: string[],
  ): Promise<{ rencana_id: string; pihak_id: string; nama: string }> {
    const dataTautan = this.tautanHashMap.get(kodeHash);
    if (!dataTautan) throw galatTautanKeluargaTidakBerlaku();
    if (new Date(dataTautan.berlaku_sampai).getTime() < Date.now()) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Tautan masukan keluarga sudah kedaluwarsa.',
        401,
      );
    }
    const rencana = this.rencanaMap.get(dataTautan.rencana_id);
    const pihak = rencana?.pihak.find((p) => p.id === dataTautan.pihak_id);
    if (!rencana || !pihak) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    this.tautanHashMap.delete(kodeHash);
    pihak.masukan = {
      wajib: [...wajib],
      bisa_ditawar: [...bisaDitawar],
      batas_rahasia: null,
    };
    return {
      rencana_id: dataTautan.rencana_id,
      pihak_id: dataTautan.pihak_id,
      nama: dataTautan.nama,
    };
  }

  async simpanKodeUndanganPasangan(
    akses: KonteksAkses,
    rencanaId: string,
    kodeHash: string,
    berlakuSampai: string,
  ): Promise<{ pihak_id: string; nama: string }> {
    const rencana = this.ambilRencanaMilik(akses.userId, rencanaId);
    const calonB = rencana.pihak.find((p) => p.peran === 'calon_b');
    if (!calonB) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Data pasangan tidak ditemukan.', 404);
    }
    rencana.mode_demo = false;
    for (const [hashLama, tujuan] of this.undanganPasanganMap.entries()) {
      if (tujuan.rencana_id === rencanaId) this.undanganPasanganMap.delete(hashLama);
    }
    this.undanganPasanganMap.set(kodeHash, {
      rencana_id: rencanaId,
      pihak_id: calonB.id,
      berlaku_sampai: berlakuSampai,
    });
    return { pihak_id: calonB.id, nama: calonB.nama };
  }

  async gabungPasanganDenganKode(
    akses: KonteksAkses,
    kodeHash: string,
    namaBaru?: string,
  ): Promise<{ rencana_id: string; pihak_id: string; peran: 'calon_b'; nama: string }> {
    const dataUndangan = this.undanganPasanganMap.get(kodeHash);
    if (!dataUndangan) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Kode undangan pasangan tidak ditemukan atau tidak sah.',
        401,
      );
    }
    const rencana = this.rencanaMap.get(dataUndangan.rencana_id);
    const calonB = rencana?.pihak.find((p) => p.id === dataUndangan.pihak_id);
    if (!rencana || !calonB) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    pastikanUndanganBolehDipakai({
      pemilikRencana: rencana.pemilik,
      penggunaCalonB: calonB.pengguna_id ?? null,
      berlakuSampai: dataUndangan.berlaku_sampai,
      penggunaId: akses.userId,
    });
    calonB.pengguna_id = akses.userId;
    if (namaBaru && namaBaru.trim()) calonB.nama = namaBaru.trim();
    rencana.mode_demo = false;
    return {
      rencana_id: rencana.id,
      pihak_id: calonB.id,
      peran: 'calon_b',
      nama: calonB.nama,
    };
  }

  async simpanKodePortalVendor(
    akses: KonteksAkses,
    rencanaId: string,
    kodeHash: string,
    vendorNama: string | null,
    berlakuSampai: string,
  ): Promise<void> {
    this.ambilRencanaMilik(akses.userId, rencanaId);
    for (const [hashLama, ruang] of this.portalVendorMap.entries()) {
      if (ruang.rencana_id === rencanaId) this.portalVendorMap.delete(hashLama);
    }
    this.portalVendorMap.set(kodeHash, {
      rencana_id: rencanaId,
      vendor: vendorNama,
      berlaku_sampai: berlakuSampai,
    });
  }

  async ikatVendorPortal(rencanaId: string, vendorNama: string): Promise<boolean> {
    const ruang = [...this.portalVendorMap.values()].find((r) => r.rencana_id === rencanaId);
    if (!ruang) return true;
    ruang.vendor ??= vendorNama;
    return namaVendorSama(ruang.vendor, vendorNama);
  }

  async adaEmailMasuk(emailMessageId: string): Promise<boolean> {
    return [...this.pesanMap.values()].some(
      (p) => p.arah === 'masuk' && p.email_message_id === emailMessageId,
    );
  }

  async ambilInfoWebhookEmail(rencanaId: string) {
    const rencana = this.rencanaMap.get(rencanaId);
    if (!rencana) return null;
    const pesanEmailKeluar = [...this.pesanMap.values()]
      .filter(
        (p) =>
          p.rencana_id === rencanaId &&
          p.arah === 'keluar' &&
          p.saluran === 'email_resend' &&
          p.status === 'terkirim',
      )
      .sort((a, b) =>
        (b.dikirim_pada ?? b.dibuat).localeCompare(a.dikirim_pada ?? a.dibuat),
      )
      .map((p) => ({
        putaran: p.putaran,
        email_tujuan: p.email_tujuan,
        vendor_nama_bebas: p.vendor_nama_bebas,
      }));
    return {
      status: rencana.status as StatusRencana,
      mode_demo: rencana.mode_demo,
      pesan_email_keluar: pesanEmailKeluar,
    };
  }

  async ambilRuangPortalVendor(kodeHash: string) {
    const ruang = this.portalVendorMap.get(kodeHash);
    if (!ruang) return null;
    const rencanaId = ruang.rencana_id;
    const rencana = this.rencanaMap.get(rencanaId);
    if (!rencana) return null;
    if (sudahKedaluwarsa(ruang.berlaku_sampai)) throw galatKodePortalKedaluwarsa();
    const calonA = rencana.pihak.find((p) => p.peran === 'calon_a');
    const calonB = rencana.pihak.find((p) => p.peran === 'calon_b');
    const pesan = [...this.pesanMap.values()]
      .filter((p) => p.rencana_id === rencanaId && (p.status === 'terkirim' || p.arah === 'masuk'))
      .sort((a, b) => a.dibuat.localeCompare(b.dibuat))
      .map((p) => structuredClone(p));
    return {
      rencana_id: rencana.id,
      mode_demo: rencana.mode_demo,
      status: rencana.status as StatusRencana,
      kota_kab: rencana.kota_kab,
      target_tamu: rencana.target_tamu,
      nama_pasangan: `${calonA?.nama ?? 'Pasangan A'} & ${calonB?.nama ?? 'Pasangan B'}`,
      vendor_portal: ruang.vendor,
      pesan,
    };
  }

  private hitungBalasanSejakPesanTerakhir(rencanaId: string): number {
    const semua = [...this.pesanMap.values()].filter((p) => p.rencana_id === rencanaId);
    const sejak = semua
      .filter((p) => p.arah === 'keluar' && p.status === 'terkirim')
      .reduce((terakhir, p) => ((p.dikirim_pada ?? '') > terakhir ? p.dikirim_pada! : terakhir), '');
    return semua.filter(
      (p) => p.arah === 'masuk' && p.saluran !== 'simulasi' && p.dibuat >= sejak,
    ).length;
  }

  async simpanBalasanVendorMasuk(
    data: BalasanVendorMasuk,
  ): Promise<{ pesan: BarisPesanVendor; penawaran: BarisPenawaran }> {
    const rencana = this.rencanaMap.get(data.rencana_id);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    const sekarang = new Date().toISOString();
    const pesan: BarisPesanVendor = {
      id: randomUUID(),
      rencana_id: data.rencana_id,
      vendor_id: null,
      versi_rencana: rencana.versi,
      jumlah_tamu: rencana.target_tamu,
      isi: data.isi_asli,
      status: 'terkirim',
      arah: 'masuk',
      putaran: data.putaran,
      saluran: data.sumber,
      email_tujuan: data.email_pengirim ?? null,
      vendor_nama_bebas: data.vendor_nama,
      email_message_id: data.email_message_id ?? null,
      kunci_idempoten: null,
      dikirim_pada: sekarang,
      dibuat: sekarang,
    };
    this.pesanMap.set(pesan.id, pesan);
    if (
      data.batas_per_putaran !== undefined &&
      this.hitungBalasanSejakPesanTerakhir(data.rencana_id) > data.batas_per_putaran
    ) {
      this.pesanMap.delete(pesan.id);
      throw galatBalasanTerlaluBanyak();
    }

    const penawaran: BarisPenawaran = {
      id: randomUUID(),
      rencana_id: data.rencana_id,
      pesan_id: pesan.id,
      vendor_nama: data.vendor_nama,
      kategori: data.kategori,
      sumber: data.sumber,
      isi_asli: data.isi_asli,
      diterima_pada: sekarang,
      biaya: [],
    };
    this.penawaranMap.set(penawaran.id, penawaran);

    if (rencana.status === 'MENUNGGU_BALASAN' || rencana.status === 'MENUNGGU_KUNCI') {
      rencana.status = 'MEMERIKSA_BIAYA';
    }

    return {
      pesan: structuredClone(pesan),
      penawaran: structuredClone(penawaran),
    };
  }

  async cariRencanaIdDariPrefix(prefix: string): Promise<string | null> {
    const rentang = rentangUuidDariAwalan(prefix);
    if (!rentang) return null;
    const cocok: string[] = [];
    for (const id of this.rencanaMap.keys()) {
      const norm = id.toLowerCase();
      if (norm >= rentang.awal && norm <= rentang.akhir) {
        cocok.push(id);
        if (cocok.length > 1) return null;
      }
    }
    return cocok.length === 1 ? cocok[0]! : null;
  }
}
