# 05. API untuk website dan alat untuk agen

## Pola umum

- Lapisan rute di `src/rute/` hanya: memeriksa token, memeriksa masukan dengan Zod, memanggil layanan, lalu mengembalikan hasil.
- Semua endpoint kecuali `/api/kesehatan` butuh header `Authorization: Bearer <token>` dari login tamu Supabase.
- Semua aturan ada di `src/layanan/`. Satu fungsi layanan dipakai oleh API dan oleh alat agen.
- Bentuk respons tetap:

```json
{ "ok": true, "data": { } }
{ "ok": false, "kode": "BELUM_DISETUJUI", "pesan": "Raka belum menyetujui pesan ini." }
```

- Kalimat `pesan` ditulis dalam bahasa Indonesia sederhana, karena bisa langsung tampil di layar.
- Setiap permintaan membawa `sebagai` (id pihak yang sedang aktif). Respons disusun untuk pihak itu saja.

## Daftar endpoint

| Metode dan jalur | Kegunaan | Fitur |
| --- | --- | --- |
| `POST /api/rencana` | Buat rencana baru, kosong atau dari contoh demo. Rencana kosong tidak berisi profil dana dan rencana rumah | F12 |
| `DELETE /api/rencana/[id]` | Hapus rencana beserta isinya. Hanya pembuatnya | Privasi |
| `GET /api/rencana/[id]?sebagai=` | Ambil rencana untuk satu pihak | Semua |
| `PUT /api/rencana/[id]/pesta` | Simpan pengaturan pesta (`target_tamu`, `harga_per_tamu`, `biaya_gedung` opsional, `kebutuhan_lain`, `kota_kab`, `batas_tunggu_bulan`) | F4 |
| `PUT /api/rencana/[id]/profil` | Simpan profil dana | F1 |
| `PUT /api/rencana/[id]/kpr` | Simpan rencana KPR | F2 |
| `PUT /api/rencana/[id]/masukan` | Simpan masukan pihak aktif | F5 |
| `POST /api/rencana/[id]/skenario` | Hitung tiga skenario (menyertakan `biaya_gedung`) | F4 |
| `GET /api/rencana/[id]/opsi-vendor` | Opsi vendor simulasi, acuan vendor nyata, dan kombinasi paket yang dinilai terhadap batas anggaran pesta (tanpa `batas_rahasia`) | F7, F8 |
| `GET /api/kpr/subsidi?...` | Cek syarat KPR subsidi | F3 |
| `GET /api/harga?kategori=&kota_kab=` | Ambil data harga beserta sumbernya | F7 |
| `POST /api/rencana/[id]/pesan` | Simpan draf pesan vendor | F8 |
| `POST /api/pesan/[id]/kirim` | Kirim pesan. Butuh header `Idempotency-Key`. Penerima diambil dari draf yang disetujui. Bila email gagal: 502, dan pesan kembali menjadi draf | F8 |
| `GET /api/rencana/[id]/penawaran` | Ambil balasan dan rincian biaya | F9 |
| `POST /api/rencana/[id]/persetujuan` | Setuju, ubah, atau tolak | F11 |
| `POST /api/rencana/[id]/kunci` | Kunci rencana jika dua calon setuju | F11 |
| `POST /api/rencana/[id]/atur-ulang` | Kembalikan data demo ke awal. Ditolak untuk rencana sungguhan | F12 |
| `GET /api/kesehatan` | Cek aplikasi dan basis data | Jaga |

Endpoint agen (`/api/agen/...`, termasuk `POST /api/rencana/[id]/agen/jalankan` yang kini menerima `vendor_ids` atau `vendor_pilihan` hasil pilihan manusia) dibuat peran AI dan memanggil alat di bawah.

## Kontrak alat agen

Skema Zod disimpan di `src/kontrak/alat.ts`. Peran AI memakai skema yang sama untuk mendaftarkan alat ke LangGraph.

| Alat | Masukan | Hasil | Fungsi layanan |
| --- | --- | --- | --- |
| `hitung_skenario` | `rencana_id`, `jumlah_tamu`. Harga dibaca dari basis data, bukan dari LLM | Biaya pesta, sisa dana, bulan menunggu, peringatan | `skenario.hitung` |
| `hitung_kpr` | Semua opsional: harga rumah, DP, pinjaman, tenor, bunga. Diambil dari rencana, kecuali yang ditulis pengguna | Cicilan awal, cicilan lanjut, rasio, dasar hitung | `kpr.hitung` |
| `cek_kpr_subsidi` | Wilayah, gaji, status nikah, punya rumah, harga rumah | Hasil, alasan, sumber, tanggal aturan | `kpr.cekSubsidi` |
| `cari_benturan` | `rencana_id` | Daftar benturan tanpa angka batas rahasia | `masukan.cariBenturan` |
| `susun_vendor` | Kota atau kabupaten, jumlah tamu, batas biaya | Paling banyak 3 kombinasi | `harga.susunVendor` |
| `kirim_permintaan` | `pesan_id`, `kunci_idempoten` | `terkirim` atau kode kesalahan | `pesan.kirim` |
| `baca_penawaran` | `penawaran_id` | Teks balasan apa adanya | `penawaran.ambil` |
| `simpan_biaya` | `penawaran_id`, daftar biaya dengan kutipan | Biaya tersimpan | `penawaran.simpanBiaya` |
| `kunci_rencana` | `rencana_id`, `versi` | `terkunci` atau daftar persetujuan yang kurang | `rencana.kunci` |

Catatan:
- `baca_penawaran` mengembalikan teks mentah. Peran AI yang mengekstrak biaya, lalu `simpan_biaya` memeriksa setiap biaya: `kutipan` wajib ada di `isi_asli`, dan biaya tanpa angka wajib `perlu_ditanyakan`. Bila angkanya tertulis, kode yang menentukan `perlu_ditanyakan` dari tulisan vendor ("sekitar", "mulai dari", "belum fix", atau rentang), bukan AI. Biaya bersyarat dengan angka jelas, seperti lembur lewat pukul 21.00, dianggap pasti.
- `kirim_permintaan` tidak menerima tanda "sudah disetujui" dari agen. Layanan membaca persetujuan dari basis data.
- Setiap pemanggilan alat dicatat di `riwayat_agen`, dengan masukan yang sudah disaring dari batas rahasia.

## Penyaringan per pihak

Fungsi `tampilanUntuk(rencana, pihakAktif)` di `src/layanan/rencana.ts` adalah satu-satunya jalan keluar data rencana.

- `batas_rahasia` pihak lain dihapus dari objek, bukan hanya disembunyikan di layar.
- Benturan ditulis tanpa angka batas, misalnya "Batas Raka lebih rendah dari biaya pesta ini."
- Konteks yang dikirim ke AI juga melewati fungsi ini.

Uji B6 memeriksa respons jaringan, jadi ini harus benar di sisi server.
