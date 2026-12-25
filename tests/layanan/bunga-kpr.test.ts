import { describe, expect, it } from 'vitest';
import { ACUAN_BUNGA_KPR_2026, menyebutBankKpr, susunAcuanBungaKpr } from '../../src/layanan/bunga-kpr.js';
import { PencariPasarLive } from '../../src/layanan/pencarian-pasar.js';

const HARI_INI = '2026-12-25';
const barisBank = (kueri: string, hariIni = HARI_INI) =>
  susunAcuanBungaKpr(kueri, hariIni).kalimat.filter((k) => k.startsWith('- '));

describe('acuan bunga KPR', () => {
  it('menampilkan semua bank beserta sumbernya bila tidak ada bank yang disebut', () => {
    const { kalimat, sumber } = susunAcuanBungaKpr('promo bunga kpr terbaru', HARI_INI);
    const teks = kalimat.join('\n');
    for (const bank of ['BCA', 'Mandiri', 'BRI', 'BTN', 'BNI', 'CIMB Niaga', 'Danamon', 'Maybank', 'Panin', 'Permata', 'UOB']) {
      expect(teks).toContain(bank);
    }
    expect(sumber).toHaveLength(ACUAN_BUNGA_KPR_2026.length);
    expect(new Set(sumber.map((s) => s.url)).size).toBe(sumber.length);
    expect(sumber.every((s) => s.url.startsWith('https://'))).toBe(true);
  });

  it.each([
    ['bunga kpr panin', ['Panin Bank']],
    ['bunga KPR Bank Permata', ['Permata Bank']],
    ['bandingkan cimb niaga dan bni', ['BNI', 'CIMB Niaga']],
    ['kpr subsidi', ['BP Tapera (FLPP Subsidi)']],
  ])('"%s" hanya menampilkan bank yang disebut', (kueri, bank) => {
    expect(barisBank(kueri).map((b) => b.slice(2, b.indexOf(' (KPR')))).toEqual(bank);
  });

  it('memberi tahu bila masa berlaku bunga sudah lewat', () => {
    expect(barisBank('bca', '2026-12-31')[0]).toContain('Berlaku sampai 31 Desember 2026.');
    expect(barisBank('bca', '2027-01-01')[0]).toContain('Masa berlakunya sudah lewat (31 Desember 2026)');
    expect(barisBank('bri')[0]).toContain('sudah lewat');
    expect(barisBank('panin')[0]).not.toContain('erlaku');
  });

  it('menandai bank yang angkanya belum dibuka langsung di situsnya', () => {
    const TANDA = 'dari kutipan mesin pencari';
    for (const kueri of ['danamon', 'maybank', 'panin', 'bank permata', 'uob']) expect(barisBank(kueri)[0]).toContain(TANDA);
    for (const kueri of ['bca', 'mandiri', 'bri', 'btn', 'bni', 'cimb']) expect(barisBank(kueri)[0]).not.toContain(TANDA);
  });

  it('jujur bila catatan bank yang ditanyakan belum ada', () => {
    const { kalimat } = susunAcuanBungaKpr('bunga kpr bsi', HARI_INI);
    expect(kalimat[0]).toBe('Kami belum punya catatan bunga KPR BSI yang masih berlaku. Tanyakan langsung ke banknya.');
  });

  it.each(['promo panin', 'KPR Bank Permata', 'BSI', 'maybank'])('mengenali "%s" sebagai nama bank', (teks) => {
    expect(menyebutBankKpr(teks)).toBe(true);
  });

  it.each(['rumah di Permata Hijau', 'briefing vendor', 'rumah subsidi di Bekasi'])('tidak menganggap "%s" sebagai nama bank', (teks) => {
    expect(menyebutBankKpr(teks)).toBe(false);
  });

  it('jawaban cadangan mencantumkan semua sumber bank', async () => {
    const pencari = new PencariPasarLive({ aktifkanLive: false });
    const hasil = await pencari.cari({ kueri: 'promo bunga KPR terbaru', topik: 'bunga_kpr' });
    expect(hasil.mode_cadangan).toBe(true);
    expect(hasil.sumber).toHaveLength(ACUAN_BUNGA_KPR_2026.length);
  });
});
