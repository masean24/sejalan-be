import { describe, expect, it } from 'vitest';
import { ekstrakBiayaDeterministik } from '../../src/layanan/ekstraktor-biaya.js';
import {
  buatBalasanVendorSimulasi,
  muatSemuaTemplatBalasan,
} from '../../src/vendor-simulasi/pemuat.js';

describe('Uji 20 Templat Balasan Vendor Simulasi (07-VENDOR-SIMULASI.md)', () => {
  const semuaTemplat = muatSemuaTemplatBalasan();

  it('Memiliki tepat 20 berkas balasan vendor sesuai komposisi dokumen', () => {
    expect(semuaTemplat).toHaveLength(20);
  });

  it('Hasil balasan bersifat deterministik untuk masukan yang sama', () => {
    const a = buatBalasanVendorSimulasi('01-katering-demo-lengkap', 300);
    const b = buatBalasanVendorSimulasi('01-katering-demo-lengkap', 300);
    expect(a.isiAsli).toBe(b.isiAsli);
    expect(a.isiAsli).toContain('300 tamu');
  });

  it('Mendeteksi >= 90% butir biaya pada 20 balasan tanpa mengarang biaya pajak dan tahan injeksi (B5 & B7)', () => {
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
        let nilaiHarapan: number | null = null;
        if (typeof kunci.nilai === 'number') {
          nilaiHarapan = kunci.nilai;
        } else if (kunci.nilai === 'tamu*200000') {
          nilaiHarapan = 60_000_000;
        } else if (kunci.nilai === 'tamu*190000') {
          nilaiHarapan = 57_000_000;
        } else if (kunci.nilai === 'tamu*180000') {
          nilaiHarapan = 54_000_000;
        } else if (kunci.nilai === 'tamu*175000') {
          nilaiHarapan = 52_500_000;
        } else if (kunci.nilai === 'tamu*150000') {
          nilaiHarapan = 45_000_000;
        } else if (kunci.nilai === '15% katering') {
          nilaiHarapan = 9_000_000;
        } else if (kunci.nilai === '10% katering') {
          nilaiHarapan = 5_700_000;
        }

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
