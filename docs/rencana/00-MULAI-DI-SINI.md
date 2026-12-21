# Rencana Backend Sejalan

Panduan untuk anggota tim yang memegang peran Backend. Dokumen ini menurunkan [PRD](../acuan/PRD.md) dan [SDLC](../acuan/SDLC.md) menjadi pekerjaan backend yang bisa langsung dikerjakan.

Disusun 21 Desember 2026. Nama produk berganti dari JanjiSama menjadi **Sejalan**, jadi PRD dan SDLC di folder `acuan` masih memakai nama lama. Basis data memakai **Supabase**, menggantikan Neon di PRD draf 3.

## Dua repositori

| Repositori | Isi | Pemegang utama |
| --- | --- | --- |
| Website (Next.js) | Layar, mode demo, dan tampilan status agen | Frontend |
| **sejalan-be** (repo ini) | API, rumus, basis data, vendor simulasi, dan agen | Backend dan AI |

Website memanggil backend lewat HTTP. Rinciannya ada di [01-ARSITEKTUR.md](01-ARSITEKTUR.md).

## Baca dulu: batas pemakaian AI

Guidebook menyebut AI boleh dipakai untuk *brainstorming*, dokumentasi, *debugging*, dan *refactoring*, dan pemakaiannya wajib dideklarasikan. Menulis kode fitur dengan AI **tidak disebut** di daftar itu. Selain itu, logika inti dan arsitektur dilarang dikerjakan pihak luar tim.

Sampai panitia menjawab, pakai Antigravity sebagai teman berpikir, peninjau, dan pencari bug. Kode fitur ditulis sendiri. Prompt di [11-PROMPT-ANTIGRAVITY.md](11-PROMPT-ANTIGRAVITY.md) sudah disusun dengan aturan ini. Setiap pemakaian dicatat di [docs/CATATAN-AI.md](../CATATAN-AI.md).

## Tugas Backend

| Bagian | Fitur PRD | Dokumen |
| --- | --- | --- |
| Memilih teknologi dan menyiapkan repo | Semua | [01](01-ARSITEKTUR.md) |
| Basis data Supabase, migrasi, dan keamanan baris | Semua | [02](02-SKEMA-DATA.md), [08](08-KEAMANAN-DAN-DEMO.md) |
| Status rencana, versi, dan persetujuan | F11 | [03](03-STATUS-DAN-ATURAN.md) |
| Rumus pesta dan KPR | F1–F4 | [04](04-RUMUS.md) |
| API untuk website dan alat untuk agen | Semua | [05](05-API-DAN-ALAT.md) |
| Data harga dan aturan KPR di Jabodetabek | F2, F3, F7 | [06](06-DATA-HARGA-DAN-KPR.md) |
| Vendor simulasi dan pengiriman pesan | F8, F9 | [07](07-VENDOR-SIMULASI.md) |
| Mode demo, batas pemakaian, dan pemisahan data | F12 | [08](08-KEAMANAN-DAN-DEMO.md) |

Alur agen LangGraph dan pembaca penawaran dikerjakan peran AI, sebaiknya di repo ini juga, supaya alat agen bisa memanggil layanan secara langsung.

## Urutan baca

1. Dokumen ini.
2. [09-JADWAL-DAN-TUGAS.md](09-JADWAL-DAN-TUGAS.md), supaya tahu apa yang dikerjakan hari ini.
3. [01](01-ARSITEKTUR.md) dan [02](02-SKEMA-DATA.md), sebelum memilih teknologi dan membuat proyek Supabase.
4. Dokumen lain dibaca saat tugasnya tiba.

## Lima aturan yang tidak boleh dilanggar

1. **Uang selalu bilangan bulat rupiah.** Persen disimpan dalam basis poin, misalnya 7% menjadi `700`.
2. **AI tidak menghitung uang.** Semua angka datang dari fungsi di `src/hitung/`.
3. **Persetujuan berlaku untuk satu versi.** Jika isi rencana berubah, persetujuan lama tidak berlaku.
4. **Pesan vendor hanya terkirim jika persetujuan tercatat di basis data.** Perintah AI saja tidak cukup.
5. **Batas dana rahasia hanya keluar untuk pemiliknya.** Ini berlaku di layar, respons API, dan konteks AI.

## Tanggal penting

| Tanggal | Kejadian |
| --- | --- |
| 22 Des | Gerbang G1: hasil wawancara menentukan ide lanjut atau berubah |
| 24 Des | Rumus pesta dan KPR selesai dan lulus uji |
| 1 Jan malam | Fitur dibekukan |
| 5 Jan, 12.00 | Kode dibekukan, tanda versi `v1.0.0` di kedua repo |
| 6 Jan, 23.59 | Batas pengumpulan. Setelah ini kode tidak boleh diubah |
| 19 Jan | Batas minimal aplikasi tetap aktif |

Guidebook meminta satu tautan repositori publik. Tanyakan ke panitia apakah dua repositori boleh, atau gabungkan sebelum pengumpulan.
