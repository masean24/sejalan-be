-- Migrasi 019 (100% Aditif — aman untuk jendela final 2–6 Jan 2027):
-- 1. Indeks unik dedup webhook email masuk, indeks pembersihan demo kedaluwarsa, & indeks pemakaian harian.
-- 2. Immutabilitas rencana berstatus TERKUNCI di trigger & RPC (ganti_skenario, kirim_pesan, mutasi anak).
-- 3. Menyamakan urutan lock kirim_pesan (rencana -> pesan_vendor) dengan kirim_kelompok_pesan (anti-deadlock 40P01).
-- 4. Memastikan atur_ulang_rencana_contoh mengisi pengguna_id pada calon_a dan menolak jika pasangan sudah bergabung.
-- 5. Seed 7 vendor simulasi tambahan (DKI Jakarta, Kota Bogor, Kota Tangerang Selatan, Kota Depok gedung).

-- 1. Indeks aditif
create unique index if not exists uq_pesan_vendor_email_masuk
  on public.pesan_vendor (email_message_id)
  where arah = 'masuk' and email_message_id is not null;

create index if not exists idx_rencana_demo_kedaluwarsa
  on public.rencana (kedaluwarsa)
  where mode_demo = true;

create index if not exists idx_pemakaian_tanggal
  on public.pemakaian (tanggal);

-- 2. Trigger kenaikan versi & penjaga immutabilitas TERKUNCI pada pengaturan rencana
create or replace function public.fn_naikkan_versi_pengaturan_rencana()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_pengaturan_berubah boolean;
begin
  v_pengaturan_berubah := (
    new.target_tamu is distinct from old.target_tamu
    or new.harga_per_tamu is distinct from old.harga_per_tamu
    or new.biaya_gedung is distinct from old.biaya_gedung
    or new.kebutuhan_lain is distinct from old.kebutuhan_lain
    or new.kota_kab is distinct from old.kota_kab
    or new.batas_tunggu_bulan is distinct from old.batas_tunggu_bulan
  );

  -- Izinkan transisi TERKUNCI -> DRAF (bukaVersiBaru), namun tolak mutasi pengaturan saat tetap TERKUNCI.
  if v_pengaturan_berubah and old.status = 'TERKUNCI' and new.status = 'TERKUNCI' then
    raise exception 'STATUS_TIDAK_SAH: Rencana sudah terkunci. Buka versi baru terlebih dahulu sebelum mengubah pengaturan pesta.'
      using errcode = 'P0001';
  end if;

  if v_pengaturan_berubah and new.versi = old.versi then
    new.versi := old.versi + 1;
    new.diubah := now();
  end if;
  return new;
end;
$$;

revoke all on function public.fn_naikkan_versi_pengaturan_rencana() from public, anon, authenticated;

-- 3. Trigger kenaikan versi & penjaga immutabilitas TERKUNCI pada profil_dana, rencana_kpr, dan masukan
create or replace function public.fn_naikkan_versi_rencana()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rencana_id uuid;
  v_status public.status_rencana;
begin
  if tg_table_name = 'masukan' then
    select p.rencana_id into v_rencana_id from public.pihak p where p.id = new.pihak_id;
  else
    v_rencana_id := new.rencana_id;
  end if;

  if v_rencana_id is not null and tg_op = 'UPDATE' then
    select status into v_status
      from public.rencana
     where id = v_rencana_id
     for update;

    if v_status = 'TERKUNCI' then
      raise exception 'STATUS_TIDAK_SAH: Rencana sudah terkunci. Buka versi baru terlebih dahulu sebelum mengubah data.'
        using errcode = 'P0001';
    end if;

    update public.rencana
       set versi = versi + 1,
           diubah = now()
     where id = v_rencana_id;
  end if;

  return new;
end;
$$;

revoke all on function public.fn_naikkan_versi_rencana() from public, anon, authenticated;

-- 4. RPC ganti_skenario: tolak jika rencana berstatus TERKUNCI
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
  v_status public.status_rencana;
  v_hasil jsonb;
begin
  -- Mengunci rencana supaya dua hitungan serentak tidak menghasilkan skenario ganda
  select status into v_status from public.rencana where id = p_rencana_id for update;

  if not found then
    raise exception 'TIDAK_DITEMUKAN: Rencana tidak ditemukan.' using errcode = 'P0001';
  end if;

  if not public.adalah_peserta_rencana(p_rencana_id, p_pemilik) then
    raise exception 'TIDAK_BERWENANG: Anda tidak memiliki akses ke rencana ini.' using errcode = 'P0001';
  end if;

  if v_status = 'TERKUNCI' then
    raise exception 'STATUS_TIDAK_SAH: Rencana sudah terkunci. Buka versi baru terlebih dahulu sebelum menghitung ulang skenario.'
      using errcode = 'P0001';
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

revoke all on function public.ganti_skenario(uuid, integer, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ganti_skenario(uuid, integer, uuid, jsonb) to service_role;

-- 5. RPC kirim_pesan: kunci rencana lebih dulu (seragam dengan kirim_kelompok_pesan),
--    tolak jika rencana TERKUNCI, pesan bukan draf keluar, atau termasuk kelompok.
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
  v_rencana_id uuid;
  v_rencana public.rencana%rowtype;
  v_pesan public.pesan_vendor%rowtype;
  v_jumlah_setuju integer;
begin
  if p_kunci_idempoten is null or length(trim(p_kunci_idempoten)) < 4 then
    raise exception 'DATA_TIDAK_VALID: Kunci idempoten wajib diisi.' using errcode = 'P0001';
  end if;

  select rencana_id into v_rencana_id
    from public.pesan_vendor
   where id = p_pesan_id;

  if not found then
    raise exception 'TIDAK_DITEMUKAN: Pesan vendor tidak ditemukan.' using errcode = 'P0001';
  end if;

  -- Urutan lock: rencana -> pesan_vendor (identik dengan kirim_kelompok_pesan, cegah deadlock 40P01)
  select * into v_rencana
    from public.rencana
   where id = v_rencana_id
   for update;

  if not found then
    raise exception 'TIDAK_DITEMUKAN: Rencana tidak ditemukan.' using errcode = 'P0001';
  end if;

  select * into v_pesan
    from public.pesan_vendor
   where id = p_pesan_id
     and rencana_id = v_rencana.id
   for update;

  if not found then
    raise exception 'TIDAK_DITEMUKAN: Pesan vendor tidak ditemukan.' using errcode = 'P0001';
  end if;

  if not public.adalah_peserta_rencana(v_rencana.id, p_pemilik) then
    raise exception 'TIDAK_BERWENANG: Anda tidak memiliki akses ke rencana ini.' using errcode = 'P0001';
  end if;

  if v_pesan.arah <> 'keluar' then
    raise exception 'STATUS_TIDAK_SAH: Hanya draf pesan keluar yang dapat dikirim ke vendor.'
      using errcode = 'P0001';
  end if;

  if v_pesan.status = 'terkirim' then
    return jsonb_build_object('status', 'SUDAH_TERKIRIM', 'pesan_id', v_pesan.id);
  end if;

  if v_rencana.status = 'TERKUNCI' then
    raise exception 'STATUS_TIDAK_SAH: Rencana sudah terkunci. Buka versi baru terlebih dahulu sebelum mengirim pesan.'
      using errcode = 'P0001';
  end if;

  if v_pesan.status <> 'draf' then
    raise exception 'STATUS_TIDAK_SAH: Pesan berstatus % tidak dapat dikirim.', v_pesan.status
      using errcode = 'P0001';
  end if;

  if v_pesan.kelompok_id is not null then
    raise exception 'STATUS_TIDAK_SAH: Pesan ini disusun bersama vendor lain, jadi dikirim sekaligus lewat kelompoknya.'
      using errcode = 'P0001';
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

-- 6. RPC atur_ulang_rencana_contoh: pertahankan biaya_gedung, isi pengguna_id pada calon_a,
--    dan tolak jika pasangan sudah bergabung dari perangkat lain.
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

  if not v_rencana.mode_demo or exists (
    select 1
      from public.pihak ph
     where ph.rencana_id = p_rencana_id
       and ph.peran = 'calon_b'
       and ph.pengguna_id is not null
       and ph.pengguna_id <> p_pemilik
  ) then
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
    insert into public.pihak (rencana_id, peran, nama, pengguna_id, dibuat)
    values (
      p_rencana_id,
      (v_pihak->>'peran')::public.peran_pihak,
      v_pihak->>'nama',
      case when (v_pihak->>'peran') = 'calon_a' then p_pemilik else null end,
      clock_timestamp()
    )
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

-- 7. Seed 7 vendor simulasi tambahan (fiktif karangan tim) untuk menutup gap kota Jabodetabek
insert into public.vendor (id, nama, kategori, kota_kab, simulasi, gaya_balasan) values
  ('11111111-1111-4111-8111-111111111114', 'Sajian Nusantara Jakarta (Simulasi)', 'katering', 'DKI Jakarta', true, '01-katering-demo-lengkap'),
  ('11111111-1111-4111-8111-111111111115', 'Balai Anggrek Jakarta (Simulasi)', 'gedung', 'DKI Jakarta', true, '02-gedung-corkage-genset'),
  ('11111111-1111-4111-8111-111111111116', 'Dapur Pakuan Bogor (Simulasi)', 'katering', 'Kota Bogor', true, '21-katering-murah-di-awal'),
  ('11111111-1111-4111-8111-111111111117', 'Pendopo Pajajaran Bogor (Simulasi)', 'gedung', 'Kota Bogor', true, '02-gedung-corkage-genset'),
  ('11111111-1111-4111-8111-111111111118', 'Katering Serpong Asri (Simulasi)', 'katering', 'Kota Tangerang Selatan', true, '22-katering-listrik-menyesuaikan'),
  ('11111111-1111-4111-8111-111111111119', 'Gedung Seruni Bintaro (Simulasi)', 'gedung', 'Kota Tangerang Selatan', true, '15-lembur-lewat-jam'),
  ('11111111-1111-4111-8111-111111111120', 'Balai Margonda Depok (Simulasi)', 'gedung', 'Kota Depok', true, '02-gedung-corkage-genset')
on conflict (id) do nothing;
