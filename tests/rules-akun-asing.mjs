/**
 * Uji aturan: akun yang login TANPA peran toko tidak boleh menyentuh data.
 *
 * Cara menjalankan:
 *   firebase emulators:exec --only firestore "node tests/rules-akun-asing.mjs"
 *
 * Konfigurasi Firebase web bersifat publik (bundel JS situs & riwayat repo)
 * dan pendaftaran email/kata sandi aktif. Dulu cukup "login" untuk membaca
 * semua koleksi dan menghapus transaksi — orang asing tinggal mendaftar
 * akun sendiri. Sekarang isAuthenticated() mensyaratkan peran resmi.
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, setDoc, deleteDoc } from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'uji-rules-akun-asing',
  firestore: {
    host: '127.0.0.1',
    port: 8080,
    rules: readFileSync('firestore.rules', 'utf8'),
  },
});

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

const KOLEKSI = [
  'store_settings', 'products', 'categories', 'divisions', 'customers', 'suppliers', 'banks',
  'transactions', 'purchases', 'cashflow', 'stock_adjustments', 'berita_acara_archives',
  'expense_accounts', 'open_bills', 'travel_agents', 'visitor_logs', 'travel_commissions',
];

// Data awal ditulis tanpa aturan.
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  for (const k of KOLEKSI) await setDoc(doc(db, k, 'd1'), { id: 'd1', contoh: true });
  await setDoc(doc(db, 'users', 'kasir1'), { role: 'CASHIER', name: 'Kasir' });
  await setDoc(doc(db, 'users', 'tanpaperan'), { name: 'Belum diberi peran' });
});

// Orang asing: mendaftar sendiri — tidak punya claim maupun dokumen users.
const asing = env.authenticatedContext('orang-asing').firestore();
// Akun dengan dokumen users tapi tanpa field role.
const tanpaPeran = env.authenticatedContext('tanpaperan').firestore();
// Claim peran palsu/tak dikenal.
const peranPalsu = env.authenticatedContext('palsu', { role: 'HACKER' }).firestore();
// Staf resmi: lewat claim, dan lewat dokumen users (tanpa claim).
const kasirClaim = env.authenticatedContext('kasir-claim', { role: 'CASHIER' }).firestore();
const kasirDok = env.authenticatedContext('kasir1').firestore();

console.log('\nAkun asing (daftar sendiri) ditolak di semua koleksi\n');
for (const k of KOLEKSI) {
  await cek(`asing baca ${k}`, getDoc(doc(asing, k, 'd1')), 'tolak');
}
await cek('asing daftar seluruh transaksi', getDocs(collection(asing, 'transactions')), 'tolak');
await cek('asing hapus transaksi', deleteDoc(doc(asing, 'transactions', 'd1')), 'tolak');
await cek('asing hapus arus kas', deleteDoc(doc(asing, 'cashflow', 'd1')), 'tolak');
await cek('asing buat penyesuaian stok', setDoc(doc(asing, 'stock_adjustments', 'x'), { a: 1 }), 'tolak');
await cek('asing buat open bill', setDoc(doc(asing, 'open_bills', 'x'), { a: 1 }), 'tolak');

console.log('\nAkun tanpa peran / peran palsu ditolak\n');
await cek('tanpa peran baca transaksi', getDoc(doc(tanpaPeran, 'transactions', 'd1')), 'tolak');
await cek('tanpa peran baca dokumen dirinya sendiri', getDoc(doc(tanpaPeran, 'users', 'tanpaperan')), 'boleh');
await cek('peran palsu baca pelanggan', getDoc(doc(peranPalsu, 'customers', 'd1')), 'tolak');
await cek('peran palsu hapus transaksi', deleteDoc(doc(peranPalsu, 'transactions', 'd1')), 'tolak');
await cek('asing baca dokumen user kasir', getDoc(doc(asing, 'users', 'kasir1')), 'tolak');

console.log('\nStaf resmi tetap bisa bekerja\n');
await cek('kasir (claim) baca transaksi', getDoc(doc(kasirClaim, 'transactions', 'd1')), 'boleh');
await cek('kasir (claim) baca produk', getDoc(doc(kasirClaim, 'products', 'd1')), 'boleh');
await cek('kasir (dokumen users) baca pelanggan', getDoc(doc(kasirDok, 'customers', 'd1')), 'boleh');
await cek('kasir (dokumen users) baca dirinya sendiri', getDoc(doc(kasirDok, 'users', 'kasir1')), 'boleh');
await cek('kasir buat open bill', setDoc(doc(kasirClaim, 'open_bills', 'ob1'), { id: 'ob1' }), 'boleh');

await env.cleanup();
console.log(gagal.length ? `\n${gagal.length} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal.length ? 1 : 0);
