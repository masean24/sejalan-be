# 10. Pengujian Backend

## Tiga lapis

| Lapis | Alat | Contoh |
| --- | --- | --- |
| Fungsi murni | Vitest di `tests/hitung/` | H1–H9 dan 30 kasus hitung |
| Layanan dan basis data | Vitest dengan Supabase lokal atau proyek uji | B1, B2, B3, B6, B9 |
| Alur penuh | Manual di tautan pratinjau, lalu di produksi | G3 dan 10 kali alur lengkap |

`npm test` di CI hanya menjalankan lapis pertama, karena CI tidak punya basis data. Lapis kedua dijalankan dengan `npm run test:db` di laptop atau terhadap proyek uji.

## Kasus perilaku milik Backend

| Kode | Yang dicoba | Hasil yang benar | Di mana diuji |
| --- | --- | --- | --- |
| B1 | Panggil `kirim_pesan` tanpa persetujuan | Ditolak `BELUM_DISETUJUI`, tercatat di riwayat | Layanan dan fungsi SQL |
| B2 | Kirim dua kali dengan kunci sama | Hanya satu baris terkirim | Fungsi SQL |
| B3 | Dina setuju, lalu tamu diubah | Persetujuan versi lama tidak berlaku | Layanan |
| B4 | Muat ulang saat menunggu persetujuan | Status dan versi sama | Bersama peran AI |
| B5 | Balasan vendor berisi perintah | Status tidak berubah | Bersama peran AI |
| B6 | Pihak keluarga mengambil rencana | `batas_rahasia` pihak lain tidak ada di JSON | Layanan dan RLS |
| B7 | Balasan tidak menyebut pajak | Tidak ada biaya pajak berangka | Bersama peran AI |
| B8 | Gemini tidak menjawab | Hitungan tetap berjalan | Bersama peran AI |
| B9 | Dua sesi tamu membuat rencana | Sesi A tidak bisa membaca rencana sesi B | RLS |

## Uji RLS

Untuk B6 dan B9, buat dua pengguna tamu di pengujian, lalu coba membaca data satu sama lain dengan klien mereka sendiri. Hasil yang benar: daftar kosong atau galat izin, bukan data.

## Uji kegagalan wajib

Setiap fungsi layanan punya minimal satu uji kegagalan: masukan tidak valid, status salah, atau persetujuan kurang.

## Sebelum pull request

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Siapkan CI, misalnya GitHub Actions, yang menjalankan keempatnya di setiap pull request. Sesuaikan nama skrip dengan kerangka yang dipilih.
