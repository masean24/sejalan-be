# 06. Data harga dan aturan KPR

Cakupan wilayah: **Jabodetabek**, yaitu DKI Jakarta, Kota dan Kabupaten Bogor, Kota Depok, Kota dan Kabupaten Tangerang, Kota Tangerang Selatan, serta Kota dan Kabupaten Bekasi.

## Prinsip

1. **Setiap angka punya sumber, tanggal, dan status.** Tanpa itu, angka tidak boleh masuk.
2. **Kumpulkan secara manual.** Rumah123 melarang *scraping* dan pembuatan basis data properti. Situs lain juga jangan di-*scrape* tanpa membaca ketentuannya.
3. **Harga daerah lain tidak boleh dipinjam.** Jika suatu daerah belum punya data, tampilkan "belum ada data".
4. **Data demo diberi status `contoh`.** Vendor di demo bernama fiktif dan berlabel simulasi.

## Target minimum sampai 24 Desember

Mulai dari tiga daerah prioritas, lalu tambah jika sempat. Usulan: Kab. Bogor, Kota Depok, dan Kota Bekasi. Putuskan bersama tim.

| Kategori | Per daerah prioritas | Satuan |
| --- | --- | --- |
| Gedung atau aula | 3 | per paket |
| Katering | 3 | per tamu |
| WO | 3 | per paket |
| Dekorasi, dokumentasi, rias | 2 tiap kategori | per paket |
| Rumah tapak | 5 | per unit |
| Tanah | Opsional | per m² |

## Format CSV `data/harga/harga.csv`

```csv
kategori,kota_kab,nama_item,harga_min,harga_maks,satuan,sumber_url,diambil_pada,status,catatan
katering,Kab. Bogor,Paket prasmanan menu A,85000,120000,per_tamu,https://...,2026-12-23,terverifikasi,belum termasuk pajak
```

- Harga dalam rupiah tanpa titik.
- `diambil_pada` memakai format `YYYY-MM-DD`.
- `status`: `terverifikasi` (dari penjual), `perkiraan` (rentang dari beberapa sumber), atau `contoh` (karangan untuk demo).
- Simpan tangkapan layar sumber di folder pribadi, bukan di repositori.

CSV dimuat ke tabel `harga` lewat migrasi data atau skrip `scripts/muat-harga`. Muat ulang harus aman, misalnya hapus lalu isi ulang dalam satu transaksi.

## Rumah dan tanah

- **Rumah:** dari isian pengguna, brosur, dan halaman resmi pengembang.
- **Tanah:** BHUMI ATR/BPN hanya dilihat manual. Izin pemakaian datanya belum dicek, jadi jangan menyalin data dalam jumlah besar.

## Bunga KPR biasa

Catat dari halaman resmi bank. Jangan memakai angka dari blog.

| Kolom | Contoh |
| --- | --- |
| Bank | Nama bank |
| Bunga promo dan lamanya | 7%, 3 tahun |
| Bunga setelah promo | Sering tidak tertulis pasti. Jika begitu, pakai asumsi yang bisa diubah pengguna dan beri status `perkiraan` |
| Sumber dan tanggal | URL halaman, tanggal dibuka |

## Aturan KPR subsidi (FLPP)

Sumber yang dipakai PRD masih berita. Sebelum 24 Desember, cocokkan setiap baris dengan BP Tapera atau Kementerian PKP.

| Syarat | Nilai sementara | Status |
| --- | --- | --- |
| Batas gaji pasangan menikah di Jabodetabek | Rp14 juta per bulan | `perlu_dicek`. Sumber: detikJabar, 20 Juni 2026 |
| Bunga | Tetap 5% sepanjang tenor | `perlu_dicek`. Sumber: Medcom, 2 Maret 2026 |
| Uang muka | Mulai 1% | `perlu_dicek` |
| Tenor maksimal | Sumber berbeda: 20 tahun dan laporan sampai 40 tahun | **Harus dicek** |
| Batas harga rumah Jabodetabek | Belum ada | **Harus dicari** |
| Belum punya rumah | Wajib | `perlu_dicek` |

Setelah dicek, ubah status menjadi `terverifikasi`, isi `sumber_url` resmi, dan perbarui kasus H8 dan H9 jika angkanya berubah.

## Batas 30%

Batas cicilan 30% adalah anjuran pengamat, bukan aturan OJK untuk KPR. Simpan sebagai `batas_rasio_bp = 3000` yang bisa diubah pengguna.
