/**
 * Uji aturan penghapusan transaksi.
 *
 * Cara menjalankan:
 *   firebase emulators:exec --only firestore "node tests/rules-hapus-transaksi.mjs"
 *
 * Penghapusan transaksi dibuka untuk SEMUA peran. Itu keputusan
 * operasional, dan uji ini ada untuk dua hal.
 *
 * Pertama, membuktikan jalurnya benar-benar lolos ujung ke ujung.
 * Satu penghapusan adalah batch atomik yang menyentuh empat koleksi:
 * transactions, products (stok dikembalikan), cashflow (cermin
 * pendapatan), dan travel_commissions (komisi agen). Membuka aturan
 * pada transactions saja tidak cukup — batch yang satu tulisannya
 * ditolak gagal UTUH, dan di layar hasilnya cuma "Missing or
 * insufficient permissions" tanpa petunjuk koleksi mana penyebabnya.
 * Itulah bentuk kegagalan yang paling mahal dilacak, jadi setiap
 * koleksi diuji di sini satu per satu.
 *
 * Kedua, menjaga batas yang TIDAK ikut dibuka: catatan kas manual
 * tetap hak OWNER, dan koreksi komisi tetap bukan pekerjaan Gudang.
 * Kalau suatu saat aturannya dilonggarkan lebih jauh dari yang
 * diminta, uji inilah yang gagal lebih dulu.
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteDoc, increment } from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'uji-rules-hapus-transaksi',
  firestore: {
    host: '127.0.0.1',
    port: 8080,
    rules: readFileSync('firestore.rules', 'utf8'),
  },
});

const sebagai = (uid, role) => env.authenticatedContext(uid, { role }).firestore();
const kasir = () => sebagai('kasir1', 'CASHIER');
const kasirLain = () => sebagai('kasir2', 'CASHIER');
const admin = () => sebagai('admin1', 'ADMIN');
const owner = () => sebagai('owner1', 'OWNER');
const gudang = () => sebagai('gudang1', 'GUDANG');
const tamu = () => env.unauthenticatedContext().firestore();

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

/** Menyiapkan dokumen lewat jalur istimewa, menembus aturan. */
const siapkan = async (jalur, data) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), jalur), data);
  });
};

const transaksi = (id, cashierId = 'kasir1', extra = {}) => ({
  id,
  invoiceNumber: 'INV-' + id,
  date: '2026-11-28 10:00:00',
  items: [{ id: 'p1', name: 'Noken', qty: 2, price: 150000, finalPrice: 150000 }],
  subtotal: 300000,
  discountAmount: 0,
  totalAmount: 300000,
  amountPaid: 300000,
  change: 0,
  paymentStatus: 'LUNAS',
  paymentMethod: 'CASH',
  customerName: 'Umum',
  cashierId,
  cashierName: 'Petugas',
  ...extra,
});

await env.clearFirestore();

console.log('\nDokumen transaksi — semua peran boleh menghapus\n');

for (const [nama, db] of [
  ['kasir menghapus transaksinya sendiri', kasir],
  ['gudang menghapus transaksi', gudang],
  ['admin menghapus transaksi', admin],
  ['owner menghapus transaksi', owner],
]) {
  const id = 't-' + nama.split(' ')[0];
  await siapkan(`transactions/${id}`, transaksi(id));
  await cek(nama, deleteDoc(doc(db(), `transactions/${id}`)), 'boleh');
}

// Konsekuensi yang disengaja, bukan kelalaian: tidak ada lagi
// kepemilikan pada penghapusan. Ditulis sebagai uji supaya siapa pun
// yang membaca aturan ini tahu bahwa perilakunya memang begini.
await siapkan('transactions/t-milik-lain', transaksi('t-milik-lain', 'kasir1'));
await cek(
  'kasir menghapus transaksi kasir LAIN (disengaja — tidak ada kepemilikan)',
  deleteDoc(doc(kasirLain(), 'transactions/t-milik-lain')),
  'boleh',
);

await siapkan('transactions/t-tamu', transaksi('t-tamu'));
await cek(
  'tanpa login tetap tidak bisa menghapus',
  deleteDoc(doc(tamu(), 'transactions/t-tamu')),
  'ditolak',
);

console.log('\nCermin arus kas — ikut terhapus dalam batch yang sama\n');

const kas = (id, extra = {}) => ({
  id,
  date: '2026-11-28 10:00:00',
  type: 'IN',
  category: 'Penjualan',
  amount: 300000,
  description: 'Penjualan tunai',
  userId: 'kasir1',
  ...extra,
});

await siapkan('cashflow/cf-cermin', kas('cf-cermin', { referenceId: 't-1' }));
await cek(
  'kasir menghapus cermin kas ber-referenceId',
  deleteDoc(doc(kasir(), 'cashflow/cf-cermin')),
  'boleh',
);

await siapkan('cashflow/cf-cermin2', kas('cf-cermin2', { referenceId: 't-2' }));
await cek(
  'gudang menghapus cermin kas ber-referenceId',
  deleteDoc(doc(gudang(), 'cashflow/cf-cermin2')),
  'boleh',
);

// Batas yang tidak ikut dibuka. Buku kas manual bukan cermin apa pun;
// menghapusnya tidak pernah menjadi bagian dari penghapusan transaksi.
await siapkan('cashflow/cf-manual', kas('cf-manual'));
await cek(
  'kasir menghapus catatan kas MANUAL (tanpa referenceId)',
  deleteDoc(doc(kasir(), 'cashflow/cf-manual')),
  'ditolak',
);
await cek(
  'owner menghapus catatan kas manual',
  deleteDoc(doc(owner(), 'cashflow/cf-manual')),
  'boleh',
);

await siapkan('cashflow/cf-kosong', kas('cf-kosong', { referenceId: '' }));
await cek(
  'referenceId kosong tidak dianggap cermin',
  deleteDoc(doc(kasir(), 'cashflow/cf-kosong')),
  'ditolak',
);

console.log('\nKomisi agen travel — terhapus bersama transaksi beragen\n');

const komisi = (id) => ({
  id,
  bookingCode: 'INV-t-1',
  agentName: 'Agen Satu',
  commissionAmount: 30000,
  notes: 'Otomatis dari Kasir POS (INV-t-1) - Skema: 10%',
  date: '2026-11-28 10:00:00',
});

await siapkan('travel_commissions/k1', komisi('k1'));
await cek(
  'gudang menghapus komisi (transaksi beragen dihapus)',
  deleteDoc(doc(gudang(), 'travel_commissions/k1')),
  'boleh',
);
await siapkan('travel_commissions/k2', komisi('k2'));
await cek(
  'kasir menghapus komisi',
  deleteDoc(doc(kasir(), 'travel_commissions/k2')),
  'boleh',
);

// Yang tetap tertutup: Gudang tidak mengelola komisi, hanya ikut
// terkena saat menghapus transaksi.
await siapkan('travel_commissions/k3', komisi('k3'));
await cek(
  'gudang MENGUBAH komisi — tetap ditolak',
  updateDoc(doc(gudang(), 'travel_commissions/k3'), { commissionAmount: 999000 }),
  'ditolak',
);

console.log('\nBatas stok 100 — satu-satunya yang masih bisa menggagalkan hapus\n');

// Menghapus penjualan MENGEMBALIKAN barangnya ke stok. Kalau hasilnya
// melewati batas, tulisan produknya ditolak dan — karena batch bersifat
// atomik — seluruh penghapusan dibatalkan. Tidak ada yang separuh
// terhapus, tapi penyebabnya tidak terlihat dari layar; itu yang
// diterjemahkan pesanTolakanHapusTransaksi().
await siapkan('products/p-penuh', { name: 'Gelang', price: 20000, hpp: 8000, stock: 99 });
await cek(
  'stok kembali 99 + 2 = 101 — ditolak, jadi hapus transaksi gagal utuh',
  updateDoc(doc(kasir(), 'products/p-penuh'), { stock: increment(2) }),
  'ditolak',
);
await siapkan('products/p-lega', { name: 'Kopi', price: 30000, hpp: 12000, stock: 50 });
await cek(
  'stok kembali 50 + 2 = 52 — lolos',
  updateDoc(doc(kasir(), 'products/p-lega'), { stock: increment(2) }),
  'boleh',
);

console.log(
  gagal.length
    ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}:\n  - ${gagal.join('\n  - ')}\n`
    : `\nSemua ${lolos} uji lolos.\n`,
);

await env.cleanup();
process.exit(gagal.length ? 1 : 0);
