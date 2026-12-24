import type { RencanaLengkapInternal } from './privasi.js';

/** Benar bila kedua calon menyetujui pilihan akhir yang sama pada versi ini. */
export function pilihanSamaDisetujui(
  rencana: Pick<RencanaLengkapInternal, 'pihak' | 'persetujuan'>,
  versi: number,
): boolean {
  const pilihan = (peran: 'calon_a' | 'calon_b') => {
    const id = rencana.pihak.find((p) => p.peran === peran)?.id;
    return new Set(
      rencana.persetujuan
        .filter(
          (ps) =>
            ps.pihak_id === id &&
            ps.versi === versi &&
            ps.objek === 'rencana_akhir' &&
            ps.keputusan === 'setuju',
        )
        .map((ps) => ps.objek_id),
    );
  };
  const milikB = pilihan('calon_b');
  return [...pilihan('calon_a')].some((objekId) => milikB.has(objekId));
}
