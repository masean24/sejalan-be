# 06. Data harga dan aturan KPR

Cakupan wilayah: **Jabodetabek**, yaitu DKI Jakarta, Kota dan Kabupaten Bogor, Kota Depok, Kota dan Kabupaten Tangerang, Kota Tangerang Selatan, serta Kota dan Kabupaten Bekasi.

## Prinsip

1. **Setiap angka punya sumber, tanggal, dan status.** Tanpa itu, angka tidak boleh masuk.
2. **Kumpulkan secara manual.** Rumah123 melarang *scraping* dan pembuatan basis data properti. Situs lain juga jangan di-*scrape* tanpa membaca ketentuannya.
3. **Harga daerah lain tidak boleh dipinjam.** Jika suatu daerah belum punya data, tampilkan "belum ada data".
4. **Data demo diberi status `contoh`.** Vendor simulasi di demo bernama fiktif.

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

## Vendor pernikahan

- **Nama asli:** 108 baris `terverifikasi` memakai nama usaha dan harga dari halaman yang ditautkan, dibuka satu per satu pada 25 Desember 2026. Sebagian halaman adalah MantenBaru atau Mustafa Catering, yang menjual paket vendor lain, dan itu ditulis di catatan.
- **Kelengkapan:** gedung, katering, WO, dekorasi, dokumentasi, dan rias ada di semua daerah Jabodetabek. Dekorasi di Kab. Tangerang baru berupa backdrop kecil 3-5 meter.
- **Gedung milik pemda:** tarif di Kota Tangerang, Kab. Tangerang, Kota Tangerang Selatan, dan Kab. Bekasi diambil dari lampiran Perda di situs BPK. Nomor halaman PDF ditulis di catatan. Tarif ini belum termasuk biaya lain, dan izin untuk resepsi perlu ditanyakan ke pengelola, terutama Gedung Serba Guna Wibawa Mukti (gedung olahraga) dan Aula PPKD Jakarta Timur.
- **Kantor di daerah lain:** vendor boleh dicatat di daerah yang ditulisnya sebagai daerah layanan. Lokasi kantornya ditulis di catatan.
- **Harga lama:** Zanita Salon (halaman 2022) rias akad Luwes (harga 2024), dan Erica Catering (harga Mei 2022) perlu ditanyakan lagi.
- **Jangan pakai halaman Sanggar Rias Alikha.** Pada 25 Desember 2026 halamannya memuat tautan sisipan ke situs jam tangan tiruan.
- **Paket gabungan tidak dimasukkan** ke kategori gedung bila harganya sudah termasuk katering, supaya katering tidak terhitung dua kali.
- **Tidak dikonfirmasi ke vendor.** Tim memutuskan tidak menghubungi vendor. Harga lama, promo, dan izin gedung yang belum pasti tetap ditulis di catatan, dan catatannya ikut dikirim saat aplikasi menampilkan acuan atau menyusun kombinasi vendor.
- Harga bisa berubah. Cek ulang sebelum demo.

## Rumah dan tanah

- **Rumah:** dari isian pengguna, brosur, dan halaman resmi pengembang.
- **Harga pengembang di katalog:** 18 baris `terverifikasi` di `data/rumah/katalog-rumah.csv` berasal dari SiKumbang BP Tapera, yang diisi pengembang. Halamannya dibuka satu per satu. Tanggal di catatan adalah kapan data tipe itu terakhir diubah, belum tentu kapan harganya berubah. Nama proyek tidak ditulis di katalog.
- **Harga rumah di `data/harga/harga.csv`:** 15 baris proyek asli dari SiKumbang di Kab. Bogor, Kota Depok, dan Kota Bekasi, lengkap dengan nama proyek dan tautannya. Tidak ada lagi baris bertanda (Contoh). Rumah subsidi hanya ada di Kab. Bogor, karena belum ditemukan yang ada di Kota Bekasi dan Kota Depok.
- **Masih perkiraan:** rumah bekas, apartemen, dan rentang harga umum. Biaya awal di semua baris juga perkiraan tim.
- **Tanah:** BHUMI ATR/BPN hanya dilihat manual. Izin pemakaian datanya belum dicek, jadi jangan menyalin data dalam jumlah besar.

## Bunga KPR biasa

Catat dari halaman resmi bank. Jangan memakai angka dari blog.

| Kolom | Contoh |
| --- | --- |
| Bank | Nama bank |
| Bunga promo dan lamanya | 7%, 3 tahun |
| Bunga setelah promo | Sering tidak tertulis pasti. Jika begitu, pakai asumsi yang bisa diubah pengguna dan beri status `perkiraan` |
| Sumber dan tanggal | URL halaman, tanggal dibuka |

### Bank yang dipakai aplikasi

Dicek pada 25 Desember 2026. Datanya ada di `src/layanan/bunga-kpr.ts` dan tampil lebih dulu untuk pertanyaan bunga KPR. Hasil internet hanya menjadi tambahan, dan artikel lama disaring dari judul serta alamat tautannya.

| Bank | Berlaku sampai | Cara dicek |
| --- | --- | --- |
| BCA, Bank Mandiri | 31 Desember 2026 | Halaman resmi dibuka langsung |
| CIMB Niaga | 31 Januari 2027 | Halaman resmi dibuka langsung |
| BTN | Tidak ditulis bank | Halaman resmi dibuka langsung |
| BRI | 5 Desember 2026, sudah lewat | Halaman resmi dibuka langsung |
| BNI | 30 September 2026, sudah lewat | Halaman resmi dibuka langsung |
| Danamon | 31 Desember 2026 | Kutipan halaman resmi di mesin pencari. Buka manual sebelum demo |
| Maybank, Panin Bank, Permata Bank, UOB Indonesia | Tidak ditulis bank | Kutipan halaman resmi di mesin pencari. Buka manual sebelum demo |

BSI, OCBC, dan bank bjb belum dimasukkan karena promo umumnya sudah berakhir atau angkanya tidak bertanggal. Bunga setelah masa tetap hanya ditulis bila bank mencantumkannya.

## Aturan KPR subsidi (FLPP)

Dicek ke sumber resmi pada 25 Desember 2026. Semua baris berstatus `terverifikasi`.

| Syarat | Nilai | Sumber |
| --- | --- | --- |
| Batas gaji di Jabodetabek | Menikah Rp14 juta, belum menikah Rp12 juta per bulan | [Permen PKP 5/2025](https://peraturan.bpk.go.id/Details/350752/permen-pkp-no-5-tahun-2025), berlaku 22 April 2025 |
| Bunga | Tetap 5% sepanjang tenor. Aturannya juga membolehkan bunga berjenjang | [Kepmen PKP 1722/KPTS/M/2026](https://jdih.pkp.go.id/produk-hukum/kepmen-1722kptsm2026-2026), berlaku 6 Agustus 2026 |
| Tenor maksimal | 40 tahun | Kepmen yang sama |
| Batas harga rumah Jabodetabek | Rp185 juta | Kepmen yang sama, mencabut Kepmen PUPR 689/KPTS/M/2023 |
| Uang muka | Mulai 1% | [BP Tapera](https://www.tapera.go.id/kpr-flpp/). Keputusan yang menetapkan angkanya belum ditemukan |
| Belum punya rumah dan belum pernah menerima subsidi | Wajib | Kepmen yang sama |

- Peserta Tapera yang belum menikah punya batas gaji Rp14 juta. Aplikasi belum menanyakan kepesertaan ini, jadi memakai Rp12 juta.
- Tenor sampai 40 tahun hanya bisa dipilih untuk KPR subsidi. KPR biasa dibatasi 30 tahun.
- Belum ada tanggal akhir atau aturan pengganti untuk 2027. Cek lagi sebelum lomba.

## Batas 30%

Batas cicilan 30% adalah anjuran pengamat, bukan aturan OJK untuk KPR. Simpan sebagai `batas_rasio_bp = 3000` yang bisa diubah pengguna.
