/**
 * Uji rumus ukuran dokumen Firestore yang dipakai skrip audit.
 * Cara menjalankan:  npm run test:ukuran
 */
import { ukuranNilai, ukuranDokumen, ukuranNamaDokumen, ukuranGambar, formatUkuran, biayaHitung } from '../scripts/lib/ukuran-dokumen.mjs';

let lolos = 0;
const gagal = [];
const cek = (nama, dapat, harap) => {
  if (JSON.stringify(dapat) === JSON.stringify(harap)) { console.log(`  ✓ ${nama}  -> ${JSON.stringify(dapat)}`); lolos++; }
  else { console.log(`  ✗ ${nama}  dapat ${JSON.stringify(dapat)}, harap ${JSON.stringify(harap)}`); gagal.push(nama); }
};

console.log('\nNilai (aturan "Storage size calculations" Firestore)\n');
cek('string = UTF-8 + 1', ukuranNilai('abc'), 4);
cek('string non-ASCII dihitung per byte UTF-8', ukuranNilai('é'), 3);
cek('angka = 8', ukuranNilai(150000), 8);
cek('boolean = 1', ukuranNilai(true), 1);
cek('null = 1', ukuranNilai(null), 1);
cek('Timestamp = 8', ukuranNilai({ seconds: 1, nanoseconds: 0 }), 8);
cek('Date = 8', ukuranNilai(new Date()), 8);
cek('array = jumlah elemennya', ukuranNilai(['a', 'b']), 4);
// map {"qty":2} = nama "qty" (3+1) + angka 8
cek('map = nama field + nilainya', ukuranNilai({ qty: 2 }), 12);

console.log('\nDokumen\n');
// "transactions"(12+1) + "tx1"(3+1) + 16 = 33
cek('nama dokumen', ukuranNamaDokumen('transactions/tx1'), 33);
// 33 + {"a":"b"} = (1+1)+(1+1) = 4 → 33 + 4 + 32
cek('dokumen = nama + isi + 32', ukuranDokumen('transactions/tx1', { a: 'b' }), 69);

console.log('\nGambar\n');
const gambar = 'data:image/jpeg;base64,' + 'A'.repeat(1000);
cek('gambar di dalam item transaksi', ukuranGambar({ items: [{ name: 'Noken', image: gambar }] }), gambar.length + 1);
cek('dua item bergambar', ukuranGambar({ items: [{ image: gambar }, { image: gambar }] }), 2 * (gambar.length + 1));
cek('string biasa bukan gambar', ukuranGambar({ name: 'data biasa', url: 'https://x' }), 0);
cek('item tanpa gambar', ukuranGambar({ items: [{ name: 'Noken', qty: 2 }] }), 0);

console.log('\nLain-lain\n');
cek('format KB', formatUkuran(14540), '14,2 KB');
cek('format MB', formatUkuran(5 * 1024 ** 2), '5,0 MB');
cek('biaya count() 0 dokumen tetap 1 baca', biayaHitung(0), 1);
cek('biaya count() 12.345 dokumen', biayaHitung(12345), 13);

console.log(gagal.length ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal.length ? 1 : 0);
