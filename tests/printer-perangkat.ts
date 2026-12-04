/**
 * Uji pengaturan printer per perangkat (utils/printerPerangkat.ts).
 *
 * Cara menjalankan:  npm run test:printer
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  KUNCI_PRINTER_PERANGKAT, bacaPrinterPerangkat, simpanPrinterPerangkat, hapusPrinterPerangkat,
  terapkanPrinterPerangkat, tanpaKolomPerangkat, printerBawaanToko,
} from '../utils/printerPerangkat';
import type { StoreSettings } from '../types';

let gagal = 0;
let lolos = 0;
const cek = (nama: string, hasil: unknown, harapan: unknown) => {
  const ok = JSON.stringify(hasil) === JSON.stringify(harapan);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(hasil)}\n      harapan: ${JSON.stringify(harapan)}`}`);
};

/** localStorage tiruan — satu per "perangkat". */
const perangkat = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

const toko: StoreSettings = {
  name: 'Yaswar Cafe', address: 'Sorong', phone: '0812', bankAccount: '',
  printerType: '58mm', useBluetoothPrinter: true, openCashDrawer: true,
};

console.log('\nPerangkat lama tidak berubah perilakunya\n');
const hpKasir = perangkat();
cek('belum diatur → null', bacaPrinterPerangkat(hpKasir), null);
cek('belum diatur → tetap memakai bawaan toko', terapkanPrinterPerangkat(toko, bacaPrinterPerangkat(hpKasir)), toko);

console.log('\nDua perangkat, dua printer\n');
const laptop = perangkat();
const t = new Date('2026-12-04T01:00:00Z');
simpanPrinterPerangkat({ printerType: 'A4', useBluetoothPrinter: false, openCashDrawer: false }, laptop, t);
const diLaptop = terapkanPrinterPerangkat(toko, bacaPrinterPerangkat(laptop));
const diHp = terapkanPrinterPerangkat(toko, bacaPrinterPerangkat(hpKasir));
cek('laptop kantor mencetak A4 tanpa Bluetooth', [diLaptop.printerType, diLaptop.useBluetoothPrinter], ['A4', false]);
cek('HP kasir tetap 58 mm + Bluetooth', [diHp.printerType, diHp.useBluetoothPrinter, diHp.openCashDrawer], ['58mm', true, true]);
cek('profil toko tidak ikut tertimpa', [diLaptop.name, diLaptop.address], ['Yaswar Cafe', 'Sorong']);
cek('waktu pengaturan dicatat', bacaPrinterPerangkat(laptop)?.diaturPada, '2026-12-04T01:00:00.000Z');

console.log('\nNilai aman\n');
const p2 = perangkat();
simpanPrinterPerangkat({ printerType: '80mm', useBluetoothPrinter: false, openCashDrawer: true }, p2);
cek('laci kasir mati bila Bluetooth mati (dibuka lewat printer Bluetooth)', bacaPrinterPerangkat(p2)?.openCashDrawer, false);
const rusak = perangkat();
rusak.setItem(KUNCI_PRINTER_PERANGKAT, '{bukan json');
cek('data rusak → dianggap belum diatur', bacaPrinterPerangkat(rusak), null);
rusak.setItem(KUNCI_PRINTER_PERANGKAT, JSON.stringify({ printerType: '57mm' }));
cek('jenis kertas tak dikenal → dianggap belum diatur', bacaPrinterPerangkat(rusak), null);
cek('tanpa localStorage → tetap bisa membaca (null)', bacaPrinterPerangkat(null), null);
let galat = '';
try { simpanPrinterPerangkat({ printerType: '58mm', useBluetoothPrinter: false, openCashDrawer: false }, null); } catch (e) { galat = (e as Error).message; }
cek('tanpa localStorage → simpan memberi pesan jelas', galat.includes('penyimpanan lokal'), true);

console.log('\nKembali ke bawaan toko\n');
hapusPrinterPerangkat(laptop);
cek('setelah dihapus, laptop memakai bawaan toko lagi', terapkanPrinterPerangkat(toko, bacaPrinterPerangkat(laptop)).printerType, '58mm');
cek('bawaan toko kosong → 58 mm tanpa Bluetooth', printerBawaanToko({}), { printerType: '58mm', useBluetoothPrinter: false, openCashDrawer: false });

console.log('\nMenyimpan Profil Toko tidak menimpa bawaan printer toko\n');
const dikirim = tanpaKolomPerangkat({ ...toko, printerType: 'A4' as const });
cek('kolom printer tidak ikut dikirim', ['printerType', 'useBluetoothPrinter', 'openCashDrawer'].filter((k) => k in dikirim), []);
cek('kolom profil tetap dikirim', [dikirim.name, dikirim.phone], ['Yaswar Cafe', '0812']);

console.log('\nSatu pintu: semua layar membaca lewat StorageService\n');
const storage = readFileSync(join(process.cwd(), 'services/storage.ts'), 'utf8');
cek('getStoreSettings menimpakan pengaturan perangkat',
  /getStoreSettings:[\s\S]{0,200}terapkanPrinterPerangkat\(/.test(storage), true);
cek('saveStoreSettings membuang kolom printer',
  /saveStoreSettings:[\s\S]{0,200}tanpaKolomPerangkat\(/.test(storage), true);

const berkas: string[] = [];
const telusuri = (dir: string) => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) telusuri(p);
    else if (/\.(ts|tsx|js|jsx)$/.test(n)) berkas.push(p);
  }
};
for (const d of ['screens', 'components', 'hooks', 'app']) telusuri(join(process.cwd(), d));
const jalanPintas = berkas.filter((f) => /(ApiService|FirestoreService)\.getStoreSettings\(/.test(readFileSync(f, 'utf8')));
cek('tidak ada layar yang membaca pengaturan toko lewat jalan pintas', jalanPintas, []);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
