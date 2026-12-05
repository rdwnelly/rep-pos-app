import type { Category, CartItem, Transaction, VisitorLog } from '../types';
import { hariToko } from '../utils';
import {
  TransactionType,
  VisitorOrigin,
  VisitorSegment,
  VisitorServiceType,
} from '../types';
import { resolveVisitorService } from './categoryMapping';

/**
 * Menurunkan jumlah pengunjung dari penjualan tiket.
 *
 * Dipakai dua tempat: POS (saat transaksi berjalan) dan layar Data
 * Pengunjung (merekap periode yang sudah lewat). Keduanya WAJIB memakai
 * rumus yang sama — kalau tidak, angka kunjungan hasil rekap tidak akan
 * cocok dengan yang dicatat kasir pada hari yang sama.
 */

/**
 * HANYA Tiket Masuk dan Tarif Masuk yang menjadi dasar jumlah pengunjung.
 *
 * Keduanya diinput sesuai jumlah orang: satu qty = satu orang yang
 * benar-benar datang. Layanan lain sudah dihapus dari pendataan
 * kunjungan (lihat VisitorServiceType di types.ts), karena tidak satu
 * pun memenuhi syarat itu:
 *
 * - Sewa kostum adalah layanan TAMBAHAN bagi tamu yang sudah masuk.
 *   Menghitungnya berarti menghitung orang yang sama dua kali.
 * - Satu paket tour atau paket edukasi bisa untuk 30 peserta; qty-nya
 *   menghitung paket, bukan orang.
 * - Satu baris homestay berarti malam atau kamar, bukan jumlah tamu.
 */
export const PAX_FROM_QTY: VisitorServiceType[] = [
  VisitorServiceType.TIKET_MASUK,
  VisitorServiceType.TARIF_MASUK,
];

export interface VisitorServiceAnalysis {
  serviceTypes: VisitorServiceType[];
  suggestedPax: number;
  /** Bagian dari suggestedPax yang tiketnya bernama anak (lihat isChildTicketName). */
  suggestedChild: number;
  revenue: number;
  /** Bagian dari revenue yang berasal dari tiket anak. */
  revenueChild: number;
  soldSummary: string;
}

/** Analisis satu keranjang / daftar item transaksi. */
export const analyzeVisitorServices = (
  items: CartItem[],
  categories: Category[],
): VisitorServiceAnalysis => {
  const services = new Set<VisitorServiceType>();
  const terjual: string[] = [];
  let suggestedPax = 0;
  let suggestedChild = 0;
  let revenueChild = 0;
  let revenue = 0;

  items.forEach(item => {
    const jenis = resolveVisitorService(item.categoryName || '', categories, item.name || '');
    if (!jenis) return;

    const qty = Number(item.qty) || 0;
    services.add(jenis);
    revenue += (Number(item.finalPrice) || 0) * qty;
    terjual.push(`${item.name} ×${qty}`);
    if (PAX_FROM_QTY.includes(jenis)) {
      suggestedPax += qty;
      if (isChildTicketName(item.name || '')) {
        suggestedChild += qty;
        revenueChild += (Number(item.finalPrice) || 0) * qty;
      }
    }
  });

  return {
    serviceTypes: [...services],
    suggestedPax,
    suggestedChild,
    revenue,
    revenueChild,
    soldSummary: terjual.join(', '),
  };
};

/**
 * Tiket anak dikenali dari nama produknya. Hanya ini satu-satunya
 * petunjuk dewasa/anak yang ada pada data transaksi; bila penamaan
 * produk tidak membedakannya, seluruh pax dihitung dewasa.
 */
const CHILD_HINTS = ['anak', 'child', 'balita', 'pelajar', 'siswa'];

export const isChildTicketName = (name: string): boolean => {
  const lower = (name || '').toLowerCase();
  return CHILD_HINTS.some(h => lower.includes(h));
};

export interface DailyVisitorEstimate {
  /** "YYYY-MM-DD" */
  day: string;
  /** Pengunjung yang akan dicatat: tiket hari itu DIKURANGI yang sudah dicatat petugas. */
  paxTotal: number;
  paxAdult: number;
  paxChild: number;
  ticketRevenue: number;
  transactionCount: number;
  serviceTypes: VisitorServiceType[];
  /** Ringkasan item tiket yang menjadi dasar angka ini. */
  soldSummary: string;
  /** Seluruh pengunjung menurut tiket yang terjual hari itu. */
  paxFromTickets: number;
  /** Sudah dicatat petugas pada hari itu, di luar baris estimasi. */
  paxAlreadyLogged: number;
  /**
   * Pengunjung pada baris estimasi yang SUDAH tersimpan untuk hari itu
   * (0 bila belum pernah disimpan).
   */
  paxTersimpan: number;
  /**
   * Baris estimasi hari ini perlu ditulis: belum ada, atau angkanya
   * sudah tidak sama dengan hitungan terbaru (ada tiket baru terjual,
   * diretur, atau petugas menambah catatan).
   *
   * paxTotal 0 dengan perluDisimpan true berarti baris yang tersimpan
   * sudah BASI — seluruh tiketnya kini terwakili catatan petugas atau
   * diretur — dan harus DIHAPUS, bukan ditulis: aturan Firestore
   * menolak catatan kunjungan bernilai nol.
   */
  perluDisimpan: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Ambil bagian tanggal dari nilai `date` apa pun yang dipakai aplikasi. */
/**
 * Dulu mengambil 10 karakter pertama dari string apa pun yang diawali
 * tanggal — termasuk string ISO UTC lama ("2026-10-31T20:00:00.000Z"),
 * yang sebenarnya 1 November pukul 05:00 WIT. Sisanya membaca jam
 * perangkat lewat getDate(). Kini hari toko, di perangkat mana pun.
 */
export const dayOf = (value: unknown): string => hariToko(value);

/**
 * Rekap estimasi pengunjung per hari dari transaksi penjualan.
 *
 * Retur dikurangkan, bukan diabaikan: tiket yang dibatalkan berarti
 * tamunya tidak jadi berkunjung.
 */
export const estimateVisitorsFromTransactions = ({
  transactions,
  categories,
  existingLogs = [],
}: {
  transactions: Transaction[];
  categories: Category[];
  existingLogs?: VisitorLog[];
}): DailyVisitorEstimate[] => {
  /**
   * Pengunjung yang SUDAH dicatat petugas per hari.
   *
   * Baris hasil estimasi sendiri sengaja tidak dihitung: id-nya
   * deterministik per hari, jadi penyimpanan ulang memperbarui baris
   * yang sama. Kalau ikut dihitung, setiap penyimpanan ulang akan
   * mengurangi angkanya sendiri sampai habis.
   */
  const loggedPerDay = new Map<string, number>();
  /**
   * Baris estimasi yang SUDAH tersimpan, per hari.
   *
   * Dulu baris ini diabaikan begitu saja, dan akibatnya dua hal salah
   * sekaligus: panel "belum dicatat" tidak pernah kosong walau tombol
   * Lengkapi sudah ditekan, dan "Total Pengunjung" menghitung hari yang
   * sama DUA KALI — sekali dari baris yang tersimpan, sekali lagi dari
   * estimasi yang tetap ditawarkan. 10 pengunjung menjadi 20.
   *
   * Sekarang baris tersimpan tetap tidak MENGURANGI estimasi (alasan di
   * atas masih berlaku), tapi dibandingkan dengannya: hari yang angkanya
   * sudah sama tidak ditawarkan lagi.
   */
  const tersimpanPerHari = new Map<string, Pick<VisitorLog, 'paxTotal' | 'paxAdult' | 'paxChild' | 'ticketRevenue'>>();
  existingLogs.forEach(l => {
    const day = dayOf(l?.date);
    if (!day) return;
    if (l?.source === VISITOR_SOURCE_ESTIMATE) {
      tersimpanPerHari.set(day, {
        paxTotal: Number(l.paxTotal) || 0,
        paxAdult: Number(l.paxAdult) || 0,
        paxChild: Number(l.paxChild) || 0,
        ticketRevenue: Number(l.ticketRevenue) || 0,
      });
      return;
    }
    loggedPerDay.set(day, (loggedPerDay.get(day) || 0) + (Number(l?.paxTotal) || 0));
  });

  const byDay = new Map<string, DailyVisitorEstimate & { services: Set<VisitorServiceType>; sold: string[] }>();

  transactions.forEach(tx => {
    const day = dayOf(tx?.date);
    if (!day || !Array.isArray(tx.items)) return;

    const isReturn = tx.type === TransactionType.RETURN;
    const sign = isReturn ? -1 : 1;

    let paxAdult = 0;
    let paxChild = 0;
    let revenue = 0;
    const services = new Set<VisitorServiceType>();
    const sold: string[] = [];

    tx.items.forEach((item: any) => {
      const jenis = resolveVisitorService(item?.categoryName || '', categories, item?.name || '');
      // Baris estimasi mewakili orang yang masuk lewat tiket, jadi
      // layanan lain tidak ikut — baik jumlah, pendapatan, maupun
      // jenis layanannya.
      if (!jenis || !PAX_FROM_QTY.includes(jenis)) return;

      const qty = Number(item?.qty) || 0;
      if (qty <= 0) return;

      services.add(jenis);
      revenue += (Number(item?.finalPrice) || 0) * qty * sign;
      sold.push(`${item?.name ?? 'Item'} ×${qty}`);

      if (isChildTicketName(item?.name || '')) paxChild += qty * sign;
      else paxAdult += qty * sign;
    });

    if (paxAdult === 0 && paxChild === 0 && revenue === 0) return;

    const entry = byDay.get(day) ?? {
      day,
      paxTotal: 0,
      paxAdult: 0,
      paxChild: 0,
      ticketRevenue: 0,
      transactionCount: 0,
      serviceTypes: [],
      soldSummary: '',
      paxFromTickets: 0,
      paxAlreadyLogged: 0,
      paxTersimpan: 0,
      perluDisimpan: false,
      services: new Set<VisitorServiceType>(),
      sold: [] as string[],
    };

    entry.paxAdult += paxAdult;
    entry.paxChild += paxChild;
    entry.ticketRevenue += revenue;
    entry.transactionCount += 1;
    services.forEach(s => entry.services.add(s));
    entry.sold.push(...sold);
    byDay.set(day, entry);
  });

  // Hari yang hanya punya baris estimasi tersimpan, tanpa tiket lagi
  // (semuanya diretur, atau transaksinya dihapus): tetap diikutkan,
  // supaya baris basinya ketahuan dan bisa dihapus.
  tersimpanPerHari.forEach((_, day) => {
    if (byDay.has(day)) return;
    byDay.set(day, {
      day, paxTotal: 0, paxAdult: 0, paxChild: 0, ticketRevenue: 0,
      transactionCount: 0, serviceTypes: [], soldSummary: '',
      paxFromTickets: 0, paxAlreadyLogged: 0, paxTersimpan: 0, perluDisimpan: false,
      services: new Set<VisitorServiceType>(), sold: [] as string[],
    });
  });

  return Array.from(byDay.values())
    .map(e => {
      // Retur bisa membuat salah satu sisi negatif; angka pengunjung
      // tidak boleh negatif.
      const adultTiket = Math.max(0, e.paxAdult);
      const childTiket = Math.max(0, e.paxChild);
      const paxFromTickets = adultTiket + childTiket;

      // Yang dicatat hanyalah SELISIHNYA terhadap catatan petugas.
      // Melewati hari itu sepenuhnya — seperti perilaku sebelumnya —
      // membuang tiket yang belum terwakili; memasukkan seluruhnya
      // menghitung tamu yang sama dua kali. Selisih menjawab keduanya.
      const paxAlreadyLogged = loggedPerDay.get(e.day) || 0;
      const sisa = Math.max(0, paxFromTickets - paxAlreadyLogged);

      // Rincian usia dibagi menurut proporsi tiketnya, dan sisanya
      // dilimpahkan ke anak supaya jumlahnya persis sama dengan total
      // — syarat keras firestore.rules.
      const adult = paxFromTickets > 0 ? Math.round((sisa * adultTiket) / paxFromTickets) : 0;
      const paxAdultSisa = Math.min(adult, sisa);

      const baru = {
        paxTotal: sisa,
        paxAdult: paxAdultSisa,
        paxChild: sisa - paxAdultSisa,
        ticketRevenue: Math.max(0, e.ticketRevenue),
      };
      const lama = tersimpanPerHari.get(e.day);
      const perluDisimpan = lama
        ? lama.paxTotal !== baru.paxTotal
          || lama.paxAdult !== baru.paxAdult
          || lama.paxChild !== baru.paxChild
          || lama.ticketRevenue !== baru.ticketRevenue
        : baru.paxTotal > 0;

      return {
        day: e.day,
        ...baru,
        transactionCount: e.transactionCount,
        serviceTypes: [...e.services],
        soldSummary: e.sold.slice(0, 6).join(', ') + (e.sold.length > 6 ? `, +${e.sold.length - 6} lainnya` : ''),
        paxFromTickets,
        paxAlreadyLogged,
        paxTersimpan: lama?.paxTotal ?? 0,
        perluDisimpan,
      };
    })
    // Hari tanpa tiket dan tanpa baris tersimpan tidak punya arti apa pun.
    .filter(e => e.paxTotal > 0 || e.paxTersimpan > 0 || e.perluDisimpan)
    .sort((a, b) => a.day.localeCompare(b.day));
};

/** Penanda bahwa baris kunjungan berasal dari estimasi, bukan pencatatan. */
export const VISITOR_SOURCE_ESTIMATE = 'ESTIMASI_TIKET';

/**
 * Asal daerah dan segmentasi TIDAK ADA pada data transaksi, padahal
 * keduanya wajib pada laporan kunjungan. Nilainya diisi penanda
 * eksplisit, bukan ditebak: mengisi "Papua Barat Daya" atau "UMUM"
 * seolah-olah itu fakta akan merusak rekap asal pengunjung tanpa ada
 * yang menyadarinya.
 *
 * Teksnya sengaja pendek dan netral, karena ikut tercetak sebagai
 * baris daerah asal pada laporan resmi yang diserahkan ke instansi.
 */
export const ESTIMATE_UNKNOWN_REGION = 'BELUM DIDATA';

/** Ubah satu baris estimasi harian menjadi dokumen VisitorLog. */
export const estimateToVisitorLog = (
  estimate: DailyVisitorEstimate,
  recordedBy: { id: string; name: string },
): VisitorLog => ({
  // Id deterministik per hari: menyimpan ulang memperbarui baris yang
  // sama, tidak menumpuk duplikat.
  id: `est_${estimate.day}`,
  date: `${estimate.day} 12:00:00`,
  groupName: `Estimasi dari penjualan tiket (${estimate.transactionCount} transaksi)`,
  originType: VisitorOrigin.NUSANTARA,
  originRegion: ESTIMATE_UNKNOWN_REGION,
  segment: VisitorSegment.UMUM,
  paxTotal: estimate.paxTotal,
  paxAdult: estimate.paxAdult,
  paxChild: estimate.paxChild,
  serviceTypes: estimate.serviceTypes,
  ticketRevenue: estimate.ticketRevenue,
  recordedById: recordedBy.id,
  recordedByName: recordedBy.name,
  source: VISITOR_SOURCE_ESTIMATE,
});
