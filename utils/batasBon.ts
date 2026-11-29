import { BATAS_PERINGATAN_BON, BATAS_TOLAK_BON, PaymentMethod, TransactionType } from '../types';
import type { Transaction } from '../types';
import { formatIDR } from '../utils';

/**
 * Batas BON per pelanggan.
 *
 * Seluruh keputusannya ada di sini sebagai fungsi murni, terpisah dari
 * layar, karena dua layar memakainya (POS dan Entri Susulan) dan karena
 * aturan yang menolak transaksi harus bisa diuji tanpa merender apa pun.
 * Lihat tests/batas-bon.ts.
 */

/** Nama yang tidak menunjuk siapa pun. BON tidak bisa dibebankan ke ini. */
const NAMA_TANPA_IDENTITAS = new Set([
  '',
  '-',
  'umum',
  'pelanggan umum',
  'walk in',
  'walk-in',
  'wisatawan pos',
]);

const normalkan = (nama: string | undefined | null): string =>
  String(nama ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/**
 * Apakah pelanggan ini bisa dibebani BON.
 *
 * BON yang tidak bisa ditagih bukan BON, dan batas per pelanggan tidak
 * punya arti kalau pelanggannya tidak bernama: semua "Pelanggan Umum"
 * akan menumpuk jadi satu kantong, sehingga BON walk-in berikutnya
 * ditolak karena utang orang lain. Jadi BON mensyaratkan identitas —
 * pelanggan terdaftar, atau setidaknya sebuah nama.
 */
export const bisaDibebaniBon = (pelanggan: {
  customerId?: string;
  customerName?: string;
}): boolean =>
  !!pelanggan.customerId || !NAMA_TANPA_IDENTITAS.has(normalkan(pelanggan.customerName));

/** Sisa yang belum dibayar pada satu transaksi; retur tidak dihitung. */
const sisaTransaksi = (t: Transaction): number => {
  if (t.type === TransactionType.RETURN) return 0;
  const sisa = (Number(t.totalAmount) || 0) - (Number(t.amountPaid) || 0);
  return sisa > 0 ? sisa : 0;
};

/**
 * Apakah transaksi ini milik pelanggan yang sama.
 *
 * Dicocokkan lewat dua jalur karena pelanggan yang sama bisa tercatat
 * dua cara: dipilih dari daftar (ada customerId) atau diketik langsung
 * (hanya customerName). Mencocokkan id saja akan melewatkan BON lama
 * yang diketik manual — dan justru BON lama itulah yang mau dijumlahkan.
 */
export const transaksiPelangganIni = (
  t: Transaction,
  pelanggan: { customerId?: string; customerName?: string },
): boolean => {
  if (pelanggan.customerId && t.customerId && t.customerId === pelanggan.customerId) {
    return true;
  }
  const nama = normalkan(pelanggan.customerName);
  if (!nama || NAMA_TANPA_IDENTITAS.has(nama)) return false;
  return normalkan(t.customerName) === nama;
};

/**
 * Total sisa utang pelanggan ini, dari seluruh transaksi yang diberikan.
 *
 * Yang dijumlahkan adalah SEMUA sisa yang belum dibayar, bukan hanya
 * yang metodenya BON. Alasannya praktis: penjualan tunai yang dibayar
 * separuh juga meninggalkan piutang, dan kalau yang itu tidak dihitung,
 * batasnya bisa dilewati dengan membayar seribu rupiah tunai lalu
 * sisanya jadi utang yang tak terhitung. Yang ditanggung toko sama saja.
 */
export const sisaBonPelanggan = (
  transaksi: Transaction[],
  pelanggan: { customerId?: string; customerName?: string },
  kecualikanId?: string,
): number =>
  transaksi
    .filter((t) => t.id !== kecualikanId && transaksiPelangganIni(t, pelanggan))
    .reduce((jumlah, t) => jumlah + sisaTransaksi(t), 0);

export type PutusanBon =
  | { keputusan: 'lolos'; total: number }
  | { keputusan: 'peringatan'; total: number; pesan: string }
  | { keputusan: 'tolak'; total: number; pesan: string };

/** Apakah metode pembayaran ini menimbulkan BON. */
export const metodeBon = (metode: PaymentMethod | string): boolean =>
  metode === PaymentMethod.BON || metode === PaymentMethod.TEMPO || metode === 'HUTANG';

/**
 * Keputusan atas satu BON yang akan dibuat.
 *
 * @param bonBaru      sisa yang belum dibayar pada transaksi ini
 * @param sisaSebelumnya total BON pelanggan yang sudah ada
 */
export const putusanBon = ({
  bonBaru,
  sisaSebelumnya,
  namaPelanggan,
}: {
  bonBaru: number;
  sisaSebelumnya: number;
  namaPelanggan: string;
}): PutusanBon => {
  const total = Math.max(0, bonBaru) + Math.max(0, sisaSebelumnya);
  const nama = namaPelanggan.trim() || 'Pelanggan';

  const rincian =
    sisaSebelumnya > 0
      ? `BON lama ${formatIDR(sisaSebelumnya)} + BON baru ${formatIDR(bonBaru)} = ${formatIDR(total)}`
      : `BON baru ${formatIDR(bonBaru)}`;

  if (total > BATAS_TOLAK_BON) {
    return {
      keputusan: 'tolak',
      total,
      pesan:
        `BON DITOLAK — melebihi batas ${formatIDR(BATAS_TOLAK_BON)}.\n\n`
        + `${nama}\n${rincian}\n\n`
        + `${nama} harus MELUNASI BON yang ada lebih dulu`
        + (sisaSebelumnya > 0 ? `, minimal ${formatIDR(total - BATAS_TOLAK_BON)}` : '')
        + '.\n\n'
        + 'Pelunasan dicatat di menu Keuangan → Piutang Pelanggan. '
        + 'Atau ubah metode pembayaran transaksi ini menjadi Tunai, '
        + 'Transfer, atau QRIS.',
    };
  }

  if (total > BATAS_PERINGATAN_BON) {
    return {
      keputusan: 'peringatan',
      total,
      pesan:
        `PERINGATAN: BON ${nama} melewati ${formatIDR(BATAS_PERINGATAN_BON)}.\n\n`
        + `${rincian}\n\n`
        + `Batas penolakan ${formatIDR(BATAS_TOLAK_BON)} — sisa ruang `
        + `${formatIDR(BATAS_TOLAK_BON - total)}.\n\n`
        + 'Lanjutkan BON ini?',
    };
  }

  return { keputusan: 'lolos', total };
};

/**
 * Pemeriksaan lengkap untuk dipakai layar: identitas + akumulasi.
 *
 * Mengembalikan null bila transaksinya bukan BON atau tidak menyisakan
 * utang — tidak ada yang perlu diperiksa, dan kembalian null menjaga
 * pemanggilnya tetap satu baris.
 */
export const periksaBon = ({
  metode,
  totalAmount,
  amountPaid,
  pelanggan,
  transaksiTerutang,
  kecualikanId,
}: {
  metode: PaymentMethod | string;
  totalAmount: number;
  amountPaid: number;
  pelanggan: { customerId?: string; customerName?: string };
  transaksiTerutang: Transaction[];
  kecualikanId?: string;
}): PutusanBon | null => {
  const bonBaru = (Number(totalAmount) || 0) - (Number(amountPaid) || 0);
  if (!metodeBon(metode) || bonBaru <= 0) return null;

  if (!bisaDibebaniBon(pelanggan)) {
    return {
      keputusan: 'tolak',
      total: bonBaru,
      pesan:
        'BON DITOLAK — pelanggan belum punya nama.\n\n'
        + 'BON adalah utang yang harus bisa ditagih, dan batas BON '
        + 'dihitung per pelanggan. Tanpa nama, utangnya tidak bisa '
        + 'ditagih dan batasnya tidak bisa dihitung.\n\n'
        + 'Isi nama pelanggan, atau pilih dari daftar pelanggan '
        + 'terdaftar, lalu coba lagi.',
    };
  }

  return putusanBon({
    bonBaru,
    sisaSebelumnya: sisaBonPelanggan(transaksiTerutang, pelanggan, kecualikanId),
    namaPelanggan: pelanggan.customerName || '',
  });
};
