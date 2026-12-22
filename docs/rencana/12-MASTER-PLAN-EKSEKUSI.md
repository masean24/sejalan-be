# 12. Master Plan Eksekusi Backend & Agen AI (Tim 3 Orang)

Disusun: 21 Desember 2026 (hasil penyelarasan dengan Guidebook resmi Tech League 2026 GDGoC IPB).
Pemegang repo `sejalan-be`: **1 orang** (mencakup Backend, Agen AI, dan Dataset Sintetis/Open Data).
Dua anggota tim lainnya memegang: **Frontend** (`Next.js`) dan **Proposal / Poster / Video / Administrasi**.

---

## 1. Ringkasan Arsitektur yang Dikunci

| Komponen | Keputusan Final | Catatan Penting |
| --- | --- | --- |
| **Kerangka Server** | **Hono (TypeScript)** | Inti di `src/app.ts`. Sediakan 2 pintu masuk tipis: `api/index.ts` (Vercel) dan `src/server.ts` + `Dockerfile` (Lokal / Coolify). |
| **Hosting Utama** | **Vercel** (+ opsi **Coolify** untuk uji/cadangan) | Vercel menjamin tautan tetap hidup tanpa risiko lupa *renewal* VPS selama penilaian & voting (7–30 Januari 2027). Pasang Vercel Cron harian ke `GET /api/kesehatan` agar Supabase tidak *pause*. |
| **Basis Data & Auth** | **Supabase** (`Anonymous Sign-Ins` + RLS) | Hari ini cukup buat 1 proyek `sejalan-dev` (Singapura). Pada 1–3 Januari buat proyek ke-2 `sejalan-prod` dan dorong skema dari `supabase/migrations/`. |
| **Mesin Hitung** | Fungsi murni TypeScript di `src/hitung/` | Bilangan bulat rupiah (`number` aman sampai kuadriliun / `bigint` di DB) dan persen dalam basis poin (`700` = 7%). Tanpa AI, tanpa DB, termasuk delta dampak pesta ke bulan KPR & *stress test* bunga `+100 bp` / `+200 bp`. |
| **Agen AI & LLM** | **Agnes AI** (OpenAI-compatible) + **Google Gemini** (*failover*) | Eksekusi agen dijalankan **per langkah** berbasis status di tabel Supabase (`rencana.status`, `persetujuan`, `riwayat_agen`) + *circuit breaker* mode cadangan deterministik bila kedua kuota habis. |
| **Strategi Data** | **Data sintetis/dummy realistis** + **Open Data FLPP** | Sesuai Guidebook Hal. 13, 18, 20, 21. Harga vendor/rumah & 20 balasan vendor memakai data sintetis realistis Jabodetabek berlabel `contoh` / `simulasi: true` dengan nama usaha fiktif. Syarat KPR subsidi FLPP mengacu aturan resmi publik BP Tapera / KemenPKP. |

---

## 2. Peta Struktur Folder Target (`sejalan-be`)

Jangan membuat semuanya sekaligus. Bangun bertahap mengikuti jadwal fase di Bagian 3.

```text
sejalan-be/
├── api/
│   └── index.ts                 # Adapter Hono untuk Vercel
├── data/
│   ├── harga/harga.csv          # Dataset sintetis realistis 3 daerah Jabodetabek (status: contoh/perkiraan)
│   └── balasan-vendor/*.json    # 20 templat balasan vendor simulasi + kunci uji biaya_benar
├── docs/
│   ├── HANDOFF-FE.md            # Kontrak API & kesepakatan dengan tim Frontend
│   ├── KEPUTUSAN.md             # Log keputusan arsitektur
│   └── CATATAN-AI.md            # Log wajib deklarasi pemakaian AI
├── supabase/
│   └── migrations/              # Semua SQL: enum, tabel, fungsi kirim_pesan & kunci_rencana, trigger, RLS, grant
├── src/
│   ├── app.ts                   # Instance utama Hono, middleware CORS, auth, error handler standar
│   ├── server.ts                # Runner @hono/node-server untuk lokal & Coolify
│   ├── basisdata/
│   │   ├── klien.ts             # Klien Supabase per-token pengguna (RLS aktif) & klien secret (admin)
│   │   └── tipe.ts              # Hasil generate tipe dari Supabase CLI
│   ├── kontrak/
│   │   ├── umum.ts              # Bentuk respons { ok: true, data } / { ok: false, kode, pesan }
│   │   ├── api.ts               # Skema Zod semua request/response endpoint
│   │   └── alat.ts              # Skema Zod 9 alat agen AI
│   ├── hitung/
│   │   ├── pesta.ts             # Rumus biaya pesta, sisa dana, bulan menunggu, & delta dampak KPR
│   │   ├── kpr.ts               # Rumus anuitas promo, sisa pokok, pasca-promo, rasio, & stress test +1%/+2%
│   │   └── subsidi.ts           # Cek kelayakan awal KPR subsidi FLPP
│   ├── layanan/
│   │   ├── rencana.ts           # CRUD rencana, tampilanUntuk (saring batas_rahasia!), atur ulang demo
│   │   ├── skenario.ts          # Hitung & simpan 3 skenario perbandingan
│   │   ├── masukan.ts           # Simpan masukan per pihak, tautan keluarga (kode_hash), & cari benturan
│   │   ├── pesan.ts             # Simpan draf & panggil RPC SQL kirim_pesan (cek izin + idempoten)
│   │   ├── penawaran.ts         # Vendor simulasi, input teks penawaran bebas, & validasi kutipan simpanBiaya
│   │   ├── persetujuan.ts       # Catat setuju/ubah/tolak per versi & kunci rencana
│   │   └── pemakaian.ts         # Kuota harian per pengunjung tamu
│   ├── vendor-simulasi/
│   │   └── pemuat.ts            # Pemilihan balasan deterministik dari data/balasan-vendor/
│   ├── agen/
│   │   ├── penyedia-llm.ts      # Wrapper Agnes AI (OpenAI-compatible) -> failover Gemini -> circuit breaker
│   │   ├── pelacak.ts           # Pencatat sub-tugas & tool calling ke tabel riwayat_agen (disaring!)
│   │   └── pengatur.ts          # Orkestrator langkah agen sesuai rencana.status & batas 3x susun ulang
│   └── rute/
│       ├── kesehatan.ts         # GET /api/kesehatan (sekaligus query ringan ke DB untuk cegah pause)
│       ├── kontrak.ts           # GET /api/kontrak (JSON Schema untuk FE)
│       ├── rencana.ts           # Endpoint rencana, profil, kpr, masukan, skenario, atur-ulang
│       ├── penawaran.ts         # Endpoint pesan, kirim, penawaran simulasi & penawaran-manual
│       ├── persetujuan.ts       # Endpoint persetujuan & kunci
│       └── agen.ts              # POST /api/rencana/:id/agen/jalankan & GET /api/rencana/:id/riwayat-agen
└── tests/
    ├── hitung/                  # Lapis 1 (CI): H1-H9 + 21 kasus batas/tambahan (total 30 kasus)
    └── layanan/                 # Lapis 2 (DB dev): B1-B9 (izin kirim, idempoten, versi, RLS, anti-injection)
```

---

## 3. Jadwal Eksekusi Bertahap (21 Desember 2026 – 6 Januari 2027)

### Fase 1: Fondasi Server, Rumus Murni, & Handoff Awal FE (21–23 Desember)
**Target:** Repo jalan, rumus H1–H9 lulus 100%, `/api/kesehatan` sudah *live*, dan FE menerima `docs/HANDOFF-FE.md`.
1. **Koordinasi Tim (Malam ini / Besok pagi):**
   - Kirim `docs/HANDOFF-FE.md` ke teman FE agar sepakat soal alur login tamu Supabase (`signInAnonymously`), format respons `{ ok, data }`, dan 5 layar utama.
   - Minta teman Proposal/Ketua Tim menanyakan ke CP Software Development (Cetta Ananta Maulana) apakah pengumpulan wajib 1 link repo (monorepo) atau boleh 2 link, sekaligus cicil syarat pendaftaran (sebelum 4 Jan!).
2. **Inisialisasi Proyek TypeScript + Hono + Vitest:**
   - Pasang `hono`, `@hono/node-server`, `@hono/zod-validator`, `@supabase/supabase-js`, `zod`.
   - Pasang devDependencies: `typescript`, `tsx`, `vitest`, `supabase`, `@types/node`.
   - Buat middleware CORS ketat berdasarkan `ASAL_WEBSITE` dan pembungkus respons standar.
3. **Buat Proyek Supabase `sejalan-dev` (Singapura):**
   - Aktifkan *Anonymous Sign-Ins* di menu Authentication -> Providers.
   - Jalankan `npx supabase init` di lokal, lalu tulis **Migrasi 001** (`enum` + tabel `rencana`, `pihak`, `masukan`, `profil_dana`, `rencana_kpr`, `aturan_kpr`, `harga` beserta RLS & `grant`).
4. **Tulis Mesin Hitung Murni (`src/hitung/`):**
   - `pesta.ts`, `kpr.ts` (tambahkan output **delta bulan tunda** & **stress test bunga `+100 bp` dan `+200 bp`**), serta `subsidi.ts`.
   - Tulis pengujian Vitest untuk **H1–H9** lebih dulu, lalu lengkapi hingga **30 kasus uji** (6 kasus batas, 5 variasi tenor/promo KPR, 4 variasi subsidi, 6 skenario realistis).
5. **Deploy Awal ke Vercel (dan opsional uji Coolify):**
   - Rilis `GET /api/kesehatan` (yang membaca 1 baris `aturan_kpr`) dan berikan URL-nya ke teman FE.

### Fase 2: Dataset Sintetis, Endpoint Inti F1–F7, & Penyaringan Privasi (24–25 Desember)
**Target:** FE sudah bisa menyambungkan Layar 1 (Mode Demo), Layar 2 (Profil & Masukan), dan Layar 3 (3 Skenario & KPR).
1. **Siapkan Dataset Ringan namun Akurat:**
   - Cek cepat aturan resmi publik FLPP BP Tapera / KemenPKP terbaru untuk mengisi 3–5 baris tabel `aturan_kpr` (*open data*).
   - Susun `data/harga/harga.csv` berisi **dataset sintetis realistis** (`status = 'contoh'`) untuk 3 daerah prioritas (**Kab. Bogor, Kota Depok, Kota Bekasi**) dengan nama vendor fiktif.
2. **Bangun Fungsi `tampilanUntuk(rencana, pihakAktif)`:**
   - Pastikan `batas_rahasia` milik pihak lain **benar-benar dihapus dari objek JSON** sebelum dikirim ke API maupun ke prompt LLM.
3. **Buka Endpoint F1–F7 + Mode Contoh Demo (`POST /api/rencana` dengan `{ contoh: true }`):**
   - Sekali panggil `{ contoh: true }`, otomatis membuat rencana Dina & Raka lengkap dengan angka dasar demo PRD agar FE langsung bisa menguji tampilan tanpa mengetik ulang form berulang kali.

### Fase 3: Persetujuan Database, Vendor Simulasi, & Penawaran Manual (26–27 Desember)
**Target:** Gerbang *Human-in-the-Loop* di level SQL berjalan dan siap diuji perilaku B1, B2, B3.
1. **Migrasi 002:**
   - Tabel `vendor`, `pesan_vendor`, `penawaran`, `biaya`, `persetujuan`, `riwayat_agen`, `pemakaian`.
   - Fungsi SQL atomik `kirim_pesan(p_pesan_id, p_kunci_idempoten)` (tolak jika belum ada persetujuan `calon_a` DAN `calon_b` pada `versi` rencana saat ini) dan `kunci_rencana(p_rencana_id, p_versi)`.
   - Trigger kenaikan `rencana.versi` saat data pokok berubah dan trigger validasi perpindahan `status_rencana`.
2. **20 Templat Balasan Vendor Simulasi (`data/balasan-vendor/*.json`):**
   - Buat 20 variasi teks sintetis sesuai komposisi di `07-VENDOR-SIMULASI.md` (termasuk 2 balasan jebakan *prompt injection* untuk Uji B5 dan 3 balasan biaya "menyesuaikan" tanpa angka untuk Uji B7).
3. **Endpoint Penawaran Simulasi & Penawaran Manual (`POST /api/rencana/:id/penawaran-manual`):**
   - Memungkinkan juri saat *smoke test* / *live demo* menempel teks chat/brosur vendor bebas mereka sendiri untuk dibedah agen!

### Fase 4: Agen AI Otonom (Agnes AI + Gemini) & Panel Jejak Agen (28–30 Desember)
**Target:** Seluruh syarat teknis tema *Agentic Era* (Hal. 7 Guidebook) menyala dan terlihat jelas di layar FE.
1. **Wrapper Dual-Provider (`src/agen/penyedia-llm.ts`):**
   - Panggil `MODEL_UTAMA` (Agnes AI via endpoint OpenAI-compatible dengan *tool calling* skema Zod `src/kontrak/alat.ts`).
   - Jika *timeout* / HTTP 429 / 5xx, otomatis *failover* ke `MODEL_CADANGAN` (Google Gemini).
   - Jika keduanya habis kuota (khususnya menjaga masa penilaian 7–19 Januari), aktifkan *circuit breaker* respons deterministik berlabel `"mode_cadangan": true` untuk skenario demo.
2. **Alur Kerja Otonom & Dekomposisi Sub-Tugas (`src/agen/pengatur.ts`):**
   - Agen memecah tujuan tinggi pengguna menjadi tahapan eksplisit (misal: `[1] Audit kelayakan dana & KPR -> [2] Cek benturan syarat pasangan -> [3] Susun draf vendor -> [BERHENTI: Menunggu persetujuan manusia]`).
   - Setelah penawaran masuk (simulasi atau manual), agen mengekstrak rincian biaya + kalimat kutipan asal, lalu memanggil `simpan_biaya` (layanan wajib menolak jika `kutipan` tidak ditemukan secara *substring* di `isi_asli`, mencegah halusinasi!).
   - Jika biaya baru melanggar batas tunggu KPR, agen melakukan **susun ulang otomatis** (maksimal 3 kali, lalu berhenti).
3. **Endpoint Visibilitas Agen (`GET /api/rencana/:id/riwayat-agen`):**
   - Mengembalikan daftar langkah sub-tugas, nama tool yang dipanggil, ringkasan input/output (tanpa `batas_rahasia`), durasi `ms`, dan status gerbang HITL untuk ditampilkan FE di layar & Video Demo!

### Fase 5: Pengamanan Demo, Tautan Keluarga, & Uji Menyeluruh (31 Desember – 1 Januari)
**Target:** Semua fitur P0 + penguat selesai dan **FITUR DIBEKUKAN 1 Januari malam**.
1. **Batas Pemakaian Harian (`pemakaian`) & Uji RLS Antar-Pengunjung (Uji B6 & B9).**
2. **Endpoint Tautan Keluarga Sekali Pakai (`kode_hash`):**
   - Pasang jika semua uji B1–B9 sudah hijau; jika waktu mepet, cukup pakai pemilih peran (`Dina` / `Raka` / `Keluarga`) di sesi demo yang tetap melewati filter ketat `tampilanUntuk`.
3. **Pasang Penjadwal Harian (`/api/kesehatan`) & Naikkan Rate Limit Anonymous Auth di Dasbor Supabase** (antisipasi Wi-Fi bersama saat penilaian/voting).

### Fase 6: Pemolesan, Monorepo (Bila Wajib), & Pembekuan Rilis (2–6 Januari)
- **2–4 Januari:** Buat proyek Supabase ke-2 (`sejalan-prod`), jalankan `supabase db push --dry-run` lalu `push`. Hanya perbaikan bug (migrasi hanya boleh menambah). Pastikan **pendaftaran tim tuntas sebelum 4 Januari 2027**!
- **4–5 Januari:** Jika panitia mewajibkan 1 URL repositori, gabungkan FE dan BE ke satu monorepo publik (`apps/web` + `apps/api`) dengan **README 9 bagian wajib** (Guidebook Hal. 17). Bekukan kode **`v1.0.0` pada 5 Januari pukul 12.00 WIB**.
- **5–6 Januari:** Jalankan 10x uji alur ujung-ke-ujung di URL produksi, rekam Video Demonstrasi *one-take* (90 detik – 3 menit, wajib memperlihatkan *tool calling* nyata & *approval gate* manusia!), dan **unggah semua berkas ke Dashboard Peserta sebelum 6 Januari pukul 18.00 WIB** (batas mutlak sistem 23.59 WIB).

---

## 4. Daftar Periksa Anti-Diskualifikasi & Pendongkrak Nilai Juri

- [ ] **Satu baris pun kode tidak diubah setelah 6 Januari 2027 pukul 23.59 WIB** (Hal. 8 & 21).
- [ ] **Aplikasi dapat diakses langsung tanpa login** melalui QR Code Poster hingga minimal **19 Januari 2027** (Hal. 9 & 21).
- [ ] **Seluruh data adalah sintetis/dummy atau open data berlisensi/bersumber jelas**, tanpa nama vendor/pribadi orang lain sungguhan (Hal. 12, 13, 20).
- [ ] **README.md memiliki lengkap 9 bagian wajib** sesuai Hal. 17.
- [ ] **Setiap pemakaian alat bantu AI tercatat di `docs/CATATAN-AI.md`** dan dideklarasikan di Surat Pernyataan Orisinalitas serta Pitch Deck Final (Hal. 12, 20, 21, 25).
- [ ] **Kamu memahami setiap baris rumus `src/hitung/`, SQL `kirim_pesan`/RLS, dan loop agen `src/agen/`** untuk meraih nilai penuh pada bobot 25% Tanya Jawab Teknis di Final (Hal. 24).
