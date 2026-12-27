# Panduan Integrasi & Handoff Backend → Frontend (`sejalan-be` → `sejalan-fe`)

- **Tanggal Pembaruan:** 27 Desember 2026
- **Status Backend:** **SIAP INTEGRASI** (Kontrak API **v2.4.0** — lihat catatan terbaru di bawah; endpoint dasar v2.2.0–v2.3.0 tetap kompatibel mundur)
- **Base URL Produksi (Publik, Region Singapore `sin1`):** `https://sejalan-be.vercel.app`
  - Cek Kesehatan: `GET https://sejalan-be.vercel.app/api/kesehatan`
  - JSON Schema Otomatis (Zod): `GET https://sejalan-be.vercel.app/api/kontrak`
- **Base URL Lokal (opsional):** `http://localhost:8787`
- **Proyek Supabase Aktif (`sejalan`, Singapore):** `https://chsbukpwomjynfmhomge.supabase.co` *(minta `SUPABASE_PUBLISHABLE_KEY` secara privat ke Raihan — jangan pernah memakai `SUPABASE_SECRET_KEY` di Frontend)*

> **Pembaruan Kontrak v2.4.0 (27 Desember 2026 — Opsi Vendor Sebelum Chat & `biaya_gedung`):**
> - **Kolom aditif `biaya_gedung` (integer rupiah, default `0`):**
>   - Rumus biaya pesta: `jumlah_tamu * harga_per_tamu + biaya_gedung + kebutuhan_lain + biaya_tambahan`.
>   - Rencana contoh (`POST /api/rencana` `{ contoh: true }`) memecah Rp60 juta non-katering menjadi `biaya_gedung: 25_000_000` dan `kebutuhan_lain: 35_000_000` (total brosur 300 tamu tetap Rp120 juta, 20 bulan).
>   - `POST /api/rencana`, `PUT /api/rencana/:id/pesta`, dan `POST /api/rencana/:id/skenario` menerima `biaya_gedung` (opsional; bila tidak dikirim saat `PUT /pesta`, nilai lama dipertahankan). Perubahan `biaya_gedung` ikut menaikkan `versi` rencana (Uji B3).
>   - `GET /api/rencana/:id`, `detail_hitung` pada tiap skenario, dan `GET /api/rencana/:id/ringkasan-keluarga` ikut menyertakan `biaya_gedung`.
> - **Endpoint baru `GET /api/rencana/:id/opsi-vendor?kategori=&jumlah_tamu=` (wajib Bearer auth):**
>   - Mengembalikan `batas_anggaran_pesta`, `harga_per_tamu_rencana`, `biaya_gedung_rencana`, `kebutuhan_lain_rencana`, `kandidat_simulasi[]` (tiap item berisi `masuk_kriteria`, `alasan_kriteria`, rentang perkiraan, `bisa_ditanyai_bersama`), `acuan_vendor_nyata[]` (termasuk `gedung`, `katering`, dll. bersumber URL nyata), dan `kombinasi_paket[]`. Tidak pernah membocorkan `batas_rahasia`.
> - **Human memilih vendor sebelum agen menulis draf (`POST /api/rencana/:id/agen/jalankan`):**
>   - Kini menerima **`vendor_ids`** (`string[]`, 1–3 UUID vendor simulasi di kota rencana; >1 khusus katering simulasi di rencana contoh) **atau** **`vendor_pilihan`** (`{ vendor_nama, kategori?, saluran?, email_tujuan? }`, wajib `email_tujuan` bila `saluran === "email_resend"`). Keduanya saling eksklusif (`400` bila dikirim bersamaan). Tanpa keduanya, perilaku lama (`jumlah_vendor`) tetap berjalan.
>   - Untuk kategori `gedung`, teks draf otomatis menanyakan sewa venue/gedung, durasi, charge katering luar (corkage), listrik/genset, lembur, dan parkir.
> - **Migrasi database:** `supabase/migrations/202612270001_biaya_gedung.sql` (aditif, kompatibel mundur; backend punya fallback bila kolom belum aktif).

> **Dokumen Handoff Sebelumnya (23 Desember 2026):**
> - **[`docs/HANDOFF-FE-BALASAN-2026-12-23.md`](./HANDOFF-FE-BALASAN-2026-12-23.md)** — **Balasan resmi audit tim FE** (4 perbaikan selesai + bukti tes, sinkronisasi 60 baris `public.harga` Supabase, dan penegasan pembagian peran kembali ke BE Engineer).
> - **[`docs/HANDOFF-PERUBAHAN-TIM-2026-12-23.md`](./HANDOFF-PERUBAHAN-TIM-2026-12-23.md)** — Ringkasan penuh seluruh perubahan BE v0.5.0 (Kontrak v2.2.0) & FE branch `fitur/agen-v2-mode-nyata`, panduan demo 2 perangkat, Portal Cosplay Vendor, dan setup Email Resend.
> - **[`docs/HANDOFF-FE-2026-12-23.md`](./HANDOFF-FE-2026-12-23.md)** — Referensi kontrak endpoint v2.0.0, SSE streaming, dan payload katalog/komparasi hunian.

> Dokumen ini **sudah lengkap dari A–Z** untuk tim Frontend (`Next.js`) mulai integrasi dari nol: setup `.env.local`, autentikasi tanpa login, pembungkus `fetch`, aturan format angka, diagram status (*state machine*), daftar seluruh endpoint beserta payload & responsnya, kode galat, hingga pemetaan ke 5 layar UI + rubrik Guidebook.

---

## 1. Quickstart Setup di Next.js Frontend (5 Menit Jalan)

### 1.1 Environment Variables FE (`.env.local`)
```env
NEXT_PUBLIC_API_URL=https://sejalan-be.vercel.app
NEXT_PUBLIC_SUPABASE_URL=https://chsbukpwomjynfmhomge.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<minta secara privat ke Raihan>
```

> **Penting soal CORS:** `http://localhost:3000` sudah langsung diizinkan oleh Backend produksi. Begitu Frontend sudah di-deploy ke Vercel (misal `https://sejalan.vercel.app`), **kirim URL Frontend ke Raihan** untuk ditambahkan ke `ASAL_WEBSITE` di Vercel BE agar browser tidak kena blokir CORS.

### 1.2 Sesi Tanpa Login (`Supabase Anonymous Sign-In`)
Sesuai Guidebook Hal. 9, 17, 18, aplikasi **tidak memakai form daftar/login email & kata sandi**. Saat pengunjung membuka website, panggil `signInAnonymously()` sekali, lalu kirim `access_token` di header `Authorization: Bearer <token>`:

```ts
// lib/api.ts
import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
);

const API_URL = process.env.NEXT_PUBLIC_API_URL!;

export async function ambilTokenSesi(): Promise<string> {
  const { data: sesiSaatIni } = await supabase.auth.getSession();
  if (sesiSaatIni.session?.access_token) {
    return sesiSaatIni.session.access_token;
  }
  const { data, error } = await supabase.auth.signInAnonymously();
  if (error || !data.session) {
    throw new Error('Gagal membuat sesi tamu otomatis.');
  }
  return data.session.access_token;
}

export async function panggilApi<T>(
  jalur: string,
  opsi: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    publik?: boolean;
    idempotencyKey?: string;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (!opsi.publik) {
    headers.Authorization = `Bearer ${await ambilTokenSesi()}`;
  }
  if (opsi.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (opsi.idempotencyKey) {
    headers['Idempotency-Key'] = opsi.idempotencyKey;
  }

  const res = await fetch(`${API_URL}${jalur}`, {
    method: opsi.method ?? 'GET',
    headers,
    body: opsi.body !== undefined ? JSON.stringify(opsi.body) : undefined,
  });

  const json = await res.json();
  if (!res.ok || !json.ok) {
    const err = new Error(json.pesan ?? 'Terjadi kesalahan pada server.') as Error & {
      kode?: string;
      status?: number;
    };
    err.kode = json.kode;
    err.status = res.status;
    throw err;
  }
  return json.data as T;
}
```

### 1.3 Format Respons Seragam
- **Sukses:** `{ "ok": true, "data": { ... } }`
- **Gagal:** `{ "ok": false, "kode": "BELUM_DISETUJUI", "pesan": "Raka belum menyetujui pesan ini." }`
  - Field `pesan` **selalu berbahasa Indonesia sederhana** — langsung aman ditampilkan di toast / alert UI.

---

## 2. Aturan Emas Data & Privasi yang Wajib Dipatuhi FE

1. **Uang selalu bilangan bulat Rupiah (integer, tanpa desimal/titik):**
   - Contoh: Rp180.000.000 dikirim sebagai `180000000`.
2. **Persentase & bunga selalu bilangan bulat Basis Poin (`bp`) — 1% = `100`:**
   - Uang muka `15%` → `1500`
   - Bunga promo `5%` → `500`
   - Bunga floating `11%` → `1100`
   - Batas rasio cicilan `30%` → `3000`
   - Helper FE:
     ```ts
     export const persenKeBp = (persen: number) => Math.round(persen * 100);
     export const bpKePersen = (bp: number) => +(bp / 100).toFixed(2);
     ```
3. **Privasi `batas_rahasia` (Aturan Uji B6):**
   - Selalu panggil `GET /api/rencana/:id?sebagai=<pihak_id_aktif>` ketika pengguna berganti peran di switcher demo (`Dina` / `Raka` / `Keluarga`).
   - Backend **menghapus properti `batas_rahasia` milik pihak lain** langsung dari JSON. FE tidak perlu menyimpan `batas_rahasia` pihak lain di `localStorage` atau global state.
4. **Penanganan `versi` Rencana (Penting!):**
   - Setiap kali FE mengubah data inti (`PUT /pesta`, `PUT /profil`, `PUT /kpr`, `PUT /masukan`), Backend otomatis menaikkan `versi = versi + 1`, sehingga persetujuan versi lama tidak berlaku lagi.
   - Setelah setiap `PUT`, **perbarui state `rencana` dari respons / panggil ulang `GET /api/rencana/:id?sebagai=...`** supaya `versi` yang dikirim ke `POST /persetujuan` dan `POST /kunci` selalu terbaru.
   - Saat rencana berstatus `TERKUNCI`, semua `PUT` perubahan akan ditolak (`409 STATUS_TIDAK_SAH`) sampai pengguna menekan tombol revisi (`POST /buka-versi-baru`).
5. **Pengiriman Pesan Vendor Wajib `Idempotency-Key`:**
   - Saat memanggil `POST /api/pesan/:id/kirim`, sertakan header unik per pengiriman, misal `Idempotency-Key: kirim-${pesanId}` (atau `crypto.randomUUID()` yang di-cache di tombol saat klik) untuk mencegah pengiriman ganda.

---

## 3. Diagram Status Rencana (*State Machine* & 3 Gerbang Manusia)

```mermaid
stateDiagram-v2
    [*] --> DRAF : POST /api/rencana
    DRAF --> MENUNGGU_BATAS : POST /skenario atau /agen/jalankan
    MENUNGGU_BATAS --> DRAF : persetujuan ubah/tolak (batas_pesta)
    MENUNGGU_BATAS --> MENYUSUN_PESAN : 2 calon setuju (batas_pesta)
    MENYUSUN_PESAN --> MENUNGGU_IZIN_KIRIM : POST /pesan atau /agen/jalankan
    MENUNGGU_IZIN_KIRIM --> MENYUSUN_PESAN : persetujuan ubah/tolak (pesan_vendor)
    MENUNGGU_IZIN_KIRIM --> MENUNGGU_BALASAN : POST /api/pesan/:id/kirim (2 calon setuju + Idempotency-Key)
    MENUNGGU_BALASAN --> MEMERIKSA_BIAYA : otomatis setelah balasan vendor simulasi masuk
    MEMERIKSA_BIAYA --> MENUNGGU_KUNCI : POST /agen/jalankan (bongkar biaya + susun ulang maks 3x)
    MENUNGGU_KUNCI --> MEMERIKSA_BIAYA : persetujuan ubah/tolak (rencana_akhir)
    MENUNGGU_KUNCI --> TERKUNCI : POST /kunci (2 calon setuju rencana_akhir)
    TERKUNCI --> DRAF : POST /buka-versi-baru (versi + 1)
```

---

## 4. Daftar Lengkap Seluruh 33 Endpoint API (v2.0.0)

### A. Endpoint Publik (Tanpa Header `Authorization`)

| Method | Path | Kegunaan | Request / Query | Contoh Data Respons (`data`) |
| --- | --- | --- | --- | --- |
| `GET` | `/` | Info layanan | — | `{ layanan, versi_aplikasi, kesehatan, kontrak }` |
| `GET` | `/api/kesehatan` | Cek server & DB Supabase | — | `{ status: "sehat", versi_aplikasi, basisdata: { ok, sumber }, waktu }` |
| `GET` | `/api/kontrak` | JSON Schema otomatis (Zod) | — | `{ versi_kontrak: "2.0.0", endpoint: { ... } }` |
| `GET` | `/api/rumah/katalog` | Katalog rentang harga tipe rumah Jabodetabek (34 opsi, 9 kota/kab) | Query opsional: `?kota_kab=Kota Depok&kondisi=rumah_second&tipe_rumah=45/72&harga_maks=700000000&skema=cash_bertahap&kamar_tidur_min=2` | `{ status_ketersediaan, jumlah, ringkasan_rentang: { harga_terendah, harga_tertinggi, daftar_kota_tersedia[], daftar_tipe_tersedia[] }, daftar: [{ kota_kab, kecamatan_contoh, tipe_rumah, luas_bangunan_m2, luas_tanah_m2, kamar_tidur, kamar_mandi, kondisi, harga_min, harga_maks, estimasi_biaya_awal_bp, estimasi_renovasi_min, cocok_skema[], status, catatan }] }` |
| `POST` | `/api/keluarga/masukan` | Keluarga isi masukan via kode tautan tanpa login | `{ kode, wajib: string[], bisa_ditawar: string[] }` | `{ pihak_id, nama, tersimpan: true }` |

---

### B. Rencana, Pengaturan Pesta Kustom, Dana, KPR & Masukan (Wajib `Bearer`)

| Method | Path | Kegunaan | Body / Query | Catatan & Respons Penting |
| --- | --- | --- | --- | --- |
| `GET` | `/api/rencana` | Daftar rencana milik sesi aktif | — | `{ daftar: [{ id, status, versi, kota_kab, target_tamu, batas_tunggu_bulan, dibuat }] }`. Pakai saat reload untuk memulihkan rencana terakhir! |
| `POST` | `/api/rencana` | Buat rencana baru atau muat demo **Dina & Raka** | `{ contoh?: boolean, kota_kab?, batas_tunggu_bulan?, target_tamu?, harga_per_tamu?, kebutuhan_lain?, nama_calon_a?, nama_calon_b? }` | Kirim `{ "contoh": true }` untuk 1-klik demo Dina & Raka (300 tamu, Kab. Bogor, tabungan 180jt, darurat 30jt, rumah 600jt). Mengembalikan objek `rencana` lengkap (`201`). |
| `GET` | `/api/rencana/:id` | Ambil detail rencana (tersaring privasi) | Query: `?sebagai=<pihak_id>` | Mengembalikan `id, status, versi, kota_kab, target_tamu, harga_per_tamu, kebutuhan_lain, batas_tunggu_bulan, jumlah_susun_ulang, sebagai_pihak_id, pihak[], profil_dana, rencana_kpr, skenario[], persetujuan[], pesan_vendor[]`. `batas_rahasia` hanya muncul untuk `sebagai`. |
| `PUT` | `/api/rencana/:id/pesta` | Ubah **jumlah tamu kustom (0–5000)** & parameter pesta | `{ target_tamu: int, harga_per_tamu: int, kebutuhan_lain: int, kota_kab?: string, batas_tunggu_bulan?: int }` | Otomatis naikkan `versi`. Mengembalikan objek rencana terbaru. |
| `PUT` | `/api/rencana/:id/profil` | Simpan profil keuangan pasangan | `{ tabungan, dana_darurat, setoran_bulanan, gaji_gabungan, cicilan_lain }` *(semua integer rupiah)* | Otomatis naikkan `versi`. |
| `PUT` | `/api/rencana/:id/kpr` | Simpan rencana hunian (**KPR Biasa, KPR Subsidi, Cash Bertahap 0% bunga, atau Cash Keras**) + kondisi & tipe rumah | `{ jenis: "biasa"|"subsidi"|"cash_bertahap"|"cash_keras", kondisi_rumah?: "baru_developer"|"rumah_jadi"|"rumah_second"|"indent", tipe_rumah?: string, harga_rumah, biaya_awal, biaya_renovasi?, uang_muka_bp?, tenor_tahun?, tenor_bulan?: int|null, bunga_promo_bp?, lama_promo_tahun?, bunga_lanjut_bp?, batas_rasio_bp? }` | Otomatis naikkan `versi`. Untuk `rumah_second`, isi `biaya_renovasi`; untuk `cash_bertahap`, isi `tenor_bulan` (mis. `36`). |
| `PUT` | `/api/rencana/:id/masukan` | Simpan keinginan wajib, bisa ditawar & batas rahasia 1 pihak | `{ pihak_id, wajib: string[], bisa_ditawar: string[], batas_rahasia?: int|null }` | `keluarga` otomatis diabaikan/null `batas_rahasia`-nya. Otomatis naikkan `versi`. |
| `POST` | `/api/rencana/:id/tautan-keluarga` | Buat kode tautan masukan keluarga | `{ nama?: string, masa_berlaku_jam?: 1..168 }` | `201`: `{ pihak_id, nama, kode, berlaku_sampai, catatan }`. FE dapat membuat URL misal `${origin}/keluarga?kode=${kode}` (kode mentah hanya dikirim 1x). |
| `POST` | `/api/rencana/:id/atur-ulang` | Reset demo ke kondisi awal Dina & Raka | `{}` | Mengembalikan rencana demo baru (tersaring untuk `calon_a`). Kuota: 10x/hari. |

---

### C. Perhitungan Deterministik, Komparasi DP, Subsidi & Dataset (Wajib `Bearer`)

| Method | Path | Kegunaan | Body / Query | Respons (`data`) |
| --- | --- | --- | --- | --- |
| `POST` | `/api/rencana/:id/skenario` | Hitung 3 skenario pesta + dampak KPR + uji kejut bunga | `{ harga_per_tamu?, kebutuhan_lain?, biaya_tambahan?, persen_pajak_bp?, biaya_tetap_tambahan?, biaya_lembur?, pilihan_tamu?: int[] }` *(bisa kirim `{}` kosong, otomatis pakai `target_tamu` rencana!)* | `{ rencana_id, versi, target_tamu, kpr, skenario: [{ id, label, jumlah_tamu, biaya_pesta, sisa_dana, bulan_menunggu, cicilan_awal, cicilan_lanjut, rasio_bp, alasan, detail_hitung: { biaya_brosur, biaya_tambahan, sanggup_dibayar, kekurangan_pesta, dana_awal_kpr, lewat_batas_tunggu, lewat_batas_rasio_kpr, dampak_kausal, uji_kejut_bunga, benturan } }] }`. Jika status `DRAF`, otomatis pindah ke `MENUNGGU_BATAS`. |
| `GET` | `/api/rencana/:id/komparasi-dp` | Tabel perbandingan DP **10% vs 15% vs 20%** (atau kustom) | Query opsional: `?biaya_pesta=120000000&daftar_dp_bp=1000,1500,2000` | `{ rencana_id, harga_rumah, biaya_pesta_acuan, batas_rasio_bp, perbandingan: [{ uang_muka_bp, persen_uang_muka, uang_muka_rupiah, dana_awal_kpr, pinjaman, bulan_menunggu, cicilan_masa_promo, rasio_promo_bp, cicilan_setelah_promo, rasio_setelah_promo_bp, lewat_batas_rasio, uji_kejut_bunga, status_rekomendasi }] }` |
| `GET` | `/api/rencana/:id/komparasi-skema-rumah` | Perbandingan **4 cara beli rumah** (*KPR Komersial vs Subsidi FLPP vs Cash Bertahap 0% bunga vs Cash Keras tunai*) | Query opsional: `?biaya_pesta=120000000&tenor_cash_bertahap_bulan=36` | `{ rencana_id, kota_kab, harga_rumah, kondisi_rumah, tipe_rumah, biaya_renovasi, biaya_pesta_acuan, rekomendasi_terbaik, perbandingan: [{ jenis, label, ringkasan_skema, uang_muka_bp, dana_awal_total, pinjaman, tenor_bulan, bulan_menunggu, cicilan_awal, cicilan_lanjut, rasio_lanjut_bp, total_bayar_estimasi, total_bunga_estimasi, layak_keseluruhan, uji_kejut_bunga, kelebihan[], risiko[] }] }` |
| `GET` | `/api/rencana/:id/rumah-terdekat` | Rumah katalog yang **masih terjangkau setelah pesta**, untuk tiap skenario | — | `{ rencana_id, versi, kota_kab, batas_tunggu_bulan, batas_rasio_bp, uang_muka_bp, jumlah_katalog, pilihan: [{ skenario_id, jumlah_tamu, biaya_pesta, jumlah_terjangkau, rumah: [{ ...item katalog, skema, harga_acuan, biaya_awal, dana_awal, bulan_menunggu, cicilan_awal, cicilan_lanjut, rasio_lanjut_bp, lewat_batas_tunggu, lewat_batas_rasio }], paling_mendekati }] }`. `rumah` paling banyak 3, dari harga tertinggi yang masih terjangkau. `paling_mendekati` diisi hanya bila tidak ada yang terjangkau. Rumah subsidi tidak ditampilkan bila gaji gabungan melewati batas FLPP. |
| `GET` | `/api/rencana/:id/ringkasan-keluarga` | Data siap cetak/PDF untuk keluarga (**0% `batas_rahasia`**) | — | `{ judul, rencana_id, status, versi, kota_kab, target_tamu, batas_tunggu_bulan, pihak[], skenario[], temuan_penawaran_vendor[], persetujuan_versi_terkini[], catatan_privasi, dibuat_pada }` |
| `GET` | `/api/kpr/subsidi` | Cek kelayakan KPR Subsidi FLPP | Query: `?wilayah=Kab.%20Bogor&gaji_gabungan=14000000&status_nikah=menikah&punya_rumah=false&harga_rumah=185000000` | `{ hasil: "mungkin_memenuhi"|"tidak_memenuhi"|"perlu_dicek", alasan[], rujukan_aturan }` |
| `GET` | `/api/harga` | Dataset harga pasar sintetis Jabodetabek (60 baris) | Query opsional: `?kota_kab=Kab.%20Bogor&kategori=katering` | `{ status_ketersediaan: "tersedia"|"belum_ada_data", jumlah, daftar: [{ kategori, kota_kab, nama_item, harga_min, harga_maks, satuan, status, catatan }] }`. Kota tersedia: `Kab. Bogor`, `Kota Depok`, `Kota Bekasi`. |
| `GET` | `/api/vendor` | Daftar 6 vendor simulasi | Query opsional: `?kota_kab=Kab.%20Bogor` | `{ daftar: [{ id, nama, kategori, kota_kab, gaya_balasan }] }` |

---

### D. Pesan Vendor, Penawaran Simulasi & Pembongkar Teks Bebas (Wajib `Bearer`)

| Method | Path | Kegunaan | Body / Header | Respons (`data`) |
| --- | --- | --- | --- | --- |
| `POST` | `/api/rencana/:id/pesan` | Buat draf pesan permintaan penawaran ke vendor | `{ vendor_id, isi, jumlah_tamu? }` | `201`: `{ id, rencana_id, vendor_id, versi, isi, status: "draf" }`. Menolak otomatis jika `isi` mengandung angka `batas_rahasia`. |
| `POST` | `/api/pesan/:id/kirim` | Kirim draf pesan setelah 2 calon setuju | Header **wajib**: `Idempotency-Key: <kunci-unik>`, Body: `{}` | `{ status: "terkirim", pesan_id, penawaran: { id, vendor_nama, kategori, sumber, isi_asli } }`. Menolak `409 BELUM_DISETUJUI` jika salah satu calon belum menyetujui `pesan_vendor` pada `versi` saat ini. |
| `GET` | `/api/rencana/:id/penawaran` | Daftar penawaran vendor + biaya terbongkar + kutipan | — | `{ daftar: [{ id, vendor_nama, kategori, sumber, isi_asli, dibuat, biaya: [{ id, jenis, nilai, kutipan, perlu_ditanyakan }] }] }` |
| `POST` | `/api/rencana/:id/penawaran-manual` | **Uji Teks Chat Vendor Sendiri** (Agnes AI / Gemini + validasi kutipan + hitung deterministik + skor transparansi + draf WA) | `{ vendor_nama, kategori, isi_chat_penawaran, jumlah_tamu? }` | `201`: `{ penawaran: { ..., biaya[] }, penyedia_ai, mode_cadangan, vendor_penuh, terdeteksi_injeksi, total_biaya_terbongkar, dampak_kpr, skor_transparansi: { skor, tingkat_risiko, alasan[], pertanyaan_wajib[] }, draf_balasan_wa }` |

---

### E. Persetujuan Dua Pihak, Kunci Rencana & Buka Versi Baru (Wajib `Bearer`)

| Method | Path | Kegunaan | Body | Respons (`data`) |
| --- | --- | --- | --- | --- |
| `POST` | `/api/rencana/:id/persetujuan` | Catat keputusan Dina / Raka di salah satu dari 3 gerbang | `{ pihak_id, versi, objek: "batas_pesta"|"pesan_vendor"|"rencana_akhir", objek_id?: uuid|null, keputusan: "setuju"|"ubah"|"tolak", catatan? }` | `201`: `{ persetujuan_id, versi, objek, keputusan, status_rencana, kedua_calon_setuju, menunggu: string[] }`. **Penting:** Untuk `objek: "pesan_vendor"`, sertakan `objek_id: <pesan_id>`. Jika `keputusan: "ubah"|"tolak"`, status otomatis mundur ke tahap revisi. |
| `POST` | `/api/rencana/:id/kunci` | Kunci rencana akhir (atomik di DB) | `{ versi }` | `{ status: "TERKUNCI", versi }`. Wajib kedua calon sudah `setuju` `objek: "rencana_akhir"` pada `versi` ini. |
| `POST` | `/api/rencana/:id/buka-versi-baru` | Buka kembali rencana `TERKUNCI` untuk revisi | `{}` | `{ rencana_id, status: "DRAF", versi }` (`versi` naik +1). |

---

### F. Agen AI v2.0 — Dewan 3 Sub-Agen, Live SSE Streaming, Self-Correction & Ko-Pilot Interaktif (Wajib `Bearer`)

| Method | Path | Kegunaan | Body | Respons (`data` / SSE) |
| --- | --- | --- | --- | --- |
| `POST` | `/api/rencana/:id/agen/jalankan` | Jalankan langkah Dewan 3 Sub-Agen (JSON penuh, tetap kompatibel FE lama) | `{ instruksi?: string, jumlah_tamu?: int }` *(bisa `{}`)* | `{ rencana_id, status_awal, status_akhir, versi, berhenti_di_gerbang_manusia, gerbang_menunggu?, sub_tugas_dijalankan[], ringkasan, penyedia_ai, mode_cadangan, dewan_agen: { penjaga_hunian, mediator_pasangan, auditor_vendor }, aksi_disarankan: [{ id, label, deskripsi, jenis: "api_mutasi"|"salin_teks", method?, endpoint?, payload?, teks_salin? }], data: { ..., jejak_koreksi?, audit_vendor?, vendor_kandidat?, solusi_kompromi?, rumah_terdekat? } }` |
| `POST` | `/api/rencana/:id/agen/stream` | **Live SSE Streaming** proses berpikir, pemanggilan alat, perisai keamanan, & *self-correction* (pengganti spinner!) | `{ instruksi?: string, jumlah_tamu?: int }` | `text/event-stream` dengan event berurutan: `langkah_mulai`, `sub_agen`, `pikiran_agen`, `panggil_alat`, `hasil_alat`, `perisai_keamanan`, `revisi_mandiri`, `gerbang_manusia`, `selesai`, `galat`. |
| `POST` | `/api/rencana/:id/agen/tanya` | **Ko-Pilot Interaktif "What-If, Katalog Rumah & Negosiasi"** — aktif di **SEMUA status** (termasuk saat tertahan di gerbang!) | `{ pertanyaan: string, sebagai_pihak_id?: uuid|null, nada_negosiasi?: "sopan_tegas"|"hemat_maksimal"|"minta_rincian" }` | `{ rencana_id, status_rencana, versi, pertanyaan, jawaban, penyedia_ai, mode_cadangan, alat_dipanggil[], aksi_disarankan[], data_simulasi }` *(Read-only / simulasi-only: perubahan hanya dieksekusi jika manusia klik Action Chip!)* |
| `POST` | `/api/rencana/:id/agen/tanya/stream` | **Live SSE Streaming** untuk Ko-Pilot Interaktif | Sama dengan `/agen/tanya` | `text/event-stream` dengan `langkah_mulai`, `pikiran_agen`, `panggil_alat`, `hasil_alat`, `selesai`. |
| `GET` | `/api/rencana/:id/riwayat-agen` | Ambil seluruh jejak *tool calling* untuk Panel Live UI | — | `{ daftar: [{ id, langkah_ke, sub_tugas, alat, masukan, hasil, durasi_ms, mode_cadangan, galat, dibuat }] }` |

#### Snippet Siap Pakai Next.js untuk Membaca SSE (`POST /agen/stream` & `/agen/tanya/stream`)
```ts
export async function streamAgen(
  jalur: string,
  body: Record<string, unknown>,
  onEvent: (event: string, data: any) => void,
) {
  const token = await ambilTokenSesi();
  const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}${jalur}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) throw new Error('Gagal membuka stream agen.');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blok = buffer.split('\n\n');
    buffer = blok.pop() ?? '';

    for (const chunk of blok) {
      let namaEvent = 'message';
      let barisData = '';
      for (const baris of chunk.split('\n')) {
        if (baris.startsWith('event:')) namaEvent = baris.slice(6).trim();
        if (baris.startsWith('data:')) barisData += baris.slice(5).trim();
      }
      if (barisData) onEvent(namaEvent, JSON.parse(barisData));
    }
  }
}
```

---

## 5. Daftar Enum & Kode Galat (`kode`) untuk UI

### Nilai Enum Valid
- **`status` rencana:** `DRAF` | `MENUNGGU_BATAS` | `MENYUSUN_PESAN` | `MENUNGGU_IZIN_KIRIM` | `MENUNGGU_BALASAN` | `MEMERIKSA_BIAYA` | `MENUNGGU_KUNCI` | `TERKUNCI`
- **`peran` pihak:** `calon_a` | `calon_b` | `keluarga`
- **`jenis` hunian:** `biasa` (KPR Komersial) | `subsidi` (KPR Subsidi FLPP) | `cash_bertahap` (0% bunga bank) | `cash_keras` (Tunai penuh)
- **`kondisi_rumah`:** `baru_developer` | `rumah_jadi` | `rumah_second` | `indent`
- **`kategori` vendor:** `gedung` | `katering` | `wo` | `dekorasi` | `dokumentasi` | `rias` | `lain`
- **`objek` persetujuan:** `batas_pesta` | `pesan_vendor` | `rencana_akhir`
- **`keputusan`:** `setuju` | `ubah` | `tolak`
- **`kota_kab` dengan dataset harga siap pakai:** `Kab. Bogor`, `Kota Depok`, `Kota Bekasi` *(wilayah Jabodetabek lain valid diterima, dan `/api/harga` akan jujur mengembalikan `belum_ada_data`)*

### Kode Galat (`kode` & HTTP Status)
| Kode | HTTP | Makna & Saran Penanganan di UI |
| --- | --- | --- |
| `DATA_TIDAK_VALID` | 400 | Input tidak valid (mis. bukan integer, teks terlalu singkat). Tampilkan `pesan`. |
| `TIDAK_BERWENANG` | 401 / 403 | Token hilang/kedaluwarsa (panggil ulang `signInAnonymously()`), atau pihak `keluarga` mencoba menyetujui. |
| `TIDAK_DITEMUKAN` | 404 | Rencana / pesan / tautan keluarga tidak ditemukan atau kedaluwarsa. |
| `VERSI_BERUBAH` | 409 | Data diubah setelah dimuat; muat ulang `GET /api/rencana/:id` lalu minta persetujuan ulang. |
| `BELUM_DISETUJUI` | 409 | Salah satu calon belum menyetujui; sorot nama di `menunggu` / `pesan`. |
| `SUDAH_TERKIRIM` | 409 | Pesan sudah pernah terkirim (proteksi idempoten). |
| `STATUS_TIDAK_SAH` | 409 | Aksi tidak sesuai tahap status saat ini (mis. mencoba edit saat `TERKUNCI`). |
| `BATAS_SUSUN_ULANG` | 409 | Agen sudah menyusun ulang 3 kali — tampilkan pilihan penyesuaian manual ke pasangan. |
| `BATAS_PEMAKAIAN` | 429 | Kuota harian tercapai (`panggilan_ai`: 50/hari, `kirim_pesan`: 20/hari, `atur_ulang`: 10/hari). |

---

## 6. Pemetaan 5 Layar Frontend ↔ Endpoint (Checklist Implementasi FE)

Gunakan alur ini supaya **UI, Video Demo, dan Live Demo Final** menonjolkan seluruh keunggulan rubrik Guidebook:

1. **Layar 1 — Mulai & Demo 1-Klik (Tanpa Login)**
   - Saat mount: `ambilTokenSesi()` → `GET /api/rencana` (pulihkan sesi jika sudah ada).
   - Tombol utama **"Coba Demo Dina & Raka"** → `POST /api/rencana` `{ "contoh": true }` → simpan `rencana.id`, lalu arahkan ke Layar 2/3.
   - Tombol **"Mulai Rencana Sendiri"** → form singkat (`nama_calon_a`, `nama_calon_b`, `kota_kab`, `target_tamu`) → `POST /api/rencana` `{ "contoh": false, ... }`.
   - Sediakan **Role Switcher** di topbar (`Dina` / `Raka` / `Keluarga`) yang selalu memanggil ulang `GET /api/rencana/:id?sebagai=<pihak_id>` untuk memperlihatkan pembuktian privasi `batas_rahasia` secara langsung!

2. **Layar 2 — Profil Dana, Target KPR & Ruang Masukan Rahasia**
   - Form Profil Dana (`PUT /profil`), Form KPR (`PUT /kpr`), Form Pengaturan Pesta & **Tamu Kustom** (`PUT /pesta`), dan Form Masukan Pihak Aktif (`PUT /masukan` — `batas_rahasia` hanya tampil saat peran `calon_a` atau `calon_b`, dengan lencana gembok *"Hanya terlihat oleh kamu & mesin hitung"*).
   - Tombol **"Cek Kelayakan KPR Subsidi"** → `GET /api/kpr/subsidi`.
   - Tombol **"Buat Tautan Masukan Keluarga"** → `POST /tautan-keluarga` → halaman publik `/keluarga?kode=...` yang memanggil `POST /api/keluarga/masukan`.

3. **Layar 3 — Analisis Agen, 3 Skenario, Komparasi DP & Gerbang Persetujuan #1**
   - Tombol **"Jalankan Analisis Agen AI"** → `POST /agen/jalankan` (memicu Agnes AI Native Tool Calling `cari_benturan`, `cek_kpr_subsidi`, `hitung_skenario` lalu berhenti di `MENUNGGU_BATAS`) — atau hitung manual lewat `POST /skenario`.
   - Tampilkan **3 Kartu Skenario** (otomatis menyesuaikan `target_tamu` kustom!) lengkap dengan:
     - `detail_hitung.dampak_kausal` (*delta* biaya pesta → tambahan bulan menunda DP KPR),
     - `detail_hitung.uji_kejut_bunga` (+1% & +2% bunga *floating*),
     - `detail_hitung.benturan` (tanpa pernah membocorkan angka `batas_rahasia`).
   - Tampilkan **Tab/Tabel "Mengapa Tidak Cukup Mengecilkan DP?"** → `GET /komparasi-dp` (10% vs 15% vs 20%).
   - **Gerbang Persetujuan #1 (`batas_pesta`):** Dina & Raka masing-masing klik `Setuju` / `Ubah` (`POST /persetujuan` dengan `objek: "batas_pesta"`, `versi`). Begitu keduanya setuju, status otomatis menjadi `MENYUSUN_PESAN`.

4. **Layar 4 — Vendor Simulasi, Gerbang Persetujuan #2 & Pembongkar Chat Manual**
   - Tombol **"Minta Agen Susun Draf ke Vendor"** → `POST /agen/jalankan` (berhenti di `MENUNGGU_IZIN_KIRIM`, mengembalikan `draf_pesan` & `kombinasi` vendor). Bisa juga lihat daftar vendor lewat `GET /api/vendor` & buat draf manual via `POST /pesan`.
   - **Gerbang Persetujuan #2 (`pesan_vendor`):** Tampilkan pratinjau pesan + lencana *"0 data rahasia terkandung"*. Dina & Raka klik `Setuju` (`POST /persetujuan`, `objek: "pesan_vendor"`, `objek_id: pesan.id`, `versi`).
   - Begitu keduanya setuju, aktifkan tombol **"Kirim ke Vendor Simulasi"** → `POST /api/pesan/:id/kirim` (dengan `Idempotency-Key`). Balasan vendor langsung masuk dan status pindah ke `MEMERIKSA_BIAYA`.
   - **Tab "Uji dengan Teks Chat Penawaran Sendiri"** (wajib untuk *smoke test* juri!): textarea bebas + pilih kategori & tamu → `POST /penawaran-manual` → langsung tampilkan rincian biaya terbongkar, kutipan verbatim, status anti-*prompt injection* (`terdeteksi_injeksi`), dan `dampak_kpr`!

5. **Layar 5 — Bongkar Biaya Tersembunyi, Susun Ulang, Kunci & Ringkasan Keluarga**
   - Tombol **"Bongkar Biaya & Susun Ulang Rencana"** → `POST /agen/jalankan` (saat status `MEMERIKSA_BIAYA` → ekstrak kutipan, hitung ulang dampak biaya sebenarnya, pindah ke `MENUNGGU_KUNCI`). Ambil daftar detail penawaran dari `GET /penawaran`.
   - **Gerbang Persetujuan #3 (`rencana_akhir`):** Dina & Raka klik `Setuju` (`POST /persetujuan`, `objek: "rencana_akhir"`, `versi`), lalu klik **"Kunci Kesepakatan"** (`POST /kunci` `{ versi }`) → status menjadi `TERKUNCI`.
   - Sediakan tombol **"Buka Versi Baru (Revisi)"** (`POST /buka-versi-baru`), **"Cetak / Lihat Ringkasan Keluarga"** (`GET /ringkasan-keluarga` — siap `window.print()` dengan jaminan 0% `batas_rahasia`), dan **"Atur Ulang Demo"** (`POST /atur-ulang`).

6. **Panel Samping / Drawer Permanen — "Aktivitas Agen AI (Live Tool Calling)"** *(Wajib terlihat di Video Demo Hal. 18!)*
   - Ambil dari `GET /api/rencana/:id/riwayat-agen` setiap selesai `POST /agen/jalankan`, `POST /kirim`, `POST /penawaran-manual`, atau `POST /kunci`.
   - Tampilkan `alat`, `sub_tugas`, `durasi_ms`, lencana penyedia (`Agnes AI` / `Gemini` / `Mode Cadangan`), dan status gerbang manusia (*"Berhenti — Menunggu Persetujuan Dina & Raka"*).

---

## 7. Catatan Koordinasi Repo (Aturan Guidebook Hal. 17)
- Selama pengembangan, `sejalan-fe` dan `sejalan-be` tetap bisa dikembangkan paralel di repo masing-masing.
- Jika panitia lomba mewajibkan **1 tautan repositori publik** saat pengumpulan 6 Januari 2027, pada 3–4 Januari kita satukan keduanya ke 1 monorepo (`apps/web` & `apps/api`) dengan `README.md` gabungan 9 bagian wajib.
