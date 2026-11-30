import type { Category } from '../types';
import {
  CategoryReportGroup,
  REPORT_GROUP_LABEL,
  VisitorServiceType,
  adalahLayananKunjungan,
} from '../types';

/**
 * Satu-satunya tempat unit usaha diterjemahkan menjadi baris laporan dan
 * jenis layanan kunjungan.
 *
 * Sebelumnya logika ini ada dalam tiga salinan — Berita Acara, Laporan
 * Bulanan, dan POS — yang masing-masing mencocokkan potongan nama
 * unit usaha. Salinan di Berita Acara dan Laporan Bulanan sudah nyaris
 * identik tetapi tidak persis, dan tidak ada yang menjamin ketiganya
 * tetap sejalan.
 *
 * Urutan penentuan:
 *   1. Pakai `reportGroup` / `visitorService` pada dokumen unit usaha.
 *   2. Bila belum disetel, jatuh kembali ke pencocokan nama LAMA.
 *
 * Langkah kedua membuat seluruh data yang sudah ada berjalan persis
 * seperti sebelumnya, sehingga penyetelan unit usaha dapat dilakukan
 * bertahap tanpa mengubah satu pun angka laporan.
 */

/** Pencocokan nama warisan. Dipertahankan apa adanya demi kesetaraan perilaku. */
export const legacyGroupFromName = (catName: string): CategoryReportGroup | null => {
  const lower = (catName || '').toLowerCase().trim();
  // Teks lama "tanpa kategori" tetap dikenali di samping istilah barunya
  // "tanpa unit usaha": data lama menyimpan teks itu pada categoryName, dan
  // mengubah pencocoknya saja akan memindahkan pendapatannya ke baris lain
  // tanpa peringatan.
  if (!lower || lower === 'umum' || lower === 'tanpa kategori' || lower === 'tanpa unit usaha') {
    return CategoryReportGroup.TOKO_SOUVENIR;
  }
  if (lower.includes('sewa kostum keluar') || lower.includes('kostum keluar')) return CategoryReportGroup.SEWA_KOSTUM_KELUAR;
  if (lower.includes('taman etnik') || lower.includes('taman') || lower.includes('tiket') || lower.includes('sewa kostum') || lower.includes('kostum')) return CategoryReportGroup.TAMAN_ETNIK;
  if (lower.includes('toko') || lower.includes('souvenir') || lower.includes('sovenir')) return CategoryReportGroup.TOKO_SOUVENIR;
  if (lower.includes('kafe') || lower.includes('cafe') || lower.includes('resto')) return CategoryReportGroup.KAFE_RESTO;
  if (lower.includes('kios')) return CategoryReportGroup.KIOS;
  if (lower.includes('sopendo') || lower.includes('saswar') || lower.includes('edukasi')) return CategoryReportGroup.PAKET_EDUKASI;
  if (lower.includes('fotografer') || lower.includes('foto')) return CategoryReportGroup.JASA_FOTOGRAFER;
  return null;
};

const findCategory = (catName: string, categories?: Category[]): Category | undefined => {
  if (!categories || categories.length === 0) return undefined;
  const lower = (catName || '').toLowerCase().trim();
  return categories.find(c => (c.name || '').toLowerCase().trim() === lower);
};

/**
 * Nama baris laporan untuk sebuah unit usaha.
 *
 * Unit usaha yang tidak dikenali tetap mengembalikan namanya sendiri,
 * sehingga muncul sebagai baris baru pada laporan — persis seperti
 * perilaku lama.
 */
export const resolveReportRowName = (catName: string, categories?: Category[]): string => {
  const explicit = findCategory(catName, categories)?.reportGroup;
  if (explicit) return REPORT_GROUP_LABEL[explicit];

  const legacy = legacyGroupFromName(catName);
  if (legacy) return REPORT_GROUP_LABEL[legacy];

  return catName;
};

/** Kelompok laporan sebagai nilai enum, untuk kebutuhan selain pencetakan. */
export const resolveReportGroup = (catName: string, categories?: Category[]): CategoryReportGroup => {
  const explicit = findCategory(catName, categories)?.reportGroup;
  if (explicit) return explicit;
  return legacyGroupFromName(catName) ?? CategoryReportGroup.LAINNYA;
};

/**
 * Kata yang menandakan sebuah produk atau unit usaha BUKAN tiket masuk,
 * walau diletakkan di unit usaha tiket.
 *
 * Paket Tour / Edukasi dan Sewa Kostum sudah dihapus dari pendataan
 * kunjungan, tapi pengenalannya TIDAK boleh ikut dihapus. Dulu kostum
 * dikenali sebagai jenis tersendiri justru supaya tidak terbaca sebagai
 * tiket: produk "Sewa Kostum" yang dititipkan di unit usaha "Taman Etnik"
 * akan mewarisi jenis unit usahanya, dan 3 tiket + 3 kostum terhitung
 * 6 pengunjung padahal orangnya tiga. Kini kata-kata ini mengembalikan
 * "bukan kunjungan", bukan jenis layanan.
 */
const BUKAN_MASUK = [
  'kostum',
  'paket', 'tour', 'edukasi', 'sopendo', 'saswar',
  'homestay', 'penginapan', 'kamar',
];

export const bukanLayananMasuk = (nama: string): boolean => {
  const n = (nama || '').toLowerCase();
  return BUKAN_MASUK.some((k) => n.includes(k));
};

/**
 * Nama yang SECARA EKSPLISIT menyebut tarif/tiket masuk. Nama sejelas
 * ini tidak mungkin salah baca, jadi dihitung di unit usaha mana pun —
 * petugas tidak perlu menyetel unit usahanya lebih dulu.
 */
const layananMasukEksplisit = (nama: string): VisitorServiceType | null => {
  const n = (nama || '').toLowerCase();
  if (n.includes('tarif masuk')) return VisitorServiceType.TARIF_MASUK;
  if (n.includes('tiket masuk')) return VisitorServiceType.TIKET_MASUK;
  return null;
};

/** Pencocokan nama warisan untuk layanan kunjungan. */
export const legacyVisitorServiceFromName = (catName: string): VisitorServiceType | null => {
  const cat = (catName || '').toLowerCase();
  if (bukanLayananMasuk(cat)) return null;
  // "tarif" diperiksa lebih dulu: "Tarif Masuk" juga memuat kata "masuk".
  if (cat.includes('tarif')) return VisitorServiceType.TARIF_MASUK;
  if (cat.includes('tiket') || cat.includes('taman') || cat.includes('masuk')) return VisitorServiceType.TIKET_MASUK;
  return null;
};

/**
 * Jenis layanan kunjungan untuk sebuah item, atau null bila penjualannya
 * tidak dihitung sebagai pengunjung.
 *
 * Yang dihitung hanya Tiket Masuk dan Tarif Masuk, dan keduanya diinput
 * sesuai jumlah orang. Urutan pemeriksaannya disengaja:
 *
 *   1. unit usaha yang SENGAJA disetel "bukan kunjungan" → tidak dihitung
 *   2. produk kostum / paket / homestay → tidak dihitung, di unit usaha
 *      mana pun
 *   3. produk bernama "tarif masuk" / "tiket masuk" → dihitung, di unit
 *      usaha mana pun
 *   4. selebihnya mengikuti unit usahanya
 */
export const resolveVisitorService = (
  catName: string,
  categories?: Category[],
  itemName?: string,
): VisitorServiceType | null => {
  const found = findCategory(catName, categories);

  // 1. Pengaturan admin yang eksplisit menang atas tebakan nama.
  if (found && 'visitorService' in found && !found.visitorService) return null;

  // 2.
  if (itemName && bukanLayananMasuk(itemName)) return null;

  // 3.
  const eksplisit = layananMasukEksplisit(itemName || '');
  if (eksplisit) return eksplisit;

  // 4. Unit usaha yang disetel ke jenis yang sudah dihapus (mis. Paket
  //    Tour) diperlakukan sebagai bukan kunjungan.
  let dariKategori: VisitorServiceType | null;
  if (found && found.visitorService) {
    dariKategori = adalahLayananKunjungan(found.visitorService) ? found.visitorService : null;
  } else {
    dariKategori = legacyVisitorServiceFromName(catName);
  }

  // Nama produk TIDAK boleh memunculkan layanan dari ketiadaan: menu
  // "Paket Nasi Goreng" di unit usaha Kafe & Resto bukan kunjungan.
  if (!dariKategori) return null;

  // Di unit usaha kunjungan, nama produk mempertajam jenisnya: "Tarif
  // Dewasa" di unit usaha Taman Etnik adalah tarif masuk, bukan tiket.
  if (itemName) {
    const dariNama = legacyVisitorServiceFromName(itemName);
    if (dariNama) return dariNama;
  }

  return dariKategori;
};
