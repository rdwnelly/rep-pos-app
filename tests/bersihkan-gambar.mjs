/**
 * Uji logika pembersih gambar transaksi.
 * Cara menjalankan:  npm run test:bersih
 */
import { bersihkanItem, samaKecualiGambar } from '../scripts/lib/bersihkan-gambar.mjs';

let lolos = 0;
const gagal = [];
const cek = (nama, dapat, harap) => {
  if (JSON.stringify(dapat) === JSON.stringify(harap)) { console.log(`  ✓ ${nama}`); lolos++; }
  else { console.log(`  ✗ ${nama}  dapat ${JSON.stringify(dapat)}, harap ${JSON.stringify(harap)}`); gagal.push(nama); }
};

const G = 'data:image/jpeg;base64,' + 'A'.repeat(500);
const item = { id: 'p1', name: 'Noken', qty: 2, finalPrice: 150000, hpp: 60000, categoryName: 'Kerajinan', image: G };

console.log('\nMembuang gambar\n');
const r = bersihkanItem([item, { ...item, id: 'p2' }]);
cek('kedua gambar dibuang', r.dibuang, 2);
cek('field lain utuh', r.items[0], { id: 'p1', name: 'Noken', qty: 2, finalPrice: 150000, hpp: 60000, categoryName: 'Kerajinan' });
cek('urutan item tetap', r.items.map((x) => x.id), ['p1', 'p2']);
cek('ruang yang dibebaskan dihitung', r.byte > 2 * G.length, true);
cek('item asli tidak dimutasi', 'image' in item, true);
cek('image kosong ("") juga dibuang', bersihkanItem([{ ...item, image: '' }]).dibuang, 1);
cek('item tanpa gambar: tidak ada yang dibuang', bersihkanItem([{ id: 'x', qty: 1 }]).dibuang, 0);
cek('items bukan array: tidak disentuh', bersihkanItem(undefined), { items: undefined, dibuang: 0, byte: 0 });

console.log('\nPemeriksaan sebelum menulis\n');
cek('hasil pembersihan lolos pemeriksaan', samaKecualiGambar([item], bersihkanItem([item]).items), true);
cek('qty yang berubah DITOLAK', samaKecualiGambar([item], [{ ...bersihkanItem([item]).items[0], qty: 3 }]), false);
cek('field yang hilang DITOLAK', samaKecualiGambar([item], [{ id: 'p1', qty: 2 }]), false);
cek('jumlah item berbeda DITOLAK', samaKecualiGambar([item, item], bersihkanItem([item]).items), false);
cek('gambar yang masih tertinggal DITOLAK', samaKecualiGambar([item], [item]), false);
cek('harga bertingkat (objek) dibandingkan isinya', samaKecualiGambar(
  [{ ...item, diskon: { tipe: 'PERSEN', nilai: 10 } }],
  [{ id: 'p1', name: 'Noken', qty: 2, finalPrice: 150000, hpp: 60000, categoryName: 'Kerajinan', diskon: { tipe: 'PERSEN', nilai: 10 } }],
), true);

console.log(gagal.length ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal.length ? 1 : 0);
