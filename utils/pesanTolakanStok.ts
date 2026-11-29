import { BATAS_STOK_MAKSIMAL } from '../types';

/**
 * Menerjemahkan penolakan server pada operasi yang mengubah stok.
 *
 * Firestore menolak dengan "Missing or insufficient permissions" untuk
 * apa pun yang gagal lolos aturan — pelanggaran batas stok, stok yang
 * akan jadi minus, maupun peran yang tidak berwenang. Pesan itu benar
 * secara teknis tapi tidak memberi tahu apa yang harus dilakukan, dan
 * yang membacanya adalah kasir atau petugas gudang di tengah pekerjaan.
 *
 * Dua aturan stok yang bisa menolak sebuah penulisan:
 *   - hasilnya akan melebihi BATAS_STOK_MAKSIMAL, atau
 *   - hasilnya akan negatif.
 *
 * Dari sisi klien keduanya tidak bisa dibedakan: penolakannya identik.
 * Jadi pesannya menyebutkan keduanya, dengan urutan sesuai arah operasi
 * yang sedang dijalankan — itulah gunanya parameter `arah`.
 *
 * @returns penjelasan untuk ditampilkan, atau null bila penolakannya
 *          bukan soal izin (biar pemanggil memakai pesannya sendiri).
 */
const ditolakKarenaIzin = (error: unknown): boolean => {
  const e = error as { code?: string; message?: string } | undefined;
  return (
    e?.code === 'permission-denied' ||
    /insufficient permissions|permission-denied/i.test(String(e?.message ?? ''))
  );
};

export const pesanTolakanStok = (
  error: unknown,
  arah: 'menambah' | 'mengurangi' = 'menambah',
): string | null => {
  if (!ditolakKarenaIzin(error)) return null;

  const batas =
    `Stok melebihi batas ${BATAS_STOK_MAKSIMAL} unit per jenis produk. `
    + `Kurangi jumlahnya, atau pecah menjadi beberapa jenis produk.`;
  const minus =
    'Stok akan menjadi minus — jumlah yang dikeluarkan melebihi stok yang tercatat. '
    + 'Muat ulang halaman untuk melihat stok terbaru.';

  const sebab = arah === 'menambah' ? [batas, minus] : [minus, batas];

  return (
    'DITOLAK server.\n\n'
    + 'Kemungkinan penyebabnya:\n'
    + sebab.map((s, i) => `${i + 1}. ${s}`).join('\n')
    + '\n\nKalau keduanya tidak sesuai, berarti akun Anda tidak berwenang '
    + 'melakukan perubahan ini. Laporkan ke tim IT.'
  );
};

/**
 * Menerjemahkan penolakan server saat MENGHAPUS transaksi.
 *
 * Penghapusan transaksi kini terbuka untuk semua peran, jadi peran
 * bukan lagi penyebab yang mungkin. Yang masih bisa menolak justru
 * batas stok, dan arahnya berlawanan dengan dugaan orang: menghapus
 * penjualan MENGEMBALIKAN barangnya ke stok, dan kalau hasilnya
 * melewati BATAS_STOK_MAKSIMAL, servernya menolak.
 *
 * Penghapusannya satu batch atomik — produk, arus kas, komisi, dan
 * dokumen transaksinya sendiri. Jadi penolakan pada satu produk
 * membatalkan seluruhnya: tidak ada yang separuh terhapus. Itu kabar
 * baik, tapi dari layar hasilnya cuma "gagal" tanpa sebab, dan tanpa
 * penjelasan ini tidak ada yang bisa menduga stok 100-lah soalnya.
 */
export const pesanTolakanHapusTransaksi = (error: unknown): string | null => {
  if (!ditolakKarenaIzin(error)) return null;

  return (
    'DITOLAK server — transaksi TIDAK dihapus.\n\n'
    + 'Penyebab yang paling mungkin: menghapus transaksi mengembalikan '
    + `barangnya ke stok, dan salah satu barang akan melewati batas `
    + `${BATAS_STOK_MAKSIMAL} unit.\n\n`
    + 'Yang bisa dilakukan: buka menu Produk, turunkan dulu stok barang '
    + 'pada transaksi ini sebanyak jumlah yang akan dikembalikan, lalu '
    + 'hapus transaksinya lagi.\n\n'
    + 'Tidak ada data yang terhapus sebagian — penghapusan dibatalkan utuh.'
  );
};
