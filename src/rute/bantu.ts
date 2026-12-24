import type { Context } from 'hono';
import type { z, ZodType } from 'zod';
import { GalatAplikasi } from '../kontrak/umum.js';

export function sukses<T>(c: Context, data: T, status: 200 | 201 = 200) {
  return c.json({ ok: true, data }, status);
}

export async function bacaJsonValid<T>(c: Context, skema: ZodType<T>): Promise<T> {
  let mentah: unknown;
  try {
    mentah = await c.req.json();
  } catch {
    throw new GalatAplikasi(
      'DATA_TIDAK_VALID',
      'Isi permintaan harus berupa JSON yang valid.',
      400,
    );
  }
  return parseDenganSkema(mentah, skema);
}

type IsuMentah = Parameters<z.core.$ZodErrorMap>[0];

/** Nama bagian yang mudah dikenali di formulir. Bagian lain memakai nama kolomnya. */
const NAMA_BAGIAN: Record<string, string> = {
  wajib: 'Wajib ada',
  bisa_ditawar: 'Bisa ditawar',
  vendor_nama: 'Nama vendor',
  email_tujuan: 'Email vendor',
  isi_balasan: 'Balasan',
  isi_chat_penawaran: 'Chat penawaran',
};

/**
 * Pesan bawaan zod berbahasa Inggris. Yang ditulis di sini hanya dipakai bila skemanya
 * tidak punya pesan sendiri.
 */
function pesanValidasi(isu: IsuMentah): string {
  const angka = (n: unknown) => Number(n).toLocaleString('id-ID');
  switch (isu.code) {
    case 'invalid_type':
      return isu.input === undefined ? 'Bagian ini wajib diisi.' : 'Jenis isiannya tidak sesuai.';
    case 'too_big':
      if (isu.origin === 'string') return `Maksimal ${angka(isu.maximum)} huruf.`;
      if (isu.origin === 'array') return `Maksimal ${angka(isu.maximum)} baris.`;
      return `Nilainya paling besar ${angka(isu.maximum)}.`;
    case 'too_small':
      if (isu.origin === 'string') return `Minimal ${angka(isu.minimum)} huruf.`;
      if (isu.origin === 'array') return `Minimal ${angka(isu.minimum)} baris.`;
      return `Nilainya paling kecil ${angka(isu.minimum)}.`;
    case 'invalid_format':
      return 'Formatnya tidak sesuai.';
    case 'invalid_value':
      return 'Pilihan ini tidak tersedia.';
    case 'unrecognized_keys':
      return 'Ada isian yang tidak dikenal.';
    default:
      return 'Periksa kembali isian ini.';
  }
}

/** Tempat kesalahan, misalnya `"Wajib ada" baris 3`. */
function namaLokasi(path: PropertyKey[]): string {
  if (path.length === 0) return '"masukan"';
  const [bagian, baris] = path;
  const nama = NAMA_BAGIAN[String(bagian)];
  if (!nama) return `"${path.join('.')}"`;
  return typeof baris === 'number' ? `"${nama}" baris ${baris + 1}` : `"${nama}"`;
}

export function parseDenganSkema<T>(data: unknown, skema: ZodType<T>): T {
  const hasil = skema.safeParse(data, { error: pesanValidasi });
  if (!hasil.success) {
    const isuPertama = hasil.error.issues[0];
    const lokasi = namaLokasi(isuPertama?.path ?? []);
    throw new GalatAplikasi(
      'DATA_TIDAK_VALID',
      `Data tidak valid pada bagian ${lokasi}: ${isuPertama?.message ?? 'periksa kembali isian Anda.'}`,
      400,
      hasil.error.issues.map((i) => ({ path: i.path, pesan: i.message })),
    );
  }
  return hasil.data;
}
