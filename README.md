<div align="center">

<img src="https://raw.githubusercontent.com/masean24/sejalan-fe/main/src/app/icon.svg" alt="" width="72" height="72">

# Sejalan Backend

**API, rumus biaya, dan agen AI di balik Sejalan.**

Sejalan membantu calon pengantin di Jabodetabek membongkar biaya vendor di luar brosur,<br>
menyepakati pesta yang sanggup dibayar, dan melihat dampaknya ke rencana rumah.

[![Pemeriksaan](https://github.com/masean24/sejalan-be/actions/workflows/ci.yml/badge.svg)](https://github.com/masean24/sejalan-be/actions/workflows/ci.yml)
![Node.js 22](https://img.shields.io/badge/Node.js-22-5fa04e?logo=nodedotjs&logoColor=white)
![TypeScript 5](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)
![Hono 4](https://img.shields.io/badge/Hono-4-e36002?logo=hono&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres-3fcf8e?logo=supabase&logoColor=white)

[**Coba website**](https://sejalan-fe.vercel.app) · [Status API](https://sejalan-be.vercel.app/api/kesehatan) · [Kontrak API](https://sejalan-be.vercel.app/api/kontrak) · [Repo website](https://github.com/masean24/sejalan-fe)

</div>

## Tentang proyek

Harga di brosur vendor sering belum memuat pajak, layanan, listrik, atau lembur. Backend ini membaca balasan vendor, menandai biaya tambahannya beserta kalimat asalnya, lalu menghitung ulang rencana pasangan. Pesan ke vendor dan rencana akhir selalu menunggu persetujuan kedua calon pengantin.

Proyek ini dibuat untuk **Tech League 2026**, cabang Software Development, GDGoC IPB University, dengan tema *Agentic Era: Human-AI Collaboration in the Digital Economy*. Tampilan websitenya ada di [sejalan-fe](https://github.com/masean24/sejalan-fe).

## Daftar isi

- [Fitur utama](#fitur-utama)
- [Teknologi](#teknologi)
- [Kebutuhan sistem](#kebutuhan-sistem)
- [Variabel lingkungan](#variabel-lingkungan)
- [Cara memulai](#cara-memulai)
- [Contoh penggunaan](#contoh-penggunaan)
- [Ringkasan API](#ringkasan-api)
- [Data harga](#data-harga)
- [Akun demo](#akun-demo)
- [Struktur dan dokumentasi](#struktur-dan-dokumentasi)
- [Lisensi dan penghargaan](#lisensi-dan-penghargaan)

## Fitur utama

| Fitur | Kegunaan |
| --- | --- |
| **Mesin hitung** | Menghitung biaya pesta, cicilan KPR, dan waktu dana awal rumah siap dengan rumus yang diuji, tanpa AI |
| **Pembongkar biaya** | Menemukan biaya di luar brosur. Setiap biaya menunjuk kutipan di balasan vendor |
| **Agen AI** | Memilih alat, menyusun skenario, dan mengusulkan rencana baru. Setiap langkahnya tercatat |
| **Persetujuan berdua** | Batas pesta, pesan vendor, dan rencana akhir disetujui kedua calon pada versi rencana yang sama |
| **Batas dana pribadi** | Batas milik satu calon hanya dikirim ke pemiliknya, tidak ke pasangan, vendor, atau AI |
| **Rencana rumah** | Membandingkan KPR, cash bertahap, dan tunai, serta memeriksa syarat awal KPR subsidi |
| **Referensi harga** | Mencari harga vendor, harga rumah, dan bunga KPR beserta tautan sumbernya |
| **Pembanding vendor** | Menanyai sampai tiga katering simulasi sekaligus, lalu mengurutkan total sebenarnya. Pasangan bebas mengganti pilihannya |
| **Saluran vendor** | Mengirim pesan ke vendor simulasi, portal vendor, atau email |

## Teknologi

| Bagian | Teknologi |
| --- | --- |
| Server | Hono 4, TypeScript, Node.js 22 |
| Validasi dan kontrak | Zod 4 |
| Basis data dan login tamu | Supabase Postgres, Row Level Security, Anonymous Sign-Ins |
| Layanan AI | Agnes AI sebagai utama, Google Gemini sebagai cadangan |
| Pencarian web | Gemini dengan Google Search, lalu Tavily sebagai cadangan |
| Email vendor | Resend, opsional |
| Pengujian | Vitest, PGlite, ESLint, GitHub Actions |
| Hosting | Vercel. Tersedia juga Dockerfile |

```mermaid
flowchart LR
    W["Website<br>sejalan-fe"] -->|"memanggil /api"| A["API<br>Hono dan Zod"]
    A --> L["Layanan dan<br>aturan persetujuan"]
    L --> H["Mesin hitung"]
    L --> S[("Supabase")]
    A --> G["Agen AI"]
    G --> L
    G --> M["Agnes AI,<br>Google Gemini"]
```

**Aturan yang dijaga di seluruh kode:**

- AI tidak menghitung uang. Semua angka berasal dari fungsi di `src/hitung/`.
- Uang disimpan sebagai bilangan bulat rupiah, dan persen dalam basis poin (7% ditulis `700`).
- Persetujuan hanya berlaku untuk satu versi rencana.
- Balasan vendor dibaca sebagai data, bukan perintah untuk AI.
- Bila layanan AI tidak menjawab, aturan tetap mengambil alih dan jawabannya ditandai `mode_cadangan`.

## Kebutuhan sistem

- [Node.js](https://nodejs.org) 22 dan npm
- Proyek [Supabase](https://supabase.com) dengan *Anonymous Sign-Ins* aktif
- Kunci API Agnes AI atau Google Gemini, opsional. Tanpa keduanya, agen memakai aturan tetap

Pengujian tidak memerlukan Supabase maupun kunci API.

## Variabel lingkungan

Salin [`.env.example`](.env.example) menjadi `.env`, lalu isi nilainya. Jangan commit `.env`.

**Wajib**

| Nama | Kegunaan |
| --- | --- |
| `SUPABASE_URL` | URL proyek Supabase |
| `SUPABASE_PUBLISHABLE_KEY` | Kunci *publishable*, dipakai bersama token pengguna |
| `SUPABASE_SECRET_KEY` | Kunci *secret*, hanya untuk backend. Jangan dikirim ke website |
| `ASAL_WEBSITE` | Alamat website yang boleh memanggil API, dipisah koma. Bawaannya `http://localhost:3000` |

**Opsional**

| Nama | Kegunaan |
| --- | --- |
| `PORT` | Port server lokal. Bawaannya `8787` |
| `AGNES_API_KEY`, `AGNES_BASE_URL`, `MODEL_UTAMA` | Layanan AI utama |
| `GOOGLE_API_KEY`, `MODEL_CADANGAN` | Layanan AI cadangan, juga dipakai untuk pencarian web |
| `MODEL_PENCARIAN`, `TAVILY_API_KEY` | Model pencarian web dan cadangannya |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_REPLY_DOMAIN`, `RESEND_WEBHOOK_SECRET` | Kirim dan terima email vendor |
| `ALERT_WEBHOOK_URL` | Pemberitahuan galat server ke Slack atau Discord |

## Cara memulai

**1. Ambil kode dan pasang dependensi**

```bash
git clone https://github.com/masean24/sejalan-be.git
cd sejalan-be
npm ci
cp .env.example .env
```

**2. Siapkan basis data di proyek Supabase baru**

```bash
npx supabase link --project-ref <project-ref>
npx supabase db push --dry-run
npx supabase db push
npm run muat-harga
```

> [!WARNING]
> Langkah 2 hanya untuk proyek Supabase baru milik sendiri. Untuk Supabase tim, jangan memakai `db push` dan minta persetujuan pemegang proyek dulu. `muat-harga` mengganti seluruh isi tabel harga.

**3. Jalankan server**

```bash
npm run dev
```

Buka <http://localhost:8787/api/kesehatan>. Server siap bila `status` bernilai `sehat`.

| Perintah | Kegunaan |
| --- | --- |
| `npm run dev` | Menjalankan server untuk pengembangan |
| `npm run build` | Membuat versi produksi di `dist/` |
| `npm start` | Menjalankan versi produksi |
| `npm test` | Menjalankan semua pengujian |
| `npm run lint` | Memeriksa gaya kode |
| `npm run typecheck` | Memeriksa tipe data |
| `npm run muat-harga` | Mengganti isi tabel harga dari `data/harga/harga.csv` |

Lint, pemeriksaan tipe, pengujian, dan build berjalan otomatis di setiap pull request.

## Contoh penggunaan

**Tanpa login.** Ambil harga rumah di Kota Bekasi dari API yang sudah aktif:

```bash
curl "https://sejalan-be.vercel.app/api/rumah/katalog?kota_kab=Kota%20Bekasi"
```

**Dengan login.** Token didapat dari `supabase.auth.signInAnonymously()`:

```bash
# Buat rencana contoh
curl -X POST http://localhost:8787/api/rencana \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "contoh": true }'

# Jalankan agen. Agen berhenti saat perlu persetujuan
curl -X POST http://localhost:8787/api/rencana/<RENCANA_ID>/agen/jalankan \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "instruksi": "Hitung 3 skenario pesta dan KPR kami" }'
```

Semua jawaban JSON memakai bentuk yang sama:

```json
{ "ok": true, "data": {} }
```

```json
{ "ok": false, "kode": "TIDAK_DITEMUKAN", "pesan": "Jalur API yang diminta tidak tersedia." }
```

## Ringkasan API

Bentuk isian yang selalu sesuai kode tersedia di [`GET /api/kontrak`](https://sejalan-be.vercel.app/api/kontrak).

| Kelompok | Endpoint utama | Login |
| --- | --- | --- |
| Status dan kontrak | `GET /api/kesehatan`<br>`GET /api/kontrak` | Tidak |
| Referensi publik | `GET /api/rumah/katalog`<br>`GET /api/referensi/cari` | Tidak |
| Tautan keluarga dan vendor | `POST /api/keluarga/masukan`<br>`GET /api/portal-vendor/ruang`<br>`POST /api/portal-vendor/balas` | Kode tautan |
| Rencana | `POST /api/rencana`<br>`GET /api/rencana/:id`<br>`PUT /api/rencana/:id/profil`<br>`POST /api/rencana/:id/skenario` | Ya |
| Rumah dan harga | `GET /api/rencana/:id/komparasi-skema-rumah`<br>`GET /api/kpr/subsidi`<br>`GET /api/harga` | Ya |
| Pesan dan penawaran | `POST /api/rencana/:id/pesan`<br>`POST /api/pesan/:id/kirim`<br>`POST /api/rencana/:id/penawaran-manual` | Ya |
| Banding vendor | `POST /api/rencana/:id/kelompok-pesan/:kelompokId/kirim`<br>`GET /api/rencana/:id/perbandingan-vendor`<br>`POST /api/rencana/:id/vendor-terpilih` | Ya |
| Persetujuan | `POST /api/rencana/:id/persetujuan`<br>`POST /api/rencana/:id/kunci` | Ya |
| Agen AI | `POST /api/rencana/:id/agen/jalankan`<br>`POST /api/rencana/:id/agen/tanya`<br>`GET /api/rencana/:id/riwayat-agen` | Ya |

## Data harga

| Data | Isi | Sumber |
| --- | --- | --- |
| [Harga vendor](data/harga/harga.csv) | Gedung, katering, WO, dekorasi, dokumentasi, dan rias di sembilan daerah Jabodetabek | Halaman harga vendor dan tarif resmi pemda |
| [Harga rumah](data/rumah/katalog-rumah.csv) | Rumah baru, rumah bekas, dan apartemen | SiKumbang BP Tapera untuk rumah pengembang. Sisanya perkiraan tim |
| [Balasan vendor](data/balasan-vendor) | 22 balasan untuk vendor simulasi | Karangan tim |

- Setiap harga punya tautan sumber, tanggal pengambilan, dan status `terverifikasi` atau `perkiraan`.
- Nama usaha asli hanya dipakai sebagai acuan harga. Sejalan tidak bekerja sama dengan usaha tersebut, dan harganya bisa berubah.
- Vendor yang menerima pesan di mode contoh adalah simulasi dengan nama fiktif.

Cara mengumpulkan dan mencatat harga dijelaskan di [panduan data harga](docs/rencana/06-DATA-HARGA-DAN-KPR.md).

## Akun demo

Tidak perlu mendaftar. Buka [website Sejalan](https://sejalan-fe.vercel.app), lalu sesi tamu dibuat otomatis dengan data pasangan fiktif. Data tiap pengunjung terpisah, dan rencana contoh bisa diatur ulang kapan saja.

## Struktur dan dokumentasi

```text
sejalan-be/
├── src/
│   ├── hitung/            Rumus pesta, KPR, dan rumah
│   ├── agen/              Pengatur agen dan penghubung layanan AI
│   ├── layanan/           Aturan persetujuan, privasi, biaya, dan pencarian
│   ├── kontrak/           Skema isian API dan alat agen
│   ├── basisdata/         Penghubung Supabase dan pembaca CSV
│   ├── vendor-simulasi/   Pemuat balasan vendor simulasi
│   └── app.ts             Daftar endpoint
├── data/                  Harga vendor, harga rumah, dan balasan simulasi
├── supabase/migrations/   Skema, izin akses, dan fungsi basis data
├── tests/                 Uji rumus, layanan, dan keamanan
├── scripts/               Pemuat harga dan uji langsung
└── docs/                  Dokumen tim
```

| Dokumen | Isi |
| --- | --- |
| [Mulai di sini](docs/rencana/00-MULAI-DI-SINI.md) | Panduan awal untuk anggota tim |
| [Arsitektur](docs/rencana/01-ARSITEKTUR.md) | Susunan sistem dan alasannya |
| [Rumus](docs/rencana/04-RUMUS.md) | Cara menghitung pesta dan KPR |
| [Keamanan dan demo](docs/rencana/08-KEAMANAN-DAN-DEMO.md) | Aturan akses dan persiapan demo |
| [Handoff ke website](docs/HANDOFF-FE.md) | Cara website memakai API |
| [Catatan keputusan](docs/KEPUTUSAN.md) | Keputusan teknis dan alasannya |
| [Catatan penggunaan AI](docs/CATATAN-AI.md) | Bagian yang dikerjakan dengan bantuan AI |

## Lisensi dan penghargaan

Lisensi proyek belum ditentukan. Sampai ada lisensi, hak cipta tetap pada tim Sejalan.

Proyek ini memakai karya berikut:

| Karya | Lisensi |
| --- | --- |
| Hono, Zod, Supabase JS, Vitest, ESLint, tsx | MIT |
| TypeScript, OpenAI SDK, Google Gen AI SDK, PGlite | Apache-2.0 |
| dotenv | BSD-2-Clause |

Aturan KPR subsidi mengacu pada informasi publik BP Tapera dan Kementerian PKP. Pemakaian alat bantu AI dicatat di [catatan penggunaan AI](docs/CATATAN-AI.md) sesuai ketentuan lomba.
