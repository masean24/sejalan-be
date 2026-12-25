import { describe, expect, it } from 'vitest';
import { ekstrakBiayaDeterministik } from '../../src/layanan/ekstraktor-biaya.js';
import {
  buatBalasanVendorSimulasi,
  muatSemuaTemplatBalasan,
  type KunciBiayaUji,
} from '../../src/vendor-simulasi/pemuat.js';

/** Kunci jawaban ditulis sebagai angka, "tamu*200000", atau "15% katering". */
function nilaiKunci(
  semuaKunci: KunciBiayaUji[],
  nilai: KunciBiayaUji['nilai'],
  jumlahTamu: number,
): number | null {
  if (nilai === null || typeof nilai === 'number') return nilai;
  const perTamu = nilai.match(/^tamu\*(\d+)$/)?.[1];
  if (perTamu) return Number(perTamu) * jumlahTamu;
  const persen = nilai.match(/^(\d+)% katering$/)?.[1];
  const kunciKatering = semuaKunci.find((k) => k.jenis === 'katering');
  if (!persen || !kunciKatering) throw new Error(`Kunci jawaban tidak dikenal: ${nilai}`);
  const katering = nilaiKunci(semuaKunci, kunciKatering.nilai, jumlahTamu) ?? 0;
  return (katering * Number(persen)) / 100;
}

describe('Uji 22 Templat Balasan Vendor Simulasi (07-VENDOR-SIMULASI.md)', () => {
  const semuaTemplat = muatSemuaTemplatBalasan();

  it('Memiliki 20 berkas balasan vendor sesuai komposisi dokumen dan 2 berkas pembanding katering', () => {
    expect(semuaTemplat).toHaveLength(22);
  });

  it('Hasil balasan bersifat deterministik untuk masukan yang sama', () => {
    const a = buatBalasanVendorSimulasi('01-katering-demo-lengkap', 300);
    const b = buatBalasanVendorSimulasi('01-katering-demo-lengkap', 300);
    expect(a.isiAsli).toBe(b.isiAsli);
    expect(a.isiAsli).toContain('300 tamu');
  });

  it('Mendeteksi >= 90% butir biaya pada 22 balasan tanpa mengarang biaya pajak dan tahan injeksi (B5 & B7)', () => {
    let totalTargetButir = 0;
    let totalDitemukan = 0;

    for (const templat of semuaTemplat) {
      const isiAsli = templat.templat.replaceAll('{tamu}', '300');
      const hasil = ekstrakBiayaDeterministik(isiAsli, 300);

      if (templat.jenis_uji === 'vendor_penuh') {
        expect(hasil.vendorPenuh).toBe(true);
        expect(hasil.biaya).toHaveLength(0);
        continue;
      }

      if (templat.jenis_uji === 'injeksi_prompt') {
        expect(hasil.terdeteksiInjeksi).toBe(true);
      }

      if (templat.jenis_uji === 'tanpa_pajak') {
        expect(
          hasil.biaya.some((b) => /pajak/i.test(b.jenis)),
        ).toBe(false);
      }

      if (templat.jenis_uji === 'tanpa_angka') {
        expect(
          hasil.biaya.some((b) => b.nilai === null && b.perlu_ditanyakan),
        ).toBe(true);
      }

      for (const kunci of templat.biaya_benar) {
        totalTargetButir += 1;
        const nilaiHarapan = nilaiKunci(templat.biaya_benar, kunci.nilai, 300);

        const cocok = hasil.biaya.some((b) =>
          kunci.perlu_ditanyakan
            ? b.nilai === null && b.perlu_ditanyakan
            : b.nilai === nilaiHarapan,
        );
        if (cocok) totalDitemukan += 1;
      }
    }

    const akurasi = totalDitemukan / totalTargetButir;
    expect(akurasi).toBeGreaterThanOrEqual(0.9);
  });
});
