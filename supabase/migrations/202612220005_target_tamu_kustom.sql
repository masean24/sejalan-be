-- Migrasi 005: Menambahkan pengaturan pesta kustom (target_tamu, harga_per_tamu, kebutuhan_lain)
-- pada tabel public.rencana secara aditif (tanpa menghapus kolom lama).

alter table public.rencana
  add column if not exists target_tamu integer not null default 300 check (target_tamu >= 0 and target_tamu <= 5000),
  add column if not exists harga_per_tamu bigint not null default 200000 check (harga_per_tamu >= 0),
  add column if not exists kebutuhan_lain bigint not null default 60000000 check (kebutuhan_lain >= 0);

-- Naikkan versi otomatis bila pengaturan pesta (target_tamu, harga_per_tamu, kebutuhan_lain, kota_kab, batas_tunggu_bulan) berubah (Uji B3)
create or replace function public.fn_naikkan_versi_pengaturan_rencana()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (
    new.target_tamu is distinct from old.target_tamu
    or new.harga_per_tamu is distinct from old.harga_per_tamu
    or new.kebutuhan_lain is distinct from old.kebutuhan_lain
    or new.kota_kab is distinct from old.kota_kab
    or new.batas_tunggu_bulan is distinct from old.batas_tunggu_bulan
  ) and new.versi = old.versi then
    new.versi := old.versi + 1;
    new.diubah := now();
  end if;
  return new;
end;
$$;

revoke all on function public.fn_naikkan_versi_pengaturan_rencana() from public, anon, authenticated;

drop trigger if exists trg_naik_versi_pengaturan_rencana on public.rencana;
create trigger trg_naik_versi_pengaturan_rencana
  before update on public.rencana
  for each row
  execute function public.fn_naikkan_versi_pengaturan_rencana();
