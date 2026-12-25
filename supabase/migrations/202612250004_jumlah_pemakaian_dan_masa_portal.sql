-- Migrasi 016: jumlah pemakaian harian dihitung di basis data, dan kode portal vendor punya masa berlaku.
-- JALANKAN SEBELUM backend versi baru aktif, karena backend baru memakai fungsi dan kolom di bawah.
-- Backend lama tetap berjalan normal setelah migrasi ini. Tidak ada tabel atau kolom yang dihapus.

-- 1. Pemakaian seluruh aplikasi pada satu tanggal
create or replace function public.jumlah_pemakaian_harian(
  p_tanggal date,
  p_jenis text
)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(coalesce((to_jsonb(p) ->> p_jenis)::bigint, 0)), 0)::bigint
    from public.pemakaian p
   where p.tanggal = p_tanggal;
$$;

revoke all on function public.jumlah_pemakaian_harian(date, text) from public, anon, authenticated;
grant execute on function public.jumlah_pemakaian_harian(date, text) to service_role;

-- 2. Masa berlaku kode portal. Kode yang sudah dibagikan tetap bisa dipakai 30 hari sejak migrasi ini.
alter table public.rencana
  add column if not exists kode_portal_vendor_berlaku_sampai timestamptz;

update public.rencana
   set kode_portal_vendor_berlaku_sampai = now() + interval '30 days'
 where kode_portal_vendor_hash is not null
   and kode_portal_vendor_berlaku_sampai is null;
