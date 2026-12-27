import type { JenisKpr, KondisiRumah, PeranPihak } from '../kontrak/umum.js';
import { adalahPihakSaya, adalahRencanaNyata } from './aturan-akses.js';

export interface DataPihakLengkap {
  id: string;
  rencana_id: string;
  peran: PeranPihak;
  nama: string;
  pengguna_id?: string | null;
  berlaku_sampai: string | null;
  masukan: {
    wajib: string[];
    bisa_ditawar: string[];
    batas_rahasia: number | null;
  } | null;
}

export interface DataPihakTersaring {
  id: string;
  rencana_id: string;
  peran: PeranPihak;
  nama: string;
  terhubung_perangkat: boolean;
  masukan: {
    wajib: string[];
    bisa_ditawar: string[];
    batas_rahasia?: number | null;
  } | null;
}

export interface RencanaLengkapInternal {
  id: string;
  pemilik: string;
  mode_demo: boolean;
  status: string;
  versi: number;
  kota_kab: string;
  batas_tunggu_bulan: number;
  target_tamu: number;
  harga_per_tamu: number;
  biaya_gedung: number;
  kebutuhan_lain: number;
  jumlah_susun_ulang: number;
  /** Vendor yang dipakai di hitungan setelah beberapa vendor dibandingkan. */
  vendor_terpilih?: string | null;
  kedaluwarsa: string;
  dibuat: string;
  pihak: DataPihakLengkap[];
  profil_dana: {
    tabungan: number;
    dana_darurat: number;
    setoran_bulanan: number;
    gaji_gabungan: number;
    cicilan_lain: number;
  } | null;
  rencana_kpr: {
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
  } | null;
  skenario: Array<Record<string, unknown>>;
  persetujuan: Array<{
    id: string;
    pihak_id: string;
    versi: number;
    objek: string;
    objek_id: string | null;
    keputusan: string;
    catatan: string;
    dibuat: string;
  }>;
  pesan_vendor: Array<Record<string, unknown>>;
}

export interface BenturanRencana {
  kode: string;
  pihak_terkait: string;
  penjelasan: string;
}

/**
 * Satu-satunya gerbang keluar data rencana ke respons API maupun konteks AI (05-API-DAN-ALAT.md).
 * Kolom `batas_rahasia` milik pihak lain DIHAPUS dari objek (bukan sekadar disembunyikan di UI).
 * Jika pihakAktifId kosong (atau untuk konteks AI bersama), seluruh `batas_rahasia` dihapus.
 */
export function tampilanUntuk(
  rencana: RencanaLengkapInternal,
  pihakAktifId?: string | null,
  penggunaAktifId?: string | null,
): Omit<RencanaLengkapInternal, 'pihak'> & {
  sebagai_pihak_id: string | null;
  peran_saya: PeranPihak | null;
  pihak: DataPihakTersaring[];
} {
  const pihakPengguna = penggunaAktifId
    ? rencana.pihak.find((p) => p.pengguna_id === penggunaAktifId)
    : undefined;
  const peranSaya: PeranPihak | null =
    pihakPengguna?.peran ??
    (penggunaAktifId && rencana.pemilik === penggunaAktifId ? 'calon_a' : null);

  // Di Mode Nyata, sudut pandang rahasia dikunci keras ke pihak milik perangkat ini
  const pihakEfektifId = adalahRencanaNyata(rencana)
    ? (pihakPengguna?.id ??
      (penggunaAktifId && rencana.pemilik === penggunaAktifId
        ? rencana.pihak.find((p) => p.peran === 'calon_a')?.id ?? null
        : null))
    : (pihakAktifId ?? null);

  const pihakTersaring: DataPihakTersaring[] = rencana.pihak.map((p) => {
    const terhubungPerangkat = Boolean(
      p.pengguna_id || (p.peran === 'calon_a' && rencana.pemilik),
    );
    if (!p.masukan) {
      return {
        id: p.id,
        rencana_id: p.rencana_id,
        peran: p.peran,
        nama: p.nama,
        terhubung_perangkat: terhubungPerangkat,
        masukan: null,
      };
    }

    const adalahPemilikRahasia = Boolean(pihakEfektifId && p.id === pihakEfektifId);
    if (adalahPemilikRahasia) {
      return {
        id: p.id,
        rencana_id: p.rencana_id,
        peran: p.peran,
        nama: p.nama,
        terhubung_perangkat: terhubungPerangkat,
        masukan: {
          wajib: [...p.masukan.wajib],
          bisa_ditawar: [...p.masukan.bisa_ditawar],
          batas_rahasia: p.masukan.batas_rahasia,
        },
      };
    }

    // Sengaja TIDAK menyertakan properti `batas_rahasia` sama sekali (Uji B6)
    return {
      id: p.id,
      rencana_id: p.rencana_id,
      peran: p.peran,
      nama: p.nama,
      terhubung_perangkat: terhubungPerangkat,
      masukan: {
        wajib: [...p.masukan.wajib],
        bisa_ditawar: [...p.masukan.bisa_ditawar],
      },
    };
  });

  return {
    id: rencana.id,
    pemilik: rencana.pemilik,
    mode_demo: rencana.mode_demo,
    status: rencana.status,
    versi: rencana.versi,
    kota_kab: rencana.kota_kab,
    batas_tunggu_bulan: rencana.batas_tunggu_bulan,
    target_tamu: rencana.target_tamu,
    harga_per_tamu: rencana.harga_per_tamu,
    biaya_gedung: rencana.biaya_gedung ?? 0,
    kebutuhan_lain: rencana.kebutuhan_lain,
    jumlah_susun_ulang: rencana.jumlah_susun_ulang,
    vendor_terpilih: rencana.vendor_terpilih ?? null,
    kedaluwarsa: rencana.kedaluwarsa,
    dibuat: rencana.dibuat,
    sebagai_pihak_id: pihakEfektifId,
    peran_saya: peranSaya,
    pihak: pihakTersaring,
    profil_dana: rencana.profil_dana ? { ...rencana.profil_dana } : null,
    rencana_kpr: rencana.rencana_kpr ? { ...rencana.rencana_kpr } : null,
    skenario: rencana.skenario.map((skenario) =>
      denganBenturanPribadi(rencana, penggunaAktifId ?? null, skenario),
    ),
    persetujuan: rencana.persetujuan,
    pesan_vendor: rencana.pesan_vendor,
  };
}

const KODE_BATAS_PRIBADI = 'LEWAT_BATAS_PRIBADI';

/**
 * Pihak yang batas pribadinya boleh dipakai untuk menjawab pengguna ini. Pada rencana dua perangkat hanya
 * dirinya sendiri: jawaban "lewat atau tidak" untuk batas pasangan sudah cukup untuk menebak angkanya
 * dengan mencoba-coba biaya.
 */
export function pihakDenganBatasTerlihat(
  rencana: RencanaLengkapInternal,
  penggunaId: string | null,
): DataPihakLengkap[] {
  if (penggunaId === null) return [];
  if (!adalahRencanaNyata(rencana)) return rencana.pihak;
  return rencana.pihak.filter((p) => adalahPihakSaya(rencana, p, penggunaId));
}

/** Peringatan batas pribadi untuk satu pengguna. Jangan disimpan: isi basis data dibaca kedua calon. */
export function cariBenturanPribadi(
  rencana: RencanaLengkapInternal,
  penggunaId: string | null,
  biayaPesta: number,
): BenturanRencana[] {
  return pihakDenganBatasTerlihat(rencana, penggunaId)
    .filter((p) => {
      const batas = p.masukan?.batas_rahasia;
      return batas !== null && batas !== undefined && biayaPesta > batas;
    })
    .map((p) => ({
      kode: KODE_BATAS_PRIBADI,
      pihak_terkait: p.nama,
      // DILARANG keras menampilkan nilai `batas` di kalimat ini (Aturan 5)
      penjelasan: `Batas dana pribadi ${p.nama} lebih rendah dari perkiraan biaya pesta ini.`,
    }));
}

/**
 * Menambahkan peringatan batas pribadi ke skenario yang akan dikirim ke satu pengguna. Peringatan yang
 * telanjur disimpan versi lama dibuang dulu, karena bisa jadi milik pasangannya.
 */
export function denganBenturanPribadi<S extends { biaya_pesta?: unknown; detail_hitung?: unknown }>(
  rencana: RencanaLengkapInternal,
  penggunaId: string | null,
  skenario: S,
): S {
  const detail = skenario.detail_hitung as { benturan?: BenturanRencana[] } | null | undefined;
  if (!detail) return skenario;
  const benturanBersama = (detail.benturan ?? []).filter((b) => b.kode !== KODE_BATAS_PRIBADI);
  return {
    ...skenario,
    detail_hitung: {
      ...detail,
      benturan: [
        ...benturanBersama,
        ...cariBenturanPribadi(rencana, penggunaId, Number(skenario.biaya_pesta)),
      ],
    },
  };
}

/** Mencari benturan yang boleh dilihat kedua calon: dana pesta, waktu tunggu, dan cicilan rumah. */
export function cariBenturanBersama(params: {
  sanggupDibayar: boolean;
  bulanMenunggu: number | null;
  batasTungguBulan: number;
  lewatBatasRasioKpr: boolean;
}): BenturanRencana[] {
  const benturan: BenturanRencana[] = [];

  if (!params.sanggupDibayar) {
    benturan.push({
      kode: 'MELEWATI_DANA_TERSEDIA',
      pihak_terkait: 'bersama',
      penjelasan:
        'Total biaya pesta melebihi tabungan yang boleh dipakai (dana darurat tidak boleh terpakai).',
    });
  }

  if (
    params.bulanMenunggu !== null &&
    params.bulanMenunggu > params.batasTungguBulan
  ) {
    benturan.push({
      kode: 'LEWAT_BATAS_TUNGGU_KPR',
      pihak_terkait: 'bersama',
      penjelasan: `Dana awal KPR baru siap dalam ${params.bulanMenunggu} bulan, melewati batas target ${params.batasTungguBulan} bulan.`,
    });
  }

  if (params.lewatBatasRasioKpr) {
    benturan.push({
      kode: 'RASIO_CICILAN_KPR_TINGGI',
      pihak_terkait: 'bersama',
      penjelasan:
        'Cicilan KPR setelah masa promo ditambah cicilan lain melewati batas rasio gaji yang aman.',
    });
  }

  return benturan;
}

const KUNCI_SENSITIF = new Set([
  'batas_rahasia',
  'kode',
  'kode_hash',
  'token',
  'authorization',
  'secret',
  'api_key',
  'supabase_secret_key',
]);

/** Menyaring objek masukan/hasil sebelum disimpan ke tabel `riwayat_agen`. */
export function saringObjekSensitif(nilai: unknown): unknown {
  if (nilai === null || nilai === undefined) return nilai;
  if (Array.isArray(nilai)) {
    return nilai.map((item) => saringObjekSensitif(item));
  }
  if (typeof nilai === 'object') {
    const bersih: Record<string, unknown> = {};
    for (const [kunci, isi] of Object.entries(nilai as Record<string, unknown>)) {
      if (KUNCI_SENSITIF.has(kunci.toLowerCase())) {
        continue;
      }
      bersih[kunci] = saringObjekSensitif(isi);
    }
    return bersih;
  }
  return nilai;
}
