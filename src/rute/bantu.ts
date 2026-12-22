import type { Context } from 'hono';
import type { ZodType } from 'zod';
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

export function parseDenganSkema<T>(data: unknown, skema: ZodType<T>): T {
  const hasil = skema.safeParse(data);
  if (!hasil.success) {
    const isuPertama = hasil.error.issues[0];
    const lokasi = isuPertama?.path.join('.') || 'masukan';
    throw new GalatAplikasi(
      'DATA_TIDAK_VALID',
      `Data tidak valid pada bagian "${lokasi}": ${isuPertama?.message ?? 'periksa kembali isian Anda.'}`,
      400,
      hasil.error.issues.map((i) => ({ path: i.path, pesan: i.message })),
    );
  }
  return hasil.data;
}
