import { describe, expect, it } from 'vitest';
import { PenyediaLlmGanda } from '../../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../../src/app.js';
import { PenyimpananMemori } from '../../src/basisdata/penyimpanan-memori.js';
import { balasanYangDihitung, gabungkanBacaan } from '../../src/layanan/gabungan-balasan.js';

type Json = Record<string, unknown>;
type Butir = { jenis: string; nilai: number | null; digantikan?: boolean };
type Penawaran = { vendor_nama: string; isi_asli: string; dihitung: boolean; biaya: Butir[] };
type Rencana = {
  id: string;
  versi: number;
  status: string;
  target_tamu: number;
  harga_per_tamu: number;
  pihak: Array<{ id: string; peran: string }>;
  pesan_vendor: Array<{ id: string; arah: string; status: string }>;
  skenario: Array<{ jumlah_tamu: number; detail_hitung: { biaya_tambahan: number } }>;
};

function siapkan() {
  const penyimpanan = new PenyimpananMemori();
  let jumlahBaca = 0;
  const gagal = async () => {
    throw new Error('AI offline di CI');
  };
  class LlmTercatat extends PenyediaLlmGanda {
    override async ekstrakPenawaran(isi: string, tamu: number) {
      jumlahBaca += 1;
      return super.ekstrakPenawaran(isi, tamu);
    }
  }
  const app = buatAplikasi({
    penyimpanan,
    llm: new LlmTercatat(gagal, gagal, false),
    verifikasiToken: async (token) => ({ userId: token, isAnonymous: true }),
  });
  const minta = async (method: string, jalur: string, body?: unknown, kunci?: string) => {
    const res = await app.request(jalur, {
      method,
      headers: {
        Authorization: 'Bearer a',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(kunci ? { 'Idempotency-Key': kunci } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json()) as { data: Json; pesan?: string };
    return { status: res.status, pesan: json.pesan ?? '', data: json.data };
  };
  const baca = async (id: string) =>
    (await minta('GET', `/api/rencana/${id}`)).data as unknown as Rencana;
  const agen = (id: string) => minta('POST', `/api/rencana/${id}/agen/jalankan`, {});
  const setujuiPesan = async (id: string, pesanId: string) => {
    const r = await baca(id);
    for (const p of r.pihak.filter((x) => x.peran !== 'keluarga')) {
      await minta('POST', `/api/rencana/${id}/persetujuan`, {
        pihak_id: p.id,
        versi: r.versi,
        objek: 'pesan_vendor',
        objek_id: pesanId,
        keputusan: 'setuju',
      });
    }
    const kirim = await minta('POST', `/api/pesan/${pesanId}/kirim`, undefined, `kirim-${pesanId}`);
    expect(kirim.status).toBe(200);
  };
  const jeda = () => new Promise((r) => setTimeout(r, 5));

  /** Rencana contoh yang pesannya sudah terkirim lewat Portal Vendor. */
  const sampaiPortal = async () => {
    const r = (await minta('POST', '/api/rencana', { contoh: true })).data as unknown as Rencana;
    await agen(r.id);
    for (const p of r.pihak.filter((x) => x.peran !== 'keluarga')) {
      await minta('POST', `/api/rencana/${r.id}/persetujuan`, {
        pihak_id: p.id,
        versi: r.versi,
        objek: 'batas_pesta',
        keputusan: 'setuju',
      });
    }
    await agen(r.id);
    const pesan = await minta('POST', `/api/rencana/${r.id}/pesan`, {
      vendor_nama_bebas: 'Catering Melati',
      saluran: 'portal_vendor',
      jumlah_tamu: r.target_tamu,
      isi: 'Halo Kak, mohon rincian harga lengkapnya ya.',
    });
    await setujuiPesan(r.id, (pesan.data as { id: string }).id);
    const { kode_portal: kode } = (await minta('POST', `/api/rencana/${r.id}/portal-vendor/kode`, {}))
      .data as { kode_portal: string };
    const balas = async (isi: string) => {
      await jeda();
      const h = await minta('POST', '/api/portal-vendor/balas', {
        kode,
        vendor_nama: 'Catering Melati',
        kategori: 'katering',
        isi_balasan: isi,
      });
      expect(h.status).toBe(201);
      await jeda();
    };
    const tambahan = async () => {
      const kini = await baca(r.id);
      return kini.skenario.find((s) => s.jumlah_tamu === kini.target_tamu)?.detail_hitung.biaya_tambahan;
    };
    const penawaran = async () =>
      ((await minta('GET', `/api/rencana/${r.id}/penawaran`)).data as { daftar: Penawaran[] }).daftar;
    return { r, balas, tambahan, penawaran };
  };
  return { minta, agen, setujuiPesan, sampaiPortal, jumlahBaca: () => jumlahBaca };
}

describe('T2-01: semua balasan vendor di putaran yang sama dihitung', () => {
  it('balasan susulan menambah biaya, bukan menghapus biaya di balasan sebelumnya', async () => {
    const { agen, sampaiPortal } = siapkan();
    const { r, balas, tambahan } = await sampaiPortal();
    await balas('Biaya kebersihan Rp4.000.000. Biaya genset Rp5.000.000.');
    await agen(r.id);
    expect(await tambahan()).toBe(9_000_000);

    await balas('Oh iya, biaya lembur Rp7.000.000. Belum termasuk pajak 11%.');
    await agen(r.id);
    const pajak = (r.target_tamu * r.harga_per_tamu * 11) / 100;
    expect(await tambahan()).toBe(16_000_000 + pajak);
  });

  it('angka terbaru menggantikan angka lama untuk jenis yang sama', async () => {
    const { agen, sampaiPortal } = siapkan();
    const { r, balas, tambahan, penawaran } = await sampaiPortal();
    await balas('Biaya genset Rp3.000.000. Biaya kebersihan Rp2.000.000.');
    await agen(r.id);
    await balas('Maaf salah tulis, biaya genset Rp5.000.000.');
    await agen(r.id);
    expect(await tambahan()).toBe(7_000_000);

    const [baru, lama] = await penawaran();
    expect([baru?.dihitung, lama?.dihitung]).toEqual([true, true]);
    expect(lama?.biaya.map((b) => [b.jenis, b.digantikan])).toEqual([
      ['genset', true],
      ['kebersihan', false],
    ]);
  });

  it('beberapa balasan sebelum agen jalan ikut dibaca, dan yang sudah dibaca tidak dibaca ulang', async () => {
    const { agen, sampaiPortal, jumlahBaca } = siapkan();
    const { r, balas, tambahan } = await sampaiPortal();
    await balas('Biaya genset Rp3.000.000.');
    await balas('Biaya kebersihan Rp2.000.000.');
    const awal = jumlahBaca();
    await agen(r.id);
    expect(await tambahan()).toBe(5_000_000);
    expect(jumlahBaca() - awal).toBe(2);

    await balas('Biaya lembur Rp1.000.000.');
    await agen(r.id);
    expect(await tambahan()).toBe(6_000_000);
    expect(jumlahBaca() - awal).toBe(3);
  });

  it('chat vendor lain yang ditempel di perbandingan tidak ikut dihitung', async () => {
    const { minta, agen, sampaiPortal } = siapkan();
    const { r, balas, tambahan, penawaran } = await sampaiPortal();
    await balas('Biaya genset Rp3.000.000.');
    await minta('POST', `/api/rencana/${r.id}/penawaran-manual`, {
      vendor_nama: 'Catering Lain',
      kategori: 'katering',
      isi_chat_penawaran: 'Biaya kebersihan Rp9.000.000.',
    });
    await agen(r.id);
    expect(await tambahan()).toBe(3_000_000);
    expect((await penawaran()).map((p) => [p.vendor_nama, p.dihitung])).toEqual([
      ['Catering Lain', false],
      ['Catering Melati', true],
    ]);
  });

  it('putaran nego baru memakai penawaran baru saja', async () => {
    const { minta, agen, setujuiPesan, sampaiPortal } = siapkan();
    const { r, balas, tambahan } = await sampaiPortal();
    await balas('Biaya genset Rp5.000.000.');
    await agen(r.id);
    const nego = await minta('POST', `/api/rencana/${r.id}/pesan/nego`, { saluran: 'portal_vendor' });
    expect(nego.status).toBeLessThan(300);
    await setujuiPesan(r.id, (nego.data as { draf_pesan: { id: string } }).draf_pesan.id);
    await balas('Baik Kak, biaya kebersihan Rp1.000.000, sisanya gratis.');
    await agen(r.id);
    expect(await tambahan()).toBe(1_000_000);
  });
});

describe('Aturan penggabungan', () => {
  const pesan = (id: string, arah: 'keluar' | 'masuk', menit: number, putaran = 1) => ({
    id,
    arah,
    putaran,
    status: 'terkirim' as const,
    dikirim_pada: `2026-12-24T10:${String(menit).padStart(2, '0')}:00.000Z`,
    dibuat: `2026-12-24T10:${String(menit).padStart(2, '0')}:00.000Z`,
  });
  const tawar = (id: string, pesan_id: string | null, vendor_nama = 'Melati') => ({ id, pesan_id, vendor_nama });
  const butir = (jenis: string, nilai: number, kutipan = jenis) => ({ jenis, nilai, kutipan, perlu_ditanyakan: false });

  it('vendor berbeda adalah pilihan, jadi tidak dijumlah', () => {
    const p = [pesan('k1', 'keluar', 0), pesan('m1', 'masuk', 1), pesan('m2', 'masuk', 2)];
    const daftar = [tawar('b', 'm2', 'Mawar'), tawar('a', 'm1', 'Melati')];
    expect(balasanYangDihitung(daftar, p).map((x) => x.id)).toEqual(['b']);
  });

  it('balasan untuk pesan lama tidak ikut walau nomor putarannya sama', () => {
    const p = [pesan('k1', 'keluar', 0), pesan('m1', 'masuk', 1), pesan('k2', 'keluar', 2), pesan('m2', 'masuk', 3)];
    const daftar = [tawar('b', 'm2'), tawar('a', 'm1')];
    expect(balasanYangDihitung(daftar, p).map((x) => x.id)).toEqual(['b']);
  });

  it('nama vendor yang beda huruf besar atau spasi di ujung tetap vendor yang sama', () => {
    const p = [pesan('k1', 'keluar', 0), pesan('m1', 'masuk', 1), pesan('m2', 'masuk', 2)];
    const daftar = [tawar('b', 'm2', ' melati '), tawar('a', 'm1', 'Melati')];
    expect(balasanYangDihitung(daftar, p)).toHaveLength(2);
  });

  it('biaya lain yang berbeda tetap dijumlah, yang kutipannya sama tidak dobel', () => {
    const h = gabungkanBacaan([
      { vendorPenuh: false, biaya: [butir('biaya_lain', 2, 'Kursi tambahan 2')] },
      { vendorPenuh: false, biaya: [butir('biaya_lain', 3, 'Sound system 3'), butir('biaya_lain', 2, 'kursi  tambahan 2')] },
    ]);
    expect(h.biaya.map((b) => b.nilai)).toEqual([2, 3]);
  });

  it('dua biaya sejenis di satu balasan tetap dihitung keduanya', () => {
    const h = gabungkanBacaan([{ vendorPenuh: false, biaya: [butir('layanan_pajak', 11), butir('layanan_pajak', 10)] }]);
    expect(h.biaya).toHaveLength(2);
  });

  it('kabar jadwal penuh membatalkan harga lama, kecuali vendor menawarkan lagi', () => {
    const harga = { vendorPenuh: false, biaya: [butir('genset', 5)] };
    const penuh = { vendorPenuh: true, biaya: [] };
    expect(gabungkanBacaan([penuh, harga])).toEqual({ biaya: [], vendorPenuh: true });
    expect(gabungkanBacaan([harga, penuh]).vendorPenuh).toBe(false);
  });
});

describe('T2-11: pesan validasi berbahasa Indonesia', () => {
  it('menyebut nama bagian dan nomor baris, tanpa kalimat bahasa Inggris', async () => {
    const { minta } = siapkan();
    const kirim = async (wajib: string[]) =>
      (await minta('POST', '/api/keluarga/masukan', { kode: 'k'.repeat(48), wajib, bisa_ditawar: [] })).pesan;
    expect(await kirim(Array(25).fill('x'))).toBe('Data tidak valid pada bagian "Wajib ada": Maksimal 20 baris.');
    expect(await kirim(['ok', 'x'.repeat(201)])).toBe('Data tidak valid pada bagian "Wajib ada" baris 2: Maksimal 200 huruf.');
  });

  it('pesan yang sudah ditulis di skema tidak tertimpa', async () => {
    const { minta } = siapkan();
    const r = (await minta('POST', '/api/rencana', { contoh: true })).data as unknown as Rencana;
    const h = await minta('POST', `/api/rencana/${r.id}/penawaran-manual`, {
      vendor_nama: 'Melati',
      kategori: 'katering',
      isi_chat_penawaran: 'hai',
    });
    expect(h.pesan).toBe('Data tidak valid pada bagian "Chat penawaran": Teks penawaran terlalu singkat.');
  });
});
