/**
 * Uji: kapan server menolak SELURUH transaksi kasir.
 *
 * Cara menjalankan:
 *   firebase emulators:exec --only firestore "node tests/rules-transaksi-hilang.mjs"
 *
 * Latar: transaksi kasir ditulis dalam SATU batch bersama pengurangan
 * stok setiap barangnya (services/firestore.ts → addTransaction). Batch
 * itu atomik: satu bagian ditolak → transaksinya ikut ditolak. Kasir
 * hanya menunggu jawaban server 2,5 detik; penolakan yang datang lebih
 * lambat (sinyal lemah, atau dikirim belakangan setelah offline) tidak
 * terlihat — struk sudah tercetak, lalu transaksinya lenyap dari
 * laporan.
 *
 * Uji ini mengunci dua penyebab penolakan yang bisa terjadi walau kasir
 * tidak berbuat salah — daftar produk di HP kasir dimuat sekali dan
 * bisa basi:
 *   1. produknya sudah dihapus di perangkat lain (mis. dirapikan
 *      sebagai data dobel);
 *   2. stoknya sudah habis dijual perangkat lain.
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, writeBatch, increment } from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'uji-rules-transaksi-hilang',
  firestore: { host: '127.0.0.1', port: 8080, rules: readFileSync('firestore.rules', 'utf8') },
});

const kasir = () => env.authenticatedContext('kasir1', { role: 'CASHIER' }).firestore();

let lolos = 0;
const gagal = [];
const cek = async (nama, janji, harusnya) => {
  try {
    await (harusnya === 'boleh' ? assertSucceeds(janji) : assertFails(janji));
    console.log(`  ✓ ${nama}  (${harusnya})`);
    lolos++;
  } catch {
    console.log(`  ✗ ${nama}  — seharusnya ${harusnya}`);
    gagal.push(nama);
  }
};

const siapkanProduk = (id, data) =>
  env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `products/${id}`), data));

const transaksiQr = (id, itemId) => ({
  date: '2026-12-06T10:00:00+09:00',
  items: [{ id: itemId, name: 'Tiket Masuk', qty: 1, finalPrice: 25000 }],
  totalAmount: 25000, amountPaid: 25000, change: 0,
  paymentStatus: 'LUNAS', paymentMethod: 'TRANSFER',
  customerName: 'Pelanggan Umum', cashierId: 'kasir1', cashierName: 'Kasir',
});

/** Persis bentuk batch addTransaction: transaksi + set-merge increment stok. */
const batchKasir = (db, idTx, itemId) => {
  const b = writeBatch(db);
  b.set(doc(db, `transactions/${idTx}`), transaksiQr(idTx, itemId), { merge: true });
  b.set(doc(db, `products/${itemId}`), { stock: increment(-1) }, { merge: true });
  return b.commit();
};

await env.clearFirestore();
console.log('\nTransaksi kasir ditolak utuh bila bagian stoknya ditolak\n');

await siapkanProduk('tiket', { name: 'Tiket Masuk', price: 25000, hpp: 0, stock: 50 });
await cek('QR pertama: produk ada, stok cukup', batchKasir(kasir(), 'tx1', 'tiket'), 'boleh');

await cek('QR kedua: produknya sudah dihapus di perangkat lain → SELURUH transaksi ditolak',
  batchKasir(kasir(), 'tx2', 'salinan-terhapus'), 'ditolak');

await siapkanProduk('kopi', { name: 'Kopi', price: 25000, hpp: 0, stock: 0 });
await cek('QR kedua: stok sudah habis dijual perangkat lain → SELURUH transaksi ditolak',
  batchKasir(kasir(), 'tx3', 'kopi'), 'ditolak');

console.log('\nCatat ulang tanpa memotong stok tetap diterima\n');
await cek('transaksi saja (tanpa tulisan stok) diterima',
  setDoc(doc(kasir(), 'transactions/tx2'), transaksiQr('tx2', 'salinan-terhapus')), 'boleh');

await env.cleanup();
console.log(gagal.length ? `\n${gagal.length} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal.length ? 1 : 0);
