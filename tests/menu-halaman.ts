/**
 * Penjaga: setiap menu yang tampil punya halaman, dan pemisahan
 * "Riwayat & Utang" menjadi tiga halaman tidak menghilangkan tab apa pun.
 *
 * Cara menjalankan:  npm run test:menu
 *
 * Kenapa perlu: menu (components/navItems.ts) dan peta halaman
 * (app/(protected)/layout.tsx) ditulis di dua berkas. Menu yang tidak
 * punya pasangan di peta halaman tetap tampil, tapi saat diketuk hanya
 * muncul "Halaman tidak ditemukan" — tanpa galat build apa pun.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { navGroupsFor, navItemsFor } from '../components/navItems';
import { UserRole } from '../types';

let gagal = 0;
let lolos = 0;
const cek = (nama: string, hasil: unknown, harapan: unknown) => {
  const ok = JSON.stringify(hasil) === JSON.stringify(harapan);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(hasil)}\n      harapan: ${JSON.stringify(harapan)}`}`);
};

const layout = readFileSync(join(process.cwd(), 'app/(protected)/layout.tsx'), 'utf8');
const blokPeta = layout.slice(layout.indexOf('> = {', layout.indexOf('const pageMap')), layout.indexOf('export default function'));
const kunciPeta = new Set([...blokPeta.matchAll(/^\s{2}(?:"([^"]+)"|([a-z_]+)):\s*\{/gm)].map((m) => m[1] || m[2]));

/** Ambil `tabs: [...]` milik satu entri peta halaman. */
const tabHalaman = (id: string): string[] | null => {
  const m = blokPeta.match(new RegExp(`\\n\\s{2}${id}:\\s*\\{([\\s\\S]*?)\\n\\s{2}\\}`));
  const t = m?.[1].match(/tabs:\s*\[([^\]]*)\]/);
  return t ? [...t[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : null;
};

console.log('\nSetiap menu punya halaman\n');
for (const peran of Object.values(UserRole)) {
  const hilang = navItemsFor(peran as UserRole).map((i) => i.id).filter((id) => !kunciPeta.has(id));
  cek(`${peran}: semua menu terdaftar di pageMap`, hilang, []);
}

console.log('\nRiwayat & Utang dipisah jadi tiga halaman\n');
cek('Riwayat Transaksi hanya tab riwayat', tabHalaman('transactions'), ['history']);
cek('Piutang Pelanggan hanya tab piutang', tabHalaman('piutang_pelanggan'), ['debt_customer']);
cek('Keuangan memuat Arus Kas, Laba Rugi, Kas Manual', tabHalaman('finance'), ['cashflow', 'profit_loss', 'manual_cash_report']);

const kasir = navItemsFor(UserRole.CASHIER).map((i) => i.id);
cek('kasir tetap bisa membuka ketiganya + riwayat pelanggan',
  ['transactions', 'piutang_pelanggan', 'customer_history', 'finance'].every((id) => kasir.includes(id)), true);
const gudang = navItemsFor(UserRole.WAREHOUSE).map((i) => i.id);
cek('gudang tetap tidak melihat menu keuangan',
  ['transactions', 'piutang_pelanggan', 'customer_history', 'finance'].some((id) => gudang.includes(id)), false);

const label = Object.fromEntries(navItemsFor(UserRole.OWNER).map((i) => [i.id, i.label]));
cek('label menu sesuai permintaan', [label.transactions, label.piutang_pelanggan, label.customer_history],
  ['Riwayat Transaksi', 'Piutang Pelanggan', 'Riwayat Transaksi Pelanggan']);

console.log('\nPengelompokan sidebar tidak mengubah hak akses\n');
// Daftar ini ditulis ulang dari aturan LAMA (sebelum menu dikelompokkan),
// bukan diturunkan dari navItems.ts — supaya perubahan akses tidak lolos diam-diam.
const UMUM = ['dashboard', 'pos', 'berita-acara', 'products', 'transactions', 'piutang_pelanggan',
  'customer_history', 'finance', 'monthly_report', 'travel_commission', 'visitor_data',
  'real_stock_check', 'sold_items'];
const ADMIN = ['transfer_history', 'barcode'];
const AKHIR = ['settings', 'about'];
const aksesLama: Record<string, string[]> = {
  [UserRole.WAREHOUSE]: ['pos', 'visitor_data', 'products', 'real_stock_check', ...AKHIR],
  [UserRole.CASHIER]: [...UMUM, 'backdate_entry', ...AKHIR],
  [UserRole.ADMIN]: [...UMUM, ...ADMIN, 'backdate_entry', ...AKHIR],
  [UserRole.OWNER]: [...UMUM, ...ADMIN, 'backdate_entry', ...AKHIR],
  [UserRole.SUPERADMIN]: [...UMUM, ...ADMIN, ...AKHIR],
};
const urut = (a: string[]) => [...a].sort();
for (const [peran, harapan] of Object.entries(aksesLama)) {
  cek(`${peran}: menu yang terlihat sama seperti sebelumnya`,
    urut(navItemsFor(peran as UserRole).map((i) => i.id)), urut(harapan));
}

const grupOwner = navGroupsFor(UserRole.OWNER);
cek('urutan kelompok: harian → transaksi → stok → laporan → sistem',
  grupOwner.map((g) => g.id), ['harian', 'transaksi', 'stok', 'laporan', 'sistem']);
cek('Kasir (POS) paling atas, Tentang Aplikasi paling bawah',
  [navItemsFor(UserRole.OWNER)[0].id, navItemsFor(UserRole.OWNER).at(-1)?.id], ['pos', 'about']);
cek('gudang tidak melihat judul kelompok yang kosong',
  navGroupsFor(UserRole.WAREHOUSE).map((g) => g.id), ['harian', 'stok', 'sistem']);
const semuaId = navItemsFor(UserRole.OWNER).map((i) => i.id);
cek('tidak ada menu ganda', new Set(semuaId).size, semuaId.length);

cek('setiap menu punya keterangan untuk halaman Tentang Aplikasi',
  semuaId.filter((id) => !(navItemsFor(UserRole.OWNER).find((i) => i.id === id)?.keterangan || '').trim()), []);

cek('halaman dirender dengan key agar state tab tidak terbawa antar-menu',
  /<PageComponent key=\{activePage\}/.test(layout), true);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
