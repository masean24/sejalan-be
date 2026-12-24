-- Migrasi 010 (aditif): catatan pencarian pasar untuk seluruh aplikasi.
-- Satu baris = satu pencarian web yang memakai kuota Gemini/Tavily. Dipakai untuk membatasi
-- jumlah pencarian per hari dan memakai ulang hasil pencarian yang sama.

create table if not exists public.catatan_pencarian (
  id uuid primary key default gen_random_uuid(),
  kunci text not null check (char_length(kunci) between 1 and 400),
  hasil jsonb,
  dibuat timestamptz not null default now()
);

create index if not exists idx_catatan_pencarian_dibuat on public.catatan_pencarian (dibuat);
create index if not exists idx_catatan_pencarian_kunci on public.catatan_pencarian (kunci, dibuat desc);

-- Hanya diakses layanan server (service_role), sama seperti public.pemakaian
alter table public.catatan_pencarian enable row level security;
drop policy if exists "catatan_pencarian_hanya_server" on public.catatan_pencarian;
create policy "catatan_pencarian_hanya_server" on public.catatan_pencarian
  for all to authenticated
  using (false)
  with check (false);

revoke all on public.catatan_pencarian from anon, authenticated;
grant all on public.catatan_pencarian to service_role;
