/**
 * Uji Profil Toko (utils/profilToko.ts).
 *
 * Cara menjalankan:  npm run test:profil
 */
import {
  karakterTidakTercetak, rapikanKarakter, normalisasiAkun, nomorWhatsApp,
  periksaProfil, adaGalat, rapikanProfil, lebarBarisStruk,
} from '../utils/profilToko';
import { generateESCPOSReceipt } from '../utils/escposEncoder';
import { generatePrintInvoice, PESAN_PENUTUP_BAWAAN, SLOGAN_BAWAAN } from '../utils/printHelpers';
import type { StoreSettings } from '../types';

let gagal = 0;
let lolos = 0;
const cek = (nama: string, hasil: unknown, harapan: unknown) => {
  const ok = JSON.stringify(hasil) === JSON.stringify(harapan);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(hasil)}\n      harapan: ${JSON.stringify(harapan)}`}`);
};

const dasar: StoreSettings = {
  name: 'Yaswar Cafe', address: 'Jl. Aimas - Klamono Km 21\nKab. Sorong', phone: '0812 3456 7890',
  bankAccount: '', jargon: '', footerMessage: 'Terima kasih', instagram: '@rumah_etnik_papua', tiktok: '', printerType: '58mm',
};

console.log('\nNomor WhatsApp\n');
cek('08xx → 628xx', nomorWhatsApp('0812-3456-7890'), '6281234567890');
cek('+62 tetap', nomorWhatsApp('+62 812 3456 7890'), '6281234567890');
cek('8xx tanpa 0 → 628xx', nomorWhatsApp('81234567890'), '6281234567890');
cek('terlalu pendek ditolak', nomorWhatsApp('0812'), null);
cek('kosong → null', nomorWhatsApp(''), null);

console.log('\nAkun media sosial\n');
cek('tanpa @ ditambah @', normalisasiAkun('rumah_etnik_papua'), '@rumah_etnik_papua');
cek('@@ganda dirapikan', normalisasiAkun('@@rep'), '@rep');
cek('tautan Instagram diambil namanya', normalisasiAkun('https://www.instagram.com/rumah_etnik_papua/?hl=id'), '@rumah_etnik_papua');
cek('tautan TikTok @nama', normalisasiAkun('https://www.tiktok.com/@rumahetnikpapua'), '@rumahetnikpapua');
cek('kosong tetap kosong', normalisasiAkun('  '), '');

console.log('\nKarakter yang tidak tercetak di printer Bluetooth\n');
cek('ASCII biasa aman', karakterTidakTercetak('Jl. Aimas - Klamono Km.21, Sorong'), []);
cek('kutip miring, pisah, emoji terdeteksi', karakterTidakTercetak('“Hai” – ☕'), ['“', '”', '–', '☕']);
cek('baris baru tidak dianggap masalah', karakterTidakTercetak('a\nb'), []);
cek('salin-tempel dirapikan ke ASCII', rapikanKarakter('“Kopi” – Papua…'), '"Kopi" - Papua...');

console.log('\nPemeriksaan profil\n');
cek('profil wajar: tanpa temuan', periksaProfil(dasar), {});
cek('nama kosong = galat (tidak bisa disimpan)', adaGalat(periksaProfil({ ...dasar, name: ' ' })), true);
cek('nama panjang hanya peringatan', periksaProfil({ ...dasar, name: 'Yaswar Cafe dan Toko Souvenir Rumah Etnik' }).name?.[0].jenis, 'peringatan');
cek('batas baris 80 mm = 48 karakter', lebarBarisStruk('80mm'), 48);
cek('nomor salah = galat', adaGalat(periksaProfil({ ...dasar, phone: '12ab' })), true);
cek('akun dengan spasi = galat', adaGalat(periksaProfil({ ...dasar, instagram: '@rumah etnik' })), true);
cek('emoji di pesan penutup = peringatan, bukan galat',
  [periksaProfil({ ...dasar, footerMessage: 'Terima kasih 🙏' }).footerMessage?.[0].jenis, adaGalat(periksaProfil({ ...dasar, footerMessage: 'Terima kasih 🙏' }))],
  ['peringatan', false]);

console.log('\nRapikan sebelum disimpan\n');
const r = rapikanProfil({ ...dasar, name: '  Yaswar Cafe  ', instagram: 'instagram.com/rep_papua', jargon: '“Wisata Budaya” – Papua' });
cek('spasi di tepi nama dibuang', r.name, 'Yaswar Cafe');
cek('akun Instagram dari tautan', r.instagram, '@rep_papua');
cek('slogan jadi ASCII', r.jargon, '"Wisata Budaya" - Papua');
cek('baris alamat tetap', r.address, dasar.address);
cek('pengaturan lain tidak tersentuh', [r.printerType, r.showLogo], [dasar.printerType, dasar.showLogo]);

console.log('\nHasil rapikan benar-benar ASCII di struk Bluetooth\n');
const tx = {
  id: 'x', invoiceNumber: 'INV-1', date: '2026-12-04 10:00:00', type: 'SALE', paymentMethod: 'CASH', paymentStatus: 'LUNAS',
  items: [{ id: 'p', name: 'Kopi', sku: 'K', qty: 1, price: 1000, finalPrice: 1000, categoryId: 'c', categoryName: 'Cafe', stock: 1, hpp: 1 }],
  subtotal: 1000, totalAmount: 1000, amountPaid: 1000, change: 0, cashierName: 'K', customerName: 'Umum',
} as never;
const bytes = generateESCPOSReceipt(tx, rapikanProfil({ ...dasar, showJargon: true, jargon: '“Kopi” – Papua…', footerMessage: 'Terima kasih' }));
const teksStruk = Array.from(bytes).filter((b) => b >= 0x20).map((b) => String.fromCharCode(b)).join('');
cek('slogan tercetak dalam ASCII', teksStruk.includes('"Kopi" - Papua...'), true);

console.log('\nStruk memakai isian Profil Toko (dulu ditulis tetap di kode)\n');
const browser = (st: StoreSettings) => generatePrintInvoice(tx, st, (n) => `Rp ${n}`, (d) => d);
const bt = (st: StoreSettings) => Array.from(generateESCPOSReceipt(tx, st)).filter((b) => b >= 0x20).map((b) => String.fromCharCode(b)).join('');
const kustom = { ...dasar, showJargon: true, jargon: 'Wisata Budaya Papua', footerMessage: 'Sampai jumpa lagi' };
cek('browser: slogan dari Profil Toko', browser(kustom).includes('"Wisata Budaya Papua"'), true);
cek('browser: slogan lama tidak lagi tertulis tetap', browser(kustom).includes(SLOGAN_BAWAAN), false);
cek('browser: pesan penutup dari Profil Toko', browser(kustom).includes('Sampai jumpa lagi'), true);
cek('browser: isian kosong → kalimat bawaan (struk lama tidak berubah)',
  [browser({ ...dasar, jargon: '', footerMessage: '' }).includes(SLOGAN_BAWAAN), browser({ ...dasar, jargon: '', footerMessage: '' }).includes(PESAN_PENUTUP_BAWAAN)], [true, true]);
cek('browser: slogan bisa dimatikan', browser({ ...kustom, showJargon: false }).includes('Wisata Budaya Papua'), false);
cek('browser: Enter di alamat jadi baris baru', browser(dasar).includes('Klamono Km 21<br/>Kab. Sorong'), true);
cek('browser: nama toko berisi < tidak merusak alamat', browser({ ...dasar, address: 'Jl. <A>' }).includes('Jl. &lt;A&gt;'), true);
cek('Bluetooth: slogan & pesan penutup sama dengan browser',
  [bt(kustom).includes('"Wisata Budaya Papua"'), bt(kustom).includes('Sampai jumpa lagi')], [true, true]);
cek('Bluetooth: isian kosong → kalimat bawaan yang sama',
  [bt({ ...dasar, jargon: '', footerMessage: '' }).includes(SLOGAN_BAWAAN), bt({ ...dasar, jargon: '', footerMessage: '' }).includes(PESAN_PENUTUP_BAWAAN)], [true, true]);

cek('slogan yang sudah berkutip tidak dicetak berkutip ganda',
  [browser({ ...kustom, jargon: '"Wisata Budaya Papua"' }).includes('""'), bt({ ...kustom, jargon: '“Wisata Budaya Papua”' }).includes('"Wisata Budaya Papua"')], [false, true]);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
