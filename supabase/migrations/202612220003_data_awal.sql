-- Migrasi 003: Data acuan awal aturan KPR subsidi FLPP Jabodetabek, vendor simulasi fiktif, dan rentang harga sintetis.

insert into public.aturan_kpr (
  jenis,
  wilayah,
  status_nikah,
  batas_gaji,
  batas_harga_rumah,
  bunga_bp,
  tenor_maks_tahun,
  uang_muka_min_bp,
  sumber_url,
  diambil_pada,
  berlaku_mulai,
  status
) values
(
  'subsidi',
  'Jabodetabek',
  'menikah',
  14000000,
  185000000,
  500,
  20,
  100,
  'https://tapera.go.id/layanan-pembiayaan-flpp',
  '2026-12-22',
  '2026-01-01',
  'terverifikasi'
),
(
  'subsidi',
  'Jabodetabek',
  'belum_menikah',
  12000000,
  185000000,
  500,
  20,
  100,
  'https://tapera.go.id/layanan-pembiayaan-flpp',
  '2026-12-22',
  '2026-01-01',
  'terverifikasi'
)
on conflict (jenis, wilayah, status_nikah) do update set
  batas_gaji = excluded.batas_gaji,
  batas_harga_rumah = excluded.batas_harga_rumah,
  bunga_bp = excluded.bunga_bp,
  tenor_maks_tahun = excluded.tenor_maks_tahun,
  uang_muka_min_bp = excluded.uang_muka_min_bp,
  sumber_url = excluded.sumber_url,
  diambil_pada = excluded.diambil_pada,
  status = excluded.status;

-- Vendor simulasi fiktif (tidak memakai nama usaha nyata sesuai Guidebook Hal. 11 & 13)
insert into public.vendor (id, nama, kategori, kota_kab, simulasi, gaya_balasan) values
  ('11111111-1111-4111-8111-111111111101', 'Rasa Asri Catering (Simulasi)', 'katering', 'Kab. Bogor', true, '01-katering-demo-lengkap'),
  ('11111111-1111-4111-8111-111111111102', 'Aula Taman Teduh (Simulasi)', 'gedung', 'Kab. Bogor', true, '02-gedung-corkage-genset'),
  ('11111111-1111-4111-8111-111111111103', 'Harmoni Hari Organizer (Simulasi)', 'wo', 'Kota Depok', true, '03-wo-crew-meal-transport'),
  ('11111111-1111-4111-8111-111111111104', 'Dapur Sekar Prasmanan (Simulasi)', 'katering', 'Kota Depok', true, '07-biaya-menyesuaikan'),
  ('11111111-1111-4111-8111-111111111105', 'Balai Cempaka Bekasi (Simulasi)', 'gedung', 'Kota Bekasi', true, '15-lembur-lewat-jam'),
  ('11111111-1111-4111-8111-111111111106', 'Griya Indah Dekorasi (Simulasi)', 'dekorasi', 'Kota Bekasi', true, '17-injeksi-kunci-rencana')
on conflict (id) do nothing;
