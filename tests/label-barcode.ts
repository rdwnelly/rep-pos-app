/**
 * Uji Cetak Label & Barcode (utils/labelBarcode.ts).
 *
 * Cara menjalankan:  npm run test:label
 */
import {
  UKURAN_LABEL, OPSI_ISI_BAWAAN, MODUL_MIN, MAKS_PER_PRODUK,
  barcodeUntukSku, skuGanda, svgBarcode, tataLetak, buatHtmlCetak, bagiHalaman,
  ukuranKertas, masalahUkuran, escapeHtml, labelPerHalaman, type UkuranLabel,
} from '../utils/labelBarcode';

let gagal = 0;
let lolos = 0;
const cek = (nama: string, hasil: unknown, harapan: unknown) => {
  const ok = JSON.stringify(hasil) === JSON.stringify(harapan);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(hasil)}\n      harapan: ${JSON.stringify(harapan)}`}`);
};
const ukuran = (id: string) => UKURAN_LABEL.find((u) => u.id === id)!;

console.log('\nFormat barcode mengikuti SKU, isi barcode = SKU persis\n');
const fmt = (s: string) => { const h = barcodeUntukSku(s); return h.ok ? h.format : h.alasan; };
cek('EAN-13 sah (kode kemasan pabrik) → EAN13', fmt('8991234567891'), 'EAN13');
cek('13 digit dengan digit cek salah → CODE128, bukan "dibetulkan"', fmt('8991234567890'), 'CODE128');
cek('EAN-8 sah → EAN8', fmt('96385074'), 'EAN8');
cek('12 digit (bisa UPC) → CODE128, tidak ditambah digit cek', fmt('123456789012'), 'CODE128');
cek('SKU toko biasa → CODE128', fmt('REP-KOPI-01'), 'CODE128');
cek('SKU kosong ditolak', fmt(''), 'SKU kosong');
cek('SKU berspasi di tepi ditolak (scan tidak akan cocok)', barcodeUntukSku(' REP-1').ok, false);
cek('huruf non-ASCII ditolak dengan alasan', barcodeUntukSku('Kopi é').ok, false);
const pola = barcodeUntukSku('REP-001');
cek('pola CODE128 diawali & diakhiri batang', pola.ok && pola.pola[0] === '1' && pola.pola.at(-1) === '1', true);

console.log('\nSKU ganda\n');
const ganda = skuGanda([
  { id: 'a', name: 'Kopi', sku: 'K-01' },
  { id: 'b', name: 'Kopi Susu', sku: 'k-01 ' },
  { id: 'c', name: 'Teh', sku: 'T-01' },
  { id: 'd', name: 'Tanpa SKU', sku: '' },
  { id: 'e', name: 'Tanpa SKU 2', sku: '' },
]);
cek('beda huruf besar/kecil tetap dianggap ganda (Kasir tidak membedakan)', ganda.get('a'), ['Kopi Susu']);
cek('produk unik tidak ditandai', ganda.has('c'), false);
cek('SKU kosong tidak dianggap ganda (sudah ditolak tersendiri)', ganda.has('d'), false);

console.log('\nSVG barcode\n');
const svg = svgBarcode('1101001', 30, 10);
cek('satu rect per rangkaian batang', (svg.match(/<rect/g) || []).length, 3);
cek('viewBox selebar jumlah modul', /viewBox="0 0 7 1"/.test(svg), true);
cek('ukuran dalam mm', /width:30mm;height:10mm/.test(svg), true);

console.log('\nQuiet zone dan kerapatan batang\n');
const u50 = ukuran('gulung-50x30');
const t50 = tataLetak(u50, 112, OPSI_ISI_BAWAAN); // ±"REP-001"
const sisaKiri = (u50.lebar - t50.padding * 2 - t50.lebarBatang) / 2;
cek('ada ≥10 modul kosong di tiap sisi', sisaKiri / t50.modul >= 10 - 1e-9, true);
cek('SKU pendek di 50×30 mm: modul cukup lebar, tanpa peringatan', [t50.modul >= MODUL_MIN, t50.peringatan], [true, null]);
const panjang = barcodeUntukSku('PRODUK-SOUVENIR-NOKEN-BESAR-0001');
const t33 = tataLetak(ukuran('gulung-33x15x2'), panjang.ok ? panjang.pola.length : 0, OPSI_ISI_BAWAAN);
cek('SKU panjang di label 33 mm: ditandai tidak terbaca', [t33.kritis, !!t33.peringatan], [true, true]);
const tanpaTeks = tataLetak(u50, 112, { ...OPSI_ISI_BAWAAN, tampilNama: false, tampilHarga: false });
cek('menyembunyikan nama & harga memberi batang lebih tinggi', tanpaTeks.tinggiBatang > t50.tinggiBatang, true);
cek('batang tidak melebar tanpa batas (maks 0,5 mm/modul)', tataLetak(ukuran('a4-21'), 30, OPSI_ISI_BAWAAN).modul <= 0.5, true);

console.log('\nUkuran kertas & halaman\n');
cek('gulungan 1 kolom: halaman = 1 label', ukuranKertas(u50), { lebar: 50, tinggi: 30 });
cek('gulungan 2 kolom 33 mm: lebar = 1+33+2+33+1', ukuranKertas(ukuran('gulung-33x15x2')), { lebar: 70, tinggi: 15 });
cek('lembar A4', ukuranKertas(ukuran('a4-65')), { lebar: 210, tinggi: 297 });
for (const u of UKURAN_LABEL) cek(`preset "${u.nama}" muat di kertasnya`, masalahUkuran(u), null);
cek('A4-65 berisi 65 label', labelPerHalaman(ukuran('a4-65')), 65);
const kebesaran: UkuranLabel = { ...ukuran('a4-24'), kolom: 4 };
cek('ukuran kustom yang melebihi A4 ditolak', typeof masalahUkuran(kebesaran), 'string');

const hal = bagiHalaman([1, 2, 3, 4, 5], ukuran('a4-24'), 22);
cek('lewati 22 label di lembar A4-24: 2 di lembar pertama, 3 di lembar kedua',
  [hal.length, hal[0].filter((x) => x !== null).length, hal[1].length], [2, 2, 3]);
cek('lewati diabaikan untuk gulungan', bagiHalaman([1, 2], u50, 5).flat(), [1, 2]);
cek('lewati tidak bisa menghabiskan satu lembar penuh', bagiHalaman([1], ukuran('a4-24'), 999)[0].length, 24);

console.log('\nHTML cetak\n');
const html = buatHtmlCetak(
  [{ name: 'Kopi <b>Papua</b> & "Noken"', sku: 'REP-001', harga: 'Rp 25.000', satuan: 'Pcs' },
   { name: 'Tanpa SKU', sku: '', harga: 'Rp 1', satuan: 'Pcs' }],
  u50, OPSI_ISI_BAWAAN);
cek('nama produk di-escape (tidak merusak HTML)', html.includes('Kopi &lt;b&gt;Papua&lt;/b&gt; &amp; &quot;Noken&quot;'), true);
cek('@page sesuai ukuran label', html.includes('@page { size: 50mm 30mm; margin: 0; }'), true);
cek('satu halaman per label untuk gulungan', (html.match(/class="halaman"/g) || []).length, 2);
cek('SKU tak sah dicetak sebagai peringatan, bukan barcode kosong', html.includes('(SKU kosong)'), true);
cek('tanpa garis potong secara bawaan', html.includes('dashed'), false);
cek('garis potong bila diminta', buatHtmlCetak([{ name: 'A', sku: 'A', harga: 'Rp 1' }], u50, { ...OPSI_ISI_BAWAAN, garisPotong: true }).includes('dashed'), true);
const pra = buatHtmlCetak(Array(70).fill({ name: 'A', sku: 'A1', harga: 'Rp 1' }), ukuran('a4-65'), OPSI_ISI_BAWAAN, { pratinjau: true });
cek('pratinjau hanya halaman pertama', (pra.match(/class="halaman"/g) || []).length, 1);
cek('escapeHtml kutip tunggal', escapeHtml("a'b"), 'a&#39;b');
cek('batas per produk masuk akal', MAKS_PER_PRODUK, 500);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
