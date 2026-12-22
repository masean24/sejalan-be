-- Migrasi 004: Mencabut hak panggil RPC langsung atas fungsi trigger dari peran publik/anon/authenticated.
-- Trigger Postgres tetap berjalan otomatis pada saat UPDATE tanpa perlu izin RPC publik.

revoke all on function public.fn_naikkan_versi_rencana() from public, anon, authenticated;
revoke all on function public.fn_validasi_status_rencana() from public, anon, authenticated;
