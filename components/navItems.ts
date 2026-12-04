import {
  LayoutDashboard, ShoppingCart, Package, Receipt, Settings,
  Barcode, ShoppingBag, UserCheck, ArrowRightLeft, ClipboardCheck,
  Info, FileText, UsersRound, Building2, BadgePercent, FileClock, HandCoins, Wallet,
  type LucideIcon,
} from 'lucide-react';
import { UserRole } from '../types';

export interface NavItem {
  id: string;
  label: string;
  /** Label pendek untuk bilah navigasi bawah di HP (maks ~9 huruf). */
  short?: string;
  icon: LucideIcon;
  /** Satu kalimat fungsi menu, ditampilkan di halaman Tentang Aplikasi. */
  keterangan: string;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

type Aturan = (peran: UserRole) => boolean;

const ADMIN_KE_ATAS: Aturan = (p) =>
  p === UserRole.OWNER || p === UserRole.SUPERADMIN || p === UserRole.ADMIN;

/**
 * Selain Kasir (POS) dan Data Pengunjung, role GUDANG hanya bisa akses
 * Produk dan Pengecekan Stok (plus Pengaturan & Tentang). Kasir dan Data
 * Pengunjung terbuka untuk SEMUA peran karena dipakai bergantian oleh
 * siapa pun yang sedang berjaga di depan. Aturan Firestore tetap yang
 * menentukan apa yang boleh disimpan (lihat firestore.rules).
 */
const BUKAN_GUDANG: Aturan = (p) => p !== UserRole.WAREHOUSE;

type Butir = NavItem & { untuk?: Aturan };

/**
 * Satu-satunya daftar menu aplikasi, dikelompokkan menurut fungsi.
 *
 * Sidebar (desktop dan laci menu HP) dan bilah navigasi bawah membacanya
 * dari sini, jadi tidak ada salinan kedua yang bisa melenceng dari
 * `pageMap` di app/(protected)/layout.tsx — tests/menu-halaman.ts
 * memastikan setiap menu punya halaman.
 *
 * Urutan kelompok mengikuti seberapa sering dibuka: pekerjaan harian di
 * depan kasir paling atas, laporan dan alat admin di tengah, pengaturan
 * paling bawah. Di dalam kelompok pun sama: yang paling sering di atas.
 */
const KELOMPOK: { id: string; label: string; items: Butir[] }[] = [
  {
    id: 'harian',
    label: 'Operasional Harian',
    items: [
      { id: 'pos', label: 'Kasir (POS)', short: 'Kasir', icon: ShoppingCart, keterangan: 'Mencatat penjualan, menerima pembayaran tunai/transfer/QRIS/BON, dan mencetak struk.' },
      { id: 'visitor_data', label: 'Data Pengunjung', short: 'Tamu', icon: UsersRound, keterangan: 'Mencatat jumlah pengunjung dari Tiket Masuk dan Tarif Masuk.' },
      { id: 'berita-acara', label: 'Berita Acara', short: 'Setoran', icon: FileText, keterangan: 'Rekap setoran harian dan tutup buku untuk ditandatangani.', untuk: BUKAN_GUDANG },
      // Transaksi Susulan: kasir juga bisa, superadmin tidak perlu.
      { id: 'backdate_entry', label: 'Transaksi Susulan', short: 'Susulan', icon: FileClock, keterangan: 'Memasukkan transaksi yang terlewat dicatat pada tanggal sebelumnya.',
        untuk: (p) => p !== UserRole.WAREHOUSE && p !== UserRole.SUPERADMIN },
    ],
  },
  {
    id: 'transaksi',
    label: 'Transaksi & Pelanggan',
    items: [
      { id: 'transactions', label: 'Riwayat Transaksi', short: 'Riwayat', icon: Receipt, keterangan: 'Daftar semua transaksi: detail, cetak ulang struk, tambah pesanan, retur, dan hapus.', untuk: BUKAN_GUDANG },
      { id: 'piutang_pelanggan', label: 'Piutang Pelanggan', short: 'Piutang', icon: HandCoins, keterangan: 'Daftar BON yang belum lunas beserta pelunasan dan cicilannya.', untuk: BUKAN_GUDANG },
      { id: 'customer_history', label: 'Riwayat Transaksi Pelanggan', short: 'Pelanggan', icon: UserCheck, keterangan: 'Riwayat belanja per pelanggan.', untuk: BUKAN_GUDANG },
    ],
  },
  {
    id: 'stok',
    label: 'Produk & Stok',
    items: [
      { id: 'products', label: 'Produk', short: 'Produk', icon: Package, keterangan: 'Mengelola produk, harga, HPP, kategori, dan stok.' },
      { id: 'real_stock_check', label: 'Pengecekan Stok', short: 'Cek Stok', icon: ClipboardCheck, keterangan: 'Mencocokkan stok fisik dengan stok di sistem (stock opname).' },
      { id: 'sold_items', label: 'Barang Terjual', short: 'Terjual', icon: ShoppingBag, keterangan: 'Rekap barang yang terjual per periode.', untuk: BUKAN_GUDANG },
      { id: 'barcode', label: 'Cetak Barcode', short: 'Barcode', icon: Barcode, keterangan: 'Mencetak label harga dan barcode produk untuk printer label atau stiker A4.', untuk: ADMIN_KE_ATAS },
    ],
  },
  {
    id: 'laporan',
    label: 'Keuangan & Laporan',
    items: [
      { id: 'dashboard', label: 'Dashboard', short: 'Dasbor', icon: LayoutDashboard, keterangan: 'Ringkasan penjualan, laba, dan grafik per periode.', untuk: BUKAN_GUDANG },
      { id: 'finance', label: 'Keuangan', short: 'Kas', icon: Wallet, keterangan: 'Arus kas, laba rugi, dan kas manual.', untuk: BUKAN_GUDANG },
      { id: 'monthly_report', label: 'Laporan Bulanan', short: 'Laporan', icon: Building2, keterangan: 'Laporan keuangan bulanan dan berita acara rekapitulasi.', untuk: BUKAN_GUDANG },
      { id: 'travel_commission', label: 'Komisi Agen', short: 'Komisi', icon: BadgePercent, keterangan: 'Mencatat dan membayar komisi agen perjalanan.', untuk: BUKAN_GUDANG },
      { id: 'transfer_history', label: 'Riwayat Transfer', short: 'Transfer', icon: ArrowRightLeft, keterangan: 'Riwayat pembayaran lewat bank dan e-wallet beserta buktinya.', untuk: ADMIN_KE_ATAS },
    ],
  },
  {
    id: 'sistem',
    label: 'Sistem',
    items: [
      { id: 'settings', label: 'Pengaturan', short: 'Setelan', icon: Settings, keterangan: 'Data toko, rekening bank, printer, dan akun pengguna.' },
      { id: 'about', label: 'Tentang Aplikasi', short: 'Tentang', icon: Info, keterangan: 'Informasi aplikasi dan yayasan.' },
    ],
  },
];

/**
 * Urutan prioritas untuk bilah navigasi bawah di HP. Yang pertama
 * tersedia bagi peran tersebut dipakai, maksimal empat; sisanya masuk
 * tombol "Menu". Diurutkan menurut yang paling sering disentuh karyawan
 * saat berjaga, bukan menurut urutan sidebar.
 */
const PRIORITAS_BAWAH = ['pos', 'berita-acara', 'visitor_data', 'products', 'transactions', 'dashboard', 'real_stock_check'];

/** Menu sesuai peran, per kelompok. Kelompok yang kosong tidak ikut. */
export const navGroupsFor = (userRole: UserRole): NavGroup[] =>
  KELOMPOK
    .map((k) => ({
      id: k.id,
      label: k.label,
      items: k.items
        .filter((b) => !b.untuk || b.untuk(userRole))
        .map(({ untuk: _untuk, ...item }) => item),
    }))
    .filter((k) => k.items.length > 0);

/** Daftar menu sesuai peran, datar (urutan sama dengan sidebar). */
export const navItemsFor = (userRole: UserRole): NavItem[] =>
  navGroupsFor(userRole).flatMap((k) => k.items);

/** Empat tujuan utama untuk bilah bawah di HP. */
export const bottomNavItemsFor = (userRole: UserRole): NavItem[] => {
  const tersedia = navItemsFor(userRole);
  const pilihan: NavItem[] = [];
  for (const id of PRIORITAS_BAWAH) {
    const found = tersedia.find((i) => i.id === id);
    if (found) pilihan.push(found);
    if (pilihan.length === 4) break;
  }
  return pilihan;
};
