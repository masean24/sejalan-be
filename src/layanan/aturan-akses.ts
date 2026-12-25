import { GalatAplikasi } from '../kontrak/umum.js';
import type { BarisPesanVendor } from './penyimpanan.js';
import type { DataPihakLengkap, RencanaLengkapInternal } from './privasi.js';

/**
 * Aturan "siapa boleh apa" yang dipakai bersama oleh layanan dan kedua penyimpanan,
 * supaya hasilnya tidak bisa berbeda antara tes (memori) dan produksi (Supabase).
 */

type RencanaDenganPihak = Pick<RencanaLengkapInternal, 'mode_demo' | 'pemilik' | 'pihak'>;

export function pasanganSudahBergabung(rencana: RencanaDenganPihak): boolean {
  const calonB = rencana.pihak.find((p) => p.peran === 'calon_b');
  return Boolean(calonB?.pengguna_id && calonB.pengguna_id !== rencana.pemilik);
}

/**
 * Begitu pasangan bergabung, rencana selalu diperlakukan sebagai rencana dua perangkat,
 * apa pun isi `mode_demo`. Batas rahasia tidak boleh bergantung pada satu penanda saja.
 */
export function adalahRencanaNyata(rencana: RencanaDenganPihak): boolean {
  return !rencana.mode_demo || pasanganSudahBergabung(rencana);
}

export function adalahPihakSaya(
  rencana: Pick<RencanaLengkapInternal, 'pemilik'>,
  pihak: Pick<DataPihakLengkap, 'peran' | 'pengguna_id'>,
  penggunaId: string,
): boolean {
  const pembuatSebagaiCalonA = pihak.peran === 'calon_a' && rencana.pemilik === penggunaId;
  return pihak.pengguna_id === penggunaId || pembuatSebagaiCalonA;
}

export function galatUndanganSudahDipakai(): GalatAplikasi {
  return new GalatAplikasi(
    'TIDAK_BERWENANG',
    'Undangan ini sudah dipakai oleh perangkat pasangan lain.',
    403,
  );
}

export function pastikanUndanganBolehDipakai(params: {
  pemilikRencana: string;
  penggunaCalonB: string | null;
  berlakuSampai: string | null;
  penggunaId: string;
}): void {
  if (params.pemilikRencana === params.penggunaId) {
    throw new GalatAplikasi(
      'TIDAK_BERWENANG',
      'Undangan ini untuk pasanganmu. Buka tautannya di perangkat pasangan.',
      403,
    );
  }
  if (params.penggunaCalonB === params.penggunaId) return; // Membuka ulang tautan yang sama
  if (params.penggunaCalonB) throw galatUndanganSudahDipakai();

  const sudahLewat =
    params.berlakuSampai !== null && new Date(params.berlakuSampai).getTime() < Date.now();
  if (sudahLewat) {
    throw new GalatAplikasi(
      'TIDAK_BERWENANG',
      'Undangan ini sudah kedaluwarsa. Minta pasanganmu membuat undangan baru.',
      401,
    );
  }
}

export function galatBalasanTerlaluBanyak(): GalatAplikasi {
  return new GalatAplikasi(
    'BATAS_PEMAKAIAN',
    'Balasan untuk pesan ini sudah terlalu banyak. Tunggu pesan berikutnya dari pasangan.',
    429,
  );
}

/** Cukup longgar untuk mencoba banyak rencana, tetapi basis data tidak bisa dipenuhi satu pengguna. */
export const MAKS_RENCANA_PER_PENGGUNA = 30;
export const MAKS_SUSUN_ULANG = 3;

export function galatRencanaTerlaluBanyak(): GalatAplikasi {
  return new GalatAplikasi(
    'BATAS_PEMAKAIAN',
    `Rencana yang kamu buat sudah ${MAKS_RENCANA_PER_PENGGUNA}. Hapus rencana yang tidak dipakai dulu.`,
    429,
  );
}

export function galatTautanKeluargaTidakBerlaku(): GalatAplikasi {
  return new GalatAplikasi(
    'TIDAK_BERWENANG',
    'Tautan ini tidak dikenal atau sudah dipakai. Minta tautan baru ke pasangan.',
    401,
  );
}

export function galatKodePortalKedaluwarsa(): GalatAplikasi {
  return new GalatAplikasi(
    'TIDAK_BERWENANG',
    'Kode ruang ini sudah kedaluwarsa. Minta kode baru ke pasangan.',
    401,
  );
}

export function sudahKedaluwarsa(berlakuSampai: string | null | undefined): boolean {
  return Boolean(berlakuSampai) && new Date(berlakuSampai!).getTime() < Date.now();
}

/** Batas bawah dan atas UUID yang diawali potongan ini, misalnya kode di subjek email. */
export function rentangUuidDariAwalan(awalan: string): { awal: string; akhir: string } | null {
  const heksa = awalan.toLowerCase().replace(/-/g, '');
  if (!/^[0-9a-f]{8,32}$/.test(heksa)) return null;
  const susun = (pengisi: string) =>
    heksa.padEnd(32, pengisi).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  return { awal: susun('0'), akhir: susun('f') };
}

export function namaVendorSama(a: string | null, b: string | null): boolean {
  const rapikan = (nama: string | null) => (nama ?? '').trim().toLowerCase();
  return rapikan(a) === rapikan(b);
}

type PesanRuang = Pick<BarisPesanVendor, 'arah' | 'status' | 'dibuat' | 'dikirim_pada' | 'vendor_nama_bebas'>;

/** Nama vendor pada pesan terkirim yang paling baru, atau null bila belum ada yang terkirim. */
export function vendorPesanTerakhir(daftarPesan: PesanRuang[]): string | null {
  const waktuKirim = (p: PesanRuang) => p.dikirim_pada ?? p.dibuat;
  const terbaru = daftarPesan
    .filter((p) => p.arah !== 'masuk' && p.status === 'terkirim')
    .sort((a, b) => new Date(waktuKirim(b)).getTime() - new Date(waktuKirim(a)).getTime())[0];
  return terbaru ? (terbaru.vendor_nama_bebas ?? 'Vendor Pernikahan') : null;
}

/** Isi pesan yang boleh dilihat vendor. Kolom internal seperti kunci kirim dan alamat email tidak ikut. */
export function pesanUntukVendor(p: BarisPesanVendor) {
  return {
    id: p.id,
    arah: p.arah,
    putaran: p.putaran,
    saluran: p.saluran,
    isi: p.isi,
    jumlah_tamu: p.jumlah_tamu,
    status: p.status,
    vendor_nama_bebas: p.vendor_nama_bebas,
    dikirim_pada: p.dikirim_pada,
    dibuat: p.dibuat,
  };
}
