/**
 * Uji tanggal ringkas dan diskon di struk (utils/strukRingkas.ts),
 * pada struk browser dan struk printer Bluetooth.
 *
 * Cara menjalankan:  npm run test:struk
 * (Dijalankan dengan TZ=America/Los_Angeles: hasilnya harus tetap WIT.)
 */
import { waktuStruk, diskonStruk } from '../utils/strukRingkas';
import { generatePrintInvoice } from '../utils/printHelpers';
import { generateESCPOSReceipt } from '../utils/escposEncoder';
import type { StoreSettings, Transaction } from '../types';

let gagal = 0;
let lolos = 0;
const cek = (nama: string, hasil: unknown, harapan: unknown) => {
  const ok = JSON.stringify(hasil) === JSON.stringify(harapan);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(hasil)}\n      harapan: ${JSON.stringify(harapan)}`}`);
};

console.log(`\nTanggal & jam ringkas (zona perangkat: ${Intl.DateTimeFormat().resolvedOptions().timeZone})\n`);
cek('format kanonik toko', waktuStruk('2026-12-04 10:30:00'), '04/12/2026 10:30 WIT');
cek('ISO UTC dibaca sebagai WIT', waktuStruk('2026-12-04T01:30:00.000Z'), '04/12/2026 10:30 WIT');
cek('lewat tengah malam WIT pindah tahun', waktuStruk('2026-12-31T15:30:00Z'), '01/01/2027 00:30 WIT');
cek('kosong → "-"', waktuStruk(''), '-');
cek('rusak → "-"', waktuStruk('bukan tanggal'), '-');
cek('muat satu baris struk 58 mm', `Waktu: ${waktuStruk('2026-12-04 10:30:00')}`.length <= 32, true);

const barang = (harga: number, qty: number) => ({ id: `b${harga}`, name: `Barang ${harga}`, sku: 'S', qty, price: harga, finalPrice: harga, categoryId: 'c', categoryName: 'C', stock: 0, hpp: 0 });
const tx = (o: Partial<Transaction>): Transaction => ({
  id: 't', invoiceNumber: 'INV-1', date: '2026-12-04 10:30:00', type: 'SALE', paymentMethod: 'CASH', paymentStatus: 'LUNAS',
  items: [barang(25000, 2), barang(20000, 1)], subtotal: 70000, totalAmount: 70000, amountPaid: 100000, change: 30000,
  cashierName: 'K', customerName: 'Umum', ...o,
} as Transaction);

console.log('\nDiskon\n');
cek('tanpa diskon', diskonStruk(tx({})), { subtotal: 70000, jumlah: 0, label: 'Diskon' });
cek('diskon nominal', diskonStruk(tx({ discount: 5000, discountType: 'FIXED', discountAmount: 5000, totalAmount: 65000 })),
  { subtotal: 70000, jumlah: 5000, label: 'Diskon' });
cek('diskon persen ditulis persennya', diskonStruk(tx({ discount: 10, discountType: 'PERCENTAGE', discountAmount: 7000, totalAmount: 63000 })),
  { subtotal: 70000, jumlah: 7000, label: 'Diskon (10%)' });
cek('persen desimal memakai koma', diskonStruk(tx({ discount: 2.5, discountType: 'PERCENTAGE', discountAmount: 1750, totalAmount: 68250 })).label, 'Diskon (2,5%)');
cek('setelah Tambah Pesanan (nominal lama) persen tidak ditulis',
  diskonStruk(tx({ items: [barang(25000, 2), barang(20000, 1), barang(30000, 1)], discount: 10, discountType: 'PERCENTAGE', discountAmount: 7000, totalAmount: 93000 })),
  { subtotal: 100000, jumlah: 7000, label: 'Diskon' });
cek('data lama tanpa discountAmount tapi cocok → diskon tetap tercetak',
  diskonStruk(tx({ discount: 10, discountType: 'PERCENTAGE', totalAmount: 63000 })), { subtotal: 70000, jumlah: 7000, label: 'Diskon (10%)' });
cek('data lama yang TIDAK cocok → tidak mengarang diskon',
  diskonStruk(tx({ discount: 10, discountType: 'PERCENTAGE', totalAmount: 70000 })).jumlah, 0);

const toko: StoreSettings = { name: 'Yaswar Cafe', address: 'Sorong', phone: '0812', bankAccount: '', printerType: '58mm' };
const txDiskon = tx({ discount: 10, discountType: 'PERCENTAGE', discountAmount: 7000, totalAmount: 63000, change: 37000 });
const html = (st: StoreSettings, t: Transaction) => generatePrintInvoice(t, st, (n) => `Rp ${n}`, (d) => d);
const bt = (t: Transaction) => Array.from(generateESCPOSReceipt(t, toko)).filter((b) => b >= 0x20 || b === 0x0a).map((b) => String.fromCharCode(b)).join('');

console.log('\nStruk browser 58/80 mm\n');
const h58 = html(toko, txDiskon);
cek('waktu ringkas', h58.includes(': 04/12/2026 10:30 WIT'), true);
cek('format panjang lama tidak dipakai lagi', /Desember|pukul|Jumat/.test(h58), false);
cek('baris diskon dengan persen', h58.includes('Diskon (10%)') && h58.includes('-Rp 7000'), true);
cek('subtotal sebelum diskon', h58.includes('Rp 70000'), true);

console.log('\nStruk A4\n');
const hA4 = html({ ...toko, printerType: 'A4' }, txDiskon);
cek('waktu ringkas', hA4.includes('04/12/2026 10:30 WIT'), true);
cek('diskon bertanda minus dengan persen', hA4.includes('Diskon (10%)') && hA4.includes('-Rp 7000'), true);
cek('tanpa diskon: baris "Diskon Rp 0" tidak dicetak', html({ ...toko, printerType: 'A4' }, tx({})).includes('Diskon'), false);

console.log('\nStruk printer Bluetooth\n');
const s = bt(txDiskon);
cek('waktu ringkas', s.includes('Waktu: 04/12/2026 10:30 WIT'), true);
cek('baris diskon dengan persen', /Diskon \(10%\)\s+-Rp 7\.000/.test(s), true);
cek('subtotal sebelum diskon', /Subtotal\s+Rp 70\.000/.test(s), true);
cek('setiap baris muat 32 karakter', s.split('\n').filter((b) => b.length > 32).filter((b) => !/^[^\x20-\x7e]/.test(b)).filter((b) => /Waktu|Diskon|Subtotal/.test(b)), []);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
