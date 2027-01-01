import { describe, expect, it } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import {
  ekstrakBiayaDeterministik,
  hitungUlangNominalSatuanDanPersen,
  type ButirBiayaTerbongkar,
} from '../../src/layanan/ekstraktor-biaya.js';

const RASA =
  'Halo Kak, terima kasih sudah menghubungi Rasa Asri Catering (Simulasi). Untuk paket katering 300 tamu, harga brosur Rp200.000 per tamu. Harga belum termasuk layanan dan pajak 15% dari total katering. Listrik tambahan dikenakan Rp2.500.000. Apabila acara berlangsung lewat pukul 21.00 dikenakan biaya lembur Rp3.500.000.';

const butir = (
  jenis: string,
  nilai: number | null,
  kutipan: string,
  perlu_ditanyakan = nilai === null,
): ButirBiayaTerbongkar => ({ jenis, nilai, kutipan, perlu_ditanyakan });

const KATERING = butir('katering', 200_000, 'harga brosur Rp200.000 per tamu');
const PAJAK = butir('layanan_pajak', 9_000_000, 'Harga belum termasuk layanan dan pajak 15% dari total katering');
const LISTRIK = butir('listrik', 2_500_000, 'Listrik tambahan dikenakan Rp2.500.000');
const KUTIPAN_LEMBUR = 'Apabila acara berlangsung lewat pukul 21.00 dikenakan biaya lembur Rp3.500.000';
const LEMBUR = butir('lembur', 3_500_000, KUTIPAN_LEMBUR);

/** Variasi bacaan untuk balasan yang sama, dicatat dari AI di backend live pada 1 dan 2 Januari 2027. */
const VARIASI: Array<[string, ButirBiayaTerbongkar[]]> = [
  ['lengkap', [KATERING, PAJAK, LISTRIK, LEMBUR]],
  ['lembur ditandai ragu', [KATERING, PAJAK, LISTRIK, { ...LEMBUR, perlu_ditanyakan: true }]],
  ['angka lembur dikosongkan', [KATERING, PAJAK, LISTRIK, butir('lembur', null, KUTIPAN_LEMBUR)]],
  ['lembur terlewat', [KATERING, butir('pajak', 9_000_000, 'pajak 15% dari total katering'), LISTRIK]],
  [
    'layanan dan pajak dipecah',
    [
      KATERING,
      butir('layanan', null, 'Harga belum termasuk layanan'),
      butir('pajak', 9_000_000, 'pajak 15% dari total katering'),
      LISTRIK,
      LEMBUR,
    ],
  ],
];

interface Rencana {
  id: string;
  pihak: Array<{ id: string; peran: string }>;
  skenario: Array<{ jumlah_tamu: number; biaya_pesta: number; bulan_menunggu: number | null }>;
}
interface HasilAgen {
  status_akhir: string;
  data: { kelompok_id: string };
}
interface Perbandingan {
  vendor_diusulkan: string | null;
  daftar: Array<{ status: string; total: number | null }>;
}

const hitung = (daftar: ButirBiayaTerbongkar[], isi: string) => hitungUlangNominalSatuanDanPersen(daftar, 300, isi);
const ringkas = (daftar: ButirBiayaTerbongkar[]) => daftar.map((b) => [b.jenis, b.nilai, b.perlu_ditanyakan]);

describe('balasan yang sama selalu menghasilkan biaya yang sama', () => {
  it.each(VARIASI)('AI: %s', (_, bacaan) => {
    const hasil = hitung(bacaan, RASA);
    const benar = [
      ['katering', 60_000_000, false],
      ['layanan_pajak', 9_000_000, false],
      ['listrik', 2_500_000, false],
      ['lembur', 3_500_000, false],
    ];
    expect(ringkas(hasil)).toEqual(benar);
    // Perbandingan vendor menghitung ulang biaya yang sudah tersimpan
    expect(ringkas(hitung(hasil, RASA))).toEqual(benar);
  });

  it.each(VARIASI)('usulan dan skenario tiga katering tetap sama. AI: %s', async (_, bacaan) => {
    const jawab = async (_sistem: string, pertanyaan: string) => {
      // Hanya balasan Rasa Asri yang dibaca AI. Permintaan lain memakai pembaca tanpa AI.
      if (!pertanyaan.includes('<balasan_vendor>') || !pertanyaan.includes('Rasa Asri')) throw new Error('AI offline di CI');
      return JSON.stringify({ vendor_penuh: false, daftar_biaya: bacaan });
    };
    const app = buatAplikasi({
      penyimpanan: new PenyimpananMemori(),
      llm: new PenyediaLlmGanda(jawab, jawab, false),
      verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
    });
    const minta = async <T>(metode: string, jalur: string, isi?: unknown) => {
      const res = await app.request(`/api/rencana${jalur}`, {
        method: metode,
        headers: { Authorization: 'Bearer dina', 'Content-Type': 'application/json', 'Idempotency-Key': 'kirim-sekali' },
        body: isi === undefined ? undefined : JSON.stringify(isi),
      });
      const json = (await res.json()) as { ok: boolean; pesan?: string; data: T };
      expect(json.ok, json.pesan).toBe(true);
      return json.data;
    };

    const { id, pihak } = await minta<Rencana>('POST', '', { contoh: true });
    const setujuiBerdua = async (isi: Record<string, unknown>) => {
      for (const p of pihak.filter((x) => x.peran !== 'keluarga')) {
        await minta('POST', `/${id}/persetujuan`, { pihak_id: p.id, versi: 1, keputusan: 'setuju', ...isi });
      }
    };
    await minta('POST', `/${id}/agen/jalankan`, {});
    await setujuiBerdua({ objek: 'batas_pesta' });
    const draf = await minta<HasilAgen>('POST', `/${id}/agen/jalankan`, { jumlah_vendor: 3 });
    await setujuiBerdua({ objek: 'pesan_vendor', kelompok_id: draf.data.kelompok_id });
    await minta('POST', `/${id}/kelompok-pesan/${draf.data.kelompok_id}/kirim`);
    const hasil = await minta<HasilAgen>('POST', `/${id}/agen/jalankan`, {});

    const banding = await minta<Perbandingan>('GET', `/${id}/perbandingan-vendor`);
    expect(banding.vendor_diusulkan).toBe('Rasa Asri Catering (Simulasi)');
    expect(banding.daftar.map((v) => [v.status, v.total])).toEqual([
      ['pasti', 75_000_000],
      ['pasti', 77_155_000],
      ['belum_pasti', 45_000_000],
    ]);
    expect(hasil.status_akhir).toBe('MENUNGGU_KUNCI');
    const { skenario } = await minta<Rencana>('GET', `/${id}`);
    expect(skenario.map((s) => [s.jumlah_tamu, s.biaya_pesta, s.bulan_menunggu])).toContainEqual([250, 120_000_000, 20]);
  });
});

describe('tanda ragu mengikuti tulisan vendor, bukan pendapat AI', () => {
  const nilaiBersama = async (kalimat: string, kutipan: string, jenis: string, nilai: number) => {
    const isi = `Paket katering 300 tamu Rp180.000 per tamu. ${kalimat}`;
    const katering = butir('katering', 180_000, 'Paket katering 300 tamu Rp180.000 per tamu');
    return [true, false].map(
      (raguAi) => hitung([katering, butir(jenis, nilai, kutipan, raguAi)], isi).find((b) => b.jenis === jenis)?.perlu_ditanyakan,
    );
  };

  it.each([
    ['Biaya listrik sekitar Rp2.000.000.', 'Biaya listrik sekitar Rp2.000.000', 'listrik', 2_000_000],
    ['Genset kisaran 3-4 juta.', 'Genset kisaran 3-4 juta', 'genset', 4_000_000],
    ['Genset Rp3.000.000 - Rp4.000.000.', 'Genset Rp3.000.000 - Rp4.000.000', 'genset', 4_000_000],
    ['Genset 3 sampai 4 juta ya kak.', 'Genset 3 sampai 4 juta', 'genset', 4_000_000],
    ['Kebersihan Rp750.000, bisa berubah tergantung gedung.', 'Kebersihan Rp750.000', 'kebersihan', 750_000],
    ['Listrik Rp2.500.000 tergantung pemakaian.', 'Listrik Rp2.500.000', 'listrik', 2_500_000],
    ['Genset mulai dari Rp3.000.000.', 'Genset mulai dari Rp3.000.000', 'genset', 3_000_000],
    ['Estimasi biaya listrik Rp2.000.000.', 'biaya listrik Rp2.000.000', 'listrik', 2_000_000],
    ['Listrik tambahan Rp1.500.000 belum fix, nanti kami info lagi.', 'Listrik tambahan Rp1.500.000', 'listrik', 1_500_000],
    ['Genset kurang lebih 3 juta.', 'Genset kurang lebih 3 juta', 'genset', 3_000_000],
    ['Genset 3 jutaan kak.', 'Genset 3 jutaan', 'genset', 3_000_000],
  ])('belum pasti: %s', async (kalimat, kutipan, jenis, nilai) => {
    expect(await nilaiBersama(kalimat, kutipan, jenis, nilai)).toEqual([true, true]);
  });

  it.each([
    ['Apabila lewat pukul 21.00 dikenakan biaya lembur Rp3.500.000.', 'biaya lembur Rp3.500.000', 'lembur', 3_500_000],
    ['Lembur Rp500.000 per jam kalau lewat jam 9 malam.', 'Lembur Rp500.000 per jam', 'lembur', 500_000],
    ['Acara mulai pukul 10.00 dengan listrik tambahan Rp2.500.000.', 'listrik tambahan Rp2.500.000', 'listrik', 2_500_000],
    ['Untuk sekitar 300 tamu, genset Rp3.000.000.', 'genset Rp3.000.000', 'genset', 3_000_000],
    ['Genset Rp3.000.000, parkir menyesuaikan.', 'Genset Rp3.000.000', 'genset', 3_000_000],
    ['Genset Rp3.000.000 dan parkir tergantung gedung.', 'Genset Rp3.000.000', 'genset', 3_000_000],
    ['Genset Rp3.000.000,- untuk 300-400 tamu.', 'Genset Rp3.000.000,-', 'genset', 3_000_000],
    ['Jika butuh genset biayanya tiga juta rupiah.', 'genset biayanya tiga juta rupiah', 'genset', 3_000_000],
  ])('sudah pasti: %s', async (kalimat, kutipan, jenis, nilai) => {
    expect(await nilaiBersama(kalimat, kutipan, jenis, nilai)).toEqual([false, false]);
  });

  it('pembaca tanpa AI memakai aturan yang sama', () => {
    const { biaya } = ekstrakBiayaDeterministik(
      'Paket katering Rp180.000 per tamu, menu menyesuaikan selera. Biaya listrik sekitar Rp2.000.000. Kebersihan Rp750.000, bisa berubah tergantung gedung. Lembur Rp500.000 per jam.',
      300,
    );
    expect(ringkas(biaya)).toEqual([
      ['katering', 54_000_000, false],
      ['listrik', 2_000_000, true],
      ['kebersihan', 750_000, true],
      ['lembur', 500_000, false],
    ]);
  });

  it('biaya yang memang tanpa angka tetap ditanyakan', () => {
    const isi =
      'Paket prasmanan 300 tamu harganya Rp150.000 per tamu. Biaya listrik pemanas dan kebersihan menyesuaikan kondisi gedung di hari H ya Kak. Service charge menyusul, pajak 10% dari katering.';
    const hasil = hitung(
      [
        butir('katering', 150_000, 'harganya Rp150.000 per tamu'),
        butir('listrik', null, 'Biaya listrik pemanas dan kebersihan menyesuaikan kondisi gedung di hari H'),
        butir('layanan', null, 'Service charge menyusul'),
        butir('pajak', 4_500_000, 'pajak 10% dari katering'),
      ],
      isi,
    );
    expect(hasil.filter((b) => b.nilai === null).map((b) => b.kutipan)).toEqual([
      'Biaya listrik pemanas dan kebersihan menyesuaikan kondisi gedung di hari H',
      'Service charge menyusul',
    ]);
    expect(hasil.every((b) => b.perlu_ditanyakan === (b.nilai === null))).toBe(true);
  });

  it('angka milik biaya lain tidak dipindahkan ke biaya yang kosong', () => {
    const isi = 'Paket katering Rp60.000.000. Biaya kebersihan belum ada di paket katering Rp60.000.000 itu.';
    const hasil = hitung(
      [
        butir('katering', 60_000_000, 'Paket katering Rp60.000.000'),
        butir('kebersihan', null, 'Biaya kebersihan belum ada di paket katering Rp60.000.000 itu'),
      ],
      isi,
    );
    expect(ringkas(hasil)).toEqual([
      ['katering', 60_000_000, false],
      ['kebersihan', null, true],
    ]);
  });
});

describe('biaya yang terlewat hanya dilengkapi bila vendor memang menagihnya', () => {
  const katering = butir('katering', 200_000, 'Paket katering Rp200.000 per tamu');

  it.each([
    'Sudah termasuk listrik senilai Rp2.500.000.',
    'Biaya listrik yang biasanya Rp2.500.000 tidak perlu kakak bayar.',
    'Biaya lembur yang sebelumnya Rp3.500.000 sekarang tidak ada.',
    'Ada biaya jaminan kebersihan Rp1.000.000 yang dikembalikan setelah acara.',
    'Bonus tambahan lampu sorot dan listrik Rp1.500.000.',
    'Pembayaran DP Rp5.000.000 saat kunci tanggal.',
    'Biaya kebersihan Rp750.000 dibayar tamu sendiri ke pengelola.',
  ])('tidak menambah biaya: %s', (kalimat) => {
    expect(ringkas(hitung([katering], `Paket katering Rp200.000 per tamu. ${kalimat}`))).toEqual([['katering', 60_000_000, false]]);
  });

  it.each([
    ['Belum termasuk biaya genset Rp3.000.000.', 'genset', 3_000_000],
    ['Jika memakai katering dari luar dikenakan biaya charge katering luar Rp5.000.000.', 'charge_katering_luar', 5_000_000],
    ['Kalau lewat jam 9 malam kena lembur 1,5 juta.', 'lembur', 1_500_000],
  ])('melengkapi: %s', (kalimat, jenis, nilai) => {
    expect(ringkas(hitung([katering], `Paket katering Rp200.000 per tamu. ${kalimat}`))).toEqual([
      ['katering', 60_000_000, false],
      [jenis, nilai, false],
    ]);
  });

  it('setiap biaya Pawon Kirana Asih yang terlewat dilengkapi, jadi totalnya tidak pernah terlihat lebih murah', () => {
    const isi =
      'Halo Kak, paket katering 300 tamu harganya Rp185.000 per tamu. Harga belum termasuk service charge 11% dan PB1 10%. Sewa alat saji Rp6.000.000. Listrik pemanas makanan Rp4.000.000.';
    const lengkap = [
      butir('katering', 185_000, 'harganya Rp185.000 per tamu'),
      butir('service charge', null, 'service charge 11%'),
      butir('pajak', null, 'PB1 10%'),
      butir('sewa alat saji', 6_000_000, 'Sewa alat saji Rp6.000.000'),
      butir('listrik', 4_000_000, 'Listrik pemanas makanan Rp4.000.000'),
    ];
    for (const terlewat of [null, ...lengkap.slice(1)]) {
      const hasil = hitung(lengkap.filter((b) => b !== terlewat), isi);
      expect(hasil.reduce((n, b) => n + (b.nilai ?? 0), 0), terlewat?.kutipan).toBe(77_155_000);
      expect(hasil.some((b) => b.perlu_ditanyakan)).toBe(false);
    }
  });

  it('satu persen yang dikosongkan AI tetap dihitung walau persen lain di kalimat itu terbaca', () => {
    const isi = 'Paket katering Rp200.000 per tamu. Harga belum termasuk service charge 11% dan PB1 10%.';
    const hasil = hitung(
      [katering, butir('service charge', null, 'Harga belum termasuk service charge'), butir('pajak', null, 'PB1 10%')],
      isi,
    );
    expect(hasil.map((b) => b.nilai).sort()).toEqual([60_000_000, 6_000_000, 6_600_000].sort());
    expect(hasil.some((b) => b.perlu_ditanyakan)).toBe(false);
  });

  it('teks vendor yang sangat panjang tetap dibaca dengan cepat', () => {
    const mulai = performance.now();
    for (const pengisi of ['9'.repeat(8_000), 'estimasi '.repeat(900), '1.000-'.repeat(1_300), 'satu '.repeat(1_600)]) {
      const isi = `Paket katering Rp200.000 per tamu. Biaya listrik ${pengisi} Rp2.000.000.`;
      hitung([katering, butir('listrik', null, `Biaya listrik ${pengisi} Rp2.000.000`)], isi);
    }
    expect(performance.now() - mulai).toBeLessThan(1_000);
  });

  it('pajak yang dihapus vendor di tawar-menawar tidak dimunculkan lagi', () => {
    const isi = 'Paket katering Rp200.000 per tamu. Service charge 11% tetap, PB1 10% kami gratiskan.';
    const hasil = hitung([katering, butir('layanan', null, 'Service charge 11% tetap')], isi);
    expect(hasil.reduce((n, b) => n + (b.nilai ?? 0), 0)).toBe(66_600_000);
  });

  it('biaya yang sudah dibaca AI dengan nama lain tidak dihitung dua kali', () => {
    const isi = 'Paket katering Rp200.000 per tamu. Ada biaya listrik Rp2.500.000 dan dikenakan kebersihan Rp750.000.';
    const hasil = hitung(
      [katering, butir('Sewa daya panggung', 2_500_000, 'biaya listrik Rp2.500.000'), butir('Jasa bersih-bersih', 750_000, 'dikenakan kebersihan Rp750.000')],
      isi,
    );
    expect(hasil.map((b) => b.nilai)).toEqual([60_000_000, 2_500_000, 750_000]);
  });
});
