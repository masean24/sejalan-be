-- Rencana hanya terkunci bila kedua calon menyetujui pilihan akhir yang SAMA.
-- Sebelumnya cukup masing-masing punya satu persetujuan 'rencana_akhir', walau pilihannya berbeda.
-- Aditif: hanya mengganti isi fungsi, tidak mengubah tabel atau kolom.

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
  v_pilihan_sama boolean;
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
      from public.persetujuan sa
      join public.pihak pa on pa.id = sa.pihak_id and pa.peran = 'calon_a'
      join public.persetujuan sb
        on sb.rencana_id = sa.rencana_id
       and sb.versi = sa.versi
       and sb.objek = sa.objek
       and sb.keputusan = 'setuju'
       and sb.objek_id is not distinct from sa.objek_id
      join public.pihak pb on pb.id = sb.pihak_id and pb.peran = 'calon_b'
     where sa.rencana_id = v_rencana.id
       and sa.versi = p_versi
       and sa.objek = 'rencana_akhir'
       and sa.keputusan = 'setuju'
  ) into v_pilihan_sama;

  if not v_pilihan_sama then
    raise exception 'BELUM_DISETUJUI: Kedua calon harus menyetujui pilihan akhir yang sama sebelum rencana dikunci.'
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

revoke all on function public.kunci_rencana(uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.kunci_rencana(uuid, integer, uuid) to service_role;
