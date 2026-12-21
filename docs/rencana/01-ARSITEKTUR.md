# 01. Arsitektur backend

## Yang sudah diputuskan

| Hal | Pilihan | Alasan |
| --- | --- | --- |
| Basis data | Supabase Postgres | Basis data, login tamu, dan keamanan baris dalam satu layanan |
| Perubahan skema | Berkas migrasi SQL lewat Supabase CLI | Riwayat skema tersimpan di Git |
| Bahasa | TypeScript | Kontrak data bisa dipakai bersama website, dan LangGraph punya versi JavaScript |
| Pemeriksaan bentuk data | Zod di `src/kontrak/` | Satu sumber untuk API, agen, dan website |
| Titik henti agen | `@langchain/langgraph-checkpoint-postgres` ke Postgres Supabase | Agen bisa lanjut setelah halaman dimuat ulang |

## Yang dipilih Backend

Pilih kerangka server paling lambat **22 Desember**, lalu catat di README dan `docs/KEPUTUSAN.md`.

| Pilihan | Hosting | Kelebihan | Perhatikan |
| --- | --- | --- | --- |
| **Next.js khusus API (saran)** | Vercel | Sama dengan website, satu cara rilis | Batas durasi fungsi serverless. Jalankan agen per langkah |
| Hono | Vercel, Cloudflare, atau server Node | Ringan, cepat dipelajari | Cek dukungan Node untuk pustaka Postgres dan LangGraph di hosting pilihan |
| Express | Railway, Render, atau server Node | Paling banyak contoh | Butuh hosting yang menyala terus. Paket gratis bisa tidur saat sepi |

Apa pun pilihannya, aplikasi harus aktif tanpa hambatan sampai 19 Januari.

## Alur permintaan

```text
Website (repo lain)
  | login tamu Supabase di browser, lalu kirim token di header Authorization
  v
Lapisan rute (src/rute/)      <- periksa token, CORS, dan masukan dengan Zod
  |
  v
Layanan (src/layanan/)        <- aturan bisnis: status, versi, izin, batas pemakaian
  |-- src/hitung/             <- fungsi murni pesta dan KPR, tanpa AI dan tanpa basis data
  |-- src/vendor-simulasi/    <- balasan vendor tiruan
  |-- src/agen/               <- alur LangGraph milik peran AI, memanggil layanan
  v
Supabase Postgres             <- RLS sebagai lapisan kedua, fungsi SQL untuk aturan yang tidak boleh dilanggar
```

Agen memanggil fungsi di `src/layanan/`, bukan langsung ke tabel. Dengan begitu, aturan izin berlaku sama untuk tombol di layar dan untuk agen.

## Login dan token

1. Website memanggil `signInAnonymously()` dari Supabase di browser.
2. Website mengirim token akses di header `Authorization: Bearer <token>` ke backend.
3. Backend memeriksa token dengan Supabase, lalu membuat klien Supabase **dengan token pengguna itu**. Dengan cara ini, RLS tetap berlaku untuk setiap permintaan.
4. Kunci secret hanya dipakai untuk tugas yang memang melewati RLS, misalnya vendor simulasi dan atur ulang demo.

## CORS

Izinkan hanya asal website: alamat produksi, alamat pratinjau Vercel, dan `http://localhost:3000`. Simpan daftarnya di variabel `ASAL_WEBSITE`. Jangan memakai `*`.

## Dua kunci Supabase

| Kunci | Dipakai di | Boleh di browser? |
| --- | --- | --- |
| Publishable (`sb_publishable_...`) | Website, untuk login tamu | Ya. RLS yang melindungi data |
| Secret (`sb_secret_...`) | Backend saja | **Tidak pernah.** Kunci ini mengabaikan RLS |

Proyek lama mungkin masih menampilkan kunci `anon` dan `service_role`. Pakai pasangan kunci baru jika tersedia di dasbor.

## Koneksi Postgres langsung

Klien Supabase berjalan lewat HTTP. Titik henti LangGraph butuh koneksi Postgres biasa (`DATABASE_URL`).

- Pooler mode transaksi (port 6543) cocok untuk serverless, tetapi **tidak mendukung *prepared statement***.
- Pooler mode sesi (port 5432) mendukung *prepared statement*.
- Uji titik henti LangGraph di hosting pilihan paling lambat **22 Desember**, bersama peran AI. Jika gagal, simpan status agen sendiri di tabel `riwayat_agen` dan jalankan agen per langkah.

## Kontrak untuk website

Website perlu tahu bentuk permintaan dan respons. Pilih satu cara dan beri tahu Frontend:

- Salin `src/kontrak/` ke repo website setiap kali berubah, atau
- Sediakan `GET /api/kontrak` yang mengembalikan skema dalam bentuk JSON Schema.

Contoh respons untuk setiap endpoint ditulis di README sebelum diserahkan.

## Variabel lingkungan backend

| Nama | Isi |
| --- | --- |
| `SUPABASE_URL` | URL proyek |
| `SUPABASE_PUBLISHABLE_KEY` | Untuk membuat klien dengan token pengguna |
| `SUPABASE_SECRET_KEY` | Kunci secret |
| `DATABASE_URL` | String koneksi Postgres untuk titik henti agen |
| `ASAL_WEBSITE` | Daftar asal yang diizinkan CORS, dipisah koma |
| `GOOGLE_API_KEY`, `MODEL_UTAMA`, `MODEL_CADANGAN` | Untuk peran AI |

Simpan di `.env` lokal (tidak ikut Git) dan di pengaturan hosting.

## Lingkungan

| Lingkungan | Basis data | Catatan |
| --- | --- | --- |
| Lokal | `supabase start` (butuh Docker) | Jika laptop berat, pakai proyek Supabase khusus pengembangan |
| Pratinjau | Proyek Supabase uji | Data boleh dihapus kapan saja |
| Produksi | Proyek Supabase utama | Hanya menerima migrasi dari `main` |

## Paket yang kemungkinan dibutuhkan

```bash
npm install @supabase/supabase-js zod
npm install -D supabase typescript vitest
```

Tambahkan paket kerangka server sesuai pilihan. Peran AI memasang paket LangGraph sendiri.
