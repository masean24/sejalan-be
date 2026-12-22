# Sejalan Backend (`sejalan-be`)

Backend dan Agen AI untuk **Sejalan** — aplikasi web yang membantu calon pengantin di Jabodetabek menyepakati anggaran pernikahan yang sanggup dibayar, membongkar biaya vendor tersembunyi (*plus-plus* pajak, listrik, lembur, dan *corkage*), serta menjaga kelayakan rencana KPR rumah pertama.

Karya untuk **Tech League 2026**, cabang **Software Development**, Google Developer Group on Campus (GDGoC) IPB University — tema *"Agentic Era: Human-AI Collaboration in the Digital Economy"*.

---

## 1. Fitur Utama

- **Mesin Hitung Murni Anti-Halusinasi (`src/hitung/`):** Semua uang disimpan sebagai bilangan bulat rupiah dan persentase dalam basis poin (`700` = 7%). AI dilarang menghitung uang; setiap skenario juga menyertakan rincian **dampak kausal ke bulan tunda KPR** dan **uji kejut bunga *floating* (+1% & +2%)**.
- **Agen AI Otonom Dual-Provider (`src/agen/`):** Memecah tujuan tinggi pengguna menjadi sub-tugas terukur, memanggil layanan & alat tervalidasi Zod, menggunakan **Agnes AI** (OpenAI-compatible) dengan *failover* otomatis ke **Google Gemini**, serta *circuit breaker* deterministik (`mode_cadangan: true`) bila kuota habis.
- **Kendali Manusia Berlapis (*Multi-Party Human-in-the-Loop*):** Tiga gerbang persetujuan (`batas_pesta`, `pesan_vendor`, `rencana_akhir`) wajib disetujui **kedua calon pengantin** pada `versi` rencana yang sama, ditegakkan di lapisan layanan sekaligus transaksi SQL atomik (`kirim_pesan` + `Idempotency-Key` dan `kunci_rencana`).
- **Pembongkar Biaya Vendor & Anti-*Prompt Injection*:** Mendukung 20 templat vendor simulasi deterministik **dan** input teks chat penawaran vendor bebas (`POST /api/rencana/:id/penawaran-manual`). Setiap butir biaya wajib menunjuk ke kutipan persis di balasan asli.
- **Privasi Batas Dana Rahasia (`tampilanUntuk` + RLS + Column-Level Security):** `batas_rahasia` pihak lain dihapus di sisi server sebelum respons API atau konteks AI dikirim, dan dikunci di level kolom Postgres.
- **Panel Jejak Otonomi Agen (`GET /api/rencana/:id/riwayat-agen`):** Menyediakan jejak nyata *tool calling*, sub-tugas, dan durasi eksekusi untuk ditampilkan pada antarmuka web dan demonstrasi.

---

## 2. Teknologi (*Tech Stack*)

| Bagian | Teknologi | Keterangan |
| --- | --- | --- |
| Bahasa | TypeScript (`ES2023`, `strict`) | Kontrak data & keamanan tipe penuh |
| Kerangka Server | **Hono** (`hono`, `@hono/node-server`, `hono/vercel`) | Portabel untuk **Vercel** (utama + Cron harian) maupun **Coolify/Docker** |
| Validasi & Kontrak | **Zod v4** | Validasi request/response, 9 skema alat agen, dan `GET /api/kontrak` |
| Basis Data & Auth | **Supabase Postgres** (`@supabase/supabase-js`) | *Anonymous Sign-Ins*, RLS semua tabel, trigger versi/status, RPC SQL atomik |
| Agen AI & LLM | **Agnes AI** (`openai` SDK) + **Google Gemini** (`@google/genai`) | Dual-provider *failover* + *circuit breaker* deterministik |
| Pengujian & Mutu | **Vitest**, **ESLint 9**, GitHub Actions CI | 31+ uji rumus murni (H1–H9) & uji perilaku B1–B9 + 20 templat vendor |

---

## 3. Kebutuhan Sistem (*System Prerequisites*)

- **Node.js** `>= 20.0.0` (diuji pada Node `22+` / `26`)
- **npm** `>= 10`
- Akun **Supabase** (region Singapore) dengan *Anonymous Sign-Ins* diaktifkan
- Kunci API **Agnes AI** dan/atau **Google Gemini** (opsional saat uji lokal karena *circuit breaker* deterministik tetap berjalan)

---

## 4. Variabel Lingkungan (*Environment Variables*)

Salin [.env.example](.env.example) menjadi `.env` lalu isi nilainya (jangan pernah *commit* `.env`):

| Variabel | Kegunaan |
| --- | --- |
| `PORT` | Port server lokal / Coolify (default `8787`) |
| `SUPABASE_URL` | URL proyek Supabase |
| `SUPABASE_PUBLISHABLE_KEY` | Kunci publik Supabase untuk membuat klien bertoken pengguna (RLS aktif) |
| `SUPABASE_SECRET_KEY` | Kunci rahasia khusus backend (tidak pernah dikirim ke browser) |
| `ASAL_WEBSITE` | Daftar *origin* frontend yang diizinkan CORS, dipisah koma (tanpa `*`) |
| `AGNES_API_KEY`, `AGNES_BASE_URL`, `MODEL_UTAMA` | Konfigurasi penyedia AI utama (Agnes AI OpenAI-compatible) |
| `GOOGLE_API_KEY`, `MODEL_CADANGAN` | Konfigurasi penyedia AI cadangan (Google Gemini) |

---

## 5. Cara Memulai (*Getting Started*)

```bash
# 1. Pasang dependensi
npm install

# 2. Salin berkas lingkungan
cp .env.example .env

# 3. Dorong migrasi SQL ke proyek Supabase Anda (selalu --dry-run dulu)
npx supabase link --project-ref <project-ref>
npx supabase db push --dry-run
npx supabase db push

# 4. Muat dataset harga sintetis Jabodetabek (opsional, ada fallback CSV otomatis)
npm run muat-harga

# 5. Jalankan server pengembangan di http://localhost:8787
npm run dev

# 6. Jalankan seluruh verifikasi mutu
npm run lint && npm run typecheck && npm test && npm run build
```

---

## 6. Contoh Penggunaan (*Usage Example*)

```bash
# Cek kesehatan server & koneksi basis data (publik)
curl http://localhost:8787/api/kesehatan

# Ambil skema JSON kontrak API untuk Frontend (publik)
curl http://localhost:8787/api/kontrak

# Buat rencana contoh Dina & Raka (memerlukan Bearer token dari supabase.auth.signInAnonymously())
curl -X POST http://localhost:8787/api/rencana \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "contoh": true }'

# Jalankan 1 langkah agen AI (berhenti otomatis di gerbang persetujuan manusia)
curl -X POST http://localhost:8787/api/rencana/<RENCANA_ID>/agen/jalankan \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "instruksi": "Hitung 3 skenario pesta dan KPR kami" }'
```

---

## 7. Akun Demo (*Demo Credentials*)

Aplikasi **tidak memerlukan pendaftaran akun atau kata sandi**. Mode demo memanfaatkan **Supabase Anonymous Sign-Ins** sehingga setiap pengunjung (termasuk dewan juri dan pemilih QR Code Poster) otomatis mendapatkan sesi terisolasi melalui RLS dengan data contoh fiktif **Dina & Raka** (`POST /api/rencana` dengan `{ "contoh": true }`), dapat berpindah peran (`Dina` / `Raka` / `Keluarga`), dan dapat diatur ulang kapan saja melalui `POST /api/rencana/:id/atur-ulang`.

---

## 8. Dokumentasi Internal

- [Rencana Backend & Master Plan](docs/rencana/12-MASTER-PLAN-EKSEKUSI.md)
- [Dokumen Handoff ke Frontend](docs/HANDOFF-FE.md)
- [Catatan Keputusan Teknis](docs/KEPUTUSAN.md)
- [Catatan Penggunaan AI](docs/CATATAN-AI.md)

---

## 9. Lisensi & Penghargaan (*License & Acknowledgments*)

- Dikembangkan oleh **Tim Sejalan** untuk **Tech League 2026 — GDGoC IPB University**.
- Menggunakan pustaka sumber terbuka berlisensi MIT/Apache-2.0: Hono, Zod, Supabase JS, OpenAI SDK, Google GenAI SDK, TypeScript, dan Vitest.
- Data harga vendor & contoh pasangan adalah **data sintetis/dummy**; acuan awal syarat KPR subsidi FLPP merujuk pada informasi publik BP Tapera dan Kementerian PKP.
- Seluruh pemakaian alat bantu AI dicatat transparan pada [docs/CATATAN-AI.md](docs/CATATAN-AI.md) sesuai ketentuan orisinalitas kompetisi.
