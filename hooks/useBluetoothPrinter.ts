import { useEffect, useSyncExternalStore } from 'react';
import { infoPerambanIni, pesanBluetoothTakDidukung } from '../utils/dukunganBluetooth';

// UUID service printer thermal ESC/POS (universal untuk berbagai merek: Panda, Iware, MPT, POS-58, EPPOS, RPP02N, dll)
const PRINTER_SERVICE_UUIDS = [
    '000018f0-0000-1000-8000-00805f9b34fb', // Standard ESC/POS Service
    'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Mini Thermal Printer (RPP02N, POS-58, dll)
    '0000ff00-0000-1000-8000-00805f9b34fb', // Common Chinese BLE printers (FF00 series)
    '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / CC2541 UART (KZ-58BT, Panda, Iware, dll)
    '0000fff0-0000-1000-8000-00805f9b34fb', // FFF0 BLE Serial UART
    '0000ae00-0000-1000-8000-00805f9b34fb', // Alternate thermal printer service
    '0000af30-0000-1000-8000-00805f9b34fb', // AF30 series
    '0000fee7-0000-1000-8000-00805f9b34fb', // Tencent/WeChat BLE Printer
    '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC / Microchip BLE UART
    '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service (NUS)
];

// Key untuk menyimpan ID dan Nama perangkat printer yang sudah dipilih
const STORAGE_ID_KEY = 'bt_printer_paired';
const STORAGE_NAME_KEY = 'bt_printer_name';

export type BluetoothStatus = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error' | 'bt_off';

export interface ConnectOptions {
    silentOnly?: boolean;
    forceSelect?: boolean;
}

interface KeadaanPrinter {
    status: BluetoothStatus;
    isConnected: boolean;
    deviceName: string | null;
    errorMessage: string | null;
}

/*
 * SATU sambungan printer untuk seluruh aplikasi, bukan satu per layar.
 *
 * Sebelumnya Pengaturan, Kasir, Transaksi Susulan, dst. masing-masing
 * memegang sambungan sendiri, dan layar yang baru dibuka menyambung
 * ulang lewat getDevices(). Peramban yang tidak punya getDevices() —
 * Bluefy di iPhone, misalnya — terpaksa membuka dialog pilih printer
 * lagi di setiap layar, dan dialog itu ditolak peramban bila muncul
 * jauh sesudah ketukan kasir (setelah transaksi selesai disimpan).
 * Sekarang printer yang disambungkan sekali di Pengaturan tetap
 * tersambung di semua layar sampai halaman dimuat ulang.
 */
const sambungan: {
    device: any | null;
    characteristic: any | null;
    timerSambungUlang: ReturnType<typeof setTimeout> | null;
    sedangOtomatis: boolean;
} = { device: null, characteristic: null, timerSambungUlang: null, sedangOtomatis: false };

const KEADAAN_AWAL: KeadaanPrinter = { status: 'idle', isConnected: false, deviceName: null, errorMessage: null };
let keadaan = KEADAAN_AWAL;
const pendengar = new Set<() => void>();

const ubah = (baru: Partial<KeadaanPrinter>) => {
    keadaan = { ...keadaan, ...baru };
    pendengar.forEach((f) => f());
};
const langganan = (f: () => void) => {
    pendengar.add(f);
    return () => { pendengar.delete(f); };
};
const ambilKeadaan = () => keadaan;
const ambilKeadaanServer = () => KEADAAN_AWAL;

const getBluetooth = () => (typeof navigator === 'undefined' ? undefined : (navigator as any).bluetooth);
const isBluetoothSupported = () => !!getBluetooth();

/** Alasan Bluetooth tidak tersedia di peramban ini; null bila tersedia (atau di server). */
const ambilPesanTakDidukung = (): string | null => {
    const info = infoPerambanIni();
    if (!info || isBluetoothSupported()) return null;
    return pesanBluetoothTakDidukung(info);
};
const tanpaLangganan = () => () => {};
const pesanTakDidukungServer = () => null;

const namaTersimpan = (device: any) =>
    device?.name || localStorage.getItem(STORAGE_NAME_KEY) || 'Printer Bluetooth';

// --- Ambil karakteristik dari GATT server ---
const setupCharacteristic = async (server: any): Promise<any> => {
    // Strategi 1: Coba setiap UUID service yang diketahui satu per satu
    for (const uuid of PRINTER_SERVICE_UUIDS) {
        try {
            const service = await server.getPrimaryService(uuid);
            console.log('[BT Printer] Ditemukan service:', uuid);
            const characteristics = await service.getCharacteristics();
            for (const characteristic of characteristics) {
                console.log('[BT Printer] Characteristic:', characteristic.uuid,
                    'write:', characteristic.properties.write,
                    'writeWithoutResponse:', characteristic.properties.writeWithoutResponse);
                if (characteristic.properties.write || characteristic.properties.writeWithoutResponse) {
                    console.log('[BT Printer] Menggunakan characteristic:', characteristic.uuid);
                    return characteristic;
                }
            }
        } catch {
            // Service UUID ini tidak tersedia pada printer ini, lanjut ke berikutnya
        }
    }

    // Strategi 2: Fallback — ambil semua service yang tersedia
    try {
        const services = await server.getPrimaryServices();
        console.log('[BT Printer] Fallback: ditemukan', services.length, 'service(s)');
        for (const service of services) {
            console.log('[BT Printer] Service UUID:', service.uuid);
            const characteristics = await service.getCharacteristics();
            for (const characteristic of characteristics) {
                if (characteristic.properties.write || characteristic.properties.writeWithoutResponse) {
                    console.log('[BT Printer] Fallback — menggunakan characteristic:', characteristic.uuid, 'dari service:', service.uuid);
                    return characteristic;
                }
            }
        }
    } catch (e) {
        console.error('[BT Printer] Gagal getPrimaryServices():', e);
    }

    throw new Error('Tidak menemukan karakteristik write pada printer ini. Pastikan printer mendukung BLE / Bluetooth Thermal.');
};

// --- Auto-reconnect saat terputus (satu pendengar untuk seluruh aplikasi) ---
const saatTerputus = (e?: Event) => {
    // Abaikan printer lain (mis. percobaan sambung yang gagal) — hanya
    // printer yang sedang dipakai yang menentukan status.
    const sumber = (e?.target as any) ?? null;
    if (sumber && sumber !== sambungan.device) return;
    sambungan.characteristic = null;
    ubah({ isConnected: false, status: 'disconnected' });

    // Coba reconnect otomatis ke device yang sama (tanpa dialog)
    const device = sambungan.device;
    if (!device) return; // diputus sengaja lewat disconnect()
    if (sambungan.timerSambungUlang) clearTimeout(sambungan.timerSambungUlang);
    sambungan.timerSambungUlang = setTimeout(async () => {
        sambungan.timerSambungUlang = null;
        if (sambungan.device !== device) return; // sudah diganti / diputus
        try {
            ubah({ status: 'connecting' });
            const server = await device.gatt?.connect();
            if (!server) {
                ubah({ status: 'disconnected' });
                return;
            }
            const characteristic = await setupCharacteristic(server);
            if (sambungan.device !== device) return;
            sambungan.characteristic = characteristic;
            ubah({ deviceName: namaTersimpan(device), isConnected: true, status: 'connected', errorMessage: null });
        } catch {
            ubah({ status: 'disconnected' });
        }
    }, 3000); // coba reconnect setelah 3 detik
};

const pasangPendengar = (device: any) => {
    device.removeEventListener?.('gattserverdisconnected', saatTerputus);
    device.addEventListener?.('gattserverdisconnected', saatTerputus);
};

// --- Disconnect ---
const disconnect = () => {
    if (sambungan.timerSambungUlang) clearTimeout(sambungan.timerSambungUlang);
    sambungan.timerSambungUlang = null;
    const device = sambungan.device;
    // Lepas dulu, supaya pendengar "terputus" tidak menyambung ulang.
    sambungan.device = null;
    sambungan.characteristic = null;
    if (device) {
        device.removeEventListener?.('gattserverdisconnected', saatTerputus);
        if (device.gatt?.connected) device.gatt.disconnect();
    }
    ubah({ isConnected: false, deviceName: null, status: 'disconnected' });
};

/**
 * Dialog pilih printer. Sebagian peramban Web BLE di iPhone tidak
 * menerima acceptAllDevices; di sana dialognya menampilkan printer yang
 * mengiklankan salah satu layanan printer yang dikenal.
 */
const mintaPerangkat = async () => {
    const bt = getBluetooth();
    try {
        // acceptAllDevices: true agar SEMUA merk printer Bluetooth muncul di dialog
        return await bt.requestDevice({ acceptAllDevices: true, optionalServices: PRINTER_SERVICE_UUIDS });
    } catch (e: any) {
        if (e?.name !== 'TypeError' && e?.name !== 'NotSupportedError') throw e;
        console.warn('[BT Printer] acceptAllDevices ditolak, memakai saringan layanan printer:', e?.message || e);
        return await bt.requestDevice({
            filters: PRINTER_SERVICE_UUIDS.map((uuid) => ({ services: [uuid] })),
            optionalServices: PRINTER_SERVICE_UUIDS,
        });
    }
};

// --- Connect ke printer ---
// Mendukung koneksi ke semua merk Bluetooth Thermal Printer
const connect = async (options?: ConnectOptions): Promise<boolean> => {
    const silentOnly = options?.silentOnly ?? false;
    const forceSelect = options?.forceSelect ?? false;

    // Fast path: jika sudah terhubung dan bukan paksa pilih baru
    if (!forceSelect && sambungan.device?.gatt?.connected && sambungan.characteristic) {
        ubah({ isConnected: true, status: 'connected' });
        return true;
    }

    if (!isBluetoothSupported()) {
        const pesan = ambilPesanTakDidukung() || 'Peramban ini tidak mendukung printer Bluetooth.';
        ubah({ status: 'error', errorMessage: pesan });
        if (!silentOnly) throw new Error(pesan);
        return false;
    }

    // Cek apakah Bluetooth hardware aktif
    try {
        const available = await getBluetooth().getAvailability?.();
        if (available === false) {
            ubah({ status: 'bt_off', errorMessage: 'Bluetooth tidak aktif. Nyalakan Bluetooth di HP / Komputer Anda.' });
            if (!silentOnly) throw new Error('Bluetooth hardware tidak aktif.');
            return false;
        }
    } catch (e: any) {
        if (e.message?.includes('Bluetooth hardware tidak aktif')) {
            if (!silentOnly) throw e;
            return false;
        }
    }

    ubah({ status: 'connecting', errorMessage: null });

    try {
        let device: any = null;

        // Langkah 1: Pakai perangkat yang sudah dipegang jika tidak sedang force select
        if (!forceSelect && sambungan.device) {
            device = sambungan.device;
        }

        // Langkah 2: Coba ambil perangkat yang sudah tersimpan sebelumnya
        if (!device && !forceSelect && getBluetooth().getDevices) {
            const savedId = localStorage.getItem(STORAGE_ID_KEY);
            const pairedDevices: any[] = await getBluetooth().getDevices();
            if (savedId) {
                device = pairedDevices.find((d: any) => d.id === savedId) || null;
            }
            if (!device && pairedDevices.length > 0) {
                device = pairedDevices[0];
            }
        }

        // Langkah 3: Tampilkan dialog pemilihan printer (Universal - semua device Bluetooth)
        if (!device && !silentOnly) {
            device = await mintaPerangkat();
            if (device) {
                localStorage.setItem(STORAGE_ID_KEY, device.id);
                localStorage.setItem(STORAGE_NAME_KEY, device.name || 'Printer Bluetooth');
            }
        }

        if (!device) {
            ubah({ status: 'disconnected' });
            if (!silentOnly) throw new Error('Tidak ada perangkat printer Bluetooth yang dipilih.');
            return false;
        }

        // Putuskan koneksi sebelumnya jika ada
        const lama = sambungan.device;
        if (lama && lama !== device) {
            lama.removeEventListener?.('gattserverdisconnected', saatTerputus);
            if (lama.gatt?.connected) lama.gatt.disconnect();
        }

        // Koneksi ke GATT
        pasangPendengar(device);
        const server = await device.gatt?.connect();
        if (!server) throw new Error('Gagal terhubung ke GATT Server printer.');

        // Beri jeda 300ms agar GATT server printer stabil sebelum setup characteristic
        await new Promise(resolve => setTimeout(resolve, 300));

        const characteristic = await setupCharacteristic(server);

        sambungan.device = device;
        sambungan.characteristic = characteristic;
        ubah({ deviceName: namaTersimpan(device), isConnected: true, status: 'connected', errorMessage: null });
        return true;

    } catch (error: any) {
        // Jika user membatalkan dialog (NotFoundError / cancelled)
        if (error.name === 'NotFoundError' || error.message?.includes('cancelled') || error.message?.includes('User cancelled')) {
            ubah({ status: 'idle', errorMessage: null });
            return false;
        }

        ubah({ status: 'disconnected', errorMessage: error.message || 'Gagal terhubung ke printer Bluetooth.' });
        if (!silentOnly) throw error;
        return false;
    }
};

// --- Pilih perangkat printer baru (Dialog Picker) ---
const selectNewDevice = async () => {
    disconnect();
    return await connect({ forceSelect: true });
};

// --- Sambung otomatis ke printer tersimpan (sekali jalan, tanpa dialog) ---
const sambungOtomatis = async () => {
    if (sambungan.sedangOtomatis || sambungan.characteristic) return;
    if (!isBluetoothSupported() || !getBluetooth().getDevices) return;

    const savedId = localStorage.getItem(STORAGE_ID_KEY);
    if (!savedId) return;

    sambungan.sedangOtomatis = true;
    try {
        const pairedDevices: any[] = await getBluetooth().getDevices();
        const device = pairedDevices.find((d: any) => d.id === savedId);
        if (!device || sambungan.characteristic) return;

        ubah({ status: 'connecting' });
        pasangPendengar(device);

        const server = await device.gatt?.connect();
        if (!server) {
            ubah({ status: 'idle' });
            return;
        }

        const characteristic = await setupCharacteristic(server);
        sambungan.device = device;
        sambungan.characteristic = characteristic;
        ubah({ deviceName: namaTersimpan(device), isConnected: true, status: 'connected', errorMessage: null });
    } catch {
        ubah({ status: 'idle' });
    } finally {
        sambungan.sedangOtomatis = false;
    }
};

/**
 * Kirim satu potong data. Tidak semua peramban Web BLE di iPhone
 * menyediakan writeValueWithoutResponse — pakai writeValue bila tidak ada.
 */
const tulisPotongan = async (characteristic: any, chunk: Uint8Array) => {
    if (characteristic.properties.writeWithoutResponse && typeof characteristic.writeValueWithoutResponse === 'function') {
        await characteristic.writeValueWithoutResponse(chunk);
    } else {
        await characteristic.writeValue(chunk);
    }
};

// --- Print ---
const print = async (data: Uint8Array): Promise<boolean> => {
    const characteristic = sambungan.characteristic;
    if (!characteristic) {
        throw new Error('Printer tidak terhubung. Sambungkan printer terlebih dahulu.');
    }

    console.log('[BT Printer] Mulai cetak, total bytes:', data.length);
    console.log('[BT Printer] Characteristic:', characteristic.uuid,
        'write:', characteristic.properties.write,
        'writeWithoutResponse:', characteristic.properties.writeWithoutResponse);

    // Chunk size kecil (20 bytes) lebih aman untuk printer BLE murah
    // Beberapa printer (KZ-58BT dll) tidak bisa menerima chunk besar
    const maxChunk = 20;
    let offset = 0;
    let chunkIndex = 0;

    while (offset < data.length) {
        const end = Math.min(offset + maxChunk, data.length);
        const chunk = data.slice(offset, end);

        try {
            await tulisPotongan(characteristic, chunk);
        } catch (err) {
            console.error(`[BT Printer] Gagal kirim chunk ${chunkIndex} (offset ${offset}):`, err);
            throw err;
        }

        offset = end;
        chunkIndex++;
        // Delay 50ms antar chunk — beberapa printer BLE butuh waktu proses
        await new Promise(resolve => setTimeout(resolve, 50));
    }

    console.log('[BT Printer] Selesai cetak,', chunkIndex, 'chunk(s) terkirim.');
    return true;
};

/** Sambungan bersama yang sama dengan yang dipakai hook — untuk uji. */
export const printerBluetooth = { connect, disconnect, selectNewDevice, print, keadaan: ambilKeadaan };

export const useBluetoothPrinter = () => {
    const k = useSyncExternalStore(langganan, ambilKeadaan, ambilKeadaanServer);
    // Diketahui sejak layar dibuka, bukan baru setelah tombol diketuk.
    const pesanTakDidukung = useSyncExternalStore(tanpaLangganan, ambilPesanTakDidukung, pesanTakDidukungServer);

    useEffect(() => {
        void sambungOtomatis();
    }, []);

    return {
        isConnected: k.isConnected,
        status: k.status,
        deviceName: k.deviceName,
        errorMessage: k.errorMessage,
        pesanTakDidukung,
        connect,
        disconnect,
        selectNewDevice,
        print,
    };
};
