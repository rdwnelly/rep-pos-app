/**
 * Kroscek Laba Kotor dan Laba Bersih Netto — HANYA MEMBACA.
 *
 * Menghitung satu periode tutup buku dengan rumus LAMA dan rumus BARU
 * berdampingan, lalu memecah selisihnya per penyebab. Rumus baru diambil
 * dari utils/labaRugi.ts — modul yang sama persis dengan yang dipakai
 * layar Laporan Bulanan — jadi angkanya harus sama dengan yang tampil di
 * aplikasi setelah versi baru di-deploy.
 *
 * Pemakaian:
 *   export GOOGLE_APPLICATION_CREDENTIALS=~/rep-secrets/sa.json
 *   npx tsx scripts/kroscek-laba.ts                   # periode tutup buku berjalan
 *   npx tsx scripts/kroscek-laba.ts --periode 2026-11 # tutup buku Nov: 18 Okt – 17 Nov
 *   npx tsx scripts/kroscek-laba.ts --periode 2026-11 --kalender   # 1 – 30 Nov
 *
 * Kuota: hanya dokumen dalam periode yang dibaca (transaksi, arus kas,
 * penyesuaian opname), ditambah produk yang diopname. Jumlahnya dicetak.
 */
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'node:fs';
import {
  hitungMetrikPenjualan, ringkasArusKas, hitungLabaRugi,
} from '../utils/labaRugi';
import { bagianWaktuToko, waktuToko, waktuMs, hariToko, dayWindow } from '../utils';
import { CashFlowType, TransactionType } from '../types';
import type { CashFlow, StockAdjustment, Transaction } from '../types';

const argNilai = (nama: string): string | undefined => {
  const i = process.argv.indexOf(nama);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const KELUARAN_JSON = process.argv.includes('--json');
const KALENDER = process.argv.includes('--kalender');

// ── Kredensial ──────────────────────────────────────────────────────
const keEmulator = !!process.env.FIRESTORE_EMULATOR_HOST;
const inline = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!keEmulator && !inline && !keyPath) {
  console.error('Kredensial belum diset.\n  export GOOGLE_APPLICATION_CREDENTIALS=/path/di/luar/repo/sa.json');
  process.exit(1);
}
initializeApp(
  keEmulator && !inline && !keyPath
    ? { projectId: process.env.GCLOUD_PROJECT || 'demo-kroscek' }
    : { credential: cert(inline ? JSON.parse(inline) : JSON.parse(readFileSync(keyPath as string, 'utf8'))) },
);
const db = getFirestore();

// ── Periode (WIT), sama seperti Laporan Bulanan ─────────────────────
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const kini = bagianWaktuToko();
let tahun: number, bulan: number;
const argPeriode = argNilai('--periode');
if (argPeriode) {
  const m = argPeriode.match(/^(\d{4})-(\d{2})$/);
  if (!m) { console.error('Format --periode: YYYY-MM, misalnya 2026-11'); process.exit(1); }
  tahun = Number(m[1]); bulan = Number(m[2]) - 1;
} else if (KALENDER) {
  tahun = kini.tahun; bulan = kini.bulan;
} else {
  // Tutup buku: tanggal 18 ke atas sudah masuk periode bulan berikutnya.
  bulan = kini.tanggal >= 18 ? (kini.bulan + 1) % 12 : kini.bulan;
  tahun = kini.tanggal >= 18 && kini.bulan === 11 ? kini.tahun + 1 : kini.tahun;
}
const awal = KALENDER ? waktuToko(tahun, bulan, 1) : waktuToko(bulan === 0 ? tahun - 1 : tahun, (bulan + 11) % 12, 18);
const akhir = KALENDER
  ? waktuToko(tahun, bulan + 1, 0, 23, 59, 59, 999)
  : waktuToko(tahun, bulan, 17, 23, 59, 59, 999);
const dariHari = hariToko(awal);
const sampaiHari = hariToko(akhir);
const judul = `${KALENDER ? 'Kalender' : 'Tutup Buku'} ${BULAN[bulan]} ${tahun} (${dariHari} s/d ${sampaiHari}, WIT)`;

let baca = 0;
const ambilRentang = async <T>(koleksi: string): Promise<T[]> => {
  // Bantalan ±1 hari untuk tanggal berformat ISO lama; dipotong tepat di bawah.
  const snap = await db.collection(koleksi)
    .where('date', '>=', dayWindow(dariHari).dari)
    .where('date', '<=', `${dayWindow(sampaiHari).sampai}T23:59:59.999Z`)
    .get();
  baca += Math.max(1, snap.size);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as T)
    .filter((x: any) => { const t = waktuMs(x.date); return t >= awal.getTime() && t <= akhir.getTime(); });
};

const transaksi = await ambilRentang<Transaction>('transactions');
const arusKas = await ambilRentang<CashFlow>('cashflow');
const opname = await ambilRentang<StockAdjustment>('stock_adjustments');

// HPP opname dinilai dengan HPP produk saat ini — sama seperti layar.
const idProduk = [...new Set(opname.map((a) => a.productId).filter(Boolean))];
const hppProduk = new Map<string, number>();
if (idProduk.length) {
  const snaps = await db.getAll(...idProduk.map((id) => db.doc(`products/${id}`)));
  baca += snaps.length;
  snaps.forEach((s) => hppProduk.set(s.id, Number(s.get('hpp')) || 0));
}
let selisihOpname = 0;
opname.forEach((a) => {
  const nilai = (Number(a.qty) || 0) * (hppProduk.get(a.productId) ?? (Number((a as any).hpp) || 0));
  selisihOpname += a.type === 'DECREASE' ? nilai : -nilai;
});

// ── Rumus BARU (sama dengan layar) ──────────────────────────────────
const pj = hitungMetrikPenjualan(transaksi);
const kas = ringkasArusKas(arusKas);
const baru = hitungLabaRugi(pj, selisihOpname, kas);

// ── Rumus LAMA, ditiru apa adanya untuk perbandingan ────────────────
const jual = transaksi.filter((t) => t.type !== TransactionType.RETURN);
const kotorLama = jual.reduce((s, t) => s + (Number((t as any).subtotal) || Number(t.totalAmount) || 0), 0);
const diskonLama = jual.reduce((s, t) => s + (Number(t.discountAmount) || 0), 0);
const bersihLama = kotorLama - pj.returnsAmount - diskonLama;
const hppLama = jual.reduce((s, t) => s + (t.items || []).reduce((a, i) => a + (Number(i.hpp) || 0) * (Number(i.qty) || 0), 0), 0);
const labaKotorLama = bersihLama - (hppLama + selisihOpname);
const keluar = arusKas.filter((c) => c.type === CashFlowType.OUT);
const bebanLama = keluar.reduce((s, c) => s + (Number(c.amount) || 0), 0);
const dividen = keluar.filter((c) => c.category === 'Dividen').reduce((s, c) => s + (Number(c.amount) || 0), 0);
const lainLama = arusKas
  .filter((c) => c.type === CashFlowType.IN && !c.referenceId && c.category !== 'Pelunasan Piutang')
  .reduce((s, c) => s + (Number(c.amount) || 0), 0);
const labaBersihLama = labaKotorLama - bebanLama + lainLama - dividen;

// ── Penyebab selisih ────────────────────────────────────────────────
const kasirBerdiskon = jual.filter((t) => !(Number((t as any).subtotal) > 0) && Number(t.discountAmount) > 0);
const penyebab = {
  diskonGanda: kasirBerdiskon.reduce((s, t) => s + (Number(t.discountAmount) || 0), 0),
  transaksiDiskonGanda: kasirBerdiskon.length,
  hppRetur: pj.hppRetur,
  jumlahRetur: transaksi.length - jual.length,
  bukanBeban: kas.bukanBeban,
  modal: kas.modalMasuk,
  dividenGanda: dividen,
};

// ── Mutu data: HPP kosong membuat laba kotor terlalu tinggi ─────────
let itemTanpaHpp = 0, omzetTanpaHpp = 0, itemRugi = 0;
jual.forEach((t) => (t.items || []).forEach((i) => {
  const harga = Number(i.finalPrice ?? i.price) || 0;
  if (!(Number(i.hpp) > 0)) { itemTanpaHpp += 1; omzetTanpaHpp += harga * (Number(i.qty) || 0); }
  else if (Number(i.hpp) > harga && harga > 0) itemRugi += 1;
}));

if (KELUARAN_JSON) {
  console.log(JSON.stringify({
    judul, baca,
    lama: { netSales: bersihLama, hpp: hppLama, labaKotor: labaKotorLama, beban: bebanLama, lain: lainLama, labaBersih: labaBersihLama },
    baru: { netSales: baru.netSales, hpp: pj.totalHppCost, labaKotor: baru.grossProfit, beban: baru.bebanOperasional, lain: baru.pendapatanLain, labaBersih: baru.netProfit },
    penyebab, mutu: { itemTanpaHpp, omzetTanpaHpp, itemRugi },
  }));
  process.exit(0);
}

const rp = (n: number) => (n < 0 ? '-Rp ' : 'Rp ') + Math.round(Math.abs(n)).toLocaleString('id-ID');
const baris = (label: string, lama: number, baruN: number, tebal = false) => {
  const sel = baruN - lama;
  const teks = `${label.padEnd(26)}${rp(lama).padStart(18)}${rp(baruN).padStart(18)}${(sel === 0 ? '—' : (sel > 0 ? '+' : '') + rp(sel)).padStart(18)}`;
  console.log(tebal ? `${teks}` : teks);
};

console.log(`KROSCEK LABA — ${judul}`);
console.log('Hanya membaca, tidak ada yang diubah.\n');
console.log(`Transaksi: ${transaksi.length} (retur ${penyebab.jumlahRetur}) · Arus kas: ${arusKas.length} · Opname: ${opname.length}\n`);
console.log(`${''.padEnd(26)}${'Rumus lama'.padStart(18)}${'Rumus baru'.padStart(18)}${'Selisih'.padStart(18)}`);
console.log('─'.repeat(80));
baris('Penjualan kotor', kotorLama, pj.grossSales);
baris('Diskon', diskonLama, pj.discountAmount);
baris('Retur', pj.returnsAmount, pj.returnsAmount);
baris('Penjualan bersih', bersihLama, baru.netSales);
baris('HPP', hppLama, pj.totalHppCost);
baris('Selisih opname', selisihOpname, selisihOpname);
baris('LABA KOTOR', labaKotorLama, baru.grossProfit, true);
baris('Beban operasional', bebanLama, baru.bebanOperasional);
baris('Pendapatan lain', lainLama, baru.pendapatanLain);
if (dividen) baris('Dividen (dikurangi lagi)', dividen, 0);
console.log('─'.repeat(80));
baris('LABA BERSIH NETTO', labaBersihLama, baru.netProfit, true);

console.log('\nPenyebab selisih:');
const butir = [
  penyebab.diskonGanda && `  • Diskon terpotong dua kali (${penyebab.transaksiDiskonGanda} transaksi Kasir): ${rp(penyebab.diskonGanda)}`,
  penyebab.hppRetur && `  • HPP barang retur tidak dikembalikan (${penyebab.jumlahRetur} retur): ${rp(penyebab.hppRetur)}`,
  penyebab.bukanBeban.RETUR_PENJUALAN && `  • Refund retur dihitung beban (padahal sudah mengurangi penjualan): ${rp(penyebab.bukanBeban.RETUR_PENJUALAN)}`,
  penyebab.bukanBeban.PEMBAYARAN_SUPPLIER && `  • Pembayaran supplier dihitung beban (biayanya sudah lewat HPP): ${rp(penyebab.bukanBeban.PEMBAYARAN_SUPPLIER)}`,
  penyebab.bukanBeban.PENGAMBILAN_PEMILIK && `  • Prive / dividen dihitung beban: ${rp(penyebab.bukanBeban.PENGAMBILAN_PEMILIK)}`,
  penyebab.modal && `  • Modal / pinjaman masuk dihitung pendapatan: ${rp(penyebab.modal)}`,
  penyebab.dividenGanda && `  • Dividen dikurangkan dua kali: ${rp(penyebab.dividenGanda)}`,
].filter(Boolean);
console.log(butir.length ? butir.join('\n') : '  (tidak ada — rumus lama dan baru sama untuk periode ini)');

console.log('\nMutu data (memengaruhi kedua rumus):');
console.log(itemTanpaHpp
  ? `  • ${itemTanpaHpp} baris barang terjual TANPA HPP (omzet ${rp(omzetTanpaHpp)}) — biayanya dianggap nol,\n    sehingga laba kotor terlalu tinggi. Isi HPP produknya di menu Produk.`
  : '  • Semua barang terjual punya HPP.');
if (itemRugi) console.log(`  • ${itemRugi} baris barang terjual di BAWAH HPP — periksa harga atau HPP-nya.`);
console.log(`\nKuota terpakai: ± ${baca.toLocaleString('id-ID')} baca.`);
