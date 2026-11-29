/**
 * Uji hitungan Tambah Pesanan (Add-on Order).
 *
 * Cara menjalankan:  npm run test:tambahan
 *
 * Yang dijaga di sini dua hal yang sama-sama tidak berbunyi saat salah:
 *
 *   - selisihStok(): kalau yang dikirim ke pengurang stok adalah isi
 *     struk GABUNGAN dan bukan selisihnya, barang pesanan pertama
 *     dikurangi dua kali. Stok di aplikasi lalu lebih kecil dari
 *     kenyataan, dan penjualan berikutnya ditolak "stok habis" padahal
 *     barangnya ada di rak.
 *
 *   - hitungTambahan(): diskon struk asal dipertahankan sebagai nominal.
 *     Kalau persentasenya dihitung ulang terhadap total baru, pelanggan
 *     mendapat potongan yang tidak pernah disetujui siapa pun — dan
 *     tidak ada yang akan membandingkannya dengan struk aslinya.
 */
import {
  fakturRevisi, gabungItem, hitungTambahan, jumlahkanBaris, nilaiBaris, selisihStok,
} from '../utils/tambahanPesanan';
import type { CartItem, Transaction } from '../types';

let lolos = 0;
const gagal: string[] = [];

const cek = (nama: string, dapat: unknown, harap: unknown) => {
  const sama = JSON.stringify(dapat) === JSON.stringify(harap);
  if (sama) {
    console.log(`  ✓ ${nama}  -> ${JSON.stringify(dapat)}`);
    lolos++;
  } else {
    console.log(`  ✗ ${nama}`);
    console.log(`      dapat     : ${JSON.stringify(dapat)}`);
    console.log(`      seharusnya: ${JSON.stringify(harap)}`);
    gagal.push(nama);
  }
};

const brg = (id: string, harga: number, qty: number, nama = id): CartItem =>
  ({ id, name: nama, sku: id, categoryId: '', categoryName: '', stock: 50, hpp: 0,
     price: harga, finalPrice: harga, qty }) as CartItem;

const struk = (items: CartItem[], extra: Partial<Transaction> = {}): Transaction =>
  ({ id: 't1', items, totalAmount: 0, amountPaid: 0, ...extra }) as Transaction;

console.log('\nNilai baris\n');
cek('harga × jumlah', nilaiBaris(brg('p1', 15000, 3)), 45000);
cek('field kosong tidak jadi NaN', nilaiBaris({}), 0);
cek('jumlah beberapa baris', jumlahkanBaris([brg('p1', 15000, 3), brg('p2', 5000, 2)]), 55000);
cek('daftar kosong', jumlahkanBaris([]), 0);

console.log('\nPenggabungan baris — id DAN harga\n');

cek('barang baru masuk sebagai baris sendiri',
  gabungItem([brg('p1', 15000, 2)], [brg('p2', 5000, 1)]).map((i) => [i.id, i.qty]),
  [['p1', 2], ['p2', 1]]);

cek('barang yang sudah ada dengan harga sama digabung',
  gabungItem([brg('p1', 15000, 2)], [brg('p1', 15000, 3)]).map((i) => [i.id, i.qty]),
  [['p1', 5]]);

// Satu produk bisa terjual pada tingkat harga berbeda di struk yang
// sama. Menggabungkannya hanya berdasarkan id akan membuang satu harga.
cek('barang sama tapi HARGA BEDA tetap dua baris',
  gabungItem([brg('p1', 15000, 2)], [brg('p1', 12000, 1)]).map((i) => [i.id, i.finalPrice, i.qty]),
  [['p1', 15000, 2], ['p1', 12000, 1]]);

cek('total setelah gabung sama dengan jumlah keduanya',
  jumlahkanBaris(gabungItem([brg('p1', 15000, 2)], [brg('p1', 15000, 3), brg('p2', 5000, 1)])),
  15000 * 5 + 5000);

cek('item asal tidak dimutasi',
  (() => {
    const asal = [brg('p1', 15000, 2)];
    gabungItem(asal, [brg('p1', 15000, 8)]);
    return asal[0].qty;
  })(),
  2);

cek('tanpa tambahan, isinya tetap sama',
  gabungItem([brg('p1', 15000, 2)], []).map((i) => [i.id, i.qty]),
  [['p1', 2]]);

console.log('\nSelisih stok — HANYA tambahannya\n');

cek('satu barang tambahan', selisihStok([brg('p1', 15000, 3)]), [{ id: 'p1', qty: 3 }]);
cek('dua baris produk sama dijumlahkan jadi satu entri',
  selisihStok([brg('p1', 15000, 2), brg('p1', 12000, 3)]),
  [{ id: 'p1', qty: 5 }]);
cek('qty nol dilewati', selisihStok([brg('p1', 15000, 0), brg('p2', 5000, 1)]), [{ id: 'p2', qty: 1 }]);
cek('tanpa id dilewati', selisihStok([brg('', 15000, 2)]), []);
cek('tidak ada tambahan', selisihStok([]), []);

// Inilah kesalahan yang paling mahal: mengirim isi struk gabungan.
cek('isi struk asal TIDAK ikut terhitung',
  selisihStok(gabungItem([brg('lama', 9000, 4)], [brg('baru', 5000, 1)]).filter((i) => i.id === 'baru')),
  [{ id: 'baru', qty: 1 }]);

console.log('\nHitungan uang\n');

const h1 = hitungTambahan(
  struk([brg('p1', 100_000, 2)], { amountPaid: 200_000 }),
  [brg('p2', 50_000, 1)],
);
cek('subtotal lama', h1.subtotalLama, 200_000);
cek('subtotal tambahan', h1.subtotalTambahan, 50_000);
cek('total baru', h1.totalBaru, 250_000);
cek('sudah dibayar', h1.sudahDibayar, 200_000);
cek('kekurangan', h1.kekurangan, 50_000);

const h2 = hitungTambahan(
  struk([brg('p1', 100_000, 2)], { amountPaid: 180_000, discountAmount: 20_000 }),
  [brg('p2', 50_000, 1)],
);
cek('diskon nominal dipertahankan, tidak dihitung ulang', h2.diskon, 20_000);
cek('total baru = subtotal baru - diskon asal', h2.totalBaru, 230_000);
cek('kekurangan setelah diskon', h2.kekurangan, 50_000);

// Diskon asal dalam PERSEN: nominalnya yang dipakai, bukan persennya.
const h3 = hitungTambahan(
  struk([brg('p1', 100_000, 1)], {
    amountPaid: 90_000, discountAmount: 10_000, discount: 10, discountType: 'PERCENTAGE',
  }),
  [brg('p2', 900_000, 1)],
);
cek('diskon 10% TIDAK berlaku untuk tambahannya', h3.diskon, 10_000);
cek('total baru bukan 900.000 (10% dari 1jt)', h3.totalBaru, 990_000);

const h4 = hitungTambahan(struk([brg('p1', 100_000, 1)], { amountPaid: 100_000 }), []);
cek('tanpa tambahan, kekurangan nol', h4.kekurangan, 0);
cek('tanpa tambahan, total tidak berubah', h4.totalBaru, 100_000);

const h5 = hitungTambahan(struk([brg('p1', 100_000, 1)], { amountPaid: 150_000 }), [brg('p2', 10_000, 1)]);
cek('lebih bayar tidak membuat kekurangan negatif', h5.kekurangan, 0);

const h6 = hitungTambahan(null, [brg('p1', 10_000, 1)]);
cek('tanpa struk asal tidak meledak', h6.totalBaru, 10_000);

const h7 = hitungTambahan(
  struk([brg('p1', 10_000, 1)], { discountAmount: 999_999_999 }),
  [],
);
cek('diskon lebih besar dari subtotal dipangkas', h7.diskon, 10_000);
cek('total tidak pernah negatif', h7.totalBaru, 0);

console.log('\nNomor faktur revisi\n');

cek('revisi pertama',
  fakturRevisi({ id: 'abc123def', invoiceNumber: 'INV-2026-0007' }),
  { revisi: 1, faktur: 'INV-2026-0007-Rev1' });
cek('revisi kedua tidak menumpuk akhiran',
  fakturRevisi({ id: 'abc123def', invoiceNumber: 'INV-2026-0007-Rev1', revisionCount: 1 }),
  { revisi: 2, faktur: 'INV-2026-0007-Rev2' });
cek('revisi kesepuluh',
  fakturRevisi({ id: 'abc123def', invoiceNumber: 'INV-2026-0007-Rev9', revisionCount: 9 }),
  { revisi: 10, faktur: 'INV-2026-0007-Rev10' });
cek('tanpa nomor faktur, dipakai potongan id',
  fakturRevisi({ id: 'abc123def456' }),
  { revisi: 1, faktur: 'INV-abc123-Rev1' });

console.log(
  gagal.length
    ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}:\n  - ${gagal.join('\n  - ')}\n`
    : `\nSemua ${lolos} uji lolos.\n`,
);
process.exit(gagal.length ? 1 : 0);
