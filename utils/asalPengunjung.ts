/**
 * Asal daerah pengunjung — WAJIB diisi saat tiket dijual.
 *
 * Dulu formulir Data Pengunjung muncul SETELAH transaksi tersimpan dan
 * bisa dilewati. Hari yang tiketnya terjual tanpa pendataan akhirnya
 * hanya bisa direkam sebagai estimasi berasal "BELUM DIDATA", sehingga
 * laporan kunjungan kehilangan asal daerahnya. Kini kasir mengisi data
 * ini SEBELUM pembayaran disimpan (lihat screens/POS.tsx), dan fungsi
 * di sini memastikan isiannya benar-benar asal daerah, bukan tanda
 * "belum tahu".
 */
import { COMMON_COUNTRIES, INDONESIAN_PROVINCES, VisitorOrigin } from '../types';
import { ESTIMATE_UNKNOWN_REGION } from './visitorEstimate';

export type HasilAsal = { asal: string } | { pesan: string };

const rapat = (s: string) => s.trim().replace(/\s+/g, ' ');
const kunci = (s: string) => rapat(s).toLowerCase().replace(/^provinsi\s+/, '').replace(/[.]/g, '');

/** Sebutan sehari-hari → nama resmi provinsi. */
const ALIAS_PROVINSI: Record<string, string> = {
  'jakarta': 'DKI Jakarta',
  'dki': 'DKI Jakarta',
  'yogyakarta': 'DI Yogyakarta',
  'jogja': 'DI Yogyakarta',
  'jogjakarta': 'DI Yogyakarta',
  'diy': 'DI Yogyakarta',
  'ntt': 'Nusa Tenggara Timur',
  'ntb': 'Nusa Tenggara Barat',
  'babel': 'Kepulauan Bangka Belitung',
  'bangka belitung': 'Kepulauan Bangka Belitung',
  'kepri': 'Kepulauan Riau',
  'pbd': 'Papua Barat Daya',
  'sumut': 'Sumatera Utara',
  'sumbar': 'Sumatera Barat',
  'sumsel': 'Sumatera Selatan',
  'jabar': 'Jawa Barat',
  'jateng': 'Jawa Tengah',
  'jatim': 'Jawa Timur',
  'kalbar': 'Kalimantan Barat',
  'kalteng': 'Kalimantan Tengah',
  'kalsel': 'Kalimantan Selatan',
  'kaltim': 'Kalimantan Timur',
  'kaltara': 'Kalimantan Utara',
  'sulut': 'Sulawesi Utara',
  'sulteng': 'Sulawesi Tengah',
  'sulbar': 'Sulawesi Barat',
  'sulsel': 'Sulawesi Selatan',
  'sultra': 'Sulawesi Tenggara',
};

/** Isian yang berarti "tidak tahu" — justru yang ingin dihapus dari laporan. */
const BUKAN_ASAL = /^(-+|\?+|belum.*|tidak tahu|tdk tahu|tidak diketahui|n\/?a|null|undefined|kosong|lain-?lain|lainnya)$/i;

export function periksaAsal(jenis: VisitorOrigin, teks: string): HasilAsal {
  const isian = rapat(teks || '');
  if (!isian) {
    return {
      pesan: jenis === VisitorOrigin.NUSANTARA
        ? 'Provinsi asal wajib diisi. Tanyakan ke tamu sebelum pembayaran.'
        : 'Negara asal wajib diisi. Tanyakan ke tamu sebelum pembayaran.',
    };
  }
  if (BUKAN_ASAL.test(isian) || isian.toUpperCase() === ESTIMATE_UNKNOWN_REGION) {
    return { pesan: 'Isi asal daerah yang sebenarnya — tanyakan langsung ke tamu.' };
  }

  if (jenis === VisitorOrigin.NUSANTARA) {
    const k = kunci(isian);
    const resmi = INDONESIAN_PROVINCES.find((p) => p.toLowerCase() === k) ?? ALIAS_PROVINSI[k];
    if (resmi) return { asal: resmi };
    if (COMMON_COUNTRIES.some((c) => c.toLowerCase() === k)) {
      return { pesan: `"${isian}" adalah negara. Pilih Mancanegara bila tamu dari luar negeri.` };
    }
    return { pesan: `"${isian}" bukan nama provinsi. Pilih provinsi dari daftar (contoh: Papua Barat Daya, Jawa Timur).` };
  }

  // Mancanegara: daftar negara hanya saran, ketikan bebas tetap boleh.
  const k = kunci(isian);
  if (k === 'indonesia' || INDONESIAN_PROVINCES.some((p) => p.toLowerCase() === k)) {
    return { pesan: 'Tamu dari Indonesia dicatat sebagai Nusantara, dengan provinsi asalnya.' };
  }
  if (!/\p{L}{3,}/u.test(isian)) {
    return { pesan: `"${isian}" bukan nama negara. Ketik nama negara asal tamu.` };
  }
  return { asal: COMMON_COUNTRIES.find((c) => c.toLowerCase() === k) ?? isian };
}

/**
 * Penanda isi tiket di keranjang. Data pengunjung yang diisi untuk satu
 * keranjang hanya berlaku selama tiketnya tidak berubah; kalau kasir
 * kembali dan menambah/mengurangi tiket, formulir diminta lagi.
 */
export const tandaTiketKeranjang = (info: { suggestedPax: number; soldSummary: string }) =>
  `${info.suggestedPax}|${info.soldSummary}`;

/**
 * Jumlah pengunjung dari tiket: SATU Tiket Masuk / Tarif Masuk = SATU
 * orang. Tidak diketik kasir, supaya jumlah orang di laporan selalu sama
 * dengan jumlah tiket yang terjual. Tiket anak dikenali dari namanya
 * (lihat isChildTicketName); sisanya dewasa.
 */
export function paxDariTiket(info: { suggestedPax?: number; suggestedChild?: number }) {
  const paxTotal = Math.max(0, Math.floor(Number(info.suggestedPax) || 0));
  const paxChild = Math.min(paxTotal, Math.max(0, Math.floor(Number(info.suggestedChild) || 0)));
  return { paxTotal, paxAdult: paxTotal - paxChild, paxChild };
}

/**
 * Satu transaksi bisa berisi tamu dari beberapa daerah. Setiap asal
 * dicatat sebagai satu VisitorLog (faktur yang sama), karena laporan
 * menjumlahkan pengunjung per catatan per asal.
 *
 * Asal pertama TIDAK diatur kasir: ia selalu mendapat SISA tiket. Dengan
 * begitu jumlah semua asal selalu tepat sama dengan jumlah tiket.
 */
export interface BagianAsal { dewasa: number; anak: number }

/** Sisa untuk asal pertama setelah asal lain diambil; null bila tidak sah. */
export function sisaAsalPertama(
  tiket: { paxAdult: number; paxChild: number },
  lainnya: BagianAsal[],
): BagianAsal | null {
  const dewasa = tiket.paxAdult - lainnya.reduce((n, b) => n + b.dewasa, 0);
  const anak = tiket.paxChild - lainnya.reduce((n, b) => n + b.anak, 0);
  const sah = dewasa >= 0 && anak >= 0 && dewasa + anak >= 1
    && lainnya.every((b) => b.dewasa >= 0 && b.anak >= 0 && b.dewasa + b.anak >= 1);
  return sah ? { dewasa, anak } : null;
}

/**
 * Pendapatan tiket dibagi per asal menurut harga tiket yang sebenarnya:
 * tiket anak biasanya lebih murah, jadi asal yang berisi anak mendapat
 * bagian lebih kecil. Dibulatkan ke rupiah; selisih pembulatan masuk ke
 * asal pertama. Jumlahnya selalu sama persis dengan pendapatan tiket
 * transaksi, supaya laporan yang menjumlahkan ticketRevenue per catatan
 * tidak menghitung dobel.
 */
export function bagiPendapatan(
  total: number,
  tiket: { paxAdult: number; paxChild: number; pendapatanAnak?: number },
  bagian: BagianAsal[],
): number[] {
  if (!total || bagian.length === 0) return bagian.map(() => 0);
  const anakRp = Math.min(total, Math.max(0, tiket.pendapatanAnak || 0));
  const hargaDewasa = tiket.paxAdult > 0 ? (total - anakRp) / tiket.paxAdult : 0;
  const hargaAnak = tiket.paxChild > 0 ? anakRp / tiket.paxChild : 0;
  let bobot = bagian.map((b) => b.dewasa * hargaDewasa + b.anak * hargaAnak);
  // Tiket gratis atau data harga tidak lengkap → bagi per orang saja.
  if (bobot.reduce((a, b) => a + b, 0) <= 0) bobot = bagian.map((b) => b.dewasa + b.anak);
  const semua = bobot.reduce((a, b) => a + b, 0);
  if (semua <= 0) return bagian.map(() => 0);
  const hasil = bobot.map((w) => Math.floor((total * w) / semua));
  hasil[0] += total - hasil.reduce((a, b) => a + b, 0);
  return hasil;
}
