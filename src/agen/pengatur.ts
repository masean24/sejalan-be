import { hitungKpr } from '../hitung/kpr.js';
import {
  alatBacaPenawaranSchema,
  alatCariBenturanSchema,
  alatCekKprSubsidiSchema,
  alatHitungKprSchema,
  alatHitungSkenarioSchema,
  alatKirimPermintaanSchema,
  alatKunciRencanaSchema,
  alatSimpanBiayaSchema,
  alatSusunVendorSchema,
  type NamaAlatAgen,
} from '../kontrak/alat.js';
import { formatRupiah, GalatAplikasi, type StatusRencana } from '../kontrak/umum.js';
import type { ButirBiayaTerbongkar } from '../layanan/ekstraktor-biaya.js';
import { BATAS_KUOTA_HARIAN, type LayananSejalan } from '../layanan/inti.js';
import type { KonteksAkses } from '../layanan/penyimpanan.js';
import { saringObjekSensitif } from '../layanan/privasi.js';
import { PenyediaLlmGanda, type KlienLlmAbstrak } from './penyedia-llm.js';

export interface HasilLangkahAgen {
  rencana_id: string;
  status_awal: StatusRencana;
  status_akhir: StatusRencana;
  versi: number;
  berhenti_di_gerbang_manusia: boolean;
  gerbang_menunggu?: 'batas_pesta' | 'pesan_vendor' | 'rencana_akhir';
  sub_tugas_dijalankan: Array<{
    langkah_ke: number;
    sub_tugas: string;
    alat: string;
    durasi_ms: number;
    sumber_pemicu: 'tool_call_llm' | 'orkestrator_deterministik';
    mode_cadangan: boolean;
  }>;
  ringkasan: string;
  penyedia_ai: 'agnes' | 'gemini' | 'cadangan_deterministik';
  mode_cadangan: boolean;
  data?: Record<string, unknown>;
}

/**
 * Memisahkan biaya terbongkar menjadi:
 * - persenPajakBp (mis. 15% katering -> 1500 bp, ikut turun bila jumlah tamu dikurangi)
 * - biayaTetapTambahan (mis. listrik, genset, transport, charge gedung)
 * - biayaLembur (biaya opsional yang dapat dipangkas pada skenario susun ulang tanpa lembur)
 */
function klasifikasiBiayaTambahan(
  biaya: ButirBiayaTerbongkar[],
  isiAsli: string,
): {
  persenPajakBp: number;
  biayaTetapTambahan: number;
  biayaLembur: number;
  totalTambahanPenuh: number;
} {
  let persenPajakBp = 0;
  let biayaTetapTambahan = 0;
  let biayaLembur = 0;
  let totalTambahanPenuh = 0;

  for (const item of biaya) {
    if (item.nilai === null) continue;
    const jenis = item.jenis.toLowerCase();
    // Harga paket utama bukan "biaya tambahan"
    if (
      jenis === 'katering' ||
      jenis === 'sewa_gedung' ||
      jenis === 'paket_wo' ||
      jenis === 'dekorasi' ||
      jenis === 'dokumentasi' ||
      jenis === 'rias_pengantin'
    ) {
      continue;
    }

    totalTambahanPenuh += item.nilai;

    if (/(lembur|overtime|tambahan_durasi)/i.test(jenis)) {
      biayaLembur += item.nilai;
    } else if (/(pajak|layanan)/i.test(jenis)) {
      const cocokPersen =
        item.kutipan.match(/(\d{1,2})\s*%/) ??
        isiAsli.match(/(?:pajak|layanan)[^.\n]{0,25}(\d{1,2})\s*%/i);
      if (cocokPersen?.[1]) {
        persenPajakBp += Number(cocokPersen[1]) * 100;
      } else {
        biayaTetapTambahan += item.nilai;
      }
    } else {
      biayaTetapTambahan += item.nilai;
    }
  }

  return {
    persenPajakBp,
    biayaTetapTambahan,
    biayaLembur,
    totalTambahanPenuh,
  };
}

/**
 * Orkestrator Agen AI Hibrida:
 * - Memakai **Native Tool Calling LLM** (Agnes AI `tools` -> failover Gemini `functionDeclarations`)
 *   sehingga LLM sungguhan merencanakan dan mengeksekusi alat tervalidasi Zod.
 * - Semua angka tetap dihitung di fungsi murni `src/hitung/` dan seluruh gerbang
 *   *Human-in-the-Loop* tetap ditegakkan secara keras di lapisan layanan & SQL.
 * - Memiliki *Circuit Breaker* deterministik penuh (`mode_cadangan: true`) bila kedua LLM offline.
 */
export class PengaturAgenSejalan {
  constructor(
    private readonly layanan: LayananSejalan,
    private readonly llm: KlienLlmAbstrak = new PenyediaLlmGanda(),
  ) {}

  async jalankanLangkah(
    akses: KonteksAkses,
    rencanaId: string,
    opsi: { instruksi?: string; jumlah_tamu?: number } = {},
  ): Promise<HasilLangkahAgen> {
    await this.layanan.penyimpanan.pakaiKuotaHarian(
      akses.userId,
      'panggilan_ai',
      BATAS_KUOTA_HARIAN.panggilan_ai,
    );

    const rencana = await this.layanan.penyimpanan.ambilRencanaLengkap(
      akses,
      rencanaId,
    );
    if (!rencana) {
      throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Rencana tidak ditemukan.', 404);
    }

    const statusAwal = rencana.status as StatusRencana;
    const targetTamu = opsi.jumlah_tamu ?? rencana.target_tamu;
    const subTugasDijalankan: HasilLangkahAgen['sub_tugas_dijalankan'] = [];
    let urutanLangkah = 0;

    const catat = async (
      subTugas: string,
      alat: string,
      masukan: unknown,
      hasil: unknown,
      durasiMs: number,
      sumberPemicu: 'tool_call_llm' | 'orkestrator_deterministik',
      modeCadangan = false,
      galat: string | null = null,
    ) => {
      urutanLangkah += 1;
      await this.layanan.penyimpanan.catatRiwayatAgen({
        rencana_id: rencanaId,
        langkah_ke: urutanLangkah,
        sub_tugas: subTugas,
        alat,
        masukan: saringObjekSensitif(masukan),
        hasil: saringObjekSensitif({ ...((hasil as Record<string, unknown>) ?? {}), sumber_pemicu: sumberPemicu }),
        durasi_ms: durasiMs,
        mode_cadangan: modeCadangan,
        galat,
      });
      subTugasDijalankan.push({
        langkah_ke: urutanLangkah,
        sub_tugas: subTugas,
        alat,
        durasi_ms: durasiMs,
        sumber_pemicu: sumberPemicu,
        mode_cadangan: modeCadangan,
      });
    };

    // Dispatcher tervalidasi Zod untuk Native Tool Calling LLM
    const jalankanAlatTervalidasi = async (
      namaAlat: NamaAlatAgen,
      argumenMentah: Record<string, unknown>,
    ): Promise<Record<string, unknown>> => {
      const t = Date.now();
      let hasil: Record<string, unknown>;

      switch (namaAlat) {
        case 'hitung_skenario': {
          const arg = alatHitungSkenarioSchema.parse({
            ...argumenMentah,
            rencana_id: rencanaId,
          });
          const res = await this.layanan.hitungSkenario(akses, rencanaId, {
            harga_per_tamu: arg.harga_per_tamu,
            kebutuhan_lain: arg.kebutuhan_lain,
            biaya_tambahan: arg.biaya_tambahan,
            persen_pajak_bp: 0,
            biaya_tetap_tambahan: 0,
            biaya_lembur: 0,
          });
          hasil = {
            versi: res.versi,
            cicilan_awal: res.kpr.cicilanAwal,
            cicilan_lanjut: res.kpr.cicilanLanjut,
            rasio_lanjut_bp: res.kpr.rasioLanjutBp,
            skenario: res.skenario.map((s) => ({
              label: s.label,
              jumlah_tamu: s.jumlah_tamu,
              biaya_pesta: s.biaya_pesta,
              bulan_menunggu: s.bulan_menunggu,
            })),
          };
          break;
        }
        case 'hitung_kpr': {
          const arg = alatHitungKprSchema.parse(argumenMentah);
          const res = hitungKpr({
            pinjaman: arg.pinjaman,
            tenorTahun: arg.tenor_tahun,
            bungaPromoBp: arg.bunga_promo_bp,
            lamaPromoTahun: arg.lama_promo_tahun,
            bungaLanjutBp: arg.bunga_lanjut_bp,
            gajiGabungan: arg.gaji_gabungan,
            cicilanLain: arg.cicilan_lain,
            batasRasioBp: arg.batas_rasio_bp,
          });
          hasil = {
            cicilan_awal: res.cicilanAwal,
            cicilan_lanjut: res.cicilanLanjut,
            rasio_lanjut_bp: res.rasioLanjutBp,
            lewat_batas: res.lewatBatasRasio,
          };
          break;
        }
        case 'cek_kpr_subsidi': {
          const arg = alatCekKprSubsidiSchema.parse(argumenMentah);
          const res = await this.layanan.cekSubsidi({
            wilayah: arg.wilayah,
            gaji_gabungan: arg.gaji_gabungan,
            status_nikah: arg.status_nikah,
            punya_rumah: arg.sudah_punya_rumah,
            harga_rumah: arg.harga_rumah,
          });
          hasil = res as unknown as Record<string, unknown>;
          break;
        }
        case 'cari_benturan': {
          alatCariBenturanSchema.parse({ rencana_id: rencanaId });
          hasil = (await this.layanan.cariBenturan(akses, rencanaId)) as unknown as Record<
            string,
            unknown
          >;
          break;
        }
        case 'susun_vendor': {
          const arg = alatSusunVendorSchema.parse({
            kota_kab: argumenMentah.kota_kab ?? rencana.kota_kab,
            jumlah_tamu: argumenMentah.jumlah_tamu ?? targetTamu,
            batas_biaya: argumenMentah.batas_biaya ?? 120_000_000,
          });
          hasil = (await this.layanan.susunVendor(
            arg.kota_kab,
            arg.jumlah_tamu,
            arg.batas_biaya,
          )) as unknown as Record<string, unknown>;
          break;
        }
        case 'baca_penawaran': {
          const arg = alatBacaPenawaranSchema.parse(argumenMentah);
          const pn = await this.layanan.penyimpanan.ambilPenawaranById(
            akses,
            arg.penawaran_id,
          );
          if (!pn) throw new GalatAplikasi('TIDAK_DITEMUKAN', 'Penawaran tidak ditemukan.', 404);
          hasil = {
            penawaran_id: pn.id,
            vendor_nama: pn.vendor_nama,
            isi_asli: pn.isi_asli,
          };
          break;
        }
        case 'simpan_biaya': {
          const arg = alatSimpanBiayaSchema.parse(argumenMentah);
          const tersimpan = await this.layanan.simpanBiaya(
            akses,
            arg.penawaran_id,
            arg.daftar_biaya,
          );
          hasil = { jumlah_tersimpan: tersimpan.length, biaya: tersimpan };
          break;
        }
        case 'kirim_permintaan': {
          const arg = alatKirimPermintaanSchema.parse(argumenMentah);
          hasil = (await this.layanan.kirimPesan(
            akses,
            arg.pesan_id,
            arg.kunci_idempoten,
          )) as unknown as Record<string, unknown>;
          break;
        }
        case 'kunci_rencana': {
          const arg = alatKunciRencanaSchema.parse(argumenMentah);
          hasil = (await this.layanan.kunciRencana(
            akses,
            arg.rencana_id,
            arg.versi,
          )) as unknown as Record<string, unknown>;
          break;
        }
      }

      await catat(
        `Eksekusi alat ${namaAlat} oleh agen AI`,
        namaAlat,
        argumenMentah,
        hasil,
        Date.now() - t,
        'tool_call_llm',
        false,
      );
      return hasil;
    };

    // 1. DRAF -> Native Tool Calling LLM (hitung_skenario + cari_benturan + cek_kpr_subsidi) -> BERHENTI di MENUNGGU_BATAS
    if (statusAwal === 'DRAF') {
      const profil = rencana.profil_dana;
      const kpr = rencana.rencana_kpr;

      const loopLlm = await this.llm.jalankanLoopAlat({
        promptSistem: `Kamu adalah agen perencana pernikahan & KPR Sejalan.
ATURAN MUTLAK:
1. Kamu DILARANG menghitung uang sendiri. WAJIB panggil alat \`hitung_skenario\` dan \`cari_benturan\` (serta \`cek_kpr_subsidi\` bila relevan) untuk mendapatkan angka terverifikasi.
2. Jangan pernah menyebut atau menebak nominal batas_rahasia.
3. Setelah selesai memanggil alat, jelaskan hasilnya dalam 2 kalimat bahasa Indonesia sederhana dan ingatkan bahwa rencana menunggu persetujuan kedua calon.`,
        promptPengguna: `rencana_id: ${rencanaId}
kota_kab: ${rencana.kota_kab}
target_tamu: ${targetTamu}
harga_per_tamu: ${rencana.harga_per_tamu}
kebutuhan_lain: ${rencana.kebutuhan_lain}
batas_tunggu_bulan: ${rencana.batas_tunggu_bulan}
gaji_gabungan: ${profil?.gaji_gabungan ?? 0}
harga_rumah: ${kpr?.harga_rumah ?? 0}
Instruksi pengguna: ${opsi.instruksi ?? 'Analisis kondisi awal dan hitung 3 skenario pesta serta dampak ke KPR.'}`,
        alatDiizinkan: ['hitung_skenario', 'cari_benturan', 'cek_kpr_subsidi'],
        eksekutor: jalankanAlatTervalidasi,
        maksIterasi: 4,
      });

      // Pastikan skenario & benturan tetap lengkap meski LLM hanya memanggil sebagian alat atau offline
      const dipanggil = new Set(loopLlm.alatDipanggil.map((a) => a.nama));
      let hasilSkenarioData: Record<string, unknown> | undefined;
      if (!dipanggil.has('hitung_skenario')) {
        const t1 = Date.now();
        const res = await this.layanan.hitungSkenario(akses, rencanaId, {
          harga_per_tamu: rencana.harga_per_tamu,
          kebutuhan_lain: rencana.kebutuhan_lain,
          biaya_tambahan: 0,
          persen_pajak_bp: 0,
          biaya_tetap_tambahan: 0,
          biaya_lembur: 0,
        });
        hasilSkenarioData = { skenario: res.skenario, kpr: res.kpr };
        await catat(
          `Menghitung skenario pesta (${targetTamu} tamu) dan cicilan KPR pasca-promo`,
          'hitung_skenario',
          { rencana_id: rencanaId, target_tamu: targetTamu },
          { jumlah_skenario: res.skenario.length, cicilan_lanjut: res.kpr.cicilanLanjut },
          Date.now() - t1,
          'orkestrator_deterministik',
          loopLlm.modeCadangan,
        );
      }

      let hasilBenturanData: unknown;
      if (!dipanggil.has('cari_benturan')) {
        const t2 = Date.now();
        const res = await this.layanan.cariBenturan(akses, rencanaId);
        hasilBenturanData = res.benturan;
        await catat(
          'Memeriksa benturan syarat pasangan dan batas KPR tanpa membuka batas rahasia',
          'cari_benturan',
          { rencana_id: rencanaId },
          { jumlah_benturan: res.benturan.length },
          Date.now() - t2,
          'orkestrator_deterministik',
          loopLlm.modeCadangan,
        );
      }

      const rencanaTerkini = await this.layanan.penyimpanan.ambilRencanaLengkap(
        akses,
        rencanaId,
      );
      if (rencanaTerkini?.status === 'DRAF') {
        await this.layanan.penyimpanan.ubahStatusRencana(
          akses,
          rencanaId,
          'MENUNGGU_BATAS',
        );
      }

      const ringkasanFallback = `Skenario untuk target ${targetTamu} tamu dan dampaknya ke KPR sudah dihitung. Agen berhenti di gerbang persetujuan batas pesta menunggu kedua calon.`;
      return {
        rencana_id: rencanaId,
        status_awal: statusAwal,
        status_akhir: 'MENUNGGU_BATAS',
        versi: rencanaTerkini?.versi ?? rencana.versi,
        berhenti_di_gerbang_manusia: true,
        gerbang_menunggu: 'batas_pesta',
        sub_tugas_dijalankan: subTugasDijalankan,
        ringkasan: loopLlm.ringkasan || ringkasanFallback,
        penyedia_ai: loopLlm.penyediaDipakai,
        mode_cadangan: loopLlm.modeCadangan,
        data: {
          skenario: hasilSkenarioData?.skenario ?? rencanaTerkini?.skenario ?? [],
          benturan: hasilBenturanData ?? [],
        },
      };
    }

    // 2. MENUNGGU_BATAS -> Berhenti keras menunggu persetujuan dua calon
    if (statusAwal === 'MENUNGGU_BATAS') {
      return {
        rencana_id: rencanaId,
        status_awal: statusAwal,
        status_akhir: statusAwal,
        versi: rencana.versi,
        berhenti_di_gerbang_manusia: true,
        gerbang_menunggu: 'batas_pesta',
        sub_tugas_dijalankan: [],
        ringkasan:
          'Agen berhenti di gerbang persetujuan manusia. Kedua calon pengantin wajib menyetujui batas pesta sebelum agen menyusun pesan ke vendor.',
        penyedia_ai: 'cadangan_deterministik',
        mode_cadangan: false,
      };
    }

    // 3. MENYUSUN_PESAN -> Native Tool Calling susun_vendor -> buat draf pesan bersih -> BERHENTI di MENUNGGU_IZIN_KIRIM
    if (statusAwal === 'MENYUSUN_PESAN') {
      const batasPestaAcuan = Math.max(
        50_000_000,
        (rencana.profil_dana?.tabungan ?? 180_000_000) -
          (rencana.profil_dana?.dana_darurat ?? 30_000_000) -
          30_000_000,
      );

      const loopLlm = await this.llm.jalankanLoopAlat({
        promptSistem: `Kamu adalah agen Sejalan. Panggil alat \`susun_vendor\` untuk mencari kombinasi paket vendor di kota pengguna. Jangan pernah mengirim pesan ke vendor tanpa izin manusia.`,
        promptPengguna: `kota_kab: ${rencana.kota_kab}, jumlah_tamu: ${targetTamu}, batas_biaya: ${batasPestaAcuan}. Instruksi: ${opsi.instruksi ?? 'Susun rekomendasi vendor simulasi.'}`,
        alatDiizinkan: ['susun_vendor'],
        eksekutor: jalankanAlatTervalidasi,
        maksIterasi: 2,
      });

      const paketVendor = await this.layanan.susunVendor(
        rencana.kota_kab,
        targetTamu,
        batasPestaAcuan,
      );

      if (!loopLlm.alatDipanggil.some((a) => a.nama === 'susun_vendor')) {
        await catat(
          'Menyusun kombinasi vendor simulasi sesuai kota dan anggaran',
          'susun_vendor',
          { kota_kab: rencana.kota_kab, jumlah_tamu: targetTamu, batas_biaya: batasPestaAcuan },
          { jumlah_kombinasi: paketVendor.kombinasi.length },
          1,
          'orkestrator_deterministik',
          loopLlm.modeCadangan,
        );
      }

      const vendorDipilih =
        paketVendor.vendor_simulasi[0] ??
        (await this.layanan.penyimpanan.ambilDaftarVendor())[0];
      if (!vendorDipilih) {
        throw new GalatAplikasi(
          'TIDAK_DITEMUKAN',
          'Belum ada vendor simulasi tersedia.',
          404,
        );
      }

      const t2 = Date.now();
      const isiPesan = `Halo ${vendorDipilih.nama}, kami berencana mengadakan acara pernikahan untuk sekitar ${targetTamu} tamu di ${rencana.kota_kab}. Mohon rincian harga paket beserta seluruh biaya tambahan (pajak, jasa layanan, listrik/genset, lembur, atau biaya vendor luar) jika ada. Terima kasih.`;
      const draf = await this.layanan.buatDrafPesan(akses, rencanaId, {
        vendor_id: vendorDipilih.id,
        jumlah_tamu: targetTamu,
        isi: isiPesan,
      });
      await catat(
        'Menyusun draf permintaan penawaran tanpa data rahasia dan menahan sebelum kirim',
        'susun_vendor',
        { vendor_id: vendorDipilih.id, jumlah_tamu: targetTamu },
        { pesan_id: draf.id, status: 'draf' },
        Date.now() - t2,
        'orkestrator_deterministik',
        loopLlm.modeCadangan,
      );

      return {
        rencana_id: rencanaId,
        status_awal: statusAwal,
        status_akhir: 'MENUNGGU_IZIN_KIRIM',
        versi: rencana.versi,
        berhenti_di_gerbang_manusia: true,
        gerbang_menunggu: 'pesan_vendor',
        sub_tugas_dijalankan: subTugasDijalankan,
        ringkasan:
          loopLlm.ringkasan ||
          `Draf pesan untuk ${vendorDipilih.nama} (${targetTamu} tamu) sudah siap. Kedua calon harus menyetujui draf ini sebelum pesan boleh dikirim.`,
        penyedia_ai: loopLlm.penyediaDipakai,
        mode_cadangan: loopLlm.modeCadangan,
        data: { draf_pesan: draf, kombinasi: paketVendor.kombinasi },
      };
    }

    // 4. MENUNGGU_IZIN_KIRIM -> Agen tidak boleh mengirim tanpa persetujuan di DB!
    if (statusAwal === 'MENUNGGU_IZIN_KIRIM') {
      return {
        rencana_id: rencanaId,
        status_awal: statusAwal,
        status_akhir: statusAwal,
        versi: rencana.versi,
        berhenti_di_gerbang_manusia: true,
        gerbang_menunggu: 'pesan_vendor',
        sub_tugas_dijalankan: [],
        ringkasan:
          'Pesan belum boleh dikirim. Agen menunggu persetujuan kedua calon di basis data.',
        penyedia_ai: 'cadangan_deterministik',
        mode_cadangan: false,
      };
    }

    // 5. MEMERIKSA_BIAYA -> Bongkar biaya, pisahkan pajak % / tetap / lembur (Audit Fix #4), susun ulang (maks 3x), ke MENUNGGU_KUNCI
    if (statusAwal === 'MEMERIKSA_BIAYA') {
      const daftarPenawaran = await this.layanan.ambilDaftarPenawaran(akses, rencanaId);
      const penawaranTerbaru = daftarPenawaran[0];
      if (!penawaranTerbaru) {
        throw new GalatAplikasi(
          'TIDAK_DITEMUKAN',
          'Belum ada penawaran vendor untuk diperiksa.',
          404,
        );
      }

      const t1 = Date.now();
      await catat(
        'Membaca teks mentah balasan vendor sebagai data (anti perintah injeksi)',
        'baca_penawaran',
        { penawaran_id: penawaranTerbaru.id },
        { panjang_teks: penawaranTerbaru.isi_asli.length, sumber: penawaranTerbaru.sumber },
        Date.now() - t1,
        'orkestrator_deterministik',
      );

      const t2 = Date.now();
      const hasilEkstrak = await this.llm.ekstrakPenawaran(
        penawaranTerbaru.isi_asli,
        targetTamu,
      );
      const biayaTersimpan =
        hasilEkstrak.biaya.length > 0
          ? await this.layanan.simpanBiaya(akses, penawaranTerbaru.id, hasilEkstrak.biaya)
          : [];
      await catat(
        'Memvalidasi kutipan asli dan menyimpan rincian biaya terbongkar',
        'simpan_biaya',
        {
          penawaran_id: penawaranTerbaru.id,
          penyedia: hasilEkstrak.penyediaDipakai,
          terdeteksi_injeksi: hasilEkstrak.terdeteksiInjeksi,
        },
        { jumlah_biaya: biayaTersimpan.length, vendor_penuh: hasilEkstrak.vendorPenuh },
        Date.now() - t2,
        hasilEkstrak.modeCadangan ? 'orkestrator_deterministik' : 'tool_call_llm',
        hasilEkstrak.modeCadangan,
      );

      // Audit Fix #4: Klasifikasi pajak % katering, biaya tetap, & lembur opsional
      const klasifikasi = klasifikasiBiayaTambahan(
        biayaTersimpan,
        penawaranTerbaru.isi_asli,
      );

      const t3 = Date.now();
      const ulangSkenario = await this.layanan.hitungSkenario(akses, rencanaId, {
        harga_per_tamu: rencana.harga_per_tamu,
        kebutuhan_lain: rencana.kebutuhan_lain,
        biaya_tambahan: klasifikasi.totalTambahanPenuh,
        persen_pajak_bp: klasifikasi.persenPajakBp,
        biaya_tetap_tambahan: klasifikasi.biayaTetapTambahan,
        biaya_lembur: klasifikasi.biayaLembur,
      });

      const skenarioTarget =
        ulangSkenario.skenario[ulangSkenario.skenario.length - 1];
      const perluSusunUlang =
        skenarioTarget &&
        (skenarioTarget.bulan_menunggu === null ||
          skenarioTarget.bulan_menunggu > rencana.batas_tunggu_bulan);

      let susunUlangKe = rencana.jumlah_susun_ulang;
      if (perluSusunUlang) {
        susunUlangKe = await this.layanan.penyimpanan.tambahSusunUlang(akses, rencanaId);
      }

      const rekomendasiAman =
        [...ulangSkenario.skenario]
          .reverse()
          .find(
            (s) =>
              s.bulan_menunggu !== null &&
              s.bulan_menunggu <= rencana.batas_tunggu_bulan &&
              s.sisa_dana >= 0,
          ) ?? ulangSkenario.skenario[0];

      await catat(
        perluSusunUlang
          ? `Biaya tambahan ${formatRupiah(klasifikasi.totalTambahanPenuh)} melewati batas tunggu; menyusun ulang opsi (percobaan ke-${susunUlangKe}/3)`
          : 'Menghitung ulang dampak biaya terbongkar ke rencana KPR',
        'hitung_skenario',
        {
          rencana_id: rencanaId,
          biaya_tambahan: klasifikasi.totalTambahanPenuh,
          persen_pajak_bp: klasifikasi.persenPajakBp,
          biaya_lembur: klasifikasi.biayaLembur,
          susun_ulang_ke: susunUlangKe,
        },
        {
          opsi_rekomendasi: rekomendasiAman?.label ?? 'perlu penyesuaian syarat',
          biaya_rekomendasi: rekomendasiAman?.biaya_pesta ?? null,
          bulan_rekomendasi: rekomendasiAman?.bulan_menunggu ?? null,
        },
        Date.now() - t3,
        'orkestrator_deterministik',
        hasilEkstrak.modeCadangan,
      );

      await this.layanan.penyimpanan.ubahStatusRencana(akses, rencanaId, 'MENUNGGU_KUNCI');

      const ringkasanDasar = hasilEkstrak.vendorPenuh
        ? 'Vendor menyatakan penuh. Agen menyarankan memilih vendor alternatif dari daftar Jabodetabek.'
        : `Agen membongkar biaya tambahan sebesar ${formatRupiah(klasifikasi.totalTambahanPenuh)} dari penawaran ${penawaranTerbaru.vendor_nama}. Rekomendasi aman: ${rekomendasiAman?.label ?? 'penyesuaian jumlah tamu'} (${formatRupiah(rekomendasiAman?.biaya_pesta ?? 0)}, KPR siap ${rekomendasiAman?.bulan_menunggu ?? '?'} bulan).`;

      const narasi = await this.llm.susunRingkasanLangkah({
        status: 'MENUNGGU_KUNCI',
        ringkasanData: ringkasanDasar,
        instruksi: opsi.instruksi ?? '',
      });

      return {
        rencana_id: rencanaId,
        status_awal: statusAwal,
        status_akhir: 'MENUNGGU_KUNCI',
        versi: ulangSkenario.versi,
        berhenti_di_gerbang_manusia: true,
        gerbang_menunggu: 'rencana_akhir',
        sub_tugas_dijalankan: subTugasDijalankan,
        ringkasan: narasi.ringkasan,
        penyedia_ai: hasilEkstrak.penyediaDipakai,
        mode_cadangan: hasilEkstrak.modeCadangan || narasi.modeCadangan,
        data: {
          biaya_terbongkar: biayaTersimpan,
          biaya_tambahan_rupiah: klasifikasi.totalTambahanPenuh,
          susun_ulang_ke: susunUlangKe,
          opsi_rekomendasi: rekomendasiAman ?? null,
          skenario: ulangSkenario.skenario,
        },
      };
    }

    // 6. MENUNGGU_KUNCI / TERKUNCI / MENUNGGU_BALASAN
    return {
      rencana_id: rencanaId,
      status_awal: statusAwal,
      status_akhir: statusAwal,
      versi: rencana.versi,
      berhenti_di_gerbang_manusia: statusAwal === 'MENUNGGU_KUNCI',
      gerbang_menunggu: statusAwal === 'MENUNGGU_KUNCI' ? 'rencana_akhir' : undefined,
      sub_tugas_dijalankan: [],
      ringkasan:
        statusAwal === 'TERKUNCI'
          ? 'Rencana sudah terkunci dan disepakati kedua calon pengantin.'
          : statusAwal === 'MENUNGGU_KUNCI'
            ? 'Usulan akhir sudah siap. Agen menunggu persetujuan rencana akhir dari kedua calon untuk mengunci rencana.'
            : 'Menunggu balasan penawaran vendor.',
      penyedia_ai: 'cadangan_deterministik',
      mode_cadangan: false,
    };
  }
}
