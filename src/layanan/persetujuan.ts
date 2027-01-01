import type { RencanaLengkapInternal } from './privasi.js';

/**
 * Benar bila keputusan terbaru kedua calon untuk `rencana_akhir` pada versi ini sama-sama `setuju`
 * pada `objek_id` yang sama (termasuk keduanya sama-sama `null` untuk kompatibilitas klien lama,
 * tetapi menolak campuran `null` vs skenario tertentu atau keputusan yang berubah menjadi `ubah`/`tolak`).
 */
export function pilihanSamaDisetujui(
  rencana: Pick<RencanaLengkapInternal, 'pihak' | 'persetujuan'>,
  versi: number,
): boolean {
  const keputusanTerakhir = (peran: 'calon_a' | 'calon_b') => {
    const id = rencana.pihak.find((p) => p.peran === peran)?.id;
    if (!id) return null;
    let terpilih: { objek_id: string | null; keputusan: string; waktu: number } | null = null;
    for (const ps of rencana.persetujuan) {
      if (ps.pihak_id !== id || ps.versi !== versi || ps.objek !== 'rencana_akhir') continue;
      const waktu = ps.dibuat ? Date.parse(ps.dibuat) : Number.NaN;
      const lebihBaru =
        !terpilih ||
        (Number.isFinite(waktu) && Number.isFinite(terpilih.waktu)
          ? waktu >= terpilih.waktu
          : true);
      if (lebihBaru) {
        terpilih = {
          objek_id: ps.objek_id ?? null,
          keputusan: ps.keputusan,
          waktu,
        };
      }
    }
    return terpilih;
  };

  const milikA = keputusanTerakhir('calon_a');
  const milikB = keputusanTerakhir('calon_b');
  if (!milikA || !milikB) return false;
  if (milikA.keputusan !== 'setuju' || milikB.keputusan !== 'setuju') return false;
  return milikA.objek_id === milikB.objek_id;
}
