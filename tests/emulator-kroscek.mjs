/**
 * Uji skrip kroscek laba terhadap emulator, dengan satu periode yang
 * angkanya dihitung dengan tangan — untuk rumus lama DAN rumus baru.
 *
 * Cara menjalankan:
 *   firebase emulators:exec --only firestore "node tests/emulator-kroscek.mjs"
 */
import { execFileSync } from 'node:child_process';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const PROJECT = 'demo-kroscek-uji';
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error('Jalankan lewat firebase emulators:exec.'); process.exit(1); }
initializeApp({ projectId: PROJECT });
const db = getFirestore();

let lolos = 0;
const gagal = [];
const cek = (nama, dapat, harap) => {
  if (JSON.stringify(dapat) === JSON.stringify(harap)) { console.log(`  ✓ ${nama}  -> ${JSON.stringify(dapat)}`); lolos++; }
  else { console.log(`  ✗ ${nama}  dapat ${JSON.stringify(dapat)}, harap ${JSON.stringify(harap)}`); gagal.push(nama); }
};

const item = (hpp, qty, finalPrice) => ({ id: 'p', name: 'X', hpp, qty, finalPrice });
const H = '2026-11-05 10:00:00';    // di dalam tutup buku Nov 2026 (18 Okt – 17 Nov)
const b = db.batch();
// Kasir: diskon 10rb, TANPA subtotal
b.set(db.doc('transactions/kasir'), { date: H, type: 'SALE', paymentMethod: 'CASH', paymentStatus: 'LUNAS', totalAmount: 90000, amountPaid: 90000, discountAmount: 10000, items: [item(50000, 1, 100000)] });
// Susulan: menyimpan subtotal
b.set(db.doc('transactions/susulan'), { date: H, type: 'SALE', paymentMethod: 'CASH', paymentStatus: 'LUNAS', subtotal: 100000, totalAmount: 100000, amountPaid: 100000, discountAmount: 0, items: [item(40000, 1, 100000)] });
// Barang tanpa HPP
b.set(db.doc('transactions/tanpahpp'), { date: H, type: 'SALE', paymentMethod: 'CASH', paymentStatus: 'LUNAS', totalAmount: 20000, amountPaid: 20000, items: [item(0, 1, 20000)] });
// Retur
b.set(db.doc('transactions/retur'), { date: H, type: 'RETURN', paymentMethod: 'CASH', paymentStatus: 'LUNAS', totalAmount: -50000, amountPaid: 0, items: [item(30000, 1, 50000)] });
// Di LUAR periode — tidak boleh ikut
b.set(db.doc('transactions/luar'), { date: '2026-10-01 10:00:00', type: 'SALE', paymentMethod: 'CASH', paymentStatus: 'LUNAS', totalAmount: 999999, amountPaid: 999999, items: [] });
// Arus kas
b.set(db.doc('cashflow/c1'), { date: H, type: 'KELUAR', category: 'Retur Penjualan', amount: 50000, paymentMethod: 'CASH', referenceId: 'retur' });
b.set(db.doc('cashflow/c2'), { date: H, type: 'KELUAR', category: 'Pelunasan Utang Supplier', amount: 300000, paymentMethod: 'TRANSFER', referenceId: 'beli1' });
b.set(db.doc('cashflow/c3'), { date: H, type: 'KELUAR', category: 'Prive', amount: 100000, paymentMethod: 'CASH' });
b.set(db.doc('cashflow/c4'), { date: H, type: 'KELUAR', category: 'Listrik & Air', amount: 40000, paymentMethod: 'CASH' });
b.set(db.doc('cashflow/c5'), { date: H, type: 'MASUK', category: 'Modal Tambahan', amount: 1000000 });
b.set(db.doc('cashflow/c6'), { date: H, type: 'MASUK', category: 'Pendapatan Jasa', amount: 25000 });
// Opname: kehilangan 2 barang ber-HPP 5rb
b.set(db.doc('products/p9'), { name: 'Gelang', hpp: 5000, price: 20000, stock: 10 });
b.set(db.doc('stock_adjustments/a1'), { date: H, productId: 'p9', productName: 'Gelang', type: 'DECREASE', qty: 2, reason: 'Hilang' });
await b.commit();

const out = execFileSync('npx', ['tsx', 'scripts/kroscek-laba.ts', '--periode', '2026-11', '--json'], {
  env: { ...process.env, GCLOUD_PROJECT: PROJECT, GOOGLE_APPLICATION_CREDENTIALS: '', FIREBASE_SERVICE_ACCOUNT_JSON: '' },
  encoding: 'utf8',
});
const r = JSON.parse(out.trim().split('\n').pop());

console.log(`\n${r.judul}\n`);
console.log('Rumus baru (dihitung dengan tangan)');
cek('penjualan bersih = 220rb − 10rb diskon − 50rb retur', r.baru.netSales, 160000);
cek('HPP = 50 + 40 + 0 − 30 (retur)', r.baru.hpp, 60000);
cek('LABA KOTOR = 160 − (60 + 10 opname)', r.baru.labaKotor, 90000);
cek('beban = listrik saja', r.baru.beban, 40000);
cek('pendapatan lain = jasa saja', r.baru.lain, 25000);
cek('LABA BERSIH = 90 − 40 + 25', r.baru.labaBersih, 75000);

console.log('\nRumus lama (ditiru, untuk perbandingan)');
cek('penjualan bersih lama (diskon dua kali)', r.lama.netSales, 150000);
cek('LABA KOTOR lama', r.lama.labaKotor, 50000);
cek('LABA BERSIH lama — lebih besar dari laba kotornya', r.lama.labaBersih, 585000);

console.log('\nPenyebab & mutu data');
cek('diskon ganda', [r.penyebab.diskonGanda, r.penyebab.transaksiDiskonGanda], [10000, 1]);
cek('HPP retur', r.penyebab.hppRetur, 30000);
cek('bukan beban', r.penyebab.bukanBeban, { RETUR_PENJUALAN: 50000, PEMBAYARAN_SUPPLIER: 300000, PENGAMBILAN_PEMILIK: 100000 });
cek('modal', r.penyebab.modal, 1000000);
cek('barang tanpa HPP terdeteksi', [r.mutu.itemTanpaHpp, r.mutu.omzetTanpaHpp], [1, 20000]);
cek('transaksi di luar periode tidak ikut', r.baru.netSales < 999999, true);

console.log(gagal.length ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal.length ? 1 : 0);
