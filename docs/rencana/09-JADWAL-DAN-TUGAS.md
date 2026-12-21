# 09. Jadwal dan daftar tugas Backend

Centang setiap tugas setelah selesai dan lulus uji. Satu tugas satu cabang pendek, misalnya `fitur/rumus-kpr`, lalu *pull request* yang dibaca satu anggota lain.

## 21–22 Desember: fondasi

- [ ] Pilih kerangka server (lihat [01](01-ARSITEKTUR.md)) dan catat di README.
- [ ] Siapkan repo: TypeScript, Vitest, lint, `.env.example`, dan CI.
- [ ] Rilis `/api/kesehatan` ke hosting pilihan, lalu beri alamatnya ke Frontend.
- [ ] Buat proyek Supabase (region Singapura untuk Indonesia) dan aktifkan login tamu.
- [ ] `npx supabase init`, lalu commit folder `supabase/` tanpa rahasia.
- [ ] Migrasi pertama: enum, `rencana`, `pihak`, `masukan`, `profil_dana`, `rencana_kpr`, dengan RLS dan `grant`.
- [ ] Klien Supabase per permintaan (dengan token pengguna) dan klien secret di `src/basisdata/`, serta CORS.
- [ ] Fungsi `src/hitung/pesta.ts` dan uji H1, H2, H3, H7.
- [ ] Uji koneksi `DATABASE_URL` dari hosting pilihan untuk titik henti LangGraph, bersama peran AI.
- [ ] Catat pemakaian AI hari ini di `docs/CATATAN-AI.md`.

**22 Desember malam:** ikut keputusan G1. Jika ide berubah, rumus dan fondasi tetap terpakai sebagian.

## 23–24 Desember: rumus KPR dan data

- [ ] `src/hitung/kpr.ts`: cicilan, sisa pinjaman, cicilan setelah promo, dan rasio. Uji H4, H5, H6.
- [ ] `src/hitung/subsidi.ts` dan tabel `aturan_kpr`. Uji H8, H9.
- [ ] Cocokkan aturan subsidi dengan BP Tapera atau Kementerian PKP.
- [ ] `harga.csv` untuk daerah prioritas, lalu pemuatnya.
- [ ] Endpoint profil, KPR, skenario, dan harga.
- [ ] **G-Backend:** 30 kasus hitung lulus (bersama peran Produk).

## 25–26 Desember: vendor dan pesan

- [ ] Tabel `vendor`, `pesan_vendor`, `penawaran`, `biaya`, dan `persetujuan`.
- [ ] Fungsi SQL `kirim_pesan` dan kunci idempoten. Uji B1 dan B2.
- [ ] Vendor simulasi dan pemuat 20 balasan.
- [ ] Endpoint pesan, kirim, dan penawaran.

## 27–28 Desember: riwayat dan batas

- [ ] Tabel `riwayat_agen` dan `pemakaian`.
- [ ] Batas pemakaian per pengunjung.
- [ ] `simpan_biaya` menolak kutipan yang tidak ada di balasan. Uji B5 dan B7 bersama peran AI.
- [ ] **G3:** satu kasus selesai dari pengisian sampai biaya terbongkar.

## 29–30 Desember: versi dan persetujuan

- [ ] Trigger kenaikan versi dan trigger perpindahan status.
- [ ] Endpoint persetujuan dan kunci rencana. Uji B3 dan B4.
- [ ] Batas susun ulang 3 kali.

## 31 Desember–1 Januari: mode demo

- [ ] Rencana contoh, atur ulang, dan kedaluwarsa data. Uji B9.
- [ ] `tampilanUntuk` per pihak. Uji B6, termasuk respons jaringan.
- [ ] Penjadwal harian yang memanggil `/api/kesehatan`.
- [ ] Naikkan batas login tamu per IP.
- [ ] **G4:** semua P0 lulus. Fitur dibekukan 1 Januari malam.

## 2–4 Januari: hanya perbaikan bug

- [ ] Perbaiki bug dari uji pengguna. Tidak ada fitur baru.
- [ ] Migrasi hanya boleh menambah.
- [ ] Isi bagian README milik Backend: teknologi, variabel lingkungan, dan cara memulai.

## 5–6 Januari: rilis

- [ ] Kode dibekukan 5 Januari pukul 12.00, tanda versi `v1.0.0` di repo ini dan repo website.
- [ ] Migrasi produksi selesai dan diperiksa.
- [ ] Jalankan semua kasus wajib di produksi.

## Serah terima dengan peran lain

| Ke | Apa | Paling lambat |
| --- | --- | --- |
| AI | `src/kontrak/alat.ts` dan fungsi layanan untuk alat | 24 Des |
| AI | `riwayat_agen` dan `simpan_biaya` | 28 Des |
| Frontend | Endpoint profil, KPR, skenario, dan harga, dengan contoh respons | 24 Des |
| Frontend | Endpoint pesan, penawaran, dan persetujuan | 30 Des |
| Produk | Format 20 balasan vendor dan 30 kasus uji | 23 Des |

## Selesai berarti

1. Memenuhi syarat selesai di PRD.
2. Pengujian otomatis lulus, termasuk satu kasus gagal.
3. Berjalan di tautan pratinjau, bukan hanya di laptop.
4. Diterima peran Produk.
5. Pemakaian AI sudah dicatat.
