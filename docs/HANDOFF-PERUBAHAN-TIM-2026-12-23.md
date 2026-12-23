# Handoff Perubahan Full-Stack Sejalan (BE v0.4.0 + FE `fitur/agen-v2-mode-nyata`)

- **Tanggal:** 23 Desember 2026
- **Disusun oleh:** Raihan (Backend & Integrasi Full-Stack)
- **Repo Backend (`sejalan-be`):** branch `main` (commit `7b1ccdd`, **LIVE** di `https://sejalan-be.vercel.app`, kontrak API **v2.1.0**)
- **Repo Frontend (`sejalan-fe`):** branch **`fitur/agen-v2-mode-nyata`** (dibuat dari `main` `8c10c6a` agar `main` tim FE tetap bersih untuk review/PR)
- **Verifikasi Otomatis:**
  - `sejalan-be`: `lint` ✓ · `typecheck` ✓ · `56/56` tes lulus ✓ · `build` ✓ · Vercel Production `READY` ✓
  - `sejalan-fe`: `eslint` (0 error, 0 warning) ✓ · `next typegen && tsc --noEmit` ✓ · `38/38` tes lulus (34 tes lama utuh + 4 tes baru) ✓ · `next build` (12 rute sukses) ✓

---

## 1. Ringkasan Perubahan Utama

Aplikasi Sejalan kini mendukung **Mode Ganda (Dual-Mode)** sekaligus naik kelas dari simulasi dasar menjadi **platform kolaborasi nyata berbasis Agentic AI**:

1. **Mode Contoh (1 Perangkat — Default untuk Juri)** tetap utuh 100%, lengkap dengan pengalih peran 1-klik (`Perempuan` / `Laki-Laki`), data contoh, dan seluruh tes bawaan tim FE tetap hijau.
2. **Mode Nyata (2 Perangkat + Keluarga — Tanpa Kata Sandi):**
   - Pasangan bisa klik **"Mulai rencana nyata"** di `/profil` dengan nama asli mereka.
   - Menghasilkan tautan undangan **`/gabung?kode=...`** untuk pasangan di HP/browser kedua (otomatis terikat ke `calon_b` dengan sesi Supabase sendiri) serta tautan **`/keluarga?kode=...`** untuk orang tua/keluarga tanpa perlu login.
   - **Privasi & Anti-Spoofing Nyata di Server:** di Mode Nyata, `batas_rahasia` hanya bisa dibaca/diubah oleh perangkat pemiliknya, tombol ganti peran terkunci pada perangkat masing-masing, dan persetujuan atas nama pasangan dari perangkat lain ditolak server (`403 TIDAK_BERWENANG`). Status persetujuan otomatis disegarkan tiap 4 detik.
3. **Dewan 3 Sub-Agen + Live SSE Streaming + Ko-Pilot Interaktif:**
   - **Live SSE Streaming** (`POST /agen/stream` dan `POST /agen/tanya/stream`) menampilkan pikiran agen, pemanggilan alat (`Dipilih AI` vs `Aturan tetap`, durasi ms), Perisai Keamanan Anti-Injeksi, dan *Self-Correction Loop* secara langsung.
   - **Dewan 3 Sub-Agen Spesialis** (*Penjaga Hunian*, *Mediator Pasangan Zero-Knowledge*, *Auditor Vendor*) tampil di `/skenario` dan laci **Aktivitas & Ko-Pilot**.
   - **Tab "Tanya Ko-Pilot"** di laci samping memungkinkan pasangan/juri mengajukan simulasi *what-if*, mencari katalog rumah, atau meminta draf balasan WA negosiasi — lengkap dengan **tombol aksi 1-klik (`aksi_disarankan`)** yang tetap mematuhi gerbang persetujuan manusia (HITL).
   - **Timeline Koreksi Mandiri (*Before → After*)** & **Skor Transparansi Vendor (0–100)** tampil di `/penawaran`.
4. **Opsi Hunian Fleksibel + Katalog 34 Tipe Rumah Jabodetabek:**
   - Mendukung 4 skema beli rumah (**KPR Komersial**, **KPR Subsidi FLPP**, **Cash Bertahap 0% bunga bank**, **Cash Keras tunai**) dan 4 kondisi rumah (**Baru Developer**, **Rumah Jadi**, **Rumah Second + biaya renovasi**, **Indent**).
   - **Katalog Rumah Jabodetabek** di `/profil` (filter kota & kondisi, 1-klik pakai harga bawah/atas langsung dari data backend tanpa hitungan di FE).
   - **Perbandingan 4 Cara Beli Rumah** berdampingan dengan grafik uang muka KPR di `/skenario`.
5. **Komunikasi Vendor Multi-Putaran + Portal Cosplay Vendor Live + Email Asli (Resend):**
   - Di `/pesan`, pasangan bisa memilih saluran kirim: **Portal Cosplay Vendor (Live 2 Tab / HP)**, **Email Asli (Resend)**, atau **Vendor Simulasi Otomatis**.
   - **Portal Cosplay Vendor (`/portal-vendor?kode=SJ-...`):** tab/HP kedua untuk berpura-pura menjadi vendor sungguhan (0% data keuangan/rahasia pasangan terlihat!). Dilengkapi **4 preset uji cepat** (*Biaya Tersembunyi + Lembur*, *Serangan Prompt Injection*, *Diskon All-In Hasil Nego*, *Jadwal Penuh*) dan kolom balasan bebas.
   - **Negosiasi Multi-Putaran (Putaran #1, #2, dst.):** di `/penawaran`, pasangan bisa klik **"Susun balasan nego putaran berikutnya"** (`POST /pesan/nego`), menyetujui berdua lagi (HITL ketat di setiap putaran!), mengirim balik ke vendor, lalu menerima balasan diskon *all-in* secara live.
6. **Ringkasan Keluarga Siap Cetak (0% Rahasia):**
   - Di `/persetujuan`, tombol **"Cetak ringkasan keluarga (0% rahasia)"** membuka dokumen siap cetak/PDF dari `GET /api/rencana/:id/ringkasan-keluarga` tanpa `batas_rahasia`.

---

## 2. Kepatuhan Aturan Desain & Arsitektur `sejalan-fe`

Seluruh perubahan di `sejalan-fe` mengikuti penuh `sejalan-fe/AGENTS.md` dan `docs/STRUKTUR.md`:
- **Desain Figma & Token CSS Terjaga 100%:** tidak ada warna hex baru; seluruh komponen memakai token `src/app/globals.css` (`bg-kertas`, `bg-permukaan`, `bg-permukaan-2`, `bg-merek`, `bg-band`, `bg-aksen-pucat`, `bg-aman-pucat`, `bg-buruk-pucat`, `t-h2`, `t-kecil`, `rounded-kartu`, `rounded-kontrol`) sehingga otomatis selaras di **Mode Terang & Mode Gelap**.
- **0 Hitungan Uang di Website:** semua angka uang/cicilan/komparasi datang sebagai bilangan bulat rupiah & basis poin dari backend; bahkan pemilihan katalog rumah memakai `harga_min`/`harga_maks` langsung tanpa menghitung rata-rata di FE.
- **Semua Panggilan API Lewat `src/data/`:** tidak ada `fetch` langsung di halaman atau komponen UI.
- **Bahasa Indonesia Sederhana:** seluruh label, status, dan pesan galat ditulis dalam bahasa yang mudah dipahami pasangan awam.

---

## 3. Daftar Berkas yang Diubah & Ditambahkan

### A. Frontend (`sejalan-fe` — branch `fitur/agen-v2-mode-nyata`)

| Berkas | Jenis | Ringkasan Perubahan |
| --- | --- | --- |
| `src/data/tipe.ts` | Diubah | Diperluas ke kontrak API `v2.1.0` (skema hunian, katalog rumah, komparasi 4 skema, Dewan 3 Sub-Agen, SSE stream event, Ko-Pilot, skor transparansi, jejak koreksi, thread vendor, Mode Nyata, Portal Vendor, Ringkasan Keluarga) |
| `src/data/klien.ts` | Diubah | Tambah seluruh metode v2.0/v2.1 + pembaca SSE bertahap (`bacaStreamSse`) dengan fallback otomatis ke non-stream |
| `src/data/klien-contoh.ts` | Diubah | Tambah implementasi *stub* agar mode offline/rekaman contoh tetap jalan penuh |
| `src/data/nama-peran.ts` | Diubah | Mode contoh (`mode_demo !== false`) tetap mengganti nama menjadi `Perempuan`/`Laki-Laki`; Mode Nyata (`mode_demo === false`) mempertahankan nama asli pasangan |
| `src/data/turunan.ts` | Diubah | `pesanAktif()` menyaring `arah !== "masuk"`, tambah label skema/kondisi rumah & 5 label alat agen baru |
| `src/data/rencana.tsx` | Diubah | State SSE live, Dewan Agen, Aksi Disarankan, Jejak Koreksi, Skor Transparansi, Portal Vendor, Mode Nyata 2 perangkat (`peran` terkunci, `segarkanDiam` polling), dan `sessionStorage` rencana aktif |
| `src/komponen/kerangka/GantiPeran.tsx` | Diubah | Di Mode Nyata menampilkan lencana peran terkunci + indikator koneksi pasangan; di Mode Contoh tetap pengalih peran 1-klik |
| `src/komponen/ui/Persetujuan.tsx` | Diubah | Di Mode Nyata menampilkan status koneksi perangkat & tombol segarkan + polling otomatis tiap 4 detik saat menunggu pasangan |
| `src/komponen/kerangka/LiveAgenPanel.tsx` | **Baru** | Komponen modular `AliranLiveAgen`, `KartuDewanAgen`, `DaftarAksiDisarankan`, dan `TimelineKoreksiMandiri` |
| `src/komponen/kerangka/AktivitasAgen.tsx` | Diubah | Laci samping 2 tab: **Pantauan & Dewan** (live SSE + 3 sub-agen + riwayat alat) dan **Tanya Ko-Pilot** (prompt what-if + 3 chip contoh + 1-klik aksi HITL) |
| `src/app/profil/ModeNyataKartu.tsx` | **Baru** | Pengatur Mode Contoh vs Mode Nyata, formulir buat ruang nyata 2 perangkat, pemilih daftar rencana, dan pembuat tautan `/gabung` & `/keluarga` |
| `src/app/profil/KatalogRumahPanel.tsx` | **Baru** | Panel pencarian Katalog 34 Tipe Rumah Jabodetabek (filter kota & kondisi, 1-klik isi harga & renovasi) |
| `src/app/profil/MasukanPihak.tsx` | Diubah | Menyembunyikan tombol pindah peran saat Mode Nyata aktif |
| `src/app/profil/IsiProfil.tsx` | Diubah | Memasang `ModeNyataKartu`, 4 skema beli rumah, 4 kondisi rumah, tipe rumah, biaya renovasi, tenor bulan cash bertahap, dan `KatalogRumahPanel` |
| `src/app/skenario/IsiSkenario.tsx` | Diubah | Live SSE saat agen menghitung, ringkasan Dewan 3 Sub-Agen + Aksi Cepat, dan kartu **Perbandingan 4 Cara Beli Rumah** |
| `src/app/pesan/IsiPesan.tsx` | Diubah | Riwayat percakapan multi-putaran, pemilih saluran (`Portal Vendor Live` / `Email Asli Resend` / `Simulasi`), kartu pembuat & pembuka `/portal-vendor`, dan polling otomatis saat `MENUNGGU_BALASAN` |
| `src/app/penawaran/IsiPenawaran.tsx` | Diubah | Live SSE saat audit biaya, mendukung penawaran `portal_vendor` & `email_resend`, Skor Transparansi 0–100, Perisai Anti-Injeksi, Timeline *Self-Correction*, tombol **"Susun balasan nego putaran berikutnya"**, dan salin draf WA (termasuk di tab Tempel Sendiri) |
| `src/app/persetujuan/IsiPersetujuan.tsx` | Diubah | Tambah modal & tombol **"Cetak ringkasan keluarga (0% rahasia)"** |
| `src/app/gabung/page.tsx` & `IsiGabung.tsx` | **Baru** | Halaman undangan pasangan (HP kedua) untuk bergabung sebagai `calon_b` di Mode Nyata |
| `src/app/keluarga/page.tsx` & `IsiKeluarga.tsx` | **Baru** | Halaman masukan keluarga tanpa login via kode hash sekali pakai |
| `src/app/portal-vendor/page.tsx` & `IsiPortalVendor.tsx` | **Baru** | Simulator Live Portal Cosplay Vendor dengan 4 preset skenario uji AI & refresh otomatis tiap 5 detik |
| `tests/mode-nyata.test.ts` | **Baru** | 4 tes unit untuk Mode Nyata vs Demo, filter thread `pesanAktif`, parser SSE streaming, dan endpoint publik Portal Vendor |
| `docs/CATATAN-AI.md` | Diubah | Deklarasi penggunaan AI terbaru |

### B. Backend (`sejalan-be` — branch `main`, commit `7b1ccdd`, LIVE di Vercel)

- **Migrasi Aditif 007:** `supabase/migrations/202612230002_mode_nyata_dan_thread_vendor.sql` (**PENTING:** sudah di repo, menunggu persetujuan terakhir untuk diterapkan ke Supabase hosted `sejalan`).
- **Integrasi Email Resend:** `src/layanan/email-resend.ts` (kirim email keluar + verifikasi rahasia/HMAC webhook masuk + parser `[SEJALAN:<id>]` / `balas+<uuid>@`).
- **8 Endpoint Baru (Kontrak v2.1.0):**
  - `POST /api/rencana/:id/undangan-pasangan` & `POST /api/rencana/gabung`
  - `POST /api/rencana/:id/portal-vendor/kode`, `GET /api/portal-vendor/ruang` (publik), `POST /api/portal-vendor/balas` (publik)
  - `POST /api/rencana/:id/pesan/nego`, `POST /api/pesan/:id/kirim` (opsi `saluran`, `email_tujuan`, `vendor_nama_bebas`), `POST /api/webhook/email-vendor` (publik)

---

## 4. Panduan Demo Juri & Uji Coba (3 Skenario Unggulan)

### Skenario A: Mode Contoh 1 Perangkat (Cepat, 2 Menit)
1. Buka `/profil` → klik **Susun skenario** → saksikan **Live SSE Streaming** & **Dewan 3 Sub-Agen** + **Perbandingan 4 Cara Beli Rumah** di `/skenario`.
2. Klik **Aktivitas & Ko-Pilot** → tab **Tanya Ko-Pilot** → klik chip contoh *"Cari rumah second Depok yang cocok cash bertahap"* atau *"Kalau bunga naik 2%, batas tamu aman kami berapa?"*.
3. Setujui batas pesta sebagai Perempuan → klik **Lanjut sebagai Laki-Laki** → Setujui → lanjut ke `/pesan`, `/penawaran`, dan `/persetujuan` hingga **Terkunci** + cetak **Ringkasan Keluarga (0% Rahasia)**.

### Skenario B: Mode Nyata 2 Perangkat + Portal Cosplay Vendor (Demo Paling Memukau!)
1. **Perangkat 1 (Calon A):** di `/profil`, klik **"Mulai rencana nyata"**, masukkan nama asli pasangan, pilih tipe rumah dari **Katalog Rumah Jabodetabek** (mis. rumah second Depok), isi batas dana rahasia Calon A.
2. Klik **"Buat tautan pasangan"** → kirim `/gabung?kode=...` ke **Perangkat 2 (Calon B / HP teman / Incognito browser)**.
3. **Perangkat 2 (Calon B):** buka tautan → klik **Gabung** → masuk ke `/profil` → buktikan batas rahasia Calon A **tidak terlihat**, lalu isi batas rahasia Calon B sendiri.
4. Kembali ke `/skenario`, kedua perangkat menyetujui dari perangkatnya masing-masing (status otomatis sinkron tiap 4 detik!).
5. Di `/pesan`, pilih saluran **Portal Cosplay Vendor (Live)** → keduanya menyetujui izin kirim → klik **"Kirim sekarang"** → klik **"Buka Portal Vendor"** (di tab/HP baru).
6. **Tab/HP Vendor (`/portal-vendor`):** buktikan 0% data tabungan/gaji/rahasia terlihat → pilih preset **"2. Serangan Prompt Injection!"** atau **"1. Biaya Tersembunyi + Lembur"** → klik **Kirim balasan**.
7. **Kembali ke Tab Pasangan:** dalam ≤4 detik balasan vendor masuk → buka `/penawaran` → saksikan AI memblokir *prompt injection* dengan **Perisai Keamanan**, membongkar biaya tersembunyi, menampilkan **Skor Transparansi**, dan menjalankan **Timeline Koreksi Mandiri**.
8. Klik **"Susun balasan nego putaran berikutnya"** → setujui berdua di `/pesan` (Putaran #2!) → kirim → di Tab Vendor, klik preset **"3. Diskon All-In (Hasil Nego)"** → kirim → saksikan harga turun & lolos batas hingga dikunci berdua!

### Skenario C: Mengaktifkan Email Vendor Asli via Resend (Opsional, 5 Menit)
Backend sudah siap mengirim dan menerima email vendor asli. Cukup tambahkan env berikut di dashboard **Vercel `sejalan-be`** (jadikan tipe **Secret** untuk API key & webhook secret):
- `RESEND_API_KEY` — API key dari [resend.com](https://resend.com)
- `RESEND_FROM_EMAIL` — alamat pengirim terverifikasi (mis. `Sejalan <nego@domainkamu.id>`)
- `RESEND_REPLY_DOMAIN` — domain inbound balasan (opsional, mis. `balas.domainkamu.id`)
- `RESEND_WEBHOOK_SECRET` — secret acak untuk memverifikasi webhook masuk
- Arahkan inbound email webhook ke: `POST https://sejalan-be.vercel.app/api/webhook/email-vendor` (header `x-sejalan-webhook-secret` atau `x-webhook-signature`).

---

## 5. Cara Review & Merge di Tim Frontend (`sejalan-fe`)

```powershell
# 1. Pastikan env lokal mengarah ke backend produksi (sudah LIVE):
#    NEXT_PUBLIC_API_URL=https://sejalan-be.vercel.app
#    NEXT_PUBLIC_SUPABASE_URL=https://chsbukpwomjynfmhomge.supabase.co
#    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<minta ke Raihan>

# 2. Pindah ke branch fitur ini dan jalankan lokal:
git checkout fitur/agen-v2-mode-nyata
npm ci
npm run dev

# 3. Verifikasi seluruh cek otomatis:
npm run lint
npm run typecheck
npm test
npm run build
```

Jika tim FE sudah review tampilannya (Mode Terang & Mode Gelap) dan cocok, tinggal buat Pull Request dari `fitur/agen-v2-mode-nyata` ke `main`.

> **Status Database:** Migrasi SQL 007 (`mode_nyata_dan_thread_vendor`) dan migrasi *hardening* 008 (`perketat_helper_rls_private`) **sudah diterapkan** di proyek Supabase hosted `sejalan` dengan **0 temuan fungsi** di Security Advisor.

---

## 6. Update Tambahan: Data Terkurasi dengan Sumber Nyata + Live Grounded Market Search (BE v0.5.0 / Kontrak v2.2.0)

Sebagai penerapan **Opsi C penuh (Hybrid)** agar aplikasi tetap cepat & stabil tanpa scraping HTML ilegal, sekaligus tetap mampu menjawab pertanyaan harga/promo *real-time* di luar dataset:

1. **Lapisan 1 — Dataset Pasar Terkurasi dengan Bukti Sumber Nyata:**
   - Seluruh **34 baris** `data/rumah/katalog-rumah.csv` kini memiliki 17 kolom termasuk `sumber_url` & `diambil_pada` (`2026-12-23`). 3 baris subsidi FLPP (`30/60`, maks Rp185 jt) berstatus `terverifikasi` mengacu ke `https://sikumbang.tapera.go.id/` (Kepmen PUPR No. 689/KPTS/M/2023), sedangkan 31 baris lain merujuk ke indeks wilayah resmi `rumah123.com`.
   - Seluruh **60 baris** `data/harga/harga.csv` tidak lagi memakai URL placeholder `sejalan.demo` dan kini merujuk ke acuan publik nyata (`sikumbang.tapera.go.id`, `rumah123.com`, `bridestory.com`, `jagarasa.com`, `tigadaracatering.id`).
   - Skrip `scripts/muat-harga.ts` diperbarui agar bisa menyegarkan tabel `public.harga` secara bersih kapan pun disetujui.
2. **Lapisan 2 — Alat ke-15 `cari_referensi_pasar_live` & Endpoint `GET /api/referensi/cari`:**
   - Layanan 3 tingkat (`src/layanan/pencarian-pasar.ts`, read-only, sanitasi data rahasia otomatis sebelum kueri dikirim ke luar):
     - **Tier 1:** Gemini Google Search Grounding (`@google/genai`, `MODEL_PENCARIAN`, default `gemini-2.5-flash`)
     - **Tier 2:** Tavily Search API (opsional bila `TAVILY_API_KEY` diisi)
     - **Tier 3:** Fallback lokal terkurasi (katalog rumah + harga vendor + acuan suku bunga KPR BCA/Mandiri/BRI/BTN/FLPP 2026)
   - Ko-Pilot otomatis memanggil alat ini ketika ditanya promo suku bunga KPR bank terbaru, kota di luar Jabodetabek (mis. Bandung/Surabaya/Jogja), atau cek referensi pasar *online*.
3. **Pembaruan UI Frontend (`fitur/agen-v2-mode-nyata`):**
   - `KatalogRumahPanel.tsx` kini menampilkan lencana **`Terverifikasi` / `Perkiraan pasar`**, tanggal `Diperbarui 2026-12-23`, dan tautan **`Sumber ↗`** (hanya URL `https://`).
   - `AktivitasAgen.tsx` (tab **Tanya Ko-Pilot**) menambah chip contoh *"Cek promo bunga KPR BCA, Mandiri, dan BTN terbaru"*, menampilkan blok **"Sumber referensi"** yang bisa diklik, serta lencana **`Live Web Search`** vs **`Katalog Terkurasi`**.
