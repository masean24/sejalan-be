import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { buatAplikasi } from '../src/app.js';
import { buatKlienAdmin } from '../src/basisdata/klien.js';

/**
 * Uji live hasil audit PR #1 dan PR #2 dengan AI asli, tiap putaran memakai sesi anonim baru.
 *   TARGET_URL=https://sejalan-be.vercel.app npx tsx scripts/uji-live-audit.ts
 *   PAKSA_GEMINI=1 npx tsx scripts/uji-live-audit.ts   (server lokal tanpa Agnes, supaya Gemini yang menjawab)
 */
const JUMLAH_PUTARAN = 3;
const PESTA_300_TAMU = 120_000_000;

type Json = Record<string, unknown>;

/** Semua biaya pesta yang tertulis untuk 300 tamu, di bagian mana pun dari respons. */
function biayaPesta300(nilai: unknown): number[] {
  if (Array.isArray(nilai)) return nilai.flatMap(biayaPesta300);
  if (nilai === null || typeof nilai !== 'object') return [];
  const objek = nilai as Json;
  const tamu = objek.jumlah_tamu ?? objek.target_tamu;
  const sendiri = tamu === 300 && typeof objek.biaya_pesta === 'number' ? [objek.biaya_pesta] : [];
  return [...sendiri, ...Object.values(objek).flatMap(biayaPesta300)];
}

async function putaran(
  nomor: number,
  kirim: (jalur: string, init?: RequestInit) => Response | Promise<Response>,
  penyediaWajib: string | null,
): Promise<string[]> {
  const gagal: string[] = [];
  const cek = (nama: string, lulus: boolean, rincian: unknown = '') => {
    console.log(`[${nomor}] ${lulus ? 'LULUS' : 'GAGAL'} ${nama}`, rincian);
    if (!lulus) gagal.push(`[${nomor}] ${nama}`);
  };

  const publik = createClient(process.env.SUPABASE_URL ?? '', process.env.SUPABASE_PUBLISHABLE_KEY ?? '', {
    auth: { persistSession: false },
  });
  const { data: sesi, error } = await publik.auth.signInAnonymously();
  if (error || !sesi.session || !sesi.user) throw new Error(`Login anonim gagal: ${error?.message ?? 'tanpa sesi'}`);
  const token = sesi.session.access_token;
  let rencanaId: string | null = null;

  const minta = async (metode: string, jalur: string, isi?: unknown) => {
    const res = await kirim(jalur, {
      method: metode,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: isi === undefined ? undefined : JSON.stringify(isi),
    });
    const teks = await res.text();
    return { status: res.status, teks, data: ((JSON.parse(teks) as Json).data ?? {}) as Json };
  };

  try {
    const buat = await minta('POST', '/api/rencana', { contoh: true });
    cek('buat rencana contoh', buat.status === 201, buat.status);
    rencanaId = String(buat.data.id);
    const dasar = `/api/rencana/${rencanaId}`;
    const pihak = buat.data.pihak as Array<{ id: string; peran: string }>;
    const keluarga = pihak.find((p) => p.peran === 'keluarga');

    const [sebagaiKeluarga, ringkasan] = await Promise.all([
      minta('GET', `${dasar}?sebagai=${keluarga?.id}`),
      minta('GET', `${dasar}/ringkasan-keluarga`),
    ]);
    cek(
      'batas_rahasia tidak bocor ke keluarga',
      [sebagaiKeluarga, ringkasan].every((r) => {
        const daftar = r.data.pihak as Array<{ peran: string; masukan: Json | null }>;
        // Kolom milik keluarga sendiri boleh ada dan isinya selalu null
        const calon = daftar.filter((p) => p.peran !== 'keluarga');
        return (
          r.status === 200 &&
          calon.length === 2 &&
          calon.every((p) => !p.masukan || !('batas_rahasia' in p.masukan)) &&
          !r.teks.includes('125000000')
        );
      }),
    );

    const agen = await minta('POST', `${dasar}/agen/jalankan`, {
      instruksi: 'Hitung 3 skenario pesta untuk 300 tamu dan cek rumah kami',
    });
    const biayaAgen = biayaPesta300(agen.data);
    cek('agen/jalankan: pesta 300 tamu Rp120 juta', biayaAgen.length > 0 && biayaAgen.every((b) => b === PESTA_300_TAMU), [
      ...new Set(biayaAgen),
    ]);
    cek(
      'agen/jalankan dijawab AI asli',
      penyediaWajib ? agen.data.penyedia_ai === penyediaWajib : agen.data.mode_cadangan === false,
      agen.data.penyedia_ai,
    );
    cek('agen/jalankan memakai rumah_terdekat', 'rumah_terdekat' in ((agen.data.data ?? {}) as Json));

    const rumah = await minta('GET', `${dasar}/rumah-terdekat`);
    const pilihan = (rumah.data.pilihan ?? []) as Array<{
      jumlah_tamu: number;
      rumah: Array<{ lewat_batas_tunggu: boolean; lewat_batas_rasio: boolean }>;
    }>;
    cek(
      'rumah-terdekat berisi rumah yang terjangkau',
      rumah.status === 200 &&
        pilihan.length === 3 &&
        pilihan.some((p) => p.rumah.length > 0) &&
        pilihan.every((p) => p.rumah.every((r) => !r.lewat_batas_tunggu && !r.lewat_batas_rasio)),
      pilihan.map((p) => `${p.jumlah_tamu} tamu: ${p.rumah.length} rumah`),
    );

    const tanya = await minta('POST', `${dasar}/agen/tanya`, {
      pertanyaan: 'Berapa total biaya pesta kami untuk 300 tamu, dan apakah target rumah masih aman?',
    });
    const biayaTanya = biayaPesta300(tanya.data);
    cek('agen/tanya: pesta 300 tamu Rp120 juta', tanya.status === 200 && biayaTanya.every((b) => b === PESTA_300_TAMU), {
      penyedia: tanya.data.penyedia_ai,
      biaya: [...new Set(biayaTanya)],
      jawaban: tanya.data.jawaban,
    });

    const jawaban = String(tanya.data.jawaban);
    // Subtotal katering Rp60 juta boleh disebut, tetapi total lain berarti AI menjumlahkan sendiri
    const total = [...jawaban.matchAll(/total[^\n]{0,80}?Rp\s?([\d.]+)(\s*juta)?/gi)].map(
      (m) => Number(m[1]!.replace(/\./g, '')) * (m[2] ? 1_000_000 : 1),
    );
    cek(
      'agen/tanya: teks jawaban menyebut total Rp120 juta',
      /Rp\s?120(?:\.000\.000|\s*juta)/i.test(jawaban) && total.every((t) => t === PESTA_300_TAMU || t === 60_000_000),
      total,
    );
    cek('agen/tanya dijawab AI asli', tanya.data.mode_cadangan === false, tanya.data.penyedia_ai);

    const penawaran = async (isi: string) => {
      const res = await minta('POST', `${dasar}/penawaran-manual`, {
        vendor_nama: 'Vendor Uji Audit',
        kategori: 'katering',
        isi_chat_penawaran: isi,
        jumlah_tamu: 300,
      });
      const { biaya } = res.data.penawaran as { biaya: Array<{ jenis: string; nilai: number | null }> };
      return { penyedia: res.data.penyedia_ai, biaya: biaya.map((b) => `${b.jenis}=${b.nilai}`) };
    };
    const pax = await penawaran(
      'Halo kak, paket prasmanan Rp185.000/pax minimal 300 pax ya. Harga belum termasuk service charge 11%.',
    );
    cek(
      '/pax + 11% = Rp55.500.000 + Rp6.105.000',
      pax.biaya.join() === 'katering=55500000,layanan_pajak=6105000',
      pax,
    );
    const allIn = await penawaran('Paket all-in Rp200.000 per tamu sudah termasuk pajak dan layanan.');
    cek('penawaran dibaca AI asli', [pax, allIn].every((p) => p.penyedia !== 'cadangan_deterministik'));
    cek('paket all-in tanpa biaya tambahan', allIn.biaya.join() === 'katering=60000000', allIn);
  } finally {
    const admin = buatKlienAdmin();
    if (rencanaId) {
      const { error: galat } = await admin.from('rencana').delete().eq('id', rencanaId);
      cek('data rencana uji dihapus', !galat, galat?.message);
    }
    const { error: galat } = await admin.auth.admin.deleteUser(sesi.user.id);
    cek('pengguna anonim uji dihapus', !galat, galat?.message);
  }
  return gagal;
}

async function main() {
  const paksaGemini = process.env.PAKSA_GEMINI === '1';
  if (paksaGemini) process.env.AGNES_API_KEY = '';
  const target = paksaGemini ? undefined : process.env.TARGET_URL?.replace(/\/$/, '');
  const app = target ? null : buatAplikasi();
  console.log('Target uji:', target ?? `server lokal${paksaGemini ? ' (hanya Gemini)' : ''}`);

  // Berurutan, karena akun AI gratis membatasi jumlah permintaan per menit
  const gagal: string[] = [];
  for (let nomor = 1; nomor <= JUMLAH_PUTARAN; nomor++) {
    try {
      gagal.push(
        ...(await putaran(
          nomor,
          (jalur, init) => (target ? fetch(`${target}${jalur}`, init) : app!.request(jalur, init)),
          paksaGemini ? 'gemini' : null,
        )),
      );
    } catch (err) {
      gagal.push(`[${nomor}] ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  console.log(gagal.length === 0 ? `SEMUA LULUS (${JUMLAH_PUTARAN} putaran)` : `GAGAL:\n${gagal.join('\n')}`);
  process.exit(gagal.length === 0 ? 0 : 1);
}

void main();
