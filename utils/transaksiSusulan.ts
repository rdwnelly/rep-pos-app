/**
 * Aturan Transaksi Susulan yang perlu diuji tanpa layar.
 */
import { parseWaktuToko } from '../utils';

/**
 * Tanggal & jam transaksi susulan: wajib, valid, dan TIDAK di masa depan.
 *
 * `max` pada <input type="datetime-local"> hanya membatasi kalender;
 * jam yang DIKETIK melewati batas itu tetap diterima peramban. Tanpa
 * pemeriksaan ini, salah ketik tahun/bulan menaruh penjualan di laporan
 * hari yang belum terjadi — dan tidak terlihat di laporan hari ini.
 *
 * Toleransi 1 menit: nilai bawaan input adalah "sekarang" yang dibulatkan
 * ke menit, dan jam perangkat bisa sedikit mendahului.
 */
export function periksaWaktuSusulan(nilai: string, sekarangMs: number = Date.now()): string | null {
  if (!nilai || !nilai.trim()) return 'Tanggal & Waktu Transaksi Susulan wajib dipilih!';
  const waktu = parseWaktuToko(nilai).getTime();
  if (Number.isNaN(waktu)) {
    return 'Tanggal & Waktu Transaksi Susulan tidak valid. Pilih ulang dari kalender.';
  }
  if (waktu > sekarangMs + 60_000) {
    return 'Tanggal & Waktu Transaksi Susulan tidak boleh di masa depan.\n\n'
      + 'Transaksi susulan mencatat penjualan yang SUDAH terjadi. Periksa kembali tanggal, bulan, tahun, dan jamnya.';
  }
  return null;
}

/**
 * Jumlah yang benar-benar disimpan: kolom jumlah yang dikosongkan (0)
 * disimpan sebagai 1, sama seperti subtotal di layar. Pemeriksaan stok
 * harus memakai angka yang sama dengan yang ditulis.
 */
export const qtyTersimpan = (qty: unknown): number => Number(qty) || 1;

/**
 * Subtotal, potongan, dan total transaksi susulan.
 *
 * Transaksi susulan MENGIRIM subtotal, jadi aturan server menuntut
 * `totalAmount == subtotal - discountAmount` persis
 * (hasConsistentDiscount di firestore.rules). Rumus ini dipakai layar
 * DAN uji emulator (tests/emulator-susulan.ts), supaya angka yang
 * ditampilkan sama dengan yang diterima server.
 *
 * Potongan tidak pernah negatif: potongan minus akan membuat total lebih
 * besar dari subtotal sementara discountAmount terkirim 0 — server
 * menolak seluruh transaksinya.
 */
export function hitungTotalSusulan(
  items: { finalPrice?: unknown; qty?: unknown }[],
  diskon: number,
  jenis: 'PERCENTAGE' | 'FIXED',
): { subtotal: number; potongan: number; total: number } {
  const subtotal = items.reduce((s, it) => s + (Number(it.finalPrice) || 0) * qtyTersimpan(it.qty), 0);
  const d = Math.max(0, Number(diskon) || 0);
  const potongan = jenis === 'PERCENTAGE'
    ? Math.round((subtotal * Math.min(d, 100)) / 100)
    : Math.min(d, subtotal);
  return { subtotal, potongan, total: Math.max(0, subtotal - potongan) };
}
