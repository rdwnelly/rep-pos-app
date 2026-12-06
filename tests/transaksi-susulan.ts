/**
 * Uji Kasir Mode Transaksi Susulan.
 *
 * Cara menjalankan:  npm run test:susulan
 * (Bentuk dokumennya terhadap aturan server: tests/emulator-susulan.ts.)
 *
 * Yang dijaga:
 *   1. tanggal wajib, valid, dan tidak di masa depan — juga bila DIKETIK;
 *   2. total di layar = total yang diterima server (rumus bersama);
 *   3. kegagalan SESUDAH transaksi tersimpan (komisi agen, profil toko)
 *      tidak dilaporkan sebagai "gagal menyimpan" — itu memancing input
 *      ulang dan transaksi dobel;
 *   4. stok dicek ke server, tombol tidak bisa diketuk dua kali.
 */
import { readFileSync } from 'node:fs';
import { hitungTotalSusulan, periksaWaktuSusulan, qtyTersimpan } from '../utils/transaksiSusulan';
import { parseWaktuToko } from '../utils';

let lolos = 0;
let gagal = 0;
const cek = (nama: string, dapat: unknown, harap: unknown) => {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(dapat)}\n      harapan: ${JSON.stringify(harap)}`}`);
};

// "Sekarang" = 6 Des 2026 20:00 WIT
const SEKARANG = parseWaktuToko('2026-12-06 20:00:00').getTime();
const ok = (v: string) => periksaWaktuSusulan(v, SEKARANG) === null;

console.log('\nTanggal & jam transaksi susulan\n');
cek('kosong ditolak', ok(''), false);
cek('teks rusak ditolak', ok('2026-13-45T99:99'), false);
cek('kemarin diterima', ok('2026-12-05T14:30'), true);
cek('bulan lalu diterima', ok('2026-11-02T09:00'), true);
cek('"sekarang" dari isian bawaan diterima', ok('2026-12-06T20:00'), true);
cek('besok ditolak', ok('2026-12-07T09:00'), false);
cek('salah ketik tahun (2027) ditolak', ok('2027-12-05T14:30'), false);
cek('pesan menyebut "masa depan"', periksaWaktuSusulan('2026-12-07T09:00', SEKARANG)?.includes('masa depan'), true);

console.log('\nTotal di layar = total yang diterima server\n');
const kopi = { finalPrice: 15000, qty: 2 };
cek('tanpa diskon', hitungTotalSusulan([kopi], 0, 'FIXED'), { subtotal: 30000, potongan: 0, total: 30000 });
cek('diskon persen dibulatkan ke rupiah', hitungTotalSusulan([{ finalPrice: 33333, qty: 1 }], 7.5, 'PERCENTAGE'),
  { subtotal: 33333, potongan: 2500, total: 30833 });
cek('diskon nominal melebihi subtotal dibatasi', hitungTotalSusulan([kopi], 50000, 'FIXED').total, 0);
cek('diskon minus diabaikan (tidak menaikkan total)', hitungTotalSusulan([kopi], -5000, 'FIXED'), { subtotal: 30000, potongan: 0, total: 30000 });
cek('qty kosong dihitung 1, sama dengan yang disimpan', [qtyTersimpan(0), qtyTersimpan(''), qtyTersimpan(3)], [1, 1, 3]);
cek('total = subtotal − potongan selalu', [[kopi, 12.5, 'PERCENTAGE'], [kopi, 999, 'FIXED']].every(([c, d, j]) => {
  const h = hitungTotalSusulan([c as typeof kopi], d as number, j as 'PERCENTAGE' | 'FIXED');
  return h.total === h.subtotal - h.potongan;
}), true);

console.log('\nLayar Transaksi Susulan\n');
const layar = readFileSync('screens/BackdateEntry.tsx', 'utf8');
cek('layar memakai rumus bersama', layar.includes('hitungTotalSusulan(cart, discount, discountType)'), true);
cek('tanggal diperiksa: sebelum jendela bayar, sebelum QR, dan saat simpan',
  (layar.match(/periksaWaktuSusulan\(backdateTime\)/g) || []).length, 3);

const awalSimpan = layar.indexOf('const simpanSusulan = async');
const akhirSimpan = layar.indexOf('\n  return (', awalSimpan);
const simpan = layar.slice(awalSimpan, akhirSimpan);
const posTersimpan = simpan.indexOf('Transaksi SUDAH tersimpan');
cek('hanya penyimpanan transaksi yang bisa berakhir "Gagal menyimpan"',
  posTersimpan > 0 && simpan.lastIndexOf('Gagal menyimpan transaksi susulan') < posTersimpan, true);
cek('setelah gagal simpan, proses berhenti (tidak lanjut cetak/komisi)',
  /Gagal menyimpan transaksi susulan[\s\S]{0,120}\n\s*return;\s*\n\s*\}/.test(simpan), true);
cek('komisi agen yang gagal dilaporkan tersendiri, transaksi tetap dianggap tersimpan',
  /try \{\s*await StorageService\.saveTravelCommission\(autoCommission\);\s*\} catch/.test(simpan)
  && simpan.includes('SUDAH TERSIMPAN — jangan diinput ulang'), true);
cek('profil toko memakai data yang sudah dimuat (tidak tertahan saat sinyal buruk)',
  /const settings: StoreSettings = storeSettings\s*\|\|/.test(simpan), true);
cek('stok dicek dengan qty yang benar-benar disimpan',
  /periksaKeranjangKeServer\(\s*cart\.map\(\(i\) => \(\{ \.\.\.i, qty: qtyTersimpan\(i\.qty\) \}\)\)/.test(layar), true);
const awalQr = layar.indexOf('const tampilkanQr = async');
cek('Generate QRIS tidak bisa diketuk dua kali', /tampilkanQr = async \(\) => \{\s*if \(sedangSimpanRef\.current\) return;/.test(layar), true);
cek('Generate QRIS: tanggal & stok diputuskan sebelum QR tampil',
  layar.indexOf('periksaWaktuSusulan', awalQr) < layar.indexOf('setShowQrisModal(true)', awalQr)
  && layar.indexOf('putuskanStok()', awalQr) < layar.indexOf('setShowQrisModal(true)', awalQr), true);
cek('tunai kurang tidak lagi berlabel "Sisa Hutang BON"',
  layar.includes("paymentMethod === PaymentMethod.CASH ? 'Uang Kurang' : 'Sisa Hutang BON'"), true);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
