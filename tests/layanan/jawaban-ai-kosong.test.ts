import { afterEach, describe, expect, it, vi } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';

const PERTANYAAN = 'Kalau bunga naik 2%, batas tamu aman kami berapa?';
const ADA_HURUF = /\p{L}/u;

const TANPA_ISI: Array<[nama: string, ringkasan: string]> = [
  ['satu titik', '.'],
  ['tiga titik', '...'],
  ['spasi', '   '],
  ['kosong', ''],
  ['titik tebal Markdown', '**.**'],
  ['emoji dan titik', '✅ .'],
  ['titik yang tersisa setelah kalimat berangka karangan dibuang', '.\nCicilannya Rp99.123.000 per bulan.'],
];

type Rencana = { id: string; versi: number; pihak: Array<{ id: string; peran: string }> };
type HasilTanya = { jawaban: string; mode_cadangan: boolean; alat_dipanggil: Array<{ alat: string }> };
type HasilLangkah = { status_akhir: string; ringkasan: string; mode_cadangan: boolean };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function siapkan(llm: PenyediaLlmGanda) {
  const app = buatAplikasi({
    penyimpanan: new PenyimpananMemori(),
    llm,
    verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
  });
  const minta = async <T>(metode: string, jalur: string, isi?: unknown): Promise<T> => {
    const res = await app.request(jalur, {
      method: metode,
      headers: { Authorization: 'Bearer dina', 'Content-Type': 'application/json' },
      body: isi === undefined ? undefined : JSON.stringify(isi),
    });
    const json = (await res.json()) as { data: T; pesan?: string };
    expect(res.ok, json.pesan).toBe(true);
    return json.data;
  };
  const { id } = await minta<Rencana>('POST', '/api/rencana', { contoh: true });
  const jalur = `/api/rencana/${id}`;
  return {
    tanya: (pertanyaan: string) => minta<HasilTanya>('POST', `${jalur}/agen/tanya`, { pertanyaan }),
    jalankan: () => minta<HasilLangkah>('POST', `${jalur}/agen/jalankan`, {}),
    setujuiBatasPesta: async () => {
      const { versi, pihak } = await minta<Rencana>('GET', jalur);
      for (const calon of pihak.filter((p) => p.peran.startsWith('calon_'))) {
        await minta('POST', `${jalur}/persetujuan`, {
          pihak_id: calon.id,
          versi,
          objek: 'batas_pesta',
          keputusan: 'setuju',
        });
      }
    },
  };
}

/** AI yang menjawab langsung tanpa memanggil alat. */
function aiMenjawab(ringkasan: string) {
  const llm = new PenyediaLlmGanda(async () => '', async () => '', false);
  llm.jalankanLoopAlat = async () => ({
    berhasil: true,
    ringkasan,
    alatDipanggil: [],
    penyediaDipakai: 'agnes',
    modeCadangan: false,
  });
  return siapkan(llm);
}

describe('jawaban AI tanpa huruf atau angka dianggap kosong', () => {
  it.each(TANPA_ISI)('Tanya agen memakai hitungan sistem: %s', async (_nama, ringkasan) => {
    const { tanya } = await aiMenjawab(ringkasan);
    const hasil = await tanya(PERTANYAAN);
    expect(hasil.jawaban).toMatch(/cicilannya Rp\d/);
    expect(hasil.mode_cadangan).toBe(true);
    expect(hasil.alat_dipanggil.map((a) => a.alat)).toContain('hitung_kpr');
  });

  it('Tanya agen memakai hasil alat bila AI menutupnya hanya dengan titik', async () => {
    vi.stubEnv('AGNES_API_KEY', 'kunci-uji');
    vi.stubEnv('AGNES_BASE_URL', 'https://agnes.contoh.test/v1');
    vi.stubEnv('GOOGLE_API_KEY', '');
    const balasan = [
      {
        finish_reason: 'tool_calls',
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [
            { id: 'a', type: 'function', function: { name: 'cari_solusi_kompromi', arguments: '{}' } },
          ],
        },
      },
      { finish_reason: 'stop', message: { role: 'assistant', content: '.' } },
    ];
    vi.stubGlobal('fetch', async () => Response.json({ choices: [{ index: 0, ...balasan.shift() }] }));

    const { tanya } = await siapkan(new PenyediaLlmGanda());
    const hasil = await tanya(PERTANYAAN);
    expect(balasan).toHaveLength(0);
    expect(hasil.jawaban).toMatch(/\d+ tamu/);
    expect(hasil.mode_cadangan).toBe(true);
  });

  it.each(TANPA_ISI)('ringkasan agen di gerbang 1 dan 2 tetap berupa kalimat: %s', async (_nama, ringkasan) => {
    const { jalankan, setujuiBatasPesta } = await aiMenjawab(ringkasan);
    const batasPesta = await jalankan();
    expect(batasPesta).toMatchObject({ status_akhir: 'MENUNGGU_BATAS', mode_cadangan: true });
    expect(batasPesta.ringkasan).toMatch(ADA_HURUF);

    await setujuiBatasPesta();
    const pesanVendor = await jalankan();
    expect(pesanVendor).toMatchObject({ status_akhir: 'MENUNGGU_IZIN_KIRIM', mode_cadangan: true });
    expect(pesanVendor.ringkasan).toMatch(ADA_HURUF);
  });

  it.each(['Ya.', '150', 'Aman 👍'])('jawaban pendek yang ada isinya tetap dipakai: %s', async (ringkasan) => {
    const { tanya } = await aiMenjawab(ringkasan);
    const hasil = await tanya('Apakah rencana kami masih sesuai?');
    expect(hasil.jawaban).toBe(ringkasan.replace(' 👍', ''));
    expect(hasil.mode_cadangan).toBe(false);
  });
});

describe('ringkasan langkah tanpa isi (gerbang 3)', () => {
  const konteks = { status: 'MENUNGGU_KUNCI', ringkasanData: 'Biaya tambahan Rp15.000.000.', instruksi: '' };

  it.each(['.', '...', '   '])('AI kedua dicoba, lalu data sistem dipakai: "%s"', async (teks) => {
    const tanpaIsi = async () => teks;
    const adaIsi = async () => 'Biaya tambahannya Rp15.000.000.';
    expect(await new PenyediaLlmGanda(tanpaIsi, adaIsi, false).susunRingkasanLangkah(konteks)).toEqual({
      ringkasan: 'Biaya tambahannya Rp15.000.000.',
      penyediaDipakai: 'gemini',
      modeCadangan: false,
    });
    expect(await new PenyediaLlmGanda(tanpaIsi, tanpaIsi, false).susunRingkasanLangkah(konteks)).toEqual({
      ringkasan: konteks.ringkasanData,
      penyediaDipakai: 'cadangan_deterministik',
      modeCadangan: true,
    });
  });
});
