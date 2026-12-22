# Handoff & Poin Konfirmasi Backend ke Tim Frontend (`sejalan-be` -> `sejalan-fe`)

Tanggal: 21 Desember 2026
Status: **Siap didiskusikan dengan tim Frontend sebelum mengunci kontrak API v1**

Dokumen ini merangkum keputusan teknis Backend & Agen AI beserta perubahan/tambahan endpoint hasil penyesuaian dengan **Guidebook resmi Tech League 2026 (Software Development)** agar tampilan Frontend, Video Demo, dan Live Demo selaras sejak awal.

---

## 1. Dua Hal yang Perlu Disepakati Bersama Tim (Penting!)

1. **Aturan 1 Link Repositori di Guidebook (Hal. 17):**
   - Di Guidebook Hal. 17 tertulis pengumpulan meminta satu `Tautan repositori kode` publik dengan `README.md` 9 bagian wajib (masuk bobot penilaian 20% Preliminary).
   - **Usul ke Tim:** Selama *coding* 21 Des – 3 Jan kita tetap jalan lincah di 2 repo masing-masing (`sejalan-fe` & `sejalan-be`), sambil Ketua Tim menanyakan ke CP lomba (Cetta Ananta Maulana). Jika wajib 1 link repo, pada 3–4 Januari kita gabungkan menjadi 1 monorepo rapi (`apps/web` untuk Next.js FE dan `apps/api` untuk Hono BE).
2. **Alur Sesi Tanpa Login (Wajib untuk Smoke Test Juri & QR Poster Hal. 9, 17, 18):**
   - Website **tidak memakai form registrasi email/password** untuk mode demo.
   - Proyek Supabase aktif (`sejalan`, region Singapore): `SUPABASE_URL=https://chsbukpwomjynfmhomge.supabase.co` (salin `SUPABASE_PUBLISHABLE_KEY` secara privat dari dasbor Supabase).
   - Saat pengunjung pertama kali membuka aplikasi, Frontend cukup memanggil `supabase.auth.signInAnonymously()` menggunakan `SUPABASE_URL` dan `SUPABASE_PUBLISHABLE_KEY`, lalu mengirimkan `access_token`-nya pada header `Authorization: Bearer <token>` di setiap request ke Backend.

---

## 2. Standar Komunikasi API

- **Kerangka & URL Backend:** Hono (TypeScript).
  - **URL Produksi Vercel (aktif & publik, region Singapore `sin1`):** `https://sejalan-be.vercel.app`
    - Kesehatan: `GET https://sejalan-be.vercel.app/api/kesehatan`
    - Kontrak JSON Schema v1.1.0: `GET https://sejalan-be.vercel.app/api/kontrak`
  - **URL Lokal:** `http://localhost:8787` (agar tidak bentrok dengan Next.js `localhost:3000`).
  - **Catatan CORS:** Saat Frontend sudah punya URL preview/produksi Vercel, beri tahu tim BE untuk menambahkannya ke env `ASAL_WEBSITE` di Vercel (dipisah koma).
- **Format Respons Seragam (Selalu HTTP JSON):**
  ```json
  // Jika berhasil:
  { "ok": true, "data": { ... } }

  // Jika gagal / ditolak aturan bisnis:
  {
    "ok": false,
    "kode": "BELUM_DISETUJUI",
    "pesan": "Raka belum menyetujui pesan ini."
  }
  ```
  *Catatan untuk FE:* Field `pesan` selalu memakai bahasa Indonesia sederhana sehingga aman langsung ditampilkan pada *toast* atau *alert* UI.
- **Parameter Sudut Pandang Pihak (`sebagai`):**
  - Pada mode demo, pengunjung bisa berpindah sudut pandang peran (`calon_a` = Dina, `calon_b` = Raka, `keluarga` = Keluarga).
  - Saat memanggil `GET /api/rencana/:id?sebagai=<pihak_id>`, Backend **menghapus** `batas_rahasia` milik pihak lain langsung dari JSON server (bukan sekadar disembunyikan di CSS/state FE).

---

## 3. Tambahan Fitur/Endpoint Baru untuk Mendongkrak Nilai Rubrik Juri

Selain endpoint dasar di `docs/rencana/05-API-DAN-ALAT.md`, Backend menambahkan **4 kapabilitas baru** yang membutuhkan dukungan komponen UI di Frontend:

### A. Panel Live "Jejak Eksekusi & Sub-Tugas Agen AI" (Wajib untuk Video Demo Hal. 18 & Bobot 25%)
- **Alasan Guidebook:** Hal. 18 mewajibkan video demo memperlihatkan *"eksekusi agen AI secara nyata (tool calling, pemanggilan API, atau kueri basis data yang terlihat), serta titik kendali manusia (human-in-the-loop)"*.
- **Endpoint Baru:**
  - `POST /api/rencana/:id/agen/jalankan` — Memicu langkah agen berikutnya sesuai status rencana saat ini (berhenti otomatis ketika masuk status menunggu persetujuan manusia).
  - `GET /api/rencana/:id/riwayat-agen?sebagai=<pihak_id>` — Mengembalikan daftar sub-tugas & pemanggilan alat (`alat`, `langkah_ke`, `ringkasan_masukan`, `ringkasan_hasil`, `durasi_ms`, `status_gerbang`, `mode_cadangan`).
- **Kebutuhan di UI FE:** Sediakan *drawer* / panel samping atau *timeline* **"Aktivitas Agen AI"** yang menampilkan *tool calling* yang sedang/sudah dieksekusi agen beserta lencana **"Menunggu Persetujuan Dina & Raka"** saat tertahan di gerbang *Human-in-the-Loop*.

### B. Tab / Input "Tempel Teks Penawaran Vendor Sendiri" (Untuk Smoke Test & Live Demo Juri)
- **Alasan Guidebook:** Saat juri menguji mandiri aplikasi (Hal. 17 & 23) atau saat tanya-jawab Live Demo Final (Hal. 24), juri bisa menguji apakah AI benar-benar membedah teks penawaran atau sekadar membaca template.
- **Endpoint Baru:**
  - `POST /api/rencana/:id/penawaran-manual` — Menerima `{ vendor_nama, kategori, isi_chat_penawaran }`, menyimpannya ke `penawaran.isi_asli`, lalu memicu agen pembongkar biaya untuk mengekstrak biaya tersembunyi beserta kalimat kutipan aslinya dan menghitung ulang dampak KPR.
- **Kebutuhan di UI FE:** Di layar Penawaran Vendor (Layar 4), selain tombol **"Simulasikan Balasan Vendor"**, tambahkan opsi/tab **"Uji dengan Teks Chat/Penawaran Sendiri"** (*textarea* sederhana + tombol *"Bedah Biaya Tersembunyi"*).

### C. Kartu "Jejak Angka (Delta Pesta -> KPR)" & "Uji Kejut Bunga Floating (+1% / +2%)"
- **Perubahan Respons `POST /api/rencana/:id/skenario`:**
  - Setiap objek skenario kini menyertakan:
    1. `dampak_kausal`: objek angka deterministik (misal selisih biaya tambahan terhadap tambahan bulan menunda DP KPR).
    2. `uji_kejut_bunga`: simulasi cicilan dan rasio gaji apabila bunga *floating* pasca-promo naik `+100 bp` (+1%) dan `+200 bp` (+2%).
- **Kebutuhan di UI FE:** Bisa ditampilkan sebagai *badge* peringatan atau *tooltip/accordion* ringkas di kartu perbandingan 3 skenario (Layar 3).

### D. Pengaturan Jumlah Tamu Kustom & 3 Fitur Baru Hasil Audit (Kontrak v1.1.0)
- **`PUT /api/rencana/:id/pesta`:** Pengguna bebas menentukan jumlah tamu kustom (`target_tamu`: 0–5000), `harga_per_tamu`, `kebutuhan_lain`, `kota_kab`, dan `batas_tunggu_bulan`. Opsi perbandingan 3 skenario di `POST /api/rencana/:id/skenario` otomatis menyesuaikan `target_tamu` pengguna (tidak *hardcode* 300 tamu), dan mengubah pengaturan ini otomatis menaikkan `versi` rencana.
- **`GET /api/rencana`:** Mengambil daftar rencana milik sesi tamu aktif (agar FE tetap bisa memulihkan sesi tanpa hanya mengandalkan `localStorage`).
- **`GET /api/rencana/:id/komparasi-dp`:** Mengembalikan tabel perbandingan *real-time* DP **10% vs 15% vs 20%** (atau kustom lewat `?daftar_dp_bp=1000,1500,2000`) beserta cicilan promo, pasca-promo, dan *stress test* bunga *floating* (+1%/+2%) — langsung menghidupkan tabel inti PRD Bagian 4.
- **`GET /api/rencana/:id/ringkasan-keluarga` (Fitur F13 PRD):** Mengembalikan objek ringkasan siap cetak/PDF untuk keluarga (pilihan skenario, biaya brosur vs biaya sebenarnya, kutipan vendor, dan tanda tangan kedua calon) yang **dijamin 0% `batas_rahasia`**.
- **`POST /api/rencana/:id/buka-versi-baru`:** Membuka kembali rencana berstatus `TERKUNCI` menjadi `DRAF` (`versi + 1`) bila pasangan ingin merevisi kesepakatan.
- **Keputusan `ubah` / `tolak` pada `POST /api/rencana/:id/persetujuan`:** Sekarang otomatis mengembalikan status rencana ke tahap revisi sebelumnya (`MENUNGGU_BATAS → DRAF`, `MENUNGGU_IZIN_KIRIM → MENYUSUN_PESAN`, `MENUNGGU_KUNCI → MEMERIKSA_BIAYA`).

### E. Indikator Mode Cadangan AI (`mode_cadangan`), Native Tool Calling, & Tautan Keluarga
- Setiap eksekusi di `GET /api/rencana/:id/riwayat-agen` kini menyertakan `sumber_pemicu: "tool_call_llm" | "orkestrator_deterministik"` agar UI dapat menonjolkan bahwa **Agnes AI (`agnes-3.0-flash`) / Gemini (`gemini-3.8-flash`)** benar-benar memanggil alat (*native function calling*) secara otonom.
- Jika kuota penyedia LLM sedang penuh saat masa penjurian (7–19 Januari), respons agen akan membawa flag `"mode_cadangan": true` supaya UI dapat menampilkan lencana kecil yang jujur (*"Mode Simulasi Cadangan Aktif"*), menjaga aplikasi tidak pernah *crash* di depan juri.
- `POST /api/rencana/:id/tautan-keluarga` & `POST /api/keluarga/masukan` (via kode tautan tanpa login) sudah aktif untuk mendemonstrasikan pihak keluarga memberi masukan tanpa bisa mengintip `batas_rahasia` pasangan.

---

## 4. Jadwal Serah-Terima Endpoint dari Backend ke Frontend

| Tanggal Target | Yang Siap Dipakai Frontend |
| --- | --- |
| **22–23 Des** | URL `GET /api/kesehatan`, proyek Supabase `sejalan-dev` (`SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY`), dan `GET /api/kontrak` (skema JSON). |
| **24–25 Des** | `POST /api/rencana` (termasuk `{ "contoh": true }` data Dina & Raka siap pakai), `GET /api/rencana/:id`, `PUT .../profil`, `PUT .../kpr`, `PUT .../masukan`, `POST .../skenario`, `GET /api/kpr/subsidi`, `GET /api/harga`. |
| **26–27 Des** | `POST .../pesan`, `POST /api/pesan/:id/kirim` (wajib header `Idempotency-Key`), `GET .../penawaran`, `POST .../penawaran-manual`. |
| **28–30 Des** | `POST .../agen/jalankan`, `GET .../riwayat-agen`, `POST .../persetujuan`, `POST .../kunci`, `POST .../atur-ulang`. |

---

## 5. Pertanyaan Singkat untuk Tim Frontend
1. Apakah port lokal Backend di `http://localhost:8787` aman untuk konfigurasi `.env.local` Next.js kalian?
2. Untuk berbagi tipe TypeScript/Zod, apakah kalian lebih suka menyalin file `src/kontrak/api.ts` setiap ada pembaruan, atau membaca dari `GET /api/kontrak`?
3. Apakah tim FE setuju menambahkan *drawer/panel* **"Aktivitas Agen AI"** dan tab **"Tempel Teks Penawaran Sendiri"** pada desain 5 layar?
