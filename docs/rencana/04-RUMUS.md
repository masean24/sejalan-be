# 04. Rumus pesta dan KPR

Semua rumus ditulis sebagai fungsi murni di `src/hitung/`: tanpa basis data, tanpa jaringan, dan tanpa AI. Masukan dan keluaran berupa bilangan bulat rupiah.

## Rumus pesta

```text
biaya pesta     = jumlah tamu x harga per tamu + biaya gedung + kebutuhan lain + biaya tambahan
sisa dana       = tabungan - dana darurat - biaya pesta
dana awal KPR   = uang muka + biaya awal
uang muka       = harga rumah x uang_muka_bp / 10000
bulan menunggu  = ceil((dana awal KPR - sisa dana) / setoran), minimal 0
batas anggaran  = min(tabungan - dana darurat, tabungan - dana darurat + setoran x batas tunggu - dana awal KPR)
```

`biaya gedung` bernilai default `0` agar rencana lama tetap kompatibel. Pada data contoh demo, Rp60 juta non-katering dipecah menjadi `biaya gedung` Rp25 juta + `kebutuhan lain` Rp35 juta sehingga total brosur 300 tamu tetap Rp120 juta (`hitungBatasAnggaranPesta` untuk demo H1 juga tepat Rp120 juta).

- Jika `sisa dana < 0`, skenario **tidak sanggup dibayar**. Kembalikan selisihnya.
- Jika dana awal belum cukup dan setoran 0, kembalikan "belum bisa dihitung" (`null`), bukan angka tak terhingga.
- Hitung `ceil` dengan bilangan bulat: `Math.floor((kurang + setoran - 1) / setoran)`. Jangan memakai `Math.ceil` pada hasil pembagian desimal.
- Persen dari uang: kalikan dulu, lalu bagi, lalu bulatkan sekali di akhir.

## Rumus KPR

```text
i = bunga tahunan / 12
n = jumlah bulan
cicilan = P x i / (1 - (1 + i)^-n)
jika i = 0, cicilan = P / n
```

Setelah promo:
1. Hitung cicilan promo dari pinjaman penuh dan seluruh tenor.
2. Hitung sisa pinjaman setelah `k` bulan promo: `P(1+i)^k - A((1+i)^k - 1)/i`.
3. Hitung cicilan baru dari sisa pinjaman, bunga lanjut, dan sisa bulan.

Bulatkan cicilan ke rupiah terdekat hanya di hasil akhir.

```text
rasio cicilan = (cicilan KPR + cicilan lain) / gaji gabungan
```

Skenario dinilai dari **cicilan setelah promo**, bukan cicilan awal.

## Cek KPR subsidi

Masukan: wilayah, gaji gabungan, status nikah, sudah punya rumah atau belum, dan harga rumah. Keluaran salah satu dari:

| Hasil | Kapan |
| --- | --- |
| `mungkin_memenuhi` | Semua syarat di `aturan_kpr` terpenuhi |
| `tidak_memenuhi` | Minimal satu syarat jelas tidak terpenuhi |
| `perlu_dicek` | Aturan berstatus `perlu_dicek`, atau datanya kurang |

Setiap hasil membawa alasan, sumber, dan tanggal aturan. Produk tidak menjanjikan persetujuan bank.

## Kasus uji wajib

Angka ini sudah dihitung ulang dengan kode pada 21 Desember 2026. Contoh dasar: tabungan Rp180 juta, dana darurat Rp30 juta, setoran Rp5 juta, gaji gabungan Rp13,5 juta, rumah Rp500 juta, uang muka 20%, biaya awal Rp30 juta. Dana awal KPR Rp130 juta.

| Kode | Masukan | Hasil yang benar |
| --- | --- | --- |
| H1 | Pesta Rp120.000.000 | Sisa Rp30.000.000, **20 bulan**, bukan 21 |
| H2 | Pesta Rp135.000.000 | Sisa Rp15.000.000, 23 bulan |
| H3 | Pesta Rp160.000.000 | Tidak sanggup, kurang Rp10.000.000 |
| H4 | Pinjaman Rp400 juta, 20 tahun, 7% tiga tahun, lalu 11% | Rp3.101.196, lalu Rp4.008.736. Rasio 23,0% lalu 29,7% |
| H5 | Pinjaman Rp450 juta, syarat sama | Rp3.488.845, lalu Rp4.509.828. Rasio 33,4%, lewat batas |
| H6 | Pinjaman Rp120 juta, bunga 0%, 10 tahun | Rp1.000.000, tanpa galat bagi nol |
| H7 | Setoran Rp0, dana awal belum cukup | "Belum bisa dihitung" |
| H8 | Menikah, Kab. Bogor, gaji Rp14 juta, belum punya rumah | Lolos syarat gaji (data acuan: batas Rp14 juta) |
| H9 | Menikah, Kota Bekasi, gaji Rp15 juta, belum punya rumah | Tidak memenuhi, gaji di atas batas Rp14 juta |

Angka tambahan dari demo, untuk menguji rumus biaya pesta (katering Rp200 ribu per tamu, kebutuhan lain Rp60 juta):

| Kasus | Biaya pesta | Bulan menunggu |
| --- | --- | --- |
| 500 tamu, harga brosur | Rp160.000.000 | Tidak sanggup |
| 300 tamu, harga brosur | Rp120.000.000 | 20 |
| 300 tamu + layanan dan pajak 15% dari katering + listrik Rp2,5 juta + lembur Rp3,5 juta | Rp135.000.000 | 23 |
| 250 tamu + layanan dan pajak + listrik, tanpa lembur | Rp120.000.000 | 20 |
| 200 tamu + layanan dan pajak + listrik, tanpa lembur | Rp108.500.000 | 18 |
| 250 tamu, harga brosur | Rp110.000.000 | 18 |
| 200 tamu, harga brosur | Rp100.000.000 | 16 |
| KPR Rp425 juta, syarat H4 | Rp3.295.020, lalu Rp4.259.282 (31,6%) | |

## Menuju 30 kasus

PRD meminta 30 kasus. Sisanya dibuat bersama peran Produk:

- 6 kasus batas: tepat 0 bulan, sisa dana tepat sama dengan dana awal, setoran lebih besar dari kekurangan, tamu 0, gaji 0, cicilan lain besar.
- 5 kasus KPR: tenor 5, 10, dan 30 tahun, tanpa promo, serta promo sepanjang tenor.
- 4 kasus subsidi: status belum menikah, sudah punya rumah, harga rumah di atas batas, dan aturan berstatus `perlu_dicek`.
- 6 kasus dari wawancara, dengan angka disamarkan.

Toleransi: selisih cicilan maksimal Rp1.000 dibanding kalkulator pembanding yang dicatat sumbernya. Kasus H1–H9 harus tepat sama.
