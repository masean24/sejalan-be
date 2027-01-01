import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { GalatAplikasi } from '../kontrak/umum.js';
import { bacaEnv } from './env.js';

const BATAS_WAKTU_BASISDATA_MS = 10_000;

/** Permintaan ke Supabase yang menggantung diputus, supaya pengguna mendapat pesan galat dan bukan menunggu terus. */
const ambilDenganBatasWaktu: typeof fetch = (masukan, init) => {
  const batas = AbortSignal.timeout(BATAS_WAKTU_BASISDATA_MS);
  const sinyal = init?.signal ? AbortSignal.any([init.signal, batas]) : batas;
  return fetch(masukan, { ...init, signal: sinyal });
};

export interface IdentitasPengguna {
  userId: string;
  isAnonymous: boolean;
}

/**
 * Membuat klien Supabase dengan token akses milik pengguna agar kebijakan RLS
 * selalu aktif pada setiap kueri permintaan API.
 */
export function buatKlienPengguna(tokenAkses: string): SupabaseClient {
  const env = bacaEnv();
  if (!env.supabaseUrl || !env.supabasePublishableKey) {
    throw new GalatAplikasi(
      'KESALAHAN_SERVER',
      'Konfigurasi basis data Supabase belum lengkap di server.',
      500,
    );
  }

  return createClient(env.supabaseUrl, env.supabasePublishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: ambilDenganBatasWaktu,
      headers: {
        Authorization: `Bearer ${tokenAkses}`,
      },
    },
  });
}

/**
 * Membuat klien Supabase dengan kunci secret (melewati RLS).
 * Hanya boleh dipakai untuk tugas internal server: riwayat agen, batas pemakaian,
 * vendor simulasi, validasi tautan keluarga, dan atur ulang demo.
 */
export function buatKlienAdmin(): SupabaseClient {
  const env = bacaEnv();
  if (!env.supabaseUrl || !env.supabaseSecretKey) {
    throw new GalatAplikasi(
      'KESALAHAN_SERVER',
      'Konfigurasi kunci server Supabase belum lengkap.',
      500,
    );
  }

  return createClient(env.supabaseUrl, env.supabaseSecretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch: ambilDenganBatasWaktu },
  });
}

export async function verifikasiTokenPengguna(
  tokenAkses: string,
): Promise<IdentitasPengguna> {
  const klien = buatKlienPengguna(tokenAkses);
  const { data, error } = await klien.auth.getUser(tokenAkses);
  if (error) {
    const gangguanLayanan =
      error.name === 'AuthRetryableFetchError' ||
      error.status === 0 ||
      (error.status ?? 0) >= 500;
    if (gangguanLayanan) {
      throw new GalatAplikasi(
        'KESALAHAN_SERVER',
        'Layanan sesi sedang sibuk. Silakan coba lagi sebentar.',
        503,
        error.message,
      );
    }
  }
  if (error || !data.user) {
    throw new GalatAplikasi(
      'TIDAK_BERWENANG',
      'Sesi pengguna tidak sah atau sudah kedaluwarsa. Muat ulang halaman untuk masuk ulang.',
      401,
    );
  }

  return {
    userId: data.user.id,
    isAnonymous: Boolean(data.user.is_anonymous),
  };
}
