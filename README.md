# sejalan-be

Backend untuk **Sejalan**, website yang membantu calon pengantin menyepakati pesta yang sanggup dibayar, membongkar biaya vendor yang tersembunyi, dan menjaga rencana KPR rumah pertama di Jabodetabek.

Karya untuk Tech League 2026, cabang Software Development, GDGoC IPB University.

> **Status: tahap perencanaan.** Repo ini baru berisi rencana. Kerangka server dipilih peran Backend paling lambat 22 Desember 2026.

## Mulai dari sini

1. [Rencana backend](docs/rencana/00-MULAI-DI-SINI.md)
2. [Jadwal dan daftar tugas](docs/rencana/09-JADWAL-DAN-TUGAS.md)
3. [Prompt untuk Antigravity](docs/rencana/11-PROMPT-ANTIGRAVITY.md)

## Isi repo

| Folder | Isi |
| --- | --- |
| `docs/rencana/` | Rencana backend: arsitektur, skema data, rumus, API, data, keamanan, jadwal, pengujian, dan prompt |
| `docs/acuan/` | PRD dan SDLC. Keduanya ditulis saat nama produk masih JanjiSama |
| `docs/KEPUTUSAN.md` | Catatan keputusan teknis backend |
| `docs/CATATAN-AI.md` | Catatan penggunaan AI, wajib untuk Surat Pernyataan Orisinalitas |

## Teknologi

| Bagian | Pilihan | Status |
| --- | --- | --- |
| Bahasa | TypeScript | Diputuskan |
| Basis data | Supabase (Postgres, login tamu, RLS) | Diputuskan |
| Pemeriksaan data | Zod | Diputuskan |
| Kerangka server | Next.js khusus API, Hono, atau Express | Belum dipilih |
| Agen | LangGraph dan Gemini | Dikerjakan peran AI |

## Variabel lingkungan

Lihat [.env.example](.env.example). Jangan pernah commit `.env`.

## Bagian README yang diisi nanti

Guidebook mewajibkan sembilan bagian README: judul proyek, fitur utama, teknologi, kebutuhan sistem, variabel lingkungan, cara memulai, contoh penggunaan, akun demo, serta lisensi dan penghargaan. Lengkapi sebelum pengumpulan 6 Januari 2027.
