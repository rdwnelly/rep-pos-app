/**
 * Pengaturan printer PER PERANGKAT.
 *
 * Masalah sebelumnya: jenis kertas (58 mm / 80 mm / A4), sakelar printer
 * Bluetooth, dan laci kasir disimpan di dokumen store_settings — satu
 * untuk SEMUA perangkat. Mengubah laptop kantor ke A4 membuat HP kasir
 * di cafe ikut mencetak struk A4, dan sebaliknya.
 *
 * Sekarang ketiganya disimpan di perangkat masing-masing (localStorage).
 * Nilai di store_settings tetap ada dan menjadi BAWAAN TOKO: dipakai
 * perangkat yang belum pernah diatur, termasuk semua perangkat lama —
 * jadi tidak ada perangkat yang berubah perilakunya hanya karena
 * pembaruan ini.
 *
 * Satu pintu: StorageService.getStoreSettings() menimpakan pengaturan
 * perangkat, sehingga Kasir, Riwayat, Transaksi Susulan, Tambah Pesanan,
 * dan layar cetak lain ikut tanpa diubah satu per satu.
 */
import type { PrinterType, StoreSettings } from '../types';

export const KUNCI_PRINTER_PERANGKAT = 'rep_printer_perangkat_v1';

export const KOLOM_PERANGKAT = ['printerType', 'useBluetoothPrinter', 'openCashDrawer'] as const;
type KolomPerangkat = (typeof KOLOM_PERANGKAT)[number];

export interface PrinterPerangkat {
  printerType: PrinterType;
  useBluetoothPrinter: boolean;
  openCashDrawer: boolean;
  /** Kapan terakhir diatur di perangkat ini (ISO). */
  diaturPada: string;
}

const JENIS_SAH: PrinterType[] = ['58mm', '80mm', 'A4'];

type Penyimpan = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const penyimpanBawaan = (): Penyimpan | null => {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null; // mis. mode privat yang memblokir localStorage
  }
};

/** Pengaturan printer perangkat ini, atau null bila belum pernah diatur (atau rusak). */
export const bacaPrinterPerangkat = (penyimpan: Penyimpan | null = penyimpanBawaan()): PrinterPerangkat | null => {
  try {
    const raw = penyimpan?.getItem(KUNCI_PRINTER_PERANGKAT);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || !JENIS_SAH.includes(v.printerType)) return null;
    return {
      printerType: v.printerType,
      useBluetoothPrinter: v.useBluetoothPrinter === true,
      // Laci kasir dibuka lewat perintah ke printer Bluetooth; tanpa
      // Bluetooth sakelar ini tidak bermakna.
      openCashDrawer: v.useBluetoothPrinter === true && v.openCashDrawer === true,
      diaturPada: typeof v.diaturPada === 'string' ? v.diaturPada : '',
    };
  } catch {
    return null;
  }
};

export const simpanPrinterPerangkat = (
  p: Omit<PrinterPerangkat, 'diaturPada'>,
  penyimpan: Penyimpan | null = penyimpanBawaan(),
  sekarang: Date = new Date(),
): PrinterPerangkat => {
  const nilai: PrinterPerangkat = {
    printerType: JENIS_SAH.includes(p.printerType) ? p.printerType : '58mm',
    useBluetoothPrinter: !!p.useBluetoothPrinter,
    openCashDrawer: !!p.useBluetoothPrinter && !!p.openCashDrawer,
    diaturPada: sekarang.toISOString(),
  };
  if (!penyimpan) throw new Error('Peramban ini tidak mengizinkan penyimpanan lokal, jadi pengaturan printer tidak bisa diingat.');
  penyimpan.setItem(KUNCI_PRINTER_PERANGKAT, JSON.stringify(nilai));
  return nilai;
};

export const hapusPrinterPerangkat = (penyimpan: Penyimpan | null = penyimpanBawaan()) => {
  penyimpan?.removeItem(KUNCI_PRINTER_PERANGKAT);
};

/** Pengaturan printer bawaan toko (dari store_settings), dengan nilai aman bila kosong. */
export const printerBawaanToko = (s: Partial<StoreSettings>): Omit<PrinterPerangkat, 'diaturPada'> => ({
  printerType: JENIS_SAH.includes(s.printerType as PrinterType) ? (s.printerType as PrinterType) : '58mm',
  useBluetoothPrinter: s.useBluetoothPrinter === true,
  openCashDrawer: s.useBluetoothPrinter === true && s.openCashDrawer === true,
});

/** Pengaturan toko dengan pengaturan printer perangkat ini ditimpakan. */
export const terapkanPrinterPerangkat = <T extends Partial<StoreSettings>>(
  s: T,
  perangkat: PrinterPerangkat | null = bacaPrinterPerangkat(),
): T => {
  if (!perangkat) return s;
  return {
    ...s,
    printerType: perangkat.printerType,
    useBluetoothPrinter: perangkat.useBluetoothPrinter,
    openCashDrawer: perangkat.openCashDrawer,
  };
};

/**
 * Pengaturan toko TANPA kolom printer — yang dikirim ke server saat
 * Profil Toko disimpan. Tanpa ini, menyimpan profil dari laptop A4 akan
 * menimpa bawaan toko dengan A4 untuk semua perangkat baru.
 */
export const tanpaKolomPerangkat = <T extends Partial<StoreSettings>>(s: T): Omit<T, KolomPerangkat> => {
  const salinan = { ...s };
  for (const k of KOLOM_PERANGKAT) delete (salinan as Partial<StoreSettings>)[k];
  return salinan;
};
