# Catatan keputusan backend

Tambahkan baris baru di bawah. Jangan menghapus keputusan lama; tulis penggantinya.

| Tanggal | Keputusan | Alasan |
| --- | --- | --- |
| 21 Des 2026 | Nama produk Sejalan, menggantikan JanjiSama | Keputusan tim |
| 21 Des 2026 | Backend di repo terpisah, `sejalan-be` | Keputusan tim |
| 21 Des 2026 | Basis data Supabase, menggantikan Neon dan Drizzle di PRD draf 3 | Basis data, login tamu untuk mode demo, dan RLS ada dalam satu layanan |
| 21 Des 2026 | Bahasa TypeScript | Kontrak data bisa dipakai bersama website |
| 21 Des 2026 | Kerangka server memakai **Hono (TypeScript)** dengan dua pintu masuk: adapter Vercel dan `@hono/node-server` (+ Docker) | Ringan untuk repo murni API, mudah diuji di Vitest (`app.request`), bisa jalan di Coolify/VPS tanpa takut timeout sekaligus di Vercel sebagai URL utama anti-kedaluwarsa sampai 30 Jan 2027 |
| 21 Des 2026 | Cakupan repo `sejalan-be` dikerjakan 1 orang (Backend + Agen AI + Dataset), sedangkan 2 anggota lain fokus di Frontend dan Proposal/Berkas | Menyesuaikan komposisi tim 3 orang; menghilangkan hambatan serah-terima internal antara layanan BE dan agen AI |
| 21 Des 2026 | LLM memakai pola **Dual-Provider** (**Agnes AI** OpenAI-compatible + **Google Gemini** failover) ditambah *circuit breaker* mode cadangan deterministik | Kuota harian longgar dari Agnes AI, selaras ekosistem Google (GDGoC), lolos uji B8, dan aman jika kuota habis saat penjurian 7–19 Jan |
| 21 Des 2026 | Titik henti (*checkpoint*) agen dijalankan per langkah berbasis tabel bisnis Supabase (`rencana.status`, `persetujuan`, `riwayat_agen`), bukan koneksi TCP checkpointer LangGraph | Bebas kendala *prepared statement* pooler Supabase di Vercel, konsisten saat halaman dimuat ulang (uji B4), dan arsitektur lebih mudah dikuasai untuk tanya-jawab Final (25%) |
| 21 Des 2026 | Lingkungan Supabase memakai 1 proyek Cloud `sejalan-dev` (Singapura) selama pengembangan, lalu proyek gratis ke-2 `sejalan-prod` dibuka pada 1–3 Jan lewat `supabase db push` | Hemat sumber daya laptop tanpa wajib Docker lokal terus-menerus, namun data produksi untuk juri tetap bersih |
| 21 Des 2026 | Data vendor, harga paket, dan balasan memakai **data sintetis/dummy realistis** berlabel `contoh`/`simulasi: true`, sedangkan syarat KPR subsidi FLPP memakai *open data* resmi BP Tapera/KemenPKP | Diizinkan secara eksplisit oleh Guidebook Hal. 13, 18, 20, dan 21; menghemat waktu riset manual dan menghindari pelanggaran ToS/merek usaha asli |
| 21 Des 2026 | Menambah 5 penguat hasil bedah Guidebook: `GET /api/rencana/[id]/riwayat-agen`, `POST /api/rencana/[id]/penawaran-manual`, rincian delta & *stress test* bunga KPR (+1%/+2%), *circuit breaker* kuota AI, serta tautan keluarga (`kode_hash`, modular) | Menjawab langsung rubrik Preliminary (visibilitas *tool calling* di video Hal. 18 & *smoke test* mandiri juri Hal. 23) dan Live Demo Final (Hal. 24) |
| 21 Des 2026 | Tetap mengikuti aturan Guidebook Hal. 20 poin 5: AI dipakai sebatas *brainstorming*, dokumentasi, *debugging*, dan *refactoring* (kode fitur ditulis sendiri) | Mengamankan kepatuhan Orisinalitas dan bobot 25% *code ownership* pada sesi Tanya Jawab Final |
| 21 Des 2026 | AI diizinkan penuh untuk pembuatan kode dari 0–100% (menggantikan pembatasan sebelumnya) | Konfirmasi langsung ke panitia lomba; tetap wajib dicatat di `docs/CATATAN-AI.md` untuk deklarasi Orisinalitas dan tetap menjaga pemahaman penuh (*code ownership* 25% di Final) |
| 25 Des 2026 | Acuan harga vendor memakai nama usaha asli beserta tautan halaman harganya. Vendor simulasi yang dikirimi pesan tetap bernama fiktif | Permintaan anggota tim agar acuan lebih jelas. Mengubah keputusan 21 Des untuk data harga saja, dan perlu disetujui tim sebelum demo |

## Belum diputuskan

- Konfirmasi ke narahubung Software Development (Cetta Ananta Maulana) apakah pengumpulan di Dashboard Peserta wajib 1 URL repositori (gabung monorepo `apps/web` + `apps/api` sebelum *freeze* 5 Januari) atau boleh 2 repositori yang saling menautkan.
- Konfirmasi dengan tim Frontend atas tambahan kontrak endpoint di `docs/HANDOFF-FE.md`.
