-- Migrasi 009 (Perbaikan RLS INSERT ... RETURNING pada public.rencana):
-- Menambahkan cek langsung `pemilik = (select auth.uid())` di klausa USING agar
-- INSERT ... RETURNING * oleh sesi/pengguna baru langsung lolos tanpa menunggu
-- snapshot fungsi STABLE melihat baris yang baru disisipkan.

drop policy if exists "rencana_pemilik_semua" on public.rencana;
create policy "rencana_pemilik_semua" on public.rencana
  for all to authenticated
  using (pemilik = (select auth.uid()) or private.adalah_peserta_rencana_saya(id))
  with check (pemilik = (select auth.uid()) or private.adalah_peserta_rencana_saya(id));
