/**
 * Mengapa printer Bluetooth tidak bisa dipakai di peramban ini, dalam
 * bahasa yang bisa langsung ditindaklanjuti kasir.
 *
 * Safari DAN Chrome di iPhone/iPad sama-sama tidak punya Web Bluetooth:
 * Apple mewajibkan semua peramban iOS memakai mesin Safari (WebKit), dan
 * WebKit tidak menyediakannya. Jadi saran "pakai Chrome" keliru di
 * iPhone — yang bisa hanyalah peramban khusus Web BLE seperti Bluefy,
 * yang menambahkan Bluetooth sendiri.
 */
export interface InfoPeramban {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  isSecureContext?: boolean;
}

/** iPhone/iPad — termasuk iPad yang mengaku Mac (iPadOS 13 ke atas). */
export const perangkatIos = (p: InfoPeramban): boolean =>
  /iPhone|iPad|iPod/.test(p.userAgent) || (p.platform === 'MacIntel' && (p.maxTouchPoints ?? 0) > 1);

export const PESAN_BT_IOS =
  'iPhone/iPad: Safari dan Chrome tidak bisa memakai printer Bluetooth — Apple tidak mengizinkan situs web '
  + 'memakai Bluetooth. Buka aplikasi kasir ini lewat peramban "Bluefy – Web BLE Browser" (gratis di App Store), '
  + 'masuk, lalu sambungkan printer dari Pengaturan.';

export const PESAN_BT_TIDAK_AMAN =
  'Printer Bluetooth hanya bisa disambungkan lewat alamat HTTPS. Buka aplikasi ini lewat alamat https://.';

export const PESAN_BT_PERAMBAN =
  'Peramban ini tidak mendukung printer Bluetooth. Gunakan Chrome atau Edge di HP Android atau laptop.';

export function pesanBluetoothTakDidukung(p: InfoPeramban): string {
  if (perangkatIos(p)) return PESAN_BT_IOS;
  if (p.isSecureContext === false) return PESAN_BT_TIDAK_AMAN;
  return PESAN_BT_PERAMBAN;
}

/** Info peramban saat ini; null di server (tidak ada navigator). */
export function infoPerambanIni(): InfoPeramban | null {
  if (typeof navigator === 'undefined') return null;
  return {
    userAgent: navigator.userAgent || '',
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : undefined,
  };
}
