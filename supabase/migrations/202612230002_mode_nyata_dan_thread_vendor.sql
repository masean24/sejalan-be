-- Migrasi 007 (Aditif):
-- 1. Mode Nyata 2 Perangkat (mode_demo, pihak.pengguna_id, kode_undangan_hash, RLS peserta 2 pihak)
-- 2. Thread Negosiasi Vendor Multi-Putaran + Portal Cosplay Vendor + Email Resend

-- 1. Tambah kolom di tabel rencana & pihak
alter table public.rencana
  add column if not exists mode_demo boolean not null default true,
  add column if not exists kode_portal_vendor_hash text;

create index if not exists idx_rencana_kode_portal
  on public.rencana (kode_portal_vendor_hash)
  where kode_portal_vendor_hash is not null;

alter table public.pihak
  add column if not exists pengguna_id uuid references auth.users(id) on delete set null,
  add column if not exists kode_undangan_hash text;

create index if not exists idx_pihak_pengguna
  on public.pihak (pengguna_id)
  where pengguna_id is not null;

create index if not exists idx_pihak_kode_undangan
  on public.pihak (kode_undangan_hash)
  where kode_undangan_hash is not null;

-- 2. Tambah kolom multi-putaran & saluran pada pesan_vendor + perluas sumber penawaran
alter table public.pesan_vendor
  alter column vendor_id drop not null,
  add column if not exists arah text not null default 'keluar'
    check (arah in ('keluar', 'masuk')),
  add column if not exists putaran integer not null default 1
    check (putaran >= 1),
  add column if not exists saluran text not null default 'simulasi'
    check (saluran in ('simulasi', 'portal_vendor', 'email_resend')),
  add column if not exists email_tujuan text,
  add column if not exists vendor_nama_bebas text,
  add column if not exists email_message_id text;

alter table public.penawaran
  drop constraint if exists penawaran_sumber_check;

alter table public.penawaran
  add constraint penawaran_sumber_check
    check (sumber in ('simulasi', 'manual', 'portal_vendor', 'email_resend'));

-- 3. Helper keamanan RLS: memeriksa apakah pengguna adalah pemilik (calon_a) atau pasangan (calon_b)
create or replace function public.adalah_peserta_rencana(
  p_rencana_id uuid,
  p_pengguna_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.rencana r
     where r.id = p_rencana_id
       and r.pemilik = p_pengguna_id
  )
  or exists (
    select 1
      from public.pihak ph
     where ph.rencana_id = p_rencana_id
       and ph.pengguna_id = p_pengguna_id
       and ph.peran in ('calon_a', 'calon_b')
  );
$$;

revoke all on function public.adalah_peserta_rencana(uuid, uuid) from public, anon;
grant execute on function public.adalah_peserta_rencana(uuid, uuid) to authenticated, service_role;

-- 4. Perluas trigger perpindahan status agar mendukung negosiasi multi-putaran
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
    when 'MENUNGGU_BALASAN' then new.status in ('MEMERIKSA_BIAYA', 'MENUNGGU_IZIN_KIRIM')
    when 'MEMERIKSA_BIAYA' then new.status in ('MENUNGGU_KUNCI', 'MENUNGGU_BATAS', 'MENUNGGU_IZIN_KIRIM')
    when 'MENUNGGU_KUNCI' then new.status in ('TERKUNCI', 'MEMERIKSA_BIAYA', 'MENUNGGU_IZIN_KIRIM')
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

-- 5. Perbarui RPC atomik kirim_pesan & kunci_rencana agar mendukung calon_a maupun calon_b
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

  if not public.adalah_peserta_rencana(v_rencana.id, p_pemilik) then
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

  if not public.adalah_peserta_rencana(v_rencana.id, p_pemilik) then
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

revoke all on function public.kirim_pesan(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.kunci_rencana(uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.kirim_pesan(uuid, text, uuid) to service_role;
grant execute on function public.kunci_rencana(uuid, integer, uuid) to service_role;

-- 6. Perbarui kebijakan RLS agar kedua pasangan (pemilik calon_a & peserta calon_b) sama-sama punya akses sah
drop policy if exists "rencana_pemilik_semua" on public.rencana;
create policy "rencana_pemilik_semua" on public.rencana
  for all to authenticated
  using (public.adalah_peserta_rencana(id, (select auth.uid())))
  with check (pemilik = (select auth.uid()) or public.adalah_peserta_rencana(id, (select auth.uid())));

drop policy if exists "pihak_pemilik_semua" on public.pihak;
create policy "pihak_pemilik_semua" on public.pihak
  for all to authenticated
  using (public.adalah_peserta_rencana(rencana_id, (select auth.uid())))
  with check (public.adalah_peserta_rencana(rencana_id, (select auth.uid())));

drop policy if exists "masukan_pemilik_semua" on public.masukan;
create policy "masukan_pemilik_semua" on public.masukan
  for all to authenticated
  using (
    exists (
      select 1 from public.pihak p
      where p.id = masukan.pihak_id
        and public.adalah_peserta_rencana(p.rencana_id, (select auth.uid()))
    )
  )
  with check (
    exists (
      select 1 from public.pihak p
      where p.id = masukan.pihak_id
        and public.adalah_peserta_rencana(p.rencana_id, (select auth.uid()))
    )
  );

drop policy if exists "profil_dana_pemilik_semua" on public.profil_dana;
create policy "profil_dana_pemilik_semua" on public.profil_dana
  for all to authenticated
  using (public.adalah_peserta_rencana(rencana_id, (select auth.uid())))
  with check (public.adalah_peserta_rencana(rencana_id, (select auth.uid())));

drop policy if exists "rencana_kpr_pemilik_semua" on public.rencana_kpr;
create policy "rencana_kpr_pemilik_semua" on public.rencana_kpr
  for all to authenticated
  using (public.adalah_peserta_rencana(rencana_id, (select auth.uid())))
  with check (public.adalah_peserta_rencana(rencana_id, (select auth.uid())));

drop policy if exists "pesan_vendor_pemilik" on public.pesan_vendor;
create policy "pesan_vendor_pemilik" on public.pesan_vendor
  for all to authenticated
  using (public.adalah_peserta_rencana(rencana_id, (select auth.uid())))
  with check (public.adalah_peserta_rencana(rencana_id, (select auth.uid())));

drop policy if exists "penawaran_pemilik" on public.penawaran;
create policy "penawaran_pemilik" on public.penawaran
  for all to authenticated
  using (public.adalah_peserta_rencana(rencana_id, (select auth.uid())))
  with check (public.adalah_peserta_rencana(rencana_id, (select auth.uid())));

drop policy if exists "biaya_pemilik" on public.biaya;
create policy "biaya_pemilik" on public.biaya
  for all to authenticated
  using (
    exists (
      select 1 from public.penawaran pn
      where pn.id = biaya.penawaran_id
        and public.adalah_peserta_rencana(pn.rencana_id, (select auth.uid()))
    )
  )
  with check (
    exists (
      select 1 from public.penawaran pn
      where pn.id = biaya.penawaran_id
        and public.adalah_peserta_rencana(pn.rencana_id, (select auth.uid()))
    )
  );

drop policy if exists "skenario_pemilik" on public.skenario;
create policy "skenario_pemilik" on public.skenario
  for all to authenticated
  using (public.adalah_peserta_rencana(rencana_id, (select auth.uid())))
  with check (public.adalah_peserta_rencana(rencana_id, (select auth.uid())));

drop policy if exists "persetujuan_pemilik" on public.persetujuan;
create policy "persetujuan_pemilik" on public.persetujuan
  for all to authenticated
  using (public.adalah_peserta_rencana(rencana_id, (select auth.uid())))
  with check (public.adalah_peserta_rencana(rencana_id, (select auth.uid())));

drop policy if exists "riwayat_agen_baca_pemilik" on public.riwayat_agen;
create policy "riwayat_agen_baca_pemilik" on public.riwayat_agen
  for select to authenticated
  using (public.adalah_peserta_rencana(rencana_id, (select auth.uid())));
