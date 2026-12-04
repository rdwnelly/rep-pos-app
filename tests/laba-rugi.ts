/**
 * Uji rumus laba rugi Berita Acara Rekapitulasi Keuangan & Tutup Buku.
 *
 * Cara menjalankan:  npm run test:laba
 *
 * Setiap kasus angkanya bisa dihitung dengan tangan. Yang dijaga adalah
 * empat kesalahan yang dulu membuat Laba Kotor dan Laba Bersih Netto
 * "tidak masuk akal" tanpa satu pun error — lihat utils/labaRugi.ts.
 */
import {
  hitungMetrikPenjualan, penjualanKotor, jenisKasKeluar, jenisKasMasuk,
  ringkasArusKas, hitungLabaRugi,
} from '../utils/labaRugi';

let lolos = 0;
const gagal: string[] = [];
const cek = (nama: string, dapat: unknown, harap: unknown) => {
  if (JSON.stringify(dapat) === JSON.stringify(harap)) { console.log(`  ✓ ${nama}  -> ${JSON.stringify(dapat)}`); lolos++; }
  else { console.log(`  ✗ ${nama}\n      dapat ${JSON.stringify(dapat)}, harap ${JSON.stringify(harap)}`); gagal.push(nama); }
};

const item = (hpp: number, qty: number, finalPrice = 0) => ({ id: 'p', name: 'X', hpp, qty, finalPrice }) as any;
const jual = (o: any) => ({ type: 'SALE', paymentMethod: 'CASH', paymentStatus: 'LUNAS', amountPaid: o.totalAmount, items: [], ...o });
const retur = (o: any) => ({ type: 'RETURN', paymentMethod: 'CASH', paymentStatus: 'LUNAS', items: [], ...o });

console.log('\n1. Diskon hanya dipotong SEKALI\n');
// Kasir: subtotal 100.000, diskon 10.000 → totalAmount 90.000, TANPA field subtotal
const kasir = jual({ totalAmount: 90_000, discountAmount: 10_000, items: [item(50_000, 1)] });
const m1 = hitungMetrikPenjualan([kasir]);
cek('penjualan kotor = 90.000 + 10.000', m1.grossSales, 100_000);
cek('penjualan bersih = 90.000 (dulu 80.000)', m1.netSales, 90_000);
// Transaksi susulan / Tambah Pesanan: menyimpan subtotal
const susulan = jual({ subtotal: 100_000, totalAmount: 90_000, discountAmount: 10_000 });
cek('dengan subtotal: hasilnya sama', hitungMetrikPenjualan([susulan]).netSales, 90_000);
cek('tanpa diskon', penjualanKotor({ totalAmount: 50_000 } as any), 50_000);

console.log('\n2. HPP barang yang diretur dikembalikan\n');
const m2 = hitungMetrikPenjualan([
  jual({ totalAmount: 100_000, items: [item(60_000, 1)] }),
  retur({ totalAmount: -100_000, items: [item(60_000, 1)] }),
]);
cek('penjualan bersih 0', m2.netSales, 0);
cek('HPP 0 — barangnya kembali ke stok (dulu 60.000)', m2.totalHppCost, 0);
cek('HPP retur tercatat terpisah', m2.hppRetur, 60_000);
const m2b = hitungMetrikPenjualan([
  jual({ totalAmount: 300_000, items: [item(40_000, 3)] }),
  retur({ totalAmount: -100_000, items: [item(40_000, 1)] }),
]);
cek('retur sebagian: HPP 3 − 1 barang', m2b.totalHppCost, 80_000);

console.log('\n3. Hanya beban yang mengurangi laba\n');
const kas = [
  { type: 'KELUAR', category: 'Retur Penjualan', amount: 100_000, paymentMethod: 'CASH', referenceId: 'r1' },
  { type: 'KELUAR', category: 'Pelunasan Utang Supplier', amount: 500_000, paymentMethod: 'TRANSFER', referenceId: 'p1' },
  { type: 'KELUAR', category: 'Prive', amount: 200_000, paymentMethod: 'CASH' },
  { type: 'KELUAR', category: 'Listrik & Air', amount: 50_000, paymentMethod: 'CASH' },
  { type: 'KELUAR', category: 'Gaji Karyawan', amount: 1_000_000, paymentMethod: 'TRANSFER' },
  { type: 'KELUAR', category: 'Beban Operasional Lain-lain', amount: 30_000, source: 'BERITA_ACARA' },
  { type: 'MASUK', category: 'Modal Tambahan', amount: 5_000_000 },
  { type: 'MASUK', category: 'Pemasukan Lain', amount: 100_000 },
  { type: 'MASUK', category: 'Pendapatan Jasa', amount: 200_000 },
  { type: 'MASUK', category: 'Pelunasan Piutang', amount: 300_000, referenceId: 't9' },
  { type: 'MASUK', category: 'Retur Pembelian', amount: 80_000, referenceId: 'p2' },
] as any[];
// Sesuaikan dengan nilai enum CashFlowType yang sebenarnya.
import { CashFlowType } from '../types';
kas.forEach(c => { c.type = c.type === 'KELUAR' ? CashFlowType.OUT : CashFlowType.IN; });
const r = ringkasArusKas(kas);
cek('beban = listrik + gaji + Berita Acara', r.bebanOperasional, 1_080_000);
cek('beban tunai / non-tunai', [r.bebanTunai, r.bebanNonTunai], [80_000, 1_000_000]);
cek('retur, supplier, prive dipisah — tetap tercatat', r.bukanBeban,
  { RETUR_PENJUALAN: 100_000, PEMBAYARAN_SUPPLIER: 500_000, PENGAMBILAN_PEMILIK: 200_000 });
cek('pendapatan lain = pemasukan lain + jasa', r.pendapatanLain, 300_000);
cek('modal tambahan BUKAN pendapatan', r.modalMasuk, 5_000_000);
cek('"Pembelian Stok" bukan beban', jenisKasKeluar({ category: 'Pembelian Stok' } as any), 'PEMBAYARAN_SUPPLIER');
cek('"Dividen" bukan beban', jenisKasKeluar({ category: 'Dividen' } as any), 'PENGAMBILAN_PEMILIK');
cek('akun Berita Acara tetap beban', jenisKasKeluar({ category: 'Kafe & Resto' } as any), 'BEBAN');
cek('kategori kosong tetap beban', jenisKasKeluar({ category: '' } as any), 'BEBAN');
cek('pinjaman bukan pendapatan', jenisKasMasuk({ category: 'Pinjaman Bank' } as any), 'MODAL');

console.log('\n4. Satu bulan utuh — dulu vs sekarang\n');
const transaksi = [
  jual({ totalAmount: 9_000_000, discountAmount: 1_000_000, items: [item(5_000_000, 1)] }),
  retur({ totalAmount: -500_000, items: [item(300_000, 1)] }),
];
const pj = hitungMetrikPenjualan(transaksi);
const lr = hitungLabaRugi(pj, 0, r);
cek('penjualan bersih = 10jt − 1jt diskon − 0,5jt retur', lr.netSales, 8_500_000);
cek('HPP = 5jt − 0,3jt', lr.totalHpp, 4_700_000);
cek('LABA KOTOR', lr.grossProfit, 3_800_000);
cek('LABA BERSIH = 3,8jt − 1,08jt beban + 0,3jt pendapatan lain', lr.netProfit, 3_020_000);

// Rumus LAMA, untuk perbandingan: diskon dua kali, HPP retur tetap,
// semua kas keluar beban, semua kas masuk tanpa rujukan pendapatan.
const kotorLama = 9_000_000 - 1_000_000 - 500_000 - 5_000_000;
const bebanLama = 100_000 + 500_000 + 200_000 + 50_000 + 1_000_000 + 30_000;
const lainLama = 5_000_000 + 100_000 + 200_000;
console.log(`      (rumus lama: laba kotor ${kotorLama.toLocaleString('id-ID')}, laba bersih ${(kotorLama - bebanLama + lainLama).toLocaleString('id-ID')})`);
cek('rumus lama memang meleset jauh', kotorLama !== lr.grossProfit && (kotorLama - bebanLama + lainLama) !== lr.netProfit, true);

console.log('\n5. Opname\n');
cek('kehilangan stok menambah HPP', hitungLabaRugi({ netSales: 1000, totalHppCost: 600 }, 100, { bebanOperasional: 0, pendapatanLain: 0 }).grossProfit, 300);
cek('kelebihan stok mengurangi HPP', hitungLabaRugi({ netSales: 1000, totalHppCost: 600 }, -100, { bebanOperasional: 0, pendapatanLain: 0 }).grossProfit, 500);

console.log('\n6. Lain-lain\n');
cek('qty berupa teks tetap dijumlah sebagai angka',
  hitungMetrikPenjualan([jual({ totalAmount: 1, items: [item(0, '2' as any), item(0, '3' as any)] })]).totalItemsSold, 5);

console.log(gagal.length ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal.length ? 1 : 0);
