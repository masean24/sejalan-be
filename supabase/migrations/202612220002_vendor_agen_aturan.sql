-- Migrasi 002: Tabel vendor, pesan, penawaran, biaya, skenario, persetujuan, riwayat_agen, pemakaian,
-- trigger perpindahan status & kenaikan versi, serta fungsi SQL atomik kirim_pesan & kunci_rencana.

-- 1. Tabel vendor & penawaran
create table public.vendor (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  kategori public.kategori_vendor not null,
  kota_kab text not null,
  simulasi boolean not null default true,
  gaya_balasan text not null,
  dibuat timestamptz not null default now()
);

create table public.pesan_vendor (
  id uuid primary key default gen_random_uuid(),
  rencana_id uuid not null references public.rencana(id) on delete cascade,
  vendor_id uuid not null references public.vendor(id) on delete restrict,
  versi_rencana integer not null check (versi_rencana >= 1),
  jumlah_tamu integer not null default 300 check (jumlah_tamu >= 0),
  isi text not null,
  status text not null default 'draf' check (status in ('draf', 'terkirim', 'ditolak')),
  kunci_idempoten text unique,
  dikirim_pada timestamptz,
  dibuat timestamptz not null default now()
);

create index idx_pesan_vendor_rencana on public.pesan_vendor (rencana_id);
create index idx_pesan_vendor_vendor on public.pesan_vendor (vendor_id);

create table public.penawaran (
  id uuid primary key default gen_random_uuid(),
  rencana_id uuid not null references public.rencana(id) on delete cascade,
  pesan_id uuid references public.pesan_vendor(id) on delete set null,
  vendor_nama text not null,
  kategori public.kategori_vendor not null default 'lain',
  sumber text not null default 'simulasi' check (sumber in ('simulasi', 'manual')),
  isi_asli text not null,
  diterima_pada timestamptz not null default now(),
  dibuat timestamptz not null default now()
);

create index idx_penawaran_rencana on public.penawaran (rencana_id, dibuat desc);
create index idx_penawaran_pesan on public.penawaran (pesan_id) where pesan_id is not null;

create table public.biaya (
  id uuid primary key default gen_random_uuid(),
  penawaran_id uuid not null references public.penawaran(id) on delete cascade,
  jenis text not null,
  nilai bigint check (nilai is null or nilai >= 0),
  kutipan text not null,
  perlu_ditanyakan boolean not null default false,
  dibuat timestamptz not null default now(),
  constraint chk_biaya_tanpa_nilai_wajib_ditanyakan check (
    nilai is not null or perlu_ditanyakan = true
  )
);

create index idx_biaya_penawaran on public.biaya (penawaran_id);

create table public.skenario (
  id uuid primary key default gen_random_uuid(),
  rencana_id uuid not null references public.rencana(id) on delete cascade,
  versi integer not null check (versi >= 1),
  label text not null,
  jumlah_tamu integer not null check (jumlah_tamu >= 0),
  biaya_pesta bigint not null check (biaya_pesta >= 0),
  sisa_dana bigint not null,
  bulan_menunggu integer check (bulan_menunggu is null or bulan_menunggu >= 0),
  cicilan_awal bigint not null check (cicilan_awal >= 0),
  cicilan_lanjut bigint not null check (cicilan_lanjut >= 0),
  rasio_bp integer check (rasio_bp is null or rasio_bp >= 0),
  alasan text not null default '',
  detail_hitung jsonb not null default '{}'::jsonb,
  dibuat timestamptz not null default now()
);

create index idx_skenario_rencana_versi on public.skenario (rencana_id, versi);

create table public.persetujuan (
  id uuid primary key default gen_random_uuid(),
  rencana_id uuid not null references public.rencana(id) on delete cascade,
  pihak_id uuid not null references public.pihak(id) on delete cascade,
  versi integer not null check (versi >= 1),
  objek public.objek_setuju not null,
  objek_id uuid,
  keputusan public.keputusan not null,
  catatan text not null default '',
  dibuat timestamptz not null default now(),
  constraint uq_persetujuan_versi_pihak unique nulls not distinct (
    rencana_id,
    versi,
    pihak_id,
    objek,
    objek_id
  )
);

create index idx_persetujuan_rencana_versi on public.persetujuan (rencana_id, versi);
create index idx_persetujuan_pihak on public.persetujuan (pihak_id);

create table public.riwayat_agen (
  id uuid primary key default gen_random_uuid(),
  rencana_id uuid not null references public.rencana(id) on delete cascade,
  langkah_ke integer not null default 1 check (langkah_ke >= 1),
  sub_tugas text not null default '',
  alat text not null,
  masukan jsonb not null default '{}'::jsonb,
  hasil jsonb not null default '{}'::jsonb,
  durasi_ms integer not null default 0 check (durasi_ms >= 0),
  galat text,
  mode_cadangan boolean not null default false,
  dibuat timestamptz not null default now()
);

create index idx_riwayat_agen_rencana_dibuat on public.riwayat_agen (rencana_id, dibuat);

create table public.pemakaian (
  id uuid primary key default gen_random_uuid(),
  pemilik uuid not null references auth.users(id) on delete cascade,
  tanggal date not null default current_date,
  panggilan_ai integer not null default 0 check (panggilan_ai >= 0),
  pesan_terkirim integer not null default 0 check (pesan_terkirim >= 0),
  atur_ulang integer not null default 0 check (atur_ulang >= 0),
  dibuat timestamptz not null default now(),
  constraint uq_pemakaian_pemilik_tanggal unique (pemilik, tanggal)
);

-- 2. Trigger validasi perpindahan status_rencana (03-STATUS-DAN-ATURAN.md)
create or replace function public.fn_validasi_status_rencana()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_sah boolean := false;
begin
  if new.status = old.status then
    return new;
  end if;

  v_sah := case old.status
    when 'DRAF' then new.status = 'MENUNGGU_BATAS'
    when 'MENUNGGU_BATAS' then new.status in ('MENYUSUN_PESAN', 'DRAF')
    when 'MENYUSUN_PESAN' then new.status = 'MENUNGGU_IZIN_KIRIM'
    when 'MENUNGGU_IZIN_KIRIM' then new.status in ('MENUNGGU_BALASAN', 'MENYUSUN_PESAN')
    when 'MENUNGGU_BALASAN' then new.status = 'MEMERIKSA_BIAYA'
    when 'MEMERIKSA_BIAYA' then new.status in ('MENUNGGU_KUNCI', 'MENUNGGU_BATAS')
    when 'MENUNGGU_KUNCI' then new.status in ('TERKUNCI', 'MEMERIKSA_BIAYA')
    when 'TERKUNCI' then new.status = 'DRAF'
    else false
  end;

  if not v_sah then
    raise exception 'STATUS_TIDAK_SAH: Perpindahan dari % ke % tidak diizinkan.', old.status, new.status
      using errcode = 'P0001';
  end if;

  if old.status = 'TERKUNCI' and new.status = 'DRAF' then
    new.versi := old.versi + 1;
  end if;

  new.diubah := now();
  return new;
end;
$$;

create trigger trg_validasi_status_rencana
  before update of status on public.rencana
  for each row
  execute function public.fn_validasi_status_rencana();

-- 3. Trigger kenaikan versi otomatis ketika isi profil_dana, rencana_kpr, atau masukan berubah (Uji B3)
create or replace function public.fn_naikkan_versi_rencana()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rencana_id uuid;
begin
  if tg_table_name = 'masukan' then
    select p.rencana_id into v_rencana_id from public.pihak p where p.id = new.pihak_id;
  else
    v_rencana_id := new.rencana_id;
  end if;

  if v_rencana_id is not null and tg_op = 'UPDATE' then
    update public.rencana
       set versi = versi + 1,
           diubah = now()
     where id = v_rencana_id;
  end if;

  return new;
end;
$$;

create trigger trg_naik_versi_profil
  after update on public.profil_dana
  for each row execute function public.fn_naikkan_versi_rencana();

create trigger trg_naik_versi_kpr
  after update on public.rencana_kpr
  for each row execute function public.fn_naikkan_versi_rencana();

create trigger trg_naik_versi_masukan
  after update on public.masukan
  for each row execute function public.fn_naikkan_versi_rencana();

-- 4. Fungsi SQL atomik: kirim_pesan (Uji B1 & B2)
create or replace function public.kirim_pesan(
  p_pesan_id uuid,
  p_kunci_idempoten text,
  p_pemilik uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pesan public.pesan_vendor%rowtype;
  v_rencana public.rencana%rowtype;
  v_setuju_a boolean;
  v_setuju_b boolean;
  v_sudah_ada uuid;
begin
  if p_kunci_idempoten is null or length(trim(p_kunci_idempoten)) < 4 then
    raise exception 'DATA_TIDAK_VALID: Kunci idempoten wajib diisi.' using errcode = 'P0001';
  end if;

  -- Cek idempoten terlebih dahulu (Uji B2)
  select id into v_sudah_ada
    from public.pesan_vendor
   where kunci_idempoten = p_kunci_idempoten;

  if v_sudah_ada is not null then
    return jsonb_build_object(
      'status', 'SUDAH_TERKIRIM',
      'pesan_id', v_sudah_ada
    );
  end if;

  select * into v_pesan
    from public.pesan_vendor
   where id = p_pesan_id
   for update;

  if not found then
    raise exception 'TIDAK_DITEMUKAN: Pesan vendor tidak ditemukan.' using errcode = 'P0001';
  end if;

  select * into v_rencana
    from public.rencana
   where id = v_pesan.rencana_id
   for update;

  if v_rencana.pemilik <> p_pemilik then
    raise exception 'TIDAK_BERWENANG: Anda tidak memiliki akses ke rencana ini.' using errcode = 'P0001';
  end if;

  if v_pesan.status = 'terkirim' then
    return jsonb_build_object(
      'status', 'SUDAH_TERKIRIM',
      'pesan_id', v_pesan.id
    );
  end if;

  if v_pesan.versi_rencana <> v_rencana.versi then
    raise exception 'VERSI_BERUBAH: Rencana sudah berubah sejak draf pesan ini dibuat.' using errcode = 'P0001';
  end if;

  -- Periksa persetujuan kedua calon pada versi rencana saat ini (Uji B1)
  select exists (
    select 1
      from public.persetujuan ps
      join public.pihak ph on ph.id = ps.pihak_id
     where ps.rencana_id = v_rencana.id
       and ps.versi = v_rencana.versi
       and ps.objek = 'pesan_vendor'
       and (ps.objek_id = v_pesan.id or ps.objek_id is null)
       and ps.keputusan = 'setuju'
       and ph.peran = 'calon_a'
  ) into v_setuju_a;

  select exists (
    select 1
      from public.persetujuan ps
      join public.pihak ph on ph.id = ps.pihak_id
     where ps.rencana_id = v_rencana.id
       and ps.versi = v_rencana.versi
       and ps.objek = 'pesan_vendor'
       and (ps.objek_id = v_pesan.id or ps.objek_id is null)
       and ps.keputusan = 'setuju'
       and ph.peran = 'calon_b'
  ) into v_setuju_b;

  if not (v_setuju_a and v_setuju_b) then
    raise exception 'BELUM_DISETUJUI: Kedua calon pengantin wajib menyetujui pesan ini pada versi rencana saat ini.'
      using errcode = 'P0001';
  end if;

  update public.pesan_vendor
     set status = 'terkirim',
         kunci_idempoten = p_kunci_idempoten,
         dikirim_pada = now()
   where id = v_pesan.id;

  if v_rencana.status = 'MENUNGGU_IZIN_KIRIM' then
    update public.rencana
       set status = 'MENUNGGU_BALASAN'
     where id = v_rencana.id;
  end if;

  return jsonb_build_object(
    'status', 'terkirim',
    'pesan_id', v_pesan.id,
    'dikirim_pada', now()
  );
end;
$$;

-- 5. Fungsi SQL atomik: kunci_rencana
create or replace function public.kunci_rencana(
  p_rencana_id uuid,
  p_versi integer,
  p_pemilik uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rencana public.rencana%rowtype;
  v_setuju_a boolean;
  v_setuju_b boolean;
begin
  select * into v_rencana
    from public.rencana
   where id = p_rencana_id
   for update;

  if not found then
    raise exception 'TIDAK_DITEMUKAN: Rencana tidak ditemukan.' using errcode = 'P0001';
  end if;

  if v_rencana.pemilik <> p_pemilik then
    raise exception 'TIDAK_BERWENANG: Anda tidak memiliki akses ke rencana ini.' using errcode = 'P0001';
  end if;

  if v_rencana.versi <> p_versi then
    raise exception 'VERSI_BERUBAH: Rencana sudah berubah ke versi %, muat ulang sebelum mengunci.', v_rencana.versi
      using errcode = 'P0001';
  end if;

  select exists (
    select 1
      from public.persetujuan ps
      join public.pihak ph on ph.id = ps.pihak_id
     where ps.rencana_id = v_rencana.id
       and ps.versi = p_versi
       and ps.objek = 'rencana_akhir'
       and ps.keputusan = 'setuju'
       and ph.peran = 'calon_a'
  ) into v_setuju_a;

  select exists (
    select 1
      from public.persetujuan ps
      join public.pihak ph on ph.id = ps.pihak_id
     where ps.rencana_id = v_rencana.id
       and ps.versi = p_versi
       and ps.objek = 'rencana_akhir'
       and ps.keputusan = 'setuju'
       and ph.peran = 'calon_b'
  ) into v_setuju_b;

  if not (v_setuju_a and v_setuju_b) then
    raise exception 'BELUM_DISETUJUI: Rencana hanya dapat dikunci setelah kedua calon menyetujui rencana akhir.'
      using errcode = 'P0001';
  end if;

  update public.rencana
     set status = 'TERKUNCI'
   where id = v_rencana.id;

  return jsonb_build_object(
    'status', 'TERKUNCI',
    'rencana_id', v_rencana.id,
    'versi', p_versi
  );
end;
$$;

-- 6. Aktifkan RLS di semua tabel baru
alter table public.vendor enable row level security;
alter table public.pesan_vendor enable row level security;
alter table public.penawaran enable row level security;
alter table public.biaya enable row level security;
alter table public.skenario enable row level security;
alter table public.persetujuan enable row level security;
alter table public.riwayat_agen enable row level security;
alter table public.pemakaian enable row level security;

-- 7. Kebijakan RLS (membungkus auth.uid() dengan select agar query planner meng-cache per pernyataan)
create policy "vendor_baca_terautentikasi" on public.vendor
  for select to authenticated
  using (true);

create policy "pesan_vendor_pemilik" on public.pesan_vendor
  for all to authenticated
  using (
    exists (select 1 from public.rencana r where r.id = pesan_vendor.rencana_id and r.pemilik = (select auth.uid()))
  )
  with check (
    exists (select 1 from public.rencana r where r.id = pesan_vendor.rencana_id and r.pemilik = (select auth.uid()))
  );

create policy "penawaran_pemilik" on public.penawaran
  for all to authenticated
  using (
    exists (select 1 from public.rencana r where r.id = penawaran.rencana_id and r.pemilik = (select auth.uid()))
  )
  with check (
    exists (select 1 from public.rencana r where r.id = penawaran.rencana_id and r.pemilik = (select auth.uid()))
  );

create policy "biaya_pemilik" on public.biaya
  for all to authenticated
  using (
    exists (
      select 1
      from public.penawaran pn
      join public.rencana r on r.id = pn.rencana_id
      where pn.id = biaya.penawaran_id and r.pemilik = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.penawaran pn
      join public.rencana r on r.id = pn.rencana_id
      where pn.id = biaya.penawaran_id and r.pemilik = (select auth.uid())
    )
  );

create policy "skenario_pemilik" on public.skenario
  for all to authenticated
  using (
    exists (select 1 from public.rencana r where r.id = skenario.rencana_id and r.pemilik = (select auth.uid()))
  )
  with check (
    exists (select 1 from public.rencana r where r.id = skenario.rencana_id and r.pemilik = (select auth.uid()))
  );

create policy "persetujuan_pemilik" on public.persetujuan
  for all to authenticated
  using (
    exists (select 1 from public.rencana r where r.id = persetujuan.rencana_id and r.pemilik = (select auth.uid()))
  )
  with check (
    exists (select 1 from public.rencana r where r.id = persetujuan.rencana_id and r.pemilik = (select auth.uid()))
  );

-- riwayat_agen hanya dapat dibaca pemilik (ditulis oleh service_role, tidak pernah diubah)
create policy "riwayat_agen_baca_pemilik" on public.riwayat_agen
  for select to authenticated
  using (
    exists (select 1 from public.rencana r where r.id = riwayat_agen.rencana_id and r.pemilik = (select auth.uid()))
  );

-- pemakaian hanya diakses layanan server (service_role); kebijakan deny eksplisit agar Security Advisor bersih
create policy "pemakaian_hanya_server" on public.pemakaian
  for all to authenticated
  using (false)
  with check (false);

-- 8. Grant eksplisit
grant select on public.vendor to authenticated;
grant select, insert, update, delete on public.pesan_vendor to authenticated;
grant select, insert, update, delete on public.penawaran to authenticated;
grant select, insert, update, delete on public.biaya to authenticated;
grant select, insert, update, delete on public.skenario to authenticated;
grant select, insert, update, delete on public.persetujuan to authenticated;
grant select on public.riwayat_agen to authenticated;

revoke all on public.pemakaian from anon, authenticated;
revoke all on function public.kirim_pesan(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.kunci_rencana(uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.kirim_pesan(uuid, text, uuid) to service_role;
grant execute on function public.kunci_rencana(uuid, integer, uuid) to service_role;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
