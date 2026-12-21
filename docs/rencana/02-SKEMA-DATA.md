# 02. Skema data

Ini rancangan kolom, bukan SQL jadi. Tulis migrasinya sendiri dengan `supabase migration new <nama>`.

## Aturan umum

- Semua tabel di skema `public` memakai `id uuid` dengan `default gen_random_uuid()`, `dibuat timestamptz default now()`, dan **RLS aktif**.
- Uang: `bigint` rupiah. Persen dan bunga: `integer` basis poin (`700` = 7%).
- Pilihan tetap memakai tipe `enum` Postgres, supaya nilai asing ditolak basis data.
- Setiap migrasi menulis `grant` secara eksplisit. Di proyek hosted, tabel baru belum tentu bisa diakses peran `authenticated` atau `service_role` seperti di lokal.
- Migrasi pada 2–6 Januari hanya boleh menambah. Tidak ada penghapusan kolom.

## Tipe enum

| Nama | Nilai |
| --- | --- |
| `status_rencana` | `DRAF`, `MENUNGGU_BATAS`, `MENYUSUN_PESAN`, `MENUNGGU_IZIN_KIRIM`, `MENUNGGU_BALASAN`, `MEMERIKSA_BIAYA`, `MENUNGGU_KUNCI`, `TERKUNCI` |
| `peran_pihak` | `calon_a`, `calon_b`, `keluarga` |
| `jenis_kpr` | `biasa`, `subsidi` |
| `kategori_vendor` | `gedung`, `katering`, `wo`, `dekorasi`, `dokumentasi`, `rias`, `lain` |
| `status_data` | `terverifikasi`, `perkiraan`, `contoh`, `perlu_dicek` |
| `objek_setuju` | `batas_pesta`, `pesan_vendor`, `rencana_akhir` |
| `keputusan` | `setuju`, `ubah`, `tolak` |

## Tabel

### `rencana`
| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `pemilik` | uuid | `auth.users.id` dari login tamu |
| `status` | `status_rencana` | Default `DRAF` |
| `versi` | integer | Mulai 1, naik setiap isi berubah |
| `kota_kab` | text | Satu daerah Jabodetabek, misalnya `Kab. Bogor` |
| `batas_tunggu_bulan` | integer | Contoh demo: 20 |
| `jumlah_susun_ulang` | integer | Maksimal 3 |
| `kedaluwarsa` | timestamptz | Untuk membersihkan data demo |

### `pihak`
| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `rencana_id` | uuid | FK ke `rencana`, hapus berantai |
| `peran` | `peran_pihak` | Unik per rencana untuk `calon_a` dan `calon_b` |
| `nama` | text | Nama panggilan fiktif di demo |
| `kode_hash` | text, boleh kosong | Untuk tautan undangan (P1). Simpan hash, bukan kode |
| `berlaku_sampai` | timestamptz | Masa berlaku tautan |

### `masukan`
| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `pihak_id` | uuid | Unik, satu baris per pihak |
| `wajib` | text[] | Syarat yang tidak bisa ditawar |
| `bisa_ditawar` | text[] | Syarat yang boleh diubah |
| `batas_rahasia` | bigint, boleh kosong | **Hanya pemilik yang boleh membaca** |

### `profil_dana`
Satu baris per rencana: `tabungan`, `dana_darurat`, `setoran_bulanan`, `gaji_gabungan`, `cicilan_lain`. Semua `bigint`, tidak boleh negatif (`check`).

### `rencana_kpr`
| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `jenis` | `jenis_kpr` | |
| `harga_rumah`, `biaya_awal` | bigint | |
| `uang_muka_bp` | integer | 2000 = 20% |
| `tenor_tahun` | integer | 1–30 |
| `bunga_promo_bp`, `lama_promo_tahun`, `bunga_lanjut_bp` | integer | KPR subsidi: promo sama dengan lanjut |
| `batas_rasio_bp` | integer | Default 3000, bisa diubah pengguna |

### `aturan_kpr`
`jenis`, `wilayah`, `status_nikah`, `batas_gaji`, `batas_harga_rumah`, `bunga_bp`, `tenor_maks_tahun`, `uang_muka_min_bp`, `sumber_url`, `diambil_pada`, `berlaku_mulai`, `status` (`status_data`). Tabel ini hanya dibaca aplikasi dan diisi lewat migrasi data.

### `harga`
`kategori`, `kota_kab`, `nama_item`, `harga_min`, `harga_maks`, `satuan` (per tamu, per paket, per m², per unit), `sumber_url`, `diambil_pada`, `status` (`status_data`), `catatan`. Diisi dari CSV di `data/harga/`.

### `vendor`
`nama`, `kategori`, `kota_kab`, `simulasi` (boolean, wajib `true` di demo), `gaya_balasan` (kunci templat di [07](07-VENDOR-SIMULASI.md)).

### `pesan_vendor`
| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `rencana_id`, `vendor_id` | uuid | |
| `versi_rencana` | integer | Versi saat pesan disusun |
| `isi` | text | Tanpa batas rahasia, tabungan, dan gaji |
| `status` | text | `draf`, `terkirim`, `ditolak` |
| `kunci_idempoten` | text unik | Mencegah kirim ganda (uji B2) |
| `dikirim_pada` | timestamptz | |

### `penawaran` dan `biaya`
`penawaran`: `pesan_id`, `isi_asli` (teks balasan apa adanya), `diterima_pada`.
`biaya`: `penawaran_id`, `jenis`, `nilai` (bigint, boleh kosong), `kutipan` (kalimat asal), `perlu_ditanyakan` (boolean). Jika `nilai` kosong, `perlu_ditanyakan` wajib `true` (`check`).

### `skenario`
`rencana_id`, `versi`, `label`, `jumlah_tamu`, `biaya_pesta`, `sisa_dana`, `bulan_menunggu` (boleh kosong jika belum bisa dihitung), `cicilan_awal`, `cicilan_lanjut`, `rasio_bp`, `alasan`.

### `persetujuan`
| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `rencana_id`, `pihak_id` | uuid | |
| `versi` | integer | Versi rencana saat menyetujui |
| `objek` | `objek_setuju` | |
| `objek_id` | uuid, boleh kosong | Misalnya id `pesan_vendor` |
| `keputusan` | `keputusan` | |
| `catatan` | text | |

Unik pada (`rencana_id`, `versi`, `pihak_id`, `objek`, `objek_id`).

### `riwayat_agen`
`rencana_id`, `alat`, `masukan` (jsonb, **sudah disaring** dari batas rahasia), `hasil` (jsonb), `durasi_ms`, `galat`. Hanya bisa ditambah, tidak bisa diubah.

### `pemakaian`
`pemilik`, `tanggal`, `panggilan_ai`, `pesan_terkirim`. Kunci unik (`pemilik`, `tanggal`). Dipakai untuk batas per pengunjung.

### Tabel milik LangGraph
Pustaka titik henti membuat tabelnya sendiri. Taruh di skema terpisah, misalnya `langgraph`, dan jangan buka lewat API Supabase.

## Indeks penting

- `pihak(rencana_id)`, `persetujuan(rencana_id, versi)`, `skenario(rencana_id, versi)`, `riwayat_agen(rencana_id, dibuat)`.
- `harga(kategori, kota_kab)`.

## Setelah migrasi

```bash
npx supabase gen types typescript --local > src/basisdata/tipe.ts
```

Jalankan ulang setiap skema berubah, lalu commit hasilnya bersama migrasinya.
