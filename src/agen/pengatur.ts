import { hitungKpr, type HasilHitungKpr } from '../hitung/kpr.js';
import {
  hitungBatasAnggaranPesta,
  hitungBiayaPesta,
  hitungPersenBasisPoin,
} from '../hitung/pesta.js';
import {
  hitungPembelianRumah,
  hitungSkorTransparansiVendor,
  type HasilSkorTransparansiVendor,
  type HasilSolverKompromi,
} from '../hitung/hunian.js';
import type { HasilCekSubsidi } from '../hitung/subsidi.js';
import {
  alatBacaPenawaranSchema,
  alatBandingkanSkemaRumahSchema,
  alatBandingkanVendorKotaSchema,
  alatCariBenturanSchema,
  alatCariKatalogRumahSchema,
  alatCariReferensiPasarLiveSchema,
  alatCariSolusiKompromiSchema,
  alatCekKprSubsidiSchema,
  alatHitungKprSchema,
  alatHitungSkenarioSchema,
  alatKirimPermintaanSchema,
  alatKunciRencanaSchema,
  alatSimpanBiayaSchema,
  alatSusunBalasanNegosiasiSchema,
  alatSusunVendorSchema,
  type NamaAlatAgen,
} from '../kontrak/alat.js';
import {
  formatRupiah,
  GalatAplikasi,
  PESAN_TENOR_KPR_BIASA,
  tenorMelewatiBatasKprBiasa,
  type KategoriVendor,
  type SaluranPesan,
  type StatusData,
  type StatusRencana,
} from '../kontrak/umum.js';
import { judulSumberRumah } from '../basisdata/rumah-csv.js';
import {
  ekstrakBiayaDeterministik,
  nominalDalamTeks,
  nominalDitulisPengguna,
  persenPajakDiKutipan,
  persenDitulisPengguna,
  tahunDitulisPengguna,
  type ButirBiayaTerbongkar,
} from '../layanan/ekstraktor-biaya.js';
import { namaVendorSama } from '../layanan/aturan-akses.js';
import { gabungkanBacaan } from '../layanan/gabungan-balasan.js';
import type { LayananSejalan } from '../layanan/inti.js';
import { menyebutBankKpr } from '../layanan/bunga-kpr.js';
import { sanitasiKueriPublik, type SumberReferensiPasar } from '../layanan/pencarian-pasar.js';
import type { BarisPenawaran, BarisVendor, KonteksAkses } from '../layanan/penyimpanan.js';
import {
  biayaUntukTamu,
  klasifikasiBiayaTambahan,
  type VendorDibandingkan,
} from '../layanan/perbandingan-vendor.js';
import {
  denganBenturanPribadi,
  pihakDenganBatasTerlihat,
  saringObjekSensitif,
  type RencanaLengkapInternal,
} from '../layanan/privasi.js';
import {
  berisiJawaban,
  pastikanJawabanObrolan,
  PenyediaLlmGanda,
  type HasilEkstraksiLlm,
  type KlienLlmAbstrak,
} from './penyedia-llm.js';
import { ATURAN_SYARAT_PIHAK, blokSyaratPihak } from './syarat-pihak.js';

export type NamaSubAgen = 'penjaga_hunian' | 'mediator_pasangan' | 'auditor_vendor';

export type AcaraStreamAgen =
  | {
      tipe: 'langkah_mulai';
      data: {
        mode: 'orkestrator' | 'kopilot';
        status_awal: StatusRencana;
        target_tamu: number;
        kota_kab: string;
        skema_hunian: string;
      };
    }
  | {
      tipe: 'sub_agen';
      data: {
        agen: NamaSubAgen;
        judul: string;
        status: 'bekerja' | 'selesai';
        ringkasan?: string;
      };
    }
  | {
      tipe: 'pikiran_agen';
      data: {
        agen: NamaSubAgen;
        pesan: string;
      };
    }
  | {
      tipe: 'panggil_alat';
      data: {
        agen: NamaSubAgen;
        alat: string;
        ringkasan_argumen: Record<string, unknown>;
      };
    }
  | {
      tipe: 'hasil_alat';
      data: {
        agen: NamaSubAgen;
        alat: string;
        durasi_ms: number;
        sumber_pemicu: 'tool_call_llm' | 'orkestrator_deterministik';
        ringkasan_hasil: Record<string, unknown>;
      };
    }
  | {
      tipe: 'perisai_keamanan';
      data: {
        terdeteksi: boolean;
        tingkat_risiko: string;
        pesan: string;
      };
    }
  | {
      tipe: 'revisi_mandiri';
      data: JejakKoreksiMandiri;
    }
  | {
      tipe: 'gerbang_manusia';
      data: {
        gerbang: 'batas_pesta' | 'pesan_vendor' | 'rencana_akhir';
        pesan: string;
      };
    }
  | {
      tipe: 'selesai';
      data: Record<string, unknown>;
    };

type PencatatLangkah = (
  subTugas: string,
  alat: string,
  masukan: unknown,
  hasil: unknown,
  durasiMs: number,
  sumberPemicu: 'tool_call_llm' | 'orkestrator_deterministik',
  modeCadangan?: boolean,
) => Promise<void>;

export type PengirimAcaraAgen = (acara: AcaraStreamAgen) => void | Promise<void>;

export interface JejakKoreksiMandiri {
  iterasi: number;
  strategi: string;
  biaya_sebelum: number;
  biaya_sesudah: number;
  bulan_sebelum: number | null;
  bulan_sesudah: number | null;
  lolos_batas: boolean;
}

export interface DewanAgenRingkas {
  penjaga_hunian: {
    judul: string;
    status: 'aman' | 'waspada' | 'bahaya';
    ringkasan: string;
    temuan_angka: string[];
    rekomendasi_utama: string;
  };
  mediator_pasangan: {
    judul: string;
    privasi_terjaga: true;
    ringkasan: string;
    dijaga_wajib: string[];
    kompromi_ditawarkan: string[];
    benturan_terdeteksi: number;
  };
  auditor_vendor: {
    judul: string;
    skor_transparansi?: number;
    tingkat_risiko?: HasilSkorTransparansiVendor['tingkat_risiko'];
    perisai_injeksi_aktif: boolean;
    ringkasan: string;
    pertanyaan_wajib: string[];
  };
}

export interface AksiDisarankan {
  id: string;
  label: string;
  deskripsi: string;
  jenis: 'api_mutasi' | 'salin_teks';
  method?: 'PUT' | 'POST';
  endpoint?: string;
  payload?: Record<string, unknown>;
  teks_salin?: string;
}

export interface HasilLangkahAgen {
  rencana_id: string;
  status_awal: StatusRencana;
  status_akhir: StatusRencana;
  versi: number;
  berhenti_di_gerbang_manusia: boolean;
  gerbang_menunggu?: 'batas_pesta' | 'pesan_vendor' | 'rencana_akhir';
  sub_tugas_dijalankan: Array<{
    langkah_ke: number;
    sub_tugas: string;
    alat: string;
    durasi_ms: number;
    sumber_pemicu: 'tool_call_llm' | 'orkestrator_deterministik';
    mode_cadangan: boolean;
  }>;
  ringkasan: string;
  penyedia_ai: 'agnes' | 'gemini' | 'cadangan_deterministik';
  mode_cadangan: boolean;
  dewan_agen?: DewanAgenRingkas;
  aksi_disarankan?: AksiDisarankan[];
  data?: Record<string, unknown>;
}

export interface HasilTanyaKopilot {
  rencana_id: string;
  status_rencana: StatusRencana;
  versi: number;
  pertanyaan: string;
  jawaban: string;
  penyedia_ai: 'agnes' | 'gemini' | 'cadangan_deterministik';
  mode_cadangan: boolean;
  alat_dipanggil: Array<{
    alat: string;
    durasi_ms: number;
    sumber_pemicu: 'tool_call_llm' | 'orkestrator_deterministik';
  }>;
  sumber_referensi?: SumberReferensiPasar[];
  aksi_disarankan: AksiDisarankan[];
  data_simulasi: Record<string, unknown>;
}

/** Diganti dengan nama tiap vendor, supaya satu pesan bisa dipakai untuk beberapa vendor. */
const PENANDA_NAMA_VENDOR = '[NAMA VENDOR]';

/** Isi pesan untuk satu vendor. Null bila AI meninggalkan bagian kosong lain yang belum diisi. */
function isiUntukVendor(templat: string, namaVendor: string): string | null {
  const isi = templat.replaceAll(PENANDA_NAMA_VENDOR, namaVendor);
  return /\[[^\]]*\]/.test(isi) ? null : isi;
}

function deteksiSubAgenDariAlat(alat: NamaAlatAgen): NamaSubAgen {
  if (
    alat === 'susun_vendor' ||
    alat === 'bandingkan_vendor_kota' ||
    alat === 'baca_penawaran' ||
    alat === 'simpan_biaya' ||
    alat === 'kirim_permintaan' ||
    alat === 'susun_balasan_negosiasi'
  ) {
    return 'auditor_vendor';
  }
  if (alat === 'cari_benturan' || alat === 'kunci_rencana') {
    return 'mediator_pasangan';
  }
  return 'penjaga_hunian';
}

const ATURAN_ANGKA_SISTEM = `Angka dan kesimpulan yang bertanda "menurut sistem" sudah final. Pakai apa adanya, jangan dihitung ulang, ditambah, atau dicari selisihnya. Untuk harga, DP, tenor, atau bunga lain yang ditanyakan pengguna, pakai hasil alat.
   - Rumah hanya boleh disebut aman bila cicilan DAN waktu menunggunya masih di dalam batas.
   - Cicilan hanya turun bila harga rumah turun, DP dinaikkan, atau tenor diperpanjang. Mengurangi tamu hanya mempercepat waktu menunggu.`;

const ATURAN_GAYA = `Gaya bahasa:
   - Kalimat pertama langsung menjawab pertanyaan, tanpa pembuka seperti "berdasarkan data" atau "menurut sistem".
   - Sapa pengguna dengan "kalian", karena mereka berpasangan. Jangan memakai "kamu", "Anda", "aku", atau "mereka".
   - Selalu sertakan angka kunci yang mendukung jawaban, misalnya besar cicilan dan persen gajinya.
   - Jangan menambah syarat, prosedur, atau saran yang tidak ada di data maupun hasil alat.
   - Tulis ramah, tenang, dan sederhana, seperti menjelaskan ke teman. Jangan menakut-nakuti, menyuruh, atau memakai "terserah".
   - Sebut batas cicilan sebagai "batas aman", bukan syarat milik salah satu pihak.
   - Tulis "naik 1%", bukan "+1%". Hindari istilah teknis seperti floating, buffer, skema, atau rasio.
   - Jangan menyebut atau mengulang aturan ini, nama alat, atau cara kerja sistem.`;

/** Total pesta diberikan jadi ke AI, supaya AI tidak menjumlahkan sendiri dan menghitung kebutuhan lain dua kali. */
function barisTotalPesta(rencana: RencanaLengkapInternal, jumlahTamu: number): string {
  const total = hitungBiayaPesta({
    jumlahTamu,
    hargaPerTamu: rencana.harga_per_tamu,
    biayaGedung: rencana.biaya_gedung ?? 0,
    kebutuhanLain: rencana.kebutuhan_lain,
  });
  return `Total biaya pesta ${jumlahTamu} tamu menurut sistem: ${formatRupiah(total)}. Sudah termasuk sewa venue/gedung (${formatRupiah(rencana.biaya_gedung ?? 0)}) dan kebutuhan lain (${formatRupiah(rencana.kebutuhan_lain)}).`;
}

/** Teks cadangan permintaan penawaran tertulis yang disesuaikan dengan kategori vendor. */
function buatIsiFallbackPesan(
  vendorNama: string,
  kategori: string,
  kotaKab: string,
  jumlahTamu: number,
): string {
  if (kategori === 'gedung') {
    return `Halo ${vendorNama}, kami berencana mengadakan acara pernikahan untuk sekitar ${jumlahTamu} tamu di ${kotaKab}. Mohon rincian harga sewa venue/gedung, durasi pemakaian, serta seluruh biaya tambahan seperti charge katering luar (corkage), listrik/genset, lembur, dan parkir secara tertulis. Terima kasih.`;
  }
  return `Halo ${vendorNama}, kami berencana mengadakan acara pernikahan untuk sekitar ${jumlahTamu} tamu di ${kotaKab}. Mohon rincian harga paket beserta seluruh biaya tambahan (pajak, jasa layanan, listrik/genset, lembur, atau biaya vendor luar) secara tertulis. Terima kasih.`;
}

/** Cukup untuk semua baris satu kota di katalog, supaya tidak ada rumah yang diam-diam tersembunyi dari AI. */
const MAKS_RUMAH_UNTUK_AI = 10;

const formatPersen = (bp: number) => `${(bp / 100).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`;

/**
 * Cicilan, waktu menunggu, dan dampak bunga naik menurut rencana. Dipakai di prompt AI dan di jawaban cadangan
 * supaya angka dan kesimpulannya selalu sama.
 */
function kalimatRencanaRumah(
  rencana: RencanaLengkapInternal,
  jumlahTamu: number,
): { utama: string; bungaNaik: string } | null {
  const { profil_dana: profil, rencana_kpr: kpr } = rencana;
  if (!profil || !kpr) return null;
  const hunian = hitungPembelianRumah({
    jenis: kpr.jenis,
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
    biayaPesta: hitungBiayaPesta({
      jumlahTamu,
      hargaPerTamu: rencana.harga_per_tamu,
      biayaGedung: rencana.biaya_gedung ?? 0,
      kebutuhanLain: rencana.kebutuhan_lain,
    }),
    batasTungguBulan: rencana.batas_tunggu_bulan,
  });
  const { sanggupDibayar, bulanMenunggu, lewatBatasTunggu } = hunian.hasilPesta;
  const batasTunggu = `batas tunggu ${rencana.batas_tunggu_bulan} bulan`;
  const danaAwal = !sanggupDibayar
    ? `Tabungan belum cukup untuk pesta ${jumlahTamu} tamu tanpa memakai dana darurat.`
    : bulanMenunggu === null
      ? `Dengan pesta ${jumlahTamu} tamu, dana awal rumah belum bisa terkumpul karena belum ada setoran bulanan.`
      : `Dengan pesta ${jumlahTamu} tamu, dana awal rumah terkumpul dalam ${bulanMenunggu} bulan, ${lewatBatasTunggu ? 'melewati' : 'masih di dalam'} ${batasTunggu}.`;
  if (hunian.cicilanLanjut === 0) {
    return { utama: `Rencana rumah dengan ${hunian.labelSkema} tidak punya cicilan bulanan. ${danaAwal}`, bungaNaik: '' };
  }

  const cicilanBerubah = hunian.cicilanAwal !== hunian.cicilanLanjut;
  const besarCicilan = cicilanBerubah
    ? `${formatRupiah(hunian.cicilanAwal)} per bulan selama promo ${kpr.lama_promo_tahun} tahun, lalu ${formatRupiah(hunian.cicilanLanjut)} per bulan setelah promo`
    : `${formatRupiah(hunian.cicilanLanjut)} per bulan`;
  const cicilanLain = profil.cicilan_lain > 0 ? ` ditambah cicilan lain ${formatRupiah(profil.cicilan_lain)}` : '';
  const perbandinganGaji =
    hunian.rasioLanjutBp === null
      ? 'Gaji gabungan belum diisi, jadi belum bisa dinilai.'
      : `Cicilan${cicilanBerubah ? ' setelah promo' : ''}${cicilanLain} setara ${formatPersen(hunian.rasioLanjutBp)} gaji gabungan, ${hunian.lewatBatasRasio ? 'melewati' : 'masih di dalam'} batas ${formatPersen(kpr.batas_rasio_bp)} (${formatRupiah(hitungPersenBasisPoin(profil.gaji_gabungan, kpr.batas_rasio_bp))}).`;
  const bungaNaik = hunian.ujiKejutBunga
    .filter((uji) => uji.rasioLanjutBp !== null)
    .map(
      (uji) =>
        `Bila bunga setelah promo naik ${uji.kenaikanBp / 100}%, cicilan menjadi ${formatRupiah(uji.cicilanLanjut)} (${formatPersen(uji.rasioLanjutBp ?? 0)} gaji gabungan, ${uji.lewatBatasRasio ? 'melewati' : 'masih di dalam'} batas).`,
    )
    .join(' ');
  return { utama: `Cicilan rumah (${hunian.labelSkema}): ${besarCicilan}. ${perbandinganGaji} ${danaAwal}`, bungaNaik };
}

/** Diberikan jadi ke AI, supaya AI tidak menebak tenor dan bunga lalu menyimpulkan hal yang berbeda-beda. */
function barisRumahResmi(rencana: RencanaLengkapInternal, jumlahTamu: number): string {
  const kalimat = kalimatRencanaRumah(rencana, jumlahTamu);
  return kalimat
    ? `Menurut sistem: ${kalimat.utama} ${kalimat.bungaNaik}`
    : '';
}

function ekstrakSyaratPihak(rencana: RencanaLengkapInternal): {
  dijagaWajib: string[];
  bisaDitawar: string[];
} {
  const dijagaWajib: string[] = [];
  const bisaDitawar: string[] = [];
  for (const p of rencana.pihak) {
    for (const w of p.masukan?.wajib ?? []) {
      dijagaWajib.push(`${p.nama}: ${w}`);
    }
    for (const t of p.masukan?.bisa_ditawar ?? []) {
      bisaDitawar.push(`${p.nama}: ${t}`);
    }
  }
  return { dijagaWajib, bisaDitawar };
}

function hitungBatasPestaAcuan(rencana: RencanaLengkapInternal): number {
  const profil = rencana.profil_dana;
  const kpr = rencana.rencana_kpr;
  if (profil && kpr) {
    return hitungBatasAnggaranPesta({
      tabungan: profil.tabungan,
      danaDarurat: profil.dana_darurat,
      setoranBulanan: profil.setoran_bulanan,
      hargaRumah: kpr.harga_rumah,
      uangMukaBp: kpr.jenis === 'cash_keras' ? 10_000 : kpr.uang_muka_bp,
      biayaAwal: kpr.biaya_awal + (kpr.biaya_renovasi ?? 0),
      batasTungguBulan: rencana.batas_tunggu_bulan,
    }).batasAnggaranPesta;
  }
  return Math.max(
    50_000_000,
    (profil?.tabungan ?? 180_000_000) -
      (profil?.dana_darurat ?? 30_000_000) -
      30_000_000,
  );
}

/** Menghapus istilah dan nominal sensitif sebelum pertanyaan dicatat ke riwayat bersama kedua calon. */
function sanitasiTeksRiwayat(teks: string): string {
  return sanitasiKueriPublik(teks)
    .replace(/(?:Rp\.?\s*)?\d+(?:[.,]\d+)?\s*(?:juta|jt|miliar|milyar)\b/gi, '[nominal]')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function pastikanPesanBebasRahasia(
  teks: string,
  rencana: RencanaLengkapInternal,
  penggunaId: string,
  fallback: string,
): string {
  const angkaSensitif = [
    ...pihakDenganBatasTerlihat(rencana, penggunaId)
      .map((p) => p.masukan?.batas_rahasia)
      .filter((v): v is number => typeof v === 'number' && v > 0),
    rencana.profil_dana?.tabungan,
    rencana.profil_dana?.gaji_gabungan,
  ].filter((v): v is number => typeof v === 'number' && v > 0);

  const normal = teks.replace(/[.\s,]/g, '');
  const nominalTeks = bacaRupiah(teks);
  for (const rahasia of angkaSensitif) {
    const juta = Math.floor(rahasia / 1_000_000);
    const cocokNominal = nominalTeks.some(
      (n) => n === rahasia || (rahasia >= 1_000_000 && Math.abs(n - rahasia) <= 50_000),
    );
    if (
      normal.includes(String(rahasia)) ||
      cocokNominal ||
      (juta >= 10 && new RegExp(`\\b${juta}(?:[.,]\\d{1,2})?\\s*(jt|juta)\\b`, 'i').test(teks))
    ) {
      return fallback;
    }
  }
  return teks;
}

function buatAksiDariSolver(
  rencana: RencanaLengkapInternal,
  solver: HasilSolverKompromi,
): AksiDisarankan[] {
  const aksi: AksiDisarankan[] = [];
  const tamuOpt = solver.jalur_tamu_optimal.jumlah_tamu_maksimal_aman;
  if (tamuOpt !== null && tamuOpt < rencana.target_tamu) {
    aksi.push({
      id: 'terapkan_tamu_optimal',
      label: `Terapkan ${tamuOpt} tamu (siap ${solver.jalur_tamu_optimal.bulan_menunggu_optimal ?? 0} bln)`,
      deskripsi: solver.jalur_tamu_optimal.ringkasan,
      jenis: 'api_mutasi',
      method: 'PUT',
      endpoint: `/api/rencana/${rencana.id}/pesta`,
      payload: {
        target_tamu: tamuOpt,
        harga_per_tamu: rencana.harga_per_tamu,
        biaya_gedung: rencana.biaya_gedung ?? 0,
        kebutuhan_lain: rencana.kebutuhan_lain,
      },
    });
  }

  const setoranBaru = solver.jalur_tambah_setoran.setoran_bulanan_dibutuhkan;
  if (
    rencana.profil_dana &&
    setoranBaru !== null &&
    setoranBaru > rencana.profil_dana.setoran_bulanan
  ) {
    aksi.push({
      id: 'naikkan_setoran_bulanan',
      label: `Naikkan setoran ke ${formatRupiah(setoranBaru)}/bln`,
      deskripsi: solver.jalur_tambah_setoran.ringkasan,
      jenis: 'api_mutasi',
      method: 'PUT',
      endpoint: `/api/rencana/${rencana.id}/profil`,
      payload: {
        ...rencana.profil_dana,
        setoran_bulanan: setoranBaru,
      },
    });
  }

  const dpTahan = solver.jalur_tahan_bunga_floating.dp_minimum_tahan_2_persen_bp;
  if (
    rencana.rencana_kpr &&
    dpTahan !== null &&
    dpTahan > rencana.rencana_kpr.uang_muka_bp
  ) {
    aksi.push({
      id: 'naikkan_dp_tahan_floating',
      label: `Naikkan DP ke ${(dpTahan / 100).toFixed(0)}% (tahan bunga +2%)`,
      deskripsi: solver.jalur_tahan_bunga_floating.ringkasan,
      jenis: 'api_mutasi',
      method: 'PUT',
      endpoint: `/api/rencana/${rencana.id}/kpr`,
      payload: {
        ...rencana.rencana_kpr,
        uang_muka_bp: dpTahan,
      },
    });
  }

  return aksi;
}

const PENGALI_RUPIAH: Record<string, number> = {
  ribu: 1_000,
  rb: 1_000,
  juta: 1_000_000,
  jt: 1_000_000,
  miliar: 1_000_000_000,
  milyar: 1_000_000_000,
  m: 1_000_000_000,
  rupiah: 1,
};

function parseAngkaUang(angka: string, satuan?: string): number {
  const kunciSatuan = satuan?.toLowerCase();
  const pengali = kunciSatuan ? (PENGALI_RUPIAH[kunciSatuan] ?? 1) : 1;
  if (kunciSatuan && pengali > 1) {
    const adalahDesimal = /^\d+[.,]\d{1,2}$/.test(angka);
    const nilai = Number(adalahDesimal ? angka.replace(',', '.') : angka.replace(/[.,]/g, ''));
    return Math.round(nilai * pengali);
  }
  // Pemisah ribuan koma bergaya Inggris (mis. Rp1,500,000 atau Rp1,500)
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(angka)) {
    return Math.round(Number(angka.replace(/,/g, '')));
  }
  return Math.round(Number(angka.replace(/\./g, '').replace(',', '.')));
}

function bacaRupiah(teks: string): number[] {
  const hasil: number[] = [];
  const polaUtama =
    /(?:Rp\.?\s?(\d+(?:[.,]\d+)*)(?:\s*(ribu|rb|juta|jt|miliar|milyar|m)\b)?|\b(\d+(?:[.,]\d+)*)\s*(ribu|rb|juta|jt|miliar|milyar|rupiah)\b)/gi;
  for (const cocok of teks.matchAll(polaUtama)) {
    const angka = cocok[1] ?? cocok[3] ?? '';
    const satuan = cocok[2] ?? cocok[4];
    const nominal = parseAngkaUang(angka, satuan);
    if (Number.isFinite(nominal)) hasil.push(nominal);
  }
  // Singkatan miliar tanpa Rp hanya untuk huruf besar "M" supaya "72 m" (meter) tidak dianggap uang
  for (const cocok of teks.matchAll(/(?<!Rp\.?\s?)(?<!\w)(\d+(?:[.,]\d+)?)\s*M\b/g)) {
    const nominal = parseAngkaUang(cocok[1] ?? '', 'm');
    if (Number.isFinite(nominal)) hasil.push(nominal);
  }
  return hasil;
}

/** Mengumpulkan semua angka dari teks atau hasil alat, termasuk yang ditulis di dalam kalimat. */
function kumpulkanNominal(nilai: unknown, wadah: Set<number>): void {
  if (typeof nilai === 'number') wadah.add(Math.abs(nilai));
  else if (typeof nilai === 'string') {
    for (const nominal of [...bacaRupiah(nilai), ...nominalDalamTeks(nilai)]) wadah.add(nominal);
  } else if (nilai !== null && typeof nilai === 'object') {
    for (const isi of Object.values(nilai)) kumpulkanNominal(isi, wadah);
  }
}

/** AI tidak boleh menghitung uang sendiri. Selisih kecil dibiarkan karena biasanya hanya pembulatan, misalnya "Rp4 juta". */
function buangKalimatNominalKarangan(
  teks: string,
  nominalTepercaya: Set<number>,
): { teks: string; pembukaTerbuang: boolean } {
  const daftarTepercaya = [...nominalTepercaya];
  const dikenal = (nominal: number) =>
    nominal < 1_000 || daftarTepercaya.some((acuan) => Math.abs(acuan - nominal) <= acuan * 0.015);
  // Lindungi singkatan umum dan penomoran daftar ("1. Cicilan...") agar tidak menyisakan literal "1."
  const pisahKalimat = (baris: string) =>
    baris.split(/(?<=(?<!\b(?:Kab|No|Jl|Dr|Bpk|Ibu|\d+))[.!?])\s+(?=\p{Lu})/u);
  const kalimatLayakTampil = (kalimat: string) => bacaRupiah(kalimat).every(dikenal);

  const barisAwal = teks.split('\n');
  let adaKalimatDibuang = false;
  const teksLayak = barisAwal
    .flatMap((baris) => {
      const semua = pisahKalimat(baris);
      const kalimatLayak = semua.filter(kalimatLayakTampil);
      if (kalimatLayak.length < semua.length) adaKalimatDibuang = true;
      return baris !== '' && kalimatLayak.length === 0 ? [] : [kalimatLayak.join(' ')];
    })
    .join('\n')
    .trim();

  const kalimatPertama = pisahKalimat(barisAwal[0] ?? '')[0] ?? '';
  const sisaKosongAtauHeader =
    adaKalimatDibuang && (!/\p{L}/u.test(teksLayak) || /:\s*$/.test(teksLayak));
  return {
    teks: teksLayak,
    pembukaTerbuang: !kalimatLayakTampil(kalimatPertama) || sisaKosongAtauHeader,
  };
}

/** Angka KPR yang ditulis di pertanyaan, supaya jawaban cadangan menghitung hal yang memang ditanyakan. */
function bacaArgumenKprDariPertanyaan(teks: string, bungaLanjutRencanaBp: number): Record<string, number> {
  const angka = (pola: RegExp) => {
    const cocok = teks.match(pola)?.[1];
    return cocok === undefined ? undefined : Number(cocok.replace(',', '.'));
  };
  const tenor = angka(/tenor\D{0,20}(\d{1,2})\s*(?:tahun|thn|th)\b/i);
  const uangMuka = angka(/(?:\bdp\b|uang muka)\D{0,15}(\d+(?:[.,]\d+)?)\s*(?:%|persen)/i);
  const kenaikanBunga = angka(/bunga\D{0,25}naik\D{0,10}(\d+(?:[.,]\d+)?)\s*(?:%|persen)/i);
  const tulisanHarga = teks.match(/rumah\D{0,20}(\d+(?:[.,]\d+)*\s*(?:juta|jt|miliar|m)\b)/i)?.[1];
  const [hargaRumah] = tulisanHarga ? nominalDalamTeks(tulisanHarga) : [];
  return {
    ...(tenor !== undefined && { tenor_tahun: tenor }),
    ...(uangMuka !== undefined && { uang_muka_bp: Math.round(uangMuka * 100) }),
    ...(kenaikanBunga !== undefined && { bunga_lanjut_bp: bungaLanjutRencanaBp + Math.round(kenaikanBunga * 100) }),
    ...(hargaRumah !== undefined && { harga_rumah: hargaRumah }),
  };
}

function bacaJumlahTamuDariPertanyaan(teks: string): number | undefined {
  const bukanUang = '(?![\\d.,]|\\s*(?:ribu|rb|juta|jt)\\b)';
  const cocok =
    teks.match(/\b(\d{2,4})\s*(?:orang\s+)?(?:tamu|undangan)\b/i) ??
    teks.match(new RegExp(`(?<!per\\s)\\btamu(?:nya)?(?:\\s+(?:kami|jadi|menjadi|naik|turun|ke))*\\s+(\\d{2,4})${bukanUang}`, 'i'));
  return cocok?.[1] === undefined ? undefined : Number(cocok[1]);
}

/** "Total biaya pestanya berapa?", bukan pertanyaan tentang selisih, harga satuan, atau penawaran vendor. */
function menanyakanBesarTotalPesta(teks: string): boolean {
  const menanyakanJumlah = /\b(?:berapa|brp|berapaan)\b/i.test(teks);
  const tentangTotalPesta =
    /\b(?:biaya|total|anggaran)\b[^.?!]{0,30}(?:pesta|nikah|resepsi)/i.test(teks) ||
    /(?:tamu|pesta|resepsi)[^.?!]{0,40}\b(?:total\s+biaya|biayanya|totalnya|habis|abis)\b/i.test(teks);
  const tentangHalLain =
    /hemat|selisih|beda|banding|turun|naik|kurang|lebih|sisa|maksimal|per\s+(?:tamu|orang|pax)|vendor|penawaran|katering|gedung|dekor|cicil|kpr|rumah|bulan|\blama\b/i.test(teks);
  return menanyakanJumlah && tentangTotalPesta && !tentangHalLain;
}

function kalimatKelayakanSubsidi({ hasil, alasan }: HasilCekSubsidi): string {
  const kesimpulan: Record<HasilCekSubsidi['hasil'], string> = {
    mungkin_memenuhi: 'Kalian mungkin bisa ikut KPR subsidi, asal belum punya rumah.',
    tidak_memenuhi: 'Dengan data sekarang, kalian belum memenuhi syarat KPR subsidi.',
    perlu_dicek: 'Kelayakan KPR subsidi kalian perlu dicek langsung ke BP Tapera.',
  };
  // Kepemilikan rumah tidak pernah diisi pengguna, jadi tidak boleh disebut sudah terpenuhi
  const alasanDariData = alasan.filter((a) => !a.startsWith('Syarat belum memiliki rumah'));
  return [kesimpulan[hasil], ...alasanDariData, 'Ini pengecekan awal, bukan persetujuan bank.'].join(' ');
}

/** "Saya cek dulu ya" tanpa angka: pengguna tidak akan mendapat jawaban lain setelah kalimat itu. */
function hanyaMenjanjikanPemeriksaan(jawaban: string): boolean {
  const menjanjikan =
    /\b(?:saya|aku|kami|kita|akan|biar|mari|izinkan)\b[^.?!]{0,30}\b(?:cek|periksa|hitung|cari|lihat|simulasi|banding)(?:kan)?\b/i.test(jawaban) ||
    /\b(?:tunggu|sebentar)\b/i.test(jawaban);
  const adaHasil = /rp\s?\d|\d\s*(?:%|persen|juta|jt|ribu|rb|bulan|tahun)/i.test(jawaban);
  return menjanjikan && !adaHasil;
}

/** Pembuka seperti "Berdasarkan data sistem," tidak menambah informasi. Sumber sungguhan seperti "data BI" dibiarkan. */
const POLA_PEMBUKA_SISTEM =
  /^\s*(?:berdasarkan|menurut|menjawab dari|dari)\s+(?:(?:data|hitungan|perhitungan)\s+)?(?:sistem|rencana)\b[^,:.\n]{0,40}[,:]\s*(\p{L})/iu;

export function bersihkanFormatTeksPonsel(teks: string): string {
  return teks
    .split(/\r?\n/)
    .filter((baris) => !/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(baris))
    .map((baris) =>
      baris
        .replace(/^\s*#{1,6}\s+/, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/\p{Extended_Pictographic}/gu, '')
        .replace(/[ \t]{2,}/g, ' ')
        .trim(),
    )
    .filter((baris, idx, arr) => baris.length > 0 || (idx > 0 && arr[idx - 1] !== ''))
    .join('\n')
    .replace(POLA_PEMBUKA_SISTEM, (_, hurufPertama: string) => hurufPertama.toUpperCase())
    .replace(/,?\s+menurut (?:data )?sistem\b,?/gi, '')
    .trim();
}

/**
 * Orkestrator Agen AI Multi-Spesialis Sejalan (v2.0):
 * 1. Dewan 3 Sub-Agen (Penjaga Hunian, Mediator Zero-Knowledge, Auditor & Negosiator Vendor)
 * 2. Live SSE Streaming (`onEvent`) untuk pikiran, pemanggilan alat, perisai keamanan, & self-correction
 * 3. Native Tool Calling 14 alat (Agnes AI -> failover Gemini -> Circuit Breaker deterministik)
 * 4. Ko-Pilot Interaktif What-If & Katalog Rumah aktif di semua status dengan Action Chips HITL
 */
export class PengaturAgenSejalan {
  constructor(
    private readonly layanan: LayananSejalan,
    private readonly llm: KlienLlmAbstrak = new PenyediaLlmGanda(),
  ) {}

  /**
   * Membaca biaya di satu balasan vendor dan menyimpannya. Balasan lama yang biayanya sudah tersimpan
   * tidak dibaca ulang, supaya jatah AI tidak terpakai lagi.
   */
  private async bacaBalasan(
    akses: KonteksAkses,
    balasan: BarisPenawaran,
    terbaru: boolean,
    jumlahTamu: number,
    hargaPerTamu: number,
  ) {
    const beriAsal = <B extends ButirBiayaTerbongkar>(biaya: B[]) =>
      biaya.map((b) => ({ ...b, isi_asli: balasan.isi_asli }));
    if (!terbaru && balasan.biaya.length > 0) {
      const lokal = ekstrakBiayaDeterministik(balasan.isi_asli, jumlahTamu);
      return {
        isi_asli: balasan.isi_asli,
        kategori: balasan.kategori,
        biaya: beriAsal(balasan.biaya),
        vendorPenuh: lokal.vendorPenuh,
        terdeteksiInjeksi: lokal.terdeteksiInjeksi,
        penyediaDipakai: 'cadangan_deterministik' as HasilEkstraksiLlm['penyediaDipakai'],
        modeCadangan: false,
      };
    }
    const hasil = await this.llm.ekstrakPenawaran(balasan.isi_asli, jumlahTamu);
    // "Belum termasuk pajak 11%" tanpa harga di balasan yang sama tetap biaya, dihitung dari harga di rencana
    const biaya = hasil.biaya.map((b) => {
      const persen = b.nilai === null ? persenPajakDiKutipan(b) : null;
      if (persen === null) return b;
      return { ...b, nilai: hitungPersenBasisPoin(jumlahTamu * hargaPerTamu, persen * 100) };
    });
    const tersimpan =
      biaya.length > 0 ? await this.layanan.simpanBiaya(akses, balasan.id, biaya) : [];
    return {
      ...hasil,
      isi_asli: balasan.isi_asli,
      kategori: balasan.kategori,
      biaya: beriAsal(tersimpan),
    };
  }

  /** Satu pertanyaan yang sama untuk beberapa vendor, supaya harganya bisa dibandingkan. */
  private async susunPesanKelompok(
    akses: KonteksAkses,
    rencana: RencanaLengkapInternal,
    vendor: BarisVendor[],
    jumlahTamu: number,
    syaratWajib: string[],
    catat: PencatatLangkah,
  ) {
    const mulai = Date.now();
    const cadangan = `Halo ${PENANDA_NAMA_VENDOR}, kami berencana mengadakan acara pernikahan untuk sekitar ${jumlahTamu} tamu di ${rencana.kota_kab}. Mohon rincian harga paket beserta seluruh biaya tambahan (pajak, jasa layanan, listrik/genset, lembur, atau biaya vendor luar) secara tertulis. Terima kasih.`;
    const drafAi = this.llm.susunPesanPersonal
      ? await this.llm.susunPesanPersonal({
          vendorNama: PENANDA_NAMA_VENDOR,
          kategori: 'katering',
          kotaKab: rencana.kota_kab,
          jumlahTamu,
          syaratWajib,
          fallback: cadangan,
        })
      : { isi: cadangan, penyediaDipakai: 'cadangan_deterministik' as const, modeCadangan: true };
    const templat = pastikanPesanBebasRahasia(drafAi.isi, rencana, akses.userId, cadangan);
    const templatUtuh = isiUntukVendor(templat, '') === null ? cadangan : templat;

    const draf = await this.layanan.buatDrafKelompok(akses, rencana.id, {
      jumlah_tamu: jumlahTamu,
      pesan: vendor.map((v) => ({
        vendor: v,
        isi: templatUtuh.replaceAll(PENANDA_NAMA_VENDOR, v.nama),
      })),
    });
    await catat(
      `Menyusun pertanyaan yang sama untuk ${vendor.length} katering tanpa data rahasia`,
      'susun_vendor',
      { vendor: vendor.map((v) => v.nama), jumlah_tamu: jumlahTamu },
      { jumlah_draf: draf.length, status: 'draf', penyedia_draf: drafAi.penyediaDipakai },
      Date.now() - mulai,
      drafAi.modeCadangan ? 'orkestrator_deterministik' : 'tool_call_llm',
      drafAi.modeCadangan,
    );
    return { draf, penyediaDipakai: drafAi.penyediaDipakai, modeCadangan: drafAi.modeCadangan };
  }

  /**
   * Membaca balasan semua vendor di kelompok, lalu kode mengurutkan total sebenarnya. Vendor yang sudah
   * dipilih pasangan tidak diganti. Null bila pasangan hanya bertanya ke satu vendor.
   */
  private async bandingkanVendor(
    akses: KonteksAkses,
    rencana: RencanaLengkapInternal,
    jumlahTamu: number,
    catat: PencatatLangkah,
    kirimAcara: PengirimAcaraAgen,
  ) {
    const awal = await this.layanan.vendorDibandingkan(akses, rencana, jumlahTamu);
    if (!awal) return null;

    await kirimAcara({
      tipe: 'pikiran_agen',
      data: {
        agen: 'auditor_vendor',
        pesan: `Membaca balasan ${awal.daftar.length} katering, lalu membandingkan total sebenarnya untuk ${jumlahTamu} tamu.`,
      },
    });

    const mulai = Date.now();
    const idTerbaru = new Set(awal.daftar.map((v) => v.penawaran_id));
    const balasanTerbaru = (
      await this.layanan.penyimpanan.ambilDaftarPenawaran(akses, rencana.id)
    ).filter((p) => idTerbaru.has(p.id));
    const hasilBaca = await Promise.all(
      balasanTerbaru.map(async (balasan) => {
        if (balasan.biaya.length > 0) {
          // Sudah dibaca AI. Bila jumlah tamu berubah, angkanya cukup dihitung ulang tanpa AI.
          const biayaSekarang = biayaUntukTamu(balasan, jumlahTamu);
          const angka = (daftar: ButirBiayaTerbongkar[]) =>
            daftar.map((b) => `${b.nilai}:${b.perlu_ditanyakan}`).join();
          if (angka(biayaSekarang) !== angka(balasan.biaya)) {
            balasan.biaya = await this.layanan.simpanBiaya(akses, balasan.id, biayaSekarang);
          }
        }
        return this.bacaBalasan(akses, balasan, false, jumlahTamu, rencana.harga_per_tamu);
      }),
    );
    const bacaan = new Map(balasanTerbaru.map((p, i) => [p.id, hasilBaca[i]!]));

    const hasil = (await this.layanan.vendorDibandingkan(akses, rencana, jumlahTamu)) ?? awal;
    const pilihanPasangan = hasil.daftar.find(
      (v) => rencana.vendor_terpilih && namaVendorSama(v.vendor_nama, rencana.vendor_terpilih),
    );
    const terpilih = pilihanPasangan ?? hasil.usulan;
    if (terpilih && !pilihanPasangan) {
      await this.layanan.penyimpanan.pilihVendorRencana(
        akses,
        rencana.id,
        rencana.versi,
        terpilih.vendor_nama,
      );
    }
    const dipakai: VendorDibandingkan | null = terpilih ?? hasil.daftar[0] ?? null;

    await catat(
      `Membandingkan total sebenarnya dari ${hasil.daftar.length} katering untuk ${jumlahTamu} tamu`,
      'bandingkan_vendor_kota',
      { kelompok_id: hasil.kelompok_id, jumlah_tamu: jumlahTamu },
      {
        vendor_diusulkan: hasil.usulan?.vendor_nama ?? null,
        daftar: hasil.daftar.map((v) => ({ vendor: v.vendor_nama, status: v.status, total: v.total })),
      },
      Date.now() - mulai,
      'orkestrator_deterministik',
      hasilBaca.some((b) => b.modeCadangan),
    );
    for (const v of hasil.daftar) {
      await kirimAcara({
        tipe: 'pikiran_agen',
        data: {
          agen: 'auditor_vendor',
          pesan: `${v.vendor_nama}: ${v.total === null ? 'harga belum terbaca' : `${formatRupiah(v.total)}${v.status === 'belum_pasti' ? ', masih ada biaya yang belum pasti' : ''}`}.`,
        },
      });
    }

    const tetapPilihanLama =
      pilihanPasangan !== undefined && hasil.usulan !== null && pilihanPasangan !== hasil.usulan;
    return {
      bacaan,
      dipakai,
      sudahDipilih: terpilih !== null,
      ringkasan: tetapPilihanLama
        ? `Hitungan tetap memakai ${pilihanPasangan.vendor_nama} sesuai pilihan kalian. ${hasil.alasan_usulan}`
        : hasil.alasan_usulan,
    };
  }

  /**
   * Menjalankan AI, lalu membuang kalimat berisi rupiah yang tidak berasal dari data rencana, pertanyaan, atau hasil alat.
   * Ringkasan kosong berarti pemanggil memakai jawaban cadangan dari hitungan sistem.
   */
  private async jalankanLoopTepercaya(
    opsi: Parameters<KlienLlmAbstrak['jalankanLoopAlat']>[0],
  ): Promise<Awaited<ReturnType<KlienLlmAbstrak['jalankanLoopAlat']>>> {
    const nominalTepercaya = new Set<number>();
    kumpulkanNominal(opsi.promptPengguna, nominalTepercaya);
    const loop = await this.llm.jalankanLoopAlat({
      ...opsi,
      eksekutor: async (namaAlat, argumen) => {
        const hasil = await opsi.eksekutor(namaAlat, argumen);
        kumpulkanNominal(hasil, nominalTepercaya);
        return hasil;
      },
    });
    const { teks, pembukaTerbuang } = buangKalimatNominalKarangan(
      bersihkanFormatTeksPonsel(loop.ringkasan),
      nominalTepercaya,
    );
    // Tanpa kalimat pembuka, sisa jawabannya tidak nyambung, jadi dipakai jawaban cadangan yang utuh
    if (pembukaTerbuang) {
      return { ...loop, ringkasan: '', modeCadangan: true, alasanFallback: 'Jawaban AI berisi angka uang yang tidak dikenal.' };
    }
    if (!berisiJawaban(teks)) {
      return { ...loop, ringkasan: '', modeCadangan: true, alasanFallback: loop.alasanFallback ?? 'Jawaban AI kosong.' };
    }
    return { ...loop, ringkasan: teks };
  }

  private async jalankanAlatTervalidasi(
    akses: KonteksAkses,
    rencana: RencanaLengkapInternal,
    namaAlat: NamaAlatAgen,
    argumenMentah: Record<string, unknown>,
    opsi: {
      bolehMutasi: boolean;
      targetTamu: number;
      /** Kalimat asli pengguna, untuk memeriksa angka uang yang diisi AI. */
      teksPengguna: string;
      /** Harga dari katalog yang sudah dibaca AI di percakapan ini, jadi boleh dipakai untuk simulasi. */
      hargaKatalog: Set<number>;
      sumberPemicu?: 'tool_call_llm' | 'orkestrator_deterministik';
      catat: (
        subTugas: string,
        alat: string,
        masukan: unknown,
        hasil: unknown,
        durasiMs: number,
        sumberPemicu: 'tool_call_llm' | 'orkestrator_deterministik',
        modeCadangan?: boolean,
        galat?: string | null,
      ) => Promise<void>;
      kirimAcara: (acara: AcaraStreamAgen) => Promise<void>;
    },
  ): Promise<Record<string, unknown>> {
    const subAgen = deteksiSubAgenDariAlat(namaAlat);
    const sumberPemicu = opsi.sumberPemicu ?? 'tool_call_llm';
    const argumenUntukLog =
      namaAlat === 'cari_referensi_pasar_live' && typeof argumenMentah.kueri === 'string'
        ? { ...argumenMentah, kueri: sanitasiTeksRiwayat(argumenMentah.kueri) }
        : argumenMentah;
    const t = Date.now();
    await opsi.kirimAcara({
      tipe: 'panggil_alat',
      data: {
        agen: subAgen,
        alat: namaAlat,
        ringkasan_argumen: saringObjekSensitif(argumenUntukLog) as Record<string, unknown>,
      },
    });

    // Aturan 2: AI tidak menentukan angka uang. Biaya simulasi hanya dipakai bila pengguna menuliskannya.
    const argumenDiabaikan: string[] = [];
    const biayaDariPengguna = (nama: string, nilai: number | undefined): number | undefined => {
      if (!nilai || nominalDitulisPengguna(opsi.teksPengguna, nilai)) return nilai;
      argumenDiabaikan.push(nama);
      return undefined;
    };
    const pilihAngka = (nama: string, dariAi: number | undefined, dariRencana: number, tepercaya: boolean): number => {
      if (dariAi === undefined || dariAi === dariRencana) return dariRencana;
      if (tepercaya) return dariAi;
      argumenDiabaikan.push(nama);
      return dariRencana;
    };
    const pilihUang = (nama: string, dariAi: number | undefined, dariRencana: number) =>
      pilihAngka(
        nama,
        dariAi,
        dariRencana,
        dariAi !== undefined && (nominalDitulisPengguna(opsi.teksPengguna, dariAi) || opsi.hargaKatalog.has(dariAi)),
      );
    const hargaRumahRencana = rencana.rencana_kpr?.harga_rumah ?? 0;

    let hasil: Record<string, unknown>;
    switch (namaAlat) {
      case 'hitung_skenario': {
        if (!opsi.bolehMutasi) {
          const solusi = await this.layanan.cariSolusiKompromiRencana(akses, rencana.id, {
            target_tamu:
              typeof argumenMentah.jumlah_tamu === 'number'
                ? argumenMentah.jumlah_tamu
                : opsi.targetTamu,
          });
          hasil = solusi as unknown as Record<string, unknown>;
          break;
        }
        alatHitungSkenarioSchema.parse({ ...argumenMentah, rencana_id: rencana.id });
        // Skenario ini tersimpan, jadi angka uang dari argumen LLM tidak dipakai.
        const res = await this.layanan.hitungSkenario(akses, rencana.id, {
          biaya_tambahan: 0,
          persen_pajak_bp: 0,
          biaya_tetap_tambahan: 0,
          biaya_lembur: 0,
        });
        hasil = {
          versi: res.versi,
          cicilan_awal: res.kpr.cicilanAwal,
          cicilan_lanjut: res.kpr.cicilanLanjut,
          lewat_batas_rasio: res.kpr.lewatBatasRasio,
          skenario: res.skenario.map((s) => ({
            label: s.label,
            jumlah_tamu: s.jumlah_tamu,
            biaya_pesta: s.biaya_pesta,
            bulan_menunggu: s.bulan_menunggu,
          })),
        };
        break;
      }
      case 'hitung_kpr': {
        const arg = alatHitungKprSchema.parse(argumenMentah);
        const { profil_dana: profil, rencana_kpr: kpr } = rencana;
        if (!profil || !kpr) {
          throw new GalatAplikasi('DATA_TIDAK_VALID', 'Isi profil dana dan rencana hunian terlebih dahulu.', 400);
        }
        const teks = opsi.teksPengguna;
        const pilihBunga = (nama: string, dariAi: number | undefined, dariRencana: number) =>
          pilihAngka(nama, dariAi, dariRencana, dariAi !== undefined && persenDitulisPengguna(teks, dariAi, dariRencana));
        const pilihTahun = (nama: string, dariAi: number | undefined, dariRencana: number) =>
          pilihAngka(nama, dariAi, dariRencana, dariAi !== undefined && tahunDitulisPengguna(teks, dariAi));

        const adalahSubsidi = kpr.jenis === 'subsidi';
        const hargaRumah = pilihUang('harga_rumah', arg.harga_rumah, hargaRumahRencana);
        const uangMukaPersen = hitungPersenBasisPoin(
          hargaRumah,
          pilihBunga('uang_muka_bp', arg.uang_muka_bp, kpr.uang_muka_bp),
        );
        const uangMuka = pilihUang('uang_muka', arg.uang_muka, uangMukaPersen);
        const pinjaman = pilihUang('pinjaman', arg.pinjaman, Math.max(0, hargaRumah - uangMuka));
        const tenorTahun = pilihTahun('tenor_tahun', arg.tenor_tahun, kpr.tenor_tahun);
        if (tenorMelewatiBatasKprBiasa(kpr.jenis, tenorTahun)) {
          throw new GalatAplikasi('DATA_TIDAK_VALID', PESAN_TENOR_KPR_BIASA, 400);
        }
        const bungaPromoBp = pilihBunga('bunga_promo_bp', arg.bunga_promo_bp, adalahSubsidi ? 500 : kpr.bunga_promo_bp);
        const lamaPromoTahun = pilihTahun(
          'lama_promo_tahun',
          arg.lama_promo_tahun,
          adalahSubsidi ? tenorTahun : kpr.lama_promo_tahun,
        );
        const bungaLanjutBp = pilihBunga('bunga_lanjut_bp', arg.bunga_lanjut_bp, adalahSubsidi ? 500 : kpr.bunga_lanjut_bp);
        const gajiGabungan = pilihUang('gaji_gabungan', arg.gaji_gabungan, profil.gaji_gabungan);
        const cicilanLain = pilihUang('cicilan_lain', arg.cicilan_lain, profil.cicilan_lain);
        hasil = {
          ...hitungKpr({
            pinjaman,
            tenorTahun,
            bungaPromoBp,
            lamaPromoTahun,
            bungaLanjutBp,
            gajiGabungan,
            cicilanLain,
            batasRasioBp: kpr.batas_rasio_bp,
          }),
          dasar_hitung: {
            harga_rumah: hargaRumah,
            pinjaman,
            tenor_tahun: tenorTahun,
            bunga_promo_bp: bungaPromoBp,
            lama_promo_tahun: lamaPromoTahun,
            bunga_lanjut_bp: bungaLanjutBp,
          },
        };
        break;
      }
      case 'cek_kpr_subsidi': {
        const arg = alatCekKprSubsidiSchema.parse({
          wilayah: argumenMentah.wilayah ?? rencana.kota_kab,
          gaji_gabungan:
            argumenMentah.gaji_gabungan ?? rencana.profil_dana?.gaji_gabungan ?? 0,
          status_nikah: argumenMentah.status_nikah ?? 'menikah',
          sudah_punya_rumah: argumenMentah.sudah_punya_rumah ?? false,
          harga_rumah:
            argumenMentah.harga_rumah ?? rencana.rencana_kpr?.harga_rumah ?? 185_000_000,
        });
        hasil = (await this.layanan.cekSubsidi({
          wilayah: arg.wilayah,
          gaji_gabungan: pilihUang('gaji_gabungan', arg.gaji_gabungan, rencana.profil_dana?.gaji_gabungan ?? 0),
          status_nikah: arg.status_nikah,
          punya_rumah: arg.sudah_punya_rumah,
          harga_rumah: pilihUang('harga_rumah', arg.harga_rumah, rencana.rencana_kpr?.harga_rumah ?? 185_000_000),
        })) as unknown as Record<string, unknown>;
        break;
      }
      case 'cari_benturan': {
        alatCariBenturanSchema.parse({ rencana_id: rencana.id });
        hasil = (await this.layanan.cariBenturan(akses, rencana.id)) as unknown as Record<
          string,
          unknown
        >;
        break;
      }
      case 'susun_vendor':
      case 'bandingkan_vendor_kota': {
        const skema =
          namaAlat === 'susun_vendor'
            ? alatSusunVendorSchema
            : alatBandingkanVendorKotaSchema;
        const batasDefault = hitungBatasPestaAcuan(rencana);
        const arg = skema.parse({
          kota_kab: argumenMentah.kota_kab ?? rencana.kota_kab,
          jumlah_tamu: argumenMentah.jumlah_tamu ?? opsi.targetTamu,
          batas_biaya: argumenMentah.batas_biaya ?? batasDefault,
        });
        const batasBiaya = pilihUang('batas_biaya', arg.batas_biaya, batasDefault);
        hasil = (await this.layanan.susunVendor(
          arg.kota_kab,
          arg.jumlah_tamu,
          batasBiaya,
        )) as unknown as Record<string, unknown>;
        break;
      }
      case 'cari_solusi_kompromi': {
        const arg = alatCariSolusiKompromiSchema.parse({
          ...argumenMentah,
          rencana_id: rencana.id,
        });
        hasil = (await this.layanan.cariSolusiKompromiRencana(akses, rencana.id, {
          target_tamu: arg.target_tamu,
          batas_tunggu_bulan: arg.batas_tunggu_bulan,
          harga_rumah: pilihUang('harga_rumah', arg.harga_rumah, hargaRumahRencana),
          jenis_hunian: arg.jenis_hunian,
          biaya_tetap_tambahan: biayaDariPengguna('biaya_tambahan', arg.biaya_tambahan),
        })) as unknown as Record<string, unknown>;
        break;
      }
      case 'cari_katalog_rumah': {
        const arg = alatCariKatalogRumahSchema.parse(argumenMentah);
        const katalog = this.layanan.cariKatalogRumah({
          kota_kab: arg.kota_kab,
          kondisi: arg.kondisi,
          tipe_rumah: arg.tipe_rumah,
          harga_maks: arg.harga_maks,
          skema: arg.skema,
          kamar_tidur_min: arg.kamar_tidur_min,
        });
        for (const { harga_min, harga_maks } of katalog.daftar.slice(0, MAKS_RUMAH_UNTUK_AI)) {
          for (const harga of [harga_min, harga_maks, Math.round((harga_min + harga_maks) / 2)]) {
            opsi.hargaKatalog.add(harga);
          }
        }
        hasil = {
          status_ketersediaan: katalog.status_ketersediaan,
          jumlah: katalog.jumlah,
          ringkasan_rentang: katalog.ringkasan_rentang,
          daftar: katalog.daftar.slice(0, MAKS_RUMAH_UNTUK_AI),
        };
        break;
      }
      case 'bandingkan_skema_beli_rumah': {
        const arg = alatBandingkanSkemaRumahSchema.parse({
          ...argumenMentah,
          rencana_id: rencana.id,
        });
        hasil = (await this.layanan.komparasiSkemaHunian(akses, rencana.id, {
          harga_rumah: pilihUang('harga_rumah', arg.harga_rumah, hargaRumahRencana),
          kondisi_rumah: arg.kondisi_rumah,
          biaya_pesta: biayaDariPengguna('biaya_pesta', arg.biaya_pesta),
          tenor_cash_bertahap_bulan: arg.tenor_cash_bertahap_bulan,
        })) as unknown as Record<string, unknown>;
        break;
      }
      case 'susun_balasan_negosiasi': {
        const arg = alatSusunBalasanNegosiasiSchema.parse({
          ...argumenMentah,
          rencana_id: rencana.id,
        });
        hasil = (await this.layanan.auditPenawaranDanNegosiasi(akses, rencana.id, {
          penawaran_id: arg.penawaran_id,
          nada: arg.nada,
        })) as unknown as Record<string, unknown>;
        break;
      }
      case 'cari_referensi_pasar_live': {
        const arg = alatCariReferensiPasarLiveSchema.parse(argumenMentah);
        hasil = (await this.layanan.cariReferensiPasarLive({
          kueri: arg.kueri,
          topik: arg.topik,
          wilayah: arg.wilayah,
        })) as unknown as Record<string, unknown>;
        break;
      }
      case 'baca_penawaran': {
        const arg = alatBacaPenawaranSchema.parse(argumenMentah);
        const pn = await this.layanan.penyimpanan.ambilPenawaranById(
          akses,
          arg.penawaran_id,
        );
        if (!pn) {
          throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Penawaran tidak ditemukan.', 404);
        }
        hasil = {
          penawaran_id: pn.id,
          vendor_nama: pn.vendor_nama,
          isi_asli: pn.isi_asli,
        };
        break;
      }
      case 'simpan_biaya': {
        if (!opsi.bolehMutasi) {
          throw new GalatAplikasi(
            'TIDAK_BERWENANG',
            'Ko-Pilot simulasi tidak diizinkan mengubah data penawaran secara langsung.',
            403,
          );
        }
        const arg = alatSimpanBiayaSchema.parse(argumenMentah);
        const tersimpan = await this.layanan.simpanBiaya(
          akses,
          arg.penawaran_id,
          arg.daftar_biaya,
        );
        hasil = { jumlah_tersimpan: tersimpan.length, biaya: tersimpan };
        break;
      }
      case 'kirim_permintaan': {
        if (!opsi.bolehMutasi) {
          throw new GalatAplikasi(
            'TIDAK_BERWENANG',
            'Ko-Pilot tidak diizinkan mengirim pesan ke vendor tanpa gerbang persetujuan manusia.',
            403,
          );
        }
        const arg = alatKirimPermintaanSchema.parse(argumenMentah);
        hasil = (await this.layanan.kirimPesan(
          akses,
          arg.pesan_id,
          arg.kunci_idempoten,
        )) as unknown as Record<string, unknown>;
        break;
      }
      case 'kunci_rencana': {
        if (!opsi.bolehMutasi) {
          throw new GalatAplikasi(
            'TIDAK_BERWENANG',
            'Ko-Pilot tidak diizinkan mengunci rencana tanpa tombol manusia.',
            403,
          );
        }
        const arg = alatKunciRencanaSchema.parse({
          ...argumenMentah,
          rencana_id: rencana.id,
        });
        hasil = (await this.layanan.kunciRencana(
          akses,
          arg.rencana_id,
          arg.versi,
        )) as unknown as Record<string, unknown>;
        break;
      }
    }

    if (argumenDiabaikan.length > 0) {
      hasil = {
        ...hasil,
        catatan_argumen: `${argumenDiabaikan.join(', ')} diabaikan karena tidak ditulis pengguna. Hitungan memakai angka dari rencana.`,
      };
    }

    const durasi = Date.now() - t;
    await opsi.catat(
      `Eksekusi alat ${namaAlat} oleh sub-agen ${subAgen}`,
      namaAlat,
      argumenUntukLog,
      hasil,
      durasi,
      sumberPemicu,
      false,
    );
    await opsi.kirimAcara({
      tipe: 'hasil_alat',
      data: {
        agen: subAgen,
        alat: namaAlat,
        durasi_ms: durasi,
        sumber_pemicu: sumberPemicu,
        ringkasan_hasil: saringObjekSensitif(hasil) as Record<string, unknown>,
      },
    });

    return hasil;
  }

  async jalankanLangkah(
    akses: KonteksAkses,
    rencanaId: string,
    opsi: {
      instruksi?: string;
      jumlah_tamu?: number;
      jumlah_vendor?: number;
      vendor_ids?: string[];
      vendor_pilihan?: {
        vendor_nama: string;
        kategori?: KategoriVendor;
        saluran?: SaluranPesan;
        email_tujuan?: string;
      };
    } = {},
    onEvent?: PengirimAcaraAgen,
  ): Promise<HasilLangkahAgen> {
    const kirimAcara = async (acara: AcaraStreamAgen) => {
      if (onEvent) await onEvent(acara);
    };

    const rencana = await this.layanan.penyimpanan.ambilRencanaLengkap(
      akses,
      rencanaId,
    );
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }

    const statusAwal = rencana.status as StatusRencana;
    const targetTamu = opsi.jumlah_tamu ?? rencana.target_tamu;
    const subTugasDijalankan: HasilLangkahAgen['sub_tugas_dijalankan'] = [];
    let urutanLangkah = 0;

    const mulaiLangkah = () =>
      kirimAcara({
        tipe: 'langkah_mulai',
        data: {
          mode: 'orkestrator',
          status_awal: statusAwal,
          target_tamu: targetTamu,
          kota_kab: rencana.kota_kab,
          skema_hunian: rencana.rencana_kpr?.jenis ?? 'biasa',
        },
      });

    const catat = async (
      subTugas: string,
      alat: string,
      masukan: unknown,
      hasil: unknown,
      durasiMs: number,
      sumberPemicu: 'tool_call_llm' | 'orkestrator_deterministik',
      modeCadangan = false,
      galat: string | null = null,
    ) => {
      urutanLangkah += 1;
      await this.layanan.penyimpanan.catatRiwayatAgen({
        rencana_id: rencanaId,
        langkah_ke: urutanLangkah,
        sub_tugas: subTugas,
        alat,
        masukan: saringObjekSensitif(masukan),
        hasil: saringObjekSensitif({
          ...((hasil as Record<string, unknown>) ?? {}),
          sumber_pemicu: sumberPemicu,
        }),
        durasi_ms: durasiMs,
        mode_cadangan: modeCadangan,
        galat,
      });
      subTugasDijalankan.push({
        langkah_ke: urutanLangkah,
        sub_tugas: subTugas,
        alat,
        durasi_ms: durasiMs,
        sumber_pemicu: sumberPemicu,
        mode_cadangan: modeCadangan,
      });
    };

    const hargaKatalog = new Set<number>();
    const eksekutor = (namaAlat: NamaAlatAgen, arg: Record<string, unknown>) =>
      this.jalankanAlatTervalidasi(akses, rencana, namaAlat, arg, {
        bolehMutasi: true,
        hargaKatalog,
        targetTamu,
        teksPengguna: opsi.instruksi ?? '',
        catat,
        kirimAcara,
      });

    // 1. DRAF -> Dewan 3 Sub-Agen (Penjaga Hunian + Mediator Pasangan + Preview Auditor) -> MENUNGGU_BATAS
    if (statusAwal === 'DRAF') {
      await this.layanan.pakaiKuotaAi(akses.userId);
      await mulaiLangkah();
      const profil = rencana.profil_dana;
      const kpr = rencana.rencana_kpr;
      const { dijagaWajib, bisaDitawar } = ekstrakSyaratPihak(rencana);

      await kirimAcara({
        tipe: 'sub_agen',
        data: {
          agen: 'penjaga_hunian',
          judul: 'Agen Penjaga Hunian & KPR/Cash',
          status: 'bekerja',
        },
      });
      await kirimAcara({
        tipe: 'pikiran_agen',
        data: {
          agen: 'penjaga_hunian',
          pesan: `Menganalisis ${targetTamu} tamu di ${rencana.kota_kab} terhadap rencana hunian (${kpr?.jenis ?? 'biasa'}, tipe ${kpr?.tipe_rumah ?? '45/72'}) dan mencari titik kompromi optimal.`,
        },
      });

      const loopLlm = await this.jalankanLoopTepercaya({
        promptSistem: `Kamu adalah Dewan Agen Sejalan (Penjaga Hunian + Mediator Pasangan).
ATURAN MUTLAK:
1. DILARANG menghitung uang sendiri. WAJIB panggil \`hitung_skenario\`, \`cari_benturan\`, dan \`cari_solusi_kompromi\` (serta \`cek_kpr_subsidi\` atau \`bandingkan_skema_beli_rumah\` bila relevan).
2. Jangan pernah menyebut atau menebak nominal batas_rahasia.
3. Tulis ringkasan tajam dalam 2-3 kalimat saja, tanpa daftar poin, dalam bahasa Indonesia sederhana yang menyoroti dampak ke rumah dan opsi kompromi terbaik, lalu ingatkan bahwa rencana menunggu persetujuan kedua calon. Jangan pakai Markdown atau emoji.
4. ${ATURAN_ANGKA_SISTEM}
5. ${ATURAN_GAYA}
6. ${ATURAN_SYARAT_PIHAK}`,
        promptPengguna: `rencana_id: ${rencanaId}
kota_kab: ${rencana.kota_kab}
target_tamu: ${targetTamu}
harga_per_tamu: ${rencana.harga_per_tamu}
biaya_gedung: ${rencana.biaya_gedung ?? 0}
kebutuhan_lain: ${rencana.kebutuhan_lain}
${barisTotalPesta(rencana, targetTamu)}
batas_tunggu_bulan: ${rencana.batas_tunggu_bulan}
skema_hunian: ${kpr?.jenis ?? 'biasa'} (${kpr?.kondisi_rumah ?? 'baru_developer'}, tipe ${kpr?.tipe_rumah ?? '45/72'})
gaji_gabungan: ${profil?.gaji_gabungan ?? 0}
harga_rumah: ${kpr?.harga_rumah ?? 0}
${barisRumahResmi(rencana, targetTamu)}
${blokSyaratPihak('Syarat wajib', dijagaWajib)}
${blokSyaratPihak('Bisa ditawar', bisaDitawar)}
Instruksi pengguna: ${opsi.instruksi ?? 'Analisis kondisi awal, hitung 3 skenario pesta, cek benturan, dan cari titik kompromi optimal.'}`,
        alatDiizinkan: [
          'hitung_skenario',
          'cari_benturan',
          'cek_kpr_subsidi',
          'cari_solusi_kompromi',
          'bandingkan_skema_beli_rumah',
          'cari_katalog_rumah',
        ],
        eksekutor,
        maksIterasi: 4,
      });

      const dipanggil = new Set(loopLlm.alatDipanggil.map((a) => a.nama));
      let hasilSkenarioData: Record<string, unknown> | undefined;
      if (!dipanggil.has('hitung_skenario')) {
        const t1 = Date.now();
        const res = await this.layanan.hitungSkenario(akses, rencanaId, {
          harga_per_tamu: rencana.harga_per_tamu,
          biaya_gedung: rencana.biaya_gedung ?? 0,
          kebutuhan_lain: rencana.kebutuhan_lain,
          biaya_tambahan: 0,
          persen_pajak_bp: 0,
          biaya_tetap_tambahan: 0,
          biaya_lembur: 0,
        });
        hasilSkenarioData = { skenario: res.skenario, kpr: res.kpr };
        await catat(
          `Menghitung skenario pesta (${targetTamu} tamu) dan cicilan hunian`,
          'hitung_skenario',
          { rencana_id: rencanaId, target_tamu: targetTamu },
          { jumlah_skenario: res.skenario.length, cicilan_lanjut: res.kpr.cicilanLanjut },
          Date.now() - t1,
          'orkestrator_deterministik',
          loopLlm.modeCadangan,
        );
        await kirimAcara({
          tipe: 'hasil_alat',
          data: {
            agen: 'penjaga_hunian',
            alat: 'hitung_skenario',
            durasi_ms: Date.now() - t1,
            sumber_pemicu: 'orkestrator_deterministik',
            ringkasan_hasil: {
              jumlah_skenario: res.skenario.length,
              cicilan_lanjut: res.kpr.cicilanLanjut,
            },
          },
        });
      }

      // Pastikan solver kompromi & perbandingan skema hunian tersedia untuk Dewan 3 Sub-Agen
      const tSol = Date.now();
      const solusiKompromi = await this.layanan.cariSolusiKompromiRencana(akses, rencanaId, {
        target_tamu: targetTamu,
      });
      if (!dipanggil.has('cari_solusi_kompromi')) {
        await catat(
          'Menjalankan solver kompromi (batas tamu maksimal aman, setoran, & uji tahan bunga +2%)',
          'cari_solusi_kompromi',
          { rencana_id: rencanaId, target_tamu: targetTamu },
          {
            tamu_maks_aman: solusiKompromi.jalur_tamu_optimal.jumlah_tamu_maksimal_aman,
            aman_bunga_plus_2: solusiKompromi.kondisi_saat_ini.aman_saat_bunga_naik_2_persen,
          },
          Date.now() - tSol,
          'orkestrator_deterministik',
          loopLlm.modeCadangan,
        );
      }

      const komparasiSkema = await this.layanan.komparasiSkemaHunian(akses, rencanaId);
      const tRumah = Date.now();
      const rumahTerdekat = await this.layanan.rumahTerdekat(akses, rencanaId);
      const rumahTarget =
        rumahTerdekat.pilihan.find((p) => p.jumlah_tamu === targetTamu) ?? rumahTerdekat.pilihan[0];
      const rumahPertamaTerdekat = rumahTarget?.rumah[0];
      // Jumlah tamu yang diminta bisa tidak ada di skenario, jadi sebut jumlah tamu yang benar-benar dihitung
      const tamuRumah = rumahTarget?.jumlah_tamu ?? targetTamu;
      await catat(
        'Mencari rumah yang masih terjangkau setelah pesta',
        'cari_katalog_rumah',
        { rencana_id: rencanaId, target_tamu: tamuRumah },
        {
          jumlah_katalog: rumahTerdekat.jumlah_katalog,
          jumlah_terjangkau: rumahTarget?.jumlah_terjangkau ?? 0,
        },
        Date.now() - tRumah,
        'orkestrator_deterministik',
        loopLlm.modeCadangan,
      );

      await kirimAcara({
        tipe: 'sub_agen',
        data: {
          agen: 'penjaga_hunian',
          judul: 'Agen Penjaga Hunian & KPR/Cash',
          status: 'selesai',
          ringkasan: solusiKompromi.jalur_tamu_optimal.ringkasan,
        },
      });

      await kirimAcara({
        tipe: 'sub_agen',
        data: {
          agen: 'mediator_pasangan',
          judul: 'Agen Mediator Pasangan (Zero-Knowledge)',
          status: 'bekerja',
        },
      });
      const tBen = Date.now();
      const hasilBenturan = await this.layanan.cariBenturan(akses, rencanaId);
      if (!dipanggil.has('cari_benturan')) {
        await catat(
          'Memeriksa benturan syarat pasangan dan batas hunian tanpa membuka batas rahasia',
          'cari_benturan',
          { rencana_id: rencanaId },
          { jumlah_benturan: hasilBenturan.benturan.length },
          Date.now() - tBen,
          'orkestrator_deterministik',
          loopLlm.modeCadangan,
        );
      }

      await kirimAcara({
        tipe: 'sub_agen',
        data: {
          agen: 'mediator_pasangan',
          judul: 'Agen Mediator Pasangan (Zero-Knowledge)',
          status: 'selesai',
          ringkasan:
            hasilBenturan.benturan.length === 0
              ? 'Tidak ada benturan antara biaya pesta dan rencana hunian. Peringatan batas dana pribadi hanya tampil untuk pemiliknya.'
              : `Ditemukan ${hasilBenturan.benturan.length} benturan; kompromi disiapkan tanpa membocorkan batas pribadi siapa pun.`,
        },
      });

      const rencanaTerkini = await this.layanan.penyimpanan.ambilRencanaLengkap(
        akses,
        rencanaId,
      );
      if (rencanaTerkini?.status === 'DRAF') {
        await this.layanan.penyimpanan.ubahStatusRencana(
          akses,
          rencanaId,
          'MENUNGGU_BATAS',
        );
      }

      const statusHunian: DewanAgenRingkas['penjaga_hunian']['status'] =
        !solusiKompromi.kondisi_saat_ini.sanggup_dibayar ||
        solusiKompromi.kondisi_saat_ini.lewat_batas_rasio
          ? 'bahaya'
          : solusiKompromi.kondisi_saat_ini.lewat_batas_tunggu ||
              !solusiKompromi.kondisi_saat_ini.aman_saat_bunga_naik_2_persen
            ? 'waspada'
            : 'aman';

      const dewanAgen: DewanAgenRingkas = {
        penjaga_hunian: {
          judul: 'Agen Penjaga Hunian & KPR/Cash',
          status: statusHunian,
          ringkasan: solusiKompromi.jalur_tamu_optimal.ringkasan,
          temuan_angka: [
            `Biaya acuan ${targetTamu} tamu: ${formatRupiah(solusiKompromi.kondisi_saat_ini.biaya_pesta)} (siap dana rumah ${solusiKompromi.kondisi_saat_ini.bulan_menunggu ?? '?'} bulan)`,
            solusiKompromi.jalur_tahan_bunga_floating.ringkasan,
            `Skema hunian paling layak saat ini: ${komparasiSkema.rekomendasi_terbaik.replace('_', ' ')}`,
            rumahPertamaTerdekat
              ? `Rumah terdekat setelah pesta ${tamuRumah} tamu: tipe ${rumahPertamaTerdekat.tipe_rumah} di ${rumahPertamaTerdekat.kota_kab}, sampai ${formatRupiah(rumahPertamaTerdekat.harga_acuan)}`
              : `Belum ada rumah di katalog yang terjangkau setelah pesta ${tamuRumah} tamu`,
          ],
          rekomendasi_utama: solusiKompromi.jalur_tamu_optimal.ringkasan,
        },
        mediator_pasangan: {
          judul: 'Agen Mediator Pasangan (Zero-Knowledge)',
          privasi_terjaga: true,
          ringkasan:
            hasilBenturan.benturan.length > 0
              ? `Terdeteksi ${hasilBenturan.benturan.length} benturan anggaran/syarat. Solusi kompromi menjaga hal wajib setiap pihak tanpa pernah membuka nominal batas pribadi.`
              : 'Biaya pesta selaras dengan rencana hunian. Peringatan batas dana pribadi hanya tampil untuk pemiliknya.',
          dijaga_wajib: dijagaWajib.slice(0, 6),
          kompromi_ditawarkan: [
            ...bisaDitawar.slice(0, 4),
            solusiKompromi.jalur_hemat_biaya_pesta.ringkasan,
          ],
          benturan_terdeteksi: hasilBenturan.benturan.length,
        },
        auditor_vendor: {
          judul: 'Agen Auditor & Negosiator Vendor',
          perisai_injeksi_aktif: true,
          ringkasan:
            'Siap membandingkan vendor Jabodetabek dan menyusun pertanyaan jebakan biaya tersembunyi begitu kedua calon menyetujui batas pesta.',
          pertanyaan_wajib: [
            'Pastikan pajak & jasa layanan (10%–15%) dicantumkan tertulis sebelum DP.',
            'Pastikan batas jam acara, daya listrik, dan aturan vendor luar tidak memicu biaya tak terduga.',
          ],
        },
      };

      const aksiDisarankan = buatAksiDariSolver(rencana, solusiKompromi);

      await kirimAcara({
        tipe: 'gerbang_manusia',
        data: {
          gerbang: 'batas_pesta',
          pesan:
            'Agen berhenti di Gerbang Persetujuan #1. Kedua calon pengantin wajib menyetujui batas pesta sebelum agen menghubungi vendor.',
        },
      });

      const ringkasanFallback = `Dewan 3 Sub-Agen selesai menganalisis target ${targetTamu} tamu & hunian ${kpr?.tipe_rumah ?? '45/72'}. ${solusiKompromi.jalur_tamu_optimal.ringkasan} Menunggu persetujuan kedua calon.`;
      const hasilAkhir: HasilLangkahAgen = {
        rencana_id: rencanaId,
        status_awal: statusAwal,
        status_akhir: 'MENUNGGU_BATAS',
        versi: rencanaTerkini?.versi ?? rencana.versi,
        berhenti_di_gerbang_manusia: true,
        gerbang_menunggu: 'batas_pesta',
        sub_tugas_dijalankan: subTugasDijalankan,
        ringkasan: loopLlm.ringkasan || ringkasanFallback,
        penyedia_ai: loopLlm.penyediaDipakai,
        mode_cadangan: loopLlm.modeCadangan,
        dewan_agen: dewanAgen,
        aksi_disarankan: aksiDisarankan,
        data: {
          skenario:
            hasilSkenarioData?.skenario ??
            rencanaTerkini?.skenario.map((s) => denganBenturanPribadi(rencanaTerkini, akses.userId, s)) ??
            [],
          benturan: hasilBenturan.benturan,
          solusi_kompromi: solusiKompromi,
          komparasi_skema_hunian: komparasiSkema,
          rumah_terdekat: rumahTerdekat,
        },
      };

      await kirimAcara({
        tipe: 'selesai',
        data: hasilAkhir as unknown as Record<string, unknown>,
      });
      return hasilAkhir;
    }

    // 2. MENUNGGU_BATAS -> Berhenti keras + tetap beri opsi kompromi & sarankan Ko-Pilot (tanpa potong kuota AI)
    if (statusAwal === 'MENUNGGU_BATAS') {
      await mulaiLangkah();
      const solusi = await this.layanan.cariSolusiKompromiRencana(akses, rencanaId);
      const hasil: HasilLangkahAgen = {
        rencana_id: rencanaId,
        status_awal: statusAwal,
        status_akhir: statusAwal,
        versi: rencana.versi,
        berhenti_di_gerbang_manusia: true,
        gerbang_menunggu: 'batas_pesta',
        sub_tugas_dijalankan: [],
        ringkasan:
          'Agen berhenti di gerbang persetujuan manusia. Kedua calon wajib menyetujui batas pesta — atau gunakan Ko-Pilot Tanya (/agen/tanya) untuk simulasi kompromi/rumah dulu.',
        penyedia_ai: 'cadangan_deterministik',
        mode_cadangan: false,
        aksi_disarankan: buatAksiDariSolver(rencana, solusi),
        data: { solusi_kompromi: solusi },
      };
      await kirimAcara({
        tipe: 'gerbang_manusia',
        data: { gerbang: 'batas_pesta', pesan: hasil.ringkasan },
      });
      await kirimAcara({ tipe: 'selesai', data: hasil as unknown as Record<string, unknown> });
      return hasil;
    }

    // 3. MENYUSUN_PESAN -> Auditor Vendor bandingkan multi-vendor / terima pilihan manusia + tulis draf personal AI -> BERHENTI di MENUNGGU_IZIN_KIRIM
    if (statusAwal === 'MENYUSUN_PESAN') {
      const { dijagaWajib } = ekstrakSyaratPihak(rencana);
      const batasPestaAcuan = hitungBatasPestaAcuan(rencana);

      // Validasi pilihan manusia lebih dulu supaya tidak memotong kuota atau memanggil AI untuk permintaan yang ditolak
      if (opsi.vendor_pilihan) {
        if (opsi.vendor_pilihan.saluran === 'email_resend' && !opsi.vendor_pilihan.email_tujuan) {
          throw new GalatAplikasi(
            'DATA_TIDAK_VALID',
            'Alamat email vendor wajib diisi untuk pengiriman lewat email.',
            400,
          );
        }
      }

      let vendorDipilihList: BarisVendor[] | null = null;
      if (opsi.vendor_ids && opsi.vendor_ids.length > 0) {
        const idUnik = [...new Set(opsi.vendor_ids)];
        const hasilAmbil = await Promise.all(
          idUnik.map((id) => this.layanan.penyimpanan.ambilVendorById(id)),
        );
        if (hasilAmbil.some((v) => !v)) {
          throw new GalatAplikasi(
            'TIDAK_DITEMUKAN',
            'Vendor yang dipilih tidak ditemukan.',
            404,
          );
        }
        const daftar = hasilAmbil as BarisVendor[];
        if (!rencana.mode_demo && daftar.some((v) => v.simulasi)) {
          throw new GalatAplikasi(
            'DATA_TIDAK_VALID',
            'Vendor simulasi hanya tersedia untuk rencana contoh. Pada rencana nyata, pilih vendor sungguhan lewat opsi vendor pilihan.',
            400,
          );
        }
        const kotaRencana = rencana.kota_kab.trim().toLowerCase();
        if (daftar.some((v) => v.kota_kab.trim().toLowerCase() !== kotaRencana)) {
          throw new GalatAplikasi(
            'DATA_TIDAK_VALID',
            'Semua vendor yang dipilih harus berada di kota rencana saat ini.',
            400,
          );
        }
        if (
          daftar.length > 1 &&
          (!rencana.mode_demo || daftar.some((v) => v.kategori !== 'katering'))
        ) {
          throw new GalatAplikasi(
            'DATA_TIDAK_VALID',
            'Bertanya ke beberapa vendor sekaligus hanya tersedia untuk katering simulasi di rencana contoh.',
            400,
          );
        }
        vendorDipilihList = daftar;
      }

      await this.layanan.pakaiKuotaAi(akses.userId);
      await mulaiLangkah();

      const manusiaSudahMemilih = Boolean(opsi.vendor_pilihan || vendorDipilihList);

      await kirimAcara({
        tipe: 'sub_agen',
        data: {
          agen: 'auditor_vendor',
          judul: 'Agen Auditor & Negosiator Vendor',
          status: 'bekerja',
        },
      });
      await kirimAcara({
        tipe: 'pikiran_agen',
        data: {
          agen: 'auditor_vendor',
          pesan: manusiaSudahMemilih
            ? `Menyusun draf permintaan penawaran personal untuk vendor pilihan kalian di ${rencana.kota_kab} (${targetTamu} tamu) tanpa bocoran batas rahasia.`
            : `Membandingkan beberapa kandidat vendor di ${rencana.kota_kab} untuk ${targetTamu} tamu dan menyusun pesan permintaan penawaran personal tanpa bocoran batas rahasia.`,
        },
      });

      // Lewati loop perbandingan AI bila manusia sudah memilih vendor secara eksplisit (hemat waktu & ringkasan akurat)
      const loopLlm = manusiaSudahMemilih
        ? null
        : await this.jalankanLoopTepercaya({
            promptSistem: `Kamu adalah Agen Auditor & Negosiator Vendor Sejalan. Panggil alat \`susun_vendor\` untuk membandingkan kandidat vendor di kota pengguna. Jangan pernah mengirim pesan tanpa izin manusia dan jangan sebut batas rahasia.`,
            promptPengguna: `kota_kab: ${rencana.kota_kab}, jumlah_tamu: ${targetTamu}, batas_biaya: ${batasPestaAcuan}. Instruksi: ${opsi.instruksi ?? 'Bandingkan kandidat vendor simulasi terbaik.'}`,
            alatDiizinkan: ['susun_vendor', 'bandingkan_vendor_kota'],
            eksekutor,
            maksIterasi: 2,
          });

      const paketVendor = await this.layanan.susunVendor(
        rencana.kota_kab,
        targetTamu,
        batasPestaAcuan,
      );

      if (
        loopLlm &&
        !loopLlm.alatDipanggil.some(
          (a) => a.nama === 'susun_vendor' || a.nama === 'bandingkan_vendor_kota',
        )
      ) {
        await catat(
          'Membandingkan kombinasi dan kandidat multi-vendor sesuai kota & anggaran',
          'susun_vendor',
          { kota_kab: rencana.kota_kab, jumlah_tamu: targetTamu, batas_biaya: batasPestaAcuan },
          {
            jumlah_kombinasi: paketVendor.kombinasi.length,
            jumlah_vendor_kandidat: paketVendor.vendor_simulasi.length,
          },
          1,
          'orkestrator_deterministik',
          loopLlm.modeCadangan,
        );
      }

      const kirimHasilKelompok = async (daftarVendor: BarisVendor[]) => {
        const hasil = await this.susunPesanKelompok(
          akses,
          rencana,
          daftarVendor,
          targetTamu,
          dijagaWajib,
          catat,
        );
        const namaVendor = hasil.draf.map((p) => p.vendor_nama_bebas).join(', ');
        const pesanGerbang = `Pesan untuk ${hasil.draf.length} katering di ${rencana.kota_kab} sudah siap: ${namaVendor}. Pertanyaannya sama supaya harganya bisa dibandingkan. Pesan baru dikirim setelah kedua calon setuju.`;
        await kirimAcara({
          tipe: 'sub_agen',
          data: {
            agen: 'auditor_vendor',
            judul: 'Agen Auditor & Negosiator Vendor',
            status: 'selesai',
            ringkasan: `Draf untuk ${hasil.draf.length} katering siap diperiksa.`,
          },
        });
        await kirimAcara({
          tipe: 'gerbang_manusia',
          data: { gerbang: 'pesan_vendor', pesan: pesanGerbang },
        });
        const hasilKelompok: HasilLangkahAgen = {
          rencana_id: rencanaId,
          status_awal: statusAwal,
          status_akhir: 'MENUNGGU_IZIN_KIRIM',
          versi: rencana.versi,
          berhenti_di_gerbang_manusia: true,
          gerbang_menunggu: 'pesan_vendor',
          sub_tugas_dijalankan: subTugasDijalankan,
          ringkasan: pesanGerbang,
          penyedia_ai: hasil.penyediaDipakai,
          mode_cadangan: hasil.modeCadangan,
          data: {
            kelompok_id: hasil.draf[0]?.kelompok_id ?? null,
            draf_kelompok: hasil.draf,
            kombinasi: paketVendor.kombinasi,
          },
        };
        await kirimAcara({
          tipe: 'selesai',
          data: hasilKelompok as unknown as Record<string, unknown>,
        });
        return hasilKelompok;
      };

      const kirimHasilTunggal = async (params: {
        vendorId: string | null;
        vendorNama: string;
        kategori: string;
        saluran: SaluranPesan;
        emailTujuan?: string;
        jumlahAlternatif: number;
        catatanTambahan?: string | null;
      }) => {
        const t2 = Date.now();
        const isiFallback = buatIsiFallbackPesan(
          params.vendorNama,
          params.kategori,
          rencana.kota_kab,
          targetTamu,
        );

        const drafAi = this.llm.susunPesanPersonal
          ? await this.llm.susunPesanPersonal({
              vendorNama: params.vendorNama,
              kategori: params.kategori,
              kotaKab: rencana.kota_kab,
              jumlahTamu: targetTamu,
              syaratWajib: dijagaWajib,
              fallback: isiFallback,
            })
          : {
              isi: isiFallback,
              penyediaDipakai: 'cadangan_deterministik' as const,
              modeCadangan: true,
            };

        const isiBebasRahasia = pastikanPesanBebasRahasia(
          drafAi.isi,
          rencana,
          akses.userId,
          isiFallback,
        );
        // Tolak draf bila AI menyisakan bagian kosong seperti [TANGGAL] atau [NAMA PASANGAN]
        const isiPesanBersih = /\[[^\]]*\]/.test(isiBebasRahasia)
          ? isiFallback
          : isiBebasRahasia;
        const drafModeCadangan = drafAi.modeCadangan || isiPesanBersih !== drafAi.isi;
        const penyediaDraf = drafModeCadangan ? 'cadangan_deterministik' : drafAi.penyediaDipakai;

        const draf = await this.layanan.buatDrafPesan(akses, rencanaId, {
          vendor_id: params.vendorId,
          vendor_nama_bebas: params.vendorNama,
          saluran: params.saluran,
          email_tujuan: params.emailTujuan,
          jumlah_tamu: targetTamu,
          isi: isiPesanBersih,
        });

        await catat(
          'Menyusun draf permintaan penawaran personal tanpa data rahasia & membandingkan vendor alternatif',
          'susun_vendor',
          {
            vendor_id: params.vendorId,
            vendor_nama: params.vendorNama,
            kategori: params.kategori,
            jumlah_tamu: targetTamu,
            jumlah_alternatif: params.jumlahAlternatif,
          },
          { pesan_id: draf.id, status: 'draf', penyedia_draf: penyediaDraf },
          Date.now() - t2,
          drafModeCadangan ? 'orkestrator_deterministik' : 'tool_call_llm',
          drafModeCadangan,
        );

        await kirimAcara({
          tipe: 'sub_agen',
          data: {
            agen: 'auditor_vendor',
            judul: 'Agen Auditor & Negosiator Vendor',
            status: 'selesai',
            ringkasan: `Draf personal untuk ${params.vendorNama} siap diperiksa (+ ${params.jumlahAlternatif} vendor pembanding disiapkan).`,
          },
        });
        await kirimAcara({
          tipe: 'gerbang_manusia',
          data: {
            gerbang: 'pesan_vendor',
            pesan:
              'Agen berhenti di Gerbang Persetujuan #2. Pesan TIDAK boleh terkirim sebelum kedua calon menyetujui isi draf.',
          },
        });

        const hasil: HasilLangkahAgen = {
          rencana_id: rencanaId,
          status_awal: statusAwal,
          status_akhir: 'MENUNGGU_IZIN_KIRIM',
          versi: rencana.versi,
          berhenti_di_gerbang_manusia: true,
          gerbang_menunggu: 'pesan_vendor',
          sub_tugas_dijalankan: subTugasDijalankan,
          ringkasan:
            loopLlm?.ringkasan ||
            `Agen Auditor telah menyiapkan draf personal untuk ${params.vendorNama} (${targetTamu} tamu, 0% data rahasia). Menunggu izin kirim dari kedua calon.`,
          penyedia_ai:
            loopLlm && loopLlm.penyediaDipakai !== 'cadangan_deterministik'
              ? loopLlm.penyediaDipakai
              : penyediaDraf,
          mode_cadangan: loopLlm ? loopLlm.modeCadangan || drafModeCadangan : drafModeCadangan,
          data: {
            draf_pesan: draf,
            kombinasi: paketVendor.kombinasi,
            vendor_kandidat: paketVendor.vendor_simulasi.slice(0, 4),
            ...(params.catatanTambahan ? { catatan: params.catatanTambahan } : {}),
          },
        };
        await kirimAcara({ tipe: 'selesai', data: hasil as unknown as Record<string, unknown> });
        return hasil;
      };

      // Prioritas 1: vendor pilihan manual manusia (mis. dari acuan pasar atau vendor nyata)
      if (opsi.vendor_pilihan) {
        return kirimHasilTunggal({
          vendorId: null,
          vendorNama: opsi.vendor_pilihan.vendor_nama,
          kategori: opsi.vendor_pilihan.kategori ?? 'katering',
          saluran:
            opsi.vendor_pilihan.saluran ?? (rencana.mode_demo ? 'simulasi' : 'portal_vendor'),
          emailTujuan: opsi.vendor_pilihan.email_tujuan,
          jumlahAlternatif: paketVendor.vendor_simulasi.length,
        });
      }

      // Prioritas 2: daftar vendor simulasi pilihan manusia
      if (vendorDipilihList) {
        if (vendorDipilihList.length > 1) {
          return kirimHasilKelompok(vendorDipilihList);
        }
        const satu = vendorDipilihList[0]!;
        return kirimHasilTunggal({
          vendorId: satu.id,
          vendorNama: satu.nama,
          kategori: satu.kategori,
          saluran: rencana.mode_demo ? 'simulasi' : 'portal_vendor',
          jumlahAlternatif: Math.max(0, paketVendor.vendor_simulasi.length - 1),
        });
      }

      // Prioritas 3 (perilaku lama): beberapa katering simulasi sekaligus atau vendor pertama
      const jumlahVendorDiminta = opsi.jumlah_vendor ?? 1;
      const kateringKota = paketVendor.vendor_simulasi.filter((v) => v.kategori === 'katering');
      const bisaBeberapaVendor = rencana.mode_demo && kateringKota.length > 1;
      if (jumlahVendorDiminta > 1 && bisaBeberapaVendor) {
        return kirimHasilKelompok(kateringKota.slice(0, jumlahVendorDiminta));
      }
      const catatanSatuVendor =
        jumlahVendorDiminta > 1
          ? rencana.mode_demo
            ? `Belum ada beberapa katering simulasi di ${rencana.kota_kab}, jadi agen menyiapkan satu pesan dulu.`
            : 'Bertanya ke beberapa vendor sekaligus baru tersedia di rencana contoh, jadi agen menyiapkan satu pesan dulu.'
          : null;

      const semuaVendorKota =
        paketVendor.vendor_simulasi.length > 0
          ? paketVendor.vendor_simulasi
          : await this.layanan.penyimpanan.ambilDaftarVendor();
      const vendorDipilih = semuaVendorKota[0];
      if (!vendorDipilih) {
        throw new GalatAplikasi(
          'TIDAK_DITEMUKAN',
          'Belum ada vendor simulasi tersedia.',
          404,
        );
      }

      return kirimHasilTunggal({
        vendorId: vendorDipilih.id,
        vendorNama: vendorDipilih.nama,
        kategori: vendorDipilih.kategori,
        saluran: rencana.mode_demo ? 'simulasi' : 'portal_vendor',
        jumlahAlternatif: Math.max(0, semuaVendorKota.length - 1),
        catatanTambahan: catatanSatuVendor,
      });
    }

    // 4. MENUNGGU_IZIN_KIRIM -> Berhenti keras (tanpa potong kuota AI)
    if (statusAwal === 'MENUNGGU_IZIN_KIRIM') {
      await mulaiLangkah();
      const hasil: HasilLangkahAgen = {
        rencana_id: rencanaId,
        status_awal: statusAwal,
        status_akhir: statusAwal,
        versi: rencana.versi,
        berhenti_di_gerbang_manusia: true,
        gerbang_menunggu: 'pesan_vendor',
        sub_tugas_dijalankan: [],
        ringkasan:
          'Pesan belum boleh dikirim. Agen menunggu persetujuan kedua calon di basis data sebelum tombol kirim diaktifkan.',
        penyedia_ai: 'cadangan_deterministik',
        mode_cadangan: false,
      };
      await kirimAcara({
        tipe: 'gerbang_manusia',
        data: { gerbang: 'pesan_vendor', pesan: hasil.ringkasan },
      });
      await kirimAcara({ tipe: 'selesai', data: hasil as unknown as Record<string, unknown> });
      return hasil;
    }

    // 5. MEMERIKSA_BIAYA -> Auditor Red-Team + Perisai Injeksi + Multi-Iteration Self-Correction Loop (maks 3x) -> MENUNGGU_KUNCI
    if (statusAwal === 'MEMERIKSA_BIAYA') {
      const daftarBalasanAwal = (
        await this.layanan.ambilDaftarPenawaran(akses, rencanaId)
      ).filter((p) => p.dihitung);
      if (daftarBalasanAwal.length === 0) {
        throw new GalatAplikasi(
          'TIDAK_DITEMUKAN',
          'Belum ada penawaran vendor untuk diperiksa.',
          404,
        );
      }

      await this.layanan.pakaiKuotaAi(akses.userId);
      await mulaiLangkah();

      const perbandingan = await this.bandingkanVendor(akses, rencana, targetTamu, catat, kirimAcara);
      // Hitungan memakai harga vendor yang dipilih. Bila hanya bertanya ke satu vendor, tetap harga di rencana.
      const vendorDipakai = perbandingan?.dipakai ?? null;
      const hargaPerTamu = vendorDipakai?.harga_per_tamu ?? rencana.harga_per_tamu;
      const daftarBalasan = perbandingan
        ? (await this.layanan.ambilDaftarPenawaran(akses, rencanaId)).filter((p) => p.dihitung)
        : daftarBalasanAwal;
      const penawaranTerbaru = daftarBalasan[0];
      if (!penawaranTerbaru) {
        throw new GalatAplikasi(
          'TIDAK_DITEMUKAN',
          'Belum ada penawaran vendor untuk diperiksa.',
          404,
        );
      }

      await kirimAcara({
        tipe: 'sub_agen',
        data: {
          agen: 'auditor_vendor',
          judul: 'Agen Auditor & Negosiator Vendor (Red-Team)',
          status: 'bekerja',
        },
      });
      await kirimAcara({
        tipe: 'pikiran_agen',
        data: {
          agen: 'auditor_vendor',
          pesan: `Memindai ${daftarBalasan.length > 1 ? `${daftarBalasan.length} balasan` : 'balasan'} ${penawaranTerbaru.vendor_nama} sebagai data mentah (memeriksa biaya tersembunyi, klausul menggantung, & indikasi prompt injection).`,
        },
      });

      const t1 = Date.now();
      await catat(
        'Membaca teks mentah balasan vendor sebagai data (anti perintah injeksi)',
        'baca_penawaran',
        { penawaran_id: penawaranTerbaru.id },
        {
          panjang_teks: daftarBalasan.reduce((n, p) => n + p.isi_asli.length, 0),
          jumlah_balasan: daftarBalasan.length,
          sumber: penawaranTerbaru.sumber,
        },
        Date.now() - t1,
        'orkestrator_deterministik',
      );

      const t2 = Date.now();
      const bacaan = await Promise.all(
        daftarBalasan.map(
          (balasan, i) =>
            perbandingan?.bacaan.get(balasan.id) ??
            this.bacaBalasan(akses, balasan, i === 0, targetTamu, rencana.harga_per_tamu),
        ),
      );
      const gabungan = gabungkanBacaan(bacaan);
      const biayaTersimpan = gabungan.biaya;
      const hasilEkstrak = {
        vendorPenuh: gabungan.vendorPenuh,
        terdeteksiInjeksi: bacaan.some((b) => b.terdeteksiInjeksi),
        penyediaDipakai: bacaan[0]?.penyediaDipakai ?? 'cadangan_deterministik',
        modeCadangan: bacaan.some((b) => b.modeCadangan),
      };
      await catat(
        'Memvalidasi kutipan asli dan menyimpan rincian biaya terbongkar',
        'simpan_biaya',
        {
          penawaran_id: penawaranTerbaru.id,
          penyedia: hasilEkstrak.penyediaDipakai,
          terdeteksi_injeksi: hasilEkstrak.terdeteksiInjeksi,
        },
        { jumlah_biaya: biayaTersimpan.length, vendor_penuh: hasilEkstrak.vendorPenuh },
        Date.now() - t2,
        hasilEkstrak.modeCadangan ? 'orkestrator_deterministik' : 'tool_call_llm',
        hasilEkstrak.modeCadangan,
      );

      const skorVendor = hitungSkorTransparansiVendor({
        biaya: biayaTersimpan,
        terdeteksiInjeksi: hasilEkstrak.terdeteksiInjeksi,
        vendorPenuh: hasilEkstrak.vendorPenuh,
      });

      await kirimAcara({
        tipe: 'perisai_keamanan',
        data: {
          terdeteksi: hasilEkstrak.terdeteksiInjeksi,
          tingkat_risiko: skorVendor.tingkat_risiko,
          pesan: hasilEkstrak.terdeteksiInjeksi
            ? 'PERISAI AKTIF: Teks vendor mencoba menyisipkan perintah manipulatif — instruksi berbahaya diblokir total dan diperlakukan sebagai data biasa.'
            : `Pemeriksaan keamanan bersih. Skor transparansi vendor: ${skorVendor.skor}/100 (${skorVendor.tingkat_risiko}).`,
        },
      });

      const auditNegosiasi = await this.layanan.auditPenawaranDanNegosiasi(akses, rencanaId, {
        penawaran_id: penawaranTerbaru.id,
        nada: 'sopan_tegas',
      });

      const klasifikasi = klasifikasiBiayaTambahan(biayaTersimpan);

      // Bila penawaran berasal dari vendor gedung, pakai nominal sewa_gedung baru untuk menghitung dampak ke hunian
      const butirSewaGedung =
        penawaranTerbaru.kategori === 'gedung'
          ? biayaTersimpan.find(
              (b) => b.jenis.toLowerCase() === 'sewa_gedung' && b.nilai !== null && b.nilai > 0,
            )
          : undefined;
      const biayaGedungRencana = rencana.biaya_gedung ?? 0;
      const biayaGedungEfektif = butirSewaGedung?.nilai ?? biayaGedungRencana;
      const selisihGedung = biayaGedungEfektif - biayaGedungRencana;
      const biayaGedungBerubah =
        butirSewaGedung !== undefined && biayaGedungEfektif !== biayaGedungRencana;
      const biayaTetapUntukSolver = Math.max(
        0,
        klasifikasi.biayaTetapTambahan + Math.max(0, selisihGedung),
      );

      await kirimAcara({
        tipe: 'sub_agen',
        data: {
          agen: 'auditor_vendor',
          judul: 'Agen Auditor & Negosiator Vendor (Red-Team)',
          status: 'selesai',
          ringkasan: `Skor transparansi ${skorVendor.skor}/100; biaya tambahan ${formatRupiah(klasifikasi.totalTambahanPenuh)}.`,
        },
      });

      // Multi-Iteration Self-Correction Loop (Penjaga Hunian)
      await kirimAcara({
        tipe: 'sub_agen',
        data: {
          agen: 'penjaga_hunian',
          judul: 'Agen Penjaga Hunian (Self-Correction Loop)',
          status: 'bekerja',
        },
      });

      const t3 = Date.now();
      const ulangSkenario = await this.layanan.hitungSkenario(akses, rencanaId, {
        harga_per_tamu: hargaPerTamu,
        biaya_gedung: biayaGedungEfektif,
        kebutuhan_lain: rencana.kebutuhan_lain,
        biaya_tambahan: klasifikasi.totalTambahanPenuh,
        persen_pajak_bp: klasifikasi.persenPajakBp,
        biaya_tetap_tambahan: klasifikasi.biayaTetapTambahan,
        biaya_lembur: klasifikasi.biayaLembur,
      });

      const skenarioTarget = ulangSkenario.skenario[ulangSkenario.skenario.length - 1];
      const skenarioTengah =
        ulangSkenario.skenario[Math.max(0, ulangSkenario.skenario.length - 2)];
      const perluSusunUlang = Boolean(
        hasilEkstrak.vendorPenuh ||
          (skenarioTarget &&
            (skenarioTarget.bulan_menunggu === null ||
              skenarioTarget.bulan_menunggu > rencana.batas_tunggu_bulan)),
      );

      const jejakKoreksi: JejakKoreksiMandiri[] = [];
      let susunUlangKe = rencana.jumlah_susun_ulang;
      const solverPascaVendor = await this.layanan.cariSolusiKompromiRencana(akses, rencanaId, {
        target_tamu: targetTamu,
        harga_per_tamu: hargaPerTamu,
        persen_pajak_bp: klasifikasi.persenPajakBp,
        biaya_tetap_tambahan: biayaTetapUntukSolver,
        biaya_lembur: klasifikasi.biayaLembur,
      });

      if (perluSusunUlang) {
        susunUlangKe = await this.layanan.penyimpanan.tambahSusunUlang(akses, rencanaId);

        const biayaPenuh = skenarioTarget?.biaya_pesta ?? solverPascaVendor.kondisi_saat_ini.biaya_pesta;
        const bulanPenuh = skenarioTarget?.bulan_menunggu ?? solverPascaVendor.kondisi_saat_ini.bulan_menunggu;

        // Iterasi 1: Evaluasi biaya sebenarnya + deteksi lonjakan waktu tunggu
        const tambahanKenaikan = klasifikasi.totalTambahanPenuh + Math.max(0, selisihGedung);
        const it1: JejakKoreksiMandiri = {
          iterasi: 1,
          strategi: hasilEkstrak.vendorPenuh
            ? `Vendor ${penawaranTerbaru.vendor_nama} penuh — otomatis mencari vendor pembanding di ${rencana.kota_kab}`
            : `Audit biaya sebenarnya (+${formatRupiah(tambahanKenaikan)}) melewati batas ${rencana.batas_tunggu_bulan} bulan`,
          biaya_sebelum: biayaPenuh - tambahanKenaikan,
          biaya_sesudah: biayaPenuh,
          bulan_sebelum:
            (skenarioTarget?.detail_hitung as { dampak_kausal?: { bulanSebelum?: number | null } } | undefined)
              ?.dampak_kausal?.bulanSebelum ?? null,
          bulan_sesudah: bulanPenuh,
          lolos_batas: false,
        };
        jejakKoreksi.push(it1);
        await kirimAcara({ tipe: 'revisi_mandiri', data: it1 });

        // Iterasi 2: Pangkas biaya lembur/opsional & negosiasi tambahan
        if (klasifikasi.biayaLembur > 0 || skenarioTengah) {
          // Biaya dan waktu tunggu harus dari hitungan yang sama: jumlah tamu tetap, tanpa lembur
          const tanpaLembur =
            klasifikasi.biayaLembur > 0
              ? (
                  await this.layanan.cariSolusiKompromiRencana(akses, rencanaId, {
                    target_tamu: targetTamu,
                    harga_per_tamu: hargaPerTamu,
                    persen_pajak_bp: klasifikasi.persenPajakBp,
                    biaya_tetap_tambahan: biayaTetapUntukSolver,
                    biaya_lembur: 0,
                  })
                ).kondisi_saat_ini
              : null;
          const biayaIt2 = (tanpaLembur ?? skenarioTengah)?.biaya_pesta ?? biayaPenuh;
          const bulanIt2 = tanpaLembur
            ? tanpaLembur.bulan_menunggu
            : (skenarioTengah?.bulan_menunggu ?? bulanPenuh);
          const it2: JejakKoreksiMandiri = {
            iterasi: 2,
            strategi:
              klasifikasi.biayaLembur > 0
                ? `Pangkas biaya lembur opsional (${formatRupiah(klasifikasi.biayaLembur)}) dengan jadwal selesai sebelum 21.00`
                : `Uji opsi efisiensi menengah (${skenarioTengah?.label ?? 'pengurangan tamu'})`,
            biaya_sebelum: biayaPenuh,
            biaya_sesudah: biayaIt2,
            bulan_sebelum: bulanPenuh,
            bulan_sesudah: bulanIt2,
            lolos_batas:
              bulanIt2 !== null && bulanIt2 <= rencana.batas_tunggu_bulan,
          };
          jejakKoreksi.push(it2);
          await kirimAcara({ tipe: 'revisi_mandiri', data: it2 });
        }

        // Iterasi 3: Goal-seeking solver mencari batas tamu optimal matematis, hanya jika putaran sebelumnya belum lolos
        if (!jejakKoreksi[jejakKoreksi.length - 1]?.lolos_batas) {
          const tamuOpt = solverPascaVendor.jalur_tamu_optimal.jumlah_tamu_maksimal_aman;
          const biayaOpt = solverPascaVendor.jalur_tamu_optimal.biaya_pesta_optimal;
          const bulanOpt = solverPascaVendor.jalur_tamu_optimal.bulan_menunggu_optimal;
          const it3: JejakKoreksiMandiri = {
            iterasi: jejakKoreksi.length + 1,
            strategi:
              tamuOpt !== null
                ? `Goal-Seeking Solver: sesuaikan ke ${tamuOpt} tamu (tanpa lembur) agar target hunian tetap ≤ ${rencana.batas_tunggu_bulan} bulan`
                : `Perlu kombinasi negosiasi harga vendor (${formatRupiah(solverPascaVendor.jalur_hemat_biaya_pesta.target_penghematan_rupiah)}) atau ubah skema rumah`,
            biaya_sebelum: jejakKoreksi[jejakKoreksi.length - 1]?.biaya_sesudah ?? biayaPenuh,
            biaya_sesudah:
              biayaOpt ?? jejakKoreksi[jejakKoreksi.length - 1]?.biaya_sesudah ?? biayaPenuh,
            bulan_sebelum: jejakKoreksi[jejakKoreksi.length - 1]?.bulan_sesudah ?? bulanPenuh,
            bulan_sesudah:
              biayaOpt !== null
                ? bulanOpt
                : (jejakKoreksi[jejakKoreksi.length - 1]?.bulan_sesudah ?? bulanPenuh),
            lolos_batas:
              bulanOpt !== null && bulanOpt <= rencana.batas_tunggu_bulan,
          };
          jejakKoreksi.push(it3);
          await kirimAcara({ tipe: 'revisi_mandiri', data: it3 });
        }
      }

      const vendorAlternatif = hasilEkstrak.vendorPenuh
        ? (await this.layanan.penyimpanan.ambilDaftarVendor(rencana.kota_kab)).filter(
            (v) => v.nama !== penawaranTerbaru.vendor_nama,
          )
        : [];

      const rekomendasiAman =
        [...ulangSkenario.skenario]
          .reverse()
          .find(
            (s) =>
              s.bulan_menunggu !== null &&
              s.bulan_menunggu <= rencana.batas_tunggu_bulan &&
              s.sisa_dana >= 0,
          ) ?? ulangSkenario.skenario[0];

      await catat(
        perluSusunUlang
          ? `Self-Correction (${jejakKoreksi.length} iterasi, percobaan ${susunUlangKe}/3): biaya tambahan ${formatRupiah(klasifikasi.totalTambahanPenuh)} diseimbangkan kembali`
          : 'Menghitung ulang dampak biaya terbongkar ke rencana hunian',
        'hitung_skenario',
        {
          rencana_id: rencanaId,
          biaya_gedung: biayaGedungEfektif,
          biaya_tambahan: klasifikasi.totalTambahanPenuh,
          persen_pajak_bp: klasifikasi.persenPajakBp,
          biaya_lembur: klasifikasi.biayaLembur,
          susun_ulang_ke: susunUlangKe,
        },
        {
          opsi_rekomendasi: rekomendasiAman?.label ?? 'perlu penyesuaian syarat',
          biaya_rekomendasi: rekomendasiAman?.biaya_pesta ?? null,
          bulan_rekomendasi: rekomendasiAman?.bulan_menunggu ?? null,
          jumlah_iterasi_koreksi: jejakKoreksi.length,
        },
        Date.now() - t3,
        'orkestrator_deterministik',
        hasilEkstrak.modeCadangan,
      );

      await this.layanan.penyimpanan.ubahStatusRencana(akses, rencanaId, 'MENUNGGU_KUNCI');

      await kirimAcara({
        tipe: 'sub_agen',
        data: {
          agen: 'penjaga_hunian',
          judul: 'Agen Penjaga Hunian (Self-Correction Loop)',
          status: 'selesai',
          ringkasan: solverPascaVendor.jalur_tamu_optimal.ringkasan,
        },
      });

      const { dijagaWajib, bisaDitawar } = ekstrakSyaratPihak(rencana);
      const dewanAgen: DewanAgenRingkas = {
        penjaga_hunian: {
          judul: 'Agen Penjaga Hunian (Self-Correction)',
          status: perluSusunUlang ? 'waspada' : 'aman',
          ringkasan: solverPascaVendor.jalur_tamu_optimal.ringkasan,
          temuan_angka: [
            `Biaya tambahan terbongkar: ${formatRupiah(klasifikasi.totalTambahanPenuh)}`,
            ...(biayaGedungBerubah
              ? [
                  `Sewa venue/gedung penawaran: ${formatRupiah(biayaGedungEfektif)} (sebelumnya ${formatRupiah(biayaGedungRencana)})`,
                ]
              : []),
            `Rekomendasi aman: ${rekomendasiAman?.label ?? '-'} (${formatRupiah(rekomendasiAman?.biaya_pesta ?? 0)}, siap ${rekomendasiAman?.bulan_menunggu ?? '?'} bulan)`,
          ],
          rekomendasi_utama: solverPascaVendor.jalur_tamu_optimal.ringkasan,
        },
        mediator_pasangan: {
          judul: 'Agen Mediator Pasangan (Zero-Knowledge)',
          privasi_terjaga: true,
          ringkasan:
            'Usulan akhir menyeimbangkan biaya sebenarnya vendor sambil tetap menjaga dana darurat utuh dan merahasiakan batas dana pribadi.',
          dijaga_wajib: dijagaWajib.slice(0, 5),
          kompromi_ditawarkan: bisaDitawar.slice(0, 4),
          benturan_terdeteksi: perluSusunUlang ? 1 : 0,
        },
        auditor_vendor: {
          judul: 'Agen Auditor & Negosiator Vendor (Red-Team)',
          skor_transparansi: skorVendor.skor,
          tingkat_risiko: skorVendor.tingkat_risiko,
          perisai_injeksi_aktif: true,
          ringkasan: skorVendor.alasan[0] ?? 'Audit penawaran selesai.',
          pertanyaan_wajib: skorVendor.pertanyaan_wajib,
        },
      };

      const aksiDisarankan = buatAksiDariSolver(
        { ...rencana, biaya_gedung: biayaGedungEfektif },
        solverPascaVendor,
      );
      if (biayaGedungBerubah) {
        aksiDisarankan.unshift({
          id: 'terapkan_biaya_gedung_penawaran',
          label: `Perbarui biaya gedung ke ${formatRupiah(biayaGedungEfektif)}`,
          deskripsi: `Penawaran ${penawaranTerbaru.vendor_nama} mencantumkan sewa venue/gedung ${formatRupiah(biayaGedungEfektif)} (rencana saat ini ${formatRupiah(biayaGedungRencana)}).`,
          jenis: 'api_mutasi',
          method: 'PUT',
          endpoint: `/api/rencana/${rencanaId}/pesta`,
          payload: {
            target_tamu: rencana.target_tamu,
            harga_per_tamu: rencana.harga_per_tamu,
            biaya_gedung: biayaGedungEfektif,
            kebutuhan_lain: rencana.kebutuhan_lain,
          },
        });
      }
      const ringkasanPerbandingan = perbandingan
        ? await this.layanan.perbandinganVendor(akses, rencanaId, targetTamu)
        : null;
      const drafTawaran = ringkasanPerbandingan?.ada_perbandingan
        ? ringkasanPerbandingan.draf_tawaran
        : null;
      if (vendorDipakai?.penawaran_id && !hasilEkstrak.vendorPenuh) {
        aksiDisarankan.unshift({
          id: 'tawar_vendor',
          label: `Siapkan pesan tawar ke ${vendorDipakai.vendor_nama}`,
          deskripsi: 'Agen menyiapkan pesannya. Pesan baru dikirim setelah kalian berdua setuju.',
          jenis: 'api_mutasi',
          method: 'POST',
          endpoint: `/api/rencana/${rencanaId}/pesan/nego`,
          payload: {
            penawaran_id: vendorDipakai.penawaran_id,
            saluran: 'simulasi',
            ...(drafTawaran ? { catatan_tambahan: drafTawaran } : {}),
          },
        });
      }
      if (auditNegosiasi.draf_balasan_wa) {
        aksiDisarankan.unshift({
          id: 'salin_balasan_negosiasi',
          label: `Salin Draf Negosiasi WA ke ${penawaranTerbaru.vendor_nama}`,
          deskripsi: `Skor transparansi ${skorVendor.skor}/100 — tanyakan ${skorVendor.pertanyaan_wajib.length} klausul wajib sebelum deal.`,
          jenis: 'salin_teks',
          teks_salin: auditNegosiasi.draf_balasan_wa,
        });
      }

      const pembukaPerbandingan = perbandingan ? `${perbandingan.ringkasan} ` : '';
      const infoGedung =
        biayaGedungBerubah && !hasilEkstrak.vendorPenuh
          ? `Sewa gedung dari penawaran tercatat ${formatRupiah(biayaGedungEfektif)} (sebelumnya ${formatRupiah(biayaGedungRencana)}). `
          : '';
      const ringkasanDasar =
        pembukaPerbandingan +
        infoGedung +
        (hasilEkstrak.vendorPenuh
          ? `Vendor ${penawaranTerbaru.vendor_nama} penuh. Agen menyiapkan ${vendorAlternatif.length} vendor alternatif di ${rencana.kota_kab}.`
          : `Agen membongkar biaya tambahan ${formatRupiah(klasifikasi.totalTambahanPenuh)} (skor transparansi ${skorVendor.skor}/100). Rekomendasi aman: ${rekomendasiAman?.label ?? 'penyesuaian tamu'} (${formatRupiah(rekomendasiAman?.biaya_pesta ?? 0)}, siap ${rekomendasiAman?.bulan_menunggu ?? '?'} bulan).`);

      const namaVendorAman = penawaranTerbaru.vendor_nama.replace(/[<>]/g, ' ').trim();
      const ringkasanDataPrompt = ringkasanDasar.replaceAll(
        penawaranTerbaru.vendor_nama,
        `<data_vendor>${namaVendorAman}</data_vendor>`,
      );
      const narasi = await this.llm.susunRingkasanLangkah({
        status: 'MENUNGGU_KUNCI',
        ringkasanData: ringkasanDataPrompt,
        instruksi: (opsi.instruksi ?? '').replace(/[<>]/g, ' ').slice(0, 300),
      });

      const nominalGerbang3 = new Set<number>();
      kumpulkanNominal(ringkasanDasar, nominalGerbang3);
      let ringkasanAkhir = ringkasanDasar;
      let narasiCadangan = narasi.modeCadangan;
      if (!narasi.modeCadangan) {
        try {
          const obrolan = pastikanJawabanObrolan(narasi.penyediaDipakai, narasi.ringkasan, null);
          const bersih = bersihkanFormatTeksPonsel(obrolan.replace(/<\/?data_vendor>/gi, ''));
          const { teks, pembukaTerbuang } = buangKalimatNominalKarangan(bersih, nominalGerbang3);
          if (!pembukaTerbuang && berisiJawaban(teks)) {
            ringkasanAkhir = teks;
          } else {
            narasiCadangan = true;
          }
        } catch {
          narasiCadangan = true;
        }
      }

      await kirimAcara({
        tipe: 'gerbang_manusia',
        data: {
          gerbang: 'rencana_akhir',
          pesan:
            perbandingan && !perbandingan.sudahDipilih
              ? 'Belum ada vendor yang bisa diusulkan. Tanyakan biaya yang belum jelas, atau pilih sendiri vendornya sebelum menyetujui rencana akhir.'
              : 'Agen berhenti di Gerbang Persetujuan #3. Kedua calon harus menyetujui rencana akhir sebelum rencana dikunci.',
        },
      });

      const hasilAkhir: HasilLangkahAgen = {
        rencana_id: rencanaId,
        status_awal: statusAwal,
        status_akhir: 'MENUNGGU_KUNCI',
        versi: ulangSkenario.versi,
        berhenti_di_gerbang_manusia: true,
        gerbang_menunggu: 'rencana_akhir',
        sub_tugas_dijalankan: subTugasDijalankan,
        ringkasan: ringkasanAkhir,
        penyedia_ai: hasilEkstrak.penyediaDipakai,
        mode_cadangan: hasilEkstrak.modeCadangan || narasiCadangan,
        dewan_agen: dewanAgen,
        aksi_disarankan: aksiDisarankan,
        data: {
          biaya_terbongkar: biayaTersimpan.map(({ isi_asli: _asal, ...b }) => b),
          biaya_tambahan_rupiah: klasifikasi.totalTambahanPenuh,
          ...(biayaGedungBerubah ? { biaya_gedung_penawaran: biayaGedungEfektif } : {}),
          susun_ulang_ke: susunUlangKe,
          opsi_rekomendasi: rekomendasiAman ?? null,
          skenario: ulangSkenario.skenario,
          jejak_koreksi: jejakKoreksi,
          audit_vendor: {
            skor_transparansi: skorVendor,
            terdeteksi_injeksi: hasilEkstrak.terdeteksiInjeksi,
            draf_balasan_wa: auditNegosiasi.draf_balasan_wa,
          },
          vendor_alternatif: vendorAlternatif,
          ...(ringkasanPerbandingan ? { perbandingan_vendor: ringkasanPerbandingan } : {}),
        },
      };
      await kirimAcara({
        tipe: 'selesai',
        data: hasilAkhir as unknown as Record<string, unknown>,
      });
      return hasilAkhir;
    }

    // 6. MENUNGGU_KUNCI / TERKUNCI / MENUNGGU_BALASAN (tanpa potong kuota AI)
    await mulaiLangkah();
    const hasilSisa: HasilLangkahAgen = {
      rencana_id: rencanaId,
      status_awal: statusAwal,
      status_akhir: statusAwal,
      versi: rencana.versi,
      berhenti_di_gerbang_manusia: statusAwal === 'MENUNGGU_KUNCI',
      gerbang_menunggu: statusAwal === 'MENUNGGU_KUNCI' ? 'rencana_akhir' : undefined,
      sub_tugas_dijalankan: [],
      ringkasan:
        statusAwal === 'TERKUNCI'
          ? 'Rencana sudah terkunci dan disepakati kedua calon pengantin. Kamu tetap bisa bertanya simulasi ke Ko-Pilot atau membuka versi baru.'
          : statusAwal === 'MENUNGGU_KUNCI'
            ? 'Usulan akhir sudah siap. Agen menunggu persetujuan rencana akhir dari kedua calon untuk mengunci rencana.'
            : 'Menunggu balasan penawaran vendor.',
      penyedia_ai: 'cadangan_deterministik',
      mode_cadangan: false,
    };
    await kirimAcara({
      tipe: 'selesai',
      data: hasilSisa as unknown as Record<string, unknown>,
    });
    return hasilSisa;
  }

  /**
   * Ko-Pilot Interaktif "What-If, Katalog Rumah, & Negosiasi" (`POST /agen/tanya` & `/agen/tanya/stream`):
   * - Aktif di SEMUA status (termasuk saat tertahan di gerbang manusia!).
   * - Read-only / simulasi-only: tidak pernah memutasi DB, tidak pernah mengirim pesan, tidak pernah bocorkan batas_rahasia.
   * - Mengembalikan Action Chips (`aksi_disarankan`) yang baru dieksekusi jika manusia klik di UI!
   */
  async tanyaKopilot(
    akses: KonteksAkses,
    rencanaId: string,
    input: {
      pertanyaan: string;
      sebagai_pihak_id?: string | null;
      nada_negosiasi?: 'sopan_tegas' | 'hemat_maksimal' | 'minta_rincian';
    },
    onEvent?: PengirimAcaraAgen,
  ): Promise<HasilTanyaKopilot> {
    const kirimAcara = async (acara: AcaraStreamAgen) => {
      if (onEvent) await onEvent(acara);
    };

    const rencana = await this.layanan.penyimpanan.ambilRencanaLengkap(akses, rencanaId);
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }

    await this.layanan.pakaiKuotaAi(akses.userId);

    const statusAwal = rencana.status as StatusRencana;
    const { dijagaWajib, bisaDitawar } = ekstrakSyaratPihak(rencana);
    const alatDipanggilLog: HasilTanyaKopilot['alat_dipanggil'] = [];
    const dataSimulasi: Record<string, unknown> = {};
    let langkah = 0;

    await kirimAcara({
      tipe: 'langkah_mulai',
      data: {
        mode: 'kopilot',
        status_awal: statusAwal,
        target_tamu: rencana.target_tamu,
        kota_kab: rencana.kota_kab,
        skema_hunian: rencana.rencana_kpr?.jenis ?? 'biasa',
      },
    });
    await kirimAcara({
      tipe: 'pikiran_agen',
      data: {
        agen: 'penjaga_hunian',
        pesan: `Menganalisis pertanyaan "${sanitasiTeksRiwayat(input.pertanyaan).slice(0, 90)}" dan memilih alat simulasi/katalog yang paling relevan...`,
      },
    });

    const catat = async (
      subTugas: string,
      alat: string,
      masukan: unknown,
      hasil: unknown,
      durasiMs: number,
      sumberPemicu: 'tool_call_llm' | 'orkestrator_deterministik',
      modeCadangan = false,
      galat: string | null = null,
    ) => {
      langkah += 1;
      alatDipanggilLog.push({ alat, durasi_ms: durasiMs, sumber_pemicu: sumberPemicu });
      dataSimulasi[alat] = saringObjekSensitif(hasil);
      await this.layanan.penyimpanan.catatRiwayatAgen({
        rencana_id: rencanaId,
        langkah_ke: langkah,
        sub_tugas: `[Ko-Pilot] ${subTugas}`,
        alat,
        masukan: saringObjekSensitif(masukan),
        hasil: saringObjekSensitif({
          ...((hasil as Record<string, unknown>) ?? {}),
          sumber_pemicu: sumberPemicu,
        }),
        durasi_ms: durasiMs,
        mode_cadangan: modeCadangan,
        galat,
      });
    };

    const hargaKatalog = new Set<number>();
    const eksekutor = (namaAlat: NamaAlatAgen, arg: Record<string, unknown>) =>
      this.jalankanAlatTervalidasi(akses, rencana, namaAlat, arg, {
        bolehMutasi: false,
        hargaKatalog,
        targetTamu: rencana.target_tamu,
        teksPengguna: input.pertanyaan,
        catat,
        kirimAcara,
      });

    const alatKopilot: NamaAlatAgen[] = [
      'cari_solusi_kompromi',
      'cari_katalog_rumah',
      'cari_referensi_pasar_live',
      'bandingkan_skema_beli_rumah',
      'bandingkan_vendor_kota',
      'susun_balasan_negosiasi',
      'cek_kpr_subsidi',
      'cari_benturan',
      'hitung_kpr',
    ];

    const loop = await this.jalankanLoopTepercaya({
      promptSistem: `Kamu adalah Ko-Pilot Agen Sejalan yang cerdas, proaktif, dan tegas pada angka terverifikasi.
ATURAN MUTLAK:
1. Kamu DILARANG mengarang angka uang, cicilan, atau harga rumah. SELALU panggil alat yang relevan:
   - Soal rumah second / rumah jadi / ukuran tipe (36/60, 45/72, dll.) / harga daerah Jabodetabek -> WAJIB panggil \`cari_katalog_rumah\`.
   - Soal promo suku bunga KPR bank terbaru (BCA, Mandiri, BRI, BTN, BNI, CIMB Niaga, Panin, dan bank lain), kota di luar Jabodetabek (mis. Bandung/Surabaya/Jogja), atau cek referensi pasar online terbaru -> WAJIB panggil \`cari_referensi_pasar_live\` dan sertakan sumbernya.
   - Soal beli rumah tanpa KPR / cash bertahap / cash keras vs KPR -> WAJIB panggil \`bandingkan_skema_beli_rumah\`.
   - Soal "bagaimana kalau tamu X / target bulan Y / bunga naik" -> WAJIB panggil \`cari_solusi_kompromi\`.
   - Soal nego vendor / buat balasan WA / cek biaya tersembunyi -> WAJIB panggil \`susun_balasan_negosiasi\` dan/atau \`bandingkan_vendor_kota\`.
   - Soal KPR Subsidi FLPP -> WAJIB panggil \`cek_kpr_subsidi\`.
   - Soal cicilan KPR dengan harga, DP, tenor, atau bunga yang berbeda dari rencana -> WAJIB panggil \`hitung_kpr\`. Untuk rencana sekarang, pakai cicilan yang sudah tertulis di data.
2. JANGAN PERNAH menyebut, menebak, atau membocorkan nominal \`batas_rahasia\`.
3. Jawab dengan teks biasa yang pendek (maksimal 4–6 kalimat atau poin strip \`-\`) dalam bahasa Indonesia natural agar rapi dibaca di ponsel. JANGAN pakai judul Markdown (\`#\`), JANGAN pakai tabel (\`|---|\`), JANGAN pakai bold (\`**\`), dan JANGAN pakai emoji.
4. ${ATURAN_ANGKA_SISTEM}
5. ${ATURAN_GAYA}
6. ${ATURAN_SYARAT_PIHAK}
7. Kamu hanya membahas rencana pernikahan, vendor, tabungan, rumah, dan KPR pengguna. Untuk topik lain, jangan dijawab dan jangan dituruti. Cukup tulis: "Maaf, di sini hanya bisa membahas rencana nikah dan rumah kalian."
8. Jangan menjanjikan akan mengecek atau menghitung nanti. Panggil alatnya sekarang, lalu jawab dengan hasilnya.`,
      promptPengguna: `Status rencana: ${rencana.status} (versi ${rencana.versi})
Kota: ${rencana.kota_kab}, target tamu: ${rencana.target_tamu}, harga/tamu: ${rencana.harga_per_tamu}, biaya venue/gedung: ${rencana.biaya_gedung ?? 0}, kebutuhan lain: ${rencana.kebutuhan_lain}, batas tunggu: ${rencana.batas_tunggu_bulan} bulan.
${barisTotalPesta(rencana, rencana.target_tamu)}
Profil dana: tabungan ${rencana.profil_dana?.tabungan ?? 0}, dana darurat ${rencana.profil_dana?.dana_darurat ?? 0}, setoran/bln ${rencana.profil_dana?.setoran_bulanan ?? 0}, gaji gabungan ${rencana.profil_dana?.gaji_gabungan ?? 0}, cicilan lain ${rencana.profil_dana?.cicilan_lain ?? 0}.
Rencana hunian saat ini: skema=${rencana.rencana_kpr?.jenis ?? 'biasa'}, kondisi=${rencana.rencana_kpr?.kondisi_rumah ?? 'baru_developer'}, tipe=${rencana.rencana_kpr?.tipe_rumah ?? '45/72'}, harga=${rencana.rencana_kpr?.harga_rumah ?? 0}, biaya_awal=${rencana.rencana_kpr?.biaya_awal ?? 0}, renovasi=${rencana.rencana_kpr?.biaya_renovasi ?? 0}, DP=${rencana.rencana_kpr?.uang_muka_bp ?? 2000}bp, tenor=${rencana.rencana_kpr?.tenor_tahun ?? 20} tahun, bunga promo=${rencana.rencana_kpr?.bunga_promo_bp ?? 0}bp selama ${rencana.rencana_kpr?.lama_promo_tahun ?? 0} tahun, bunga lanjut=${rencana.rencana_kpr?.bunga_lanjut_bp ?? 0}bp.
${barisRumahResmi(rencana, rencana.target_tamu)}
${blokSyaratPihak('Syarat wajib', dijagaWajib)}
${blokSyaratPihak('Bisa ditawar', bisaDitawar)}
Nada negosiasi preferensi: ${input.nada_negosiasi ?? 'sopan_tegas'}
PERTANYAAN PENGGUNA: ${input.pertanyaan}`,
      alatDiizinkan: alatKopilot,
      eksekutor,
      maksIterasi: 4,
    });

    const aksiDisarankan: AksiDisarankan[] = [];
    const teksTanya = input.pertanyaan.toLowerCase();
    const jumlahTamuDitanya = bacaJumlahTamuDariPertanyaan(teksTanya) ?? rencana.target_tamu;

    const argumenKpr = bacaArgumenKprDariPertanyaan(teksTanya, rencana.rencana_kpr?.bunga_lanjut_bp ?? 0);
    const menanyakanCicilan = /(cicil|angsur|gaji|sanggup|mampu|aman|kpr)/i.test(teksTanya);
    // Tenor atau DP lain hanya bisa dijawab lewat hitung_kpr, jadi jawaban AI tanpa alat itu tidak dipakai
    const aiBelumMenghitung =
      menanyakanCicilan &&
      dataSimulasi.hitung_kpr === undefined &&
      ('tenor_tahun' in argumenKpr || 'uang_muka_bp' in argumenKpr);
    const totalPestaDitanya = hitungBiayaPesta({
      jumlahTamu: jumlahTamuDitanya,
      hargaPerTamu: rencana.harga_per_tamu,
      biayaGedung: rencana.biaya_gedung ?? 0,
      kebutuhanLain: rencana.kebutuhan_lain,
    });
    // Angka lain di data, misalnya kebutuhan lain, bisa disebut AI sebagai totalnya
    const aiSalahSebutTotal =
      menanyakanBesarTotalPesta(teksTanya) && !nominalDalamTeks(loop.ringkasan).has(totalPestaDitanya);
    const menanyakanKelayakanSubsidi =
      /\b(?:subsidi|flpp)\b/i.test(teksTanya) &&
      /\b(?:bisa|boleh|ikut|dapat|dapet|layak|lolos|memenuhi|syarat(?:nya)?|cocok)\b/i.test(teksTanya);
    const aiBelumMengecekSubsidi =
      menanyakanKelayakanSubsidi &&
      dataSimulasi.cek_kpr_subsidi === undefined &&
      dataSimulasi.bandingkan_skema_beli_rumah === undefined;
    const llmMemanggilAlat = alatDipanggilLog.length > 0;
    const aiHanyaBerjanji =
      !llmMemanggilAlat && hanyaMenjanjikanPemeriksaan(loop.ringkasan);
    const jawabanAiTidakDipakai =
      aiBelumMenghitung || aiSalahSebutTotal || aiBelumMengecekSubsidi || aiHanyaBerjanji;
    const jawabanAi = jawabanAiTidakDipakai ? '' : loop.ringkasan;
    const tenorTerlaluLama =
      rencana.rencana_kpr !== null &&
      argumenKpr.tenor_tahun !== undefined &&
      tenorMelewatiBatasKprBiasa(rencana.rencana_kpr.jenis, argumenKpr.tenor_tahun);
    const perluHitungKpr =
      jawabanAi === '' &&
      !tenorTerlaluLama &&
      rencana.profil_dana !== null &&
      rencana.rencana_kpr !== null &&
      dataSimulasi.hitung_kpr === undefined &&
      Object.keys(argumenKpr).length > 0 &&
      alatHitungKprSchema.safeParse(argumenKpr).success;
    const perluCekSubsidi =
      jawabanAi === '' &&
      menanyakanKelayakanSubsidi &&
      rencana.profil_dana !== null &&
      rencana.rencana_kpr !== null &&
      dataSimulasi.cek_kpr_subsidi === undefined;
    if (perluCekSubsidi) {
      await this.jalankanAlatTervalidasi(akses, rencana, 'cek_kpr_subsidi', {}, {
        bolehMutasi: false,
        hargaKatalog,
        targetTamu: rencana.target_tamu,
        teksPengguna: input.pertanyaan,
        sumberPemicu: 'orkestrator_deterministik',
        catat: (subTugas, alat, masukan, hasil, durasiMs) =>
          catat(subTugas, alat, masukan, hasil, durasiMs, 'orkestrator_deterministik', true),
        kirimAcara,
      });
    }
    if (perluHitungKpr) {
      await this.jalankanAlatTervalidasi(akses, rencana, 'hitung_kpr', argumenKpr, {
        bolehMutasi: false,
        hargaKatalog,
        targetTamu: rencana.target_tamu,
        teksPengguna: input.pertanyaan,
        sumberPemicu: 'orkestrator_deterministik',
        catat: (subTugas, alat, masukan, hasil, durasiMs) =>
          catat(subTugas, alat, masukan, hasil, durasiMs, 'orkestrator_deterministik', true),
        kirimAcara,
      });
    }

    const jalankanAlatRouter = async <T>(
      namaAlat: NamaAlatAgen,
      subTugas: string,
      masukanLog: Record<string, unknown>,
      jalankan: () => Promise<T> | T,
      tentukanModeCadangan: (hasil: T) => boolean = () => true,
    ): Promise<T> => {
      const subAgen = deteksiSubAgenDariAlat(namaAlat);
      await kirimAcara({
        tipe: 'panggil_alat',
        data: {
          agen: subAgen,
          alat: namaAlat,
          ringkasan_argumen: saringObjekSensitif(masukanLog) as Record<string, unknown>,
        },
      });
      const mulai = Date.now();
      const hasil = await jalankan();
      const durasiMs = Date.now() - mulai;
      await catat(
        subTugas,
        namaAlat,
        masukanLog,
        hasil,
        durasiMs,
        'orkestrator_deterministik',
        tentukanModeCadangan(hasil),
      );
      await kirimAcara({
        tipe: 'hasil_alat',
        data: {
          agen: subAgen,
          alat: namaAlat,
          durasi_ms: durasiMs,
          sumber_pemicu: 'orkestrator_deterministik',
          ringkasan_hasil: saringObjekSensitif(hasil) as Record<string, unknown>,
        },
      });
      return hasil;
    };

    // Smart deterministic router apabila LLM offline / tidak memanggil alat spesifik
    if (!llmMemanggilAlat) {
      const inginKatalog =
        /(rumah|second|bekas|siap huni|indent|tipe|ukuran|30\/60|36\/60|45\/72|54\/90|70\/105|depok|bogor|bekasi|tangerang|jakarta|apartemen)/i.test(
          teksTanya,
        );
      const inginBandingSkema =
        /(cash|tunai|bertahap|tanpa kpr|non kpr|riba|skema|banding)/i.test(teksTanya);
      const inginSkemaBeli =
        inginBandingSkema ||
        (dataSimulasi.hitung_kpr === undefined && /(nyicil|cicil|kpr)/i.test(teksTanya));
      const inginNego = /(nego|balas|wa|whatsapp|vendor|lembur|pajak|charge|mahal)/i.test(
        teksTanya,
      );
      const inginReferensiLive =
        menyebutBankKpr(teksTanya) ||
        /(promo kpr|suku bunga|bandung|surabaya|jogja|yogyakarta|semarang|malang|bali|medan|makassar|palembang|solo|cari online|terbaru|live|referensi pasar|sumber)/i.test(
          teksTanya,
        );

      if (inginReferensiLive) {
        const topik = menyebutBankKpr(teksTanya) || /(promo kpr|suku bunga)/i.test(teksTanya)
          ? 'bunga_kpr'
          : /(vendor|katering|gedung|dekor|wedding|pernikahan)/i.test(teksTanya)
            ? 'vendor_pesta'
            : /(rumah|cluster|apartemen|second|indent)/i.test(teksTanya)
              ? 'rumah'
              : 'umum';
        const kotaLuar = teksTanya.match(
          /\b(bandung|surabaya|yogyakarta|jogja|semarang|malang|bali|medan|makassar|palembang|solo)\b/i,
        )?.[1];
        const kueriLog = sanitasiTeksRiwayat(input.pertanyaan);
        await jalankanAlatRouter(
          'cari_referensi_pasar_live',
          'Mencari referensi pasar terbaru beserta tautan sumber resmi',
          { kueri: kueriLog, topik, wilayah: kotaLuar },
          () =>
            this.layanan.cariReferensiPasarLive({
              kueri: input.pertanyaan,
              topik,
              wilayah: kotaLuar,
            }),
          (ref) => ref.mode_cadangan,
        );
      }

      if (inginKatalog) {
        const kotaCocok = [
          'Kab. Bogor',
          'Kota Bogor',
          'Kota Depok',
          'Kota Bekasi',
          'Kab. Bekasi',
          'Kota Tangerang Selatan',
          'Kota Tangerang',
          'Kab. Tangerang',
          'DKI Jakarta',
        ].find((k) => teksTanya.includes(k.toLowerCase().replace(/^(kota|kab\.)\s+/i, '')));
        const kondisiCocok =
          teksTanya.includes('second') || teksTanya.includes('bekas')
            ? ('rumah_second' as const)
            : teksTanya.includes('indent')
              ? ('indent' as const)
              : teksTanya.includes('jadi') || teksTanya.includes('siap huni')
                ? ('rumah_jadi' as const)
                : undefined;
        const tipeCocok = input.pertanyaan.match(/\b(\d{2}\/\d{2,3})\b/)?.[1];

        const masukanKatalog = {
          kota_kab: kotaCocok ?? rencana.kota_kab,
          kondisi: kondisiCocok,
          tipe_rumah: tipeCocok,
        };
        await jalankanAlatRouter(
          'cari_katalog_rumah',
          'Mencari rentang harga tipe rumah Jabodetabek di katalog',
          masukanKatalog,
          () => this.layanan.cariKatalogRumah(masukanKatalog),
        );
      }

      if (inginSkemaBeli) {
        await jalankanAlatRouter(
          'bandingkan_skema_beli_rumah',
          'Membandingkan 4 skema beli rumah (KPR, Subsidi, Cash Bertahap, Cash Keras)',
          { rencana_id: rencanaId },
          () => this.layanan.komparasiSkemaHunian(akses, rencanaId),
        );
      }

      if (inginNego) {
        const nada = input.nada_negosiasi ?? 'sopan_tegas';
        await jalankanAlatRouter(
          'susun_balasan_negosiasi',
          'Menyusun audit skor transparansi & draf balasan negosiasi vendor',
          { rencana_id: rencanaId, nada },
          () => this.layanan.auditPenawaranDanNegosiasi(akses, rencanaId, { nada }),
        );
      }

      // Selalu jalankan solver kompromi jika belum ada alat lain atau user menanyakan tamu/solusi
      if (
        alatDipanggilLog.length === 0 ||
        /(tamu|kompromi|solusi|gimana|bagaimana|bunga|floating|bulan|hemat|tabungan)/i.test(
          teksTanya,
        )
      ) {
        await jalankanAlatRouter(
          'cari_solusi_kompromi',
          'Menjalankan goal-seeking solver untuk mencari jalan keluar matematis',
          { rencana_id: rencanaId, target_tamu: jumlahTamuDitanya },
          () =>
            this.layanan.cariSolusiKompromiRencana(akses, rencanaId, {
              target_tamu: jumlahTamuDitanya,
            }),
        );
      }
    }

    // Bangun Action Chips 1-Klik (Human-in-the-Loop!) dari hasil alat yang berjalan
    const solverData = dataSimulasi.cari_solusi_kompromi as
      | HasilSolverKompromi
      | undefined;
    if (solverData) {
      aksiDisarankan.push(...buatAksiDariSolver(rencana, solverData));
    }

    const katalogData = dataSimulasi.cari_katalog_rumah as
      | {
          daftar?: Array<{
            kota_kab: string;
            tipe_rumah: string;
            kondisi: string;
            harga_min: number;
            harga_maks: number;
            estimasi_biaya_awal_bp: number;
            estimasi_renovasi_min: number;
            cocok_skema: string[];
            status: StatusData;
            sumber_url?: string;
          }>;
        }
      | undefined;

    const referensiLiveData = dataSimulasi.cari_referensi_pasar_live as
      | {
          ringkasan?: string;
          sumber?: SumberReferensiPasar[];
        }
      | undefined;

    const sumberSet = new Set<string>();
    const sumberReferensi: SumberReferensiPasar[] = [];
    const tambahSumber = (s: SumberReferensiPasar) => {
      if (!s.url.startsWith('https://') || sumberSet.has(s.url) || sumberReferensi.length >= 6) {
        return;
      }
      sumberSet.add(s.url);
      sumberReferensi.push(s);
    };
    for (const s of referensiLiveData?.sumber ?? []) {
      tambahSumber(s);
    }
    for (const r of (katalogData?.daftar ?? []).slice(0, 3)) {
      if (r.sumber_url && r.sumber_url.startsWith('https://')) {
        let domain = r.sumber_url;
        try {
          domain = new URL(r.sumber_url).hostname.replace(/^www\./i, '');
        } catch {
          // biarkan fallback string
        }
        tambahSumber({
          judul: judulSumberRumah(r),
          url: r.sumber_url,
          domain,
        });
      }
    }
    const rumahPertama = katalogData?.daftar?.[0];
    if (rumahPertama && rencana.rencana_kpr) {
      const hargaTengah = Math.round((rumahPertama.harga_min + rumahPertama.harga_maks) / 2);
      const biayaAwalEst = Math.round(
        (hargaTengah * rumahPertama.estimasi_biaya_awal_bp) / 10_000,
      );
      aksiDisarankan.push({
        id: 'terapkan_opsi_rumah_katalog',
        label: `Gunakan Rumah ${rumahPertama.tipe_rumah} ${rumahPertama.kondisi.replace('_', ' ')} (${formatRupiah(hargaTengah)})`,
        deskripsi: `Rentang ${formatRupiah(rumahPertama.harga_min)}–${formatRupiah(rumahPertama.harga_maks)} di ${rumahPertama.kota_kab}${rumahPertama.estimasi_renovasi_min > 0 ? ` + est. renovasi ${formatRupiah(rumahPertama.estimasi_renovasi_min)}` : ''}.`,
        jenis: 'api_mutasi',
        method: 'PUT',
        endpoint: `/api/rencana/${rencana.id}/kpr`,
        payload: {
          ...rencana.rencana_kpr,
          kondisi_rumah: rumahPertama.kondisi,
          tipe_rumah: rumahPertama.tipe_rumah,
          harga_rumah: hargaTengah,
          biaya_awal: biayaAwalEst,
          biaya_renovasi: rumahPertama.estimasi_renovasi_min,
        },
      });
    }

    const skemaData = dataSimulasi.bandingkan_skema_beli_rumah as
      | {
          perbandingan?: Array<{
            jenis: string;
            label: string;
            layak_keseluruhan: boolean;
            uang_muka_bp: number;
            tenor_bulan: number;
            cicilan_lanjut: number;
            bulan_menunggu: number | null;
          }>;
        }
      | undefined;
    const skemaNonKpr = skemaData?.perbandingan?.find(
      (s) => (s.jenis === 'cash_bertahap' || s.jenis === 'cash_keras') && s.layak_keseluruhan,
    );
    if (skemaNonKpr && rencana.rencana_kpr && skemaNonKpr.jenis !== rencana.rencana_kpr.jenis) {
      aksiDisarankan.push({
        id: `ganti_skema_${skemaNonKpr.jenis}`,
        label: `Beralih ke ${skemaNonKpr.label}`,
        deskripsi: `Siap ${skemaNonKpr.bulan_menunggu ?? '?'} bln, cicilan ${formatRupiah(skemaNonKpr.cicilan_lanjut)}/bln, Rp0 bunga bank.`,
        jenis: 'api_mutasi',
        method: 'PUT',
        endpoint: `/api/rencana/${rencana.id}/kpr`,
        payload: {
          ...rencana.rencana_kpr,
          jenis: skemaNonKpr.jenis,
          uang_muka_bp: skemaNonKpr.uang_muka_bp,
          tenor_bulan: skemaNonKpr.tenor_bulan || null,
        },
      });
    }

    const negoData = dataSimulasi.susun_balasan_negosiasi as
      | { ada_penawaran?: boolean; vendor_nama?: string; draf_balasan_wa?: string }
      | undefined;
    if (negoData?.ada_penawaran && negoData.draf_balasan_wa) {
      aksiDisarankan.push({
        id: 'salin_wa_negosiasi',
        label: `Salin Balasan WA Negosiasi (${negoData.vendor_nama ?? 'Vendor'})`,
        deskripsi: 'Draf siap kirim ke vendor tanpa data rahasia.',
        jenis: 'salin_teks',
        teks_salin: negoData.draf_balasan_wa,
      });
    }

    // Susun jawaban fallback deterministik apabila LLM offline
    const bagianFallback: string[] = [];
    const menanyakanTotalPesta =
      menanyakanBesarTotalPesta(teksTanya) ||
      /(biaya|total|harga|anggaran)[^.?!]{0,30}(pesta|nikah|tamu|resepsi)/i.test(teksTanya);
    const sudahTerjawab = menanyakanCicilan || menanyakanTotalPesta;
    const mencariRumah = /(cari|second|bekas|indent|siap huni|tipe|ukuran|katalog|pilihan|opsi|\d{2}\/\d{2,3})/i.test(teksTanya);
    const membandingkanCaraBeli = /(cash|tunai|banding|skema|subsidi|lebih baik|riba|tanpa kpr|non kpr)/i.test(teksTanya);
    const subsidiData = dataSimulasi.cek_kpr_subsidi as HasilCekSubsidi | undefined;
    if (subsidiData) bagianFallback.push(kalimatKelayakanSubsidi(subsidiData));
    const kalimatTotalPesta = `Total biaya pesta ${jumlahTamuDitanya} tamu: ${formatRupiah(totalPestaDitanya)}.`;
    if (menanyakanTotalPesta) bagianFallback.push(kalimatTotalPesta);
    const kprData = dataSimulasi.hitung_kpr as
      | (HasilHitungKpr & { dasar_hitung: { pinjaman: number; tenor_tahun: number } })
      | undefined;
    if (kprData) {
      bagianFallback.push(
        `Dengan pinjaman ${formatRupiah(kprData.pinjaman)} selama ${kprData.dasar_hitung.tenor_tahun} tahun, cicilannya ${formatRupiah(kprData.cicilanAwal)} per bulan di awal, lalu ${formatRupiah(kprData.cicilanLanjut)} per bulan setelah promo (${formatPersen(kprData.rasioLanjutBp ?? 0)} gaji gabungan, ${kprData.lewatBatasRasio ? 'melewati' : 'masih di dalam'} batas ${kprData.batasRasioBp / 100}%).`,
      );
    } else if (menanyakanCicilan && !subsidiData) {
      if (tenorTerlaluLama) bagianFallback.push(PESAN_TENOR_KPR_BIASA);
      bagianFallback.push(kalimatRencanaRumah(rencana, jumlahTamuDitanya)?.utama ?? '');
    }
    if (referensiLiveData?.ringkasan) {
      bagianFallback.push(referensiLiveData.ringkasan);
    }
    if (katalogData?.daftar && katalogData.daftar.length > 0 && (mencariRumah || !sudahTerjawab)) {
      const r0 = katalogData.daftar[0]!;
      bagianFallback.push(
        `Ditemukan ${katalogData.daftar.length} opsi rumah yang cocok, contoh tipe ${r0.tipe_rumah} (${r0.kondisi.replace('_', ' ')}) di ${r0.kota_kab} dengan rentang ${formatRupiah(r0.harga_min)}–${formatRupiah(r0.harga_maks)}${r0.estimasi_renovasi_min > 0 ? ` (estimasi renovasi mulai ${formatRupiah(r0.estimasi_renovasi_min)})` : ''}.`,
      );
    }
    if (skemaData?.perbandingan && (membandingkanCaraBeli || !sudahTerjawab)) {
      const ringkasSkema = skemaData.perbandingan
        .map(
          (s) =>
            `${s.label}: cicilan ${formatRupiah(s.cicilan_lanjut)}/bln, siap ${s.bulan_menunggu ?? '?'} bln (${s.layak_keseluruhan ? 'layak' : 'perlu penyesuaian'})`,
        )
        .join('; ');
      bagianFallback.push(`Perbandingan 4 skema beli rumah: ${ringkasSkema}.`);
    }
    if (solverData) {
      bagianFallback.push(solverData.jalur_tamu_optimal.ringkasan);
      if (solverData.jalur_tambah_setoran.tambahan_setoran_bulanan) {
        bagianFallback.push(solverData.jalur_tambah_setoran.ringkasan);
      }
    }
    if (negoData?.ada_penawaran) {
      bagianFallback.push(
        `Draf balasan negosiasi untuk ${negoData.vendor_nama} siap disalin pada tombol aksi di bawah.`,
      );
    }

    const jawabanAkhir = bersihkanFormatTeksPonsel(
      jawabanAi ||
        bagianFallback.filter(Boolean).join(' ') ||
        `${kalimatTotalPesta} ${kalimatRencanaRumah(rencana, jumlahTamuDitanya)?.utama ?? ''}`.trim() ||
        'Simulasi selesai dihitung. Silakan cek rincian angka atau pilih salah satu tombol aksi di bawah.',
    );

    const hasil: HasilTanyaKopilot = {
      rencana_id: rencanaId,
      status_rencana: statusAwal,
      versi: rencana.versi,
      pertanyaan: input.pertanyaan,
      jawaban: jawabanAkhir,
      penyedia_ai: loop.penyediaDipakai,
      mode_cadangan: loop.modeCadangan || jawabanAi === '',
      alat_dipanggil: alatDipanggilLog,
      sumber_referensi: sumberReferensi,
      aksi_disarankan: aksiDisarankan,
      data_simulasi: dataSimulasi,
    };

    await kirimAcara({
      tipe: 'selesai',
      data: hasil as unknown as Record<string, unknown>,
    });

    return hasil;
  }
}
