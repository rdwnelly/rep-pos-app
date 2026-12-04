import { CashFlowType, PaymentStatus, TransactionType } from '../types';
import type { CashFlow, Transaction } from '../types';

/**
 * Rumus laba rugi untuk Berita Acara Rekapitulasi Keuangan & Tutup Buku
 * (Laporan Bulanan).
 *
 * Dipisahkan dari layarnya karena empat kesalahan ditemukan di sini
 * sekaligus, semuanya tanpa satu pun error — angkanya hanya "tidak
 * masuk akal":
 *
 *   1. Diskon terpotong DUA KALI. Penjualan kotor diambil dari
 *      `subtotal || totalAmount`, lalu diskon dikurangkan. Transaksi dari
 *      Kasir tidak menyimpan `subtotal`, dan `totalAmount`-nya SUDAH
 *      setelah diskon — jadi diskonnya dipotong lagi.
 *   2. HPP barang yang diretur tetap dihitung sebagai biaya, padahal
 *      barangnya kembali ke stok.
 *   3. SETIAP arus kas keluar dihitung sebagai beban operasional:
 *      termasuk uang yang dikembalikan saat retur (sudah dikurangkan dari
 *      penjualan), pembayaran ke supplier (biayanya sudah masuk lewat
 *      HPP), dan prive (pengambilan pemilik, bukan biaya usaha).
 *   4. "Modal Tambahan" dihitung sebagai pendapatan lain.
 *
 * Layar Laba Rugi di Keuangan sudah mengecualikan sebagian dari ini;
 * Laporan Bulanan tidak. Lihat tests/laba-rugi.ts.
 */

const angka = (v: unknown): number => Number(v) || 0;

// ─── Penjualan ──────────────────────────────────────────────────────

export interface MetrikPenjualan {
  grossSales: number;
  returnsAmount: number;
  discountAmount: number;
  netSales: number;
  totalItemsSold: number;
  totalHppCost: number;
  /** HPP barang yang diretur — sudah dikurangkan dari totalHppCost. */
  hppRetur: number;
  cashSales: number;
  qrSales: number;
  transferSales: number;
  debtSales: number;
  totalTransactionsCount: number;
}

/**
 * Penjualan kotor satu transaksi, SEBELUM diskon.
 *
 * `totalAmount` di aplikasi ini selalu nilai SETELAH diskon — itulah yang
 * dibayar pelanggan dan tercetak di struk — dan firestore.rules
 * menegakkan totalAmount = subtotal − discountAmount bila subtotal ada.
 * Jadi totalAmount + discountAmount benar untuk transaksi dengan maupun
 * tanpa `subtotal`, sedangkan `subtotal || totalAmount` hanya benar untuk
 * yang pertama.
 */
export const penjualanKotor = (t: Pick<Transaction, 'totalAmount' | 'discountAmount'>): number =>
  angka(t.totalAmount) + angka(t.discountAmount);

const nilaiHpp = (items: Transaction['items'] | undefined): number =>
  (Array.isArray(items) ? items : []).reduce((s, i) => s + angka(i?.hpp) * angka(i?.qty), 0);

export const hitungMetrikPenjualan = (transactions: Transaction[]): MetrikPenjualan => {
  let grossSales = 0, returnsAmount = 0, discountAmount = 0, totalItemsSold = 0;
  let totalHppCost = 0, hppRetur = 0;
  let cashSales = 0, qrSales = 0, transferSales = 0, debtSales = 0;

  transactions.forEach(t => {
    if (t.type === TransactionType.RETURN) {
      returnsAmount += Math.abs(angka(t.totalAmount));
      // Barang yang diretur kembali ke stok: biayanya ikut keluar dari HPP.
      hppRetur += nilaiHpp(t.items);
      return;
    }

    grossSales += penjualanKotor(t);
    discountAmount += angka(t.discountAmount);

    // Rincian metode bayar — tidak berubah dari versi sebelumnya.
    const amt = angka(t.totalAmount);
    const paid = angka(t.amountPaid);
    const metode = (t.paymentMethod || '').toString().toUpperCase();
    const isBon = metode === 'BON' || metode === 'TEMPO' || metode.includes('BON') || metode.includes('TEMPO')
      || metode.includes('HUTANG') || (t.paymentStatus !== PaymentStatus.PAID && amt > paid);

    if (isBon) {
      debtSales += Math.max(0, amt - paid);
      if (paid > 0) {
        if (metode.includes('TRANSFER') || metode.includes('BANK')) transferSales += paid;
        else if (metode.includes('QRIS')) qrSales += paid;
        else cashSales += paid;
      }
    } else if (metode === 'CASH' || metode === 'TUNAI') {
      cashSales += amt;
    } else if (metode.includes('QRIS') || metode.includes('WALLET')) {
      qrSales += amt;
    } else if (metode.includes('TRANSFER') || metode.includes('BANK')) {
      transferSales += amt;
    } else {
      cashSales += amt;
    }

    (Array.isArray(t.items) ? t.items : []).forEach(item => {
      // Number(): qty berupa string dulu membuat jumlah barang tersambung
      // sebagai teks ("2" + "3" = "23").
      totalItemsSold += angka(item?.qty);
    });
    totalHppCost += nilaiHpp(t.items);
  });

  totalHppCost -= hppRetur;

  return {
    grossSales,
    returnsAmount,
    discountAmount,
    netSales: grossSales - discountAmount - returnsAmount,
    totalItemsSold,
    totalHppCost,
    hppRetur,
    cashSales,
    qrSales,
    transferSales,
    debtSales,
    totalTransactionsCount: transactions.length,
  };
};

// ─── Arus kas: mana yang beban, mana yang bukan ─────────────────────

export type JenisKasKeluar =
  | 'BEBAN'
  | 'RETUR_PENJUALAN'
  | 'PEMBAYARAN_SUPPLIER'
  | 'PENGAMBILAN_PEMILIK';

export const LABEL_BUKAN_BEBAN: Record<Exclude<JenisKasKeluar, 'BEBAN'>, string> = {
  RETUR_PENJUALAN: 'Pengembalian uang retur — sudah dikurangkan dari penjualan',
  PEMBAYARAN_SUPPLIER: 'Pembayaran pembelian ke supplier — biayanya masuk lewat HPP saat barang terjual',
  PENGAMBILAN_PEMILIK: 'Prive / dividen — pengambilan pemilik, bukan biaya usaha',
};

/**
 * Jenis satu arus kas KELUAR menurut kategorinya.
 *
 * Hanya kategori — bukan keterangan bebas, yang terlalu longgar untuk
 * menentukan sesuatu itu beban atau bukan. Kategori di luar daftar ini,
 * termasuk seluruh akun biaya dari Berita Acara harian, tetap beban.
 */
export const jenisKasKeluar = (c: Pick<CashFlow, 'category'>): JenisKasKeluar => {
  const k = (c.category || '').toLowerCase();
  if (k.includes('retur penjualan')) return 'RETUR_PENJUALAN';
  if (k.includes('pelunasan utang') || k.includes('pembelian stok') || k === 'pembelian') return 'PEMBAYARAN_SUPPLIER';
  if (k.includes('prive') || k.includes('dividen')) return 'PENGAMBILAN_PEMILIK';
  return 'BEBAN';
};

export type JenisKasMasuk = 'PENDAPATAN_LAIN' | 'DARI_TRANSAKSI' | 'PELUNASAN_PIUTANG' | 'MODAL';

/**
 * Jenis satu arus kas MASUK. Yang berujung di laba hanya PENDAPATAN_LAIN.
 *
 *   DARI_TRANSAKSI   punya referenceId (pelunasan, retur pembelian) —
 *                    pendapatannya sudah dihitung saat penjualan
 *   PELUNASAN_PIUTANG  idem, untuk yang dicatat tanpa rujukan
 *   MODAL            setoran modal atau pinjaman — menambah kas, bukan laba
 */
export const jenisKasMasuk = (c: Pick<CashFlow, 'category' | 'referenceId'>): JenisKasMasuk => {
  if (c.referenceId) return 'DARI_TRANSAKSI';
  const k = (c.category || '').toLowerCase();
  if (k.includes('pelunasan piutang')) return 'PELUNASAN_PIUTANG';
  if (k.includes('modal') || k.includes('pinjaman')) return 'MODAL';
  return 'PENDAPATAN_LAIN';
};

export interface RingkasanArusKas {
  /** Beban operasional — yang mengurangi laba. */
  bebanOperasional: number;
  bebanTunai: number;
  bebanNonTunai: number;
  /** Kas keluar yang BUKAN beban, per jenis. Tetap mengurangi kas fisik. */
  bukanBeban: Record<Exclude<JenisKasKeluar, 'BEBAN'>, number>;
  pendapatanLain: number;
  /** Kas masuk yang bukan pendapatan (modal, pinjaman). */
  modalMasuk: number;
}

export const ringkasArusKas = (cashFlows: CashFlow[]): RingkasanArusKas => {
  const r: RingkasanArusKas = {
    bebanOperasional: 0, bebanTunai: 0, bebanNonTunai: 0,
    bukanBeban: { RETUR_PENJUALAN: 0, PEMBAYARAN_SUPPLIER: 0, PENGAMBILAN_PEMILIK: 0 },
    pendapatanLain: 0, modalMasuk: 0,
  };
  cashFlows.forEach(c => {
    if (!c) return;
    const nilai = angka(c.amount);
    if (c.type === CashFlowType.OUT) {
      const jenis = jenisKasKeluar(c);
      if (jenis !== 'BEBAN') { r.bukanBeban[jenis] += nilai; return; }
      r.bebanOperasional += nilai;
      if (c.paymentMethod === 'CASH' || !c.paymentMethod) r.bebanTunai += nilai;
      else r.bebanNonTunai += nilai;
    } else if (c.type === CashFlowType.IN) {
      const jenis = jenisKasMasuk(c);
      if (jenis === 'PENDAPATAN_LAIN') r.pendapatanLain += nilai;
      else if (jenis === 'MODAL') r.modalMasuk += nilai;
    }
  });
  return r;
};

// ─── Laba rugi ──────────────────────────────────────────────────────

export interface LabaRugi {
  netSales: number;
  totalHpp: number;
  grossProfit: number;
  bebanOperasional: number;
  operatingProfit: number;
  pendapatanLain: number;
  netProfit: number;
}

/**
 * Laba Kotor = Penjualan Bersih − (HPP + selisih opname bersih)
 * Laba Bersih = Laba Kotor − Beban Operasional + Pendapatan Lain
 */
export const hitungLabaRugi = (
  penjualan: Pick<MetrikPenjualan, 'netSales' | 'totalHppCost'>,
  selisihOpnameBersih: number,
  arusKas: Pick<RingkasanArusKas, 'bebanOperasional' | 'pendapatanLain'>,
): LabaRugi => {
  const totalHpp = penjualan.totalHppCost + selisihOpnameBersih;
  const grossProfit = penjualan.netSales - totalHpp;
  const operatingProfit = grossProfit - arusKas.bebanOperasional;
  return {
    netSales: penjualan.netSales,
    totalHpp,
    grossProfit,
    bebanOperasional: arusKas.bebanOperasional,
    operatingProfit,
    pendapatanLain: arusKas.pendapatanLain,
    netProfit: operatingProfit + arusKas.pendapatanLain,
  };
};
