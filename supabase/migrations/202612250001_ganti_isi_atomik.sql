-- Migrasi 013: mengganti biaya, skenario, dan isi rencana contoh dalam satu transaksi.
-- JALANKAN SEBELUM backend versi baru aktif, karena backend baru memanggil fungsi-fungsi ini.
-- Backend lama tetap berjalan normal setelah migrasi ini. Tidak ada tabel atau kolom yang dihapus.
--
-- Sebelumnya backend menghapus lalu mengisi ulang lewat permintaan terpisah. Bila terputus di tengah,
-- biaya hilang atau tercatat dua kali, dan rencana contoh bisa lenyap.

-- 1. Biaya sebuah penawaran
create or replace function public.ganti_biaya(
  p_penawaran_id uuid,
  p_pemilik uuid,
  p_daftar jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rencana_id uuid;
  v_hasil jsonb;
begin
  -- Mengunci penawaran supaya dua penyimpanan serentak berjalan bergantian
  select rencana_id into v_rencana_id
    from public.penawaran
   where id = p_penawaran_id
   for update;

  if not found then
    raise exception 'TIDAK_DITEMUKAN: Penawaran tidak ditemukan.' using errcode = 'P0001';
  end if;

  if not public.adalah_peserta_rencana(v_rencana_id, p_pemilik) then
    raise exception 'TIDAK_BERWENANG: Anda tidak memiliki akses ke rencana ini.' using errcode = 'P0001';
  end if;

  delete from public.biaya where penawaran_id = p_penawaran_id;

  with baru as (
    insert into public.biaya (penawaran_id, jenis, nilai, kutipan, perlu_ditanyakan)
    select p_penawaran_id, b.jenis, b.nilai, b.kutipan, b.perlu_ditanyakan
      from jsonb_to_recordset(p_daftar)
        as b(jenis text, nilai bigint, kutipan text, perlu_ditanyakan boolean)
    returning *
  )
  select coalesce(jsonb_agg(to_jsonb(baru)), '[]'::jsonb) into v_hasil from baru;

  return v_hasil;
end;
$$;

-- 2. Skenario satu versi rencana
create or replace function public.ganti_skenario(
  p_rencana_id uuid,
  p_versi integer,
  p_pemilik uuid,
  p_daftar jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hasil jsonb;
begin
  -- Mengunci rencana supaya dua hitungan serentak tidak menghasilkan skenario ganda
  perform 1 from public.rencana where id = p_rencana_id for update;

  if not found then
    raise exception 'TIDAK_DITEMUKAN: Rencana tidak ditemukan.' using errcode = 'P0001';
  end if;

  if not public.adalah_peserta_rencana(p_rencana_id, p_pemilik) then
    raise exception 'TIDAK_BERWENANG: Anda tidak memiliki akses ke rencana ini.' using errcode = 'P0001';
  end if;

  delete from public.skenario where rencana_id = p_rencana_id and versi = p_versi;

  with baru as (
    insert into public.skenario (
      rencana_id, versi, label, jumlah_tamu, biaya_pesta, sisa_dana, bulan_menunggu,
      cicilan_awal, cicilan_lanjut, rasio_bp, alasan, detail_hitung
    )
    select p_rencana_id, p_versi, s.label, s.jumlah_tamu, s.biaya_pesta, s.sisa_dana, s.bulan_menunggu,
           s.cicilan_awal, s.cicilan_lanjut, s.rasio_bp, s.alasan, s.detail_hitung
      from jsonb_to_recordset(p_daftar) as s(
        label text, jumlah_tamu integer, biaya_pesta bigint, sisa_dana bigint, bulan_menunggu integer,
        cicilan_awal bigint, cicilan_lanjut bigint, rasio_bp integer, alasan text, detail_hitung jsonb
      )
    returning *
  )
  select coalesce(jsonb_agg(to_jsonb(baru) order by baru.jumlah_tamu), '[]'::jsonb) into v_hasil from baru;

  return v_hasil;
end;
$$;

-- 3. Rencana contoh kembali ke isi awal, dengan ID yang sama supaya alamat halaman tidak putus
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
    target_tamu, harga_per_tamu, kebutuhan_lain, jumlah_susun_ulang
  ) values (
    p_rencana_id, p_pemilik, 'DRAF', 1,
    p_data->>'kota_kab',
    (p_data->>'batas_tunggu_bulan')::integer,
    (p_data->>'target_tamu')::integer,
    (p_data->>'harga_per_tamu')::bigint,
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

revoke all on function public.ganti_biaya(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.ganti_skenario(uuid, integer, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.atur_ulang_rencana_contoh(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ganti_biaya(uuid, uuid, jsonb) to service_role;
grant execute on function public.ganti_skenario(uuid, integer, uuid, jsonb) to service_role;
grant execute on function public.atur_ulang_rencana_contoh(uuid, uuid, jsonb) to service_role;

-- 4. Peringatan batas pribadi dulu ikut tersimpan di skenario, padahal tabel ini dibaca kedua calon.
--    Sekarang peringatan itu dihitung saat dibaca, hanya untuk pemilik batasnya.
update public.skenario s
   set detail_hitung = jsonb_set(
         s.detail_hitung,
         '{benturan}',
         coalesce(
           (select jsonb_agg(b.isi order by b.urutan)
              from jsonb_array_elements(s.detail_hitung->'benturan') with ordinality as b(isi, urutan)
             where b.isi->>'kode' is distinct from 'LEWAT_BATAS_PRIBADI'),
           '[]'::jsonb
         )
       )
 where s.detail_hitung->'benturan' @> '[{"kode": "LEWAT_BATAS_PRIBADI"}]'::jsonb;
