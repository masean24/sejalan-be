-- Migrasi 008 (Aditif & Security Hardening):
-- Memindahkan helper RLS SECURITY DEFINER ke schema `private` (tidak terekspos ke Data API /rest/v1/rpc)
-- dan menghapus izin EXECUTE dari role `authenticated` pada fungsi publik agar Security Advisor 0 temuan fungsi.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- Helper untuk RLS (selalu memakai auth.uid() secara internal, tidak bisa memindai user_id orang lain)
create or replace function private.adalah_peserta_rencana_saya(
  p_rencana_id uuid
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
       and r.pemilik = (select auth.uid())
  )
  or exists (
    select 1
      from public.pihak ph
     where ph.rencana_id = p_rencana_id
       and ph.pengguna_id = (select auth.uid())
       and ph.peran in ('calon_a', 'calon_b')
  );
$$;

revoke all on function private.adalah_peserta_rencana_saya(uuid) from public, anon;
grant execute on function private.adalah_peserta_rencana_saya(uuid) to authenticated, service_role;

-- Cabut EXECUTE dari authenticated pada fungsi public.adalah_peserta_rencana (hanya untuk RPC service_role)
revoke all on function public.adalah_peserta_rencana(uuid, uuid) from public, anon, authenticated;
grant execute on function public.adalah_peserta_rencana(uuid, uuid) to service_role;

-- Arahkan seluruh kebijakan RLS ke private.adalah_peserta_rencana_saya(uuid)
drop policy if exists "rencana_pemilik_semua" on public.rencana;
create policy "rencana_pemilik_semua" on public.rencana
  for all to authenticated
  using (private.adalah_peserta_rencana_saya(id))
  with check (pemilik = (select auth.uid()) or private.adalah_peserta_rencana_saya(id));

drop policy if exists "pihak_pemilik_semua" on public.pihak;
create policy "pihak_pemilik_semua" on public.pihak
  for all to authenticated
  using (private.adalah_peserta_rencana_saya(rencana_id))
  with check (private.adalah_peserta_rencana_saya(rencana_id));

drop policy if exists "masukan_pemilik_semua" on public.masukan;
create policy "masukan_pemilik_semua" on public.masukan
  for all to authenticated
  using (
    exists (
      select 1 from public.pihak p
      where p.id = masukan.pihak_id
        and private.adalah_peserta_rencana_saya(p.rencana_id)
    )
  )
  with check (
    exists (
      select 1 from public.pihak p
      where p.id = masukan.pihak_id
        and private.adalah_peserta_rencana_saya(p.rencana_id)
    )
  );

drop policy if exists "profil_dana_pemilik_semua" on public.profil_dana;
create policy "profil_dana_pemilik_semua" on public.profil_dana
  for all to authenticated
  using (private.adalah_peserta_rencana_saya(rencana_id))
  with check (private.adalah_peserta_rencana_saya(rencana_id));

drop policy if exists "rencana_kpr_pemilik_semua" on public.rencana_kpr;
create policy "rencana_kpr_pemilik_semua" on public.rencana_kpr
  for all to authenticated
  using (private.adalah_peserta_rencana_saya(rencana_id))
  with check (private.adalah_peserta_rencana_saya(rencana_id));

drop policy if exists "pesan_vendor_pemilik" on public.pesan_vendor;
create policy "pesan_vendor_pemilik" on public.pesan_vendor
  for all to authenticated
  using (private.adalah_peserta_rencana_saya(rencana_id))
  with check (private.adalah_peserta_rencana_saya(rencana_id));

drop policy if exists "penawaran_pemilik" on public.penawaran;
create policy "penawaran_pemilik" on public.penawaran
  for all to authenticated
  using (private.adalah_peserta_rencana_saya(rencana_id))
  with check (private.adalah_peserta_rencana_saya(rencana_id));

drop policy if exists "biaya_pemilik" on public.biaya;
create policy "biaya_pemilik" on public.biaya
  for all to authenticated
  using (
    exists (
      select 1 from public.penawaran pn
      where pn.id = biaya.penawaran_id
        and private.adalah_peserta_rencana_saya(pn.rencana_id)
    )
  )
  with check (
    exists (
      select 1 from public.penawaran pn
      where pn.id = biaya.penawaran_id
        and private.adalah_peserta_rencana_saya(pn.rencana_id)
    )
  );

drop policy if exists "skenario_pemilik" on public.skenario;
create policy "skenario_pemilik" on public.skenario
  for all to authenticated
  using (private.adalah_peserta_rencana_saya(rencana_id))
  with check (private.adalah_peserta_rencana_saya(rencana_id));

drop policy if exists "persetujuan_pemilik" on public.persetujuan;
create policy "persetujuan_pemilik" on public.persetujuan
  for all to authenticated
  using (private.adalah_peserta_rencana_saya(rencana_id))
  with check (private.adalah_peserta_rencana_saya(rencana_id));

drop policy if exists "riwayat_agen_baca_pemilik" on public.riwayat_agen;
create policy "riwayat_agen_baca_pemilik" on public.riwayat_agen
  for select to authenticated
  using (private.adalah_peserta_rencana_saya(rencana_id));
