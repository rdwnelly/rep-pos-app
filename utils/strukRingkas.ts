/**
 * Bagian struk yang dipakai bersama struk browser (utils/printHelpers.ts)
 * dan struk printer Bluetooth (utils/escposEncoder.ts), supaya keduanya
 * mencetak hal yang sama. Diuji di tests/struk-ringkas.ts.
 */
import type { Transaction } from '../types';
import { bagianWaktuToko, parseWaktuToko } from '../utils';

const dua = (n: number) => String(n).padStart(2, '0');

/**
 * Tanggal & jam struk yang ringkas: "04/12/2026 10:30 WIT".
 *
 * Dulu struk browser memakai "Jumat, 4 Desember 2026 pukul 10.30" yang
 * turun dua baris di kertas 58 mm, sementara struk Bluetooth memakai
 * format lain lagi. Selalu jam toko (WIT), di perangkat mana pun.
 */
export const waktuStruk = (nilai: unknown): string => {
  if (nilai === null || nilai === undefined || nilai === '') return '-';
  if (Number.isNaN(parseWaktuToko(nilai).getTime())) return '-';
  const w = bagianWaktuToko(nilai);
  return `${dua(w.tanggal)}/${dua(w.bulan + 1)}/${w.tahun} ${dua(w.jam)}:${dua(w.menit)} WIT`;
};

const angka = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export interface DiskonStruk {
  /** Jumlah barang sebelum diskon. */
  subtotal: number;
  /** Nominal diskon (0 bila tidak ada). */
  jumlah: number;
  /** "Diskon (10%)" untuk diskon persen yang masih cocok, selain itu "Diskon". */
  label: string;
}

/**
 * Diskon yang dicetak di struk.
 *
 * - `discountAmount` adalah sumber utama (disimpan Kasir & Transaksi Susulan).
 * - Data lama yang hanya menyimpan `discount` + `discountType` dihitung
 *   ulang — tapi HANYA bila hasilnya cocok dengan total yang tersimpan,
 *   supaya struk tidak pernah mencetak diskon yang tidak pernah diberikan.
 * - Persen hanya ditulis bila nominalnya memang persen dari subtotal.
 *   Setelah Tambah Pesanan, diskon persen tetap bernominal lama (lihat
 *   utils/tambahanPesanan.ts), jadi "10%" di situ akan menyesatkan.
 */
export const diskonStruk = (tx: Pick<Transaction, 'items' | 'totalAmount' | 'discountAmount' | 'discount' | 'discountType'>): DiskonStruk => {
  const total = angka(tx.totalAmount);
  const nilaiBarang = (tx.items || []).reduce((s, i) => s + angka(i.finalPrice) * angka(i.qty), 0);

  let jumlah = Math.max(0, angka(tx.discountAmount));
  if (jumlah === 0 && angka(tx.discount) > 0) {
    const d = angka(tx.discount);
    const turunan = tx.discountType === 'PERCENTAGE'
      ? Math.round((nilaiBarang * Math.min(d, 100)) / 100)
      : Math.min(d, nilaiBarang);
    if (turunan > 0 && Math.abs(nilaiBarang - turunan - total) <= 1) jumlah = turunan;
  }

  // Sama dengan rumus lama (dan utils/labaRugi.ts): total tersimpan selalu
  // setelah diskon, jadi subtotal = total + diskon.
  const subtotal = total + jumlah;

  let label = 'Diskon';
  const persen = angka(tx.discount);
  if (jumlah > 0 && tx.discountType === 'PERCENTAGE' && persen > 0 && persen <= 100
      && Math.abs(Math.round((subtotal * persen) / 100) - jumlah) <= 1) {
    label = `Diskon (${Number.isInteger(persen) ? persen : persen.toFixed(1).replace('.', ',')}%)`;
  }
  return { subtotal, jumlah, label };
};
