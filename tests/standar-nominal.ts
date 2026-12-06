/**
 * Uji docs/STANDAR_NOMINAL.md — penulisan Rupiah & angka.
 *
 * Cara menjalankan:  npm run test:nominal
 *
 * Bagian 1 menguji fungsi di utils/index.ts.
 * Bagian 2 menyisir kode layar supaya tidak ada yang menulis nominal
 * dengan caranya sendiri (toFixed, toLocaleString, "Rp " + angka, "50k").
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  formatIDR, formatNumber, formatPersen, formatIDRRingkas, angkaNominal, tampilNominalInput,
} from '../utils';
import { generateESCPOSReceipt } from '../utils/escposEncoder';
import type { Transaction, StoreSettings } from '../types';

let gagal = 0;
let lolos = 0;
const cek = (nama: string, hasil: unknown, harapan: unknown) => {
  const ok = JSON.stringify(hasil) === JSON.stringify(harapan);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(hasil)}\n      harapan: ${JSON.stringify(harapan)}`}`);
};

console.log('\nRupiah: "Rp" + spasi + titik pemisah ribuan\n');
cek('0', formatIDR(0), 'Rp 0');
cek('500', formatIDR(500), 'Rp 500');
cek('25.000', formatIDR(25000), 'Rp 25.000');
cek('1.500.000', formatIDR(1500000), 'Rp 1.500.000');
cek('1.234.567.890', formatIDR(1234567890), 'Rp 1.234.567.890');
cek('teks angka "75000"', formatIDR('75000'), 'Rp 75.000');
cek('tanpa sen — dibulatkan', formatIDR(15000.6), 'Rp 15.001');
cek('minus di depan Rp', formatIDR(-50000), '-Rp 50.000');
cek('-0,4 dibulatkan jadi Rp 0 (bukan -Rp 0)', formatIDR(-0.4), 'Rp 0');
cek('kosong / null / bukan angka → Rp 0', [formatIDR(''), formatIDR(null), formatIDR(undefined), formatIDR('abc'), formatIDR(NaN), formatIDR(Infinity)], Array(6).fill('Rp 0'));

console.log('\nAngka biasa & desimal (koma)\n');
cek('1.250', formatNumber(1250), '1.250');
cek('desimal pakai koma', formatNumber(1234.5, 1), '1.234,5');
cek('desimal minus', formatNumber(-1234.56, 2), '-1.234,56');
cek('-0,0 tanpa minus', formatNumber(-0.01, 1), '0,0');
cek('-0 dibulatkan tanpa minus', formatNumber(-0.4), '0');

console.log('\nPersen\n');
cek('12,5%', formatPersen(12.5), '12,5%');
cek('40,0%', formatPersen(40), '40,0%');
cek('tanpa desimal', formatPersen(66.6, 0), '67%');
cek('bukan angka → 0,0%', formatPersen(NaN), '0,0%');

console.log('\nRingkas (sumbu grafik): rb / jt / M / T\n');
cek('950', formatIDRRingkas(950), 'Rp 950');
cek('250 rb', formatIDRRingkas(250000), 'Rp 250 rb');
cek('1,5 rb', formatIDRRingkas(1500), 'Rp 1,5 rb');
cek('1,5 jt', formatIDRRingkas(1500000), 'Rp 1,5 jt');
cek('999.999 → 1 jt (bukan 1.000 rb)', formatIDRRingkas(999999), 'Rp 1 jt');
cek('2 M', formatIDRRingkas(2e9), 'Rp 2 M');
cek('3,5 T', formatIDRRingkas(3.5e12), 'Rp 3,5 T');
cek('minus', formatIDRRingkas(-1500000), '-Rp 1,5 jt');
cek('0', formatIDRRingkas(0), 'Rp 0');

console.log('\nKolom isian nominal\n');
cek('ketik 1500000 → tampil 1.500.000', tampilNominalInput('1500000'), '1.500.000');
cek('angka → bertitik', tampilNominalInput(25000), '25.000');
cek('kosong tetap kosong', tampilNominalInput(''), '');
cek('nol di depan dibuang', tampilNominalInput('000123'), '123');
cek('nol tetap 0', tampilNominalInput(0), '0');
cek('teks bertitik dibaca ulang', tampilNominalInput('1.500.000'), '1.500.000');
cek('baca "Rp 1.500.000"', angkaNominal('Rp 1.500.000'), 1500000);
cek('baca kosong → 0', angkaNominal(''), 0);

console.log('\nStruk Bluetooth memakai aturan yang sama\n');
const tx = {
  id: 't1', date: '2026-12-04 10:30:00', items: [{ name: 'Noken', qty: 2, finalPrice: 1250000 }],
  totalAmount: 2500000, amountPaid: 3000000, change: 500000, paymentMethod: 'CASH',
} as unknown as Transaction;
const struk = Buffer.from(generateESCPOSReceipt(tx, { name: 'Toko', address: '', phone: '', bankAccount: '' } as StoreSettings)).toString('latin1');
cek('total tertulis "Rp 2.500.000"', struk.includes('Rp 2.500.000'), true);
cek('tidak ada "Rp -"', struk.includes('Rp -'), false);

console.log('\nTidak ada layar yang menulis nominal dengan caranya sendiri\n');
const akar = process.cwd();
const berkas: string[] = [];
const telusuri = (dir: string) => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (n === 'node_modules' || n.startsWith('.')) continue;
    if (statSync(p).isDirectory()) telusuri(p);
    else if (/\.(ts|tsx|js|jsx)$/.test(n)) berkas.push(p);
  }
};
for (const d of ['screens', 'components', 'app', 'utils', 'services', 'hooks', 'context', 'lib']) {
  try { telusuri(join(akar, d)); } catch { /* folder tidak ada */ }
}

/** Cari baris yang cocok dengan pola, kecuali baris komentar. */
const langgar = (pola: RegExp, kecuali: (f: string) => boolean = () => false) => {
  const temuan: string[] = [];
  for (const f of berkas) {
    const rel = relative(akar, f);
    if (kecuali(rel)) continue;
    readFileSync(f, 'utf8').split('\n').forEach((baris, i) => {
      const t = baris.trim();
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
      if (pola.test(baris)) temuan.push(`${rel}:${i + 1}`);
    });
  }
  return temuan;
};

cek('tidak ada .toFixed() di layar (desimal bertitik "12.5")',
  langgar(/\.toFixed\(/, (f) => f.startsWith('utils/')), []);
cek('tidak ada Intl.NumberFormat / toLocaleString untuk angka',
  langgar(/Intl\.NumberFormat|\.toLocaleString\(\s*(\)|['"]en)/), []);
cek('tidak ada "Rp " + angka dirangkai manual',
  langgar(/['"`]Rp\.? ?['"`]\s*\+|`Rp\.? ?\$\{/), []);
cek('tidak ada "Rp" menempel angka ("Rp0", "Rp.")',
  langgar(/Rp[0-9]|Rp\.\s?[0-9$]/), []);
cek('tidak ada singkatan "50k" / "1.5jt"',
  langgar(/[0-9]k<\/|[0-9]k['"`]|\}k['"`]|\}jt['"`]|\}rb['"`]/), []);
cek('formatIDR / formatNumber hanya didefinisikan di utils/index.ts',
  langgar(/(const|function)\s+(formatIDR|formatNumber)\b/, (f) => f === 'utils/index.ts'), []);
cek('kolom isian uang tidak lagi type="number"',
  langgar(/type="number"[^>]*value=\{[^}]*(harga|price|amount|total|cost|Sales|Revenue|Bonus|bayar)/i), []);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
