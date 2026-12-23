-- Migrasi 006 (Aditif): Opsi hunian fleksibel (KPR biasa/subsidi, Cash Bertahap, Cash Keras)
-- serta spesifikasi kondisi rumah (baru_developer, rumah_jadi, rumah_second, indent),
-- tipe/ukuran rumah, tenor bulan untuk cash bertahap, dan estimasi biaya renovasi.

alter type public.jenis_kpr add value if not exists 'cash_keras';
alter type public.jenis_kpr add value if not exists 'cash_bertahap';

alter table public.rencana_kpr
  add column if not exists kondisi_rumah text not null default 'baru_developer'
    check (kondisi_rumah in ('baru_developer', 'rumah_jadi', 'rumah_second', 'indent')),
  add column if not exists tipe_rumah text not null default '45/72',
  add column if not exists tenor_bulan integer
    check (tenor_bulan is null or (tenor_bulan >= 1 and tenor_bulan <= 360)),
  add column if not exists biaya_renovasi bigint not null default 0
    check (biaya_renovasi >= 0);
