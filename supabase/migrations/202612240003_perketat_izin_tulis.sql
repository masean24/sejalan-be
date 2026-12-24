-- Migrasi 012: menutup jalur tulis langsung dari peran `authenticated` lewat Data API.
-- JALANKAN SETELAH backend versi baru aktif. Backend lama masih menulis dengan token pengguna,
-- jadi akan gagal menyimpan bila migrasi ini mendahuluinya. Tidak ada kolom atau data yang dihapus.
--
-- Sebelumnya satu calon bisa menulis persetujuan atas nama pasangannya, mengubah mode_demo untuk
-- membuka batas rahasia, atau mengganti pemilik rencana, tanpa melewati pemeriksaan di backend.

-- 1. Ruang portal hanya menampilkan percakapan dengan satu vendor
alter table public.rencana add column if not exists vendor_portal text;

-- Hitungan email asli, terpisah dari pesan simulasi. Selama kolom ini belum ada, email asli ditolak.
alter table public.pemakaian
  add column if not exists email_terkirim integer not null default 0 check (email_terkirim >= 0);

-- 2. Pengguna hanya boleh membaca (tetap disaring RLS). Semua tulisan lewat backend (service_role).
--    Pencabutan di tingkat tabel ikut mencabut izin per kolom pada public.masukan.
revoke insert, update, delete, truncate, references, trigger
  on all tables in schema public from anon, authenticated;
alter default privileges in schema public
  revoke insert, update, delete, truncate, references, trigger on tables from anon, authenticated;

-- 3. kirim_pesan: persetujuan wajib menunjuk pesan ini, dan kunci kirim hanya dicocokkan ke pesan ini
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
  v_jumlah_setuju integer;
begin
  if p_kunci_idempoten is null or length(trim(p_kunci_idempoten)) < 4 then
    raise exception 'DATA_TIDAK_VALID: Kunci idempoten wajib diisi.' using errcode = 'P0001';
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
    return jsonb_build_object('status', 'SUDAH_TERKIRIM', 'pesan_id', v_pesan.id);
  end if;

  if v_pesan.versi_rencana <> v_rencana.versi then
    raise exception 'VERSI_BERUBAH: Rencana sudah berubah sejak draf pesan ini dibuat.' using errcode = 'P0001';
  end if;

  select count(distinct ph.peran) into v_jumlah_setuju
    from public.persetujuan ps
    join public.pihak ph on ph.id = ps.pihak_id and ph.rencana_id = ps.rencana_id
   where ps.rencana_id = v_rencana.id
     and ps.versi = v_rencana.versi
     and ps.objek = 'pesan_vendor'
     and ps.objek_id = v_pesan.id
     and ps.keputusan = 'setuju'
     and ph.peran in ('calon_a', 'calon_b');

  if v_jumlah_setuju < 2 then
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

  return jsonb_build_object('status', 'terkirim', 'pesan_id', v_pesan.id, 'dikirim_pada', now());
end;
$$;

revoke all on function public.kirim_pesan(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.kirim_pesan(uuid, text, uuid) to service_role;
