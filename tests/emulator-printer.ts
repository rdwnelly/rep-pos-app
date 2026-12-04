/**
 * Uji emulator: pengaturan printer per perangkat lewat StorageService,
 * membaca/menulis Firestore sungguhan (emulator).
 *
 * Dijalankan oleh `npm run test:rules` (di dalam firebase emulators:exec).
 *
 * Yang dibuktikan di sini, bukan di uji unit: menyimpan Profil Toko dari
 * perangkat yang memakai A4 TIDAK menimpa bawaan printer toko di server,
 * dan kolom profil tetap tersimpan (setDoc merge).
 */
const PROJECT = 'uji-printer-perangkat';
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = PROJECT;
process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'uji-bukan-kunci-asli';
process.env.NEXT_PUBLIC_FIREBASE_APP_ID = 'uji';

let lolos = 0;
const gagal: string[] = [];
const cek = (nama: string, dapat: unknown, harap: unknown) => {
  if (JSON.stringify(dapat) === JSON.stringify(harap)) { console.log(`  ✓ ${nama}`); lolos++; }
  else { console.log(`  ✗ ${nama}\n      dapat ${JSON.stringify(dapat)}\n      harap ${JSON.stringify(harap)}`); gagal.push(nama); }
};

(async () => {
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const { connectFirestoreEmulator, doc, getDoc, setDoc } = await import('firebase/firestore');
  const env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: {
      host: '127.0.0.1', port: 8080,
      rules: `rules_version = '2'; service cloud.firestore { match /databases/{d}/documents {
        match /{x=**} { allow read, write: if true; } } }`,
    },
  });
  await env.clearFirestore();

  const { db } = await import('../src/lib/firebase');
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const { StorageService } = await import('../services/storage');
  const { simpanPrinterPerangkat, hapusPrinterPerangkat } = await import('../utils/printerPerangkat');

  // "Perangkat" tiruan: localStorage milik satu peramban.
  const isi = new Map<string, string>();
  const localStorage = { getItem: (k: string) => isi.get(k) ?? null, setItem: (k: string, v: string) => void isi.set(k, v), removeItem: (k: string) => void isi.delete(k) };
  (globalThis as any).window = { localStorage };

  const jalur = doc(db, 'store_settings', 'settings');
  await setDoc(jalur, { id: 'settings', name: 'Yaswar Cafe', address: 'Sorong', phone: '0812', bankAccount: '', printerType: '58mm', useBluetoothPrinter: true, openCashDrawer: true });
  const server = async () => (await getDoc(jalur)).data() as any;

  console.log('\nPerangkat yang belum diatur memakai bawaan toko\n');
  const awal = await StorageService.getStoreSettings();
  cek('58 mm + Bluetooth dari server', [awal.printerType, awal.useBluetoothPrinter], ['58mm', true]);

  console.log('\nLaptop kantor diatur A4\n');
  simpanPrinterPerangkat({ printerType: 'A4', useBluetoothPrinter: false, openCashDrawer: false });
  const laptop = await StorageService.getStoreSettings();
  cek('layar cetak di laptop menerima A4 tanpa Bluetooth', [laptop.printerType, laptop.useBluetoothPrinter, laptop.openCashDrawer], ['A4', false, false]);

  console.log('\nMenyimpan Profil Toko dari laptop itu\n');
  await StorageService.saveStoreSettings({ ...laptop, name: 'Yaswar Cafe & Souvenir' });
  const s1 = await server();
  cek('nama baru tersimpan di server', s1.name, 'Yaswar Cafe & Souvenir');
  cek('bawaan printer toko di server TIDAK berubah jadi A4', [s1.printerType, s1.useBluetoothPrinter, s1.openCashDrawer], ['58mm', true, true]);

  console.log('\nHP kasir (perangkat lain) setelahnya\n');
  hapusPrinterPerangkat();
  const hp = await StorageService.getStoreSettings();
  cek('HP kasir tetap 58 mm + Bluetooth + laci', [hp.printerType, hp.useBluetoothPrinter, hp.openCashDrawer], ['58mm', true, true]);
  cek('dan melihat nama toko yang baru', hp.name, 'Yaswar Cafe & Souvenir');

  console.log('\n"Jadikan bawaan toko" (admin)\n');
  await StorageService.savePrinterBawaanToko({ printerType: '80mm', useBluetoothPrinter: true, openCashDrawer: false });
  const s2 = await server();
  cek('bawaan printer toko berubah', [s2.printerType, s2.useBluetoothPrinter, s2.openCashDrawer], ['80mm', true, false]);
  cek('profil toko tidak tersentuh', [s2.name, s2.address, s2.phone], ['Yaswar Cafe & Souvenir', 'Sorong', '0812']);
  cek('dibaca balik sebagai bawaan', await StorageService.getPrinterBawaanToko(), { printerType: '80mm', useBluetoothPrinter: true, openCashDrawer: false });

  console.log(gagal.length ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}\n` : `\nSemua ${lolos} uji lolos.\n`);
  await env.cleanup();
  process.exit(gagal.length ? 1 : 0);
})().catch((e) => { console.error('Uji gagal berjalan:', e); process.exit(1); });
