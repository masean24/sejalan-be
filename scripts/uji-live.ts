import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { PenyediaLlmGanda } from '../src/agen/penyedia-llm.js';
import { buatAplikasi } from '../src/app.js';
import { buatKlienAdmin } from '../src/basisdata/klien.js';

async function main() {
  const targetUrl = process.env.TARGET_URL?.replace(/\/$/, '');
  const app = targetUrl ? null : buatAplikasi();
  const kirim = (jalur: string, init?: RequestInit) =>
    targetUrl ? fetch(`${targetUrl}${jalur}`, init) : app!.request(jalur, init);

  console.log('Target uji:', targetUrl ?? 'in-process lokal');

  // 1. Cek /api/kesehatan (koneksi Supabase)
  const resSehat = await kirim('/api/kesehatan');
  console.log('1. /api/kesehatan =>', resSehat.status, await resSehat.json());

  // 2. Cek LLM Dual-Provider (Agnes AI -> Gemini -> Circuit Breaker) jika lokal
  if (!targetUrl) {
    const llm = new PenyediaLlmGanda();
    const resEkstrak = await llm.ekstrakPenawaran(
      'Paket katering 300 tamu Rp200.000 per tamu. Layanan dan pajak 15%. Listrik tambahan Rp2.500.000.',
      300,
    );
    console.log(
      '2. Uji LLM ekstrakPenawaran => penyedia:',
      resEkstrak.penyediaDipakai,
      'mode_cadangan:',
      resEkstrak.modeCadangan,
      'butir:',
      resEkstrak.biaya.length,
      resEkstrak.alasanFallback
        ? `fallback: ${resEkstrak.alasanFallback}`
        : '(tanpa fallback)',
    );
  }

  // 3. Cek Anonymous Sign-In Supabase
  const pub = createClient(
    process.env.SUPABASE_URL ?? '',
    process.env.SUPABASE_PUBLISHABLE_KEY ?? '',
    { auth: { persistSession: false } },
  );
  const { data: authData, error: authErr } = await pub.auth.signInAnonymously();
  if (authErr || !authData.session || !authData.user) {
    console.log('3. Anonymous Sign-In GAGAL =>', authErr?.message ?? 'no session');
    return;
  }
  const token = authData.session.access_token;
  const uid = authData.user.id;
  console.log('3. Anonymous Sign-In SUKSES => userId:', `${uid.slice(0, 8)}...`);

  // 3. Cek GET /api/harga & /api/kpr/subsidi
  const resHarga = await kirim('/api/harga?kota_kab=Kab.%20Bogor', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const jsonHarga = (await resHarga.json()) as { data?: { jumlah?: number } };
  console.log('3b. /api/harga (Kab. Bogor) =>', resHarga.status, 'jumlah:', jsonHarga.data?.jumlah);

  const resSub = await kirim(
    '/api/kpr/subsidi?wilayah=Kab.%20Bogor&gaji_gabungan=14000000&status_nikah=menikah&punya_rumah=false&harga_rumah=185000000',
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const jsonSub = (await resSub.json()) as { data?: { hasil?: string } };
  console.log('4. /api/kpr/subsidi =>', resSub.status, 'hasil:', jsonSub.data?.hasil);

  // 4. Cek POST /api/rencana (contoh Dina & Raka) + Uji B6
  const resBuat = await kirim('/api/rencana', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ contoh: true }),
  });
  const jsonBuat = (await resBuat.json()) as {
    ok: boolean;
    kode?: string;
    pesan?: string;
    data?: {
      id: string;
      status: string;
      versi: number;
      pihak: Array<{ id: string; peran: string }>;
    };
  };
  console.log(
    '5. POST /api/rencana (contoh) =>',
    resBuat.status,
    'ok:',
    jsonBuat.ok,
    jsonBuat.ok
      ? `status: ${jsonBuat.data?.status}`
      : `galat: ${jsonBuat.kode} - ${jsonBuat.pesan}`,
  );

  if (jsonBuat.ok && jsonBuat.data) {
    const rencanaId = jsonBuat.data.id;
    const keluarga = jsonBuat.data.pihak.find((p) => p.peran === 'keluarga');
    const calonA = jsonBuat.data.pihak.find((p) => p.peran === 'calon_a');
    const calonB = jsonBuat.data.pihak.find((p) => p.peran === 'calon_b');
    if (keluarga) {
      const resKel = await kirim(
        `/api/rencana/${rencanaId}?sebagai=${keluarga.id}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const teksKel = await resKel.text();
      console.log(
        '6. Uji B6 Live (batas_rahasia tidak bocor untuk keluarga) =>',
        !teksKel.includes('125000000') && !teksKel.includes('120000000'),
      );
    }

    // 5. Uji Agen AI dengan Native Tool Calling (Agnes -> Gemini -> Circuit Breaker)
    const resAgen = await kirim(`/api/rencana/${rencanaId}/agen/jalankan`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ instruksi: 'Analisis kondisi awal kami dan cek benturan serta KPR subsidi' }),
    });
    const jsonAgen = (await resAgen.json()) as {
      ok: boolean;
      data?: {
        penyedia_ai?: string;
        mode_cadangan?: boolean;
        status_akhir?: string;
        sub_tugas_dijalankan?: Array<{ alat: string; sumber_pemicu: string }>;
      };
    };
    console.log(
      '7. POST /api/rencana/:id/agen/jalankan =>',
      resAgen.status,
      'penyedia_ai:',
      jsonAgen.data?.penyedia_ai,
      'mode_cadangan:',
      jsonAgen.data?.mode_cadangan,
      'status_akhir:',
      jsonAgen.data?.status_akhir,
      'alat:',
      jsonAgen.data?.sub_tugas_dijalankan?.map((s) => `${s.alat}(${s.sumber_pemicu})`),
    );

    // 6. Uji Fitur Baru Live: katalog rumah, komparasi 4 skema, Ko-Pilot Agnes AI, komparasi-dp, ringkasan-keluarga, penawaran-manual, & HITL
    const resKatalog = await kirim('/api/rumah/katalog?kota_kab=Kota%20Depok&kondisi=rumah_second');
    const jsonKatalog = (await resKatalog.json()) as { data?: { jumlah?: number } };
    console.log('8.0 GET /api/rumah/katalog (Depok second) =>', resKatalog.status, 'jumlah:', jsonKatalog.data?.jumlah);

    const resSkemaRumah = await kirim(`/api/rencana/${rencanaId}/komparasi-skema-rumah`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    console.log('8.1 GET /komparasi-skema-rumah =>', resSkemaRumah.status);

    const resTanya = await kirim(`/api/rencana/${rencanaId}/agen/tanya`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pertanyaan:
          'Kalau kami ga mau KPR, maunya beli rumah second tipe 45/72 di Depok secara cash bertahap 36 bulan atau tunai gimana hitungannya?',
      }),
    });
    const jsonTanya = (await resTanya.json()) as {
      data?: {
        penyedia_ai?: string;
        alat_dipanggil?: Array<{ alat: string; sumber_pemicu: string }>;
        aksi_disarankan?: Array<{ id: string }>;
      };
    };
    console.log(
      '8.2 POST /agen/tanya (Ko-Pilot Agnes AI) =>',
      resTanya.status,
      'penyedia:',
      jsonTanya.data?.penyedia_ai,
      'alat:',
      jsonTanya.data?.alat_dipanggil?.map((a) => `${a.alat}(${a.sumber_pemicu})`),
      'aksi:',
      jsonTanya.data?.aksi_disarankan?.map((a) => a.id),
    );

    const resDp = await kirim(`/api/rencana/${rencanaId}/komparasi-dp`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    console.log('8a. GET /komparasi-dp =>', resDp.status);

    const resRingkas = await kirim(`/api/rencana/${rencanaId}/ringkasan-keluarga`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const teksRingkas = await resRingkas.text();
    console.log(
      '8b. GET /ringkasan-keluarga (0% batas_rahasia) =>',
      resRingkas.status,
      !teksRingkas.includes('125000000') && !teksRingkas.includes('batas_rahasia'),
    );

    const resManual = await kirim(`/api/rencana/${rencanaId}/penawaran-manual`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        vendor_nama: 'Vendor Uji Live Juri',
        kategori: 'katering',
        isi_chat_penawaran:
          'Halo kak buat 350 tamu kateringnya 180rb per pax, belum termasuk pajak layanan 10% sama listrik tambahan 2,5 jt ya kak.',
        jumlah_tamu: 350,
      }),
    });
    const jsonManual = (await resManual.json()) as {
      data?: { penyedia_ai?: string; total_biaya_terbongkar?: number };
    };
    console.log(
      '8c. POST /penawaran-manual (Agnes AI) =>',
      resManual.status,
      'penyedia_ai:',
      jsonManual.data?.penyedia_ai,
      'total_rupiah:',
      jsonManual.data?.total_biaya_terbongkar,
    );

    // Uji alur persetujuan dua pihak + kirim pesan vendor simulasi (memastikan data/balasan-vendor ikut ter-bundle)
    if (calonA && calonB) {
      const versi = jsonBuat.data.versi;
      for (const pihak of [calonA, calonB]) {
        const resSetuju = await kirim(`/api/rencana/${rencanaId}/persetujuan`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pihak_id: pihak.id,
            objek: 'batas_pesta',
            versi,
            keputusan: 'setuju',
          }),
        });
        if (!resSetuju.ok) {
          throw new Error(`Persetujuan batas_pesta gagal: ${resSetuju.status} ${await resSetuju.text()}`);
        }
      }
      const resSusunPesan = await kirim(`/api/rencana/${rencanaId}/agen/jalankan`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const jsonSusun = (await resSusunPesan.json()) as {
        ok: boolean;
        data?: {
          status_akhir?: string;
          data?: { draf_pesan?: { id: string } };
        };
      };
      const pesanId = jsonSusun.data?.data?.draf_pesan?.id;
      if (!pesanId) {
        throw new Error(`Draf pesan tidak terbuat: ${JSON.stringify(jsonSusun)}`);
      }
      for (const pihak of [calonA, calonB]) {
        const resSetujuPesan = await kirim(`/api/rencana/${rencanaId}/persetujuan`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pihak_id: pihak.id,
            objek: 'pesan_vendor',
            objek_id: pesanId,
            versi,
            keputusan: 'setuju',
          }),
        });
        if (!resSetujuPesan.ok) {
          throw new Error(`Persetujuan pesan_vendor gagal: ${resSetujuPesan.status} ${await resSetujuPesan.text()}`);
        }
      }
      const resKirimPesan = await kirim(`/api/pesan/${pesanId}/kirim`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `uji-vercel-${rencanaId}`,
        },
        body: JSON.stringify({}),
      });
      const jsonKirimPesan = (await resKirimPesan.json()) as {
        ok: boolean;
        kode?: string;
        pesan?: string;
        data?: { status?: string; pesan_id?: string; penawaran?: { id: string; sumber: string } | null };
      };
      console.log(
        '8d. Alur HITL -> Kirim Vendor Simulasi (data/balasan-vendor) =>',
        resKirimPesan.status,
        'susun:',
        jsonSusun.data?.status_akhir,
        'kirim:',
        jsonKirimPesan.ok
          ? `status=${jsonKirimPesan.data?.status}, penawaran=${jsonKirimPesan.data?.penawaran?.id ?? 'null'}`
          : `${jsonKirimPesan.kode}: ${jsonKirimPesan.pesan}`,
      );
    }

    // 7. Bersihkan data uji agar DB tetap bersih
    const admin = buatKlienAdmin();
    await admin.from('rencana').delete().eq('id', rencanaId);
    await admin.auth.admin.deleteUser(uid);
    console.log('9. Pembersihan data uji selesai.');
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('GALAT UJI LIVE:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
