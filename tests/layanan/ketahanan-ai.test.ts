import { afterEach, describe, expect, it, vi } from 'vitest';
import { PenyediaLlmGanda, type HasilLoopAlatLlm } from '../../src/agen/penyedia-llm.js';
import { batasWaktuPanggilan, denganTenggatAi } from '../../src/agen/tenggat.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import { ekstrakBiayaDeterministik } from '../../src/layanan/ekstraktor-biaya.js';

type PilihanAgnes = { finish_reason?: string; message: Record<string, unknown> };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const jawab = (content: string, finish_reason = 'stop'): PilihanAgnes => ({
  finish_reason,
  message: { role: 'assistant', content },
});

const panggil = (argumen: string): PilihanAgnes => ({
  finish_reason: 'tool_calls',
  message: {
    role: 'assistant',
    content: null,
    tool_calls: [{ id: 'a', type: 'function', function: { name: 'hitung_kpr', arguments: argumen } }],
  },
});

/** Agnes palsu lewat fetch, Gemini tanpa kunci. Mengembalikan isi permintaan yang diterima Agnes. */
function siapkanAgnes(...pilihan: PilihanAgnes[]) {
  vi.stubEnv('AGNES_API_KEY', 'kunci-uji');
  vi.stubEnv('AGNES_BASE_URL', 'https://agnes.contoh.test/v1');
  vi.stubEnv('GOOGLE_API_KEY', '');
  const permintaan: string[] = [];
  vi.stubGlobal('fetch', async (_: unknown, init: RequestInit) => {
    const balasan = pilihan[permintaan.length] ?? pilihan.at(-1)!;
    permintaan.push(String(init.body));
    return Response.json({ choices: [{ index: 0, ...balasan }] });
  });
  return permintaan;
}

const jalankanLoop = (eksekutor = vi.fn(async () => ({ ok: true }))) =>
  new PenyediaLlmGanda().jalankanLoopAlat({
    promptSistem: 's',
    promptPengguna: 'p',
    alatDiizinkan: ['hitung_kpr'],
    eksekutor,
  });

describe('N5: jawaban AI yang rusak tidak diteruskan', () => {
  it.each([
    ['terpotong', jawab('Cicilan kalian aman karena', 'length')],
    ['terlalu panjang', jawab('panjang '.repeat(52_500))],
    ['berupa JSON rusak', jawab('{"ringkasan": "Cicilan')],
    ['berupa blok kode JSON', jawab('```json\n{"ringkasan": "x"}\n```')],
  ])('jawaban %s memakai cadangan', async (_nama, pilihan) => {
    siapkanAgnes(pilihan);
    const hasil = await jalankanLoop();
    expect(hasil).toMatchObject({ berhasil: false, modeCadangan: true, ringkasan: '' });
  });

  it('jawaban biasa tetap dipakai dan panjangnya dibatasi sejak permintaan', async () => {
    const permintaan = siapkanAgnes(jawab('Cicilan kalian masih aman.'));
    const hasil = await jalankanLoop();
    expect(hasil).toMatchObject({ berhasil: true, modeCadangan: false, ringkasan: 'Cicilan kalian masih aman.' });
    expect(JSON.parse(permintaan[0]!)).toMatchObject({ max_tokens: expect.any(Number) });
  });

  it('hasil alat tidak hilang bila hanya kalimat akhirnya yang terpotong', async () => {
    siapkanAgnes(panggil('{}'), jawab('Cicilan', 'length'));
    const eksekutor = vi.fn(async () => ({ ok: true }));
    const hasil = await jalankanLoop(eksekutor);
    expect(eksekutor).toHaveBeenCalledTimes(1);
    expect(hasil).toMatchObject({ berhasil: true, modeCadangan: true, ringkasan: '' });
    expect(hasil.alatDipanggil).toHaveLength(1);
  });

  it('argumen alat yang rusak tidak dijalankan dan AI diberi tahu', async () => {
    const permintaan = siapkanAgnes(panggil('{"harga_rumah": 40'), jawab('Selesai.'));
    const eksekutor = vi.fn(async () => ({ ok: true }));
    await jalankanLoop(eksekutor);
    expect(eksekutor).not.toHaveBeenCalled();
    expect(permintaan[1]).toContain('bukan JSON yang sah');
  });

  it('rincian vendor yang terlalu panjang dibaca ulang oleh pembaca cadangan', async () => {
    const raksasa = async () => `{"daftar_biaya": [], "x": "${'a'.repeat(420_000)}"}`;
    const hasil = await new PenyediaLlmGanda(raksasa, raksasa, false).ekstrakPenawaran(
      'Biaya genset Rp5.000.000.',
      300,
    );
    expect(hasil.modeCadangan).toBe(true);
    expect(hasil.biaya).toMatchObject([{ jenis: 'genset', nilai: 5_000_000 }]);
  });
});

describe('N6: semua panggilan AI dalam satu permintaan berbagi tenggat', () => {
  const menggantung = () => new Promise<string>(() => {});

  it('penyedia yang tidak pernah menjawab selesai sebelum batas 60 detik Vercel', async () => {
    vi.useFakeTimers();
    const llm = new PenyediaLlmGanda(menggantung, menggantung, true);
    const mulai = Date.now();
    const kerja = denganTenggatAi(async () => {
      await llm.ekstrakPenawaran('Biaya genset Rp5.000.000.', 300);
      await llm.susunRingkasanLangkah({ status: 'DRAF', ringkasanData: 'data', instruksi: '-' });
      return llm.susunPesanPersonal({
        vendorNama: 'Melati',
        kategori: 'katering',
        kotaKab: 'Kota Depok',
        jumlahTamu: 300,
        syaratWajib: [],
        fallback: 'pesan cadangan',
      });
    });
    await vi.runAllTimersAsync();
    const hasil = await kerja;
    expect(hasil.isi).toBe('pesan cadangan');
    expect(Date.now() - mulai).toBeLessThan(50_000);
  });

  it('loop alat berhenti walau setiap putaran hampir menyentuh batasnya sendiri', async () => {
    siapkanAgnes(panggil('{}'));
    const cepat = globalThis.fetch;
    vi.useFakeTimers();
    vi.stubGlobal('fetch', async (...isi: Parameters<typeof fetch>) => {
      await new Promise((lanjut) => setTimeout(lanjut, 17_000));
      return cepat(...isi);
    });
    const mulai = Date.now();
    let lamanya = Infinity;
    const kerja = jalankanLoop().finally(() => {
      lamanya = Date.now() - mulai;
    });
    await vi.advanceTimersByTimeAsync(120_000);
    const hasil = await kerja;
    expect(hasil.modeCadangan).toBe(true);
    expect(hasil.alasanFallback).toContain('batas waktu');
    expect(lamanya).toBeLessThan(50_000);
  });

  it('sisa waktu ikut mengecil dan panggilan ditolak bila sudah habis', () => {
    vi.useFakeTimers();
    denganTenggatAi(() => {
      expect(batasWaktuPanggilan(15_000, 'AI')).toBe(15_000);
      vi.advanceTimersByTime(40_000);
      expect(batasWaktuPanggilan(15_000, 'AI')).toBe(5_000);
      vi.advanceTimersByTime(4_500);
      expect(() => batasWaktuPanggilan(15_000, 'AI')).toThrow('sudah habis');
    });
    expect(batasWaktuPanggilan(15_000, 'AI')).toBe(15_000);
  });
});

describe('N8: pembaca cadangan menandai semua biaya', () => {
  it('memisahkan biaya yang disambung dengan kata "sama"', () => {
    const { biaya } = ekstrakBiayaDeterministik(
      'Halo kak, paketnya 185rb/pax ya, blm termasuk service charge 11% sama genset 3,5jt',
      300,
    );
    expect(biaya.map((b) => [b.jenis, b.nilai])).toEqual([
      ['katering', 55_500_000],
      ['layanan_pajak', 6_105_000],
      ['genset', 3_500_000],
    ]);
  });

  it('biaya "menyesuaikan" di tengah kalimat ditandai perlu ditanyakan', () => {
    const { biaya } = ekstrakBiayaDeterministik(
      'Sewa gedung 35jt, overtime 1,5jt per jam, parkir menyesuaikan',
      300,
    );
    expect(biaya).toContainEqual({
      jenis: 'keamanan_parkir',
      nilai: null,
      kutipan: 'parkir menyesuaikan',
      perlu_ditanyakan: true,
    });
    expect(biaya.map((b) => b.jenis)).toEqual(['sewa_gedung', 'lembur', 'keamanan_parkir']);
  });

  it('"sama" sebagai kata biasa dan menu yang menyesuaikan tidak menjadi biaya', () => {
    const { biaya } = ekstrakBiayaDeterministik(
      'Paket Rp200.000 per tamu, menu menyesuaikan selera, harganya sama dengan tahun lalu.',
      300,
    );
    expect(biaya.map((b) => [b.jenis, b.nilai])).toEqual([['katering', 60_000_000]]);
  });
});

describe('N24: Ko-Pilot tidak berhenti di janji', () => {
  async function tanya(pertanyaan: string, ringkasan: string) {
    const llm = new PenyediaLlmGanda(async () => '', async () => '', false);
    llm.jalankanLoopAlat = async (): Promise<HasilLoopAlatLlm> => ({
      berhasil: true,
      ringkasan,
      alatDipanggil: [],
      penyediaDipakai: 'agnes',
      modeCadangan: false,
    });
    const app = buatAplikasi({
      penyimpanan: new PenyimpananMemori(),
      llm,
      verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
    });
    const minta = async (jalur: string, isi: unknown) => {
      const res = await app.request(jalur, {
        method: 'POST',
        headers: { Authorization: 'Bearer dina', 'Content-Type': 'application/json' },
        body: JSON.stringify(isi),
      });
      return ((await res.json()) as { data: Record<string, unknown> }).data;
    };
    const { id } = await minta('/api/rencana', { contoh: true });
    return (await minta(`/api/rencana/${String(id)}/agen/tanya`, { pertanyaan })) as {
      jawaban: string;
      mode_cadangan: boolean;
      alat_dipanggil: Array<{ alat: string }>;
    };
  }

  it('K09: pertanyaan kelayakan subsidi dijawab dari hasil pengecekan', async () => {
    const hasil = await tanya(
      'Kami bisa ikut KPR subsidi tidak?',
      'Saya cek dulu ya. Kalian sudah punya rumah belum?',
    );
    expect(hasil.mode_cadangan).toBe(true);
    expect(hasil.alat_dipanggil.map((a) => a.alat)).toContain('cek_kpr_subsidi');
    expect(hasil.jawaban).toMatch(/KPR subsidi/);
    expect(hasil.jawaban).toMatch(/batas/);
    expect(hasil.jawaban).not.toMatch(/cek dulu ya|belum memiliki rumah terpenuhi/);
  });

  it('K26: total untuk jumlah tamu lain selalu disebut', async () => {
    const hasil = await tanya('klo tamunya 250 abis brp', 'Sebentar, saya hitung dulu untuk 250 tamu.');
    expect(hasil.jawaban).toContain('Rp110.000.000');
  });

  it('janji tanpa hasil diganti jawaban dari hitungan', async () => {
    const hasil = await tanya('Gimana caranya biar lebih cepat punya rumah?', 'Baik, saya periksa datanya dulu ya.');
    expect(hasil.mode_cadangan).toBe(true);
    expect(hasil.jawaban).toMatch(/\d/);
  });

  it('jawaban yang sudah memuat hasil tidak diganti', async () => {
    const jawaban = 'Kita hitung dari rencana kalian: batas menunggu kalian 20 bulan.';
    const hasil = await tanya('Berapa lama batas tunggu kami?', jawaban);
    expect(hasil.jawaban).toBe(jawaban);
    expect(hasil.mode_cadangan).toBe(false);
  });
});
