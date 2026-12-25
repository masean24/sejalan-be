-- Migrasi 015: rencana KPR subsidi boleh bertenor sampai 40 tahun (Kepmen PKP No. 1722/KPTS/M/2026).
-- KPR biasa tetap paling lama 30 tahun. Hanya melonggarkan pemeriksaan, tidak mengubah isi atau kolom.

alter table public.rencana_kpr
  drop constraint if exists rencana_kpr_tenor_tahun_check;

alter table public.rencana_kpr
  add constraint rencana_kpr_tenor_tahun_check
  check (tenor_tahun >= 1 and tenor_tahun <= 40 and (jenis <> 'biasa' or tenor_tahun <= 30));
