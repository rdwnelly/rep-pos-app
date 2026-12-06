/**
 * Jurnal transaksi di perangkat: jaring pengaman agar transaksi yang
 * sudah dibayar tidak bisa HILANG DIAM-DIAM.
 *
 * Kasir hanya menunggu jawaban server sebentar (queueWrite, 2,5 detik;
 * offline sama sekali tidak menunggu) supaya antrean tidak tertahan.
 * Akibatnya, penolakan yang datang belakangan — sinyal lemah, atau
 * tulisan offline yang baru dikirim saat internet kembali — tidak
 * pernah terlihat: struk sudah tercetak, lalu Firestore membatalkan
 * tulisan itu dari cache dan transaksinya lenyap dari laporan.
 *
 * Karena itu setiap transaksi baru disalin ke localStorage SEBELUM
 * dikirim, dan baru dibuang setelah server mengakuinya. Bila ditolak,
 * salinannya ditandai "ditolak" dan tampil sebagai peringatan merah
 * (components/TransaksiTertolakBanner.tsx) sampai dicatat ulang.
 *
 * localStorage, bukan memori: penolakan bisa datang setelah tab
 * di-refresh, dan data transaksinya (barang, nominal, metode bayar)
 * harus tetap ada untuk dicatat ulang.
 */
import type { Transaction } from '../types';

const KUNCI = 'rep_jurnal_transaksi_v1';
const MAKS_ENTRI = 200;

export type EntriJurnal = {
  id: string;
  tx: Transaction;
  status: 'menunggu' | 'ditolak';
  dicatat: string;
  pesan?: string;
  ditolakPada?: string;
};

/** Transaksi yang dikirim di sesi ini — nasibnya diketahui lewat promise. */
const sesiIni = new Set<string>();

type Pendengar = (daftar: EntriJurnal[]) => void;
const pendengar = new Set<Pendengar>();

const adaPenyimpanan = () => typeof window !== 'undefined' && typeof localStorage !== 'undefined';

const baca = (): EntriJurnal[] => {
  if (!adaPenyimpanan()) return [];
  try {
    const isi = JSON.parse(localStorage.getItem(KUNCI) || '[]');
    return Array.isArray(isi) ? isi.filter((e) => e && e.id && e.tx) : [];
  } catch {
    return [];
  }
};

const kabari = () => {
  const d = baca();
  pendengar.forEach((p) => p(d));
};

const tulis = (daftar: EntriJurnal[]) => {
  if (!adaPenyimpanan()) return;
  try {
    localStorage.setItem(KUNCI, JSON.stringify(daftar.slice(-MAKS_ENTRI)));
  } catch {
    // Penyimpanan penuh: jurnal tidak boleh menggagalkan transaksi.
  }
  kabari();
};

if (adaPenyimpanan()) {
  // Tab lain di perangkat yang sama ikut memperbarui jurnal.
  window.addEventListener('storage', (e) => { if (e.key === KUNCI) kabari(); });
}

export const jurnalTransaksi = {
  daftar: baca,

  /** Sebelum dikirim. */
  catat(tx: Transaction) {
    sesiIni.add(tx.id);
    tulis([
      ...baca().filter((e) => e.id !== tx.id),
      { id: tx.id, tx, status: 'menunggu', dicatat: new Date().toISOString() },
    ]);
  },

  /** Server sudah mengakui — salinan tidak diperlukan lagi. */
  terkirim(id: string) {
    tulis(baca().filter((e) => e.id !== id));
  },

  ditolak(id: string, pesan: string) {
    tulis(baca().map((e) =>
      e.id === id ? { ...e, status: 'ditolak', pesan, ditolakPada: new Date().toISOString() } : e));
  },

  /** Kasir sudah tahu (penolakan langsung tampil) atau memilih membuang. */
  buang(id: string) {
    tulis(baca().filter((e) => e.id !== id));
  },

  /**
   * Masih "menunggu" padahal dikirim di sesi SEBELUMNYA (tab ditutup atau
   * di-refresh sebelum server menjawab). Nasibnya harus dicek ke server.
   * Entri yang baru saja dicatat dibiarkan — tab lain mungkin masih
   * mengirimnya.
   */
  sisaSesiLalu(umurMinimalMs = 60_000): EntriJurnal[] {
    const batas = Date.now() - umurMinimalMs;
    return baca().filter((e) =>
      e.status === 'menunggu' && !sesiIni.has(e.id) && new Date(e.dicatat).getTime() < batas);
  },

  dengarkan(p: Pendengar) {
    pendengar.add(p);
    p(baca());
    return () => { pendengar.delete(p); };
  },
};

/** Pesan penolakan yang bisa dipahami kasir. */
export function pesanPenolakan(error: unknown): string {
  const e = error as { code?: string; message?: string };
  const teks = String(e?.message ?? error ?? '');
  if (e?.code === 'permission-denied' || /permission|insufficient/i.test(teks)) {
    return 'Ditolak server — biasanya karena ada barang yang sudah dihapus/digabung '
      + 'atau stoknya sudah habis dijual di perangkat lain.';
  }
  return teks || 'Ditolak server.';
}
