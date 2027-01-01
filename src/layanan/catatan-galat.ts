import { bacaEnv } from '../basisdata/env.js';
import { GalatAplikasi } from '../kontrak/umum.js';

/**
 * Catatan galat server: satu baris JSON per kejadian supaya mudah dicari di log Vercel.
 * Isi permintaan, token, dan data pasangan tidak pernah ikut dicatat.
 */

const JEDA_PERINGATAN_MS = 5 * 60_000;
const BATAS_WAKTU_PERINGATAN_MS = 2_000;
let peringatanTerakhir = 0;

const POLA_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Membuang alamat email, tautan, token, id, dan angka panjang dari pesan galat. */
export function samarkanPesan(teks: string): string {
  return teks
    .replace(/https?:\/\/\S+/gi, '<tautan>')
    .replace(/[^\s@<>"']+@[^\s@<>"']+/g, '<email>')
    .replace(POLA_UUID, '<id>')
    .replace(/\bSJ-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}\b/gi, '<token>')
    .replace(/[A-Za-z0-9_-]{24,}/g, '<token>')
    .replace(/\d[\d.,]{3,}/g, '<angka>')
    .slice(0, 300);
}

export interface BarisCatatanGalat {
  jenis: 'galat_server';
  waktu: string;
  metode: string;
  jalur: string;
  status: number;
  nama: string;
  pesan: string;
}

export function adalahGalatServer(galat: unknown): boolean {
  return !(galat instanceof GalatAplikasi) || galat.statusHttp >= 500;
}

export function susunCatatanGalat(
  galat: unknown,
  permintaan: { metode: string; jalur: string },
): BarisCatatanGalat {
  const rincian =
    galat instanceof GalatAplikasi && typeof galat.detail === 'string' ? `: ${galat.detail}` : '';
  const pesan = galat instanceof Error ? `${galat.message}${rincian}` : String(galat);
  return {
    jenis: 'galat_server',
    waktu: new Date().toISOString(),
    metode: permintaan.metode,
    jalur: permintaan.jalur.replace(POLA_UUID, ':id'),
    status: galat instanceof GalatAplikasi ? galat.statusHttp : 500,
    nama: galat instanceof Error ? galat.name : typeof galat,
    pesan: samarkanPesan(pesan),
  };
}

async function kirimPeringatan(baris: BarisCatatanGalat): Promise<void> {
  const { alertWebhookUrl } = bacaEnv();
  const masihDalamJeda = Date.now() - peringatanTerakhir < JEDA_PERINGATAN_MS;
  if (!alertWebhookUrl.startsWith('https://') || masihDalamJeda) return;

  peringatanTerakhir = Date.now();
  const teks = `Sejalan backend: galat ${baris.status} di ${baris.metode} ${baris.jalur} (${baris.nama})`;
  try {
    await fetch(alertWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Slack membaca `text`, Discord membaca `content`
      body: JSON.stringify({ text: teks, content: teks }),
      signal: AbortSignal.timeout(BATAS_WAKTU_PERINGATAN_MS),
    });
  } catch {
    // Peringatan yang gagal tidak boleh mengganggu jawaban ke pengguna
  }
}

/** Mencatat galat server. Penolakan biasa (4xx) tidak dicatat karena bukan kerusakan. */
export async function catatGalat(
  galat: unknown,
  permintaan: { metode: string; jalur: string },
): Promise<void> {
  if (!adalahGalatServer(galat)) return;
  const baris = susunCatatanGalat(galat, permintaan);
  console.error(JSON.stringify(baris));
  await kirimPeringatan(baris);
}
