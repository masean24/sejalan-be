# 03. Status rencana dan aturan izin

## Perpindahan status yang sah

| Dari | Ke |
| --- | --- |
| `DRAF` | `MENUNGGU_BATAS` |
| `MENUNGGU_BATAS` | `MENYUSUN_PESAN`, `DRAF` |
| `MENYUSUN_PESAN` | `MENUNGGU_IZIN_KIRIM` |
| `MENUNGGU_IZIN_KIRIM` | `MENUNGGU_BALASAN`, `MENYUSUN_PESAN` |
| `MENUNGGU_BALASAN` | `MEMERIKSA_BIAYA` |
| `MEMERIKSA_BIAYA` | `MENUNGGU_KUNCI`, `MENUNGGU_BATAS` |
| `MENUNGGU_KUNCI` | `TERKUNCI`, `MEMERIKSA_BIAYA` |
| `TERKUNCI` | `DRAF` sebagai versi baru |

Perpindahan lain ditolak. Jika satu langkah gagal, status tidak berubah dan kesalahannya dicatat.

## Di mana aturan dijaga

Aturan yang tidak boleh dilanggar dijaga **dua kali**: di layanan (`src/layanan/`) dan di basis data. Agen atau bug di layanan tidak boleh bisa melewatinya.

| Aturan | Di layanan | Di basis data |
| --- | --- | --- |
| Perpindahan status | `ubahStatus(rencana, ke)` memeriksa tabel di atas | Trigger `before update of status` menolak perpindahan yang tidak ada di daftar |
| Persetujuan per versi | Hanya baris dengan `versi = rencana.versi` yang dihitung | Kolom `versi` wajib, unik per pihak dan objek |
| Versi naik saat isi berubah | Setiap simpan profil, KPR, masukan, atau tamu menaikkan versi | Trigger pada tabel isi menaikkan `rencana.versi` |
| Kirim pesan butuh izin | `kirimPermintaan` memeriksa izin kedua calon | Fungsi SQL `kirim_pesan(pesan_id, kunci)` memeriksa izin dan mengubah status dalam satu transaksi |
| Kirim sekali saja | Kunci idempoten dari klien | `unique (kunci_idempoten)` |
| Susun ulang maksimal 3 kali | Layanan menolak langkah ke-4 | `check (jumlah_susun_ulang <= 3)` |
| Yang dikirim sama dengan yang disetujui | `kirimPesan` memakai saluran dan penerima dari draf. Mengganti tujuan berarti membuat draf baru | - |
| Dana darurat tidak terpakai | `catatPersetujuan` menolak pilihan yang `sanggup_dibayar` bernilai false, dan versi yang belum dihitung | - |
| Rencana terkunci butuh dua calon | `kunciRencana` memeriksa kedua calon menyetujui `objek_id` yang **sama** untuk `rencana_akhir` | Fungsi SQL `kunci_rencana(rencana_id, versi)` |

## Persetujuan per versi

SDLC menulis bahwa persetujuan "dihapus" saat isi berubah. Dalam basis data, cara yang lebih aman adalah **menaikkan versi**. Persetujuan lama tetap tercatat untuk riwayat, tetapi tidak berlaku karena versinya berbeda.

Contoh uji B3:
1. Versi 4: Dina menyetujui `batas_pesta`.
2. Jumlah tamu diubah, versi menjadi 5.
3. Layanan menghitung persetujuan versi 5: belum ada. Layar menampilkan "menunggu Dina dan Raka".

## Siapa yang harus setuju

| Objek | Yang wajib setuju | Keluarga? |
| --- | --- | --- |
| `batas_pesta` | `calon_a` dan `calon_b` | Tidak, hanya memberi masukan |
| `pesan_vendor` | `calon_a` dan `calon_b` | Tidak |
| `rencana_akhir` | `calon_a` dan `calon_b` | Tidak |

Di mode demo, satu pengunjung bisa berganti peran. Pergantian peran tetap tercatat sebagai pihak yang berbeda.

## Kesalahan yang dikembalikan

Gunakan kode kesalahan tetap supaya Frontend dan AI bisa menanganinya.

| Kode | Arti |
| --- | --- |
| `STATUS_TIDAK_SAH` | Perpindahan status tidak ada di daftar |
| `VERSI_BERUBAH` | Pengguna menyetujui versi yang sudah lama |
| `BELUM_DISETUJUI` | Aksi butuh persetujuan yang belum lengkap |
| `SUDAH_TERKIRIM` | Kunci idempoten sudah dipakai |
| `BATAS_SUSUN_ULANG` | Sudah 3 kali menyusun ulang |
| `BATAS_PEMAKAIAN` | Kuota pengunjung hari ini habis |
| `DATA_TIDAK_VALID` | Masukan tidak lolos Zod |
