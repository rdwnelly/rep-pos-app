/**
 * Uji jenis layanan kunjungan: HANYA Tiket Masuk dan Tarif Masuk.
 *
 * Cara menjalankan:  npm run test:layanan
 *
 * Paket Tour / Edukasi dan Sewa Kostum sudah dihapus dari pendataan
 * kunjungan. Yang paling dijaga di sini: penghapusan itu TIDAK boleh
 * membuat kostum dan paket terbaca sebagai tiket. Dulu kostum dikenali
 * sebagai jenisnya sendiri justru supaya produk "Sewa Kostum" di unit
 * usaha "Taman Etnik" tidak mewarisi jenis tiket dari unit usahanya —
 * tanpa itu, 3 tiket + 3 kostum terhitung 6 pengunjung.
 */
import { resolveVisitorService } from '../utils/categoryMapping';
import { analyzeVisitorServices, estimateVisitorsFromTransactions } from '../utils/visitorEstimate';
import { labelLayanan, LAYANAN_KUNJUNGAN } from '../types';

let lolos = 0;
const gagal: string[] = [];
const cek = (nama: string, dapat: unknown, harap: unknown) => {
  if (JSON.stringify(dapat) === JSON.stringify(harap)) { console.log(`  ✓ ${nama}  -> ${JSON.stringify(dapat)}`); lolos++; }
  else { console.log(`  ✗ ${nama}\n      dapat ${JSON.stringify(dapat)}, harap ${JSON.stringify(harap)}`); gagal.push(nama); }
};

const kat = [
  { id: 'k1', name: 'Taman Etnik' },
  { id: 'k2', name: 'Kafe & Resto' },
  { id: 'k3', name: 'Pendapatan Lain' },
  { id: 'k4', name: 'Loket', visitorService: 'TIKET_MASUK' },
  { id: 'k5', name: 'Loket Tarif', visitorService: 'TARIF_MASUK' },
  { id: 'k6', name: 'Paket Wisata', visitorService: 'PAKET_TOUR' },  // jenis yang sudah dihapus
  { id: 'k7', name: 'Galeri', visitorService: '' },                 // sengaja "bukan kunjungan"
] as any;
const r = (unit: string, produk: string) => resolveVisitorService(unit, kat, produk);

console.log('\nYang dihitung: Tiket Masuk dan Tarif Masuk\n');
cek('jenis yang tersisa', LAYANAN_KUNJUNGAN, ['TIKET_MASUK', 'TARIF_MASUK']);
cek('Tiket Dewasa di Taman Etnik', r('Taman Etnik', 'Tiket Dewasa'), 'TIKET_MASUK');
cek('Tarif Masuk di Taman Etnik', r('Taman Etnik', 'Tarif Masuk'), 'TARIF_MASUK');
cek('Tarif Masuk Dewasa — "tarif" didahulukan dari "masuk"', r('Taman Etnik', 'Tarif Masuk Dewasa'), 'TARIF_MASUK');
cek('Tarif Masuk di unit usaha yang belum disetel', r('Pendapatan Lain', 'Tarif Masuk Anak'), 'TARIF_MASUK');
cek('Tiket Masuk di unit usaha yang belum disetel', r('Pendapatan Lain', 'Tiket Masuk'), 'TIKET_MASUK');
cek('unit usaha disetel Tarif Masuk', r('Loket Tarif', 'Dewasa'), 'TARIF_MASUK');
cek('unit usaha disetel Tiket Masuk', r('Loket', 'Dewasa'), 'TIKET_MASUK');

console.log('\nKostum dan paket TIDAK BOLEH terbaca sebagai tiket\n');
cek('Sewa Kostum di Taman Etnik', r('Taman Etnik', 'Sewa Kostum'), null);
cek('Kostum Adat di loket bertiket', r('Loket', 'Kostum Adat Papua'), null);
cek('Paket Edukasi di Taman Etnik', r('Taman Etnik', 'Paket Edukasi Sopendo'), null);
cek('Paket Tour di loket bertiket', r('Loket', 'Paket Tour Raja Ampat'), null);
cek('Homestay di Taman Etnik', r('Taman Etnik', 'Kamar Homestay'), null);
cek('unit usaha yang dulu disetel Paket Tour', r('Paket Wisata', 'Tiket Rombongan'), null);

console.log('\nTetap bukan kunjungan\n');
cek('menu kafe', r('Kafe & Resto', 'Es Teh'), null);
cek('"Paket Nasi Goreng" di kafe', r('Kafe & Resto', 'Paket Nasi Goreng'), null);
cek('pengaturan admin "bukan kunjungan" menang atas nama', r('Galeri', 'Tiket Masuk'), null);

console.log('\nJumlah orang = qty Tiket Masuk + Tarif Masuk\n');
const item = (name: string, categoryName: string, qty: number) => ({ name, categoryName, qty, finalPrice: 10000 }) as any;
const keranjang = analyzeVisitorServices([
  item('Tiket Dewasa', 'Taman Etnik', 3),
  item('Sewa Kostum', 'Taman Etnik', 3),
  item('Tarif Masuk', 'Taman Etnik', 2),
  item('Paket Edukasi', 'Taman Etnik', 1),
], kat);
cek('3 tiket + 3 kostum + 2 tarif + 1 paket = 5 orang (bukan 9)', keranjang.suggestedPax, 5);
cek('jenis terdeteksi', keranjang.serviceTypes, ['TIKET_MASUK', 'TARIF_MASUK']);
cek('tiket anak dikenali dari namanya untuk kolom Anak',
  analyzeVisitorServices([item('Tiket Masuk Dewasa', 'Taman Etnik', 2), item('Tiket Masuk Anak', 'Taman Etnik', 1)], kat)
    .suggestedChild, 1);
cek('keranjang kostum saja tidak memunculkan form pengunjung',
  analyzeVisitorServices([item('Sewa Kostum', 'Taman Etnik', 4)], kat).serviceTypes, []);
cek('keranjang paket saja tidak memunculkan form pengunjung',
  analyzeVisitorServices([item('Paket Tour', 'Taman Etnik', 1)], kat).serviceTypes, []);

const est = estimateVisitorsFromTransactions({
  transactions: [{
    id: 't1', date: '2026-11-28 10:00:00', type: 'SALE',
    items: [item('Tiket Dewasa', 'Taman Etnik', 4), item('Tarif Masuk Anak', 'Taman Etnik', 2), item('Sewa Kostum', 'Taman Etnik', 6)],
  }] as any,
  categories: kat, existingLogs: [],
});
cek('estimasi: tiket + tarif dihitung, kostum tidak', est.map(e => [e.paxTotal, e.paxAdult, e.paxChild]), [[6, 4, 2]]);
cek('estimasi: kedua jenis tercatat', est[0]?.serviceTypes, ['TIKET_MASUK', 'TARIF_MASUK']);

console.log('\nCatatan lama tetap terbaca\n');
cek('label jenis yang masih ada', labelLayanan('TARIF_MASUK'), 'Tarif Masuk');
cek('label jenis yang sudah dihapus', labelLayanan('SEWA_KOSTUM'), 'Sewa Kostum');
cek('kode tak dikenal tampil apa adanya', labelLayanan('XYZ'), 'XYZ');

console.log(gagal.length ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal.length ? 1 : 0);
