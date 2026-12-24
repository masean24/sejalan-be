import { randomUUID } from 'node:crypto';
import type { HasilPencarianPasarLive } from '../layanan/pencarian-pasar.js';

interface CatatanPencarian {
  id: string;
  kunci: string;
  hasil: HasilPencarianPasarLive | null;
  dibuat: Date;
}

export function awalHariIni(): Date {
  return new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
}

const SATU_HARI_MS = 24 * 60 * 60 * 1000;

/**
 * Catatan pencarian pasar di memori proses. Dipakai untuk tes, dan sebagai cadangan
 * saat tabel `catatan_pencarian` tidak bisa dijangkau supaya kuota tetap terbatas.
 */
export class CatatanPencarianMemori {
  private daftar: CatatanPencarian[] = [];

  ambil(kunci: string, sejak: Date): HasilPencarianPasarLive | null {
    const cocok = this.daftar.filter((c) => c.kunci === kunci && c.hasil !== null && c.dibuat >= sejak);
    return cocok.at(-1)?.hasil ?? null;
  }

  pesan(kunci: string, batasHarian: number): string | null {
    const sehariLalu = new Date(Date.now() - SATU_HARI_MS);
    this.daftar = this.daftar.filter((c) => c.dibuat >= sehariLalu);

    const hariIni = awalHariIni();
    const terpakai = this.daftar.filter((c) => c.dibuat >= hariIni).length;
    if (terpakai >= batasHarian) return null;

    const catatan = { id: randomUUID(), kunci, hasil: null, dibuat: new Date() };
    this.daftar.push(catatan);
    return catatan.id;
  }

  /** Mengembalikan false bila catatan itu bukan milik memori ini. */
  simpan(id: string, hasil: HasilPencarianPasarLive): boolean {
    const catatan = this.daftar.find((c) => c.id === id);
    if (!catatan) return false;
    catatan.hasil = hasil;
    return true;
  }
}
