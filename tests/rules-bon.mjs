/**
 * Uji penjaga BON di firestore.rules.
 *
 * Cara menjalankan:
 *   firebase emulators:exec --only firestore "node tests/rules-bon.mjs"
 *
 * Penjaga di server HANYA menutup nilai satu transaksi — aturan
 * Firestore tidak bisa menjumlahkan dokumen, jadi batas akumulasi per
 * pelanggan memang hanya ada di layar (lihat tests/batas-bon.ts). Uji
 * ini membuktikan dua hal tentang bagian yang di server:
 *
 *   1. satu BON yang nilainya sendiri melewati batas memang ditolak,
 *      walau pengirimnya memakai SDK langsung dan melewati layar;
 *   2. utang yang TERLANJUR di atas batas tetap bisa dicicil dan
 *      dilunasi. Ini bagian yang paling mudah salah: kalau aturannya
 *      hanya "<= batas", setiap update pada dokumen itu ditolak —
 *      termasuk pembayarannya — dan utangnya terkunci selamanya.
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc } from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'uji-rules-bon',
  firestore: {
    host: '127.0.0.1',
    port: 8080,
    rules: readFileSync('firestore.rules', 'utf8'),
  },
});

const sebagai = (uid, role) => env.authenticatedContext(uid, { role }).firestore();
const kasir = () => sebagai('kasir1', 'CASHIER');
const admin = () => sebagai('admin1', 'ADMIN');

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

const siapkan = async (jalur, data) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), jalur), data);
  });
};

/** Transaksi lengkap yang lolos semua validasi lain, agar yang diuji
 *  benar-benar penjaga BON dan bukan kebetulan tertolak hal lain. */
const transaksi = ({ total, dibayar, metode = 'BON', cashierId = 'kasir1' }) => ({
  date: '2026-11-28 10:00:00',
  items: [{ id: 'p1', name: 'Noken', qty: 1, price: total, finalPrice: total }],
  totalAmount: total,
  amountPaid: dibayar,
  change: dibayar - total,
  paymentStatus: dibayar === 0 ? 'BELUM_LUNAS' : dibayar < total ? 'SEBAGIAN' : 'LUNAS',
  paymentMethod: metode,
  customerName: 'Budi',
  cashierId,
  cashierName: 'Kasir Satu',
});

await env.clearFirestore();

console.log('\nNilai satu BON — batas 1.000.000\n');

await cek(
  'BON sisa 900.000',
  setDoc(doc(kasir(), 'transactions/b1'), transaksi({ total: 900_000, dibayar: 0 })),
  'boleh',
);
await cek(
  'BON sisa PAS 1.000.000',
  setDoc(doc(kasir(), 'transactions/b2'), transaksi({ total: 1_000_000, dibayar: 0 })),
  'boleh',
);
await cek(
  'BON sisa 1.000.001 — lewat satu rupiah',
  setDoc(doc(kasir(), 'transactions/b3'), transaksi({ total: 1_000_001, dibayar: 0 })),
  'ditolak',
);
await cek(
  'TEMPO sisa 2.000.000',
  setDoc(doc(kasir(), 'transactions/b4'), transaksi({ total: 2_000_000, dibayar: 0, metode: 'TEMPO' })),
  'ditolak',
);
await cek(
  'BON 3.000.000 yang dibayar muka 2.100.000 — sisanya 900.000',
  setDoc(doc(kasir(), 'transactions/b5'), transaksi({ total: 3_000_000, dibayar: 2_100_000 })),
  'boleh',
);

// Batasnya tentang UTANG, bukan tentang besarnya penjualan. Penjualan
// tunai 5 juta yang dibayar penuh tidak menyisakan utang sama sekali.
await cek(
  'penjualan TUNAI 5.000.000 lunas — bukan BON, tidak dibatasi',
  setDoc(doc(kasir(), 'transactions/b6'), transaksi({ total: 5_000_000, dibayar: 5_000_000, metode: 'CASH' })),
  'boleh',
);
await cek(
  'TRANSFER 5.000.000 lunas',
  setDoc(doc(kasir(), 'transactions/b7'), transaksi({ total: 5_000_000, dibayar: 5_000_000, metode: 'TRANSFER' })),
  'boleh',
);

console.log('\nUtang yang terlanjur di atas batas harus tetap bisa dilunasi\n');

// Dokumen ini dibuat sebelum batasnya ada. Kalau aturannya hanya
// "<= batas", seluruh baris di bawah ini gagal dan uangnya tidak bisa
// dicatat masuk.
await siapkan('transactions/warisan', transaksi({ total: 2_000_000, dibayar: 0 }));

await cek(
  'mencicil 2jt -> sisa 1,5jt (masih di atas batas, tapi menurun)',
  updateDoc(doc(admin(), 'transactions/warisan'), { amountPaid: 500_000, paymentStatus: 'SEBAGIAN' }),
  'boleh',
);
await cek(
  'mencicil lagi -> sisa 900.000',
  updateDoc(doc(admin(), 'transactions/warisan'), { amountPaid: 1_100_000, paymentStatus: 'SEBAGIAN' }),
  'boleh',
);
await cek(
  'melunasi penuh',
  updateDoc(doc(admin(), 'transactions/warisan'), { amountPaid: 2_000_000, paymentStatus: 'LUNAS' }),
  'boleh',
);

await siapkan('transactions/warisan2', transaksi({ total: 2_000_000, dibayar: 0 }));
await cek(
  'MENAMBAH utang pada dokumen yang sudah di atas batas',
  updateDoc(doc(admin(), 'transactions/warisan2'), { totalAmount: 2_500_000 }),
  'ditolak',
);
await cek(
  'mengubah nama pelanggan tanpa menyentuh angka',
  updateDoc(doc(admin(), 'transactions/warisan2'), { customerName: 'Budi Santoso' }),
  'boleh',
);

console.log('\nReopen / penambahan pesanan tidak boleh menembus batas\n');

await siapkan('transactions/r1', transaksi({ total: 500_000, dibayar: 0 }));
await cek(
  'menambah pesanan sehingga sisa jadi 1,2jt',
  updateDoc(doc(admin(), 'transactions/r1'), { totalAmount: 1_200_000 }),
  'ditolak',
);
await cek(
  'menambah pesanan sehingga sisa jadi 950.000',
  updateDoc(doc(admin(), 'transactions/r1'), { totalAmount: 950_000 }),
  'boleh',
);

console.log(
  gagal.length
    ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}:\n  - ${gagal.join('\n  - ')}\n`
    : `\nSemua ${lolos} uji lolos.\n`,
);

await env.cleanup();
process.exit(gagal.length ? 1 : 0);
