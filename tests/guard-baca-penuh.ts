/**
 * Penjaga: layar tidak boleh mengunduh SELURUH koleksi besar.
 *
 * Cara menjalankan:  npm run test:baca
 *
 * Proyek ini di paket Spark: 50.000 baca per hari, dan kalau habis,
 * kasir berhenti total sampai kuota direset pukul 17:00 WIT. Tiga
 * koleksi yang tumbuh setiap hari dan tidak pernah menyusut —
 * transactions, cashflow, purchases — dulu diunduh utuh oleh enam
 * layar setiap kali dibuka. Biayanya naik setiap hari tanpa ada satu
 * baris kode pun yang berubah.
 *
 * Pemanggilan seperti getTransactions() ringkas ditulis, jadi mudah
 * muncul lagi di layar baru. Penjaga ini menolaknya. Pakai
 * getDataRentang() atau getTransactionsDalamRentang() bersama
 * useRentangTanggal().
 *
 * Uji ini memindai berkas sumber, bukan perilaku runtime — yang dijaga
 * adalah cara penulisannya.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const AKAR = process.cwd();
const DIPINDAI = ['screens', 'components', 'hooks', 'app'];

/** Pemanggilan yang mengunduh seluruh koleksi besar. */
const PENUH = /\b(getTransactions|getCashFlow|getPurchases)\s*\(\s*\)/;

/**
 * Pengecualian, masing-masing dengan alasannya — supaya penambahan
 * berikutnya juga harus beralasan.
 */
const DIKECUALIKAN: Record<string, string> = {
  'screens/MonthlyReport.tsx':
    'piutang & pelunasan melintasi periode; pembayaran Tambah Pesanan hanya ada di paymentHistory. '
    + 'Lihat catatan di awal komponennya. Dibuka beberapa kali sebulan, bukan belasan kali sehari.',
};

const kumpulkan = (dir: string, hasil: string[] = []): string[] => {
  for (const nama of readdirSync(dir)) {
    const penuh = join(dir, nama);
    if (statSync(penuh).isDirectory()) {
      if (nama === 'node_modules' || nama === '.next') continue;
      kumpulkan(penuh, hasil);
    } else if (/\.(ts|tsx)$/.test(nama)) {
      hasil.push(penuh);
    }
  }
  return hasil;
};

const berkas = DIPINDAI.flatMap((d) => {
  try {
    return kumpulkan(join(AKAR, d));
  } catch {
    return [];
  }
});

const pelanggaran: string[] = [];
const dipakaiPengecualian = new Set<string>();

for (const f of berkas) {
  const rel = relative(AKAR, f);
  readFileSync(f, 'utf8').split('\n').forEach((isi, i) => {
    const bersih = isi.trim();
    if (bersih.startsWith('*') || bersih.startsWith('//')) return;
    if (!PENUH.test(isi)) return;
    if (rel in DIKECUALIKAN) {
      dipakaiPengecualian.add(rel);
      return;
    }
    pelanggaran.push(`${rel}:${i + 1}  ${bersih.slice(0, 80)}`);
  });
}

console.log(`\nMemindai ${berkas.length} berkas untuk pembacaan seluruh koleksi\n`);

if (pelanggaran.length) {
  console.log(`  ✗ ${pelanggaran.length} pembacaan seluruh koleksi:`);
  pelanggaran.forEach((p) => console.log(`      ${p}`));
  console.log(
    '\n  Di paket Spark, setiap pembukaan layar ini membaca SEMUA dokumen'
    + '\n  koleksinya. Pakai getDataRentang() + useRentangTanggal().\n',
  );
  process.exit(1);
}

console.log('  ✓ tidak ada layar yang mengunduh seluruh transactions / cashflow / purchases');

// Pengecualian yang tidak lagi dipakai harus dicabut, supaya daftar
// ini tidak diam-diam menjadi izin bagi siapa pun.
const basi = Object.keys(DIKECUALIKAN).filter((k) => !dipakaiPengecualian.has(k));
if (basi.length) {
  console.log(`  ✗ pengecualian basi, cabut dari daftar: ${basi.join(', ')}\n`);
  process.exit(1);
}
console.log(`  ✓ ${Object.keys(DIKECUALIKAN).length} pengecualian, semuanya masih beralasan\n`);
