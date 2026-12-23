# Handoff Backend → Frontend — 23 Desember 2026 (Kontrak API v2.0.0)

- **Tanggal:** 23 Desember 2026
- **Versi Backend / Kontrak:** **`v0.3.0`** / Kontrak **`v2.0.0`** (**33 endpoint** aktif, 100% *backward-compatible* dengan integrasi sebelumnya)
- **URL Produksi Publik (Vercel, Singapore `sin1`):** `https://sejalan-be.vercel.app`
  - Cek Kesehatan: `GET https://sejalan-be.vercel.app/api/kesehatan`
  - JSON Schema Otomatis (Zod v2.0.0): `GET https://sejalan-be.vercel.app/api/kontrak`
  - Katalog Rumah Jabodetabek (Publik): `GET https://sejalan-be.vercel.app/api/rumah/katalog`
- **Proyek Supabase Aktif (`sejalan`, Singapore):** `https://chsbukpwomjynfmhomge.supabase.co` *(minta `SUPABASE_PUBLISHABLE_KEY` secara privat ke Raihan — jangan pernah memakai `SUPABASE_SECRET_KEY` di Frontend)*

---

## Ringkasan Perubahan Baru pada 23 Desember 2026 (v1.1.0 → v2.0.0)

Semua endpoint v1.1.0 **tetap jalan normal tanpa perubahan memutus**. Tambahan besar hari ini dirancang khusus agar demo **terasa benar-benar agentik & memukau juri**:

1. **Live SSE Streaming Proses Berpikir & Tool Calling (`POST /agen/stream` & `POST /agen/tanya/stream`):**
   - Pengganti *loading spinner* biasa: FE bisa merender aliran *real-time* (`langkah_mulai` → `sub_agen` → `pikiran_agen` → `panggil_alat` → `hasil_alat` → `perisai_keamanan` → `revisi_mandiri` → `gerbang_manusia` → `selesai`).
2. **Dewan 3 Sub-Agen Spesialis (`dewan_agen` di respons `/agen/jalankan` & `/agen/stream`):**
   - `penjaga_hunian` (Goal-Seeking Solver: cari batas tamu maksimal aman, tambahan setoran, & uji tahan bunga `+2%`),
   - `mediator_pasangan` (*Zero-Knowledge Privacy*: kompromi syarat `wajib` vs `bisa_ditawar` tanpa pernah membocorkan `batas_rahasia`),
   - `auditor_vendor` (*Red-Team*: **Skor Transparansi Vendor 0–100**, **Perisai Anti-Prompt Injection**, draf pertanyaan personal oleh AI, & **draf balasan WA negosiasi siap salin**).
3. **Ko-Pilot Interaktif "What-If, Katalog Rumah & Negosiasi" (`POST /agen/tanya` & `/agen/tanya/stream`):**
   - Aktif di **semua status** (tidak lagi diam saat tertahan di gerbang persetujuan!).
   - Menghasilkan **`aksi_disarankan[]` (Action Chips 1-klik)** seperti *"Terapkan 245 tamu"*, *"Gunakan Rumah Second 45/72 Depok"*, atau *"Salin Balasan WA Negosiasi"* — tetap **Human-in-the-Loop** (hanya dieksekusi kalau manusia klik!).
4. **Auto-Pilot Multi-Vendor & *Self-Correction Loop* (*Before → After*):**
   - Di `MENYUSUN_PESAN`: membandingkan beberapa kandidat vendor (`vendor_kandidat[]`) dan menulis draf pesan personal lewat AI (0% bocor rahasia).
   - Di `MEMERIKSA_BIAYA`: menjalankan hingga 3 iterasi koreksi mandiri (`jejak_koreksi[]`) + `audit_vendor.skor_transparansi` + `draf_balasan_wa` + deduplikasi biaya LLM (tidak lagi menghitung ganda pajak/layanan).
5. **Opsi Hunian Fleksibel + Katalog 34 Tipe Rumah Jabodetabek:**
   - Pasangan kini bebas memilih **4 cara beli rumah** di `PUT /api/rencana/:id/kpr`: `biasa` (KPR Komersial), `subsidi` (KPR FLPP), **`cash_bertahap`** (cicil langsung 0% bunga bank, isi `tenor_bulan`), atau **`cash_keras`** (tunai penuh, 0% bunga, 0 cicilan).
   - Mendukung **4 kondisi rumah** (`baru_developer`, `rumah_jadi`, `rumah_second`, `indent`), ukuran/tipe rumah (`30/60`, `36/60`, `45/72`, `54/90`, `70/105`, `Apartemen 2BR`), dan `biaya_renovasi`.
   - Endpoint baru **`GET /api/rumah/katalog`** (publik, 34 opsi di 9 wilayah Jabodetabek) dan **`GET /api/rencana/:id/komparasi-skema-rumah`** (perbandingan berdampingan 4 skema beli rumah).

---

## 1. Quickstart Setup di Next.js Frontend

### 1.1 `.env.local` Frontend
```env
NEXT_PUBLIC_API_URL=https://sejalan-be.vercel.app
NEXT_PUBLIC_SUPABASE_URL=https://chsbukpwomjynfmhomge.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<minta secara privat ke Raihan>
```
> **Catatan CORS:** `http://localhost:3000` sudah diizinkan. Saat FE sudah di-deploy ke Vercel, kirim URL FE ke Raihan untuk ditambahkan ke `ASAL_WEBSITE` di Vercel BE.

### 1.2 Helper Auth Tanpa Login, `panggilApi`, & `streamAgen` (SSE)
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
  if (sesiSaatIni.session?.access_token) return sesiSaatIni.session.access_token;
  const { data, error } = await supabase.auth.signInAnonymously();
  if (error || !data.session) throw new Error('Gagal membuat sesi tamu otomatis.');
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
  if (!opsi.publik) headers.Authorization = `Bearer ${await ambilTokenSesi()}`;
  if (opsi.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opsi.idempotencyKey) headers['Idempotency-Key'] = opsi.idempotencyKey;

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

export async function streamAgen(
  jalur: string,
  body: Record<string, unknown>,
  onEvent: (event: string, data: unknown) => void,
) {
  const token = await ambilTokenSesi();
  const res = await fetch(`${API_URL}${jalur}`, {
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

## 2. Aturan Emas Data, Format Angka & Privasi

1. **Uang selalu integer Rupiah** (`180000000` untuk Rp180 juta).
2. **Persen & bunga selalu integer Basis Poin (`bp`)** — `1% = 100` (`15% = 1500`, `7% = 700`, `30% = 3000`).
3. **Privasi `batas_rahasia` (Uji B6):** Selalu muat ulang `GET /api/rencana/:id?sebagai=<pihak_id>` setiap ganti peran (`Dina` / `Raka` / `Keluarga`). Backend menghapus `batas_rahasia` pihak lain langsung di JSON.
4. **Penyegaran `versi`:** Setiap `PUT` (`/pesta`, `/profil`, `/kpr`, `/masukan`) otomatis menaikkan `versi = versi + 1`. Selalu simpan `versi` terbaru dari respons sebelum memanggil `POST /persetujuan` atau `POST /kunci`.
5. **Pengiriman Vendor Idempoten:** `POST /api/pesan/:id/kirim` wajib menyertakan header `Idempotency-Key` unik per pengiriman.
6. **Format Respons Seragam:** Sukses `{ ok: true, data }` · Gagal `{ ok: false, kode, pesan }` (bahasa Indonesia siap tampil ke toast/alert).

---

## 3. Diagram Status Rencana (*State Machine*)

```mermaid
stateDiagram-v2
    [*] --> DRAF : POST /api/rencana
    DRAF --> MENUNGGU_BATAS : POST /skenario atau /agen/stream
    MENUNGGU_BATAS --> DRAF : persetujuan ubah/tolak (batas_pesta)
    MENUNGGU_BATAS --> MENYUSUN_PESAN : 2 calon setuju (batas_pesta)
    MENYUSUN_PESAN --> MENUNGGU_IZIN_KIRIM : POST /pesan atau /agen/stream
    MENUNGGU_IZIN_KIRIM --> MENYUSUN_PESAN : persetujuan ubah/tolak (pesan_vendor)
    MENUNGGU_IZIN_KIRIM --> MENUNGGU_BALASAN : POST /api/pesan/:id/kirim (2 calon setuju + Idempotency-Key)
    MENUNGGU_BALASAN --> MEMERIKSA_BIAYA : otomatis setelah balasan vendor simulasi masuk
    MEMERIKSA_BIAYA --> MENUNGGU_KUNCI : POST /agen/stream (bongkar biaya + self-correction maks 3x)
    MENUNGGU_KUNCI --> MEMERIKSA_BIAYA : persetujuan ubah/tolak (rencana_akhir)
    MENUNGGU_KUNCI --> TERKUNCI : POST /kunci (2 calon setuju rencana_akhir)
    TERKUNCI --> DRAF : POST /buka-versi-baru (versi + 1)
```

---

## 4. Daftar Lengkap Seluruh 33 Endpoint API (v2.0.0)

### A. Endpoint Publik (5 Endpoint — Tanpa `Authorization`)

| Method | Path | Kegunaan | Request / Query | Respons (`data`) |
| --- | --- | --- | --- | --- |
| `GET` | `/` | Info layanan | — | `{ layanan, versi_aplikasi: "0.3.0", kesehatan, kontrak, katalog_rumah }` |
| `GET` | `/api/kesehatan` | Cek server & DB Supabase | — | `{ status: "sehat", versi_aplikasi, basisdata: { ok, sumber }, waktu }` |
| `GET` | `/api/kontrak` | JSON Schema otomatis (Zod) | — | `{ versi_kontrak: "2.0.0", endpoint: { ... } }` |
| `GET` | `/api/rumah/katalog` | **[BARU]** Katalog rentang harga 34 tipe rumah di 9 wilayah Jabodetabek | Query opsional: `?kota_kab=Kota Depok&kondisi=rumah_second&tipe_rumah=45/72&harga_maks=700000000&skema=cash_bertahap&kamar_tidur_min=2` | `{ status_ketersediaan, jumlah, ringkasan_rentang: { harga_terendah, harga_tertinggi, daftar_kota_tersedia[], daftar_tipe_tersedia[] }, daftar: [{ kota_kab, kecamatan_contoh, tipe_rumah, luas_bangunan_m2, luas_tanah_m2, kamar_tidur, kamar_mandi, kondisi, harga_min, harga_maks, estimasi_biaya_awal_bp, estimasi_renovasi_min, cocok_skema[], status, catatan }] }` |
| `POST` | `/api/keluarga/masukan` | Keluarga isi masukan via kode tautan tanpa login | `{ kode, wajib: string[], bisa_ditawar: string[] }` | `{ pihak_id, nama, tersimpan: true }` |

### B. Rencana, Pesta Kustom, Dana, Hunian Fleksibel & Masukan (9 Endpoint — Wajib `Bearer`)

| Method | Path | Kegunaan | Body / Query | Catatan Penting |
| --- | --- | --- | --- | --- |
| `GET` | `/api/rencana` | Daftar rencana milik sesi aktif | — | `{ daftar: [{ id, status, versi, kota_kab, target_tamu, batas_tunggu_bulan, dibuat }] }` |
| `POST` | `/api/rencana` | Buat rencana baru / 1-klik demo **Dina & Raka** | `{ contoh?: boolean, kota_kab?, batas_tunggu_bulan?, target_tamu?, harga_per_tamu?, kebutuhan_lain?, nama_calon_a?, nama_calon_b? }` | `{ "contoh": true }` langsung membuat demo siap pakai (`201`). |
| `GET` | `/api/rencana/:id` | Ambil detail rencana (tersaring privasi) | Query: `?sebagai=<pihak_id>` | `batas_rahasia` hanya muncul untuk `pihak_id` yang diminta. |
| `PUT` | `/api/rencana/:id/pesta` | Ubah jumlah tamu kustom (0–5000) & parameter pesta | `{ target_tamu, harga_per_tamu, kebutuhan_lain, kota_kab?, batas_tunggu_bulan? }` | Otomatis naikkan `versi`. |
| `PUT` | `/api/rencana/:id/profil` | Simpan profil dana pasangan | `{ tabungan, dana_darurat, setoran_bulanan, gaji_gabungan, cicilan_lain }` | Otomatis naikkan `versi`. |
| `PUT` | `/api/rencana/:id/kpr` | **[DIPERLUAS]** Simpan rencana hunian (KPR Biasa, Subsidi, Cash Bertahap, Cash Keras) + kondisi/tipe/renovasi | `{ jenis: "biasa"|"subsidi"|"cash_bertahap"|"cash_keras", kondisi_rumah?: "baru_developer"|"rumah_jadi"|"rumah_second"|"indent", tipe_rumah?: string, harga_rumah, biaya_awal, biaya_renovasi?, uang_muka_bp?, tenor_tahun?, tenor_bulan?: int|null, bunga_promo_bp?, lama_promo_tahun?, bunga_lanjut_bp?, batas_rasio_bp? }` | Otomatis naikkan `versi`. Untuk `cash_bertahap`, isi `tenor_bulan` (mis. `36`); untuk `rumah_second`, isi `biaya_renovasi`. |
| `PUT` | `/api/rencana/:id/masukan` | Simpan `wajib`, `bisa_ditawar`, & `batas_rahasia` per pihak | `{ pihak_id, wajib[], bisa_ditawar[], batas_rahasia?: int|null }` | `keluarga` tidak menyimpan `batas_rahasia`. Otomatis naikkan `versi`. |
| `POST` | `/api/rencana/:id/tautan-keluarga` | Buat kode tautan keluarga sekali pakai | `{ nama?, masa_berlaku_jam?: 1..168 }` | `201`: `{ pihak_id, nama, kode, berlaku_sampai, catatan }`. |
| `POST` | `/api/rencana/:id/atur-ulang` | Reset demo ke kondisi awal Dina & Raka | `{}` | Mengembalikan rencana demo baru (kuota 20x/hari). |

### C. Hitungan Deterministik, Komparasi 4 Skema Rumah, Subsidi & Dataset (7 Endpoint — Wajib `Bearer`)

| Method | Path | Kegunaan | Body / Query | Respons (`data`) |
| --- | --- | --- | --- | --- |
| `POST` | `/api/rencana/:id/skenario` | Hitung 3 skenario pesta + dampak ke hunian + uji kejut bunga | `{ harga_per_tamu?, kebutuhan_lain?, biaya_tambahan?, persen_pajak_bp?, biaya_tetap_tambahan?, biaya_lembur?, pilihan_tamu?: int[] }` | `{ rencana_id, versi, target_tamu, kpr, skenario: [{ id, label, jumlah_tamu, biaya_pesta, sisa_dana, bulan_menunggu, cicilan_awal, cicilan_lanjut, rasio_bp, alasan, detail_hitung: { biaya_brosur, biaya_tambahan, dampak_kausal, uji_kejut_bunga, benturan } }] }` |
| `GET` | `/api/rencana/:id/komparasi-dp` | Tabel perbandingan DP 10% vs 15% vs 20% | Query: `?biaya_pesta=...&daftar_dp_bp=1000,1500,2000` | `{ rencana_id, harga_rumah, biaya_pesta_acuan, batas_rasio_bp, perbandingan[] }` |
| `GET` | `/api/rencana/:id/komparasi-skema-rumah` | **[BARU]** Perbandingan berdampingan 4 cara beli rumah (*KPR Biasa, Subsidi FLPP, Cash Bertahap 0%, Cash Keras*) | Query: `?biaya_pesta=...&tenor_cash_bertahap_bulan=36` | `{ rencana_id, kota_kab, harga_rumah, kondisi_rumah, tipe_rumah, biaya_renovasi, biaya_pesta_acuan, rekomendasi_terbaik, perbandingan: [{ jenis, label, ringkasan_skema, uang_muka_bp, dana_awal_total, pinjaman, tenor_bulan, bulan_menunggu, cicilan_awal, cicilan_lanjut, rasio_lanjut_bp, total_bayar_estimasi, total_bunga_estimasi, layak_keseluruhan, uji_kejut_bunga, kelebihan[], risiko[] }] }` |
| `GET` | `/api/rencana/:id/ringkasan-keluarga` | Ringkasan siap cetak/PDF untuk keluarga (**0% `batas_rahasia`**) | — | `{ judul, rencana_id, status, versi, pihak[], skenario[], temuan_penawaran_vendor[], persetujuan_versi_terkini[], catatan_privasi }` |
| `GET` | `/api/kpr/subsidi` | Cek kelayakan KPR Subsidi FLPP | Query: `?wilayah=...&gaji_gabungan=...&status_nikah=...&punya_rumah=...&harga_rumah=...` | `{ hasil, alasan[], rujukan_aturan }` |
| `GET` | `/api/harga` | Dataset 60 harga pasar vendor Jabodetabek | Query: `?kota_kab=Kab. Bogor&kategori=katering` | `{ status_ketersediaan, jumlah, daftar[] }` |
| `GET` | `/api/vendor` | Daftar 6 vendor simulasi | Query: `?kota_kab=Kab. Bogor` | `{ daftar: [{ id, nama, kategori, kota_kab, gaya_balasan }] }` |

### D. Vendor, Pesan Idempoten & Pembongkar Biaya + Skor Transparansi (4 Endpoint — Wajib `Bearer`)

| Method | Path | Kegunaan | Body / Header | Respons (`data`) |
| --- | --- | --- | --- | --- |
| `POST` | `/api/rencana/:id/pesan` | Buat draf pesan vendor (validasi 0% rahasia) | `{ vendor_id, isi, jumlah_tamu? }` | `201`: `{ id, rencana_id, vendor_id, versi, isi, status: "draf" }` |
| `POST` | `/api/pesan/:id/kirim` | Kirim draf pesan setelah 2 calon setuju | Header wajib: `Idempotency-Key`, Body: `{}` | `{ status: "terkirim", pesan_id, penawaran }` |
| `GET` | `/api/rencana/:id/penawaran` | Daftar penawaran + biaya terbongkar + kutipan | — | `{ daftar: [{ id, vendor_nama, kategori, sumber, isi_asli, biaya[] }] }` |
| `POST` | `/api/rencana/:id/penawaran-manual` | **[DIPERLUAS]** Bedah teks chat penawaran vendor bebas (Agnes AI + anti-injeksi + skor transparansi + draf WA) | `{ vendor_nama, kategori, isi_chat_penawaran, jumlah_tamu? }` | `201`: `{ penawaran, penyedia_ai, mode_cadangan, vendor_penuh, terdeteksi_injeksi, total_biaya_terbongkar, dampak_kpr, skor_transparansi: { skor, tingkat_risiko, alasan[], pertanyaan_wajib[] }, draf_balasan_wa }` |

### E. Gerbang Persetujuan Dua Pihak, Kunci & Buka Versi Baru (3 Endpoint — Wajib `Bearer`)

| Method | Path | Kegunaan | Body | Respons (`data`) |
| --- | --- | --- | --- | --- |
| `POST` | `/api/rencana/:id/persetujuan` | Catat keputusan `setuju` / `ubah` / `tolak` | `{ pihak_id, versi, objek: "batas_pesta"|"pesan_vendor"|"rencana_akhir", objek_id?: uuid|null, keputusan, catatan? }` | `201`: `{ persetujuan_id, versi, objek, keputusan, status_rencana, kedua_calon_setuju, menunggu[] }` |
| `POST` | `/api/rencana/:id/kunci` | Kunci rencana akhir (atomik di DB) | `{ versi }` | `{ status: "TERKUNCI", versi }` |
| `POST` | `/api/rencana/:id/buka-versi-baru` | Buka kembali rencana `TERKUNCI` → `DRAF` (`versi + 1`) | `{}` | `{ rencana_id, status: "DRAF", versi }` |

### F. Agen AI v2.0 — Dewan 3 Sub-Agen, Live SSE, Self-Correction & Ko-Pilot (5 Endpoint — Wajib `Bearer`)

| Method | Path | Kegunaan | Body | Respons (`data` / SSE) |
| --- | --- | --- | --- | --- |
| `POST` | `/api/rencana/:id/agen/jalankan` | Jalankan langkah Dewan 3 Sub-Agen (JSON penuh) | `{ instruksi?: string, jumlah_tamu?: int }` | `{ rencana_id, status_awal, status_akhir, versi, berhenti_di_gerbang_manusia, gerbang_menunggu?, sub_tugas_dijalankan[], ringkasan, penyedia_ai, mode_cadangan, dewan_agen: { penjaga_hunian, mediator_pasangan, auditor_vendor }, aksi_disarankan[], data: { ..., jejak_koreksi?, audit_vendor?, vendor_kandidat?, solusi_kompromi?, katalog_rumah_cocok? } }` |
| `POST` | `/api/rencana/:id/agen/stream` | **[BARU]** Live SSE Streaming seluruh kerja Dewan 3 Sub-Agen, Perisai Keamanan & Self-Correction Loop | `{ instruksi?: string, jumlah_tamu?: int }` | `text/event-stream` (`langkah_mulai`, `sub_agen`, `pikiran_agen`, `panggil_alat`, `hasil_alat`, `perisai_keamanan`, `revisi_mandiri`, `gerbang_manusia`, `selesai`, `galat`) |
| `POST` | `/api/rencana/:id/agen/tanya` | **[BARU]** Ko-Pilot Interaktif What-If, Katalog Rumah & Negosiasi (aktif di **semua status**, read-only + Action Chips) | `{ pertanyaan, sebagai_pihak_id?, nada_negosiasi?: "sopan_tegas"|"hemat_maksimal"|"minta_rincian" }` | `{ rencana_id, status_rencana, versi, pertanyaan, jawaban, penyedia_ai, mode_cadangan, alat_dipanggil[], aksi_disarankan[], data_simulasi }` |
| `POST` | `/api/rencana/:id/agen/tanya/stream` | **[BARU]** Live SSE Streaming untuk Ko-Pilot Interaktif | Sama dengan `/agen/tanya` | `text/event-stream` (`langkah_mulai`, `pikiran_agen`, `panggil_alat`, `hasil_alat`, `selesai`) |
| `GET` | `/api/rencana/:id/riwayat-agen` | Jejak lengkap seluruh *tool calling* untuk Panel Live UI | — | `{ daftar: [{ id, langkah_ke, sub_tugas, alat, masukan, hasil, durasi_ms, mode_cadangan, galat, dibuat }] }` |

---

## 5. Daftar Enum & Kode Galat (`kode`)

- **`status`:** `DRAF` | `MENUNGGU_BATAS` | `MENYUSUN_PESAN` | `MENUNGGU_IZIN_KIRIM` | `MENUNGGU_BALASAN` | `MEMERIKSA_BIAYA` | `MENUNGGU_KUNCI` | `TERKUNCI`
- **`peran`:** `calon_a` | `calon_b` | `keluarga`
- **`jenis` hunian:** `biasa` | `subsidi` | `cash_bertahap` | `cash_keras`
- **`kondisi_rumah`:** `baru_developer` | `rumah_jadi` | `rumah_second` | `indent`
- **`kategori` vendor:** `gedung` | `katering` | `wo` | `dekorasi` | `dokumentasi` | `rias` | `lain`
- **`objek` persetujuan:** `batas_pesta` | `pesan_vendor` | `rencana_akhir`
- **`keputusan`:** `setuju` | `ubah` | `tolak`
- **Kode galat HTTP:** `DATA_TIDAK_VALID` (400), `TIDAK_BERWENANG` (401/403), `TIDAK_DITEMUKAN` (404), `VERSI_BERUBAH` (409), `BELUM_DISETUJUI` (409), `SUDAH_TERKIRIM` (409), `STATUS_TIDAK_SAH` (409), `BATAS_SUSUN_ULANG` (409), `BATAS_PEMAKAIAN` (429).

---

## 6. Rekomendasi Komponen UI "Bikin Juri Terpukau" (Checklist FE)

1. **Pemilih Hunian Fleksibel & Katalog Rumah (Layar 2 & 3):**
   - Sediakan filter **Kota Jabodetabek + Kondisi (`Baru` / `Rumah Jadi` / `Rumah Second` / `Indent`) + Tipe (`30/60`, `36/60`, `45/72`, `54/90`, `70/105`, `Apartemen 2BR`)** dari `GET /api/rumah/katalog` yang langsung mengisi estimasi harga rumah, biaya surat, & estimasi renovasi (`rumah_second`).
   - Sediakan tab **Perbandingan 4 Cara Beli Rumah** dari `GET /komparasi-skema-rumah` (*KPR Komersial vs Subsidi FLPP vs Cash Bertahap 0% vs Cash Keras*).
2. **Kartu Dewan 3 Sub-Agen + Live Stream Terminal (Pengganti Spinner!):**
   - Saat user klik *"Jalankan Analisis Agen"*, pakai `streamAgen('/api/rencana/:id/agen/stream', ...)` — tampilkan 3 badge sub-agen (`Penjaga Hunian`, `Mediator Zero-Knowledge`, `Auditor Red-Team`) menyala bergantian sambil memunculkan log *tool call* secara *real-time*, lalu berhenti dengan banner tegas **"Gerbang Persetujuan Manusia"**.
3. **Drawer / Widget Ko-Pilot Interaktif + Action Chips 1-Klik:**
   - Sediakan panel tanya cepat di semua layar dengan tombol contoh cepat:
     - *"Kalau ga mau KPR, maunya rumah second 45/72 Depok cash bertahap, masuk ga?"*
     - *"Cari batas tamu maksimal biar KPR tetap aman walau bunga naik +2%"*
     - *"Buatkan balasan WA sopan buat nego biaya lembur & charge vendor"*
   - Render `aksi_disarankan[]` menjadi tombol 1-klik: kalau `jenis === 'api_mutasi'`, klik langsung memanggil `panggilApi(aksi.endpoint, { method: aksi.method, body: aksi.payload })` lalu refresh rencana; kalau `jenis === 'salin_teks'`, klik menyalin `aksi.teks_salin` ke clipboard!
4. **Kartu Perisai Keamanan, Skor Transparansi & Timeline *Self-Correction* (Layar 4 & 5):**
   - Di hasil `POST /penawaran-manual` dan langkah `MEMERIKSA_BIAYA`, tampilkan gauge **Skor Transparansi Vendor (0–100)**, banner **Perisai Anti-Prompt Injection** jika `terdeteksi_injeksi: true`, tombol **"Salin Balasan WA Negosiasi"**, serta visual *Before → After* dari `jejak_koreksi[]` (Iterasi 1 → Iterasi 2 → Iterasi 3).
