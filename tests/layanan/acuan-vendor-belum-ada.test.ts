import { describe, expect, it, vi } from 'vitest';
import type * as HargaCsv from '../../src/basisdata/harga-csv.js';
import { bacaCsvHarga } from '../../src/basisdata/harga-csv.js';
import { PencariPasarLive } from '../../src/layanan/pencarian-pasar.js';

// Semua jenis vendor sudah ada di setiap daerah, jadi data yang belum ada dibuat dengan menyaring CSV asli
vi.mock('../../src/basisdata/harga-csv.js', async (muatAsli) => {
  const asli = await muatAsli<typeof HargaCsv>();
  return { ...asli, bacaCsvHarga: vi.fn(asli.bacaCsvHarga) };
});

describe('acuan vendor yang belum ada di suatu daerah', () => {
  it('acuan vendor tidak mengaku berasal dari kota yang tidak ada di dataset', async () => {
    const semuaHarga = bacaCsvHarga();
    vi.mocked(bacaCsvHarga).mockReturnValueOnce(
      semuaHarga.filter((h) => !(h.kategori === 'dokumentasi' && h.kota_kab === 'Kota Bogor')),
    );
    const hasil = await new PencariPasarLive({ aktifkanLive: false }).cari({ kueri: 'dokumentasi pernikahan Kota Bogor', topik: 'vendor_pesta' });
    expect(hasil.ringkasan).toContain('Kisaran acuan vendor pernikahan Jabodetabek');
    expect(hasil.ringkasan).not.toContain('di Kota Bogor');
    expect(hasil.ringkasan).toContain('Belum ada acuan dokumentasi untuk Kota Bogor');
    expect(hasil.ringkasan).not.toContain('(dekorasi, Kota Bogor)');
  });
});
