import 'dotenv/config';
import { bacaCsvHarga } from '../src/basisdata/harga-csv.js';
import { buatKlienAdmin } from '../src/basisdata/klien.js';

async function jalankan() {
  const data = bacaCsvHarga();
  const admin = buatKlienAdmin();

  const { error: errorHapus } = await admin
    .from('harga')
    .delete()
    .eq('status', 'contoh');
  if (errorHapus) {
    console.error('Gagal membersihkan data harga contoh lama:', errorHapus.message);
    process.exit(1);
  }

  const { error: errorSisip } = await admin.from('harga').insert(data);
  if (errorSisip) {
    console.error('Gagal memuat harga ke Supabase:', errorSisip.message);
    process.exit(1);
  }

  console.log(
    `Berhasil memuat ${data.length} baris harga Jabodetabek ke tabel public.harga.`,
  );
}

void jalankan();
