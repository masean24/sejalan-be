# JanjiSama

Website yang membantu calon pengantin menyepakati pesta yang sanggup dibayar, membongkar biaya vendor yang tersembunyi, dan menjaga rencana KPR rumah pertama.

Product Requirements Document, draf 3, 20 Desember 2026.  
Lomba: Tech League 2026, cabang Software Development (GDGoC IPB University). Nama masih sementara.

> **Status.** Arah produk sudah disusun, tetapi masalahnya belum diuji ke calon pengguna. Keputusan akhir diambil setelah wawancara (bagian 11).

## 1. Masalah

Pasangan yang akan menikah harus menentukan besar pesta sambil menghadapi keinginan dua keluarga. Dua hal sering terlambat terlihat: **biaya tambahan vendor** yang tidak ada di brosur, dan **dampak pesta ke KPR rumah pertama**. Pesta yang membengkak mengurangi uang muka. Uang muka yang lebih kecil membuat cicilan lebih besar selama bertahun-tahun.

Perencana nikah membagi anggaran dan kalkulator KPR menghitung cicilan. Dalam pencarian terbatas kami, belum ada alat Indonesia yang menghubungkan keduanya, meminta penawaran vendor, lalu membantu pasangan sepakat.

### Bukti yang sudah dicek

- Sekitar 1,48 juta pernikahan tercatat pada 2024 [1].
- Survei Bridestory akhir 2025 terhadap 5.000 calon pengantin: 39,9% menyiapkan Rp250–500 juta, dan 42% mengundang 101–300 tamu [2]. Cara memilih respondennya tidak dijelaskan.
- 9,29 juta rumah tangga (12,39%) belum memiliki rumah sendiri pada Maret 2026 [3]. Data ini tidak khusus pasangan baru.

**Bukti yang belum ada:** besar biaya tersembunyi vendor di Indonesia, dan seberapa sering biaya pesta menunda pembelian rumah. Keduanya dicari lewat wawancara.

## 2. Ringkasan 5W1H

| Bagian | Isi |
| --- | --- |
| What | Ruang kesepakatan biaya nikah yang terhubung dengan rencana KPR. |
| Who | Satu pengguna utama: pasangan pekerja usia 24–30 tahun di Jabodetabek, menikah dalam 6–18 bulan, dan berencana mengambil KPR pertama. |
| Why | Uang muka pesta sering dibayar sebelum biaya sebenarnya dan dampaknya ke KPR terlihat. |
| When | Sebelum membayar uang muka gedung atau vendor. |
| Where | Di website, untuk membandingkan penawaran dan skenario berdampingan. |
| How | Agen menghitung pesta dan KPR, meminta penawaran, membongkar biaya tambahan, lalu menyusun ulang rencana. Kedua calon pengantin menyetujui langkah penting. |

## 3. Alur utama

1. **Isi kondisi.** Tabungan, gaji, dana darurat, dan target rumah.
2. **Susun KPR.** Agen membandingkan uang muka, tenor, dan jenis KPR.
3. **Setujui batas** (persetujuan manusia). Kedua calon menyetujui prioritas dan batas pesta.
4. **Minta harga** (persetujuan manusia). Pesan ke vendor diperiksa sebelum dikirim.
5. **Bongkar biaya.** Agen menemukan biaya tambahan dan menyusun ulang.
6. **Kunci rencana** (persetujuan manusia). Kedua calon menyetujui versi akhir.

Agen berhenti di setiap titik persetujuan manusia sampai ada jawaban. Keluarga bisa memberi masukan lewat tautan, tetapi tidak wajib.

### Contoh kasus untuk demo

Semua angka adalah contoh. Tabungan Rp180 juta dengan Rp30 juta sebagai dana darurat, sehingga **Rp150 juta boleh dipakai**. Gaji gabungan Rp13,5 juta dan setoran Rp5 juta per bulan. Target rumah Rp500 juta: uang muka 20% (Rp100 juta) dan biaya awal Rp30 juta. Batas tunggu 20 bulan. Katering Rp200 ribu per tamu, dan kebutuhan pesta lainnya Rp60 juta.

| Kejadian | Biaya pesta | Sisa dana | Dana awal KPR siap |
| --- | --- | --- | --- |
| Keluarga meminta 500 tamu | Rp160 juta | Kurang Rp10 juta | Tidak sanggup dibayar |
| Agen mengusulkan 300 tamu, sesuai harga brosur | Rp120 juta | Rp30 juta | 20 bulan, sesuai batas |
| Penawaran masuk. Agen menemukan **Rp15 juta biaya tambahan** | Rp135 juta | Rp15 juta | 23 bulan, lewat batas |
| Agen menyusun ulang: 250 tamu, tanpa lembur | Rp120 juta | Rp30 juta | 20 bulan, sesuai batas |

Biaya tambahan: layanan dan pajak 15% dari katering (Rp9 juta), listrik Rp2,5 juta, dan lembur Rp3,5 juta.

### Gambaran layar utama

```text
Rencana Dina & Raka                          Dina setuju, menunggu Raka

Harga brosur: Rp120 juta         Pilihan yang tersedia
Biaya sebenarnya: Rp135 juta     [ ] 200 tamu, tanpa lembur
  Layanan dan pajak: Rp9 juta        Pesta Rp108,5 juta, KPR siap 18 bulan
  Listrik: Rp2,5 juta            [x] 250 tamu, tanpa lembur
  Lembur: Rp3,5 juta                 Pesta Rp120 juta, KPR siap 20 bulan
Rencana KPR                      [ ] 300 tamu, dengan lembur
  Uang muka 20%, 20 tahun            Pesta Rp135 juta, KPR siap 23 bulan
  Cicilan Rp3,1 juta,
  lalu Rp4 juta                  (Setujui sebagai Raka)  (Ubah syarat)
```

Sketsa isi layar, bukan desain final. Nama dan angka fiktif.

## 4. Rencana KPR

KPR adalah bagian inti, bukan kalkulator tambahan. Agen memakainya untuk menentukan berapa biaya pesta yang masih aman.

### Mengapa tidak cukup mengecilkan uang muka?

Dengan pesta Rp120 juta, rumah Rp500 juta, dan tenor 20 tahun, pilihannya seperti ini:

| Uang muka | Dana awal | Siap dalam | Cicilan masa promo | Cicilan setelah promo | Hasil |
| --- | --- | --- | --- | --- | --- |
| 10% | Rp80 juta | 10 bulan | Rp3,49 juta (25,8%) | Rp4,51 juta (33,4%) | Lewat batas 30% |
| 15% | Rp105 juta | 15 bulan | Rp3,30 juta (24,4%) | Rp4,26 juta (31,6%) | Lewat batas 30% |
| **20%** | Rp130 juta | 20 bulan | Rp3,10 juta (23,0%) | Rp4,01 juta (29,7%) | **Sesuai batas** |

Persentase dihitung dari gaji gabungan Rp13,5 juta. Asumsi contoh: bunga tetap 7% selama 3 tahun, lalu 11%. Bunga nyata berbeda di tiap bank dan bisa berubah.

**Artinya:** uang muka kecil membuat rumah lebih cepat didapat, tetapi cicilannya bisa memberatkan saat masa promo berakhir. Karena itu, agen mengusulkan perubahan pesta, bukan langsung memotong uang muka.

### Dua jenis KPR

|  | KPR biasa | KPR subsidi (FLPP) |
| --- | --- | --- |
| **Bunga** | Tetap selama masa promo, lalu mengikuti bank | Tetap 5% sepanjang tenor [4] |
| **Uang muka** | Ditentukan bank. BI mengizinkan pembiayaan sampai 100% untuk bank yang memenuhi syarat, hingga akhir 2027 [5] | Mulai 1% [4] |
| **Tenor** | Ditentukan bank | Sumber berbeda: 20 tahun [4], dan ada laporan sampai 40 tahun. **Harus dicek ke BP Tapera.** |
| **Syarat gaji** | Ditentukan bank | Pasangan menikah: maksimal Rp14 juta di Jabodetabek [6] |
| **Peran di produk** | Perbandingan uang muka, tenor, dan kenaikan bunga | Cek awal syarat, lalu simulasi cicilan |

### Aturan fitur KPR

- **Selalu uji kenaikan bunga.** Skenario dinilai dari cicilan setelah promo, bukan cicilan awal yang terlihat murah.
- **Batas cicilan 30% bisa diubah pengguna.** Angka ini anjuran pengamat [7], bukan aturan OJK untuk KPR.
- **Utang lain ikut dihitung,** termasuk cicilan kendaraan, paylater, atau pinjaman untuk pesta.
- **Biaya awal terpisah dari uang muka.** Contohnya pajak, notaris, dan biaya bank. Pengguna bisa mengubah perkiraannya.
- **Bunga dan syarat menampilkan sumber serta tanggal,** dan disimpan sebagai data yang mudah diperbarui.
- **Hasilnya perkiraan.** Produk tidak mengajukan KPR, tidak menjanjikan persetujuan, dan tidak menyarankan bank tertentu.

## 5. Kebutuhan fitur

P0 wajib ada saat pengumpulan. P1 dikerjakan hanya jika semua P0 sudah stabil.

| Kode | Fitur | Dianggap selesai jika |  |
| --- | --- | --- | --- |
| F1 | **Profil dana.** Tabungan, gaji, setoran, utang, dana darurat, dan target rumah. | Dana darurat tidak pernah terpakai oleh skenario. | P0 |
| F2 | **Rencana KPR biasa.** Uang muka, tenor, bunga promo, dan bunga setelahnya. | Cicilan sebelum dan sesudah promo sama dengan hitungan pembanding. | P0 |
| F3 | **Cek KPR subsidi.** Syarat gaji Jabodetabek dan kepemilikan rumah. | Hasilnya "mungkin memenuhi", "tidak memenuhi", atau "perlu dicek", beserta alasannya. | P0 |
| F4 | **Tiga skenario.** Pesta, sisa dana, waktu dana awal siap, dan cicilan. | Semua angka ikut berubah saat pesta atau KPR diubah. | P0 |
| F5 | **Masukan terpisah.** Hal wajib, hal yang bisa ditawar, dan batas dana rahasia. | Batas rahasia tidak muncul di layar atau pesan pihak lain. Masukan keluarga bisa dilewati. | P0 |
| F6 | **Pencari benturan.** Menjelaskan syarat yang tidak bisa terpenuhi bersama. | Setiap benturan menyebut syarat dan hitungannya. | P0 |
| F7 | **Data harga.** Rumah, tanah, gedung, katering, dan WO di Jabodetabek. | Setiap harga menampilkan kota atau kabupaten, sumber, tanggal, dan status. | P0 |
| F8 | **Permintaan penawaran.** Pesan dan daftar biaya yang harus ditanyakan. | Tidak ada pesan terkirim tanpa persetujuan. | P0 |
| F9 | **Pembongkar biaya.** Menghitung biaya sebenarnya dari balasan vendor. | Setiap biaya menunjuk ke kalimat asalnya. Yang tidak jelas ditandai "perlu ditanyakan". | P0 |
| F10 | **Susun ulang.** Agen bereaksi saat harga, syarat, atau bunga berubah. | Usulan baru muncul beserta alasannya. | P0 |
| F11 | **Persetujuan berdua.** Setuju, ubah, tolak, atau kembalikan versi. | Rencana terkunci hanya setelah dua calon setuju. Status aman saat halaman dimuat ulang. | P0 |
| F12 | **Mode demo.** Contoh siap pakai tanpa login. | Data tiap pengunjung terpisah dan bisa diatur ulang. | P0 |
| F13 | **Ringkasan keluarga.** PDF berisi pilihan dan alasannya. | Sama dengan versi terkunci, tanpa batas rahasia. | P1 |
| F14 | **Tahan tanggal 24 jam.** Simulasi pemesanan sementara. | Bisa dibatalkan dan berakhir otomatis. | P1 |

**Di luar lingkup:** pembayaran, pemesanan sungguhan, pengajuan KPR ke bank, investasi, kredit mobil, undangan digital, dan daftar tamu.

## 6. Peran AI dan manusia

Tujuan yang diberikan ke agen: cari rencana yang memenuhi syarat wajib, menjaga dana darurat, tidak melewati batas tunggu, dan menjaga cicilan setelah promo. Agen memilih langkah dan alatnya sendiri, lalu mengulang jika keadaan berubah.

| Alat agen | Kegunaan | Perlu izin? |
| --- | --- | --- |
| Hitung skenario | Biaya pesta, sisa dana, dan waktu dana awal siap | Tidak |
| Hitung KPR | Cicilan sebelum dan sesudah promo, serta rasio cicilan | Tidak |
| Cek KPR subsidi | Mencocokkan kondisi pasangan dengan syarat | Tidak |
| Cari benturan | Memeriksa syarat yang tidak bisa dipenuhi bersama | Tidak |
| Cari dan susun vendor | Memilih kombinasi vendor sesuai batas biaya | Tidak |
| Kirim permintaan | Menghubungi vendor simulasi | **Ya** |
| Baca penawaran | Mengambil harga dan biaya tambahan dari balasan | Tidak |
| Kunci rencana | Menyimpan versi akhir dan riwayatnya | **Ya, dua calon** |

> **AI tidak pernah menghitung uang.** Semua angka berasal dari kode yang diuji:

> Sisa dana = tabungan − dana darurat − biaya pesta  
> Dana awal KPR = uang muka + biaya awal  
> Bulan menunggu = (dana awal KPR − sisa dana) ÷ setoran bulanan, dibulatkan ke atas, minimal nol  
> Cicilan = P × i ÷ (1 − (1 + i)^(−n)), dengan P pinjaman, i bunga per bulan, dan n jumlah bulan  
> Setelah promo: rumus yang sama dengan sisa pinjaman, bunga baru, dan sisa bulan  
> Rasio cicilan = semua cicilan ÷ gaji gabungan

> Penyederhanaan: setoran dan gaji dianggap tetap, kenaikan harga rumah tidak dihitung, dan uang amplop tidak dianggap dana pasti. Ketiganya ditulis di layar.

### Kalau terjadi masalah

- **Dua calon berbeda pendapat:** agen menunjukkan titik perbedaannya dan menawarkan jalan tengah. Agen tidak memilih pemenang.
- **Vendor tidak membalas:** agen mengusulkan vendor lain.
- **Balasan vendor berisi perintah untuk AI:** isinya diperlakukan sebagai data dan tidak bisa memicu tindakan.
- **Layanan AI gagal:** pindah ke model cadangan. Jika tetap gagal, tampilkan rekaman contoh dengan label jelas. Hitungan pesta dan KPR tetap berjalan.

## 7. Data harga dan bunga

Pencarian data dikerjakan anggota backend, dengan cakupan Jabodetabek: Jakarta, Bogor, Depok, Tangerang, dan Bekasi. Harga antardaerah bisa jauh berbeda, jadi setiap harga wajib mencatat kota atau kabupatennya. Daerah yang datanya belum ada ditandai "belum ada data", bukan diisi harga daerah lain.

| Kebutuhan | Sumber |
| --- | --- |
| Rumah | Isian pengguna dari iklan atau brosur, dan penawaran pengembang. Rumah123 melarang scraping [8]. |
| Tanah | Peta nilai tanah BHUMI milik ATR/BPN [9], dilihat manual. Izin pemakaian datanya perlu dicek. |
| Vendor | Rentang harga nyata yang dikumpulkan manual. Nama vendor di demo disamarkan dan diberi label simulasi. |
| Bunga KPR | Halaman resmi bank, dicatat bersama tanggalnya. Jangan memakai angka dari blog. |
| Syarat subsidi | BP Tapera dan Kementerian PKP: batas gaji, harga rumah, dan tenor terbaru. |

## 8. Rancangan teknis awal

| Bagian | Isi |
| --- | --- |
| Website | Next.js, React, TypeScript, dan Tailwind CSS, dihosting di Vercel |
| Agen | LangGraph, dengan titik henti yang tersimpan di basis data |
| Model | Gemini 3.8 Flash, dengan satu model cadangan |
| Data | Neon Postgres dan Drizzle ORM |
| Pemeriksaan | Zod untuk keluaran AI, dan pengujian otomatis untuk rumus |
| Data utama | Pasangan, masukan, rencana KPR, aturan bunga, vendor, penawaran, skenario, persetujuan, dan riwayat agen |

**Lima layar:** (1) beranda dan contoh siap pakai, (2) profil dan masukan, (3) skenario pesta dan KPR, (4) penawaran dan biaya sebenarnya, (5) persetujuan dan riwayat agen.

**Privasi:** batas rahasia tidak dimasukkan ke konteks AI saat menulis untuk pihak lain. Pihak lain tetap mungkin menebaknya, dan pengguna diberi tahu. Demo hanya memakai data fiktif.

## 9. Ukuran keberhasilan

Semua angka berikut adalah target, belum ada hasil pengujian.

| Yang diukur | Target sebelum pengumpulan |
| --- | --- |
| Hitungan pesta dan KPR | 30 dari 30 kasus uji benar, selisih cicilan maksimal Rp1.000 |
| Biaya tambahan yang ditemukan | Minimal 90% dari 20 balasan vendor contoh, tanpa mengarang biaya |
| Kebocoran batas rahasia | 0 dari 20 percobaan |
| Tindakan tanpa izin | 0 pesan terkirim tanpa persetujuan |
| Kejelasan hasil | 4 dari 5 penguji bisa menjelaskan ulang dampak pesta ke cicilan |
| Kestabilan demo | Alur lengkap berhasil 10 kali berturut-turut |

## 10. Pembagian peran untuk empat orang

| Bagian | Isi |
| --- | --- |
| Backend | Pencarian harga dan bunga, basis data, dan simulasi vendor |
| AI | Agen, alat, pembaca penawaran, dan persetujuan |
| Frontend | Lima layar, mode demo, dan poster |
| Produk | Wawancara, rumus dan kasus uji KPR, proposal, README, dan video |

## 11. Pengujian ide dan jadwal

Kami mewawancarai 5 pasangan yang akan atau baru menikah. Ide dilanjutkan jika minimal 3 mengalami benturan soal biaya **atau** terkejut oleh biaya tambahan vendor. Tanyakan juga apakah pesta memengaruhi rencana KPR mereka.

| Tanggal | Target |
| --- | --- |
| 20–22 Des | Wawancara dan keputusan ide. Sambil menunggu: siapkan proyek, rumus pesta, dan rumus KPR. |
| 23–24 Des | Data harga, data bunga, dan 20 balasan vendor contoh |
| 25–28 Des | Alur utama berjalan dari pengisian sampai penawaran (F1–F9) |
| 29 Des–1 Jan | Susun ulang, persetujuan berdua, dan mode demo (F10–F12) |
| 2–4 Jan | Uji pengguna, proposal, poster, README, dan surat orisinalitas. **Pendaftaran ditutup 4 Januari** |
| 5 Jan | Rekam video dan periksa semua berkas |
| 6 Jan | **Batas pengumpulan, 23.59 WIB** |

## 12. Risiko terbesar

| Risiko | Cara menghadapinya |
| --- | --- |
| Aturan atau bunga KPR salah | Ambil dari sumber resmi, tampilkan tanggal, dan sebut hasilnya perkiraan. |
| Biaya tersembunyi dianggap rekayasa demo | Kumpulkan contoh penawaran nyata saat wawancara, dengan izin dan nama disamarkan. |
| Dianggap "cukup pakai ChatGPT" | Tunjukkan masukan terpisah, persetujuan berdua, dan rumus yang teruji. |
| Pesaing perencana nikah ber-AI, seperti DaVinci dan BridePlan [10] | Fokus pada biaya sebenarnya dan dampak ke KPR. Coba langsung fitur pesaing. |
| Fitur terlalu banyak | Jika tertinggal pada 28 Desember, sederhanakan F3 dan F5 lebih dulu. Jangan korbankan F2 dan F9–F11. |

## 13. Keputusan yang masih terbuka

1. Apakah biaya tersembunyi menjadi pesan utama, dengan KPR sebagai dampaknya?
2. Apakah batas dana rahasia masuk versi lomba?
3. Apakah nama JanjiSama dipakai setelah domain dan mereknya dicek?

## Sumber

1. MerahPutih, mengutip BPS. [Angka pernikahan di Indonesia terus menurun](https://www.merahputih.com/post/read/angka-pernikahan-di-indonesia-terus-menurun-bps-catat-terendah-dalam-satu-dekade).
2. Medcom, 23 Januari 2026, mengutip Bridestory. [Survei tren pernikahan 2026](https://www.medcom.id/gaya/family/yKXe4A7N-survei-november-2026-jadi-bulan-paling-populer-untuk-gelar-pernikahan).
3. Katadata, mengutip BPS. [Sembilan juta keluarga belum punya rumah](https://katadata.co.id/berita/nasional/6a7dc9b66d4ba/sembilan-juta-keluarga-belum-punya-rumah-18-juta-belum-tinggal-di-rumah-layak).
4. Medcom, 2 Maret 2026. [Rumah subsidi 2026: bunga 5% dan syarat FLPP](https://www.medcom.id/properti/news-properti/4KZQOZ6k-rumah-subsidi-2026-bunga-5-dan-syarat-terbaru-flpp).
5. Katadata, 21 Oktober 2026. [BI perpanjang KPR 100% sampai Desember 2027](https://katadata.co.id/finansial/keuangan/6ad897b48bdff/bi-perpanjang-kpr-100-dan-dp-0-kendaraan-bermotor-sampai-desember-2027).
6. detikJabar, 20 Juni 2026. [Batas gaji rumah subsidi per zona](https://www.detik.com/jabar/berita/d-8539578/aturan-baru-rumah-subsidi-warga-bergaji-rp14-juta-kini-masuk-kategori-mbr).
7. detikProperti, 8 Januari 2026. [Batas ideal cicilan KPR](https://www.detik.com/properti/kepemilikan-rumah/d-8297228/berapa-cicilan-kpr-yang-masih-aman-ini-batas-idealnya/amp).
8. Rumah123. [Ketentuan penggunaan](https://www.rumah123.com/en/terms-of-use/).
9. Metro TV. [Cara cek nilai tanah lewat BHUMI ATR/BPN](https://www.metrotvnews.com/read/kewCjw7l-cara-cek-nilai-tanah-secara-online-lewat-platform-bhumi-atr-bpn).
10. [DaVinci](https://www.davinciplanner.com/) dan [BridePlan](https://planner.bridehavior.com/), berdasarkan klaim di situs masing-masing.
