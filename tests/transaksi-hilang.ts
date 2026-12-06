/**
 * Uji: transaksi yang sudah dibayar tidak boleh HILANG DIAM-DIAM.
 *
 * Cara menjalankan:  npm run test:hilang
 *
 * Kasus lapangan: dua pembayaran QR, yang pertama masuk laporan, yang
 * kedua tidak. Server menolak seluruh batch transaksi bila ada barang
 * yang produknya sudah dihapus atau stoknya akan minus (lihat
 * tests/rules-transaksi-hilang.mjs), dan penolakan yang datang setelah
 * kasir dilepas (2,5 detik) tidak terlihat. Yang dijaga di sini:
 *   1. keranjang dicek ke stok TERBARU di server sebelum tamu membayar;
 *   2. setiap transaksi disalin ke jurnal perangkat sebelum dikirim dan
 *      ditandai "ditolak" bila server menolak — tidak dibuang;
 *   3. catat ulang tidak memotong stok dua kali;
 *   4. layar Kasir DAN Transaksi Susulan memakai pengaman yang sama.
 */
import { readFileSync } from 'node:fs';

// localStorage tiruan — jurnal menyimpan ke sana.
const simpanan = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => simpanan.get(k) ?? null,
  setItem: (k: string, v: string) => { simpanan.set(k, v); },
  removeItem: (k: string) => { simpanan.delete(k); },
};
(globalThis as any).window = { addEventListener: () => {} };

const { periksaStokKeranjang, uraianMasalahStok } = await import('../utils/stokKeranjang');
const { jurnalTransaksi, pesanPenolakan } = await import('../services/jurnalTransaksi');

let lolos = 0;
let gagal = 0;
const cek = (nama: string, dapat: unknown, harap: unknown) => {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(dapat)}\n      harapan: ${JSON.stringify(harap)}`}`);
};

console.log('\nKeranjang dicek ke stok terbaru di server\n');
const server = new Map<string, number | null>([['tiket', 50], ['kopi', 1], ['salinan', null], ['habis', 0]]);
cek('stok cukup → tidak ada masalah', periksaStokKeranjang([{ id: 'tiket', name: 'Tiket Masuk', qty: 2 }], server), []);
cek('produk sudah dihapus (dirapikan) → "hilang"',
  periksaStokKeranjang([{ id: 'salinan', name: 'Kopi Papua', qty: 1 }], server).map((m) => m.jenis), ['hilang']);
cek('stok sudah habis di perangkat lain → "kurang"',
  periksaStokKeranjang([{ id: 'habis', name: 'Noken', qty: 1 }], server).map((m) => [m.jenis, m.tersedia]), [['kurang', 0]]);
cek('baris kembar dijumlahkan (1 + 1 > stok 1)',
  periksaStokKeranjang([{ id: 'kopi', name: 'Kopi', qty: 1 }, { id: 'kopi', name: 'Kopi', qty: 1 }], server).length, 1);
cek('barang yang tidak terbaca tidak dinilai', periksaStokKeranjang([{ id: 'lain', name: 'X', qty: 9 }], server), []);
cek('qty 0 diabaikan (tidak menulis stok)', periksaStokKeranjang([{ id: 'habis', name: 'Noken', qty: 0 }], server), []);
cek('uraian menyebut nama barang dan sebabnya',
  uraianMasalahStok(periksaStokKeranjang([{ id: 'salinan', name: 'Kopi Papua', qty: 1 }], server))[0].startsWith('Kopi Papua: produk sudah dihapus'), true);

console.log('\nJurnal: transaksi tidak hilang walau ditolak belakangan\n');
const tx = { id: 'tx2', invoiceNumber: 'INV-2', totalAmount: 25000, items: [] } as any;
jurnalTransaksi.catat(tx);
cek('dicatat "menunggu" sebelum dikirim', jurnalTransaksi.daftar().map((e) => e.status), ['menunggu']);
jurnalTransaksi.ditolak('tx2', 'ditolak');
cek('penolakan belakangan → "ditolak", data transaksi tetap ada',
  jurnalTransaksi.daftar().map((e) => [e.status, e.tx.totalAmount]), [['ditolak', 25000]]);
jurnalTransaksi.catat({ ...tx, id: 'tx3' });
jurnalTransaksi.terkirim('tx3');
cek('diakui server → dibuang dari jurnal', jurnalTransaksi.daftar().map((e) => e.id), ['tx2']);
cek('tersimpan di localStorage (bertahan setelah refresh)', (simpanan.get('rep_jurnal_transaksi_v1') ?? '').includes('INV-2'), true);
cek('transaksi sesi ini tidak dinilai ulang sebagai "sesi lalu"', jurnalTransaksi.sisaSesiLalu(0).length, 0);
cek('pesan penolakan aturan dijelaskan untuk kasir',
  pesanPenolakan({ code: 'permission-denied' }).includes('dihapus/digabung'), true);

console.log('\nKode memakai pengaman ini\n');
const api = readFileSync('services/firestore.ts', 'utf8');
const awalAdd = api.indexOf('  addTransaction: async (');
const bagianAdd = api.slice(awalAdd, api.indexOf('  bacaStokServer:', awalAdd));
cek('addTransaction mencatat jurnal SEBELUM commit',
  bagianAdd.indexOf('jurnalTransaksi.catat(') > 0 && bagianAdd.indexOf('jurnalTransaksi.catat(') < bagianAdd.indexOf('batch.commit()'), true);
cek('penolakan commit menandai jurnal "ditolak"', /jurnalTransaksi\.ditolak\(txData\.id/.test(bagianAdd), true);
cek('barang bermasalah bisa dilewati pemotongan stoknya', /!lewati\.has\(item\.id\)/.test(bagianAdd), true);
cek('catat ulang mengecek dulu apakah transaksi sudah ada di server (stok tidak terpotong dua kali)',
  /catatUlangTransaksi[\s\S]{0,700}getDocFromServer\(ref\)\)\.exists\(\)/.test(api), true);
cek('cek stok membaca dokumen barang saja, bukan seluruh koleksi',
  /bacaStokServer[\s\S]{0,600}where\(documentId\(\), "in"/.test(api), true);

const pos = readFileSync('screens/POS.tsx', 'utf8');
const awalQr = pos.indexOf('const tampilkanQr = async');
cek('Generate QRIS: stok dicek SEBELUM QR tampil',
  awalQr > 0 && pos.indexOf('cekStokServer()', awalQr) < pos.indexOf('setShowQrisModal(true)', awalQr), true);
const awalProses = pos.indexOf('const prosesCheckout = async');
cek('bayar: stok dicek sebelum transaksi disimpan',
  pos.indexOf('cekStokServer()', awalProses) > awalProses
  && pos.indexOf('cekStokServer()', awalProses) < pos.indexOf('StorageService.addTransaction(transaction', awalProses), true);
cek('ketukan ganda tidak mencatat dua kali', /if \(sedangBayarRef\.current\) return;/.test(pos), true);

cek('kasir memakai pemeriksaan stok bersama', pos.includes('StorageService.periksaKeranjangKeServer(cart)'), true);

console.log('\nTransaksi Susulan\n');
const susulan = readFileSync('screens/BackdateEntry.tsx', 'utf8');
const awalSimpan = susulan.indexOf('const simpanSusulan = async');
cek('susulan: stok diputuskan sebelum transaksi disimpan',
  awalSimpan > 0
  && susulan.indexOf('await putuskanStok()', awalSimpan) > awalSimpan
  && susulan.indexOf('await putuskanStok()', awalSimpan) < susulan.indexOf('StorageService.addTransaction(transaction', awalSimpan), true);
cek('susulan: barang bermasalah dilewati pemotongan stoknya, bukan menggagalkan transaksi',
  /addTransaction\(transaction, \{\s*lewatiStok: keputusanStok\.lewatiStok/.test(susulan)
  && susulan.includes('catatanStok: keputusanStok.catatanStok'), true);
const awalQrSusulan = susulan.indexOf('const tampilkanQr = async');
cek('susulan: stok diputuskan SEBELUM QR tampil',
  awalQrSusulan > 0
  && susulan.indexOf('putuskanStok()', awalQrSusulan) < susulan.indexOf('setShowQrisModal(true)', awalQrSusulan), true);
cek('susulan: ketukan ganda tidak mencatat dua kali', /if \(sedangSimpanRef\.current\) return;/.test(susulan), true);
cek('susulan: persetujuan stok tidak ditanya dua kali (sebelum QR & saat konfirmasi)',
  /stokDisetujuiRef\.current !== tanda/.test(susulan), true);
cek('susulan: persetujuan dibuang saat keranjang direset',
  /const resetCartAndState = \(\) => \{[\s\S]*?stokDisetujuiRef\.current = null;/.test(susulan), true);

console.log('\nKasir: kegagalan SESUDAH transaksi tersimpan tidak memancing input ulang\n');
const awalKasir = pos.indexOf('const prosesCheckout = async');
const akhirKasir = pos.indexOf('const printReceipt = async', awalKasir);
const kasirSimpan = pos.slice(awalKasir, akhirKasir);
const batasTersimpan = kasirSimpan.indexOf('Transaksi SUDAH tersimpan');
cek('hanya penyimpanan transaksi yang bisa berakhir "Gagal memproses / DITOLAK"',
  batasTersimpan > 0
  && kasirSimpan.lastIndexOf('Gagal memproses transaksi') < batasTersimpan
  && kasirSimpan.lastIndexOf('Transaksi DITOLAK server') < batasTersimpan, true);
cek('setelah gagal simpan, proses berhenti (tidak lanjut cetak/komisi/reset)',
  /Gagal memproses transaksi[^\n]*\n\s*\);\s*\n\s*return;\s*\n\s*\}/.test(kasirSimpan), true);
cek('komisi agen yang gagal dilaporkan tersendiri',
  /try \{\s*await StorageService\.saveTravelCommission\(autoCommission\);\s*\} catch/.test(kasirSimpan), true);
cek('Open Bill yang gagal ditutup dilaporkan tersendiri (jangan dibayar lagi)',
  /try \{\s*await StorageService\.deleteOpenBill\(activeOpenBillId\);\s*\} catch/.test(kasirSimpan)
  && kasirSimpan.includes('JANGAN dibayar lagi'), true);
cek('pesan akhir: "SUDAH TERSIMPAN — jangan diinput ulang"', kasirSimpan.includes('SUDAH TERSIMPAN — jangan diinput ulang'), true);
cek('profil toko memakai data yang sudah dimuat (struk tidak tertahan)',
  /const settings: StoreSettings = storeSettings\s*\|\|/.test(kasirSimpan), true);
cek('keranjang direset & data pengunjung disimpan walau komisi/Open Bill gagal',
  kasirSimpan.indexOf('resetCartAndState();', batasTersimpan) > kasirSimpan.indexOf('deleteOpenBill', batasTersimpan)
  && kasirSimpan.indexOf('saveVisitorLog', batasTersimpan) > batasTersimpan, true);

const layout = readFileSync('components/Layout.tsx', 'utf8');
cek('peringatan transaksi tertolak tampil di semua layar', layout.includes('<TransaksiTertolakBanner'), true);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
