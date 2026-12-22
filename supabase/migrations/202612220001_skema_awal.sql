-- Migrasi 001: Tipe enum, tabel inti rencana/dana/KPR/harga, indeks, RLS, dan grant eksplisit.
-- Mengacu: docs/rencana/02-SKEMA-DATA.md dan docs/rencana/08-KEAMANAN-DAN-DEMO.md
-- Catatan: gen_random_uuid() adalah fungsi bawaan Postgres 13+, tidak perlu ekstensi di skema public.

-- 1. Tipe enum
create type public.status_rencana as enum (
  'DRAF',
  'MENUNGGU_BATAS',
  'MENYUSUN_PESAN',
  'MENUNGGU_IZIN_KIRIM',
  'MENUNGGU_BALASAN',
  'MEMERIKSA_BIAYA',
  'MENUNGGU_KUNCI',
  'TERKUNCI'
);

create type public.peran_pihak as enum ('calon_a', 'calon_b', 'keluarga');
create type public.jenis_kpr as enum ('biasa', 'subsidi');
create type public.kategori_vendor as enum (
  'gedung',
  'katering',
  'wo',
  'dekorasi',
  'dokumentasi',
  'rias',
  'lain'
);
create type public.status_data as enum (
  'terverifikasi',
  'perkiraan',
  'contoh',
  'perlu_dicek'
);
create type public.objek_setuju as enum (
  'batas_pesta',
  'pesan_vendor',
  'rencana_akhir'
);
create type public.keputusan as enum ('setuju', 'ubah', 'tolak');

-- 2. Tabel inti
create table public.rencana (
  id uuid primary key default gen_random_uuid(),
  pemilik uuid not null references auth.users(id) on delete cascade,
  status public.status_rencana not null default 'DRAF',
  versi integer not null default 1 check (versi >= 1),
  kota_kab text not null default 'Kab. Bogor',
  batas_tunggu_bulan integer not null default 20 check (batas_tunggu_bulan >= 0),
  jumlah_susun_ulang integer not null default 0 check (jumlah_susun_ulang >= 0 and jumlah_susun_ulang <= 3),
  kedaluwarsa timestamptz not null default (now() + interval '7 days'),
  dibuat timestamptz not null default now(),
  diubah timestamptz not null default now()
);

create table public.pihak (
  id uuid primary key default gen_random_uuid(),
  rencana_id uuid not null references public.rencana(id) on delete cascade,
  peran public.peran_pihak not null,
  nama text not null,
  kode_hash text,
  berlaku_sampai timestamptz,
  dibuat timestamptz not null default now()
);

create unique index idx_pihak_calon_unik
  on public.pihak (rencana_id, peran)
  where peran in ('calon_a', 'calon_b');

create index idx_rencana_pemilik on public.rencana (pemilik);
create index idx_pihak_rencana on public.pihak (rencana_id);
create index idx_pihak_kode_hash on public.pihak (kode_hash) where kode_hash is not null;

create table public.masukan (
  id uuid primary key default gen_random_uuid(),
  pihak_id uuid not null unique references public.pihak(id) on delete cascade,
  wajib text[] not null default '{}',
  bisa_ditawar text[] not null default '{}',
  batas_rahasia bigint check (batas_rahasia is null or batas_rahasia >= 0),
  dibuat timestamptz not null default now(),
  diubah timestamptz not null default now()
);

create table public.profil_dana (
  id uuid primary key default gen_random_uuid(),
  rencana_id uuid not null unique references public.rencana(id) on delete cascade,
  tabungan bigint not null default 0 check (tabungan >= 0),
  dana_darurat bigint not null default 0 check (dana_darurat >= 0),
  setoran_bulanan bigint not null default 0 check (setoran_bulanan >= 0),
  gaji_gabungan bigint not null default 0 check (gaji_gabungan >= 0),
  cicilan_lain bigint not null default 0 check (cicilan_lain >= 0),
  dibuat timestamptz not null default now(),
  diubah timestamptz not null default now()
);

create table public.rencana_kpr (
  id uuid primary key default gen_random_uuid(),
  rencana_id uuid not null unique references public.rencana(id) on delete cascade,
  jenis public.jenis_kpr not null default 'biasa',
  harga_rumah bigint not null default 500000000 check (harga_rumah >= 0),
  biaya_awal bigint not null default 30000000 check (biaya_awal >= 0),
  uang_muka_bp integer not null default 2000 check (uang_muka_bp >= 0 and uang_muka_bp <= 10000),
  tenor_tahun integer not null default 20 check (tenor_tahun >= 1 and tenor_tahun <= 30),
  bunga_promo_bp integer not null default 700 check (bunga_promo_bp >= 0),
  lama_promo_tahun integer not null default 3 check (lama_promo_tahun >= 0 and lama_promo_tahun <= 30),
  bunga_lanjut_bp integer not null default 1100 check (bunga_lanjut_bp >= 0),
  batas_rasio_bp integer not null default 3000 check (batas_rasio_bp >= 500 and batas_rasio_bp <= 10000),
  dibuat timestamptz not null default now(),
  diubah timestamptz not null default now()
);

create table public.aturan_kpr (
  id uuid primary key default gen_random_uuid(),
  jenis public.jenis_kpr not null default 'subsidi',
  wilayah text not null,
  status_nikah text not null check (status_nikah in ('menikah', 'belum_menikah')),
  batas_gaji bigint not null check (batas_gaji >= 0),
  batas_harga_rumah bigint check (batas_harga_rumah is null or batas_harga_rumah >= 0),
  bunga_bp integer not null check (bunga_bp >= 0),
  tenor_maks_tahun integer not null check (tenor_maks_tahun >= 1 and tenor_maks_tahun <= 40),
  uang_muka_min_bp integer not null check (uang_muka_min_bp >= 0 and uang_muka_min_bp <= 10000),
  sumber_url text not null,
  diambil_pada date not null,
  berlaku_mulai date not null,
  status public.status_data not null default 'perlu_dicek',
  dibuat timestamptz not null default now()
);

create unique index idx_aturan_kpr_unik
  on public.aturan_kpr (jenis, wilayah, status_nikah);

create table public.harga (
  id uuid primary key default gen_random_uuid(),
  kategori public.kategori_vendor not null,
  kota_kab text not null,
  nama_item text not null,
  harga_min bigint not null check (harga_min >= 0),
  harga_maks bigint not null check (harga_maks >= harga_min),
  satuan text not null,
  sumber_url text not null,
  diambil_pada date not null,
  status public.status_data not null default 'contoh',
  catatan text not null default '',
  dibuat timestamptz not null default now()
);

create index idx_harga_kategori_kota on public.harga (kategori, kota_kab);

-- 3. Aktifkan RLS di semua tabel public
alter table public.rencana enable row level security;
alter table public.pihak enable row level security;
alter table public.masukan enable row level security;
alter table public.profil_dana enable row level security;
alter table public.rencana_kpr enable row level security;
alter table public.aturan_kpr enable row level security;
alter table public.harga enable row level security;

-- 4. Kebijakan RLS (membungkus auth.uid() dengan select agar query planner meng-cache per pernyataan)
create policy "rencana_pemilik_semua" on public.rencana
  for all to authenticated
  using (pemilik = (select auth.uid()))
  with check (pemilik = (select auth.uid()));

create policy "pihak_pemilik_semua" on public.pihak
  for all to authenticated
  using (
    exists (
      select 1 from public.rencana r
      where r.id = pihak.rencana_id and r.pemilik = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.rencana r
      where r.id = pihak.rencana_id and r.pemilik = (select auth.uid())
    )
  );

create policy "masukan_pemilik_semua" on public.masukan
  for all to authenticated
  using (
    exists (
      select 1
      from public.pihak p
      join public.rencana r on r.id = p.rencana_id
      where p.id = masukan.pihak_id and r.pemilik = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.pihak p
      join public.rencana r on r.id = p.rencana_id
      where p.id = masukan.pihak_id and r.pemilik = (select auth.uid())
    )
  );

create policy "profil_dana_pemilik_semua" on public.profil_dana
  for all to authenticated
  using (
    exists (
      select 1 from public.rencana r
      where r.id = profil_dana.rencana_id and r.pemilik = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.rencana r
      where r.id = profil_dana.rencana_id and r.pemilik = (select auth.uid())
    )
  );

create policy "rencana_kpr_pemilik_semua" on public.rencana_kpr
  for all to authenticated
  using (
    exists (
      select 1 from public.rencana r
      where r.id = rencana_kpr.rencana_id and r.pemilik = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.rencana r
      where r.id = rencana_kpr.rencana_id and r.pemilik = (select auth.uid())
    )
  );

create policy "aturan_kpr_baca_terautentikasi" on public.aturan_kpr
  for select to authenticated
  using (true);

create policy "harga_baca_terautentikasi" on public.harga
  for select to authenticated
  using (true);

-- 5. Grant eksplisit (penting untuk Supabase hosted)
grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on public.rencana to authenticated;
grant select, insert, update, delete on public.pihak to authenticated;
grant select, insert, update, delete on public.profil_dana to authenticated;
grant select, insert, update, delete on public.rencana_kpr to authenticated;
grant select on public.aturan_kpr to authenticated;
grant select on public.harga to authenticated;

-- Kolom batas_rahasia pada tabel masukan TIDAK boleh dibaca langsung oleh peran authenticated/anon.
-- Hanya layanan backend (service_role) setelah menyaring melalui tampilanUntuk() yang boleh membacanya.
revoke all on public.masukan from anon, authenticated;
grant select (id, pihak_id, wajib, bisa_ditawar, dibuat, diubah) on public.masukan to authenticated;
grant insert (pihak_id, wajib, bisa_ditawar), update (wajib, bisa_ditawar, diubah), delete on public.masukan to authenticated;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
