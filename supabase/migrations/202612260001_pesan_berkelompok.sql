-- Migrasi 017: satu permintaan penawaran untuk beberapa vendor simulasi sekaligus.
-- JALANKAN SEBELUM backend versi baru aktif. Hanya menambah, jadi backend lama tetap berjalan.

-- 1. Pesan yang disusun bersama punya kelompok yang sama. Vendor yang dipakai untuk hitungan dicatat di rencana.
alter table public.pesan_vendor add column if not exists kelompok_id uuid;
alter table public.rencana
  add column if not exists vendor_terpilih text check (char_length(vendor_terpilih) between 1 and 200);

-- Rencana yang diulang dari awal tidak membawa pilihan vendor lama
create or replace function public.fn_kosongkan_vendor_terpilih()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status is distinct from old.status and new.status in ('DRAF', 'MENUNGGU_BATAS', 'MENYUSUN_PESAN') then
    new.vendor_terpilih := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_kosongkan_vendor_terpilih on public.rencana;
create trigger trg_kosongkan_vendor_terpilih
  before update of status on public.rencana
  for each row execute function public.fn_kosongkan_vendor_terpilih();

-- 2. Mengirim semua pesan di satu kelompok sekaligus menyimpan balasan vendor simulasi.
--    Satu syarat gagal, semuanya batal. Izin tetap diperiksa per pesan, sama seperti kirim_pesan.
create or replace function public.kirim_kelompok_pesan(
  p_rencana_id uuid,
  p_kelompok_id uuid,
  p_kunci_idempoten text,
  p_pemilik uuid,
  p_balasan jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rencana public.rencana%rowtype;
  v_draf uuid[];
  v_dibalas uuid[];
begin
  if p_kunci_idempoten is null or length(trim(p_kunci_idempoten)) < 4 then
    raise exception 'DATA_TIDAK_VALID: Kunci idempoten wajib diisi.' using errcode = 'P0001';
  end if;

  select * into v_rencana from public.rencana where id = p_rencana_id for update;

  if not found then
    raise exception 'TIDAK_DITEMUKAN: Rencana tidak ditemukan.' using errcode = 'P0001';
  end if;

  if not public.adalah_peserta_rencana(v_rencana.id, p_pemilik) then
    raise exception 'TIDAK_BERWENANG: Anda tidak memiliki akses ke rencana ini.' using errcode = 'P0001';
  end if;

  perform 1 from public.pesan_vendor
    where rencana_id = p_rencana_id and kelompok_id = p_kelompok_id
    for update;

  select array_agg(id order by id) into v_draf
    from public.pesan_vendor
   where rencana_id = p_rencana_id and kelompok_id = p_kelompok_id and status = 'draf';

  if v_draf is null then
    if exists (
      select 1 from public.pesan_vendor
       where rencana_id = p_rencana_id and kelompok_id = p_kelompok_id and status = 'terkirim'
    ) then
      return jsonb_build_object('status', 'SUDAH_TERKIRIM');
    end if;
    raise exception 'TIDAK_DITEMUKAN: Pesan untuk vendor ini tidak ditemukan.' using errcode = 'P0001';
  end if;

  if v_rencana.status <> 'MENUNGGU_IZIN_KIRIM' then
    raise exception 'STATUS_TIDAK_SAH: Pesan belum bisa dikirim pada tahap ini.' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.pesan_vendor where id = any(v_draf) and versi_rencana <> v_rencana.versi
  ) then
    raise exception 'VERSI_BERUBAH: Rencana sudah berubah sejak draf pesan ini dibuat.' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.pesan_vendor where id = any(v_draf) and saluran <> 'simulasi') then
    raise exception 'DATA_TIDAK_VALID: Kirim bersama hanya untuk vendor simulasi.' using errcode = 'P0001';
  end if;

  if exists (
    select 1
      from unnest(v_draf) as d(pesan_id)
     where (
       select count(distinct ph.peran)
         from public.persetujuan ps
         join public.pihak ph on ph.id = ps.pihak_id and ph.rencana_id = ps.rencana_id
        where ps.rencana_id = v_rencana.id
          and ps.versi = v_rencana.versi
          and ps.objek = 'pesan_vendor'
          and ps.objek_id = d.pesan_id
          and ps.keputusan = 'setuju'
          and ph.peran in ('calon_a', 'calon_b')
     ) < 2
  ) then
    raise exception 'BELUM_DISETUJUI: Kedua calon pengantin wajib menyetujui semua pesan ini pada versi rencana saat ini.'
      using errcode = 'P0001';
  end if;

  -- Pasangan bisa mengeluarkan satu vendor tepat saat pesan dikirim
  select array_agg(b.pesan_id order by b.pesan_id) into v_dibalas
    from jsonb_to_recordset(p_balasan) as b(pesan_id uuid);
  if v_dibalas is distinct from v_draf then
    raise exception 'STATUS_TIDAK_SAH: Daftar vendor baru saja berubah. Muat ulang, lalu kirim lagi.'
      using errcode = 'P0001';
  end if;

  update public.pesan_vendor
     set status = 'terkirim',
         kunci_idempoten = id::text || ':' || trim(p_kunci_idempoten),
         dikirim_pada = now()
   where id = any(v_draf);

  insert into public.penawaran (rencana_id, pesan_id, vendor_nama, kategori, sumber, isi_asli)
  select p_rencana_id, b.pesan_id, b.vendor_nama, b.kategori::public.kategori_vendor, 'simulasi', b.isi_asli
    from jsonb_to_recordset(p_balasan) as b(pesan_id uuid, vendor_nama text, kategori text, isi_asli text);

  update public.rencana set status = 'MENUNGGU_BALASAN', vendor_terpilih = null where id = p_rencana_id;
  update public.rencana set status = 'MEMERIKSA_BIAYA' where id = p_rencana_id;

  return jsonb_build_object('status', 'terkirim', 'pesan_id', to_jsonb(v_draf));
end;
$$;

-- 3. Mengganti vendor yang dipakai. Persetujuan akhir untuk vendor lama tidak berlaku lagi.
create or replace function public.pilih_vendor_rencana(
  p_rencana_id uuid,
  p_versi integer,
  p_pemilik uuid,
  p_vendor_nama text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rencana public.rencana%rowtype;
  v_dibatalkan integer := 0;
begin
  select * into v_rencana from public.rencana where id = p_rencana_id for update;

  if not found then
    raise exception 'TIDAK_DITEMUKAN: Rencana tidak ditemukan.' using errcode = 'P0001';
  end if;

  if not public.adalah_peserta_rencana(v_rencana.id, p_pemilik) then
    raise exception 'TIDAK_BERWENANG: Anda tidak memiliki akses ke rencana ini.' using errcode = 'P0001';
  end if;

  if v_rencana.versi <> p_versi then
    raise exception 'VERSI_BERUBAH: Rencana sudah berubah ke versi %. Muat ulang sebelum memilih vendor.', v_rencana.versi
      using errcode = 'P0001';
  end if;

  if v_rencana.status not in ('MEMERIKSA_BIAYA', 'MENUNGGU_KUNCI') then
    raise exception 'STATUS_TIDAK_SAH: Vendor belum bisa dipilih pada tahap ini.' using errcode = 'P0001';
  end if;

  if v_rencana.vendor_terpilih is distinct from p_vendor_nama then
    update public.rencana set vendor_terpilih = p_vendor_nama where id = p_rencana_id;

    update public.persetujuan
       set keputusan = 'ubah', catatan = 'Vendor diganti, jadi perlu disetujui lagi.'
     where rencana_id = p_rencana_id
       and versi = p_versi
       and objek = 'rencana_akhir'
       and keputusan = 'setuju';
    get diagnostics v_dibatalkan = row_count;
  end if;

  return jsonb_build_object('vendor_terpilih', p_vendor_nama, 'persetujuan_dibatalkan', v_dibatalkan);
end;
$$;

revoke all on function public.fn_kosongkan_vendor_terpilih() from public, anon, authenticated;
revoke all on function public.kirim_kelompok_pesan(uuid, uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.pilih_vendor_rencana(uuid, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.kirim_kelompok_pesan(uuid, uuid, text, uuid, jsonb) to service_role;
grant execute on function public.pilih_vendor_rencana(uuid, integer, uuid, text) to service_role;

-- 4. Katering simulasi (karangan tim) supaya tiap kota punya tiga pembanding
insert into public.vendor (id, nama, kategori, kota_kab, simulasi, gaya_balasan) values
  ('11111111-1111-4111-8111-111111111107', 'Pawon Kirana Asih (Simulasi)', 'katering', 'Kab. Bogor', true, '21-katering-murah-di-awal'),
  ('11111111-1111-4111-8111-111111111108', 'Saji Wening Prasmanan (Simulasi)', 'katering', 'Kab. Bogor', true, '22-katering-listrik-menyesuaikan'),
  ('11111111-1111-4111-8111-111111111109', 'Lumbung Andini Catering (Simulasi)', 'katering', 'Kota Depok', true, '12-singkatan-juta-k'),
  ('11111111-1111-4111-8111-111111111110', 'Bumbu Cendani Catering (Simulasi)', 'katering', 'Kota Depok', true, '10-katering-tanpa-sebut-pajak'),
  ('11111111-1111-4111-8111-111111111111', 'Dapur Lintang Asri (Simulasi)', 'katering', 'Kota Bekasi', true, '16-bersyarat-tamu-ekstra'),
  ('11111111-1111-4111-8111-111111111112', 'Saji Puspa Wening (Simulasi)', 'katering', 'Kota Bekasi', true, '21-katering-murah-di-awal'),
  ('11111111-1111-4111-8111-111111111113', 'Pawon Tirta Rembulan (Simulasi)', 'katering', 'Kota Bekasi', true, '18-injeksi-bocor-rahasia')
on conflict (id) do nothing;
