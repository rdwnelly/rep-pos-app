/**
 * Uji batas BON.
 *
 * Cara menjalankan:  npm run test:bon
 *
 * Aturannya sederhana diucapkan — peringatan di atas 500 ribu, tolak di
 * atas 1 juta — tapi yang menentukan benar atau tidaknya adalah hal-hal
 * di pinggirnya: angka yang PAS di batas, pelanggan yang tercatat dua
 * cara (dipilih dari daftar vs diketik), retur yang tidak boleh ikut
 * dihitung, dan transaksi yang sedang di-reopen yang tidak boleh
 * terhitung dua kali. Semua itu diuji di sini, karena semuanya
 * menghasilkan penolakan yang terlihat seperti bug kalau salah.
 */
import {
  bisaDibebaniBon,
  metodeBon,
  periksaBon,
  putusanBon,
  sisaBonPelanggan,
  transaksiPelangganIni,
} from '../utils/batasBon';
import { BATAS_PERINGATAN_BON, BATAS_TOLAK_BON, PaymentMethod, PaymentStatus, TransactionType } from '../types';
import type { Transaction } from '../types';

let lolos = 0;
const gagal: string[] = [];

const cek = (nama: string, dapat: unknown, harap: unknown) => {
  if (dapat === harap) {
    console.log(`  ✓ ${nama}  -> ${String(dapat)}`);
    lolos++;
  } else {
    console.log(`  ✗ ${nama}  -> ${String(dapat)}, seharusnya ${String(harap)}`);
    gagal.push(nama);
  }
};

const cekMuat = (nama: string, teks: string, potongan: string) => {
  if (teks.includes(potongan)) {
    console.log(`  ✓ ${nama}`);
    lolos++;
  } else {
    console.log(`  ✗ ${nama}  — pesan tidak memuat "${potongan}"`);
    console.log(`      pesannya: ${teks.replace(/\n/g, ' / ')}`);
    gagal.push(nama);
  }
};

const tx = (o: Partial<Transaction>): Transaction => ({
  id: o.id ?? 't1',
  type: o.type ?? TransactionType.SALE,
  date: '2026-11-28 10:00:00',
  items: [],
  totalAmount: o.totalAmount ?? 0,
  amountPaid: o.amountPaid ?? 0,
  change: 0,
  paymentStatus: o.paymentStatus ?? PaymentStatus.UNPAID,
  paymentMethod: o.paymentMethod ?? PaymentMethod.BON,
  customerName: o.customerName ?? 'Budi',
  customerId: o.customerId,
  cashierId: 'kasir1',
  cashierName: 'Kasir',
  ...o,
} as Transaction);

console.log('\nAmbang batas — yang PAS di batas tidak dihitung melebihi\n');

const putus = (bonBaru: number, sisaSebelumnya = 0) =>
  putusanBon({ bonBaru, sisaSebelumnya, namaPelanggan: 'Budi' }).keputusan;

cek('BON 300.000', putus(300_000), 'lolos');
cek(`BON pas ${BATAS_PERINGATAN_BON}`, putus(BATAS_PERINGATAN_BON), 'lolos');
cek('BON 500.001 — lewat satu rupiah', putus(500_001), 'peringatan');
cek('BON 900.000', putus(900_000), 'peringatan');
cek(`BON pas ${BATAS_TOLAK_BON}`, putus(BATAS_TOLAK_BON), 'peringatan');
cek('BON 1.000.001 — lewat satu rupiah', putus(1_000_001), 'tolak');
cek('BON 5.000.000', putus(5_000_000), 'tolak');

console.log('\nAkumulasi — BON lama ikut dihitung\n');

cek('BON baru 300rb + lama 100rb = 400rb', putus(300_000, 100_000), 'lolos');
cek('BON baru 300rb + lama 400rb = 700rb', putus(300_000, 400_000), 'peringatan');
cek('BON baru 300rb + lama 900rb = 1,2jt', putus(300_000, 900_000), 'tolak');
cek('BON baru kecil 10rb tapi lama sudah 1,5jt', putus(10_000, 1_500_000), 'tolak');

const ditolak = putusanBon({ bonBaru: 300_000, sisaSebelumnya: 900_000, namaPelanggan: 'Budi' });
if (ditolak.keputusan === 'tolak') {
  cekMuat('pesan tolak menyebut nama pelanggan', ditolak.pesan, 'Budi');
  cekMuat('pesan tolak menyuruh melunasi', ditolak.pesan, 'MELUNASI');
  // 1.200.000 - 1.000.000 = 200.000 harus dilunasi agar kembali ke batas.
  cekMuat('pesan tolak menyebut nominal minimal pelunasan', ditolak.pesan, '200.000');
  cekMuat('pesan tolak menawarkan jalan lain', ditolak.pesan, 'Tunai');
  cek('total dihitung benar', ditolak.total, 1_200_000);
}

const peringatan = putusanBon({ bonBaru: 600_000, sisaSebelumnya: 0, namaPelanggan: 'Budi' });
if (peringatan.keputusan === 'peringatan') {
  cekMuat('pesan peringatan menyebut sisa ruang', peringatan.pesan, '400.000');
  cekMuat('pesan peringatan bisa dijawab', peringatan.pesan, 'Lanjutkan');
}

console.log('\nIdentitas pelanggan — BON harus bisa ditagih\n');

cek('nama kosong', bisaDibebaniBon({ customerName: '' }), false);
cek('"Pelanggan Umum"', bisaDibebaniBon({ customerName: 'Pelanggan Umum' }), false);
cek('"pelanggan umum" huruf kecil', bisaDibebaniBon({ customerName: 'pelanggan umum' }), false);
cek('"  Pelanggan   Umum  " berspasi', bisaDibebaniBon({ customerName: '  Pelanggan   Umum  ' }), false);
cek('"-"', bisaDibebaniBon({ customerName: '-' }), false);
cek('tanpa nama sama sekali', bisaDibebaniBon({}), false);
cek('"Budi"', bisaDibebaniBon({ customerName: 'Budi' }), true);
cek('pelanggan terdaftar walau namanya placeholder',
  bisaDibebaniBon({ customerId: 'c1', customerName: 'Pelanggan Umum' }), true);

console.log('\nPencocokan pelanggan — tercatat dua cara\n');

const budi = { customerId: 'c1', customerName: 'Budi Santoso' };
cek('cocok lewat customerId', transaksiPelangganIni(tx({ customerId: 'c1', customerName: 'apa pun' }), budi), true);
cek('cocok lewat nama walau id kosong',
  transaksiPelangganIni(tx({ customerName: 'Budi Santoso' }), budi), true);
cek('nama beda huruf besar/kecil tetap cocok',
  transaksiPelangganIni(tx({ customerName: 'budi santoso' }), budi), true);
cek('nama berspasi ganda tetap cocok',
  transaksiPelangganIni(tx({ customerName: 'Budi   Santoso ' }), budi), true);
cek('pelanggan lain tidak cocok',
  transaksiPelangganIni(tx({ customerName: 'Ani' }), budi), false);
cek('"Pelanggan Umum" tidak pernah dicocokkan lewat nama',
  transaksiPelangganIni(tx({ customerName: 'Pelanggan Umum' }), { customerName: 'Pelanggan Umum' }), false);

console.log('\nPenjumlahan sisa utang\n');

const riwayat: Transaction[] = [
  tx({ id: 'a', customerName: 'Budi Santoso', totalAmount: 500_000, amountPaid: 200_000 }), // 300rb
  tx({ id: 'b', customerId: 'c1', customerName: 'B. Santoso', totalAmount: 400_000, amountPaid: 0 }), // 400rb
  tx({ id: 'c', customerName: 'Ani', totalAmount: 900_000, amountPaid: 0 }), // bukan dia
  tx({ id: 'd', customerName: 'Budi Santoso', totalAmount: 100_000, amountPaid: 150_000 }), // lebih bayar
  tx({ id: 'e', customerName: 'Budi Santoso', type: TransactionType.RETURN, totalAmount: -200_000, amountPaid: 0 }),
];

cek('300rb + 400rb, retur & lebih bayar diabaikan', sisaBonPelanggan(riwayat, budi), 700_000);
cek('kecualikanId membuang transaksi yang sedang di-reopen',
  sisaBonPelanggan(riwayat, budi, 'b'), 300_000);
cek('pelanggan lain', sisaBonPelanggan(riwayat, { customerName: 'Ani' }), 900_000);
cek('pelanggan yang belum punya riwayat', sisaBonPelanggan(riwayat, { customerName: 'Citra' }), 0);

console.log('\nMetode pembayaran yang menimbulkan BON\n');

cek('BON', metodeBon(PaymentMethod.BON), true);
cek('TEMPO', metodeBon(PaymentMethod.TEMPO), true);
cek('HUTANG (data lama)', metodeBon('HUTANG'), true);
cek('CASH', metodeBon(PaymentMethod.CASH), false);
cek('TRANSFER', metodeBon(PaymentMethod.TRANSFER), false);
cek('QRIS', metodeBon(PaymentMethod.QRIS), false);

console.log('\nperiksaBon — pintu yang dipakai layar\n');

const lengkap = (o: Partial<Parameters<typeof periksaBon>[0]> = {}) =>
  periksaBon({
    metode: PaymentMethod.BON,
    totalAmount: 300_000,
    amountPaid: 0,
    pelanggan: budi,
    transaksiTerutang: [],
    ...o,
  });

cek('tunai lunas tidak diperiksa', lengkap({ metode: PaymentMethod.CASH, amountPaid: 300_000 }), null);
cek('BON yang ternyata lunas tidak diperiksa', lengkap({ amountPaid: 300_000 }), null);
cek('BON lebih bayar tidak diperiksa', lengkap({ amountPaid: 400_000 }), null);
cek('BON wajar lolos', lengkap()?.keputusan, 'lolos');
cek('BON tanpa nama pelanggan ditolak',
  lengkap({ pelanggan: { customerName: 'Pelanggan Umum' } })?.keputusan, 'tolak');

const tanpaNama = lengkap({ pelanggan: { customerName: 'Pelanggan Umum' } });
if (tanpaNama?.keputusan === 'tolak') {
  cekMuat('alasannya dijelaskan, bukan hanya "ditolak"', tanpaNama.pesan, 'belum punya nama');
}

cek('BON dengan utang lama menembus batas',
  lengkap({ transaksiTerutang: riwayat, totalAmount: 400_000 })?.keputusan, 'tolak');
cek('BON dengan utang lama masih di bawah batas',
  lengkap({ transaksiTerutang: riwayat, totalAmount: 100_000 })?.keputusan, 'peringatan');

console.log(
  gagal.length
    ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}:\n  - ${gagal.join('\n  - ')}\n`
    : `\nSemua ${lolos} uji lolos.\n`,
);
process.exit(gagal.length ? 1 : 0);
