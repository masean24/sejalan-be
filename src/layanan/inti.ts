import { createHash, randomBytes } from 'node:crypto';
import type { KlienLlmAbstrak } from '../agen/penyedia-llm.js';
import {
  cariKatalogRumah as cariKatalogRumahCsv,
  type FilterKatalogRumah,
} from '../basisdata/rumah-csv.js';
import {
  bandingkanSkemaHunian,
  cariSolusiKompromi,
  hitungPembelianRumah,
  hitungSkorTransparansiVendor,
} from '../hitung/hunian.js';
import {
  hitungBatasAnggaranPesta,
  hitungBiayaPesta,
  hitungDampakTambahanBiaya,
  hitungPersenBasisPoin,
  hitungSkenarioPesta,
} from '../hitung/pesta.js';
import { cariRumahTerdekat } from '../hitung/rumah-terdekat.js';
import { cekKelayakanKprSubsidi, type StatusNikah } from '../hitung/subsidi.js';
import { emailMasukResendSchema } from '../kontrak/api.js';
import type {
  BuatPesanInput,
  BuatRencanaInput,
  HitungSkenarioRequest,
  MasukanPihakInput,
  PenawaranManualInput,
  PengaturanPestaInput,
  PersetujuanInput,
  PilihVendorInput,
  ProfilDanaInput,
  RencanaKprInput,
} from '../kontrak/api.js';
import {
  formatRupiah,
  GalatAplikasi,
  type JenisKpr,
  type KategoriVendor,
  type KondisiRumah,
  type SaluranPesan,
  type StatusRencana,
} from '../kontrak/umum.js';
import {
  buatBalasanVendorSimulasi,
  perkiraanHargaBrosurSimulasi,
} from '../vendor-simulasi/pemuat.js';
import { samarkanPesan } from './catatan-galat.js';
import {
  ambilIsiEmailMasukResend,
  bersihkanKutipanBalasanEmail,
  cekStatusResend,
  ekstrakRencanaDariEmailMasuk,
  kirimEmailVendorResend,
} from './email-resend.js';
import {
  adalahBiayaPokok,
  ekstrakBiayaDeterministik,
  validasiBiayaTerhadapKutipan,
  vendorMenyatakanPenuh,
  type ButirBiayaTerbongkar,
} from './ekstraktor-biaya.js';
import { balasanYangDihitung, gabungkanBacaan } from './gabungan-balasan.js';
import {
  PencariPasarLive,
  sanitasiKueriPublik,
  type AntarmukaPencariPasar,
  type HasilPencarianPasarLive,
  type TopikPencarianPasar,
} from './pencarian-pasar.js';
import type {
  AntarmukaPenyimpanan,
  BarisPenawaran,
  BarisPesanVendor,
  BarisRiwayatAgen,
  BarisSkenario,
  BarisVendor,
  JenisKuota,
  KonteksAkses,
} from './penyimpanan.js';
import {
  adalahPihakSaya,
  adalahRencanaNyata,
  namaVendorSama,
  pasanganSudahBergabung,
  pesanUntukVendor,
  vendorPesanTerakhir,
} from './aturan-akses.js';
import {
  bandingkanKelompok,
  kelompokAktif,
  type KlasifikasiBiayaTambahan,
  type VendorDibandingkan,
} from './perbandingan-vendor.js';
import { pilihanSamaDisetujui } from './persetujuan.js';
import {
  cariBenturanBersama,
  cariBenturanPribadi,
  denganBenturanPribadi,
  pihakDenganBatasTerlihat,
  saringObjekSensitif,
  tampilanUntuk,
  type RencanaLengkapInternal,
} from './privasi.js';

export const BATAS_KUOTA_HARIAN = {
  panggilan_ai: 40,
  // Satu permintaan bisa memakai tiga jatah, dan demo sering diulang
  pesan_terkirim: 30,
  atur_ulang: 20,
  email_terkirim: 5,
} as const;

/** Batas seluruh aplikasi. Login anonim bisa dibuat berulang, jadi batas per pengguna saja tidak cukup. */
export const BATAS_HARIAN_APLIKASI = {
  panggilan_ai: 2_000,
  email_terkirim: 20,
} as const;

/** Balasan dari luar (portal dan email) yang diterima untuk satu pesan terkirim. */
export const BATAS_BALASAN_PER_PESAN = 10;

const MASA_UNDANGAN_PASANGAN_MS = 7 * 24 * 3_600_000;
const MASA_KODE_PORTAL_MS = 30 * 24 * 3_600_000;
const NAMA_VENDOR_BAWAAN = 'Vendor Pernikahan';

/**
 * Jatah pencarian web per hari untuk seluruh aplikasi, bukan per pengguna, karena siapa pun bisa
 * membuat sesi anonim baru. Pencarian tanpa login dibatasi lebih rendah supaya agen tetap kebagian.
 */
export const BATAS_PENCARIAN_HARIAN = {
  tanpa_login: 20,
  semua: 30,
} as const;

/** Pencarian yang sama dalam rentang ini memakai hasil yang sudah ada. */
const UMUR_HASIL_PENCARIAN_MS = 6 * 60 * 60 * 1000;

/**
 * Menurunkan 3 opsi jumlah tamu secara dinamis dari `targetTamu` kustom pengguna.
 * Untuk target demo 300 tamu -> tepat [200, 250, 300] agar selaras 100% dengan PRD.
 */
export function buatPilihanTamuDinamis(
  targetTamu: number,
  pilihanKustom?: number[],
): number[] {
  if (pilihanKustom && pilihanKustom.length > 0) {
    return [...new Set(pilihanKustom)].sort((a, b) => a - b);
  }
  if (targetTamu === 300) return [200, 250, 300];
  if (targetTamu === 0) return [0];
  if (targetTamu <= 30) {
    return [...new Set([Math.max(0, Math.round(targetTamu * 0.5)), Math.round(targetTamu * 0.75), targetTamu])].sort(
      (a, b) => a - b,
    );
  }

  const bulatkanKelipatan = (n: number) => {
    const langkah = targetTamu >= 200 ? 25 : 10;
    return Math.max(10, Math.round(n / langkah) * langkah);
  };

  const hemat = bulatkanKelipatan(targetTamu * 0.67);
  const sedang = bulatkanKelipatan(targetTamu * 0.83);
  return [...new Set([hemat, sedang, targetTamu])].sort((a, b) => a - b);
}

export function dataContohDemoPrd(): Parameters<AntarmukaPenyimpanan['buatRencana']>[1] {
  return {
    kota_kab: 'Kab. Bogor',
    batas_tunggu_bulan: 20,
    target_tamu: 300,
    harga_per_tamu: 200_000,
    biaya_gedung: 25_000_000,
    kebutuhan_lain: 35_000_000,
    pihak: [
      {
        peran: 'calon_a',
        nama: 'Perempuan',
        masukan: {
          wajib: ['Dana darurat Rp30 juta tidak boleh terpakai', 'KPR siap maksimal 20 bulan'],
          bisa_ditawar: ['Jumlah tamu 200-300 orang', 'Dekorasi sederhana'],
          batas_rahasia: 125_000_000,
        },
      },
      {
        peran: 'calon_b',
        nama: 'Laki-Laki',
        masukan: {
          wajib: ['Cicilan KPR setelah promo tidak lewat 30% gaji'],
          bisa_ditawar: ['Acara selesai sebelum pukul 21.00 tanpa lembur'],
          batas_rahasia: 120_000_000,
        },
      },
      {
        peran: 'keluarga',
        nama: 'Keluarga',
        masukan: {
          wajib: ['Resepsi di gedung yang nyaman di Kab. Bogor'],
          bisa_ditawar: ['Awalnya berharap 500 tamu'],
          batas_rahasia: null,
        },
      },
    ],
    profil_dana: {
      tabungan: 180_000_000,
      dana_darurat: 30_000_000,
      setoran_bulanan: 5_000_000,
      gaji_gabungan: 13_500_000,
      cicilan_lain: 0,
    },
    rencana_kpr: {
      jenis: 'biasa',
      kondisi_rumah: 'rumah_jadi',
      tipe_rumah: '45/72',
      harga_rumah: 500_000_000,
      biaya_awal: 30_000_000,
      biaya_renovasi: 0,
      uang_muka_bp: 2000,
      tenor_tahun: 20,
      tenor_bulan: null,
      bunga_promo_bp: 700,
      lama_promo_tahun: 3,
      bunga_lanjut_bp: 1100,
      batas_rasio_bp: 3000,
    },
  };
}

const daftarPesan = (rencana: RencanaLengkapInternal) =>
  rencana.pesan_vendor as unknown as BarisPesanVendor[];

const pesanKelompok = (rencana: RencanaLengkapInternal, kelompokId: string) =>
  daftarPesan(rencana).filter((p) => p.kelompok_id === kelompokId && p.arah !== 'masuk');

/** Kalimat untuk menawar, memakai harga asli di kota itu bila lebih murah. */
function kalimatTawaran(
  vendor: VendorDibandingkan,
  acuan: { kota_kab: string; min_per_tamu: number; maks_per_tamu: number } | null,
): string | null {
  if (!acuan || vendor.harga_per_tamu === null || vendor.harga_per_tamu <= acuan.maks_per_tamu) return null;
  return `Kisaran harga katering yang kami temukan di ${acuan.kota_kab} ${formatRupiah(acuan.min_per_tamu)} sampai ${formatRupiah(acuan.maks_per_tamu)} per orang. Isi paketnya mungkin berbeda. Apakah ada paket yang lebih dekat ke kisaran itu, dan apa saja yang berubah?`;
}

function pastikanKunciKirim(kunciIdempoten: string): void {
  if (!kunciIdempoten || kunciIdempoten.trim().length < 4) {
    throw new GalatAplikasi(
      'DATA_TIDAK_VALID',
      'Header Idempotency-Key wajib diisi (minimal 4 karakter).',
      400,
    );
  }
}

/** Menebak kategori vendor dari nama/isi pesan saat `vendor_id === null` (mis. vendor_pilihan). */
function deteksiKategoriDariPesan(namaVendor: string, isiPesan: string): KategoriVendor {
  const gabungan = `${namaVendor} ${isiPesan}`.toLowerCase();
  if (/(gedung|venue|aula|balai|ballroom|pendopo|corkage|sewa venue|sewa gedung)/i.test(gabungan)) {
    return 'gedung';
  }
  if (/(wedding organizer|\bwo\b|event organizer)/i.test(gabungan)) {
    return 'wo';
  }
  if (/(dekorasi|pelaminan|\bdekor\b)/i.test(gabungan)) {
    return 'dekorasi';
  }
  if (/(dokumentasi|fotografer|videografer|foto\s*&\s*video)/i.test(gabungan)) {
    return 'dokumentasi';
  }
  if (/(rias|makeup|\bmua\b|busana pengantin)/i.test(gabungan)) {
    return 'rias';
  }
  return 'katering';
}

/** Balasan simulasi cadangan yang mempertahankan nama & kategori vendor pilihan manusia saat AI offline. */
function buatFallbackBalasanVendorPilihan(params: {
  vendorNama: string;
  kategori: KategoriVendor;
  jumlahTamu: number;
  hargaPerTamuDasar: number;
}): string {
  const { vendorNama, kategori, jumlahTamu, hargaPerTamuDasar } = params;
  if (kategori === 'gedung') {
    return (
      `Halo Kak, terima kasih telah menghubungi ${vendorNama}. ` +
      `Untuk acara ${jumlahTamu} tamu, paket sewa gedung kami Rp28.000.000 untuk durasi 4 jam. ` +
      `Harga belum termasuk charge katering luar (corkage) Rp5.000.000, listrik genset Rp3.000.000, dan biaya lembur lewat pukul 21.00 sebesar Rp2.500.000.`
    );
  }
  if (kategori === 'wo') {
    return (
      `Halo Kak, terima kasih menghubungi ${vendorNama}. ` +
      `Paket wedding organizer hari-H untuk ${jumlahTamu} tamu sebesar Rp12.000.000. ` +
      `Belum termasuk biaya makan kru Rp1.500.000 dan transportasi tim Rp1.000.000.`
    );
  }
  if (kategori === 'dekorasi') {
    return (
      `Halo Kak, terima kasih menghubungi ${vendorNama}. ` +
      `Paket dekorasi pelaminan untuk ${jumlahTamu} tamu sebesar Rp18.000.000. ` +
      `Belum termasuk biaya bongkar pasang malam Rp1.500.000 dan transport lokasi Rp1.000.000.`
    );
  }
  if (kategori === 'dokumentasi') {
    return (
      `Halo Kak, terima kasih menghubungi ${vendorNama}. ` +
      `Paket dokumentasi foto dan video untuk ${jumlahTamu} tamu sebesar Rp10.000.000. ` +
      `Belum termasuk biaya lembur kru Rp1.500.000 jika acara lewat pukul 21.00.`
    );
  }
  if (kategori === 'rias') {
    return (
      `Halo Kak, terima kasih menghubungi ${vendorNama}. ` +
      `Paket rias pengantin dan busana untuk acara ${jumlahTamu} tamu sebesar Rp12.000.000. ` +
      `Belum termasuk biaya retouch tambahan Rp1.500.000 dan transport lokasi Rp500.000.`
    );
  }
  const hargaPerTamu = Math.max(75_000, hargaPerTamuDasar);
  return (
    `Halo Kak, terima kasih telah menghubungi ${vendorNama}. ` +
    `Untuk ${jumlahTamu} tamu, paket prasmanan kami ${formatRupiah(hargaPerTamu)} per tamu. ` +
    `Harga tersebut belum termasuk pajak dan jasa layanan 15% serta tambahan listrik dapur Rp2.500.000.`
  );
}

/** Mengekstrak alamat email bersih (huruf kecil) dari header From seperti `Melati <sales@melati.test>`. */
function ekstrakAlamatEmail(teks: string): string | null {
  const sudut = teks.match(/<([^<>\s]+@[^<>\s]+)>/);
  const cocok = sudut?.[1] ?? teks.match(/([^\s<>]+@[^\s<>]+)/)?.[1];
  return cocok ? cocok.trim().toLowerCase() : null;
}

export class LayananSejalan {
  constructor(
    public readonly penyimpanan: AntarmukaPenyimpanan,
    private readonly llm?: KlienLlmAbstrak,
    public readonly pencariPasar: AntarmukaPencariPasar = new PencariPasarLive(),
  ) {}

  private async pastikanBelumTerkunci(akses: KonteksAkses, rencanaId: string) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    if (rencana.status === 'TERKUNCI') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Rencana sudah terkunci. Buka versi baru terlebih dahulu sebelum mengubah data.',
        409,
      );
    }
    return rencana;
  }

  async daftarRencana(akses: KonteksAkses) {
    return this.penyimpanan.daftarRencanaMilik(akses);
  }

  async buatRencana(akses: KonteksAkses, input: BuatRencanaInput) {
    const muatan = input.contoh
      ? { ...dataContohDemoPrd(), mode_demo: true }
      : {
          mode_demo: false,
          kota_kab: input.kota_kab,
          batas_tunggu_bulan: input.batas_tunggu_bulan,
          target_tamu: input.target_tamu,
          harga_per_tamu: input.harga_per_tamu,
          biaya_gedung: input.biaya_gedung ?? 0,
          kebutuhan_lain: input.kebutuhan_lain,
          pihak: [
            { peran: 'calon_a' as const, nama: input.nama_calon_a },
            { peran: 'calon_b' as const, nama: input.nama_calon_b },
            { peran: 'keluarga' as const, nama: 'Keluarga' },
          ],
          // Profil dana dan rencana rumah sengaja kosong: angka karangan tidak boleh
          // terlihat seperti data pasangan sungguhan. Skenario baru dihitung setelah keduanya diisi.
        };

    const rencana = await this.penyimpanan.buatRencana(akses, muatan);
    const calonA = rencana.pihak.find((p) => p.peran === 'calon_a');
    return tampilanUntuk(rencana, calonA?.id ?? null, akses.userId);
  }

  async ambilRencanaUntuk(
    akses: KonteksAkses,
    rencanaId: string,
    sebagaiPihakId?: string | null,
  ) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi(
        'TIDAK_DITEMUKAN',
        'Rencana tidak ditemukan atau bukan milik sesi Anda.',
        404,
      );
    }
    return tampilanUntuk(rencana, sebagaiPihakId ?? null, akses.userId);
  }

  async simpanPengaturanPesta(
    akses: KonteksAkses,
    rencanaId: string,
    input: PengaturanPestaInput,
  ) {
    await this.pastikanBelumTerkunci(akses, rencanaId);
    const { versi } = await this.penyimpanan.simpanPengaturanPesta(
      akses,
      rencanaId,
      input,
    );
    return { rencana_id: rencanaId, versi, pengaturan_pesta: input };
  }

  async simpanProfilDana(
    akses: KonteksAkses,
    rencanaId: string,
    input: ProfilDanaInput,
  ) {
    await this.pastikanBelumTerkunci(akses, rencanaId);
    const { versi } = await this.penyimpanan.simpanProfilDana(akses, rencanaId, input);
    return { rencana_id: rencanaId, versi, profil_dana: input };
  }

  async simpanRencanaKpr(
    akses: KonteksAkses,
    rencanaId: string,
    input: RencanaKprInput,
  ) {
    await this.pastikanBelumTerkunci(akses, rencanaId);
    const { versi } = await this.penyimpanan.simpanRencanaKpr(akses, rencanaId, input);
    return { rencana_id: rencanaId, versi, rencana_kpr: input };
  }

  async simpanMasukan(
    akses: KonteksAkses,
    rencanaId: string,
    input: MasukanPihakInput,
  ) {
    const rencana = await this.pastikanBelumTerkunci(akses, rencanaId);
    const pihak = rencana.pihak.find((p) => p.id === input.pihak_id);
    if (!pihak) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Pihak tidak ditemukan pada rencana ini.', 404);
    }
    // Di Mode Nyata 2 Perangkat, perangkat hanya boleh mengisi batas_rahasia miliknya sendiri
    if (adalahRencanaNyata(rencana) && pihak.peran !== 'keluarga') {
      if (!adalahPihakSaya(rencana, pihak, akses.userId)) {
        throw new GalatAplikasi(
          'TIDAK_BERWENANG',
          `Di Mode Nyata, hanya perangkat ${pihak.nama} yang dapat mengubah masukan dan batas pribadinya.`,
          403,
        );
      }
    }
    // Pihak keluarga tidak menyimpan batas rahasia
    const batasRahasia =
      pihak.peran === 'keluarga' ? null : input.batas_rahasia;

    const { versi } = await this.penyimpanan.simpanMasukanPihak(akses, rencanaId, {
      pihak_id: input.pihak_id,
      wajib: input.wajib,
      bisa_ditawar: input.bisa_ditawar,
      batas_rahasia: batasRahasia,
    });
    return { rencana_id: rencanaId, pihak_id: input.pihak_id, versi };
  }

  async hitungSkenario(
    akses: KonteksAkses,
    rencanaId: string,
    input: HitungSkenarioRequest,
  ) {
    const rencana = await this.pastikanBelumTerkunci(akses, rencanaId);
    if (!rencana.profil_dana || !rencana.rencana_kpr) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        'Isi profil dana dan rencana KPR terlebih dahulu sebelum menghitung skenario.',
        400,
      );
    }

    const hargaPerTamu = input.harga_per_tamu ?? rencana.harga_per_tamu;
    const biayaGedung = input.biaya_gedung ?? rencana.biaya_gedung ?? 0;
    const kebutuhanLain = input.kebutuhan_lain ?? rencana.kebutuhan_lain;
    const pilihanTamu = buatPilihanTamuDinamis(
      rencana.target_tamu,
      input.pilihan_tamu,
    );
    const tamuTertinggi = pilihanTamu[pilihanTamu.length - 1] ?? rencana.target_tamu;

    const profil = rencana.profil_dana;
    const kpr = rencana.rencana_kpr;
    const biayaAwalEfektif = kpr.biaya_awal + (kpr.biaya_renovasi ?? 0);
    const uangMukaBpEfektif = kpr.jenis === 'cash_keras' ? 10_000 : kpr.uang_muka_bp;

    const acuanHunian = hitungPembelianRumah({
      jenis: kpr.jenis,
      kondisiRumah: kpr.kondisi_rumah ?? 'baru_developer',
      tipeRumah: kpr.tipe_rumah ?? '45/72',
      hargaRumah: kpr.harga_rumah,
      biayaAwal: kpr.biaya_awal,
      biayaRenovasi: kpr.biaya_renovasi ?? 0,
      uangMukaBp: kpr.uang_muka_bp,
      tenorTahun: kpr.tenor_tahun,
      tenorBulan: kpr.tenor_bulan ?? null,
      bungaPromoBp: kpr.bunga_promo_bp,
      lamaPromoTahun: kpr.lama_promo_tahun,
      bungaLanjutBp: kpr.bunga_lanjut_bp,
      batasRasioBp: kpr.batas_rasio_bp,
      tabungan: profil.tabungan,
      danaDarurat: profil.dana_darurat,
      setoranBulanan: profil.setoran_bulanan,
      gajiGabungan: profil.gaji_gabungan,
      cicilanLain: profil.cicilan_lain,
      biayaPesta: 0,
      batasTungguBulan: rencana.batas_tunggu_bulan,
    });

    const hasilKpr = {
      pinjaman: acuanHunian.pinjaman,
      tenorBulan: acuanHunian.tenorBulan,
      lamaPromoBulan: kpr.jenis === 'biasa' ? Math.min(kpr.lama_promo_tahun * 12, acuanHunian.tenorBulan) : acuanHunian.tenorBulan,
      cicilanAwal: acuanHunian.cicilanAwal,
      sisaPinjamanSetelahPromo: acuanHunian.sisaPinjamanSetelahPromo,
      cicilanLanjut: acuanHunian.cicilanLanjut,
      rasioAwalBp: acuanHunian.rasioAwalBp,
      rasioLanjutBp: acuanHunian.rasioLanjutBp,
      batasRasioBp: acuanHunian.batasRasioBp,
      lewatBatasRasio: acuanHunian.lewatBatasRasio,
      ujiKejutBunga: acuanHunian.ujiKejutBunga,
      peringatan: acuanHunian.peringatan,
      jenis: acuanHunian.jenis,
      labelSkema: acuanHunian.labelSkema,
      kondisiRumah: acuanHunian.kondisiRumah,
      tipeRumah: acuanHunian.tipeRumah,
      totalBayarEstimasi: acuanHunian.totalBayarEstimasi,
      totalBungaEstimasi: acuanHunian.totalBungaEstimasi,
    };

    const pakaiRincianTerstruktur =
      input.persen_pajak_bp > 0 ||
      input.biaya_tetap_tambahan > 0 ||
      input.biaya_lembur > 0;

    const daftarSkenario = pilihanTamu.map((jumlahTamu) => {
      const biayaKatering = jumlahTamu * hargaPerTamu;
      const biayaBrosur = hitungBiayaPesta({
        jumlahTamu,
        hargaPerTamu,
        biayaGedung,
        kebutuhanLain,
        biayaTambahan: 0,
      });

      // Jika ada rincian pajak % + tetap + lembur, hitung proporsional per jumlah tamu
      // dan hilangkan lembur pada opsi efisiensi (< tamuTertinggi) sesuai skenario susun ulang PRD.
      const pakaiLembur = jumlahTamu >= tamuTertinggi && input.biaya_lembur > 0;
      const pajakKatering = pakaiRincianTerstruktur
        ? hitungPersenBasisPoin(biayaKatering, input.persen_pajak_bp)
        : 0;
      const tambahanAktual = pakaiRincianTerstruktur
        ? pajakKatering +
          input.biaya_tetap_tambahan +
          (pakaiLembur ? input.biaya_lembur : 0)
        : input.biaya_tambahan;

      const biayaSebenarnya = hitungBiayaPesta({
        jumlahTamu,
        hargaPerTamu,
        biayaGedung,
        kebutuhanLain,
        biayaTambahan: tambahanAktual,
      });

      const hasilBrosur = hitungSkenarioPesta({
        tabungan: profil.tabungan,
        danaDarurat: profil.dana_darurat,
        setoranBulanan: profil.setoran_bulanan,
        hargaRumah: kpr.harga_rumah,
        uangMukaBp: uangMukaBpEfektif,
        biayaAwal: biayaAwalEfektif,
        biayaPesta: biayaBrosur,
        batasTungguBulan: rencana.batas_tunggu_bulan,
      });
      const hasilAkhir = hitungSkenarioPesta({
        tabungan: profil.tabungan,
        danaDarurat: profil.dana_darurat,
        setoranBulanan: profil.setoran_bulanan,
        hargaRumah: kpr.harga_rumah,
        uangMukaBp: uangMukaBpEfektif,
        biayaAwal: biayaAwalEfektif,
        biayaPesta: biayaSebenarnya,
        batasTungguBulan: rencana.batas_tunggu_bulan,
      });

      const dampakKausal = hitungDampakTambahanBiaya(hasilBrosur, hasilAkhir);
      const benturan = cariBenturanBersama({
        sanggupDibayar: hasilAkhir.sanggupDibayar,
        bulanMenunggu: hasilAkhir.bulanMenunggu,
        batasTungguBulan: rencana.batas_tunggu_bulan,
        lewatBatasRasioKpr: hasilKpr.lewatBatasRasio,
      });

      const label = pakaiRincianTerstruktur
        ? `${jumlahTamu} tamu${input.biaya_lembur > 0 ? (pakaiLembur ? ', dengan lembur' : ', tanpa lembur') : ' (biaya sebenarnya)'}`
        : tambahanAktual > 0
          ? `${jumlahTamu} tamu (biaya sebenarnya)`
          : `${jumlahTamu} tamu (perkiraan awal)`;

      const alasan =
        !hasilAkhir.sanggupDibayar
          ? `Tidak sanggup dibayar tanpa memakai dana darurat (kurang ${formatRupiah(hasilAkhir.kekuranganPesta)}).`
          : hasilAkhir.lewatBatasTunggu
            ? `Dana awal KPR siap dalam ${hasilAkhir.bulanMenunggu ?? '?'} bulan (melewati batas ${rencana.batas_tunggu_bulan} bulan).`
            : `Sesuai batas tunggu (${hasilAkhir.bulanMenunggu ?? 0} bulan) dan dana darurat tetap utuh.`;

      return {
        label,
        jumlah_tamu: jumlahTamu,
        biaya_pesta: biayaSebenarnya,
        sisa_dana: hasilAkhir.sisaDana,
        bulan_menunggu: hasilAkhir.bulanMenunggu,
        cicilan_awal: hasilKpr.cicilanAwal,
        cicilan_lanjut: hasilKpr.cicilanLanjut,
        rasio_bp: hasilKpr.rasioLanjutBp,
        alasan,
        detail_hitung: {
          biaya_brosur: biayaBrosur,
          biaya_gedung: biayaGedung,
          biaya_tambahan: tambahanAktual,
          pajak_katering: pajakKatering,
          biaya_tetap_tambahan: pakaiRincianTerstruktur ? input.biaya_tetap_tambahan : 0,
          termasuk_lembur: pakaiLembur,
          sanggup_dibayar: hasilAkhir.sanggupDibayar,
          kekurangan_pesta: hasilAkhir.kekuranganPesta,
          dana_awal_kpr: hasilAkhir.danaAwalKpr,
          status_waktu: hasilAkhir.statusWaktu,
          lewat_batas_tunggu: hasilAkhir.lewatBatasTunggu,
          lewat_batas_rasio_kpr: hasilKpr.lewatBatasRasio,
          dampak_kausal: dampakKausal,
          uji_kejut_bunga: hasilKpr.ujiKejutBunga,
          benturan,
          catatan_penyederhanaan:
            'Setoran dan gaji dianggap tetap, kenaikan harga rumah tidak dihitung, dan uang amplop tidak dianggap dana pasti.',
        },
      };
    });

    const tersimpan = await this.penyimpanan.simpanDaftarSkenario(
      akses,
      rencanaId,
      rencana.versi,
      daftarSkenario,
    );

    if (rencana.status === 'DRAF') {
      await this.penyimpanan.ubahStatusRencana(akses, rencanaId, 'MENUNGGU_BATAS');
    }

    return {
      rencana_id: rencanaId,
      versi: rencana.versi,
      target_tamu: rencana.target_tamu,
      kpr: hasilKpr,
      skenario: tersimpan.map((s) => denganBenturanPribadi(rencana, akses.userId, s)),
    };
  }

  /**
   * Fitur Baru: Komparasi Uang Muka KPR (10% vs 15% vs 20% atau kustom)
   * Menghidupkan tabel inti PRD Bagian 4 ("Mengapa tidak cukup mengecilkan uang muka?").
   */
  async komparasiUangMuka(
    akses: KonteksAkses,
    rencanaId: string,
    opsi: { biaya_pesta?: number; daftar_dp_bp: number[] },
  ) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    if (!rencana.profil_dana || !rencana.rencana_kpr) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        'Isi profil dana dan rencana KPR terlebih dahulu.',
        400,
      );
    }

    const profil = rencana.profil_dana;
    const kpr = rencana.rencana_kpr;
    const biayaPestaAcuan =
      opsi.biaya_pesta ??
      hitungBiayaPesta({
        jumlahTamu: rencana.target_tamu,
        hargaPerTamu: rencana.harga_per_tamu,
        biayaGedung: rencana.biaya_gedung ?? 0,
        kebutuhanLain: rencana.kebutuhan_lain,
      });

    const perbandingan = opsi.daftar_dp_bp.map((dpBp) => {
      const uangMukaBpEfektif =
        kpr.jenis === 'cash_keras'
          ? 10_000
          : kpr.jenis === 'cash_bertahap'
            ? Math.max(2000, dpBp)
            : dpBp;
      const hasilHunian = hitungPembelianRumah({
        jenis: kpr.jenis,
        kondisiRumah: kpr.kondisi_rumah ?? 'baru_developer',
        tipeRumah: kpr.tipe_rumah ?? '45/72',
        hargaRumah: kpr.harga_rumah,
        biayaAwal: kpr.biaya_awal,
        biayaRenovasi: kpr.biaya_renovasi ?? 0,
        uangMukaBp: uangMukaBpEfektif,
        tenorTahun: kpr.tenor_tahun,
        tenorBulan: kpr.tenor_bulan ?? null,
        bungaPromoBp: kpr.bunga_promo_bp,
        lamaPromoTahun: kpr.lama_promo_tahun,
        bungaLanjutBp: kpr.bunga_lanjut_bp,
        batasRasioBp: kpr.batas_rasio_bp,
        tabungan: profil.tabungan,
        danaDarurat: profil.dana_darurat,
        setoranBulanan: profil.setoran_bulanan,
        gajiGabungan: profil.gaji_gabungan,
        cicilanLain: profil.cicilan_lain,
        biayaPesta: biayaPestaAcuan,
        batasTungguBulan: rencana.batas_tunggu_bulan,
      });

      const aman = hasilHunian.layakKeseluruhan;

      return {
        uang_muka_bp: dpBp,
        persen_uang_muka: `${(dpBp / 100).toFixed(0)}%`,
        uang_muka_rupiah: hasilHunian.uangMuka,
        dana_awal_kpr: hasilHunian.danaAwalTotal,
        pinjaman: hasilHunian.pinjaman,
        bulan_menunggu: hasilHunian.hasilPesta.bulanMenunggu,
        cicilan_masa_promo: hasilHunian.cicilanAwal,
        rasio_promo_bp: hasilHunian.rasioAwalBp,
        cicilan_setelah_promo: hasilHunian.cicilanLanjut,
        rasio_setelah_promo_bp: hasilHunian.rasioLanjutBp,
        lewat_batas_rasio: hasilHunian.lewatBatasRasio,
        uji_kejut_bunga: hasilHunian.ujiKejutBunga,
        status_rekomendasi: aman
          ? 'sesuai_batas'
          : hasilHunian.lewatBatasRasio
            ? 'cicilan_terlalu_berat'
            : 'waktu_tunggu_lewat_batas',
      };
    });

    return {
      rencana_id: rencanaId,
      harga_rumah: kpr.harga_rumah,
      biaya_pesta_acuan: biayaPestaAcuan,
      batas_rasio_bp: kpr.batas_rasio_bp,
      perbandingan,
    };
  }

  cariKatalogRumah(filter: FilterKatalogRumah) {
    return cariKatalogRumahCsv(filter);
  }

  /** Rumah yang masih terjangkau setelah tiap pilihan pesta dibayar. Tidak bergantung pada harga rumah yang diketik. */
  async rumahTerdekat(akses: KonteksAkses, rencanaId: string) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    const profil = rencana.profil_dana;
    const kpr = rencana.rencana_kpr;
    if (!profil || !kpr) {
      throw new GalatAplikasi('DATA_TIDAK_VALID', 'Isi profil dana dan rencana hunian terlebih dahulu.', 400);
    }

    const terkini = rencana.skenario.filter((s) => s.versi === rencana.versi);
    const pesta = terkini.length
      ? terkini.map((s) => ({
          skenario_id: String(s.id) as string | null,
          jumlah_tamu: Number(s.jumlah_tamu),
          biaya_pesta: Number(s.biaya_pesta),
        }))
      : [
          {
            skenario_id: null,
            jumlah_tamu: rencana.target_tamu,
            biaya_pesta: hitungBiayaPesta({
              jumlahTamu: rencana.target_tamu,
              hargaPerTamu: rencana.harga_per_tamu,
              biayaGedung: rencana.biaya_gedung ?? 0,
              kebutuhanLain: rencana.kebutuhan_lain,
            }),
          },
        ];
    const katalog = cariKatalogRumahCsv().daftar;
    const aturanSubsidi = await this.penyimpanan.ambilAturanSubsidi(rencana.kota_kab, 'menikah');

    return {
      rencana_id: rencanaId,
      versi: rencana.versi,
      kota_kab: rencana.kota_kab,
      batas_tunggu_bulan: rencana.batas_tunggu_bulan,
      batas_rasio_bp: kpr.batas_rasio_bp,
      uang_muka_bp: kpr.uang_muka_bp,
      jumlah_katalog: katalog.length,
      pilihan: pesta
        .sort((a, b) => a.jumlah_tamu - b.jumlah_tamu)
        .map((p) => ({
          ...p,
          ...cariRumahTerdekat({
            katalog,
            kotaKab: rencana.kota_kab,
            jenisHunian: kpr.jenis,
            uangMukaBp: kpr.uang_muka_bp,
            tenorTahun: kpr.tenor_tahun,
            tenorBulan: kpr.tenor_bulan,
            bungaPromoBp: kpr.bunga_promo_bp,
            lamaPromoTahun: kpr.lama_promo_tahun,
            bungaLanjutBp: kpr.bunga_lanjut_bp,
            batasRasioBp: kpr.batas_rasio_bp,
            tabungan: profil.tabungan,
            danaDarurat: profil.dana_darurat,
            setoranBulanan: profil.setoran_bulanan,
            gajiGabungan: profil.gaji_gabungan,
            cicilanLain: profil.cicilan_lain,
            biayaPesta: p.biaya_pesta,
            batasTungguBulan: rencana.batas_tunggu_bulan,
            batasGajiSubsidi: aturanSubsidi?.batasGaji ?? null,
          }),
        })),
    };
  }

  async cariReferensiPasarLive(
    input: {
      kueri: string;
      topik?: TopikPencarianPasar;
      wilayah?: string;
    },
    batasHarian: number = BATAS_PENCARIAN_HARIAN.semua,
  ): Promise<HasilPencarianPasarLive> {
    const kueriBersih = sanitasiKueriPublik(input.kueri);
    const terlaluPendekUntukWeb = kueriBersih.length < 3;
    if (terlaluPendekUntukWeb) return this.pencariPasar.cari(input);

    const kunci = [input.topik ?? 'umum', input.wilayah?.trim() ?? '', kueriBersih]
      .join('|')
      .toLowerCase();
    const sejak = new Date(Date.now() - UMUR_HASIL_PENCARIAN_MS);
    const tersimpan = await this.penyimpanan.ambilHasilPencarian(kunci, sejak);
    if (tersimpan) return tersimpan;

    const jatahId = await this.penyimpanan.pesanJatahPencarian(kunci, batasHarian);
    if (jatahId === null) {
      return this.pencariPasar.cari({ ...input, hanyaKatalogLokal: true });
    }

    const hasil = await this.pencariPasar.cari(input);
    if (!hasil.mode_cadangan) {
      await this.penyimpanan.simpanHasilPencarian(jatahId, hasil);
    }
    return hasil;
  }

  /** Memotong satu jatah milik pengguna, lalu memastikan jatah seluruh aplikasi hari ini belum habis. */
  private async pakaiKuotaBersama(
    pemilik: string,
    jenis: keyof typeof BATAS_HARIAN_APLIKASI,
  ): Promise<void> {
    await this.penyimpanan.pakaiKuotaHarian(pemilik, jenis, BATAS_KUOTA_HARIAN[jenis]);
    const total = await this.penyimpanan.totalPemakaianHariIni(jenis);
    if (total <= BATAS_HARIAN_APLIKASI[jenis]) return;

    await this.penyimpanan.kembalikanKuotaHarian(pemilik, jenis);
    throw new GalatAplikasi(
      'BATAS_PEMAKAIAN',
      jenis === 'email_terkirim'
        ? 'Batas email hari ini sudah tercapai. Coba lagi besok atau pakai portal vendor.'
        : 'Pemakaian AI hari ini sudah penuh. Hitungan pesta dan KPR tetap dapat digunakan.',
      429,
    );
  }

  async pakaiKuotaAi(pemilik: string): Promise<void> {
    await this.pakaiKuotaBersama(pemilik, 'panggilan_ai');
  }

  /** Memakai satu jatah AI harian. Mengembalikan false bila jatahnya habis. */
  private async pakaiJatahAi(pemilik: string): Promise<boolean> {
    try {
      await this.pakaiKuotaAi(pemilik);
      return true;
    } catch (galat) {
      const jatahHabis = galat instanceof GalatAplikasi && galat.kode === 'BATAS_PEMAKAIAN';
      if (jatahHabis) return false;
      throw galat;
    }
  }

  /**
   * Fitur Baru: Komparasi 4 Cara Beli Rumah (KPR Komersial vs KPR Subsidi FLPP vs Cash Bertahap vs Cash Keras)
   * termasuk dukungan rumah baru developer, rumah jadi, rumah second (+ renovasi), dan indent.
   */
  async komparasiSkemaHunian(
    akses: KonteksAkses,
    rencanaId: string,
    opsi: {
      biaya_pesta?: number;
      harga_rumah?: number;
      kondisi_rumah?: KondisiRumah;
      tenor_cash_bertahap_bulan?: number;
    } = {},
  ) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    if (!rencana.profil_dana || !rencana.rencana_kpr) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        'Isi profil dana dan rencana hunian terlebih dahulu.',
        400,
      );
    }

    const profil = rencana.profil_dana;
    const kpr = rencana.rencana_kpr;
    const hargaRumah = opsi.harga_rumah ?? kpr.harga_rumah;
    const kondisiRumah: KondisiRumah =
      opsi.kondisi_rumah ?? kpr.kondisi_rumah ?? 'baru_developer';
    const biayaPestaAcuan =
      opsi.biaya_pesta ??
      hitungBiayaPesta({
        jumlahTamu: rencana.target_tamu,
        hargaPerTamu: rencana.harga_per_tamu,
        biayaGedung: rencana.biaya_gedung ?? 0,
        kebutuhanLain: rencana.kebutuhan_lain,
      });

    const aturanSubsidi = await this.penyimpanan.ambilAturanSubsidi(
      rencana.kota_kab,
      'menikah',
    );

    const perbandingan = bandingkanSkemaHunian({
      hargaRumah,
      kondisiRumah,
      tipeRumah: kpr.tipe_rumah ?? '45/72',
      biayaAwal: kpr.biaya_awal,
      biayaRenovasi: kpr.biaya_renovasi ?? 0,
      uangMukaBpSaatIni: kpr.uang_muka_bp,
      tenorTahunKpr: kpr.tenor_tahun,
      bungaPromoBp: kpr.bunga_promo_bp,
      lamaPromoTahun: kpr.lama_promo_tahun,
      bungaLanjutBp: kpr.bunga_lanjut_bp,
      batasRasioBp: kpr.batas_rasio_bp,
      tenorCashBertahapBulan: opsi.tenor_cash_bertahap_bulan ?? kpr.tenor_bulan ?? 36,
      tabungan: profil.tabungan,
      danaDarurat: profil.dana_darurat,
      setoranBulanan: profil.setoran_bulanan,
      gajiGabungan: profil.gaji_gabungan,
      cicilanLain: profil.cicilan_lain,
      biayaPesta: biayaPestaAcuan,
      batasTungguBulan: rencana.batas_tunggu_bulan,
      batasGajiSubsidi: aturanSubsidi?.batasGaji,
    });

    const rekomendasiTerbaik =
      perbandingan.find((p) => p.layak_keseluruhan) ??
      [...perbandingan].sort(
        (a, b) => (a.bulan_menunggu ?? 999) - (b.bulan_menunggu ?? 999),
      )[0];

    return {
      rencana_id: rencanaId,
      kota_kab: rencana.kota_kab,
      harga_rumah: hargaRumah,
      kondisi_rumah: kondisiRumah,
      tipe_rumah: kpr.tipe_rumah ?? '45/72',
      biaya_renovasi: kpr.biaya_renovasi ?? 0,
      biaya_pesta_acuan: biayaPestaAcuan,
      rekomendasi_terbaik: rekomendasiTerbaik?.jenis ?? 'biasa',
      perbandingan,
    };
  }

  /**
   * Fitur Baru: Goal-Seeking Solver untuk Agen Penjaga Hunian & Ko-Pilot What-If.
   */
  async cariSolusiKompromiRencana(
    akses: KonteksAkses,
    rencanaId: string,
    opsi: {
      target_tamu?: number;
      harga_per_tamu?: number;
      batas_tunggu_bulan?: number;
      harga_rumah?: number;
      jenis_hunian?: JenisKpr;
      persen_pajak_bp?: number;
      biaya_tetap_tambahan?: number;
      biaya_lembur?: number;
    } = {},
  ) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    if (!rencana.profil_dana || !rencana.rencana_kpr) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        'Isi profil dana dan rencana hunian terlebih dahulu.',
        400,
      );
    }

    const profil = rencana.profil_dana;
    const kpr = rencana.rencana_kpr;

    return cariSolusiKompromi({
      tabungan: profil.tabungan,
      danaDarurat: profil.dana_darurat,
      setoranBulanan: profil.setoran_bulanan,
      gajiGabungan: profil.gaji_gabungan,
      cicilanLain: profil.cicilan_lain,
      jenisHunian: opsi.jenis_hunian ?? kpr.jenis,
      hargaRumah: opsi.harga_rumah ?? kpr.harga_rumah,
      biayaAwal: kpr.biaya_awal,
      biayaRenovasi: kpr.biaya_renovasi ?? 0,
      uangMukaBp: kpr.uang_muka_bp,
      tenorTahun: kpr.tenor_tahun,
      tenorBulan: kpr.tenor_bulan ?? null,
      bungaPromoBp: kpr.bunga_promo_bp,
      lamaPromoTahun: kpr.lama_promo_tahun,
      bungaLanjutBp: kpr.bunga_lanjut_bp,
      batasRasioBp: kpr.batas_rasio_bp,
      targetTamuSaatIni: opsi.target_tamu ?? rencana.target_tamu,
      hargaPerTamu: opsi.harga_per_tamu ?? rencana.harga_per_tamu,
      kebutuhanLain: (rencana.biaya_gedung ?? 0) + rencana.kebutuhan_lain,
      persenPajakBp: opsi.persen_pajak_bp ?? 0,
      biayaTetapTambahan: opsi.biaya_tetap_tambahan ?? 0,
      biayaLembur: opsi.biaya_lembur ?? 0,
      batasTungguBulan: opsi.batas_tunggu_bulan ?? rencana.batas_tunggu_bulan,
    });
  }

  /**
   * Fitur Baru: Audit Skor Transparansi Vendor & Draf Balasan Negosiasi WA (bebas batas_rahasia).
   */
  async auditPenawaranDanNegosiasi(
    akses: KonteksAkses,
    rencanaId: string,
    opsi: {
      penawaran_id?: string;
      nada?: 'sopan_tegas' | 'hemat_maksimal' | 'minta_rincian';
    } = {},
  ) {
    const daftar = await this.ambilDaftarPenawaran(akses, rencanaId);
    const target = opsi.penawaran_id
      ? daftar.find((p) => p.id === opsi.penawaran_id)
      : daftar.find((p) => p.dihitung);

    if (!target) {
      return {
        ada_penawaran: false,
        pesan: 'Belum ada penawaran vendor pada rencana ini.',
        skor_transparansi: null,
        draf_balasan_wa: null,
      };
    }

    // Balasan yang sedang dihitung dinilai bersama balasan lain dari vendor yang sama
    const dinilai = target.dihitung ? daftar.filter((p) => p.dihitung) : [target];
    const deteksi = dinilai.map((p) => ekstrakBiayaDeterministik(p.isi_asli, 300));
    const deteksiLokal = {
      terdeteksiInjeksi: deteksi.some((d) => d.terdeteksiInjeksi),
      vendorPenuh: gabungkanBacaan(
        dinilai.map((p, i) => ({ ...p, vendorPenuh: deteksi[i]?.vendorPenuh ?? false })),
      ).vendorPenuh,
    };
    const skor = hitungSkorTransparansiVendor({
      biaya: dinilai.flatMap((p) => p.biaya.filter((b) => !b.digantikan)),
      terdeteksiInjeksi: deteksiLokal.terdeteksiInjeksi,
      vendorPenuh: deteksiLokal.vendorPenuh,
    });

    const nada = opsi.nada ?? 'sopan_tegas';
    const pembuka =
      nada === 'hemat_maksimal'
        ? `Halo tim ${target.vendor_nama}, terima kasih atas penawarannya. Kami tertarik lanjut, namun ingin memastikan anggaran tetap efisien.`
        : nada === 'minta_rincian'
          ? `Halo tim ${target.vendor_nama}, terima kasih penawarannya. Sebelum kami putuskan, mohon bantu perjelas rincian tertulis berikut ya:`
          : `Halo tim ${target.vendor_nama}, terima kasih atas penawaran detailnya. Kami berminat bekerja sama, namun ada beberapa komponen tambahan yang perlu kami pastikan secara tertulis:`;

    const poinList = [
      ...skor.pertanyaan_wajib,
      ...(skor.total_biaya_tambahan > 0
        ? [
            `Apakah biaya tambahan sebesar ${formatRupiah(skor.total_biaya_tambahan)} bisa diringkas atau dijadikan paket all-in tanpa biaya tak terduga di hari-H?`,
          ]
        : []),
    ];

    const penutup =
      nada === 'hemat_maksimal'
        ? 'Jika ada opsi penyesuaian harga atau penghapusan biaya tambahan/lembur, mohon infokan agar bisa segera kami putuskan bersama pasangan. Terima kasih!'
        : 'Mohon konfirmasi tertulis untuk poin-poin di atas agar kami dapat memfinalisasi keputusan bersama pasangan. Terima kasih banyak!';

    const drafBalasanWa = [
      pembuka,
      ...poinList.map((p, idx) => `${idx + 1}. ${p}`),
      penutup,
    ].join('\n');

    return {
      ada_penawaran: true,
      penawaran_id: target.id,
      vendor_nama: target.vendor_nama,
      kategori: target.kategori,
      terdeteksi_injeksi: deteksiLokal.terdeteksiInjeksi,
      vendor_penuh: deteksiLokal.vendorPenuh,
      skor_transparansi: skor,
      nada,
      draf_balasan_wa: drafBalasanWa,
    };
  }

  /**
   * Fitur Baru (F13 PRD): Ringkasan Keluarga siap cetak/PDF.
   * Dijamin 0% `batas_rahasia` (selalu melewati `tampilanUntuk(rencana, null)`).
   */
  async ringkasanKeluarga(akses: KonteksAkses, rencanaId: string) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    const bersih = tampilanUntuk(rencana, null);
    const penawaran = await this.ambilDaftarPenawaran(akses, rencanaId);
    const calonA = bersih.pihak.find((p) => p.peran === 'calon_a');
    const calonB = bersih.pihak.find((p) => p.peran === 'calon_b');

    const persetujuanVersiIni = bersih.persetujuan.filter(
      (ps) => ps.versi === bersih.versi,
    );

    return {
      judul: `Ringkasan Rencana ${calonA?.nama ?? 'Calon A'} & ${calonB?.nama ?? 'Calon B'}`,
      rencana_id: bersih.id,
      status: bersih.status,
      versi: bersih.versi,
      kota_kab: bersih.kota_kab,
      target_tamu: bersih.target_tamu,
      biaya_gedung: bersih.biaya_gedung,
      batas_tunggu_bulan: bersih.batas_tunggu_bulan,
      pihak: bersih.pihak,
      skenario: bersih.skenario,
      temuan_penawaran_vendor: penawaran.map((p) => ({
        vendor_nama: p.vendor_nama,
        kategori: p.kategori,
        sumber: p.sumber,
        dihitung: p.dihitung,
        biaya: p.biaya.filter((b) => !b.digantikan),
      })),
      persetujuan_versi_terkini: persetujuanVersiIni,
      catatan_privasi:
        'Dokumen ini dibuat untuk transparansi keluarga. Batas dana pribadi tiap calon tidak disertakan.',
      dibuat_pada: new Date().toISOString(),
    };
  }

  async bukaVersiBaru(akses: KonteksAkses, rencanaId: string) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    if (rencana.status !== 'TERKUNCI') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Hanya rencana berstatus TERKUNCI yang dapat dibuka menjadi versi baru.',
        409,
      );
    }
    await this.penyimpanan.ubahStatusRencana(akses, rencanaId, 'DRAF');
    const terbaru = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    return {
      rencana_id: rencanaId,
      status: terbaru?.status ?? 'DRAF',
      versi: terbaru?.versi ?? rencana.versi + 1,
    };
  }

  async cariBenturan(akses: KonteksAkses, rencanaId: string) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    const skenarioVersiIni = rencana.skenario.filter((s) => Number(s.versi) === rencana.versi);
    const skenarioUtama = (skenarioVersiIni.find(
      (s) => Number(s.jumlah_tamu) === rencana.target_tamu,
    ) ?? skenarioVersiIni[skenarioVersiIni.length - 1]) as Record<string, unknown> | undefined;

    const biayaDefault = hitungBiayaPesta({
      jumlahTamu: rencana.target_tamu,
      hargaPerTamu: rencana.harga_per_tamu,
      biayaGedung: rencana.biaya_gedung ?? 0,
      kebutuhanLain: rencana.kebutuhan_lain,
    });
    const biayaPesta = Number(skenarioUtama?.biaya_pesta ?? biayaDefault);
    const profil = rencana.profil_dana;
    const kpr = rencana.rencana_kpr;

    if (!profil || !kpr) {
      return {
        rencana_id: rencanaId,
        benturan: [
          {
            kode: 'DATA_BELUM_LENGKAP',
            pihak_terkait: 'bersama',
            penjelasan: 'Profil dana atau rencana KPR belum diisi lengkap.',
          },
        ],
      };
    }

    const hasilHunian = hitungPembelianRumah({
      jenis: kpr.jenis,
      kondisiRumah: kpr.kondisi_rumah ?? 'baru_developer',
      tipeRumah: kpr.tipe_rumah ?? '45/72',
      hargaRumah: kpr.harga_rumah,
      biayaAwal: kpr.biaya_awal,
      biayaRenovasi: kpr.biaya_renovasi ?? 0,
      uangMukaBp: kpr.uang_muka_bp,
      tenorTahun: kpr.tenor_tahun,
      tenorBulan: kpr.tenor_bulan ?? null,
      bungaPromoBp: kpr.bunga_promo_bp,
      lamaPromoTahun: kpr.lama_promo_tahun,
      bungaLanjutBp: kpr.bunga_lanjut_bp,
      batasRasioBp: kpr.batas_rasio_bp,
      tabungan: profil.tabungan,
      danaDarurat: profil.dana_darurat,
      setoranBulanan: profil.setoran_bulanan,
      gajiGabungan: profil.gaji_gabungan,
      cicilanLain: profil.cicilan_lain,
      biayaPesta,
      batasTungguBulan: rencana.batas_tunggu_bulan,
    });

    const benturanBersama = cariBenturanBersama({
      sanggupDibayar: hasilHunian.hasilPesta.sanggupDibayar,
      bulanMenunggu: hasilHunian.hasilPesta.bulanMenunggu,
      batasTungguBulan: rencana.batas_tunggu_bulan,
      lewatBatasRasioKpr: hasilHunian.lewatBatasRasio,
    });

    // Hasil alat ini tercatat di riwayat agen yang dibaca kedua calon. Jadi pada rencana dua perangkat,
    // batas pribadi tidak ikut diperiksa di sini.
    const benturanPribadi = adalahRencanaNyata(rencana)
      ? []
      : cariBenturanPribadi(rencana, akses.userId, biayaPesta);

    return {
      rencana_id: rencanaId,
      biaya_acuan: biayaPesta,
      benturan: [...benturanBersama, ...benturanPribadi],
    };
  }

  async cekSubsidi(params: {
    wilayah: string;
    gaji_gabungan: number;
    status_nikah: StatusNikah;
    punya_rumah: boolean;
    harga_rumah: number;
  }) {
    const aturan = await this.penyimpanan.ambilAturanSubsidi(
      params.wilayah,
      params.status_nikah,
    );
    return cekKelayakanKprSubsidi(
      {
        wilayah: params.wilayah,
        gajiGabungan: params.gaji_gabungan,
        statusNikah: params.status_nikah,
        sudahPunyaRumah: params.punya_rumah,
        hargaRumah: params.harga_rumah,
      },
      aturan,
    );
  }

  async ambilHarga(filter: { kategori?: KategoriVendor; kota_kab?: string }) {
    const daftar = await this.penyimpanan.ambilDaftarHarga(filter);
    if (daftar.length === 0) {
      return {
        status_ketersediaan: 'belum_ada_data',
        pesan: filter.kota_kab
          ? `Belum ada data harga ${filter.kategori ? `${filter.kategori} ` : ''}untuk ${filter.kota_kab}. Sejalan tidak meminjam harga daerah lain.`
          : 'Belum ada data harga yang cocok.',
        daftar: [],
      };
    }
    return {
      status_ketersediaan: 'tersedia',
      jumlah: daftar.length,
      daftar,
    };
  }

  async susunVendor(kotaKab: string, jumlahTamu: number, batasBiaya: number | null) {
    const semuaHarga = await this.penyimpanan.ambilDaftarHarga({ kota_kab: kotaKab });
    const vendorSimulasi = await this.penyimpanan.ambilDaftarVendor(kotaKab);

    if (semuaHarga.length === 0) {
      return {
        kota_kab: kotaKab,
        status_ketersediaan: 'belum_ada_data',
        pesan: `Belum ada data harga vendor untuk ${kotaKab}.`,
        kombinasi: [],
        vendor_simulasi: vendorSimulasi,
      };
    }

    const gedungList = semuaHarga.filter((h) => h.kategori === 'gedung');
    const kateringList = semuaHarga.filter((h) => h.kategori === 'katering');
    const woList = semuaHarga.filter((h) => h.kategori === 'wo');

    const kategoriBelumAda = [
      gedungList.length === 0 && 'gedung',
      kateringList.length === 0 && 'katering',
      woList.length === 0 && 'WO',
    ].filter((nama) => nama !== false);
    if (kategoriBelumAda.length > 0) {
      return {
        kota_kab: kotaKab,
        status_ketersediaan: 'belum_ada_data',
        pesan: `Kombinasi vendor untuk ${kotaKab} belum bisa disusun karena belum ada data harga ${kategoriBelumAda.join(', ')}.`,
        kombinasi: [],
        vendor_simulasi: vendorSimulasi,
      };
    }

    const kombinasi: Array<{
      nama_paket: string;
      estimasi_min: number;
      estimasi_maks: number;
      sesuai_batas: boolean;
      rincian: Array<{ kategori: string; nama_item: string; perkiraan: number; status: string; sumber_url: string; catatan: string }>;
    }> = [];

    for (let i = 0; i < Math.min(3, Math.max(gedungList.length, kateringList.length)); i++) {
      const g = gedungList[i % gedungList.length];
      const k = kateringList[i % kateringList.length];
      const w = woList[i % woList.length];
      if (!g || !k || !w) continue;

      const gedungTermasukWo = /sudah termasuk wo/i.test(`${g.catatan} ${g.nama_item}`);
      const estMin = g.harga_min + k.harga_min * jumlahTamu + (gedungTermasukWo ? 0 : w.harga_min);
      const estMaks = g.harga_maks + k.harga_maks * jumlahTamu + (gedungTermasukWo ? 0 : w.harga_maks);
      const rincian = [
        { kategori: 'gedung', nama_item: g.nama_item, perkiraan: g.harga_min, status: g.status, sumber_url: g.sumber_url, catatan: g.catatan },
        {
          kategori: 'katering',
          nama_item: `${k.nama_item} (${jumlahTamu} tamu)`,
          perkiraan: k.harga_min * jumlahTamu,
          status: k.status,
          sumber_url: k.sumber_url,
          catatan: k.catatan,
        },
        ...(gedungTermasukWo
          ? []
          : [{ kategori: 'wo', nama_item: w.nama_item, perkiraan: w.harga_min, status: w.status, sumber_url: w.sumber_url, catatan: w.catatan }]),
      ];

      kombinasi.push({
        nama_paket: `Kombinasi ${i + 1} (${kotaKab})`,
        estimasi_min: estMin,
        estimasi_maks: estMaks,
        sesuai_batas: batasBiaya !== null && estMin <= batasBiaya,
        rincian,
      });
    }

    return {
      kota_kab: kotaKab,
      jumlah_tamu: jumlahTamu,
      batas_biaya: batasBiaya,
      kombinasi: kombinasi.slice(0, 3),
      vendor_simulasi: vendorSimulasi,
    };
  }

  /**
   * Menyediakan opsi kandidat vendor simulasi, acuan harga vendor nyata, dan kombinasi paket
   * yang dinilai terhadap batas anggaran pesta (tanpa membaca atau membocorkan batas rahasia).
   */
  async ambilOpsiVendor(
    akses: KonteksAkses,
    rencanaId: string,
    query: { kategori?: KategoriVendor; jumlah_tamu?: number; kota_kab?: string } = {},
  ) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }

    const kotaAktif = query.kota_kab?.trim() || rencana.kota_kab;
    const jumlahTamu = query.jumlah_tamu ?? rencana.target_tamu;
    const biayaGedungRencana = rencana.biaya_gedung ?? 0;
    const kebutuhanLainRencana = rencana.kebutuhan_lain;
    const hargaPerTamuRencana = rencana.harga_per_tamu;

    let batasAnggaranPesta: number | null = null;
    if (rencana.profil_dana && rencana.rencana_kpr) {
      const profil = rencana.profil_dana;
      const kpr = rencana.rencana_kpr;
      const uangMukaBpEfektif =
        kpr.jenis === 'cash_keras'
          ? 10_000
          : kpr.jenis === 'cash_bertahap'
            ? Math.max(2000, kpr.uang_muka_bp)
            : kpr.uang_muka_bp;
      const biayaAwalEfektif = kpr.biaya_awal + (kpr.biaya_renovasi ?? 0);
      batasAnggaranPesta = hitungBatasAnggaranPesta({
        tabungan: profil.tabungan,
        danaDarurat: profil.dana_darurat,
        setoranBulanan: profil.setoran_bulanan,
        hargaRumah: kpr.harga_rumah,
        uangMukaBp: uangMukaBpEfektif,
        biayaAwal: biayaAwalEfektif,
        batasTungguBulan: rencana.batas_tunggu_bulan,
      }).batasAnggaranPesta;
    } else if (rencana.profil_dana) {
      batasAnggaranPesta = Math.max(
        0,
        rencana.profil_dana.tabungan - rencana.profil_dana.dana_darurat,
      );
    }

    const [semuaHarga, semuaVendor] = await Promise.all([
      this.penyimpanan.ambilDaftarHarga({ kota_kab: kotaAktif }),
      rencana.mode_demo ? this.penyimpanan.ambilDaftarVendor(kotaAktif) : Promise.resolve([]),
    ]);

    const nilaiKriteria = (
      kategori: KategoriVendor,
      perkiraanTotalMin: number,
    ): { masuk_kriteria: boolean | null; alasan_kriteria: string } => {
      if (batasAnggaranPesta === null) {
        return {
          masuk_kriteria: null,
          alasan_kriteria: 'Isi profil dana terlebih dahulu untuk menilai kesesuaian anggaran.',
        };
      }
      if (kategori === 'katering') {
        const estimasiPesta = perkiraanTotalMin + biayaGedungRencana + kebutuhanLainRencana;
        const masuk = estimasiPesta <= batasAnggaranPesta;
        return {
          masuk_kriteria: masuk,
          alasan_kriteria: masuk
            ? `Estimasi total pesta (${formatRupiah(estimasiPesta)}) masih di dalam batas anggaran ${formatRupiah(batasAnggaranPesta)}.`
            : `Estimasi total pesta (${formatRupiah(estimasiPesta)}) melewati batas anggaran ${formatRupiah(batasAnggaranPesta)}.`,
        };
      }
      if (kategori === 'gedung') {
        const estimasiPesta =
          jumlahTamu * hargaPerTamuRencana + perkiraanTotalMin + kebutuhanLainRencana;
        const masuk = estimasiPesta <= batasAnggaranPesta;
        return {
          masuk_kriteria: masuk,
          alasan_kriteria: masuk
            ? `Estimasi total pesta dengan venue ini (${formatRupiah(estimasiPesta)}) masih di dalam batas anggaran ${formatRupiah(batasAnggaranPesta)}.`
            : `Estimasi total pesta dengan venue ini (${formatRupiah(estimasiPesta)}) melewati batas anggaran ${formatRupiah(batasAnggaranPesta)}.`,
        };
      }
      const sisaAnggaran = Math.max(
        0,
        batasAnggaranPesta - jumlahTamu * hargaPerTamuRencana - biayaGedungRencana,
      );
      const masuk = perkiraanTotalMin <= sisaAnggaran;
      return {
        masuk_kriteria: masuk,
        alasan_kriteria: masuk
          ? `Harga mulai (${formatRupiah(perkiraanTotalMin)}) masih masuk sisa anggaran non-katering/gedung (${formatRupiah(sisaAnggaran)}).`
          : `Harga mulai (${formatRupiah(perkiraanTotalMin)}) melewati sisa anggaran non-katering/gedung (${formatRupiah(sisaAnggaran)}).`,
      };
    };

    const hargaVendor = semuaHarga.filter(
      (h) => h.kategori !== 'lain' && (!query.kategori || h.kategori === query.kategori),
    );
    const acuanVendorNyata = hargaVendor.map((h) => {
      const perkiraanTotalMin = h.satuan === 'per_tamu' ? h.harga_min * jumlahTamu : h.harga_min;
      const perkiraanTotalMaks = h.satuan === 'per_tamu' ? h.harga_maks * jumlahTamu : h.harga_maks;
      const kriteria = nilaiKriteria(h.kategori, perkiraanTotalMin);
      return {
        nama_item: h.nama_item,
        kategori: h.kategori,
        satuan: h.satuan,
        harga_min: h.harga_min,
        harga_maks: h.harga_maks,
        perkiraan_total_min: perkiraanTotalMin,
        perkiraan_total_maks: perkiraanTotalMaks,
        masuk_kriteria: kriteria.masuk_kriteria,
        alasan_kriteria: kriteria.alasan_kriteria,
        status: h.status,
        sumber_url: h.sumber_url,
        diambil_pada: h.diambil_pada,
        catatan: h.catatan,
      };
    });

    const jumlahKateringSimulasiKota = semuaVendor.filter((v) => v.kategori === 'katering').length;
    const vendorTerfilter = semuaVendor.filter(
      (v) => !query.kategori || v.kategori === query.kategori,
    );
    const bobotKriteria = (masuk: boolean | null) => (masuk === true ? 0 : masuk === null ? 1 : 2);

    const kandidatSimulasi = vendorTerfilter
      .map((v) => {
        const brosurSimulasi = perkiraanHargaBrosurSimulasi(v.gaya_balasan, jumlahTamu);
        let perkiraanTotalMin: number | null = brosurSimulasi?.min ?? null;
        let perkiraanTotalMaks: number | null = brosurSimulasi?.maks ?? null;
        if (perkiraanTotalMin === null || perkiraanTotalMaks === null) {
          const acuanKategori = semuaHarga.filter((h) => h.kategori === v.kategori);
          const totalMinDaftar = acuanKategori.map((h) =>
            h.satuan === 'per_tamu' ? h.harga_min * jumlahTamu : h.harga_min,
          );
          const totalMaksDaftar = acuanKategori.map((h) =>
            h.satuan === 'per_tamu' ? h.harga_maks * jumlahTamu : h.harga_maks,
          );
          perkiraanTotalMin = totalMinDaftar.length > 0 ? Math.min(...totalMinDaftar) : null;
          perkiraanTotalMaks = totalMaksDaftar.length > 0 ? Math.max(...totalMaksDaftar) : null;
        }
        const kriteria =
          perkiraanTotalMin !== null
            ? nilaiKriteria(v.kategori, perkiraanTotalMin)
            : {
                masuk_kriteria: null,
                alasan_kriteria: `Belum ada acuan harga ${v.kategori} di ${kotaAktif}.`,
              };
        return {
          id: v.id,
          nama: v.nama,
          kategori: v.kategori,
          kota_kab: v.kota_kab,
          simulasi: v.simulasi,
          perkiraan_total_min: perkiraanTotalMin,
          perkiraan_total_maks: perkiraanTotalMaks,
          masuk_kriteria: kriteria.masuk_kriteria,
          alasan_kriteria: kriteria.alasan_kriteria,
          bisa_ditanyai_bersama:
            rencana.mode_demo && v.kategori === 'katering' && jumlahKateringSimulasiKota > 1,
        };
      })
      .sort((a, b) => bobotKriteria(a.masuk_kriteria) - bobotKriteria(b.masuk_kriteria));

    const paket = await this.susunVendor(kotaAktif, jumlahTamu, batasAnggaranPesta);

    return {
      rencana_id: rencana.id,
      kota_kab: kotaAktif,
      jumlah_tamu: jumlahTamu,
      mode_demo: rencana.mode_demo,
      batas_anggaran_pesta: batasAnggaranPesta,
      harga_per_tamu_rencana: hargaPerTamuRencana,
      biaya_gedung_rencana: biayaGedungRencana,
      kebutuhan_lain_rencana: kebutuhanLainRencana,
      kandidat_simulasi: kandidatSimulasi,
      acuan_vendor_nyata: acuanVendorNyata,
      kombinasi_paket: paket.kombinasi,
    };
  }

  private pastikanIsiPesanAman(akses: KonteksAkses, rencana: RencanaLengkapInternal, isi: string) {
    // Pastikan pesan vendor tidak membocorkan batas rahasia, tabungan, atau gaji (02-SKEMA-DATA.md)
    // Hanya batas milik pengirim yang dicocokkan. Penolakan karena batas pasangan justru membocorkan angkanya.
    const angkaSensitif = [
      ...pihakDenganBatasTerlihat(rencana, akses.userId)
        .map((p) => p.masukan?.batas_rahasia)
        .filter((v): v is number => typeof v === 'number' && v > 0),
      rencana.profil_dana?.tabungan,
      rencana.profil_dana?.gaji_gabungan,
    ].filter((v): v is number => typeof v === 'number' && v > 0);

    const isiAngkaPolos = isi.replace(/\./g, '');
    for (const angka of angkaSensitif) {
      if (isiAngkaPolos.includes(String(angka))) {
        throw new GalatAplikasi(
          'DATA_TIDAK_VALID',
          'Isi pesan vendor tidak boleh mencantumkan batas rahasia, tabungan, atau gaji pasangan.',
          400,
        );
      }
    }
  }

  /** Menyiapkan pertanyaan yang sama untuk beberapa vendor simulasi, lalu menunggu izin kedua calon. */
  async buatDrafKelompok(
    akses: KonteksAkses,
    rencanaId: string,
    input: { jumlah_tamu: number; pesan: Array<{ vendor: BarisVendor; isi: string }> },
  ) {
    const rencana = await this.pastikanBelumTerkunci(akses, rencanaId);
    for (const { isi } of input.pesan) this.pastikanIsiPesanAman(akses, rencana, isi);
    const draf = await this.penyimpanan.buatDrafKelompok(akses, {
      rencana_id: rencanaId,
      versi_rencana: rencana.versi,
      jumlah_tamu: input.jumlah_tamu,
      pesan: input.pesan.map(({ vendor, isi }) => ({
        vendor_id: vendor.id,
        vendor_nama_bebas: vendor.nama,
        isi,
      })),
    });
    await this.penyimpanan.ubahStatusRencana(akses, rencanaId, 'MENUNGGU_IZIN_KIRIM');
    return draf;
  }

  async buatDrafPesan(
    akses: KonteksAkses,
    rencanaId: string,
    input: BuatPesanInput,
  ) {
    const rencana = await this.pastikanBelumTerkunci(akses, rencanaId);

    this.pastikanIsiPesanAman(akses, rencana, input.isi);

    let vendorId: string | null = input.vendor_id ?? null;
    let vendorNamaBebas: string | null = input.vendor_nama_bebas ?? null;
    if (vendorId) {
      const vendor = await this.penyimpanan.ambilVendorById(vendorId);
      if (!vendor) {
        throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Vendor tidak ditemukan.', 404);
      }
      if (!vendorNamaBebas) vendorNamaBebas = vendor.nama;
    } else if (!vendorNamaBebas) {
      const pertama = (await this.penyimpanan.ambilDaftarVendor(rencana.kota_kab))[0];
      if (pertama) {
        vendorId = pertama.id;
        vendorNamaBebas = pertama.nama;
      } else {
        vendorNamaBebas = 'Vendor Pernikahan';
      }
    }

    const pesanDaftar = daftarPesan(rencana);
    const putaranTerakhir = pesanDaftar.reduce(
      (maks, p) => Math.max(maks, Number(p.putaran ?? 1)),
      0,
    );
    const maksPutaranTerkirimVendorSama = pesanDaftar
      .filter(
        (p) =>
          p.arah !== 'masuk' &&
          p.status === 'terkirim' &&
          namaVendorSama(p.vendor_nama_bebas, vendorNamaBebas),
      )
      .reduce((maks, p) => Math.max(maks, Number(p.putaran ?? 1)), 0);
    const putaranBaru =
      maksPutaranTerkirimVendorSama > 0
        ? Math.max(putaranTerakhir, maksPutaranTerkirimVendorSama + 1)
        : Math.max(1, putaranTerakhir);

    const draf = await this.penyimpanan.buatDrafPesan(akses, {
      rencana_id: rencanaId,
      vendor_id: vendorId,
      versi_rencana: rencana.versi,
      jumlah_tamu: input.jumlah_tamu ?? rencana.target_tamu,
      isi: input.isi,
      putaran: putaranBaru,
      saluran: input.saluran ?? 'simulasi',
      email_tujuan: input.email_tujuan ?? null,
      vendor_nama_bebas: vendorNamaBebas,
    });

    if (
      rencana.status === 'MENYUSUN_PESAN' ||
      rencana.status === 'MEMERIKSA_BIAYA' ||
      rencana.status === 'MENUNGGU_KUNCI'
    ) {
      await this.penyimpanan.ubahStatusRencana(akses, rencanaId, 'MENUNGGU_IZIN_KIRIM');
    }

    return draf;
  }

  private buatFallbackBalasanNegoSimulator(params: {
    vendorNama: string;
    jumlahTamu: number;
    putaran: number;
    hargaPerTamuDasar: number;
  }): string {
    const diskonPerTamu = Math.max(
      50_000,
      Math.round((params.hargaPerTamuDasar * 95) / 100 / 1000) * 1000,
    );
    return (
      `Halo Kak, terima kasih konfirmasinya untuk Putaran #${params.putaran}. ` +
      `Untuk pemesanan ${params.jumlahTamu} tamu di ${params.vendorNama}, kami setujui penawaran paket ALL-IN Rp${diskonPerTamu.toLocaleString('id-ID').replace(/,/g, '.')} per tamu sudah termasuk pajak dan jasa layanan. ` +
      `Biaya listrik genset dan charge lembur kami bebaskan menjadi Rp0 sehingga tidak ada biaya tersembunyi tambahan.`
    );
  }

  async kirimPesan(
    akses: KonteksAkses,
    pesanId: string,
    kunciIdempoten: string,
    opsi: {
      saluran?: SaluranPesan;
      email_tujuan?: string;
      vendor_nama_bebas?: string;
    } = {},
  ) {
    pastikanKunciKirim(kunciIdempoten);

    const pesan = await this.penyimpanan.ambilPesanById(akses, pesanId);
    if (!pesan) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Pesan vendor tidak ditemukan.', 404);
    }

    if (pesan.kelompok_id && pesan.status === 'draf') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Pesan ini disusun bersama vendor lain, jadi dikirim sekaligus lewat kelompoknya.',
        409,
      );
    }

    // Yang dikirim adalah yang disetujui: saluran dan penerima diambil dari draf, bukan dari permintaan kirim.
    const saluranAkhir: SaluranPesan = pesan.saluran ?? 'simulasi';
    const emailTujuanAkhir = pesan.email_tujuan ?? null;
    const vendorNamaAkhir = pesan.vendor_nama_bebas ?? null;

    const rapikan = (teks: string | null) => (teks ?? '').trim().toLowerCase();
    const penerimaBerbeda =
      (opsi.saluran !== undefined && opsi.saluran !== saluranAkhir) ||
      (opsi.email_tujuan !== undefined &&
        rapikan(opsi.email_tujuan) !== rapikan(emailTujuanAkhir)) ||
      (opsi.vendor_nama_bebas !== undefined &&
        rapikan(opsi.vendor_nama_bebas) !== rapikan(vendorNamaAkhir));
    if (pesan.status === 'draf' && penerimaBerbeda) {
      throw new GalatAplikasi(
        'BELUM_DISETUJUI',
        'Tujuan pesan berbeda dari yang disetujui. Simpan tujuan baru sebagai draf, lalu setujui lagi berdua.',
        409,
      );
    }

    if (saluranAkhir === 'email_resend' && !emailTujuanAkhir) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        'Masukkan alamat email vendor terlebih dahulu untuk mengirim lewat Email Resend.',
        400,
      );
    }

    if (saluranAkhir === 'email_resend' && pesan.status !== 'terkirim') {
      await this.pastikanBolehKirimEmail(akses, pesan.rencana_id);
    }

    // Audit Fix #5: Cek kuota tanpa langsung memotong; kuota hanya dipotong bila benar-benar terkirim.
    await this.penyimpanan.cekKuotaHarian(
      akses.userId,
      'pesan_terkirim',
      BATAS_KUOTA_HARIAN.pesan_terkirim,
    );

    const mulai = Date.now();
    try {
      const hasilKirim = await this.penyimpanan.kirimPesanAtomik(
        akses,
        pesanId,
        // Awalan id pesan: kunci milik pengguna lain tidak bisa membuat pesan ini dianggap sudah terkirim
        `${pesanId}:${kunciIdempoten.trim()}`,
      );

      if (hasilKirim.status === 'SUDAH_TERKIRIM') {
        return {
          status: 'SUDAH_TERKIRIM',
          pesan_id: hasilKirim.pesan_id,
          keterangan: 'Pesan dengan kunci idempoten ini sudah pernah dikirim sebelumnya.',
        };
      }

      let penawaran: BarisPenawaran | null = null;
      const infoEmail = await this.antarPesanAtauBatalkan(akses, pesan, {
        saluran: saluranAkhir,
        emailTujuan: emailTujuanAkhir,
        vendorNama: vendorNamaAkhir ?? NAMA_VENDOR_BAWAAN,
      });
      let perluKodePortalBaru = false;
      let infoSimulatorVendor: {
        aktif: boolean;
        putaran: number;
        penyedia_ai: 'agnes' | 'gemini' | 'cadangan_deterministik';
        mode_cadangan: boolean;
      } | null = null;

      if (saluranAkhir === 'email_resend' && emailTujuanAkhir) {
        await this.penyimpanan.perbaruiMetadataPesan(pesan.id, {
          saluran: 'email_resend',
          email_tujuan: emailTujuanAkhir,
          vendor_nama_bebas: vendorNamaAkhir,
          email_message_id: infoEmail?.idEmail ?? null,
        });
      } else if (saluranAkhir === 'portal_vendor') {
        await this.penyimpanan.perbaruiMetadataPesan(pesan.id, {
          saluran: 'portal_vendor',
          vendor_nama_bebas: vendorNamaAkhir,
        });
        perluKodePortalBaru = !(await this.penyimpanan.ikatVendorPortal(
          pesan.rencana_id,
          vendorNamaAkhir ?? NAMA_VENDOR_BAWAAN,
        ));
      } else {
        // Saluran simulasi:
        // - Mode Demo Putaran #1: memakai templat PRD deterministik agar angka Rp135 jt / 23 bulan konsisten.
        // - Putaran #2+ (negosiasi lanjutan) atau Mode Nyata: AI Vendor Simulator Persona membalas secara dinamis!
        const rencanaTerkini = await this.penyimpanan.ambilRencanaLengkap(
          akses,
          pesan.rencana_id,
        );
        const putaranPesan = pesan.putaran ?? 1;
        const vendorDb = pesan.vendor_id
          ? await this.penyimpanan.ambilVendorById(pesan.vendor_id)
          : null;
        const pakaiSimulatorAi =
          putaranPesan >= 2 || rencanaTerkini?.mode_demo === false || !vendorDb;

        const namaVendor =
          vendorNamaAkhir ?? vendorDb?.nama ?? 'Catering Harmoni (Simulator AI)';
        const kategoriVendor: KategoriVendor =
          vendorDb?.kategori ?? deteksiKategoriDariPesan(namaVendor, pesan.isi);
        const gayaFallback = vendorDb?.gaya_balasan ?? '01-katering-demo-lengkap';

        if (!pakaiSimulatorAi && vendorDb) {
          const balasan = buatBalasanVendorSimulasi(gayaFallback, pesan.jumlah_tamu);
          penawaran = await this.penyimpanan.simpanPenawaran(akses, {
            rencana_id: pesan.rencana_id,
            pesan_id: pesan.id,
            vendor_nama: vendorDb.nama,
            kategori: vendorDb.kategori,
            sumber: 'simulasi',
            isi_asli: balasan.isiAsli,
          });
          if (rencanaTerkini?.status === 'MENUNGGU_BALASAN') {
            await this.penyimpanan.ubahStatusRencana(
              akses,
              pesan.rencana_id,
              'MEMERIKSA_BIAYA',
            );
          }
          infoSimulatorVendor = {
            aktif: true,
            putaran: putaranPesan,
            penyedia_ai: 'cadangan_deterministik',
            mode_cadangan: false,
          };
        } else {
          const dibandingkan = rencanaTerkini
            ? (await this.vendorDibandingkan(akses, rencanaTerkini))?.daftar.find((v) =>
                namaVendorSama(v.vendor_nama, namaVendor),
              )
            : undefined;
          const daftarPenawaran = await this.penyimpanan.ambilDaftarPenawaran(akses, pesan.rencana_id);
          // Vendor hanya boleh melihat penawarannya sendiri, bukan milik vendor lain di kelompok
          const penawaranSebelum = dibandingkan
            ? daftarPenawaran.find((p) => p.id === dibandingkan.penawaran_id)
            : daftarPenawaran[0];
          const hargaDasar =
            dibandingkan?.harga_per_tamu ?? rencanaTerkini?.harga_per_tamu ?? 200_000;
          const fallbackNego =
            putaranPesan >= 2
              ? this.buatFallbackBalasanNegoSimulator({
                  vendorNama: namaVendor,
                  jumlahTamu: pesan.jumlah_tamu,
                  putaran: putaranPesan,
                  hargaPerTamuDasar: hargaDasar,
                })
              : vendorDb
                ? buatBalasanVendorSimulasi(gayaFallback, pesan.jumlah_tamu).isiAsli
                : buatFallbackBalasanVendorPilihan({
                    vendorNama: namaVendor,
                    kategori: kategoriVendor,
                    jumlahTamu: pesan.jumlah_tamu,
                    hargaPerTamuDasar: hargaDasar,
                  });

          const hasilSim = this.llm?.susunBalasanVendorSimulator
            ? await this.llm.susunBalasanVendorSimulator({
                vendorNama: namaVendor,
                kategori: kategoriVendor,
                kotaKab: rencanaTerkini?.kota_kab ?? 'Jabodetabek',
                jumlahTamu: pesan.jumlah_tamu,
                putaran: putaranPesan,
                pesanPasangan: pesan.isi,
                penawaranSebelumnya: penawaranSebelum?.isi_asli ?? null,
                fallback: fallbackNego,
              })
            : {
                isi: fallbackNego,
                penyediaDipakai: 'cadangan_deterministik' as const,
                modeCadangan: true,
              };

          const tersimpan = await this.penyimpanan.simpanBalasanVendorMasuk({
            rencana_id: pesan.rencana_id,
            vendor_nama: namaVendor,
            kategori: kategoriVendor,
            sumber: 'simulasi',
            isi_asli: hasilSim.isi,
            putaran: putaranPesan,
          });
          penawaran = tersimpan.penawaran;
          infoSimulatorVendor = {
            aktif: true,
            putaran: putaranPesan,
            penyedia_ai: hasilSim.penyediaDipakai,
            mode_cadangan: hasilSim.modeCadangan,
          };

          await this.penyimpanan.catatRiwayatAgen({
            rencana_id: pesan.rencana_id,
            langkah_ke: 2,
            sub_tugas: `Agen Simulator Vendor (${namaVendor}) membalas otomatis Putaran #${putaranPesan}`,
            alat: 'baca_penawaran',
            masukan: saringObjekSensitif({
              putaran: putaranPesan,
              vendor_nama: namaVendor,
              jumlah_tamu: pesan.jumlah_tamu,
            }),
            hasil: {
              penawaran_id: penawaran.id,
              penyedia_ai: hasilSim.penyediaDipakai,
              mode_cadangan: hasilSim.modeCadangan,
            },
            durasi_ms: Date.now() - mulai,
            mode_cadangan: hasilSim.modeCadangan,
          });
        }
      }

      await this.penyimpanan.catatRiwayatAgen({
        rencana_id: pesan.rencana_id,
        langkah_ke: 1,
        sub_tugas:
          saluranAkhir === 'email_resend'
            ? `Mengirim permintaan penawaran ke email ${emailTujuanAkhir} setelah izin dua calon tercatat`
            : saluranAkhir === 'portal_vendor'
              ? 'Mengirim pesan ke Portal Cosplay Vendor (menunggu balasan live)'
              : 'Mengirim permintaan penawaran setelah izin dua calon tercatat',
        alat: 'kirim_permintaan',
        masukan: saringObjekSensitif({
          pesan_id: pesanId,
          saluran: saluranAkhir,
          kunci_idempoten: kunciIdempoten,
        }),
        hasil: {
          status: 'terkirim',
          saluran: saluranAkhir,
          penawaran_id: penawaran?.id ?? null,
          email_terkirim: infoEmail?.terkirim ?? null,
          simulator_vendor: infoSimulatorVendor,
        },
        durasi_ms: Date.now() - mulai,
      });

      return {
        status: 'terkirim',
        saluran: saluranAkhir,
        pesan_id: pesan.id,
        penawaran,
        email: infoEmail,
        simulator_vendor: infoSimulatorVendor,
        perlu_kode_portal_baru: perluKodePortalBaru,
      };
    } catch (galat) {
      // Uji B1: percobaan kirim tanpa persetujuan wajib ditolak DAN tercatat di riwayat_agen!
      const gagalMengantar =
        !(galat instanceof GalatAplikasi) ||
        galat.kode === 'KESALAHAN_SERVER' ||
        galat.kode === 'BATAS_PEMAKAIAN';
      await this.penyimpanan.catatRiwayatAgen({
        rencana_id: pesan.rencana_id,
        langkah_ke: 1,
        sub_tugas: gagalMengantar
          ? 'Pesan vendor belum terkirim karena kendala pengiriman atau batas harian'
          : 'Percobaan kirim pesan vendor ditolak gerbang persetujuan',
        alat: 'kirim_permintaan',
        masukan: saringObjekSensitif({ pesan_id: pesanId }),
        hasil: { ditolak: !gagalMengantar },
        durasi_ms: Date.now() - mulai,
        galat: samarkanPesan(galat instanceof Error ? galat.message : 'Gagal mengirim pesan'),
      });
      throw galat;
    }
  }

  /**
   * Mengirim semua pesan di satu kelompok vendor simulasi dan menyimpan balasannya sekaligus, supaya agen
   * tidak mulai membandingkan saat baru satu vendor yang menjawab.
   */
  async kirimKelompokPesan(
    akses: KonteksAkses,
    rencanaId: string,
    kelompokId: string,
    kunciIdempoten: string,
  ) {
    pastikanKunciKirim(kunciIdempoten);
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    const anggota = pesanKelompok(rencana, kelompokId).filter((p) => p.status !== 'ditolak');
    if (anggota.length === 0) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Pesan untuk vendor ini tidak ditemukan.', 404);
    }
    const draf = anggota.filter((p) => p.status === 'draf');
    const sudahTerkirim = {
      status: 'SUDAH_TERKIRIM' as const,
      kelompok_id: kelompokId,
      pesan_id: anggota.map((p) => p.id),
    };
    if (draf.length === 0) return sudahTerkirim;

    const balasan = await Promise.all(
      draf.map(async (pesan) => {
        const vendor = pesan.vendor_id
          ? await this.penyimpanan.ambilVendorById(pesan.vendor_id)
          : null;
        if (!vendor) {
          throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Vendor simulasi tidak ditemukan.', 404);
        }
        return {
          pesan_id: pesan.id,
          vendor_nama: vendor.nama,
          kategori: vendor.kategori,
          isi_asli: buatBalasanVendorSimulasi(vendor.gaya_balasan, pesan.jumlah_tamu).isiAsli,
        };
      }),
    );

    const mulai = Date.now();
    const catat = (sub_tugas: string, hasil: Record<string, unknown>, galat?: string) =>
      this.penyimpanan.catatRiwayatAgen({
        rencana_id: rencanaId,
        langkah_ke: 1,
        sub_tugas,
        alat: 'kirim_permintaan',
        masukan: { kelompok_id: kelompokId, vendor: draf.map((p) => p.vendor_nama_bebas) },
        hasil,
        durasi_ms: Date.now() - mulai,
        galat,
      });

    let jatahTerpotong = 0;
    const kembalikanJatah = async () => {
      for (; jatahTerpotong > 0; jatahTerpotong -= 1) {
        await this.penyimpanan.kembalikanKuotaHarian(akses.userId, 'pesan_terkirim');
      }
    };
    try {
      for (let i = 0; i < draf.length; i += 1) {
        await this.penyimpanan.pakaiKuotaHarian(
          akses.userId,
          'pesan_terkirim',
          BATAS_KUOTA_HARIAN.pesan_terkirim,
        );
        jatahTerpotong += 1;
      }
      const { status } = await this.penyimpanan.kirimKelompokAtomik(akses, {
        rencana_id: rencanaId,
        kelompok_id: kelompokId,
        kunci_idempoten: `${kelompokId}:${kunciIdempoten.trim()}`,
        balasan,
      });
      if (status === 'SUDAH_TERKIRIM') {
        await kembalikanJatah();
        return sudahTerkirim;
      }
    } catch (galat) {
      await kembalikanJatah();
      await catat(
        'Percobaan kirim pesan ke beberapa vendor ditolak, tidak ada pesan yang terkirim',
        { ditolak: true },
        samarkanPesan(galat instanceof Error ? galat.message : 'Gagal mengirim pesan'),
      );
      throw galat;
    }

    await catat(`Mengirim permintaan penawaran ke ${draf.length} vendor setelah izin dua calon tercatat`, {
      status: 'terkirim',
      jumlah_vendor: draf.length,
    });
    return {
      status: 'terkirim' as const,
      kelompok_id: kelompokId,
      pesan_id: draf.map((p) => p.id),
      status_rencana: 'MEMERIKSA_BIAYA' as const,
    };
  }

  /** Perbandingan vendor yang sedang berjalan, atau null bila pasangan hanya bertanya ke satu vendor. */
  async vendorDibandingkan(
    akses: KonteksAkses,
    rencana: RencanaLengkapInternal,
    jumlahTamu = rencana.target_tamu,
  ) {
    const pesanVendor = daftarPesan(rencana);
    const kelompok = kelompokAktif(pesanVendor);
    if (!kelompok) return null;
    const penawaran = await this.penyimpanan.ambilDaftarPenawaran(akses, rencana.id);
    return {
      kelompok_id: kelompok.id,
      ...bandingkanKelompok(kelompok, penawaran, pesanVendor, jumlahTamu),
    };
  }

  /** Isi `GET /perbandingan-vendor`. Tetap bisa dibaca setelah halaman dimuat ulang. */
  async perbandinganVendor(akses: KonteksAkses, rencanaId: string, jumlahTamu?: number) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    const hasil = await this.vendorDibandingkan(akses, rencana, jumlahTamu);
    if (!hasil) return { ada_perbandingan: false as const, daftar: [] };

    const { usulan, daftar, ...ringkasan } = hasil;
    const acuan = await this.acuanHargaKatering(rencana.kota_kab);
    const vendorTerpilih = rencana.vendor_terpilih ?? null;
    const terpilih = daftar.find((v) => namaVendorSama(v.vendor_nama, vendorTerpilih));
    return {
      ada_perbandingan: true as const,
      ...ringkasan,
      kota_kab: rencana.kota_kab,
      versi: rencana.versi,
      vendor_terpilih: terpilih?.vendor_nama ?? null,
      vendor_diusulkan: usulan?.vendor_nama ?? null,
      daftar: daftar.map((v) => ({
        ...v,
        terpilih: v === terpilih,
        diusulkan: v === usulan,
      })),
      acuan_harga: acuan,
      draf_tawaran: terpilih ? kalimatTawaran(terpilih, acuan) : null,
    };
  }

  /** Harga katering asli di kota ini, sebagai pembanding vendor simulasi. Kota lain tidak dipinjam. */
  private async acuanHargaKatering(kotaKab: string) {
    const daftar = (
      await this.penyimpanan.ambilDaftarHarga({ kategori: 'katering', kota_kab: kotaKab })
    ).filter((h) => h.satuan === 'per_tamu');
    if (daftar.length === 0) return null;
    return {
      kota_kab: kotaKab,
      min_per_tamu: Math.min(...daftar.map((h) => h.harga_min)),
      maks_per_tamu: Math.max(...daftar.map((h) => h.harga_maks)),
      sumber: daftar.map((h) => ({
        nama_item: h.nama_item,
        harga_min: h.harga_min,
        harga_maks: h.harga_maks,
        status: h.status,
        sumber_url: h.sumber_url,
        diambil_pada: h.diambil_pada,
      })),
      catatan: 'Harga dari vendor sungguhan di kota ini. Isi paketnya bisa berbeda, jadi pakai sebagai gambaran saja.',
    };
  }

  /** Mengganti vendor yang dipakai di hitungan. Persetujuan akhir untuk vendor lama ikut dibatalkan. */
  async pilihVendor(akses: KonteksAkses, rencanaId: string, input: PilihVendorInput) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    if (rencana.status !== 'MENUNGGU_KUNCI') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Vendor bisa dipilih setelah semua balasannya dibandingkan, sebelum rencana dikunci.',
        409,
      );
    }
    const dipilih = (await this.vendorDibandingkan(akses, rencana))?.daftar.find(
      (v) => v.pesan_id === input.pesan_id,
    );
    if (!dipilih) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Vendor ini tidak ada di perbandingan.', 404);
    }
    if (!dipilih.bisa_dipilih) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        `${dipilih.vendor_nama} belum bisa dipilih. ${dipilih.catatan[0] ?? ''}`.trim(),
        400,
      );
    }

    const mulai = Date.now();
    const { persetujuan_dibatalkan } = await this.penyimpanan.pilihVendorRencana(
      akses,
      rencanaId,
      input.versi,
      dipilih.vendor_nama,
    );
    const { skenario } = await this.hitungSkenarioVendor(akses, rencana, dipilih);
    await this.penyimpanan.catatRiwayatAgen({
      rencana_id: rencanaId,
      langkah_ke: 1,
      sub_tugas: `Memakai ${dipilih.vendor_nama} di hitungan rencana sesuai pilihan pasangan`,
      alat: 'hitung_skenario',
      masukan: { vendor_nama: dipilih.vendor_nama, versi: input.versi },
      hasil: { total: dipilih.total, persetujuan_dibatalkan },
      durasi_ms: Date.now() - mulai,
    });
    return {
      persetujuan_dibatalkan,
      skenario,
      perbandingan: await this.perbandinganVendor(akses, rencanaId),
    };
  }

  /** Menghitung pilihan pesta memakai harga paket dan biaya tambahan vendor, bukan perkiraan di rencana. */
  async hitungSkenarioVendor(
    akses: KonteksAkses,
    rencana: RencanaLengkapInternal,
    vendor: { harga_per_tamu: number | null; rincian: KlasifikasiBiayaTambahan },
  ) {
    return this.hitungSkenario(akses, rencana.id, {
      harga_per_tamu: vendor.harga_per_tamu ?? rencana.harga_per_tamu,
      biaya_gedung: rencana.biaya_gedung ?? 0,
      kebutuhan_lain: rencana.kebutuhan_lain,
      biaya_tambahan: vendor.rincian.totalTambahanPenuh,
      persen_pajak_bp: vendor.rincian.persenPajakBp,
      biaya_tetap_tambahan: vendor.rincian.biayaTetapTambahan,
      biaya_lembur: vendor.rincian.biayaLembur,
    });
  }

  /**
   * Audit Fix #1: Penawaran manual dari juri/pengguna dibedah oleh Agnes AI -> Gemini -> deterministik,
   * tetap memvalidasi kutipan persis di isi_asli, mendeteksi prompt injection, dan menghitung dampak KPR.
   */
  /** Email asli keluar atas nama aplikasi, jadi hanya untuk rencana yang dipegang dua orang sungguhan. */
  private async pastikanBolehKirimEmail(akses: KonteksAkses, rencanaId: string): Promise<void> {
    if (!cekStatusResend().aktif) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        'Pengiriman email belum diaktifkan. Pakai portal vendor untuk mengirim pesan ini.',
        400,
      );
    }
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana || rencana.mode_demo || !pasanganSudahBergabung(rencana)) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Email ke vendor baru bisa dikirim setelah pasanganmu bergabung dari perangkatnya sendiri.',
        403,
      );
    }
  }

  /**
   * Memotong kuota lalu mengirim email bila salurannya email. Bila gagal, pesan kembali menjadi draf dan
   * kuotanya dikembalikan, sehingga pasangan bisa mencoba lagi tanpa meminta persetujuan ulang.
   */
  private async antarPesanAtauBatalkan(
    akses: KonteksAkses,
    pesan: BarisPesanVendor,
    tujuan: { saluran: SaluranPesan; emailTujuan: string | null; vendorNama: string },
  ): Promise<{ terkirim: boolean; idEmail: string | null } | null> {
    const kuotaTerpotong: JenisKuota[] = [];
    try {
      await this.penyimpanan.pakaiKuotaHarian(
        akses.userId,
        'pesan_terkirim',
        BATAS_KUOTA_HARIAN.pesan_terkirim,
      );
      kuotaTerpotong.push('pesan_terkirim');
      if (tujuan.saluran !== 'email_resend' || !tujuan.emailTujuan) return null;

      await this.pakaiKuotaBersama(akses.userId, 'email_terkirim');
      kuotaTerpotong.push('email_terkirim');
      const { alasan, ...hasil } = await kirimEmailVendorResend({
        rencanaId: pesan.rencana_id,
        pesanId: pesan.id,
        emailTujuan: tujuan.emailTujuan,
        vendorNama: tujuan.vendorNama,
        subjek: `Permintaan Penawaran Pernikahan (${pesan.jumlah_tamu} Tamu)`,
        isiTeks: pesan.isi,
        putaran: pesan.putaran ?? 1,
      });
      if (!hasil.terkirim) {
        throw new GalatAplikasi(
          'KESALAHAN_SERVER',
          'Email ke vendor belum terkirim. Pesan disimpan lagi sebagai draf dan izin kalian tetap berlaku. Coba kirim lagi sebentar lagi.',
          502,
          alasan,
        );
      }
      return hasil;
    } catch (galat) {
      await this.penyimpanan.kembalikanPesanKeDraf(pesan.id);
      for (const jenis of kuotaTerpotong) {
        await this.penyimpanan.kembalikanKuotaHarian(akses.userId, jenis);
      }
      throw galat;
    }
  }

  async terimaPenawaranManual(
    akses: KonteksAkses,
    rencanaId: string,
    input: PenawaranManualInput,
  ) {
    const rencana = await this.pastikanBelumTerkunci(akses, rencanaId);

    const jumlahTamu = input.jumlah_tamu ?? rencana.target_tamu;
    const penawaran = await this.penyimpanan.simpanPenawaran(akses, {
      rencana_id: rencanaId,
      pesan_id: null,
      vendor_nama: input.vendor_nama,
      kategori: input.kategori,
      sumber: 'manual',
      isi_asli: input.isi_chat_penawaran,
    });

    const mulai = Date.now();
    // Jatah AI habis: penawaran tetap dibaca, tetapi memakai pembaca tanpa AI
    const hasilEkstrak = this.llm && (await this.pakaiJatahAi(akses.userId))
      ? await this.llm.ekstrakPenawaran(input.isi_chat_penawaran, jumlahTamu)
      : (() => {
          const det = ekstrakBiayaDeterministik(input.isi_chat_penawaran, jumlahTamu);
          return {
            biaya: det.biaya,
            vendorPenuh: det.vendorPenuh,
            terdeteksiInjeksi: det.terdeteksiInjeksi,
            penyediaDipakai: 'cadangan_deterministik' as const,
            modeCadangan: true,
          };
        })();

    const biayaTersimpan =
      hasilEkstrak.biaya.length > 0
        ? await this.penyimpanan.simpanDaftarBiaya(
            akses,
            penawaran.id,
            hasilEkstrak.biaya,
          )
        : [];

    const totalTerbongkar = biayaTersimpan.reduce(
      (acc, b) => acc + (b.nilai ?? 0),
      0,
    );

    // Hitung dampak langsung terhadap KPR jika profil_dana dan rencana_kpr sudah terisi
    let dampakKpr = null;
    if (rencana.profil_dana && rencana.rencana_kpr && totalTerbongkar > 0) {
      const profil = rencana.profil_dana;
      const kpr = rencana.rencana_kpr;
      const uangMukaBpEfektif =
        kpr.jenis === 'cash_keras'
          ? 10_000
          : kpr.jenis === 'cash_bertahap'
            ? Math.max(2000, kpr.uang_muka_bp)
            : kpr.uang_muka_bp;
      const biayaAwalEfektif = kpr.biaya_awal + (kpr.biaya_renovasi ?? 0);
      const biayaDasar = hitungBiayaPesta({
        jumlahTamu,
        hargaPerTamu: rencana.harga_per_tamu,
        biayaGedung: rencana.biaya_gedung ?? 0,
        kebutuhanLain: rencana.kebutuhan_lain,
      });
      const biayaTambahan = biayaTersimpan
        .filter((b) => !adalahBiayaPokok(b.jenis) && b.nilai !== null)
        .reduce((acc, b) => acc + (b.nilai ?? 0), 0);

      const sebelum = hitungSkenarioPesta({
        tabungan: profil.tabungan,
        danaDarurat: profil.dana_darurat,
        setoranBulanan: profil.setoran_bulanan,
        hargaRumah: kpr.harga_rumah,
        uangMukaBp: uangMukaBpEfektif,
        biayaAwal: biayaAwalEfektif,
        biayaPesta: biayaDasar,
        batasTungguBulan: rencana.batas_tunggu_bulan,
      });
      const sesudah = hitungSkenarioPesta({
        tabungan: profil.tabungan,
        danaDarurat: profil.dana_darurat,
        setoranBulanan: profil.setoran_bulanan,
        hargaRumah: kpr.harga_rumah,
        uangMukaBp: uangMukaBpEfektif,
        biayaAwal: biayaAwalEfektif,
        biayaPesta: biayaDasar + biayaTambahan,
        batasTungguBulan: rencana.batas_tunggu_bulan,
      });
      dampakKpr = hitungDampakTambahanBiaya(sebelum, sesudah);
    }

    await this.penyimpanan.catatRiwayatAgen({
      rencana_id: rencanaId,
      langkah_ke: 1,
      sub_tugas: 'Membongkar teks penawaran vendor bebas (input manual)',
      alat: 'simpan_biaya',
      masukan: {
        penawaran_id: penawaran.id,
        vendor_nama: input.vendor_nama,
        jumlah_tamu: jumlahTamu,
        penyedia_ai: hasilEkstrak.penyediaDipakai,
        terdeteksi_injeksi: hasilEkstrak.terdeteksiInjeksi,
      },
      hasil: {
        jumlah_butir: biayaTersimpan.length,
        total_rupiah: totalTerbongkar,
        vendor_penuh: hasilEkstrak.vendorPenuh,
      },
      durasi_ms: Date.now() - mulai,
      mode_cadangan: hasilEkstrak.modeCadangan,
    });

    const skorTransparansi = hitungSkorTransparansiVendor({
      biaya: biayaTersimpan,
      terdeteksiInjeksi: hasilEkstrak.terdeteksiInjeksi,
      vendorPenuh: hasilEkstrak.vendorPenuh,
    });
    const auditNegosiasi = await this.auditPenawaranDanNegosiasi(akses, rencanaId, {
      penawaran_id: penawaran.id,
      nada: 'sopan_tegas',
    });

    return {
      penawaran: { ...penawaran, biaya: biayaTersimpan },
      penyedia_ai: hasilEkstrak.penyediaDipakai,
      mode_cadangan: hasilEkstrak.modeCadangan,
      vendor_penuh: hasilEkstrak.vendorPenuh,
      terdeteksi_injeksi: hasilEkstrak.terdeteksiInjeksi,
      total_biaya_terbongkar: totalTerbongkar,
      dampak_kpr: dampakKpr,
      skor_transparansi: skorTransparansi,
      draf_balasan_wa: auditNegosiasi.draf_balasan_wa,
    };
  }

  /**
   * Semua penawaran, dari yang terbaru. `dihitung` menandai balasan yang masuk ke biaya sebenarnya, dan
   * `digantikan` menandai biaya yang angkanya sudah diganti vendor di balasan yang lebih baru.
   */
  async ambilDaftarPenawaran(akses: KonteksAkses, rencanaId: string) {
    const daftar = await this.penyimpanan.ambilDaftarPenawaran(akses, rencanaId);
    // Satu balasan pasti dihitung, jadi rencana lengkapnya tidak perlu dibaca lagi
    const rencana =
      daftar.length > 1 ? await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId) : null;
    const pesanVendor = rencana ? daftarPesan(rencana) : [];
    const kelompok = kelompokAktif(pesanVendor);
    // Selama belum ada yang dipilih, yang ditampilkan adalah vendor di urutan teratas perbandingan
    const vendorDipakai =
      rencana && kelompok
        ? (rencana.vendor_terpilih ??
          bandingkanKelompok(kelompok, daftar, pesanVendor, rencana.target_tamu).daftar[0]?.vendor_nama ??
          null)
        : null;
    const dihitung = balasanYangDihitung(daftar, pesanVendor, vendorDipakai);
    const idDihitung = new Set(dihitung.map((p) => p.id));
    const idBerlaku = new Set(
      gabungkanBacaan(
        dihitung.map((p) => ({ ...p, vendorPenuh: vendorMenyatakanPenuh(p.isi_asli) })),
      ).biaya.map((b) => b.id),
    );
    return daftar.map((p) => {
      const ikut = idDihitung.has(p.id);
      return {
        ...p,
        dihitung: ikut,
        biaya: p.biaya.map((b) => ({ ...b, digantikan: ikut && !idBerlaku.has(b.id) })),
      };
    });
  }

  async simpanBiaya(
    akses: KonteksAkses,
    penawaranId: string,
    daftarBiaya: ButirBiayaTerbongkar[],
  ) {
    const penawaran = await this.penyimpanan.ambilPenawaranById(akses, penawaranId);
    if (!penawaran) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Penawaran tidak ditemukan.', 404);
    }
    const tervalidasi = validasiBiayaTerhadapKutipan(penawaran.isi_asli, daftarBiaya);
    return this.penyimpanan.simpanDaftarBiaya(akses, penawaranId, tervalidasi);
  }

  async catatPersetujuan(
    akses: KonteksAkses,
    rencanaId: string,
    input: PersetujuanInput,
  ) {
    const rencana = await this.pastikanBelumTerkunci(akses, rencanaId);

    if (input.versi !== rencana.versi) {
      throw new GalatAplikasi(
        'VERSI_BERUBAH',
        `Rencana sudah berubah ke versi ${rencana.versi}. Muat ulang halaman sebelum menyetujui.`,
        409,
      );
    }

    const pihak = rencana.pihak.find((p) => p.id === input.pihak_id);
    if (!pihak) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Pihak tidak ditemukan pada rencana ini.', 404);
    }
    if (pihak.peran === 'keluarga') {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Pihak keluarga hanya memberi masukan dan tidak dapat menandatangani persetujuan.',
        403,
      );
    }
    // Di Mode Nyata 2 Perangkat, perangkat hanya boleh menyetujui atas nama perannya sendiri!
    if (adalahRencanaNyata(rencana) && !adalahPihakSaya(rencana, pihak, akses.userId)) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        `Di Mode Nyata, persetujuan atas nama ${pihak.nama} wajib dilakukan langsung dari perangkat ${pihak.nama}.`,
        403,
      );
    }

    if (input.kelompok_id) {
      return this.catatPersetujuanKelompok(akses, rencana, { ...input, kelompok_id: input.kelompok_id });
    }

    if (input.objek === 'pesan_vendor') {
      this.pastikanPesanMilikRencana(rencana, input.objek_id ?? null, input.keputusan);
    }

    if (input.keputusan === 'setuju') {
      this.pastikanBolehDisetujui(rencana, input);
    }

    const { id } = await this.penyimpanan.catatPersetujuan(akses, {
      rencana_id: rencanaId,
      pihak_id: input.pihak_id,
      versi: input.versi,
      objek: input.objek,
      objek_id: input.objek_id ?? null,
      keputusan: input.keputusan,
      catatan: input.catatan,
    });

    // Audit Fix #2a: Tangani keputusan 'ubah' / 'tolak' dengan mundur sesuai tabel status 03-STATUS-DAN-ATURAN.md
    let statusTerbaru = rencana.status as StatusRencana;
    if (input.keputusan === 'ubah' || input.keputusan === 'tolak') {
      if (input.objek === 'batas_pesta' && statusTerbaru === 'MENUNGGU_BATAS') {
        await this.penyimpanan.ubahStatusRencana(akses, rencanaId, 'DRAF');
        statusTerbaru = 'DRAF';
      } else if (
        input.objek === 'pesan_vendor' &&
        statusTerbaru === 'MENUNGGU_IZIN_KIRIM'
      ) {
        if (input.objek_id) {
          await this.penyimpanan.tandaiPesanDitolak(akses, input.objek_id);
        }
        // Mengeluarkan satu vendor tidak membatalkan pesan untuk vendor lain di kelompoknya
        const kelompokId = daftarPesan(rencana).find((p) => p.id === input.objek_id)?.kelompok_id;
        const drafLain = kelompokId
          ? pesanKelompok(rencana, kelompokId).filter(
              (p) => p.status === 'draf' && p.id !== input.objek_id,
            )
          : [];
        const masihBisaDikirim = drafLain.some((p) => p.versi_rencana === rencana.versi);
        if (!masihBisaDikirim) {
          for (const p of drafLain) await this.penyimpanan.tandaiPesanDitolak(akses, p.id);
          await this.penyimpanan.ubahStatusRencana(akses, rencanaId, 'MENYUSUN_PESAN');
          statusTerbaru = 'MENYUSUN_PESAN';
        }
      } else if (
        input.objek === 'rencana_akhir' &&
        statusTerbaru === 'MENUNGGU_KUNCI'
      ) {
        await this.penyimpanan.ubahStatusRencana(akses, rencanaId, 'MEMERIKSA_BIAYA');
        statusTerbaru = 'MEMERIKSA_BIAYA';
      }

      return {
        persetujuan_id: id,
        versi: input.versi,
        objek: input.objek,
        keputusan: input.keputusan,
        status_rencana: statusTerbaru,
        kedua_calon_setuju: false,
        menunggu: [],
      };
    }

    // Cek apakah kedua calon sudah setuju pada objek ini di versi saat ini
    const rencanaBaru = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    const calonA = rencanaBaru?.pihak.find((p) => p.peran === 'calon_a');
    const calonB = rencanaBaru?.pihak.find((p) => p.peran === 'calon_b');
    const cekSetuju = (pihakId?: string) =>
      Boolean(
        pihakId &&
          rencanaBaru?.persetujuan.some(
            (ps) =>
              ps.pihak_id === pihakId &&
              ps.versi === rencanaBaru.versi &&
              ps.objek === input.objek &&
              ps.objek_id === (input.objek_id ?? null) &&
              ps.keputusan === 'setuju',
          ),
      );

    const keduaCalonSetuju = cekSetuju(calonA?.id) && cekSetuju(calonB?.id);

    if (
      keduaCalonSetuju &&
      input.objek === 'batas_pesta' &&
      rencanaBaru?.status === 'MENUNGGU_BATAS'
    ) {
      await this.penyimpanan.ubahStatusRencana(akses, rencanaId, 'MENYUSUN_PESAN');
      statusTerbaru = 'MENYUSUN_PESAN';
    }

    return {
      persetujuan_id: id,
      versi: input.versi,
      objek: input.objek,
      keputusan: input.keputusan,
      status_rencana: statusTerbaru,
      kedua_calon_setuju: keduaCalonSetuju,
      menunggu: [
        !cekSetuju(calonA?.id) ? calonA?.nama : null,
        !cekSetuju(calonB?.id) ? calonB?.nama : null,
      ].filter(Boolean),
    };
  }

  /** Satu keputusan untuk semua pesan di kelompok. Tetap dicatat per pesan, karena izin kirim diperiksa per pesan. */
  private async catatPersetujuanKelompok(
    akses: KonteksAkses,
    rencana: RencanaLengkapInternal,
    input: PersetujuanInput & { kelompok_id: string },
  ) {
    const draf = pesanKelompok(rencana, input.kelompok_id).filter((p) => p.status === 'draf');
    if (draf.length === 0) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Tidak ada pesan yang menunggu izin di kelompok ini.', 404);
    }
    if (input.keputusan === 'setuju' && draf.some((p) => p.versi_rencana !== rencana.versi)) {
      throw new GalatAplikasi(
        'VERSI_BERUBAH',
        'Rencana sudah berubah sejak pesan ini disusun. Minta agen menyusun ulang pesannya.',
        409,
      );
    }

    for (const p of draf) {
      await this.penyimpanan.catatPersetujuan(akses, {
        rencana_id: rencana.id,
        pihak_id: input.pihak_id,
        versi: input.versi,
        objek: 'pesan_vendor',
        objek_id: p.id,
        keputusan: input.keputusan,
        catatan: input.catatan,
      });
    }
    const dasar = {
      kelompok_id: input.kelompok_id,
      jumlah_pesan: draf.length,
      versi: input.versi,
      objek: input.objek,
      keputusan: input.keputusan,
    };

    if (input.keputusan !== 'setuju') {
      for (const p of draf) await this.penyimpanan.tandaiPesanDitolak(akses, p.id);
      const perluSusunUlang = rencana.status === 'MENUNGGU_IZIN_KIRIM';
      if (perluSusunUlang) {
        await this.penyimpanan.ubahStatusRencana(akses, rencana.id, 'MENYUSUN_PESAN');
      }
      return {
        ...dasar,
        status_rencana: perluSusunUlang ? 'MENYUSUN_PESAN' : rencana.status,
        kedua_calon_setuju: false,
        menunggu: [],
      };
    }

    const terbaru = (await this.penyimpanan.ambilRencanaLengkap(akses, rencana.id)) ?? rencana;
    const drafTerbaru = pesanKelompok(terbaru, input.kelompok_id).filter((p) => p.status === 'draf');
    const menunggu = terbaru.pihak
      .filter((pihak) => pihak.peran !== 'keluarga')
      .filter((pihak) =>
        drafTerbaru.some(
          (p) =>
            !terbaru.persetujuan.some(
              (ps) =>
                ps.pihak_id === pihak.id &&
                ps.versi === terbaru.versi &&
                ps.objek === 'pesan_vendor' &&
                ps.objek_id === p.id &&
                ps.keputusan === 'setuju',
            ),
        ),
      )
      .map((pihak) => pihak.nama);
    return {
      ...dasar,
      status_rencana: terbaru.status,
      kedua_calon_setuju: menunggu.length === 0,
      menunggu,
    };
  }

  /** Setelah beberapa vendor dibandingkan, rencana akhir baru jelas bila salah satunya sudah dipilih. */
  private pastikanVendorDipilih(rencana: RencanaLengkapInternal) {
    if (rencana.vendor_terpilih || !kelompokAktif(daftarPesan(rencana))) return;
    throw new GalatAplikasi(
      'STATUS_TIDAK_SAH',
      'Pilih dulu vendor yang mau dipakai sebelum menyetujui rencana akhir.',
      409,
    );
  }

  /** Persetujuan pesan harus menunjuk satu draf pesan keluar di rencana ini, supaya tidak berlaku untuk pesan lain. */
  private pastikanPesanMilikRencana(
    rencana: RencanaLengkapInternal,
    pesanId: string | null,
    keputusan: PersetujuanInput['keputusan'],
  ) {
    if (!pesanId) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        'Persetujuan pesan vendor harus menyebut pesan yang disetujui.',
        400,
      );
    }
    const pesan = daftarPesan(rencana).find((p) => p.id === pesanId);
    if (!pesan) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Pesan vendor tidak ditemukan pada rencana ini.', 404);
    }
    if (pesan.arah === 'masuk') {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        'Persetujuan hanya berlaku untuk draf pesan keluar, bukan balasan vendor.',
        400,
      );
    }
    if (pesan.status !== 'draf') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Pesan ini sudah dikirim atau dibatalkan, sehingga tidak dapat disetujui lagi.',
        409,
      );
    }
    if (keputusan === 'setuju' && pesan.versi_rencana !== rencana.versi) {
      throw new GalatAplikasi(
        'VERSI_BERUBAH',
        'Rencana sudah berubah sejak pesan ini disusun. Minta agen menyusun ulang pesannya.',
        409,
      );
    }
  }

  /**
   * Dana darurat tidak boleh terpakai (F1 PRD). Website mematikan tombolnya, dan di sini aturannya ditegakkan.
   * Persetujuan juga harus menunjuk hasil hitungan yang ada pada versi ini.
   */
  private pastikanBolehDisetujui(rencana: RencanaLengkapInternal, input: PersetujuanInput) {
    if (input.objek === 'pesan_vendor') return;
    if (input.objek === 'rencana_akhir') this.pastikanVendorDipilih(rencana);

    const skenario = (rencana.skenario as unknown as BarisSkenario[]).filter(
      (s) => s.versi === rencana.versi,
    );
    if (skenario.length === 0) {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Hitung pilihan pesta terlebih dahulu sebelum menyetujui.',
        409,
      );
    }
    const pilihan =
      input.objek === 'rencana_akhir' && input.objek_id
        ? skenario.find((s) => s.id === input.objek_id)
        : skenario.find((s) => s.jumlah_tamu === rencana.target_tamu) ?? skenario.at(-1);
    if (!pilihan) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        'Pilihan pesta ini tidak ada pada versi rencana sekarang. Muat ulang halaman.',
        400,
      );
    }
    if (pilihan.detail_hitung.sanggup_dibayar === false) {
      throw new GalatAplikasi(
        'DATA_TIDAK_VALID',
        'Pilihan ini memakai dana darurat, jadi belum bisa disetujui. Kurangi tamu atau biaya dulu.',
        400,
      );
    }
  }

  async kunciRencana(akses: KonteksAkses, rencanaId: string, versi: number) {
    // Dijaga juga di basis data (fungsi kunci_rencana). Versi lama dan status dinilai di sana.
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (rencana && rencana.versi === versi && !pilihanSamaDisetujui(rencana, versi)) {
      throw new GalatAplikasi(
        'BELUM_DISETUJUI',
        'Kedua calon harus menyetujui pilihan akhir yang sama sebelum rencana dikunci.',
        409,
      );
    }
    if (rencana) this.pastikanVendorDipilih(rencana);
    const hasil = await this.penyimpanan.kunciRencanaAtomik(akses, rencanaId, versi);
    await this.penyimpanan.catatRiwayatAgen({
      rencana_id: rencanaId,
      langkah_ke: 1,
      sub_tugas: 'Mengunci versi akhir rencana setelah kedua calon menyetujui',
      alat: 'kunci_rencana',
      masukan: { rencana_id: rencanaId, versi },
      hasil,
      durasi_ms: 1,
    });
    return hasil;
  }

  /** Menghapus rencana beserta semua isinya. Hanya pembuatnya yang boleh, karena data pasangan ikut terhapus. */
  async hapusRencana(akses: KonteksAkses, rencanaId: string) {
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    if (rencana.pemilik !== akses.userId) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Hanya pembuat rencana yang bisa menghapusnya. Kamu tetap bisa keluar dari perangkat ini.',
        403,
      );
    }
    await this.penyimpanan.hapusRencana(akses, rencanaId);
    return { rencana_id: rencanaId, dihapus: true };
  }

  async aturUlangDemo(akses: KonteksAkses, rencanaId: string) {
    const sekarang = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (sekarang && adalahRencanaNyata(sekarang)) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Atur ulang hanya untuk rencana contoh. Rencana kalian tidak diubah.',
        403,
      );
    }
    await this.penyimpanan.pakaiKuotaHarian(
      akses.userId,
      'atur_ulang',
      BATAS_KUOTA_HARIAN.atur_ulang,
    );
    const rencana = await this.penyimpanan.resetRencanaKeDemo(
      akses,
      rencanaId,
      dataContohDemoPrd(),
    );
    const calonA = rencana.pihak.find((p) => p.peran === 'calon_a');
    return tampilanUntuk(rencana, calonA?.id ?? null, akses.userId);
  }

  async ambilRiwayatAgen(
    akses: KonteksAkses,
    rencanaId: string,
  ): Promise<BarisRiwayatAgen[]> {
    const daftar = await this.penyimpanan.ambilRiwayatAgen(akses, rencanaId);
    return daftar.map((item) => ({
      ...item,
      masukan: saringObjekSensitif(item.masukan),
      hasil: saringObjekSensitif(item.hasil),
    }));
  }

  async buatTautanKeluarga(
    akses: KonteksAkses,
    rencanaId: string,
    nama: string,
    masaBerlakuJam: number,
  ) {
    await this.pastikanBelumTerkunci(akses, rencanaId);
    const kodeMentah = randomBytes(24).toString('hex');
    const kodeHash = createHash('sha256').update(kodeMentah).digest('hex');
    const berlakuSampai = new Date(
      Date.now() + masaBerlakuJam * 3_600_000,
    ).toISOString();

    const { pihak_id } = await this.penyimpanan.buatPihakTautanKeluarga(akses, {
      rencana_id: rencanaId,
      nama,
      kode_hash: kodeHash,
      berlaku_sampai: berlakuSampai,
    });

    return {
      pihak_id,
      nama,
      kode: kodeMentah,
      berlaku_sampai: berlakuSampai,
      catatan:
        'Simpan atau bagikan tautan ini; kode asli hanya ditampilkan sekali dan disimpan sebagai hash.',
    };
  }

  async kirimMasukanViaTautanKeluarga(
    kodeMentah: string,
    wajib: string[],
    bisaDitawar: string[],
  ) {
    const kodeHash = createHash('sha256').update(kodeMentah).digest('hex');
    return this.penyimpanan.simpanMasukanTautanKeluarga(
      kodeHash,
      wajib,
      bisaDitawar,
    );
  }

  /** Mode Nyata 2 Perangkat: buat kode undangan agar pasangan bergabung sebagai calon_b di perangkat lain. */
  async buatUndanganPasangan(akses: KonteksAkses, rencanaId: string) {
    const kodeMentah = randomBytes(16).toString('hex');
    const kodeHash = createHash('sha256').update(kodeMentah).digest('hex');
    const berlakuSampai = new Date(Date.now() + MASA_UNDANGAN_PASANGAN_MS).toISOString();
    const info = await this.penyimpanan.simpanKodeUndanganPasangan(
      akses,
      rencanaId,
      kodeHash,
      berlakuSampai,
    );
    return {
      rencana_id: rencanaId,
      pihak_id: info.pihak_id,
      nama: info.nama,
      berlaku_sampai: berlakuSampai,
      kode: kodeMentah,
      jalur_gabung: `/gabung?kode=${kodeMentah}`,
      catatan:
        'Bagikan tautan ini ke pasangan. Setelah pasangan bergabung di perangkatnya, batas dana rahasia masing-masing hanya terlihat di perangkat pemiliknya.',
    };
  }

  async gabungPasangan(akses: KonteksAkses, kodeMentah: string, namaBaru?: string) {
    const kodeHash = createHash('sha256').update(kodeMentah.trim()).digest('hex');
    return this.penyimpanan.gabungPasanganDenganKode(akses, kodeHash, namaBaru);
  }

  /** Portal Cosplay Vendor Live: buat kode ruang aman (tanpa data keuangan/rahasia) untuk tab/HP kedua. */
  async buatKodePortalVendor(akses: KonteksAkses, rencanaId: string) {
    const acak = randomBytes(6).toString('hex').toUpperCase();
    const kodePortal = `SJ-${acak.slice(0, 4)}-${acak.slice(4, 8)}-${acak.slice(8, 12)}`;
    const kodeHash = createHash('sha256').update(kodePortal).digest('hex');
    const rencana = await this.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }
    // Kode terikat ke vendor yang terakhir dikirimi pesan. Bila belum ada, terikat saat pesan portal dikirim.
    const pesanKeVendorAsli = (rencana.pesan_vendor as unknown as BarisPesanVendor[]).filter(
      (p) => p.saluran !== 'simulasi',
    );
    const vendorNama = vendorPesanTerakhir(pesanKeVendorAsli);
    const berlakuSampai = new Date(Date.now() + MASA_KODE_PORTAL_MS).toISOString();
    await this.penyimpanan.simpanKodePortalVendor(akses, rencanaId, kodeHash, vendorNama, berlakuSampai);
    return {
      rencana_id: rencanaId,
      vendor_nama: vendorNama,
      berlaku_sampai: berlakuSampai,
      kode_portal: kodePortal,
      jalur_portal: `/portal-vendor?kode=${kodePortal}`,
      email_resend: { aktif: cekStatusResend().aktif },
    };
  }

  async ambilRuangPortalVendor(kodePortal: string) {
    const kodeNorm = kodePortal.trim().toUpperCase();
    const kodeHash = createHash('sha256').update(kodeNorm).digest('hex');
    const ruang = await this.penyimpanan.ambilRuangPortalVendor(kodeHash);
    if (!ruang) {
      throw new GalatAplikasi(
        'TIDAK_DITEMUKAN',
        'Kode ruang Portal Vendor tidak ditemukan. Pastikan kode dari pasangan sudah benar.',
        404,
      );
    }
    if (ruang.status === 'TERKUNCI') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Rencana sudah terkunci sehingga ruang portal vendor ditutup.',
        409,
      );
    }
    const { vendor_portal: vendorTerikat, pesan: semuaPesan, ...info } = ruang;
    // Hanya pesan ber-saluran portal_vendor yang boleh tampil agar percakapan simulasi/email tidak bocor
    const pesanPortal = semuaPesan.filter((p) => p.saluran === 'portal_vendor');
    const vendorNama = vendorTerikat ?? vendorPesanTerakhir(pesanPortal);
    // Vendor hanya melihat percakapannya sendiri. Penawaran vendor lain tidak boleh ikut terbaca.
    const pesanVendorIni = pesanPortal.filter(
      (p) =>
        vendorNama !== null && namaVendorSama(p.vendor_nama_bebas ?? NAMA_VENDOR_BAWAAN, vendorNama),
    );
    return { ...info, vendor_nama: vendorNama, pesan: pesanVendorIni.map(pesanUntukVendor) };
  }

  async terimaBalasanPortalVendor(input: {
    kode: string;
    vendor_nama: string;
    kategori: KategoriVendor;
    isi_balasan: string;
  }) {
    const ruang = await this.ambilRuangPortalVendor(input.kode);
    const vendorNama = ruang.vendor_nama;
    const sudahAdaPesanPasangan = ruang.pesan.some((p) => p.arah !== 'masuk');
    if (!vendorNama || !sudahAdaPesanPasangan) {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Belum ada pesan dari pasangan untuk dibalas. Tunggu pesannya masuk dulu.',
        409,
      );
    }
    const putaranTerakhir = ruang.pesan.reduce(
      (maks, p) => Math.max(maks, Number(p.putaran ?? 1)),
      1,
    );
    const tersimpan = await this.penyimpanan.simpanBalasanVendorMasuk({
      rencana_id: ruang.rencana_id,
      vendor_nama: vendorNama,
      kategori: input.kategori,
      sumber: 'portal_vendor',
      isi_asli: input.isi_balasan,
      putaran: putaranTerakhir,
      batas_per_putaran: BATAS_BALASAN_PER_PESAN,
    });

    await this.penyimpanan.catatRiwayatAgen({
      rencana_id: ruang.rencana_id,
      langkah_ke: 1,
      sub_tugas: `Menerima balasan live dari ${vendorNama} via Portal Vendor (Putaran #${putaranTerakhir})`,
      alat: 'baca_penawaran',
      masukan: { vendor_nama: vendorNama, sumber: 'portal_vendor', putaran: putaranTerakhir },
      hasil: { penawaran_id: tersimpan.penawaran.id, pesan_id: tersimpan.pesan.id },
      durasi_ms: 1,
    });

    return {
      rencana_id: ruang.rencana_id,
      putaran: putaranTerakhir,
      pesan: pesanUntukVendor(tersimpan.pesan),
      penawaran: tersimpan.penawaran,
    };
  }

  /** Validasi tujuan webhook email sebelum memanggil API Resend atau menyimpan balasan masuk. */
  private async validasiTujuanWebhookEmail(input: {
    rencana_id?: string;
    to?: string | string[];
    subject?: string;
  }) {
    const ident = ekstrakRencanaDariEmailMasuk({
      rencana_id: input.rencana_id,
      to: input.to,
      subject: input.subject,
    });
    const rencanaId =
      ident.rencanaIdPenuh ??
      (ident.prefixRencana
        ? await this.penyimpanan.cariRencanaIdDariPrefix(ident.prefixRencana)
        : null);

    if (!rencanaId) {
      throw new GalatAplikasi(
        'TIDAK_DITEMUKAN',
        'Rencana tujuan balasan email tidak dikenali (pastikan subjek memuat [SEJALAN:...] atau alamat Reply-To balas+<uuid>@...).',
        404,
      );
    }

    const info = await this.penyimpanan.ambilInfoWebhookEmail(rencanaId);
    if (!info) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tujuan balasan email tidak ditemukan.', 404);
    }
    if (info.status === 'TERKUNCI') {
      throw new GalatAplikasi(
        'STATUS_TIDAK_SAH',
        'Rencana sudah terkunci sehingga balasan email tidak dapat diproses.',
        409,
      );
    }
    if (info.mode_demo) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Balasan email hanya diterima untuk rencana nyata, bukan rencana contoh.',
        403,
      );
    }
    if (info.pesan_email_keluar.length === 0) {
      throw new GalatAplikasi(
        'TIDAK_BERWENANG',
        'Rencana ini belum pernah mengirim email ke vendor, sehingga balasan email ditolak.',
        403,
      );
    }

    return { rencanaId, info };
  }

  async terimaWebhookEmailVendor(input: {
    rencana_id?: string;
    from: string;
    to?: string | string[];
    subject?: string;
    text: string;
    kategori?: KategoriVendor;
    email_message_id?: string | null;
  }) {
    const { rencanaId, info } = await this.validasiTujuanWebhookEmail(input);

    const alamatPengirim = ekstrakAlamatEmail(input.from);
    const pesanCocok =
      (alamatPengirim
        ? info.pesan_email_keluar.find(
            (p) => p.email_tujuan && p.email_tujuan.trim().toLowerCase() === alamatPengirim,
          )
        : undefined) ?? info.pesan_email_keluar[0];
    const vendorNama =
      pesanCocok?.vendor_nama_bebas?.trim() ||
      input.from.replace(/<[^>]+>/g, '').trim() ||
      input.from;
    const putaran = Math.max(1, Number(pesanCocok?.putaran ?? 1));
    const isiBersih = bersihkanKutipanBalasanEmail(input.text).slice(0, 10_000);

    const tersimpan = await this.penyimpanan.simpanBalasanVendorMasuk({
      rencana_id: rencanaId,
      vendor_nama: vendorNama,
      kategori: input.kategori ?? 'katering',
      sumber: 'email_resend',
      isi_asli: isiBersih,
      putaran,
      email_pengirim: input.from,
      email_message_id: input.email_message_id ?? null,
      batas_per_putaran: BATAS_BALASAN_PER_PESAN,
    });

    await this.penyimpanan.catatRiwayatAgen({
      rencana_id: rencanaId,
      langkah_ke: 1,
      sub_tugas: `Menerima balasan email nyata dari ${vendorNama} via Webhook Email (Putaran #${putaran})`,
      alat: 'baca_penawaran',
      masukan: { from: input.from, sumber: 'email_resend', putaran },
      hasil: { penawaran_id: tersimpan.penawaran.id },
      durasi_ms: 1,
    });

    return {
      rencana_id: rencanaId,
      pesan: tersimpan.pesan,
      penawaran: tersimpan.penawaran,
    };
  }

  /**
   * Webhook resmi Resend hanya membawa data ringkas, jadi isi emailnya diambil lagi dari Resend.
   * Yang tidak bisa diproses dijawab "diabaikan" (200) supaya Resend tidak mengirim ulang terus-menerus.
   */
  async terimaWebhookResend(peristiwa: { type: string; data?: unknown }) {
    if (peristiwa.type !== 'email.received') {
      return { diabaikan: true as const, alasan: 'Jenis peristiwa tidak dipakai.' };
    }
    const terurai = emailMasukResendSchema.safeParse(peristiwa.data);
    if (!terurai.success) {
      return { diabaikan: true as const, alasan: 'Data email tidak dikenali.' };
    }
    const email = terurai.data;
    const nomorEmail = email.message_id ?? email.email_id;
    if (await this.penyimpanan.adaEmailMasuk(nomorEmail)) {
      return { diabaikan: true as const, alasan: 'Email ini sudah diterima sebelumnya.' };
    }

    // Validasi tujuan rencana SEBELUM memanggil API Resend agar tidak terjadi amplifikasi HTTP
    try {
      await this.validasiTujuanWebhookEmail({ to: email.to, subject: email.subject });
    } catch (galat) {
      const diabaikan =
        galat instanceof GalatAplikasi &&
        (galat.kode === 'TIDAK_DITEMUKAN' ||
          galat.kode === 'TIDAK_BERWENANG' ||
          galat.kode === 'STATUS_TIDAK_SAH');
      if (!diabaikan) throw galat;
      return { diabaikan: true as const, alasan: galat.message };
    }

    const isiMentah = (await ambilIsiEmailMasukResend(email.email_id)).slice(0, 10_000);
    const isi = bersihkanKutipanBalasanEmail(isiMentah).slice(0, 10_000);
    if (isi.length < 5) {
      return { diabaikan: true as const, alasan: 'Isi email kosong.' };
    }
    try {
      const hasil = await this.terimaWebhookEmailVendor({
        from: email.from,
        to: email.to,
        subject: email.subject,
        text: isi,
        email_message_id: nomorEmail,
      });
      return { diabaikan: false as const, ...hasil };
    } catch (galat) {
      const tidakPerluDiulang =
        galat instanceof GalatAplikasi &&
        (galat.kode === 'TIDAK_DITEMUKAN' ||
          galat.kode === 'TIDAK_BERWENANG' ||
          galat.kode === 'STATUS_TIDAK_SAH' ||
          galat.kode === 'BATAS_PEMAKAIAN');
      if (!tidakPerluDiulang) throw galat;
      return { diabaikan: true as const, alasan: galat.message };
    }
  }

  /**
   * Menyusun draf balasan tawar-menawar putaran berikutnya (Round 2+) berdasarkan audit transparansi
   * penawaran terakhir, lalu mengembalikan rencana ke MENUNGGU_IZIN_KIRIM (HITL wajib setuju berdua!).
   */
  async buatDrafNegosiasiLanjutan(
    akses: KonteksAkses,
    rencanaId: string,
    opsi: {
      penawaran_id?: string;
      nada?: 'sopan_tegas' | 'hemat_maksimal' | 'minta_rincian';
      catatan_tambahan?: string;
      saluran?: SaluranPesan;
      email_tujuan?: string;
    } = {},
  ) {
    const rencana = await this.pastikanBelumTerkunci(akses, rencanaId);
    const audit = await this.auditPenawaranDanNegosiasi(akses, rencanaId, {
      penawaran_id: opsi.penawaran_id,
      nada: opsi.nada ?? 'sopan_tegas',
    });

    const isiDasar =
      audit.draf_balasan_wa ??
      `Halo tim vendor, terima kasih atas penawarannya. Mohon konfirmasi tertulis untuk seluruh biaya tambahan dan apakah ada opsi penyesuaian harga paket untuk ${rencana.target_tamu} tamu.`;
    const isiAkhir = opsi.catatan_tambahan
      ? `${isiDasar}\n\nCatatan tambahan kami: ${opsi.catatan_tambahan}`
      : isiDasar;

    this.pastikanIsiPesanAman(akses, rencana, isiAkhir);

    const putaranTerakhir = rencana.pesan_vendor.reduce(
      (maks, p) => Math.max(maks, Number((p as { putaran?: number }).putaran ?? 1)),
      1,
    );
    const pesanKeluar = daftarPesan(rencana).filter((p) => p.arah !== 'masuk');
    const anggotaKelompok = kelompokAktif(daftarPesan(rencana))?.pesan.find((p) =>
      namaVendorSama(p.vendor_nama_bebas, audit.vendor_nama ?? null),
    );
    // Bila beberapa vendor ditanyai bersama, pesan terakhir belum tentu untuk vendor yang ditawar
    const pesanKeluarTerakhir = anggotaKelompok ?? pesanKeluar.at(-1);
    const saluranAkhir: SaluranPesan =
      opsi.saluran ??
      pesanKeluarTerakhir?.saluran ??
      (anggotaKelompok || rencana.mode_demo ? 'simulasi' : 'portal_vendor');

    const draf = await this.penyimpanan.buatDrafPesan(akses, {
      rencana_id: rencanaId,
      vendor_id: pesanKeluarTerakhir?.vendor_id ?? null,
      versi_rencana: rencana.versi,
      jumlah_tamu: rencana.target_tamu,
      isi: isiAkhir,
      putaran: putaranTerakhir + 1,
      saluran: saluranAkhir,
      email_tujuan: opsi.email_tujuan ?? pesanKeluarTerakhir?.email_tujuan ?? null,
      vendor_nama_bebas:
        audit.vendor_nama ?? pesanKeluarTerakhir?.vendor_nama_bebas ?? 'Vendor Pernikahan',
    });

    if (
      rencana.status === 'MENUNGGU_KUNCI' ||
      rencana.status === 'MEMERIKSA_BIAYA' ||
      rencana.status === 'MENUNGGU_BALASAN' ||
      rencana.status === 'MENYUSUN_PESAN'
    ) {
      await this.penyimpanan.ubahStatusRencana(akses, rencanaId, 'MENUNGGU_IZIN_KIRIM');
    }

    await this.penyimpanan.catatRiwayatAgen({
      rencana_id: rencanaId,
      langkah_ke: 1,
      sub_tugas: `Menyusun draf balasan negosiasi Putaran #${putaranTerakhir + 1} (menunggu izin 2 calon sebelum kirim)`,
      alat: 'susun_balasan_negosiasi',
      masukan: { nada: opsi.nada ?? 'sopan_tegas', putaran: putaranTerakhir + 1 },
      hasil: { pesan_id: draf.id, skor_vendor: audit.skor_transparansi?.skor ?? null },
      durasi_ms: 1,
    });

    return {
      draf_pesan: draf,
      putaran: putaranTerakhir + 1,
      skor_transparansi: audit.skor_transparansi,
    };
  }
}
