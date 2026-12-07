/**
 * Uji: printer Bluetooth di iPhone.
 *
 * Cara menjalankan:  npm run test:bluetooth
 *
 * Safari dan Chrome di iPhone tidak punya Web Bluetooth sama sekali;
 * yang bisa hanyalah peramban Web BLE seperti Bluefy. Peramban seperti
 * itu tidak selalu punya getDevices(), writeValueWithoutResponse(),
 * atau acceptAllDevices. Yang dijaga di sini:
 *   1. kasir iPhone diberi tahu jalan keluarnya (Bluefy), bukan "pakai Chrome";
 *   2. printer tetap bisa disambungkan & mencetak tanpa fitur-fitur itu;
 *   3. printer yang disambungkan sekali dipakai SEMUA layar — tanpa
 *      dialog pilih printer lagi saat struk dicetak.
 */
const simpanan = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => simpanan.get(k) ?? null,
  setItem: (k: string, v: string) => { simpanan.set(k, v); },
  removeItem: (k: string) => { simpanan.delete(k); },
};
(globalThis as any).window = { isSecureContext: true };
const pasangNavigator = (nav: Record<string, unknown>) =>
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });

const UA_IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const UA_IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1';
const UA_MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36';

pasangNavigator({ userAgent: UA_IPHONE_SAFARI, platform: 'iPhone', maxTouchPoints: 5 });

const { pesanBluetoothTakDidukung, PESAN_BT_IOS, PESAN_BT_PERAMBAN, PESAN_BT_TIDAK_AMAN } = await import('../utils/dukunganBluetooth');
const { printerBluetooth } = await import('../hooks/useBluetoothPrinter');

let lolos = 0;
let gagal = 0;
const cek = (nama: string, dapat: unknown, harap: unknown) => {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(dapat)}\n      harapan: ${JSON.stringify(harap)}`}`);
};
const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));

console.log('\nPesan saat peramban tidak punya Bluetooth\n');
cek('Safari iPhone → arahkan ke Bluefy', pesanBluetoothTakDidukung({ userAgent: UA_IPHONE_SAFARI }), PESAN_BT_IOS);
cek('Chrome iPhone juga → Bluefy (Chrome iOS bermesin Safari)', pesanBluetoothTakDidukung({ userAgent: UA_IPHONE_CHROME }), PESAN_BT_IOS);
cek('iPad mode desktop (mengaku Mac, layar sentuh) → Bluefy',
  pesanBluetoothTakDidukung({ userAgent: UA_MAC_SAFARI, platform: 'MacIntel', maxTouchPoints: 5 }), PESAN_BT_IOS);
cek('Safari di Mac → sarankan Chrome/Edge',
  pesanBluetoothTakDidukung({ userAgent: UA_MAC_SAFARI, platform: 'MacIntel', maxTouchPoints: 0 }), PESAN_BT_PERAMBAN);
cek('alamat http (bukan HTTPS) → sarankan HTTPS',
  pesanBluetoothTakDidukung({ userAgent: UA_ANDROID, isSecureContext: false }), PESAN_BT_TIDAK_AMAN);
cek('pesan iPhone menyebut Bluefy', PESAN_BT_IOS.includes('Bluefy'), true);

console.log('\nSafari/Chrome iPhone (tanpa navigator.bluetooth)\n');
cek('sambung diam-diam → false, tanpa galat', await printerBluetooth.connect({ silentOnly: true }), false);
let galat = '';
try { await printerBluetooth.connect(); } catch (e: any) { galat = e.message; }
cek('sambung lewat tombol → galat yang menyebut Bluefy', galat.includes('Bluefy'), true);
cek('status & pesan tersimpan untuk layar Pengaturan',
  [printerBluetooth.keadaan().status, printerBluetooth.keadaan().errorMessage === PESAN_BT_IOS], ['error', true]);

/* ---------- Peramban Web BLE di iPhone (tiruan) ---------- */
type Pendengar = (e: { target: unknown }) => void;
const buatPrinter = (nama: string) => {
  const terkirim: number[] = [];
  const pendengar = new Set<Pendengar>();
  const karakteristik = {
    uuid: 'kar-tulis',
    // Mengaku bisa "tanpa respons" tetapi fungsinya tidak ada — seperti
    // sebagian peramban Web BLE di iPhone.
    properties: { write: true, writeWithoutResponse: true },
    writeValue: async (b: Uint8Array) => { terkirim.push(b.length); },
  };
  const perangkat: any = {
    id: `id-${nama}`, name: nama,
    addEventListener: (_: string, f: Pendengar) => pendengar.add(f),
    removeEventListener: (_: string, f: Pendengar) => pendengar.delete(f),
    gatt: {
      connected: false,
      connect: async () => { perangkat.gatt.connected = true; return server; },
      disconnect: () => { perangkat.gatt.connected = false; },
    },
  };
  const server = {
    getPrimaryService: async (uuid: string) => {
      if (uuid !== '000018f0-0000-1000-8000-00805f9b34fb') throw new Error('tidak ada');
      return { getCharacteristics: async () => [karakteristik] };
    },
    getPrimaryServices: async () => [],
  };
  const putus = () => {
    perangkat.gatt.connected = false;
    pendengar.forEach((f) => f({ target: perangkat }));
  };
  return { perangkat, terkirim, putus, jumlahPendengar: () => pendengar.size };
};

const printer = buatPrinter('RPP02N');
const permintaan: any[] = [];
pasangNavigator({
  userAgent: UA_IPHONE_SAFARI, platform: 'iPhone', maxTouchPoints: 5,
  bluetooth: {
    // Tidak ada getDevices() dan getAvailability().
    requestDevice: async (opsi: any) => {
      permintaan.push(opsi);
      if (opsi.acceptAllDevices) throw new TypeError('acceptAllDevices tidak didukung');
      return printer.perangkat;
    },
  },
});

console.log('\nBluefy / Web BLE di iPhone\n');
cek('layar Kasir dibuka duluan: sambung diam-diam tidak memunculkan dialog',
  [await printerBluetooth.connect({ silentOnly: true }), permintaan.length], [false, 0]);
cek('Pengaturan → "Pilih & Sambungkan Printer" berhasil', await printerBluetooth.connect(), true);
cek('acceptAllDevices ditolak → dialog diulang dengan saringan layanan printer',
  [permintaan.length, !!permintaan[0].acceptAllDevices, Array.isArray(permintaan[1].filters)], [2, true, true]);
cek('nama printer tampil', [printerBluetooth.keadaan().isConnected, printerBluetooth.keadaan().deviceName], [true, 'RPP02N']);

cek('pindah ke layar Kasir: langsung tersambung, tanpa dialog lagi',
  [await printerBluetooth.connect({ silentOnly: true }), permintaan.length], [true, 2]);
await printerBluetooth.print(new Uint8Array(45));
cek('struk 45 byte terkirim lewat writeValue dalam potongan 20 byte', printer.terkirim, [20, 20, 5]);

console.log('\nPrinter terputus & disambung ulang\n');
printer.putus();
cek('printer mati → status "terputus"', [printerBluetooth.keadaan().isConnected, printerBluetooth.keadaan().status], [false, 'disconnected']);
await tunggu(3500);
cek('tersambung lagi otomatis setelah 3 detik', printerBluetooth.keadaan().isConnected, true);
cek('hanya satu pendengar "terputus" terpasang (tidak menumpuk per layar)', printer.jumlahPendengar(), 1);

printerBluetooth.disconnect();
await tunggu(3500);
cek('"Putuskan" → tidak menyambung ulang sendiri', printerBluetooth.keadaan().isConnected, false);
let galatCetak = '';
try { await printerBluetooth.print(new Uint8Array(4)); } catch (e: any) { galatCetak = e.message; }
cek('cetak tanpa printer → galat jelas', galatCetak.startsWith('Printer tidak terhubung'), true);

console.log('\nBluetooth HP dimatikan\n');
pasangNavigator({
  userAgent: UA_ANDROID,
  bluetooth: { getAvailability: async () => false, requestDevice: async () => printer.perangkat },
});
let galatMati = '';
try { await printerBluetooth.connect(); } catch (e: any) { galatMati = e.message; }
cek('tombol sambung → galat "Bluetooth tidak aktif", bukan diam-diam lanjut',
  [galatMati.includes('tidak aktif'), printerBluetooth.keadaan().status], [true, 'bt_off']);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
