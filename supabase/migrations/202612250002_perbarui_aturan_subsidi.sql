-- Migrasi 014: memperbarui data acuan KPR subsidi (FLPP) Jabodetabek. Hanya isi data, tidak mengubah tabel atau kolom.
--
-- Dicek 25 Desember 2026:
-- - Tenor paling lama 40 tahun, bunga tetap 5%, dan harga paling tinggi Rp185 juta: Kepmen PKP No. 1722/KPTS/M/2026,
--   berlaku 6 Agustus 2026. Aturan ini mencabut Kepmen PUPR No. 689/KPTS/M/2023.
--   https://jdih.pkp.go.id/produk-hukum/kepmen-1722kptsm2026-2026
-- - Batas gaji Rp14 juta (menikah) dan Rp12 juta (belum menikah): Permen PKP No. 5 Tahun 2025.
--   https://peraturan.bpk.go.id/Details/350752/permen-pkp-no-5-tahun-2025
-- - Uang muka mulai 1%: halaman KPR FLPP BP Tapera, yang juga menggantikan tautan lama yang sudah tidak ada.
--
-- berlaku_mulai memakai tanggal aturan yang paling baru.

insert into public.aturan_kpr (
  jenis, wilayah, status_nikah, batas_gaji, batas_harga_rumah, bunga_bp, tenor_maks_tahun,
  uang_muka_min_bp, sumber_url, diambil_pada, berlaku_mulai, status
) values
  ('subsidi', 'Jabodetabek', 'menikah', 14000000, 185000000, 500, 40,
   100, 'https://www.tapera.go.id/kpr-flpp/', '2026-12-25', '2026-08-06', 'terverifikasi'),
  ('subsidi', 'Jabodetabek', 'belum_menikah', 12000000, 185000000, 500, 40,
   100, 'https://www.tapera.go.id/kpr-flpp/', '2026-12-25', '2026-08-06', 'terverifikasi')
on conflict (jenis, wilayah, status_nikah) do update set
  batas_gaji = excluded.batas_gaji,
  batas_harga_rumah = excluded.batas_harga_rumah,
  bunga_bp = excluded.bunga_bp,
  tenor_maks_tahun = excluded.tenor_maks_tahun,
  uang_muka_min_bp = excluded.uang_muka_min_bp,
  sumber_url = excluded.sumber_url,
  diambil_pada = excluded.diambil_pada,
  berlaku_mulai = excluded.berlaku_mulai,
  status = excluded.status;
