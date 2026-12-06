/**
 * Periksa keranjang terhadap stok TERBARU di server, sebelum uang diterima.
 *
 * Transaksi kasir ditulis dalam satu batch bersama pengurangan stok
 * setiap barangnya, dan server menolak batch itu UTUH bila salah satu
 * barang:
 *   - sudah dihapus (mis. dirapikan sebagai data dobel di perangkat
 *     lain) — set+merge pada dokumen yang tidak ada berarti MEMBUAT
 *     produk baru bernilai stok minus, dan kasir tidak boleh membuat
 *     produk;
 *   - stoknya akan berakhir minus (sudah habis dijual perangkat lain).
 *
 * Daftar produk di HP kasir dimuat sekali dan hanya diperbarui oleh
 * tulisan perangkat itu sendiri, jadi keduanya bisa terjadi tanpa kasir
 * berbuat salah. Lihat tests/rules-transaksi-hilang.mjs.
 */

/** Stok per produk menurut server; `null` = produknya sudah tidak ada. */
export type StokServer = Map<string, number | null>;

export type MasalahStok = {
  id: string;
  nama: string;
  jenis: 'hilang' | 'kurang';
  diminta: number;
  tersedia?: number;
};

type ItemKeranjang = { id?: string; name?: string; qty?: number };

export function periksaStokKeranjang(items: ItemKeranjang[], server: StokServer): MasalahStok[] {
  const jumlah = new Map<string, { nama: string; qty: number }>();
  for (const it of items) {
    const qty = Number(it?.qty) || 0;
    if (!it?.id || qty <= 0) continue; // sama seperti addTransaction: qty 0 tidak menulis stok
    const ada = jumlah.get(it.id);
    if (ada) ada.qty += qty; else jumlah.set(it.id, { nama: it.name || it.id, qty });
  }

  const masalah: MasalahStok[] = [];
  jumlah.forEach(({ nama, qty }, id) => {
    if (!server.has(id)) return; // tidak terbaca → tidak dinilai
    const stok = server.get(id);
    if (stok === null || stok === undefined) {
      masalah.push({ id, nama, jenis: 'hilang', diminta: qty });
    } else if (stok - qty < 0) {
      masalah.push({ id, nama, jenis: 'kurang', diminta: qty, tersedia: stok });
    }
  });
  return masalah;
}

/** Satu baris per barang, untuk pesan ke kasir dan catatanStok. */
export function uraianMasalahStok(m: MasalahStok[]): string[] {
  return m.map((x) =>
    x.jenis === 'hilang'
      ? `${x.nama}: produk sudah dihapus/digabung di perangkat lain`
      : `${x.nama}: dijual ${x.diminta}, stok di server tinggal ${x.tersedia}`,
  );
}

/** Pesan sebelum uang diterima: kasir membetulkan keranjang dulu. */
export function pesanPerbaikiKeranjang(m: MasalahStok[]): string {
  return 'Keranjang perlu dibetulkan sebelum tamu membayar.\n\n'
    + uraianMasalahStok(m).map((s) => `- ${s}`).join('\n')
    + '\n\nDaftar produk sudah dimuat ulang. Hapus barang itu dari keranjang lalu pilih lagi '
    + 'dari daftar (atau kurangi jumlahnya). Bila diteruskan, server akan MENOLAK seluruh '
    + 'transaksi dan transaksinya tidak tercatat.';
}
