/**
 * Uji: transaksi susulan yang dibentuk layar DITERIMA aturan server.
 *
 * Cara menjalankan:
 *   firebase emulators:exec --only firestore "npx tsx tests/emulator-susulan.ts"
 *
 * Transaksi susulan mengirim `subtotal`, sehingga server menuntut
 * totalAmount == subtotal - discountAmount PERSIS. Satu rupiah selisih
 * pembulatan dan seluruh transaksi (beserta potongan stoknya) ditolak.
 * Angka di sini dihitung dengan rumus yang SAMA dengan layar
 * (hitungTotalSusulan), bukan salinan tangan.
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, writeBatch, increment } from 'firebase/firestore';
import { hitungTotalSusulan } from '../utils/transaksiSusulan';

const env = await initializeTestEnvironment({
  projectId: 'uji-susulan',
  firestore: { host: '127.0.0.1', port: 8080, rules: readFileSync('firestore.rules', 'utf8') },
});
const kasir = () => env.authenticatedContext('kasir1', { role: 'CASHIER' }).firestore();

let lolos = 0;
const gagal: string[] = [];
const cek = async (nama: string, janji: Promise<unknown>, harusnya: 'boleh' | 'ditolak') => {
  try {
    await (harusnya === 'boleh' ? assertSucceeds(janji) : assertFails(janji));
    console.log(`  ✓ ${nama}  (${harusnya})`);
    lolos++;
  } catch {
    console.log(`  ✗ ${nama}  — seharusnya ${harusnya}`);
    gagal.push(nama);
  }
};

type Item = { id: string; name: string; finalPrice: number; qty: number };

/** Bentuk dokumen persis seperti simpanSusulan (BackdateEntry.tsx). */
const susulan = (
  items: Item[],
  o: { diskon?: number; jenis?: 'PERCENTAGE' | 'FIXED'; metode?: string; bayar?: number; nama?: string; catatanStok?: string } = {},
) => {
  const jenis = o.jenis ?? 'FIXED';
  const { subtotal, potongan, total } = hitungTotalSusulan(items, o.diskon ?? 0, jenis);
  const metode = o.metode ?? 'CASH';
  const bayar = metode === 'TRANSFER' ? total : (o.bayar ?? total);
  const status = bayar < total ? (bayar > 0 ? 'SEBAGIAN' : 'BELUM_LUNAS') : 'LUNAS';
  const dok: Record<string, unknown> = {
    type: 'SALE',
    date: '2026-12-01 14:30:00',
    invoiceNumber: 'SUSULAN-011226-ABC123',
    items, totalAmount: total, amountPaid: bayar, change: bayar - total,
    paymentStatus: status, paymentMethod: metode, paymentNote: '',
    bankId: '', bankName: '', customerId: '', customerName: o.nama ?? 'Pelanggan Umum',
    cashierId: 'kasir1', cashierName: 'Kasir',
    discount: (o.diskon ?? 0) > 0 ? o.diskon : 0,
    discountType: (o.diskon ?? 0) > 0 ? jenis : 'FIXED',
    discountAmount: potongan > 0 ? potongan : 0,
    subtotal,
    is_manual_entry: true, manual_entry_reason: 'Nota fisik tertinggal', manual_entry_by: 'Kasir (kasir1)',
    createdAt: '2026-12-06T05:00:00.000Z',
  };
  if (o.catatanStok) dok.catatanStok = o.catatanStok;
  return dok;
};

const simpan = (id: string, dok: Record<string, unknown>, stok: { id: string; qty: number }[] = []) => {
  const db = kasir();
  const b = writeBatch(db);
  b.set(doc(db, `transactions/${id}`), dok, { merge: true });
  stok.forEach((s) => b.set(doc(db, `products/${s.id}`), { stock: increment(-s.qty) }, { merge: true }));
  return b.commit();
};

await env.clearFirestore();
await env.withSecurityRulesDisabled((ctx) =>
  setDoc(doc(ctx.firestore(), 'products/kopi'), { name: 'Kopi Papua', price: 15000, hpp: 5000, stock: 5 }));

const kopi: Item = { id: 'kopi', name: 'Kopi Papua', finalPrice: 15000, qty: 2 };
const ganjil: Item = { id: 'kopi', name: 'Kopi Papua', finalPrice: 33333, qty: 1 };

console.log('\nBentuk transaksi susulan diterima server\n');
await cek('tunai pas, tanpa diskon, stok dipotong', simpan('t1', susulan([kopi]), [{ id: 'kopi', qty: 2 }]), 'boleh');
await cek('tunai dengan kembalian', simpan('t2', susulan([kopi], { bayar: 50000 })), 'boleh');
await cek('diskon persen dengan pembulatan (Rp33.333 × 7,5%)', simpan('t3', susulan([ganjil], { diskon: 7.5, jenis: 'PERCENTAGE' })), 'boleh');
await cek('diskon persen 12,5%', simpan('t4', susulan([kopi], { diskon: 12.5, jenis: 'PERCENTAGE' })), 'boleh');
await cek('diskon nominal', simpan('t5', susulan([kopi], { diskon: 5000 })), 'boleh');
await cek('diskon 100% (total 0)', simpan('t6', susulan([kopi], { diskon: 100, jenis: 'PERCENTAGE' })), 'boleh');
await cek('diskon minus dari kolom yang salah isi tetap diterima', simpan('t7', susulan([kopi], { diskon: -5000 })), 'boleh');
await cek('transfer / QRIS', simpan('t8', susulan([kopi], { metode: 'TRANSFER' })), 'boleh');
await cek('BON sebagian atas nama pelanggan', simpan('t9', susulan([kopi], { metode: 'BON', bayar: 10000, nama: 'Bapak Yan' })), 'boleh');
await cek('qty kosong (0) disimpan sebagai 1, total tetap cocok',
  simpan('t10', susulan([{ ...kopi, qty: 1 }])), 'boleh');
await cek('stok tidak dipotong untuk barang bermasalah (catatanStok)',
  simpan('t11', susulan([{ ...kopi, id: 'terhapus' }], { catatanStok: 'Stok tidak dipotong (transaksi susulan): Kopi Papua: produk sudah dihapus' })), 'boleh');

console.log('\nYang memang harus ditolak tetap ditolak\n');
await cek('jual 4 dari sisa stok 3 → stok akan minus',
  simpan('t12', susulan([{ ...kopi, qty: 4 }]), [{ id: 'kopi', qty: 4 }]), 'ditolak');
await cek('satu BON di atas Rp1.000.000', simpan('t13',
  susulan([{ ...kopi, finalPrice: 1_200_000, qty: 1 }], { metode: 'BON', bayar: 0, nama: 'Bapak Yan' })), 'ditolak');
const salahHitung = { ...susulan([kopi], { diskon: 5000 }), totalAmount: 25001 };
await cek('total tidak sama dengan subtotal − diskon', simpan('t14', salahHitung), 'ditolak');

await env.cleanup();
console.log(gagal.length ? `\n${gagal.length} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal.length ? 1 : 0);
