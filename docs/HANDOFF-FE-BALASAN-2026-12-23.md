# Balasan Handoff Backend ke Frontend (`sejalan-be` → `sejalan-fe`)

- **Tanggal:** 23 Desember 2026
- **Menjawab:** Audit FE `Handoff Frontend ke Backend (23 Desember 2026)` terhadap `sejalan-be` `32da308`
- **Status Backend:** **LIVE & TERVERIFIKASI** (`https://sejalan-be.vercel.app`, versi aplikasi `0.5.0`, kontrak API `2.2.0`)
- **CI Backend:** `lint` ✓ · `typecheck` ✓ · **`66/66` tes lulus (7 berkas)** ✓ · `build` ✓
- **Supabase Hosted `sejalan`:** Migrasi `001`–`008` aktif (0 temuan fungsi Security Advisor) + **60 baris `public.harga`** sudah diperbarui dengan `sumber_url` nyata (**58 `perkiraan` + 2 `terverifikasi`**, **0 baris `sejalan.demo`**)

---

## 1. Status Penyelesaian 4 Poin Audit Tim FE

### 1. Pajak Berpersen & Harga Paket Per Tamu Salah Saat AI Mengisi Angka Sendiri — **SELESAI**
- **Berkas:** `src/layanan/ekstraktor-biaya.ts` (`hitungUlangNominalSatuanDanPersen` & `deteksiJenisBiaya`) dan `src/agen/penyedia-llm.ts`.
- **Perbaikan:**
  - **Tahap 1 (per-tamu):** Selalu mem-parse angka satuan langsung dari `kutipan` (`parseNominalDalamFrasa`) dan mengalikannya dengan `jumlahTamu`, sehingga angka perkalian salah dari AI (mis. `Rp75.000.000`) selalu dikoreksi menjadi `Rp60.000.000`.
  - **Tahap 2 (pajak/layanan berpersen):** Selalu menghitung ulang `hitungPersenBasisPoin(basisKatering, persen * 100)` tanpa syarat `nilai === null || nilai <= 100`, sehingga pajak `Rp11.250.000` selalu dikoreksi menjadi `Rp9.000.000`.
  - **Tahap 3 (pajak terlewat AI):** Menerima `isiAsli` sebagai argumen ke-3; jika AI melewatkan butir pajak/layanan berpersen yang tertulis di `isiAsli`, backend melengkapinya dari ekstraktor deterministik lalu mendeduplikasi (`buangBiayaGanda`).
  - Memperbaiki urutan regex `deteksiJenisBiaya` agar `"pajak 15% dari total katering"` selalu berjenis `layanan_pajak` (bukan `katering`).
- **Bukti Tes:** `tests/layanan/jenis-biaya-llm.test.ts` — ke-3 kasus di tabel audit (pajak `11.250.000`, pajak hilang, paket `75.000.000`) seluruhnya menghasilkan `[['katering', 60_000_000], ['layanan_pajak', 9_000_000]]`.

### 2. Agen Menyebut "Aman" Padahal Cicilan Melewati Batas — **SELESAI**
- **Berkas:** `src/hitung/hunian.ts` (`cariSolusiKompromi`).
- **Perbaikan:**
  - Jika `evalSaatIni.lewatBatasRasio === true`, `jalur_tamu_optimal.ringkasan` **tidak lagi memakai kata "aman"**. Ringkasan menjelaskan bahwa cicilan hunian melewati batas gaji, mengurangi jumlah tamu tidak menurunkan cicilan, dan mengarahkan pasangan menyesuaikan **harga rumah, uang muka, atau tenor/skema pembelian rumah**.
  - Saat `!lewatBatasRasio`, kalimat juga tidak lagi menyebut "maksimal" karena pencarian berhenti di `targetTamuSaatIni`.
- **Bukti Tes:** `tests/layanan/agen-v2-dan-hunian.test.ts` — skenario `cash_bertahap` 36 bulan (cicilan Rp11.111.112 / gaji Rp13.500.000) menghasilkan `lewat_batas_rasio: true`, ringkasan **tidak** mengandung `"aman"`, dan menyebut harga rumah/uang muka/tenor.

### 3. `kpr.sisaPinjamanSetelahPromo` Berisi Pinjaman Awal — **SELESAI**
- **Berkas:** `src/hitung/hunian.ts` (`HasilHitungHunian.sisaPinjamanSetelahPromo`) dan `src/layanan/inti.ts` (`hitungSkenario`).
- **Perbaikan:** Mengekspos `hasilKpr.sisaPinjamanSetelahPromo` langsung dari `hitungKpr()` (`0` untuk `cash_keras`/`cash_bertahap`, dan nilai amortisasi asli untuk KPR).
- **Bukti Tes:** `POST /api/rencana/:id/skenario` pada rencana contoh mengembalikan `pinjaman: 400_000_000` dan `sisaPinjamanSetelahPromo: 369_339_177`.

### 4. Nama Demo & Format Teks Jawaban Agen — **SELESAI**
- **Berkas:** `src/layanan/inti.ts` (`dataContohDemoPrd`), `src/kontrak/api.ts` (default `buatRencanaSchema`), `src/agen/pengatur.ts` (`bersihkanFormatTeksPonsel` & prompt `tanyaKopilot`), `src/agen/penyedia-llm.ts`, dan `src/layanan/pencarian-pasar.ts`.
- **Perbaikan:**
  - Nama default demo diubah menjadi **`Perempuan`** (`calon_a`) dan **`Laki-Laki`** (`calon_b`) — Mode Nyata (`mode_demo: false`) tetap memakai nama asli yang dimasukkan pasangan.
  - Prompt Ko-Pilot, ringkasan langkah, dan Grounded Search wajib memakai teks biasa yang pendek (tanpa heading `#`, tabel `|---|`, bold `**`, dan emoji), ditambah sanitasi akhir `bersihkanFormatTeksPonsel()`.

---

## 2. Pembaruan Tambahan di Backend & Basis Data

- **Dataset `public.harga` Supabase Hosted (60 baris):** sudah disegarkan lewat `npm run muat-harga` dengan `sumber_url` nyata (`sikumbang.tapera.go.id` untuk 2 baris FLPP `terverifikasi`, serta `rumah123.com`, `bridestory.com`, `jagarasa.com`, `tigadaracatering.id` untuk 58 baris `perkiraan`). **0 baris `sejalan.demo`.**
- **Katalog Rumah Jabodetabek (34 baris, 17 kolom):** `GET /api/rumah/katalog` menyertakan `sumber_url`, `diambil_pada`, dan `status`.
- **Alat ke-15 `cari_referensi_pasar_live` & Endpoint Publik `GET /api/referensi/cari`:** pencarian 3 tingkat *read-only* (Gemini Google Search Grounding → Tavily Search opsional → fallback katalog & acuan suku bunga KPR 2026 BCA/Mandiri/BRI/BTN/FLPP).
- **AI Vendor Simulator Persona (Negosiasi *Agent-to-Agent* di saluran `simulasi`):**
  - Putaran #1 Mode Demo tetap deterministik sesuai templat PRD (`Rp135 jt / 23 bln`).
  - Pada Putaran #2+ (`POST /pesan/nego` → 2 calon setuju → `POST /pesan/:id/kirim` dengan `saluran: 'simulasi'`) atau Mode Nyata, **Agen Simulator Vendor** (`susunBalasanVendorSimulator`) otomatis berperan sebagai admin/sales vendor nyata yang membaca argumen negosiasi pasangan (0% `batas_rahasia`), membalas dengan penawaran baru/diskon *all-in* (Agnes AI → Gemini → fallback deterministik), menyimpannya ke thread `pesan_vendor` & `penawaran`, dan menggerakkan status ke `MEMERIKSA_BIAYA` untuk diaudit ulang oleh Agen Utama.
  - Sekaligus memperbaiki klasifikasi kalimat paket *all-in* (`"per tamu sudah termasuk pajak dan layanan"`) agar tidak salah dianggap biaya pajak tambahan (`biaya_tambahan_rupiah === 0`).
- **Mode Nyata 2 Perangkat, Thread Vendor Multi-Putaran, Portal Cosplay Vendor, & Email Resend:** kontrak penuh **v2.2.0** sudah aktif di produksi beserta migrasi SQL `007` & `008` (hardening schema `private`, 0 peringatan fungsi Security Advisor).

---

## 3. Pembagian Peran Setelah Handoff Ini

Mulai setelah perbaikan & dokumen handoff ini:
- **Raihan tidak akan menyentuh repo `sejalan-fe` lagi** dan kembali fokus penuh sebagai **Backend Engineer** (`sejalan-be`, Supabase, API, Agen AI, keamanan, & deployment BE).
- Branch `fitur/agen-v2-mode-nyata` di `sejalan-fe` yang sempat dibuat sebelumnya sepenuhnya berada di bawah kendali tim Frontend — **bebas di-merge, diambil sebagian, dirombak tampilannya, atau diabaikan** sesuai kebutuhan desain tim FE.
- Kalau ada bug API, kebutuhan field baru, atau perubahan kontrak di `sejalan-be`, tinggal kirim handoff/daftar temuan seperti kemarin — langsung kami bereskan di sisi Backend!
