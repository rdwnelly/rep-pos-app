/**
 * Uji pencegahan Unit Usaha dan Produk dobel.
 *
 * Cara menjalankan:  npm run test:dobel
 *
 * Yang dijaga:
 *   1. nama yang hanya berbeda huruf besar/kecil, spasi, atau tanda baca
 *      dianggap SAMA;
 *   2. SKU kembar dan nama produk kembar ditolak — saat tambah maupun edit;
 *   3. impor CSV melewati baris dobel, termasuk dobel di dalam berkasnya;
 *   4. layar Produk memeriksa terhadap daftar TERBARU dari server dan
 *      tidak bisa menyimpan dua kali karena tombol tertekan dobel.
 */
import { readFileSync } from 'node:fs';
import {
  cariProdukDobel, cariUnitUsahaDobel, denganBatasWaktu, kelompokDobel, kelompokProdukKembar, kunciNama,
  rapikanNama, saringImporProduk,
} from '../utils/cegahDobel';
import type { Category, Product } from '../types';

let lolos = 0;
let gagal = 0;
const cek = (nama: string, dapat: unknown, harap: unknown) => {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(dapat)}\n      harapan: ${JSON.stringify(harap)}`}`);
};

const unit: Category[] = [
  { id: 'u1', name: 'Kafe & Resto' },
  { id: 'u2', name: 'TOKO SOUVENIR' },
  { id: 'u3', name: 'Taman Etnik' },
];
const produk = (id: string, name: string, sku: string, categoryName = 'Kafe & Resto'): Product =>
  ({ id, name, sku, categoryId: 'u1', categoryName, stock: 1, hpp: 0, price: 1000 });
const daftar: Product[] = [
  produk('p1', 'Kopi Papua', 'KP001'),
  produk('p2', 'Noken Kecil', '8991234567890', 'TOKO SOUVENIR'),
];

console.log('\nNama dianggap sama bila hanya beda huruf/spasi/tanda baca\n');
cek('"Kafe & Resto" = "kafe  &  resto"', kunciNama('Kafe & Resto') === kunciNama('kafe  &  resto'), true);
cek('"Kafe & Resto" = "Kafe-Resto"', kunciNama('Kafe & Resto') === kunciNama('Kafe-Resto'), true);
cek('aksen diabaikan: "Café" = "Cafe"', kunciNama('Café') === kunciNama('Cafe'), true);
cek('nama berbeda tetap berbeda', kunciNama('Kopi Papua') === kunciNama('Kopi Papua Susu'), false);
cek('spasi berlebih dirapikan saat disimpan', rapikanNama('  Kopi   Papua  '), 'Kopi Papua');

console.log('\nUnit Usaha dobel\n');
cek('tambah "kafe & resto" ditolak', cariUnitUsahaDobel('kafe & resto', unit)?.id, 'u1');
cek('tambah "Toko Souvenir" ditolak', cariUnitUsahaDobel('Toko Souvenir', unit)?.id, 'u2');
cek('tambah unit baru diterima', cariUnitUsahaDobel('Homestay', unit), undefined);
cek('edit unit sendiri (nama sama) diterima', cariUnitUsahaDobel('Taman Etnik', unit, 'u3'), undefined);
cek('ganti nama jadi nama unit lain ditolak', cariUnitUsahaDobel('taman etnik', unit, 'u1')?.id, 'u3');
cek('nama kosong tidak dianggap dobel', cariUnitUsahaDobel('   ', unit), undefined);

console.log('\nProduk dobel\n');
cek('SKU sama ditolak', cariProdukDobel({ name: 'Kopi Baru', sku: ' kp001 ' }, daftar)?.jenis, 'sku');
cek('nama sama (beda huruf/spasi) ditolak', cariProdukDobel({ name: 'kopi  papua', sku: 'X1' }, daftar)?.jenis, 'nama');
cek('nama sama di unit usaha lain juga ditolak', cariProdukDobel({ name: 'Noken kecil', sku: 'X2' }, daftar)?.produk.id, 'p2');
cek('produk baru diterima', cariProdukDobel({ name: 'Teh Papua', sku: 'TP01' }, daftar), undefined);
cek('edit produk sendiri diterima', cariProdukDobel({ name: 'Kopi Papua', sku: 'KP001' }, daftar, 'p1'), undefined);
cek('edit: ganti SKU ke SKU produk lain ditolak', cariProdukDobel({ name: 'Kopi Papua', sku: '8991234567890' }, daftar, 'p1')?.produk.id, 'p2');
cek('edit: ganti nama ke nama produk lain ditolak', cariProdukDobel({ name: 'NOKEN KECIL', sku: 'KP001' }, daftar, 'p1')?.produk.id, 'p2');

console.log('\nData yang sudah terlanjur dobel terdeteksi\n');
cek('dua unit "Kafe" & "kafe" dikelompokkan',
  kelompokDobel([...unit, { id: 'u4', name: 'kafe&resto' }], (c) => kunciNama(c.name)).map((g) => g.map((c) => c.id)), [['u1', 'u4']]);
cek('tanpa dobel → kosong', kelompokDobel(unit, (c) => kunciNama(c.name)), []);

console.log('\nSalinan dari simpan ulang offline = SATU kelompok\n');
const salinan = [
  produk('a1', 'Sagu Bakar', 'SB01'), produk('a2', 'Sagu Bakar', 'SB01'), produk('a3', 'sagu  bakar', 'SB01'),
  produk('b1', 'Teh Papua', 'TP01'), produk('b2', 'Teh Hijau', 'TP01'),      // SKU sama, nama beda
  produk('c1', 'Kopi Papua', 'KP001'),
];
cek('3 salinan Sagu Bakar → 1 kelompok, SKU-kembar Teh → 1 kelompok',
  kelompokProdukKembar(salinan).map((g) => g.map((p) => p.id)), [['a1', 'a2', 'a3'], ['b1', 'b2']]);
cek('tanpa kembar → kosong', kelompokProdukKembar(daftar), []);

console.log('\nImpor CSV melewati baris dobel\n');
const impor = saringImporProduk([
  produk('n1', 'Teh Papua', 'TP01'),            // baru → diterima
  produk('n2', 'kopi papua', 'ZZ9'),            // nama dobel dengan data
  produk('n3', 'Gelang Manik', 'KP001'),        // SKU dobel dengan data
  produk('n4', 'Teh  Papua', 'TP02'),           // dobel dengan baris 1 berkas ini
  produk('p1', 'Kopi Papua Spesial', 'KP001'),  // pembaruan produk p1 → diterima
], daftar);
cek('diterima: produk baru + pembaruan', impor.diterima.map((p) => p.id), ['n1', 'p1']);
cek('dilewati: 3 baris dengan nomor baris CSV', impor.dilewati.map((d) => d.baris), [3, 4, 5]);

console.log('\nLayar Produk\n');
const layar = readFileSync('screens/Products.tsx', 'utf8');
cek('produk dicek terhadap daftar terbaru (berbatas waktu saat offline)',
  /denganBatasWaktu\(StorageService\.getProducts\(\), products\)[\s\S]{0,300}cariProdukDobel\(formData, \[\.\.\.daftarTerbaru, \.\.\.produkSesiIni\.current\], idProduk\)/.test(layar), true);
cek('unit usaha dicek terhadap daftar terbaru (berbatas waktu saat offline)',
  /denganBatasWaktu\(StorageService\.getCategories\(\), categories\)[\s\S]{0,300}cariUnitUsahaDobel\(trimmed, \[\.\.\.daftarTerbaru, \.\.\.unitSesiIni\.current\], idUnit\)/.test(layar), true);
cek('produk baru memakai ID tetap per formulir (simpan ulang menimpa, bukan menambah)',
  /const idProduk = editingId \|\| idSesiProduk\.current;/.test(layar) && /id: idProduk,/.test(layar), true);
cek('unit usaha baru memakai ID tetap per formulir',
  /const idUnit = editingId \|\| idSesiUnit\.current;/.test(layar) && /id: idUnit,/.test(layar), true);
cek('ID formulir produk diperbarui setiap formulir baru', /const resetProductForm = \(\) => \{\s*idSesiProduk\.current = generateUUID\(\);/.test(layar), true);
cek('ada tombol Rapikan untuk data yang terlanjur dobel', layar.includes('Rapikan Data Dobel') && layar.includes('kelompokProdukKembar(products)'), true);

const api = readFileSync('services/firestore.ts', 'utf8');
for (const f of ['saveCategory', 'updateCategory', 'deleteCategory', 'saveProduct', 'updateProduct', 'deleteProduct', 'saveProductsBulk']) {
  cek(`${f} tidak menggantung saat offline (queueWrite)`, new RegExp(`\\b${f}: async[^\\n]*\\n\\s*queueWrite\\(`).test(api), true);
}
cek('tidak ada lagi "yakin tambah nama yang sama?"', /yakin ingin menambahkan produk baru dengan nama yang sama/i.test(layar), false);
cek('simpan produk & unit usaha dijaga dari klik dobel',
  /handleSaveProduct = jagaSekali\(simpanProduk\)/.test(layar) && /handleSaveCategory = jagaSekali\(simpanUnitUsaha\)/.test(layar), true);
cek('tombol simpan nonaktif selama menyimpan', (layar.match(/disabled=\{menyimpan\}/g) || []).length, 2);
cek('impor CSV memakai saringImporProduk', layar.includes('saringImporProduk(newProducts, terbaru)'), true);
cek('hanya layar Produk yang membuat produk/unit usaha',
  ['screens/POS.tsx', 'screens/BackdateEntry.tsx', 'screens/Settings.tsx'].filter((f) => /saveCategory\(|saveProduct\(|saveProductsBulk\(/.test(readFileSync(f, 'utf8'))), []);

console.log('\nBatas waktu baca server\n');
const lambat = new Promise<string[]>((r) => setTimeout(() => r(['server']), 300));
cek('server lambat → daftar di layar dipakai', await denganBatasWaktu(lambat, ['layar'], 50), ['layar']);
cek('server cepat → daftar server dipakai', await denganBatasWaktu(Promise.resolve(['server']), ['layar'], 50), ['server']);
cek('server galat → daftar di layar dipakai', await denganBatasWaktu(Promise.reject(new Error('offline')), ['layar'], 50), ['layar']);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
