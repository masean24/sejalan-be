-- Migrasi 018 (aditif): pisahkan biaya sewa venue/gedung dari kebutuhan_lain pada tabel public.rencana.
-- Default 0 menjaga semua rencana lama dan kasus uji H1-H9 tetap akurat.
-- Tidak ada kolom atau data yang dihapus.

alter table public.rencana
  add column if not exists biaya_gedung bigint not null default 0 check (biaya_gedung >= 0);

-- Naikkan versi otomatis bila pengaturan pesta termasuk biaya_gedung berubah (Uji B3).
create or replace function public.fn_naikkan_versi_pengaturan_rencana()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (
    new.target_tamu is distinct from old.target_tamu
    or new.harga_per_tamu is distinct from old.harga_per_tamu
    or new.biaya_gedung is distinct from old.biaya_gedung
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

-- Perbarui atur_ulang_rencana_contoh agar ikut menyimpan biaya_gedung.
create or replace function public.atur_ulang_rencana_contoh(
  p_rencana_id uuid,
  p_pemilik uuid,
  p_data jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rencana public.rencana%rowtype;
  v_pihak jsonb;
  v_pihak_id uuid;
begin
  select * into v_rencana from public.rencana where id = p_rencana_id for update;

  if not found then
    raise exception 'TIDAK_DITEMUKAN: Rencana tidak ditemukan.' using errcode = 'P0001';
  end if;

  if v_rencana.pemilik <> p_pemilik then
    raise exception 'TIDAK_BERWENANG: Hanya pembuat rencana yang bisa mengatur ulang.' using errcode = 'P0001';
  end if;

  if not v_rencana.mode_demo then
    raise exception 'TIDAK_BERWENANG: Atur ulang hanya untuk rencana contoh.' using errcode = 'P0001';
  end if;

  -- Tabel lain ikut terhapus lewat on delete cascade
  delete from public.rencana where id = p_rencana_id;

  insert into public.rencana (
    id, pemilik, status, versi, kota_kab, batas_tunggu_bulan,
    target_tamu, harga_per_tamu, biaya_gedung, kebutuhan_lain, jumlah_susun_ulang
  ) values (
    p_rencana_id, p_pemilik, 'DRAF', 1,
    p_data->>'kota_kab',
    (p_data->>'batas_tunggu_bulan')::integer,
    (p_data->>'target_tamu')::integer,
    (p_data->>'harga_per_tamu')::bigint,
    coalesce((p_data->>'biaya_gedung')::bigint, 0),
    (p_data->>'kebutuhan_lain')::bigint,
    0
  );

  for v_pihak in select * from jsonb_array_elements(p_data->'pihak') loop
    -- clock_timestamp: urutan pihak dibaca dari kolom `dibuat`, sedangkan now() sama untuk satu transaksi
    insert into public.pihak (rencana_id, peran, nama, dibuat)
    values (p_rencana_id, (v_pihak->>'peran')::public.peran_pihak, v_pihak->>'nama', clock_timestamp())
    returning id into v_pihak_id;

    if jsonb_typeof(v_pihak->'masukan') = 'object' then
      insert into public.masukan (pihak_id, wajib, bisa_ditawar, batas_rahasia)
      values (
        v_pihak_id,
        array(select jsonb_array_elements_text(v_pihak->'masukan'->'wajib')),
        array(select jsonb_array_elements_text(v_pihak->'masukan'->'bisa_ditawar')),
        (v_pihak->'masukan'->>'batas_rahasia')::bigint
      );
    end if;
  end loop;

  if jsonb_typeof(p_data->'profil_dana') = 'object' then
    insert into public.profil_dana (
      rencana_id, tabungan, dana_darurat, setoran_bulanan, gaji_gabungan, cicilan_lain
    )
    select p_rencana_id, d.tabungan, d.dana_darurat, d.setoran_bulanan, d.gaji_gabungan, d.cicilan_lain
      from jsonb_to_record(p_data->'profil_dana') as d(
        tabungan bigint, dana_darurat bigint, setoran_bulanan bigint, gaji_gabungan bigint, cicilan_lain bigint
      );
  end if;

  if jsonb_typeof(p_data->'rencana_kpr') = 'object' then
    insert into public.rencana_kpr (
      rencana_id, jenis, kondisi_rumah, tipe_rumah, harga_rumah, biaya_awal, biaya_renovasi, uang_muka_bp,
      tenor_tahun, tenor_bulan, bunga_promo_bp, lama_promo_tahun, bunga_lanjut_bp, batas_rasio_bp
    )
    select p_rencana_id, k.jenis, k.kondisi_rumah, k.tipe_rumah, k.harga_rumah, k.biaya_awal,
           k.biaya_renovasi, k.uang_muka_bp, k.tenor_tahun, k.tenor_bulan, k.bunga_promo_bp,
           k.lama_promo_tahun, k.bunga_lanjut_bp, k.batas_rasio_bp
      from jsonb_to_record(p_data->'rencana_kpr') as k(
        jenis public.jenis_kpr, kondisi_rumah text, tipe_rumah text, harga_rumah bigint, biaya_awal bigint,
        biaya_renovasi bigint, uang_muka_bp integer, tenor_tahun integer, tenor_bulan integer,
        bunga_promo_bp integer, lama_promo_tahun integer, bunga_lanjut_bp integer, batas_rasio_bp integer
      );
  end if;
end;
$$;

revoke all on function public.atur_ulang_rencana_contoh(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.atur_ulang_rencana_contoh(uuid, uuid, jsonb) to service_role;
