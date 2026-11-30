/**
 * Ukuran dokumen Firestore menurut aturan penyimpanannya.
 *
 * Bukan panjang JSON: Firestore menghitung string sebagai UTF-8 + 1 byte,
 * angka 8 byte, boolean 1 byte, nama field UTF-8 + 1 byte, ditambah nama
 * dokumen dan 32 byte tetap per dokumen. Lihat dokumentasi "Storage size
 * calculations" Firestore. Yang TIDAK termasuk: entri indeks — karena itu
 * angka "Stored data" di Firebase Console biasanya lebih besar.
 *
 * Murni, tanpa Firestore, supaya bisa diuji: tests/ukuran-dokumen.mjs.
 */

const utf8 = (s) => Buffer.byteLength(String(s), 'utf8');

export const ukuranNilai = (v) => {
  if (v === null || v === undefined) return 1;
  if (typeof v === 'string') return utf8(v) + 1;
  if (typeof v === 'number') return 8;
  if (typeof v === 'boolean') return 1;
  if (Array.isArray(v)) return v.reduce((a, x) => a + ukuranNilai(x), 0);
  if (v instanceof Date) return 8;
  if (typeof v === 'object') {
    // Timestamp (Admin SDK maupun bentuk terserialisasi)
    if (typeof v.toDate === 'function'
      || (typeof v.seconds === 'number' && typeof v.nanoseconds === 'number')
      || (typeof v._seconds === 'number' && typeof v._nanoseconds === 'number')) return 8;
    // GeoPoint
    if (typeof v.latitude === 'number' && typeof v.longitude === 'number') return 16;
    // DocumentReference
    if (typeof v.path === 'string' && typeof v.id === 'string' && v.firestore) return utf8(v.path) + 1;
    // Bytes
    if (v instanceof Uint8Array) return v.length;
    // Map
    return Object.entries(v).reduce((a, [k, x]) => a + utf8(k) + 1 + ukuranNilai(x), 0);
  }
  return 0;
};

/** Setiap segmen jalur (koleksi dan id) UTF-8 + 1 byte, ditambah 16. */
export const ukuranNamaDokumen = (jalur) =>
  String(jalur).split('/').filter(Boolean).reduce((a, seg) => a + utf8(seg) + 1, 0) + 16;

export const ukuranDokumen = (jalur, data) => ukuranNamaDokumen(jalur) + ukuranNilai(data) + 32;

/** Byte gambar base64 (string "data:image/…") di mana pun di dalam nilai. */
export const ukuranGambar = (v) => {
  if (typeof v === 'string') return v.startsWith('data:image') ? utf8(v) + 1 : 0;
  if (Array.isArray(v)) return v.reduce((a, x) => a + ukuranGambar(x), 0);
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    return Object.values(v).reduce((a, x) => a + ukuranGambar(x), 0);
  }
  return 0;
};

export const formatUkuran = (byte) => {
  const b = Math.max(0, Math.round(byte));
  if (b < 1024) return `${b} B`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(1).replace('.', ',')} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1).replace('.', ',')} MB`;
  return `${(b / 1024 ** 3).toFixed(2).replace('.', ',')} GB`;
};

/** Biaya kueri count(): 1 baca per (paling banyak) 1.000 entri indeks. */
export const biayaHitung = (n) => Math.max(1, Math.ceil(n / 1000));
