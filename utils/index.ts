import { Product } from "../types";

/* ==========================================================================
 * STANDAR PENULISAN NOMINAL & RUPIAH — lihat docs/STANDAR_NOMINAL.md
 *
 *   Rupiah      : "Rp 1.500.000"   (Rp + spasi, titik pemisah ribuan, tanpa ",00")
 *   Negatif     : "-Rp 50.000"     (minus di depan "Rp")
 *   Angka biasa : "1.250"          (titik pemisah ribuan)
 *   Desimal     : "12,5"           (KOMA pemisah desimal — titik selalu ribuan)
 *   Persen      : "12,5%"
 *   Ringkas     : "Rp 1,5 jt", "Rp 250 rb", "Rp 2 M" (hanya sumbu grafik)
 *
 * Semua layar, struk, PDF, dan pesan WhatsApp WAJIB memakai fungsi di
 * bawah ini. Dijaga oleh tests/standar-nominal.ts.
 * ========================================================================== */

/** Sisipkan titik pemisah ribuan pada deretan digit: "1500000" → "1.500.000". */
const titikRibuan = (digit: string): string => digit.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

const keAngka = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined || v === '') return NaN;
  return typeof v === 'number' ? v : Number(v);
};

/**
 * Format angka atau nominal uang ke standar mata uang Rupiah (Rp)
 * dengan tanda titik (.) sebagai pemisah ribuan.
 * Contoh: 10000 -> "Rp 10.000", -50000 -> "-Rp 50.000", 0 -> "Rp 0"
 * Rupiah tidak memakai sen: nilai dibulatkan ke rupiah terdekat.
 */
export const formatIDR = (amount: number | string | null | undefined): string => {
  const num = keAngka(amount);
  if (!Number.isFinite(num)) return 'Rp 0';
  // Dibulatkan DULU baru dicek tandanya, supaya -0,4 tertulis "Rp 0",
  // bukan "-Rp 0".
  const bulat = Math.round(num);
  return `${bulat < 0 ? '-Rp ' : 'Rp '}${titikRibuan(String(Math.abs(bulat)))}`;
};

/**
 * Format angka umum (kuantitas, unit stok, transaksi) dengan titik (.) sebagai pemisah ribuan
 * dan koma (,) sebagai pemisah desimal jika ada.
 * Contoh: 10000 -> "10.000", 1234.5 -> "1.234,5"
 */
export const formatNumber = (amount: number | string | null | undefined, decimals?: number): string => {
  const num = keAngka(amount);
  if (!Number.isFinite(num)) return '0';

  if (decimals !== undefined && decimals > 0) {
    const fixed = Math.abs(num).toFixed(decimals);
    const [intPart, decPart] = fixed.split('.');
    const nol = /^0+$/.test(intPart) && /^0+$/.test(decPart);
    return `${num < 0 && !nol ? '-' : ''}${titikRibuan(intPart)},${decPart}`;
  }

  const bulat = Math.round(num);
  return `${bulat < 0 ? '-' : ''}${titikRibuan(String(Math.abs(bulat)))}`;
};

/**
 * Persentase dengan koma desimal: 12.5 → "12,5%", 40 → "40,0%".
 * Pengganti `x.toFixed(1) + '%'` yang menulis "12.5%" — titik di situ
 * terbaca sebagai pemisah ribuan.
 */
export const formatPersen = (nilai: number | string | null | undefined, desimal = 1): string =>
  `${formatNumber(Number.isFinite(keAngka(nilai)) ? nilai : 0, desimal)}%`;

/**
 * Rupiah ringkas untuk ruang sempit (sumbu grafik):
 * 950 → "Rp 950", 250000 → "Rp 250 rb", 1500000 → "Rp 1,5 jt",
 * 2000000000 → "Rp 2 M", 3500000000000 → "Rp 3,5 T".
 * Jangan dipakai untuk angka yang harus dicocokkan (struk, setoran).
 */
export const formatIDRRingkas = (amount: number | string | null | undefined): string => {
  const num = keAngka(amount);
  if (!Number.isFinite(num) || Math.round(num) === 0) return 'Rp 0';
  const tanda = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  const satuan: Array<[number, string]> = [[1e12, 'T'], [1e9, 'M'], [1e6, 'jt'], [1e3, 'rb']];
  for (const [batas, nama] of satuan) {
    // 999.999 dibulatkan menjadi "1 jt", bukan "1.000 rb".
    if (abs >= batas || (nama !== 'rb' && Math.round((abs / batas) * 10) >= 10)) {
      const nilai = Math.round((abs / batas) * 10) / 10;
      const teks = Number.isInteger(nilai) ? titikRibuan(String(nilai)) : formatNumber(nilai, 1);
      return `${tanda}Rp ${teks} ${nama}`;
    }
  }
  return `${tanda}Rp ${Math.round(abs)}`;
};

/**
 * Baca nominal yang diketik pengguna: "Rp 1.500.000" / "1.500.000" / "1500000" → 1500000.
 * Hanya digit yang dipakai (titik ribuan dibuang). Kosong → 0.
 */
export const angkaNominal = (teks: string | number | null | undefined): number => {
  if (typeof teks === 'number') return Number.isFinite(teks) ? teks : 0;
  const digit = String(teks ?? '').replace(/\D/g, '');
  return digit ? Number(digit) : 0;
};

/**
 * Isi kolom input nominal saat diketik: 1500000 / "1500000" → "1.500.000".
 * Kosong tetap kosong (supaya placeholder "0" terlihat).
 */
export const tampilNominalInput = (nilai: string | number | null | undefined): string => {
  if (nilai === null || nilai === undefined || nilai === '') return '';
  const digit = typeof nilai === 'number'
    ? (Number.isFinite(nilai) ? String(Math.round(Math.abs(nilai))) : '')
    : String(nilai).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  return digit ? titikRibuan(digit) : '';
};

export const formatDate = (dateString: string): string => {
  if (!dateString) return '-';
  // Diurai sebagai waktu toko. Dulu `new Date(str.replace(' ', 'T'))`,
  // yang membaca string tanpa zona sebagai jam PERANGKAT — jamnya bergeser
  // dua jam di perangkat ber-WIB, sembilan jam di server.
  const d = parseWaktuToko(dateString);
  if (isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jayapura'
  }).format(d);
};

export const formatDateDateOnly = (dateString: string): string => {
  if (!dateString) return '-';
  // Diurai sebagai waktu toko. Dulu `new Date(str.replace(' ', 'T'))`,
  // yang membaca string tanpa zona sebagai jam PERANGKAT — jamnya bergeser
  // dua jam di perangkat ber-WIB, sembilan jam di server.
  const d = parseWaktuToko(dateString);
  if (isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Jayapura'
  }).format(d);
};

export const formatTimeOnly = (dateString: string): string => {
  if (!dateString) return '-';
  // Diurai sebagai waktu toko. Dulu `new Date(str.replace(' ', 'T'))`,
  // yang membaca string tanpa zona sebagai jam PERANGKAT — jamnya bergeser
  // dua jam di perangkat ber-WIB, sembilan jam di server.
  const d = parseWaktuToko(dateString);
  if (isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jayapura'
  }).format(d) + ' WIT';
};



export const formatPaymentMethod = (method?: string): string => {
  if (!method) return '-';
  if (method === 'TEMPO' || method === 'BON') return 'BON / HUTANG';
  return method;
};

export const generateId = (): string => {
  return Math.random().toString(36).substr(2, 9);
};

export const generateUUID = (): string => {
  if (typeof crypto !== 'undefined') {
    // Modern secure method
    if (crypto.randomUUID) {
      return crypto.randomUUID();
    }
    // Fallback for slightly older browsers that have crypto but not randomUUID
    if (crypto.getRandomValues) {
      const buff = new Uint8Array(16);
      crypto.getRandomValues(buff);
      buff[6] = (buff[6] & 0x0f) | 0x40; // Version 4
      buff[8] = (buff[8] & 0x3f) | 0x80; // Variant 10
      return [...buff].map((b, i) => {
        const hex = b.toString(16).padStart(2, '0');
        return (i === 4 || i === 6 || i === 8 || i === 10) ? '-' + hex : hex;
      }).join('');
    }
  }

  // Final fallback (should ideally throw error in security-critical apps, but keeping for compatibility if really needed)
  console.warn("Secure crypto not available. Using weak random fallback.");
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

export const generateSKU = (): string => {
  // Simple timestamp based SKU + random 3 digits
  const now = new Date();
  const timePart = now.getTime().toString().slice(-6);
  const randomPart = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
  return `899${timePart}${randomPart}`;
};

/**
 * Zona waktu operasional toko (Sorong, Papua Barat Daya = WIT, UTC+9).
 * Dipakai eksplisit supaya timestamp tidak bergantung pada setelan jam
 * perangkat — admin yang membuka aplikasi dari Jakarta (WIB) sebelumnya
 * menghasilkan tanggal yang bergeser dua jam dari kasir.
 */
export const STORE_TIME_ZONE = 'Asia/Jayapura';

/**
 * Satu-satunya format tanggal yang boleh disimpan: "YYYY-MM-DD HH:mm:ss"
 * pada zona waktu toko.
 *
 * Kenapa bukan ISO 8601 UTC: Firestore membandingkan string mentah, dan
 * laporan di sini selalu per hari kerja setempat. Dengan UTC, retur
 * sebelum jam 09:00 WIT tercatat di tanggal kalender sebelumnya, sehingga
 * tutup buku harian tidak cocok.
 *
 * Format ini juga urut secara leksikografis, jadi bisa langsung dipakai
 * untuk query rentang di Firestore (lihat getTransactionsByDateRange).
 *
 * PENTING: jangan pernah menyimpan `new Date().toISOString()` ke field
 * `date`. Mencampur kedua format membuat query rentang salah, karena
 * spasi (0x20) lebih kecil daripada 'T' (0x54) dalam urutan string.
 */
export const toCanonicalDate = (date: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: STORE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  // en-CA memberi hour "24" untuk tengah malam pada sebagian runtime.
  const hour = get('hour') === '24' ? '00' : get('hour');

  return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}:${get('second')}`;
};

/** Bagian tanggal saja dari format kanonik: "YYYY-MM-DD". */
export const toCanonicalDay = (date: Date = new Date()): string =>
  toCanonicalDate(date).slice(0, 10);

// ─── Waktu toko (WIT) yang tidak bergantung pada jam perangkat ─────────
//
// Tanggal tersimpan berformat "YYYY-MM-DD HH:mm:ss" pada WIT, TANPA
// keterangan zona waktu. `new Date("2026-11-30 10:00:00")` menguraikan
// string seperti itu sebagai jam PERANGKAT: benar di HP yang disetel
// WIT, bergeser dua jam di laptop ber-WIB, sembilan jam di server
// (Vercel berjalan di UTC). Begitu pula `getHours()`, `getDate()`, dan
// `new Date(tahun, bulan, tanggal)` — semuanya membaca jam perangkat.
//
// Fungsi-fungsi di bawah menafsirkan dan menyusun waktu sebagai WIT di
// perangkat mana pun. WIT tidak punya musim panas: offsetnya SELALU
// +09:00, jadi pergeseran tetap ini tepat — tanpa basis data zona waktu.
// Lihat tests/waktu-toko.ts, yang dijalankan di bawah tiga zona waktu
// perangkat berbeda dan harus memberi hasil yang sama persis.

const OFFSET_TOKO_MS = 9 * 60 * 60 * 1000;
const OFFSET_TOKO = '+09:00';

/**
 * Urai nilai tanggal apa pun sebagai WAKTU TOKO.
 *
 *   "2026-11-30 10:00:00"       → 10:00 WIT (format kanonik)
 *   "2026-11-30T10:00:00"       → 10:00 WIT (tanpa offset = waktu toko)
 *   "2026-11-30"                → 00:00 WIT (bukan tengah malam UTC,
 *                                 yang dipakai `new Date()` untuk ini)
 *   "2026-11-30T01:00:00.000Z"  → instan itu apa adanya (sudah ber-zona)
 *   Date / angka / Timestamp    → instan itu apa adanya
 *
 * Mengembalikan Date tidak valid (bukan melempar) untuk masukan rusak,
 * supaya pemanggil yang sudah memeriksa isNaN(getTime()) tetap bekerja.
 */
export const parseWaktuToko = (nilai: unknown): Date => {
  if (nilai instanceof Date) return new Date(nilai.getTime());
  if (typeof nilai === 'number') return new Date(nilai);
  if (nilai && typeof nilai === 'object' && typeof (nilai as { toDate?: unknown }).toDate === 'function') {
    return (nilai as { toDate: () => Date }).toDate();
  }
  // Timestamp Firestore yang sudah diserialisasi (mis. lewat JSON):
  // tinggal { seconds, nanoseconds } tanpa method toDate().
  if (nilai && typeof nilai === 'object' && typeof (nilai as { seconds?: unknown }).seconds === 'number') {
    const { seconds, nanoseconds = 0 } = nilai as { seconds: number; nanoseconds?: number };
    return new Date(seconds * 1000 + Math.floor(nanoseconds / 1e6));
  }
  if (typeof nilai !== 'string') return new Date(NaN);

  const s = nilai.trim();
  if (!s) return new Date(NaN);

  // Sudah membawa zona waktu sendiri: Z, +09:00, -0500, dst.
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) return new Date(s);

  // Hanya tanggal.
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(`${s}T00:00:00${OFFSET_TOKO}`);

  // Tanggal + jam tanpa zona: dianggap waktu toko.
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)$/);
  if (m) {
    const jam = m[2].length === 5 ? `${m[2]}:00` : m[2];
    return new Date(`${m[1]}T${jam}${OFFSET_TOKO}`);
  }

  return new Date(s);
};

/** Hari kerja toko ("YYYY-MM-DD", WIT) dari nilai tanggal apa pun. */
export const hariToko = (nilai: unknown): string => {
  const d = parseWaktuToko(nilai);
  return Number.isNaN(d.getTime()) ? '' : toCanonicalDay(d);
};

/** Milidetik sejak epoch — untuk mengurutkan; tanggal rusak menjadi 0. */
export const waktuMs = (nilai: unknown): number => {
  const t = parseWaktuToko(nilai).getTime();
  return Number.isNaN(t) ? 0 : t;
};

/**
 * Komponen kalender pada WIT — pengganti getFullYear(), getMonth(),
 * getDate(), getHours(), getMinutes(), getDay() yang membaca jam
 * perangkat. `bulan` 0–11 dan `hari` 0 = Minggu, sama seperti Date.
 */
export const bagianWaktuToko = (nilai: unknown = new Date()) => {
  const d = new Date(parseWaktuToko(nilai).getTime() + OFFSET_TOKO_MS);
  return {
    tahun: d.getUTCFullYear(),
    bulan: d.getUTCMonth(),
    tanggal: d.getUTCDate(),
    jam: d.getUTCHours(),
    menit: d.getUTCMinutes(),
    detik: d.getUTCSeconds(),
    hari: d.getUTCDay(),
  };
};

/**
 * Susun instan dari komponen kalender WIT — pengganti
 * `new Date(tahun, bulan, tanggal, jam, ...)` yang memakai jam perangkat.
 * Melimpah seperti Date: tanggal 0 = hari terakhir bulan sebelumnya.
 */
export const waktuToko = (
  tahun: number, bulan: number, tanggal = 1,
  jam = 0, menit = 0, detik = 0, ms = 0,
): Date => new Date(Date.UTC(tahun, bulan, tanggal, jam, menit, detik, ms) - OFFSET_TOKO_MS);

/**
 * Pukul 00:00:00.000 WIT pada hari toko yang memuat `nilai`.
 * Pengganti `d.setHours(0, 0, 0, 0)`, yang menyetel tengah malam
 * PERANGKAT — di laptop ber-WIB itu pukul 02:00 WIT.
 */
export const awalHariToko = (nilai: unknown = new Date()): Date => {
  const b = bagianWaktuToko(nilai);
  return waktuToko(b.tahun, b.bulan, b.tanggal);
};

/** Pukul 23:59:59.999 WIT pada hari toko yang memuat `nilai`. */
export const akhirHariToko = (nilai: unknown = new Date()): Date => {
  const b = bagianWaktuToko(nilai);
  return waktuToko(b.tahun, b.bulan, b.tanggal, 23, 59, 59, 999);
};

/**
 * Geser `nilai` sejumlah hari. Tepat karena WIT tidak punya musim panas:
 * satu hari toko selalu 24 jam.
 */
export const tambahHari = (nilai: unknown, hari: number): Date =>
  new Date(parseWaktuToko(nilai).getTime() + hari * 24 * 60 * 60 * 1000);

/**
 * Batas query untuk satu rentang hari, inklusif di kedua ujung.
 *
 * Batas atas WAJIB memakai " 23:59:59", bukan tanggalnya saja:
 * "2026-10-31 08:00:00" <= "2026-10-31" bernilai false, sehingga batas
 * tanggal-saja membuang seluruh transaksi di hari terakhir rentang.
 */
/**
 * Batas rentang tanggal untuk query Firestore, yang membandingkan
 * `date` sebagai STRING MENTAH.
 *
 * Batasnya sengaja dibuat lebih longgar daripada format kanonik
 * "YYYY-MM-DD HH:mm:ss", supaya baris lama yang tersimpan dalam format
 * ISO ("2026-08-31T14:00:00.000Z") ikut terjaring:
 *
 * - Awal memakai tanggalnya saja. "2026-08-01" lebih kecil daripada
 *   "2026-08-01 08:00:00" maupun "2026-08-01T08:00:00Z", jadi keduanya
 *   masuk. Memakai "...-01 00:00:00" seperti sebelumnya justru
 *   MEMBUANG baris yang hanya berisi tanggal tanpa jam.
 * - Akhir memakai "T23:59:59.999Z". Spasi (0x20) lebih kecil daripada
 *   "T" (0x54), sehingga "2026-08-31 23:59:59" tetap masuk, sekaligus
 *   menampung baris ISO di hari terakhir — yang pada batas lama
 *   "...-31 23:59:59" selalu terlewat, karena "T" > " ".
 *
 * Akibat batas lama itu, transaksi pada HARI TERAKHIR rentang bisa
 * hilang dari laporan tanpa error apa pun.
 */
/**
 * Rentang hari dengan bantalan di kedua sisi.
 *
 * Dipakai layar yang bekerja pada SATU hari tapi menyaring ulang
 * hasilnya di kode, seperti Berita Acara.
 *
 * Kenapa perlu bantalan: pencocok tanggal di layar itu tidak hanya
 * membandingkan awalan string, tapi juga mem-parse nilainya. Sebuah
 * baris berstempel "2026-09-07T20:00:00Z" jatuh pada 8 September waktu
 * Jayapura (+09), sehingga layar menganggapnya milik tanggal 8 —
 * sementara kueri rentang yang membandingkan string mentah tidak akan
 * mengembalikannya untuk tanggal 8, karena stringnya diawali "2026-09-07".
 *
 * Membatasi tepat satu hari karena itu bisa MENGHILANGKAN penjualan dari
 * setoran, tanpa error apa pun. Mengambil sehari di kiri dan kanan
 * menutup seluruh pergeseran zona waktu yang mungkin (maksimal ±14 jam),
 * dan penyaringan presisinya tetap dilakukan di kode seperti sebelumnya.
 *
 * Tiga hari tetap jauh lebih murah daripada seluruh riwayat.
 */
export const dayWindow = (day: string, padDays = 1) => {
  const inti = (day || '').slice(0, 10);
  const geser = (arah: number) => {
    const d = new Date(`${inti}T12:00:00Z`); // tengah hari: aman dari DST
    if (Number.isNaN(d.getTime())) return inti;
    d.setUTCDate(d.getUTCDate() + arah * padDays);
    return d.toISOString().slice(0, 10);
  };
  return { dari: geser(-1), sampai: geser(1) };
};

/**
 * Berapa hari ke belakang yang dimuat layar riwayat secara bawaan.
 *
 * Sebelumnya layar riwayat membuka dengan tanggal KOSONG, yang berarti
 * "semua" — setiap kali dibuka, seluruh koleksi transaksi diunduh, dan
 * koleksi itu bertambah setiap hari. Di paket Spark kuotanya 50.000
 * baca per hari; dengan beberapa ribu transaksi, satu layar yang dibuka
 * belasan kali sehari sudah menghabiskan sebagian besarnya.
 *
 * Tiga puluh hari, bukan "bulan berjalan": pada tanggal 1 pagi, "bulan
 * berjalan" hanya berisi beberapa jam, dan riwayat kemarin tiba-tiba
 * lenyap dari layar. Tiga puluh hari selalu memberi sebulan penuh.
 */
/**
 * Buang gambar dari setiap item sebelum transaksi atau open bill disimpan.
 *
 * Keranjang dibangun dengan `{ ...product, qty, finalPrice }`, sehingga
 * gambar produk — base64 150×150, sekitar 7–20 KB — ikut tersalin ke
 * SETIAP baris barang di SETIAP transaksi. Data transaksinya sendiri
 * hanya sekitar 1 KB, jadi gambar itu yang membuat koleksi transaksi
 * membengkak menuju batas 1 GiB paket Spark. Tidak ada satu layar pun
 * yang membaca gambar dari item transaksi: struk, riwayat, dan laporan
 * memakai nama, qty, dan harga; gambar di layar Kasir diambil dari
 * produk, bukan dari keranjang.
 *
 * Field `image` dibuang seluruhnya, tidak dikosongkan — string kosong
 * pun tetap memakan ruang di setiap baris.
 */
export const tanpaGambarItem = <T extends { items?: unknown }>(dokumen: T): T => {
  if (!dokumen || !Array.isArray(dokumen.items)) return dokumen;
  return {
    ...dokumen,
    items: dokumen.items.map((item: unknown) => {
      if (!item || typeof item !== 'object' || !('image' in item)) return item;
      const { image: _gambar, ...sisa } = item as Record<string, unknown>;
      return sisa;
    }),
  };
};

export const HARI_RENTANG_BAWAAN = 30;

/** Rentang bawaan: HARI_RENTANG_BAWAAN hari terakhir, s/d hari ini (WIT). */
export const rentangBawaan = (hariIni: string = toCanonicalDay()) => {
  const sampai = hariIni.slice(0, 10);
  const d = new Date(`${sampai}T12:00:00Z`); // tengah hari: aman dari DST
  d.setUTCDate(d.getUTCDate() - (HARI_RENTANG_BAWAAN - 1));
  return { dari: d.toISOString().slice(0, 10), sampai };
};

export const dayRangeBounds = (startDay: string, endDay: string) => ({
  start: startDay.slice(0, 10),
  end: `${endDay.slice(0, 10)}T23:59:59.999Z`,
});

/** @deprecated Pakai toCanonicalDate(). Dipertahankan agar pemanggil lama tetap jalan. */
export const toMySQLDate = (date: Date): string => toCanonicalDate(date);

export const exportToCSV = (filename: string, headers: string[], rows: any[][]) => {
  const customHeaders = [
    ['Kasir REP'],
    ['Yayasan Rumah Etnik Papua'],
    []
  ];

  const csvContent = [
    ...customHeaders.map(e => e.join(',')),
    headers.join(','),
    ...rows.map(e => e.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);

  const finalFilename = filename.startsWith('Laporan_Harian_Kasir_REP_') ? filename : `Laporan_Harian_Kasir_REP_${filename}`;

  link.setAttribute('href', url);
  link.setAttribute('download', finalFilename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export const exportToExcel = (data: any[], fileNamePrefix: string, sheetName: string, cols?: any[]) => {
  import('xlsx').then(XLSX => {
    const worksheet = XLSX.utils.json_to_sheet([]);
    
    // Add custom header for Kasir REP
    XLSX.utils.sheet_add_aoa(worksheet, [
        ["Kasir REP"],
        ["Yayasan Rumah Etnik Papua"],
        []
    ], { origin: "A1" });
    
    XLSX.utils.sheet_add_json(worksheet, data, { origin: "A4", skipHeader: false });

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);

    if (cols && cols.length > 0) {
        worksheet['!cols'] = cols;
    }

    const dateStr = toCanonicalDay();
    let finalPrefix = fileNamePrefix;
    if (!finalPrefix.startsWith('Laporan_Harian_Kasir_REP_')) {
       finalPrefix = 'Laporan_Harian_Kasir_REP_' + finalPrefix;
    }
    const finalName = `${finalPrefix}_${dateStr}.xlsx`;
    XLSX.writeFile(workbook, finalName);
  });
};

export const compressImage = (file: File, size: number = 150): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject('Canvas context not available');
          return;
        }

        // Square crop logic (Cover)
        let width = img.width;
        let height = img.height;
        let x = 0;
        let y = 0;

        if (width > height) {
          // Landscape: Scale height to target size
          const scale = size / height;
          const scaledWidth = width * scale;
          const scaledHeight = size;

          // Center crop x
          x = (size - scaledWidth) / 2;

          canvas.width = size;
          canvas.height = size;
          ctx.drawImage(img, x, 0, scaledWidth, scaledHeight);
        } else {
          // Portrait: Scale width to target size
          const scale = size / width;
          const scaledWidth = size;
          const scaledHeight = height * scale;

          // Center crop y
          y = (size - scaledHeight) / 2;

          canvas.width = size;
          canvas.height = size;
          ctx.drawImage(img, 0, y, scaledWidth, scaledHeight);
        }

        resolve(canvas.toDataURL('image/jpeg', 0.7)); // 0.7 quality
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};