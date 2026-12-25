# 08. Keamanan, mode demo, dan ketersediaan

## Sesi pengunjung tanpa login

Juri harus bisa mencoba tanpa membuat akun. Pakai **Anonymous Sign-Ins** Supabase.

- Aktifkan di Authentication, lalu Sign In / Providers.
- Website memanggil `supabase.auth.signInAnonymously()` saat pertama kali membuka mode demo, lalu mengirim tokennya ke backend.
- Pengguna tamu memakai peran `authenticated`. Bedakan lewat klaim `is_anonymous` di `auth.jwt()` jika perlu.
- Setiap rencana punya `pemilik = auth.uid()`. Dua pengunjung tidak bisa melihat data satu sama lain (uji B9).

**Batas bawaan: 30 login tamu per jam per alamat IP.** Saat final, juri dan penonton bisa memakai satu jaringan Wi-Fi. Naikkan batas ini di Authentication, lalu Rate Limits, sebelum 5 Januari. Supabase menyarankan CAPTCHA atau Turnstile untuk login tamu. Pertimbangkan dampaknya ke demo sebelum memasangnya.

## Kebijakan RLS

Aktifkan RLS di **semua** tabel `public`. Kebijakan dasar:

| Tabel | Baca | Tulis |
| --- | --- | --- |
| `rencana` dan turunannya | Peserta rencana (`pemilik` atau `pihak.pengguna_id`) | Hanya layanan |
| `masukan.batas_rahasia` | Hanya lewat layanan yang menyaring per pihak | Lewat layanan |
| `harga`, `aturan_kpr`, `vendor` | Semua pengguna `authenticated` | Tidak ada. Hanya migrasi |
| `riwayat_agen` | Pemilik rencana | Hanya layanan dengan kunci secret |
| `pemakaian` | Tidak ada | Hanya layanan |

Kolom `batas_rahasia` sebaiknya tidak dibaca langsung oleh klien sama sekali. Ambil lewat layanan server yang menerapkan `tampilanUntuk`.

Sejak migrasi `202612240003`, peran `authenticated` dan `anon` tidak punya izin tulis ke tabel mana pun. Layanan memastikan dulu pengguna ini peserta rencana (kueri dengan token pengguna, jadi RLS ikut memeriksa), lalu menulis dengan kunci server. Tanpa ini, satu calon bisa menulis persetujuan atas nama pasangannya langsung lewat Data API. Tabel baru juga tidak boleh diberi izin tulis untuk kedua peran itu.

Setelah membuat kebijakan, jalankan Security Advisor di dasbor Supabase. Perbaiki semua peringatan "RLS disabled".

## Kunci dan rahasia

- Kunci secret dan `DATABASE_URL` hanya ada di `.env` lokal dan pengaturan hosting.
- Kunci secret tidak pernah dikirim ke website dan tidak pernah ditulis ke log.
- Repositori publik. Sebelum push pertama, periksa bahwa `.env` tidak ikut.
- Jangan menempelkan kunci ke chat AI, termasuk Antigravity.

## Batas pemakaian per pengunjung

Tabel `pemakaian` menghitung per pengunjung per hari. Angka awal, ubah setelah melihat kuota Gemini:

| Hal | Batas awal |
| --- | --- |
| Langkah agen, tanya agen, dan tempel penawaran vendor (dihitung bersama) | 40 per hari |
| Pesan terkirim | 10 per hari |
| Atur ulang demo | 20 per hari |
| Email asli ke vendor | 5 per hari |

Login tamu bisa dibuat berulang, jadi ada juga batas untuk seluruh aplikasi: 2.000 pemakaian AI dan 20 email per hari. Angkanya ada di `BATAS_HARIAN_APLIKASI` (`src/layanan/inti.ts`).

Saat batas tercapai, kembalikan `BATAS_PEMAKAIAN`. Hitungan pesta dan KPR tetap berjalan karena tidak memakai AI. Tempel penawaran vendor juga tetap berjalan, tetapi memakai pembaca tanpa AI (`mode_cadangan: true`).

Pencarian web (`GET /api/referensi/cari` dan alat agen) dibatasi untuk seluruh aplikasi lewat tabel `catatan_pencarian`, karena bisa dipakai tanpa login:

| Hal | Batas awal |
| --- | --- |
| Semua pencarian web | 30 per hari |
| Bagian yang boleh dipakai tanpa login | 20 per hari |
| Pencarian yang sama | Memakai hasil yang tersimpan selama 6 jam, tidak mengurangi jatah |

Saat jatahnya habis, hasil diambil dari katalog lokal (`mode_cadangan: true`). Bila tabelnya belum ada, batas dihitung di memori tiap server, jadi lebih longgar.

Batas laju dihitung di memori tiap server (`src/rute/batas-permintaan.ts`). Angkanya longgar karena juri dan penonton bisa memakai satu jaringan Wi-Fi:

| Hal | Batas awal |
| --- | --- |
| Semua permintaan dari satu alamat IP | 1.200 per menit |
| Semua permintaan satu pengguna | 300 per menit |
| Kode portal, undangan, atau keluarga yang salah | 30 per 10 menit per alamat IP |
| Rencana yang disimpan satu pengguna | 30 rencana |

Semua panggilan AI dalam satu permintaan berbagi tenggat 45 detik (`src/agen/tenggat.ts`), karena Vercel memutus permintaan pada detik ke-60. Setelah itu dipakai jawaban cadangan.

## Email dan portal vendor

- Email asli hanya untuk rencana yang pasangannya sudah bergabung dari perangkat lain. Bila gagal terkirim, pesan kembali menjadi draf, kuotanya kembali, dan persetujuannya tetap berlaku.
- Webhook email masuk memeriksa tanda tangan Resend (header `svix-*`). Isi `RESEND_WEBHOOK_SECRET` dengan rahasia `whsec_...` dari halaman Webhooks di Resend. Selama kosong, semua email masuk ditolak.
- Satu kode portal hanya untuk satu vendor. Vendor hanya melihat percakapannya sendiri, dan paling banyak 10 balasan diterima untuk satu pesan.
- Kode portal berlaku 30 hari. Website sebaiknya mengirimnya lewat header `X-Kode-Portal`, bukan `?kode=`, supaya tidak tercatat di log.
- Tautan keluarga hanya bisa dikirim sekali. Untuk memperbaiki masukan, pasangan membuat tautan baru.
- Undangan pasangan berlaku 7 hari dan tidak bisa dipakai pembuat rencananya sendiri.

## Catatan galat

Galat server ditulis satu baris JSON ke log (`"jenis":"galat_server"`), tanpa isi permintaan, token, email, atau angka uang. Bila `ALERT_WEBHOOK_URL` diisi alamat webhook Slack atau Discord, pemberitahuan dikirim paling banyak sekali per 5 menit untuk tiap server.

## Mode demo

- `POST /api/rencana` dengan `{ "contoh": true }` mengisi data contoh dari PRD: Dina dan Raka, tabungan Rp180 juta, dan seterusnya.
- Atur ulang mengembalikan contoh ke awal tanpa memengaruhi pengunjung lain.
- Data demo kedaluwarsa setelah 7 hari. Dibersihkan saat `/api/kesehatan` dipanggil.
- Rencana sungguhan (`mode_demo = false`) tidak ikut dibersihkan. Disimpan sampai pembuatnya menghapusnya lewat `DELETE /api/rencana/[id]`.

## Ketersediaan sampai 30 Januari

- **Proyek Supabase gratis bisa dijeda setelah seminggu aktivitasnya rendah.** Masa penilaian 7–19 Januari tidak boleh terganggu.
- Siapkan sebelum 5 Januari: penjadwal harian (Vercel Cron atau cron di hosting) yang memanggil `/api/kesehatan`, dan endpoint itu benar-benar membaca basis data. Setelah 6 Januari kode tidak boleh diubah, jadi ini harus sudah ada.
- Pantau email peringatan dari Supabase. Membuka dasbor juga dihitung sebagai aktivitas.
- Jika kuota AI habis, tampilkan mode rekaman contoh berlabel jelas. Ini juga harus siap sebelum 6 Januari.

## Migrasi ke proyek hosted

```bash
npx supabase link --project-ref <ref>
npx supabase migration list --linked
npx supabase db push --dry-run
npx supabase db push
```

- Selalu jalankan `--dry-run` dulu dan baca daftar migrasinya.
- **Urutan untuk `202612240003`: aktifkan backend barunya dulu, baru migrasinya.** Backend lama menulis dengan token pengguna, jadi akan gagal menyimpan setelah migrasi ini. Backend baru berjalan sebelum maupun sesudah migrasi, kecuali email asli yang baru aktif sesudahnya.
- Karena itu, jangan mengembalikan (rollback) backend ke versi lama setelah migrasi ini tanpa memberi izin tulisnya lagi: `grant insert, update, delete on` tabel `rencana`, `pihak`, `profil_dana`, `rencana_kpr`, `skenario`, `persetujuan`, `pesan_vendor`, `penawaran`, `biaya` `to authenticated`. Itu juga membuka celahnya lagi.
- **Urutan untuk `202612250001`: terapkan migrasinya dulu, baru aktifkan backend barunya.** Backend baru memanggil fungsi dari migrasi ini untuk menyimpan biaya dan skenario serta mengatur ulang rencana contoh. Backend lama tetap berjalan setelah migrasi ini.
- Jangan pernah menjalankan `supabase db reset --linked`. Perintah itu menghapus data di proyek hosted.
- Setelah push, periksa bahwa tabel dan kebijakannya ada lewat Table Editor atau query `select` saja.
