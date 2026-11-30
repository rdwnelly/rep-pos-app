/**
 * Logika murni pembersih gambar di item transaksi.
 * Dipisahkan dari skripnya supaya bisa diuji tanpa Firestore:
 * tests/bersihkan-gambar.mjs.
 */
import { ukuranGambar } from './ukuran-dokumen.mjs';

/**
 * Buang field `image` dari setiap item. Field lain tidak disentuh sama
 * sekali — termasuk urutan item dan item yang bukan objek.
 *
 * @returns { items, dibuang, byte } — dibuang = jumlah item yang
 *          gambarnya dibuang; byte = perkiraan ruang yang dibebaskan.
 */
export const bersihkanItem = (items) => {
  if (!Array.isArray(items)) return { items, dibuang: 0, byte: 0 };
  let dibuang = 0;
  let byte = 0;
  const bersih = items.map((item) => {
    if (!item || typeof item !== 'object' || !('image' in item)) return item;
    dibuang += 1;
    byte += ukuranGambar(item.image) + Buffer.byteLength('image') + 1;
    const { image: _gambar, ...sisa } = item;
    return sisa;
  });
  return { items: bersih, dibuang, byte };
};

/**
 * Pemeriksaan terakhir sebelum menulis: hasil pembersihan harus SAMA
 * PERSIS dengan aslinya kecuali field `image`. Kalau ada selisih lain —
 * karena bug, atau bentuk data yang tidak terduga — dokumennya tidak
 * ditulis. Untuk data keuangan, lebih baik satu dokumen tertinggal
 * bergambar daripada satu angka berubah.
 */
export const samaKecualiGambar = (asli, bersih) => {
  if (!Array.isArray(asli) || !Array.isArray(bersih)) return false;
  if (asli.length !== bersih.length) return false;
  return asli.every((a, i) => {
    const b = bersih[i];
    if (!a || typeof a !== 'object') return a === b;
    if (!b || typeof b !== 'object' || 'image' in b) return false;
    const { image: _g, ...sisaA } = a;
    const kunciA = Object.keys(sisaA).sort();
    const kunciB = Object.keys(b).sort();
    return JSON.stringify(kunciA) === JSON.stringify(kunciB)
      && kunciA.every((k) => JSON.stringify(sisaA[k]) === JSON.stringify(b[k]));
  });
};
