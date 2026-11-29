import type { CartItem, Transaction } from '../types';

/**
 * Hitungan untuk Tambah Pesanan (Add-on Order).
 *
 * Dipisahkan dari layarnya karena dua hal di sini salah sedikit saja
 * langsung menjadi selisih uang atau selisih stok, dan keduanya baru
 * ketahuan berminggu-minggu kemudian:
 *
 *   1. penggabungan baris barang — kalau barang yang sudah ada di
 *      pesanan pertama tidak digabung dengan benar, atau sebaliknya
 *      digabung padahal harganya beda, nominal struk berubah;
 *   2. apa yang dikirim sebagai "tambahan" ke pengurang stok — kalau
 *      yang terkirim seluruh isi struk dan bukan selisihnya, barang
 *      pesanan pertama dikurangi dua kali.
 *
 * Lihat tests/tambahan-pesanan.ts.
 */

const angka = (v: unknown): number => Number(v) || 0;

/** Nilai satu baris: harga × jumlah. */
export const nilaiBaris = (i: { finalPrice?: unknown; qty?: unknown }): number =>
  angka(i.finalPrice) * angka(i.qty);

export const jumlahkanBaris = (items: { finalPrice?: unknown; qty?: unknown }[]): number =>
  items.reduce((j, i) => j + nilaiBaris(i), 0);

/**
 * Menggabungkan tambahan ke dalam item struk asal.
 *
 * Digabung bila id DAN harga sama. Harga ikut dibandingkan karena satu
 * produk bisa terjual pada tingkat harga berbeda (eceran vs grosir) di
 * struk yang sama; menggabungkannya hanya berdasarkan id akan membuang
 * salah satu harga dan mengubah total.
 *
 * Urutannya dipertahankan: baris asal tetap di depan, tambahan yang
 * benar-benar baru menyusul di belakang — supaya struk cetakannya
 * terbaca seperti urutan pesanannya.
 */
export const gabungItem = (
  itemLama: CartItem[],
  tambahan: CartItem[],
): CartItem[] => {
  const hasil: CartItem[] = itemLama.map((i) => ({ ...i }));
  tambahan.forEach((t) => {
    const k = hasil.findIndex(
      (g) => g.id === t.id && angka(g.finalPrice) === angka(t.finalPrice),
    );
    if (k >= 0) hasil[k] = { ...hasil[k], qty: angka(hasil[k].qty) + angka(t.qty) };
    else hasil.push({ ...t });
  });
  return hasil;
};

/**
 * Selisih yang harus mengurangi stok: jumlah per produk dari TAMBAHAN
 * saja, bukan dari struk gabungan. Baris dengan produk sama dijumlahkan
 * supaya satu produk hanya sekali disentuh dalam satu batch.
 */
export const selisihStok = (tambahan: CartItem[]): { id: string; qty: number }[] => {
  const per = new Map<string, number>();
  tambahan.forEach((t) => {
    if (!t.id) return;
    const q = angka(t.qty);
    if (q <= 0) return;
    per.set(t.id, (per.get(t.id) || 0) + q);
  });
  return [...per.entries()].map(([id, qty]) => ({ id, qty }));
};

export interface HitunganTambahan {
  subtotalLama: number;
  subtotalTambahan: number;
  subtotalBaru: number;
  diskon: number;
  totalBaru: number;
  sudahDibayar: number;
  kekurangan: number;
}

/**
 * Seluruh angka pada layar Tambah Pesanan.
 *
 * Diskon struk asal dipertahankan sebagai NOMINAL, tidak dihitung ulang.
 * Diskon 10% yang disepakati untuk pesanan pertama tidak otomatis
 * berlaku untuk tambahannya; menghitung ulang persentase terhadap total
 * baru akan diam-diam memberi potongan yang tidak pernah disetujui.
 * Nominalnya tetap dibatasi tidak melebihi subtotal, karena aturan
 * Firestore menolak diskon yang lebih besar dari subtotalnya.
 */
export const hitungTambahan = (
  txAsal: Pick<Transaction, 'items' | 'discountAmount' | 'amountPaid'> | null | undefined,
  tambahan: CartItem[],
): HitunganTambahan => {
  const itemLama = (txAsal?.items ?? []) as CartItem[];
  const subtotalLama = jumlahkanBaris(itemLama);
  const subtotalTambahan = jumlahkanBaris(tambahan);
  const subtotalBaru = subtotalLama + subtotalTambahan;

  const diskon = Math.max(0, Math.min(angka(txAsal?.discountAmount), subtotalBaru));
  const totalBaru = Math.max(0, subtotalBaru - diskon);
  const sudahDibayar = Math.max(0, angka(txAsal?.amountPaid));

  return {
    subtotalLama,
    subtotalTambahan,
    subtotalBaru,
    diskon,
    totalBaru,
    sudahDibayar,
    kekurangan: Math.max(0, totalBaru - sudahDibayar),
  };
};

/** Nomor faktur revisi berikutnya, tanpa menumpuk akhiran -RevN. */
export const fakturRevisi = (tx: Pick<Transaction, 'id' | 'invoiceNumber' | 'revisionCount'>) => {
  const revisi = angka(tx.revisionCount) + 1;
  const dasar = tx.invoiceNumber
    ? tx.invoiceNumber.replace(/-Rev\d+$/i, '')
    : `INV-${String(tx.id || '').substring(0, 6)}`;
  return { revisi, faktur: `${dasar}-Rev${revisi}` };
};
