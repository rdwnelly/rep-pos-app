import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
  orderBy,
  increment,
  where,
  documentId,
  onSnapshot,
  limit,
  deleteField,
  FieldValue,
  Unsubscribe,
  type QueryConstraint,
  waitForPendingWrites,
} from "firebase/firestore";
import { db } from "../lib/firebase";
import { dayRangeBounds, dayWindow, waktuMs, tanpaGambarItem } from "../utils";
import { gabungUnik, rujukanHilang } from "../utils/gabungData";
import { queueWrite } from "./syncStatus";
import { jurnalTransaksi, pesanPenolakan } from "./jurnalTransaksi";
import { periksaStokKeranjang, uraianMasalahStok, type StokServer } from "../utils/stokKeranjang";
import {
  BankAccount,
  CashFlow,
  CashFlowType,
  Category,
  Customer,
  OpenBill,
  PaymentMethod,
  Product,
  Purchase,
  PurchaseType,
  StockAdjustment,
  StoreSettings,
  Supplier,
  Transaction,
  TransactionType,
  User,
  UserRole,
  Division,
  TravelAgent,
  TravelBookingCommission,
  VisitorLog,
} from "../types";

const collectionRef = (name: string) => collection(db, name);

const toEntity = <T>(docSnapshot: any): T =>
  ({ id: docSnapshot.id, ...docSnapshot.data() }) as T;

const getCollection = async <T>(name: string): Promise<T[]> => {
  const snapshot = await getDocs(collectionRef(name));
  return snapshot.docs.map((docSnapshot) => toEntity<T>(docSnapshot));
};

const getCollectionOrdered = async <T>(
  name: string,
  field = "date",
  direction: "asc" | "desc" = "desc",
): Promise<T[]> => {
  const q = query(collectionRef(name), orderBy(field, direction));
  const snapshot = await getDocs(q);
  return snapshot.docs.map((docSnapshot) => toEntity<T>(docSnapshot));
};

const getDocument = async <T>(name: string, id: string): Promise<T | null> => {
  const ref = doc(collectionRef(name), id);
  const snapshot = await getDoc(ref);
  return snapshot.exists() ? toEntity<T>(snapshot) : null;
};

const deleteCollection = async (name: string) => {
  const snapshot = await getDocs(collectionRef(name));
  
  // Firestore batches have a limit of 500 operations
  const chunks = [];
  for (let i = 0; i < snapshot.docs.length; i += 500) {
    chunks.push(snapshot.docs.slice(i, i + 500));
  }
  
  for (const chunk of chunks) {
    const batch = writeBatch(db);
    chunk.forEach((docSnapshot) => {
      batch.delete(doc(collectionRef(name), docSnapshot.id));
    });
    await batch.commit();
  }
};

const deleteCollectionByDateRange = async (name: string, startDate?: string, endDate?: string) => {
  let q: any = collectionRef(name);
  if (startDate && endDate) {
    q = query(collectionRef(name), where("date", ">=", startDate), where("date", "<=", endDate));
  }
  
  const snapshot = await getDocs(q);
  
  const chunks = [];
  for (let i = 0; i < snapshot.docs.length; i += 500) {
    chunks.push(snapshot.docs.slice(i, i + 500));
  }
  
  for (const chunk of chunks) {
    const batch = writeBatch(db);
    chunk.forEach((docSnapshot) => {
      batch.delete(doc(collectionRef(name), docSnapshot.id));
    });
    await batch.commit();
  }
};

const cleanUndefined = (obj: any): any => {
  if (obj === null || obj === undefined) return obj;
  if (obj instanceof Date) return obj.toISOString();
  if (Array.isArray(obj)) {
    return obj.map(cleanUndefined);
  } else if (typeof obj === 'object') {
    // instanceof, BUKAN obj.constructor.name: nama kelas hilang saat
    // kode diminifikasi untuk produksi, sehingga sentinel seperti
    // deleteField() akan diperlakukan sebagai objek biasa lalu rusak —
    // bug yang hanya muncul di build produksi, tidak di dev lokal.
    if (obj instanceof FieldValue) return obj;
    if (typeof obj.toMillis === 'function' || ('seconds' in obj && 'nanoseconds' in obj)) return obj;
    return Object.fromEntries(
      Object.entries(obj)
        .filter(([_, v]) => v !== undefined)
        .map(([k, v]) => [k, cleanUndefined(v)])
    );
  }
  return obj;
};

/**
 * Hapus password dari dokumen user — bukan sekadar tidak mengirimnya.
 *
 * saveEntity menulis dengan `merge: true`, jadi field yang sudah ada di
 * dokumen TETAP bertahan meski tidak ikut dikirim. Aturan Firestore
 * untuk koleksi users menolak penyimpanan bila hasil akhirnya masih
 * memuat `password`:
 *
 *     allow write: if ... && !('password' in request.resource.data);
 *
 * Akun yang dibuat SEBELUM aturan itu ada masih menyimpan password di
 * dokumennya. Saat diedit, password lama ikut bertahan lewat merge,
 * aturan menolaknya, dan muncul "Gagal menyimpan user: Missing or
 * insufficient permissions" — sementara membuat user BARU tetap
 * berhasil karena dokumennya memang tidak punya field itu.
 *
 * deleteField() membuat hasil akhirnya benar-benar tanpa password,
 * sekaligus membersihkan kredensial yang masih tertinggal di dokumen
 * lama. Password sepenuhnya urusan Firebase Auth.
 */
const stripStoredPassword = (user: User): User => {
  const { password: _ignored, ...rest } = user as User & { password?: unknown };
  return { ...rest, password: deleteField() } as unknown as User;
};

const saveEntity = async <T extends { id?: string }>(
  name: string,
  entity: T,
) => {
  const ref = entity.id
    ? doc(collectionRef(name), entity.id)
    : doc(collectionRef(name));
  await setDoc(ref, cleanUndefined({ ...entity, id: ref.id }), { merge: true });
};

const saveEntityBulk = async <T extends { id?: string }>(
  name: string,
  entities: T[],
) => {
  const batch = writeBatch(db);
  entities.forEach((entity) => {
    const ref = entity.id
      ? doc(collectionRef(name), entity.id)
      : doc(collectionRef(name));
    batch.set(ref, cleanUndefined({ ...entity, id: ref.id }), { merge: true });
  });
  await batch.commit();
};

/**
 * ── Query berbatas, pengganti pembacaan koleksi penuh ────────────────
 *
 * getCollection() mengunduh SELURUH koleksi lalu memfilter di memori,
 * sehingga biaya dan waktu muat naik seiring umur data. Query di bawah
 * membatasi di sisi server.
 *
 * Dua hal yang harus dipatuhi:
 *
 * 1. Field `date` wajib berformat kanonik "YYYY-MM-DD HH:mm:ss" (lihat
 *    toCanonicalDate di utils/index.ts). Firestore membandingkan string mentah,
 *    jadi data berformat campur membuat hasil query salah tanpa error.
 *    Jalankan scripts/normalize-dates.mjs sebelum mengandalkan ini.
 *
 * 2. Firestore Rules BUKAN filter: query yang berpotensi mengembalikan
 *    dokumen tak boleh dibaca ditolak seluruhnya. Rules membatasi kasir
 *    dan gudang hanya ke transaksi miliknya, jadi query mereka WAJIB
 *    menyertakan where('cashierId','==',uid) — dan karena menggabungkan
 *    kesetaraan itu dengan orderBy/filter lain menuntut composite index
 *    yang harus dibuat dulu di server, seluruh query transaksi lewat
 *    satu pintu: queryTransactions() di bawah.
 */

/**
 * Satu pintu untuk seluruh query transaksi.
 *
 * Sebelumnya di sini ada penyempitan otomatis: peran non-admin hanya
 * dikirimi where('cashierId','==',uid), karena rules membatasi baca
 * per-dokumen. Penyempitan itu DIHAPUS, dan rules-nya yang dilonggarkan
 * (lihat firestore.rules pada match /transactions), dengan dua alasan:
 *
 * 1. Berita Acara Tutup Buku dan Laporan Setoran Sesi memang merekap
 *    penjualan seluruh toko. Dengan penyempitan itu, rekapitulasi
 *    keuangan, pemasukan tunai/non-tunai, piutang, pengeluaran, dan
 *    laba bersih tampil kosong bagi peran selain admin.
 *
 * 2. Keputusan izin tidak boleh bergantung pada sisi klien sama
 *    sekali. Peran dulu dibaca dari salinan di localStorage, yang
 *    ditulis AuthContext pada onAuthStateChanged — sementara useData
 *    memulai fetch-nya pada event yang sama. Urutannya tidak dijamin,
 *    jadi query pertama bisa berjalan saat salinan itu masih kosong
 *    lalu ditolak server, dan layarnya diam-diam tampil kosong.
 *    Salinan itu kini sudah dihapus; yang menentukan izin tetap
 *    firestore.rules lewat custom claim pada ID token.
 *
 * Yang tetap berlaku: field `date` wajib berformat kanonik
 * "YYYY-MM-DD HH:mm:ss" (lihat toCanonicalDate di utils/index.ts), karena
 * Firestore membandingkan string mentah — data berformat campur
 * membuat hasil query salah tanpa memunculkan error sama sekali.
 */
/**
 * Syarat rentang tanggal yang TERBUKA di kedua ujung: ujung yang kosong
 * berarti tanpa batas di sisi itu, dan keduanya kosong berarti seluruh
 * koleksi — pilihan "Semua" yang sengaja diambil pengguna.
 *
 * Diberi bantalan ±1 hari. Firestore membandingkan string `date` apa
 * adanya, sementara layar memotong menurut hari yang DIURAI dari tanggal
 * itu (dan tidak semua layar memakai zona waktu yang sama). Dokumen lama
 * berformat ISO UTC bisa jatuh ke hari berbeda menurut kedua cara itu.
 * Bantalan membuat kueri selalu mengambil sedikit LEBIH banyak, lalu
 * saringan tanggal milik layar tetap menjadi pemotong yang tepat.
 */
const syaratRentang = (dari?: string, sampai?: string): QueryConstraint[] => {
  const syarat: QueryConstraint[] = [];
  if (dari) syarat.push(where("date", ">=", dayWindow(dari, 1).dari));
  if (sampai) syarat.push(where("date", "<=", `${dayWindow(sampai, 1).sampai}T23:59:59.999Z`));
  return syarat;
};

/** Batas nilai pada satu kueri `in` di Firestore. */
const UKURAN_IN = 30;

/**
 * Ambil dokumen menurut daftar id, dipecah per 30 (batas kueri `in`).
 * Tanpa orderBy, supaya cukup memakai indeks bawaan id dokumen.
 */
const ambilMenurutId = async <T>(name: string, ids: string[]): Promise<T[]> => {
  const unik = [...new Set(ids.filter(Boolean))];
  if (unik.length === 0) return [];
  const potongan: string[][] = [];
  for (let i = 0; i < unik.length; i += UKURAN_IN) potongan.push(unik.slice(i, i + UKURAN_IN));
  const hasil = await Promise.all(
    potongan.map((ids) => runQuery<T>(name, [where(documentId(), "in", ids)])),
  );
  return hasil.flat();
};

const queryTransactions = async (
  filters: QueryConstraint[] = [],
): Promise<Transaction[]> =>
  runQuery<Transaction>("transactions", [...filters, orderBy("date", "desc")]);

const runQuery = async <T>(name: string, constraints: QueryConstraint[]): Promise<T[]> => {
  const snapshot = await getDocs(query(collectionRef(name), ...constraints));
  return snapshot.docs.map((docSnapshot) => toEntity<T>(docSnapshot));
};

const adjustStock = async (productId: string, quantityDelta: number) => {
  const ref = doc(collectionRef("products"), productId);
  await updateDoc(ref, { stock: increment(quantityDelta) });
};

const applyTransactionStock = async (
  transaction: Transaction,
  multiplier: number,
) => {
  const batch = writeBatch(db);
  const txRef = transaction.id
    ? doc(collectionRef("transactions"), transaction.id)
    : doc(collectionRef("transactions"));
  const savedTx = {
    ...transaction,
    id: txRef.id,
    type: transaction.type || TransactionType.SALE,
  };
  batch.set(txRef, cleanUndefined(tanpaGambarItem(savedTx)), { merge: true });

  transaction.items.forEach((item) => {
    const productRef = doc(collectionRef("products"), item.id);
    const quantity = item.qty || 0;
    const change =
      transaction.type === TransactionType.RETURN
        ? quantity * -1 * multiplier
        : quantity * multiplier;
    batch.update(productRef, { stock: increment(-change) });
  });

  await queueWrite(batch.commit(), `Transaksi ${savedTx.invoiceNumber || savedTx.id}`);
};

export const FirestoreService = {
  getStoreSettings: async (): Promise<StoreSettings> => {
    const defaultSettings: StoreSettings = {
      name: "Kasir REP",
      jargon: "",
      address: "",
      phone: "",
      bankAccount: "",
      footerMessage: "",
      notes: "",
      showAddress: true,
      showJargon: true,
      showBank: true,
      printerType: "58mm",
      autoSyncMySQL: false,
      useMySQLPrimary: false,
    };

    const settings = await getDocument<StoreSettings>(
      "store_settings",
      "settings",
    );
    return settings ? { ...defaultSettings, ...settings } : defaultSettings;
  },

  saveStoreSettings: async (settings: StoreSettings) => {
    const ref = doc(collectionRef("store_settings"), "settings");
    await setDoc(ref, { ...settings, id: "settings" }, { merge: true });
  },

  /**
   * Open bill (pesanan meja yang belum dibayar).
   *
   * Dulu hanya ada di localStorage perangkat yang membukanya, sehingga
   * pesanan meja hilang begitu kasir berpindah HP atau cache dibersihkan
   * — dan tidak ada kasir lain yang bisa melanjutkan pesanan itu.
   * Aturannya (match /open_bills) sudah lama ada di firestore.rules,
   * hanya belum pernah dipakai.
   *
   * Firestore menyimpan tulisannya ke IndexedDB lebih dulu, jadi
   * membuka bill tetap jalan saat internet mati.
   */
  getOpenBills: async (): Promise<OpenBill[]> =>
    getCollectionOrdered<OpenBill>("open_bills", "createdAt", "desc"),

  /**
   * Tulisan open bill dibungkus queueWrite, bukan `await setDoc` biasa.
   *
   * Saat perangkat offline, promise setDoc TIDAK resolve sampai server
   * mengakui — jadi `await` di tombol "Simpan Open Bill" akan
   * menggantung selamanya. Dulu open bill ada di localStorage dan
   * tersimpan seketika; tanpa pembungkus ini, memindahkannya ke
   * Firestore justru membuat kasir tidak bisa menyimpan pesanan meja
   * saat internet mati — persis saat fitur itu paling dibutuhkan.
   */
  saveOpenBill: async (bill: OpenBill) =>
    queueWrite(
      saveEntity<OpenBill>("open_bills", tanpaGambarItem(bill)),
      `Open bill ${bill.billNumber || bill.id}`,
    ),

  saveOpenBillsBulk: async (bills: OpenBill[]) =>
    queueWrite(
      saveEntityBulk<OpenBill>("open_bills", bills.map(tanpaGambarItem)),
      `Pemindahan ${bills.length} open bill`,
    ),

  deleteOpenBill: async (id: string) =>
    queueWrite(deleteDoc(doc(collectionRef("open_bills"), id)), `Tutup open bill ${id}`),

  /**
   * Daftar akun biaya Berita Acara.
   *
   * Disimpan sebagai SATU dokumen berisi array, bukan satu dokumen per
   * akun, karena urutannya bermakna: nomor di depan tiap akun ("1) ",
   * "2) ") ikut tercetak di dokumen setoran. Koleksi biasa tidak
   * menjamin urutan tanpa menambah field sortOrder yang harus dijaga
   * sendiri.
   *
   * Sebelumnya daftar ini ada di localStorage, jadi tiap HP karyawan
   * punya akun biaya yang berbeda-beda — dan rekap yang dikirim ke
   * SIK-REP jadi tidak bisa dibandingkan antarperangkat.
   */
  getExpenseAccounts: async (): Promise<string[]> => {
    const doc = await getDocument<{ options?: unknown }>("expense_accounts", "default");
    const options = doc?.options;
    return Array.isArray(options) ? options.filter((o): o is string => typeof o === "string") : [];
  },

  saveExpenseAccounts: async (options: string[]) => {
    const ref = doc(collectionRef("expense_accounts"), "default");
    // Sama seperti open bill: menambah akun biaya saat internet mati
    // tidak boleh menggantungkan layar Berita Acara.
    await queueWrite(
      setDoc(
        ref,
        { id: "default", options, updatedAt: new Date().toISOString() },
        { merge: true },
      ),
      "Daftar akun biaya",
    );
  },

  getBanks: async (): Promise<BankAccount[]> =>
    getCollection<BankAccount>("banks"),
  saveBank: async (bank: BankAccount) => saveEntity<BankAccount>("banks", bank),
  updateBank: async (bank: BankAccount) =>
    saveEntity<BankAccount>("banks", bank),
  deleteBank: async (id: string) => deleteDoc(doc(collectionRef("banks"), id)),

  /**
   * Unit usaha & produk: tulisan dibungkus queueWrite, sama seperti
   * transaksi kasir.
   *
   * Dulu `await setDoc` biasa: saat internet mati promise-nya baru
   * selesai setelah server mengakui, jadi jendela "Tambah Produk" tampak
   * macet. Pengguna menekan Simpan lagi atau mengetik ulang — dan setiap
   * kali Firestore mengantrekan dokumen BARU. Begitu online semuanya
   * terkirim: produk dan unit usaha dobel. Kini offline langsung kembali
   * (tulisan tetap aman di antrean IndexedDB), dan layar Produk memberi
   * setiap formulir ID tetap supaya simpan ulang menimpa dokumen yang
   * sama.
   */
  getCategories: async (): Promise<Category[]> =>
    getCollection<Category>("categories"),
  saveCategory: async (category: Category) =>
    queueWrite(saveEntity<Category>("categories", category), `Unit usaha ${category.name}`),
  updateCategory: async (category: Category) =>
    queueWrite(saveEntity<Category>("categories", category), `Unit usaha ${category.name}`),
  deleteCategory: async (id: string) =>
    queueWrite(deleteDoc(doc(collectionRef("categories"), id)), `Hapus unit usaha ${id}`),

  getProducts: async (): Promise<Product[]> =>
    getCollection<Product>("products"),
  saveProduct: async (product: Product) =>
    queueWrite(saveEntity<Product>("products", product), `Produk ${product.name}`),
  updateProduct: async (product: Product) =>
    queueWrite(saveEntity<Product>("products", product), `Produk ${product.name}`),
  deleteProduct: async (id: string) =>
    queueWrite(deleteDoc(doc(collectionRef("products"), id)), `Hapus produk ${id}`),
  saveProductsBulk: async (newProducts: Product[]) =>
    queueWrite(saveEntityBulk<Product>("products", newProducts), `${newProducts.length} produk`),

  /**
   * Pelanggan & supplier: tinggal BACA saja.
   *
   * Layar "Daftar Kontak (Pelanggan & Supplier)" dihapus permanen, dan
   * ia satu-satunya yang menulis ke kedua koleksi ini — jadi
   * saveCustomer, deleteCustomer, saveSupplier, deleteSupplier, dan
   * kedua versi bulk-nya ikut dihapus daripada ditinggalkan sebagai
   * kode yang tidak bisa dicapai siapa pun.
   *
   * Datanya sendiri TIDAK dihapus: koleksi customers dan suppliers
   * tetap utuh di Firestore dan masih dibaca Kasir (POS), Keuangan,
   * Riwayat Pelanggan, Komisi Agen, dan Transaksi Susulan.
   */
  getCustomers: async (): Promise<Customer[]> =>
    getCollection<Customer>("customers"),

  getSuppliers: async (): Promise<Supplier[]> =>
    getCollection<Supplier>("suppliers"),

  /**
   * Riwayat transaksi pada rentang hari (inklusif kedua ujung).
   * Dipakai Dashboard, Laporan Bulanan, Barang Terjual, dan tab riwayat.
   */
  getTransactionsByDateRange: async (
    startDay: string,
    endDay: string,
  ): Promise<Transaction[]> => {
    const { start, end } = dayRangeBounds(startDay, endDay);
    return queryTransactions([where("date", ">=", start), where("date", "<=", end)]);
  },

  /**
   * Piutang: transaksi yang belum lunas, TANPA batas tanggal.
   *
   * Sengaja tidak dibatasi rentang: utang pelanggan dari tahun lalu tetap
   * harus tampil. Membatasi tanggal di sini akan menghilangkan piutang
   * lama dari daftar tanpa error apa pun — justru kebalikan dari tujuan.
   * Yang membatasi di sini adalah statusnya, bukan waktunya.
   */
  getOutstandingTransactions: async (): Promise<Transaction[]> =>
    queryTransactions([where("paymentStatus", "in", ["SEBAGIAN", "BELUM_LUNAS"])]),

  /** Riwayat satu pelanggan, tanpa mengunduh transaksi pelanggan lain. */
  getTransactionsByCustomer: async (customerId: string): Promise<Transaction[]> =>
    queryTransactions([where("customerId", "==", customerId)]),

  /** Transaksi dalam rentang terbuka (lihat syaratRentang). */
  getTransactionsDalamRentang: async (dari?: string, sampai?: string): Promise<Transaction[]> =>
    queryTransactions(syaratRentang(dari, sampai)),

  getPurchasesDalamRentang: async (dari?: string, sampai?: string): Promise<Purchase[]> =>
    runQuery<Purchase>("purchases", [...syaratRentang(dari, sampai), orderBy("date", "desc")]),

  getCashFlowDalamRentang: async (dari?: string, sampai?: string): Promise<CashFlow[]> =>
    runQuery<CashFlow>("cashflow", [...syaratRentang(dari, sampai), orderBy("date", "desc")]),

  getTransactionsByIds: async (ids: string[]): Promise<Transaction[]> =>
    ambilMenurutId<Transaction>("transactions", ids),

  getPurchasesByIds: async (ids: string[]): Promise<Purchase[]> =>
    ambilMenurutId<Purchase>("purchases", ids),

  /**
   * SELURUH retur, tanpa batas tanggal.
   *
   * Satu-satunya pengecualian yang sengaja tidak dibatasi, dan alasannya
   * bukan tampilan: jumlah yang boleh diretur dihitung dari retur-retur
   * sebelumnya atas transaksi yang sama. Kalau retur lama tidak termuat,
   * retur berikutnya bisa melebihi jumlah yang dijual — stok bertambah
   * dan uang dikembalikan dua kali, tanpa satu pun peringatan.
   *
   * Biayanya kecil: retur hanya sebagian kecil dari penjualan. Tanpa
   * orderBy, supaya cukup memakai indeks satu-field bawaan.
   */
  getSemuaReturTransaksi: async (): Promise<Transaction[]> =>
    runQuery<Transaction>("transactions", [where("type", "==", "RETURN")]),

  getSemuaReturPembelian: async (): Promise<Purchase[]> =>
    runQuery<Purchase>("purchases", [where("type", "==", "RETURN")]),

  /**
   * Data untuk layar riwayat, dimuat per rentang tanggal tanpa memotong
   * hal-hal yang melintasi rentang. Lihat utils/gabungData.ts.
   *
   *   utang     — sertakan piutang & utang yang belum lunas (semua waktu)
   *   pembelian — muat pembelian
   *   kas       — muat arus kas
   *
   * Hasilnya SUPERSET dari rentang: dokumen di luar rentang ikut masuk
   * karena belum lunas, karena retur, atau karena dirujuk. Layar tetap
   * menerapkan saringan tanggalnya sendiri pada daftar riwayat, jadi
   * dokumen tambahan itu tidak muncul di daftar — ia hanya tersedia
   * untuk pencarian silang dan untuk tab Piutang/Utang.
   */
  getDataRentang: async (
    dari: string | undefined,
    sampai: string | undefined,
    opsi: { utang?: boolean; pembelian?: boolean; kas?: boolean } = {},
  ): Promise<{ transactions: Transaction[]; purchases: Purchase[]; cashFlows: CashFlow[] }> => {
    const semua = !dari && !sampai;
    const kosong = Promise.resolve([] as never[]);

    const [txRentang, purRentang, kas, txUtang, purUtang, txRetur, purRetur] = await Promise.all([
      queryTransactions(syaratRentang(dari, sampai)),
      opsi.pembelian
        ? runQuery<Purchase>("purchases", [...syaratRentang(dari, sampai), orderBy("date", "desc")])
        : kosong,
      opsi.kas
        ? runQuery<CashFlow>("cashflow", [...syaratRentang(dari, sampai), orderBy("date", "desc")])
        : kosong,
      // Saat "Semua", rentangnya sudah memuat segalanya — kueri tambahan
      // hanya akan membaca ulang dokumen yang sama.
      opsi.utang && !semua
        ? queryTransactions([where("paymentStatus", "in", ["SEBAGIAN", "BELUM_LUNAS"])])
        : kosong,
      opsi.utang && opsi.pembelian && !semua
        ? runQuery<Purchase>("purchases", [where("paymentStatus", "in", ["SEBAGIAN", "BELUM_LUNAS"])])
        : kosong,
      !semua
        ? runQuery<Transaction>("transactions", [where("type", "==", "RETURN")])
        : kosong,
      opsi.pembelian && !semua
        ? runQuery<Purchase>("purchases", [where("type", "==", "RETURN")])
        : kosong,
    ]);

    let transactions = gabungUnik<Transaction>(txRentang, txUtang, txRetur);
    let purchases = gabungUnik<Purchase>(purRentang, purUtang, purRetur);

    // Rujukan silang, paling banyak dua lompatan: arus kas → retur →
    // transaksi asalnya. Layar Keuangan menelusuri persis sedalam itu.
    const sudahDicoba = new Set<string>();
    for (let lompatan = 0; lompatan < 2 && !semua; lompatan++) {
      const { idTransaksi, idPembelian } = rujukanHilang(transactions, purchases, kas, sudahDicoba);
      if (idTransaksi.length === 0 && idPembelian.length === 0) break;
      [...idTransaksi, ...idPembelian].forEach((id) => sudahDicoba.add(id));

      const [tambahTx, tambahPur] = await Promise.all([
        ambilMenurutId<Transaction>("transactions", idTransaksi),
        opsi.pembelian ? ambilMenurutId<Purchase>("purchases", idPembelian) : kosong,
      ]);
      transactions = gabungUnik(transactions, tambahTx);
      purchases = gabungUnik(purchases, tambahPur);
    }

    return { transactions, purchases, cashFlows: kas };
  },

  getCashFlowByDateRange: async (
    startDay: string,
    endDay: string,
  ): Promise<CashFlow[]> => {
    const { start, end } = dayRangeBounds(startDay, endDay);
    return runQuery<CashFlow>("cashflow", [
      where("date", ">=", start),
      where("date", "<=", end),
      orderBy("date", "desc"),
    ]);
  },

  getPurchasesByDateRange: async (
    startDay: string,
    endDay: string,
  ): Promise<Purchase[]> => {
    const { start, end } = dayRangeBounds(startDay, endDay);
    return runQuery<Purchase>("purchases", [
      where("date", ">=", start),
      where("date", "<=", end),
      orderBy("date", "desc"),
    ]);
  },

  /** Utang ke supplier, tanpa batas tanggal — alasan sama seperti piutang. */
  getOutstandingPurchases: async (): Promise<Purchase[]> =>
    runQuery<Purchase>("purchases", [
      where("paymentStatus", "in", ["SEBAGIAN", "BELUM_LUNAS"]),
      orderBy("date", "desc"),
    ]),

  /**
   * Seluruh transaksi, diurutkan terbaru lebih dulu. Dipakai layar yang
   * memang merekap keseluruhan: Berita Acara, Laporan Bulanan, Riwayat
   * & Utang, Riwayat Pelanggan, Barang Terjual, Riwayat Transfer/Retur.
   */
  getTransactions: async (): Promise<Transaction[]> => queryTransactions(),
  /**
   * @param opsi.lewatiStok  ID produk yang stoknya TIDAK dipotong (sudah
   *   dihapus atau stok di server habis) — tanpa ini server menolak
   *   seluruh transaksi. Lihat utils/stokKeranjang.ts.
   * @param opsi.tungguMs  Lama menunggu jawaban server sebelum kasir
   *   dilepas (default 2,5 detik).
   * @param opsi.lepasJurnalBilaLangsungDitolak  Penolakan yang datang
   *   selama ditunggu langsung tampil ke kasir (keranjang masih utuh),
   *   jadi salinan jurnalnya tidak perlu disimpan. Catat ulang dari
   *   jurnal mematikannya supaya entri tetap ada bila ditolak lagi.
   */
  addTransaction: async (
    transaction: Transaction,
    opsi: { lewatiStok?: string[]; tungguMs?: number; lepasJurnalBilaLangsungDitolak?: boolean } = {},
  ) => {
    const lewati = new Set(opsi.lewatiStok ?? []);
    const txRef = transaction.id
      ? doc(collectionRef("transactions"), transaction.id)
      : doc(collectionRef("transactions"));
    const txData: Transaction = {
      ...transaction,
      id: txRef.id,
      type: transaction.type || TransactionType.SALE,
      createdAt: transaction.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      // Tanpa gambar produk — lihat tanpaGambarItem di utils/index.ts.
      items: Array.isArray(transaction.items) ? tanpaGambarItem(transaction).items as Transaction['items'] : [],
      paymentHistory:
        transaction.paymentHistory ??
        (transaction.amountPaid > 0
          ? [
              {
                date: transaction.date,
                amount: transaction.amountPaid,
                method: transaction.paymentMethod,
                bankId: transaction.bankId,
                bankName: transaction.bankName,
                note: transaction.paymentNote || "Pembayaran awal",
              },
            ]
          : []),
    };
    const batch = writeBatch(db);
    batch.set(txRef, cleanUndefined(txData), { merge: true });
    
    if (Array.isArray(txData.items)) {
      txData.items.forEach((item) => {
        if (item && item.id && !lewati.has(item.id)) {
          const productRef = doc(collectionRef("products"), item.id);
          const quantity = Number(item.qty) || 0;
          if (quantity !== 0) {
            const stockDelta = txData.type === TransactionType.RETURN ? quantity : -quantity;
            batch.set(productRef, { stock: increment(stockDelta) }, { merge: true });
          }
        }
      });
    }

    // Salinan di perangkat SEBELUM dikirim: bila server menolak setelah
    // kasir dilepas, transaksinya tidak lenyap — lihat jurnalTransaksi.ts.
    jurnalTransaksi.catat(cleanUndefined(txData) as Transaction);
    const commit = batch.commit();
    commit.then(
      () => jurnalTransaksi.terkirim(txData.id),
      (error) => jurnalTransaksi.ditolak(txData.id, pesanPenolakan(error)),
    );

    // Jangan menunggu ack server: offline, commit() tidak pernah resolve
    // dan kasir menggantung tanpa struk. Tulisannya sudah aman di
    // IndexedDB dan akan terkirim sendiri saat jaringan kembali.
    try {
      await queueWrite(
        commit,
        `Transaksi ${txData.invoiceNumber || txData.id}`,
        opsi.tungguMs,
      );
    } catch (error) {
      if (opsi.lepasJurnalBilaLangsungDitolak !== false) jurnalTransaksi.buang(txData.id);
      throw error;
    }
    return txData;
  },

  /**
   * Stok TERBARU dari server untuk produk di keranjang; `null` per produk
   * = sudah tidak ada. Mengembalikan null bila offline (tidak bisa dicek).
   * Hanya membaca dokumen barang di keranjang, bukan seluruh koleksi.
   */
  bacaStokServer: async (ids: string[]): Promise<StokServer | null> => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
    const unik = [...new Set(ids.filter(Boolean))];
    const hasil: StokServer = new Map(unik.map((id) => [id, null]));
    for (let i = 0; i < unik.length; i += 30) {
      const snap = await getDocsFromServer(
        query(collectionRef("products"), where(documentId(), "in", unik.slice(i, i + 30))),
      );
      snap.docs.forEach((d) => hasil.set(d.id, Number(d.data().stock) || 0));
    }
    return hasil;
  },

  /**
   * Mencatat ulang transaksi dari jurnal yang DITOLAK server.
   *
   * Aman diulang: bila transaksinya ternyata sudah ada di server, tidak
   * ditulis lagi (stok tidak terpotong dua kali). Barang yang produknya
   * sudah dihapus atau stoknya habis TIDAK dipotong stoknya — uangnya
   * sudah diterima, jadi transaksinya yang harus tercatat; selisih stok
   * dicatat di catatanStok untuk opname.
   */
  catatUlangTransaksi: async (
    tx: Transaction,
  ): Promise<{ sudahAda: boolean; stokDilewati: string[] }> => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw new Error("Perangkat sedang offline. Sambungkan internet lalu coba lagi.");
    }
    const ref = doc(collectionRef("transactions"), tx.id);
    if ((await getDocFromServer(ref)).exists()) {
      jurnalTransaksi.terkirim(tx.id);
      return { sudahAda: true, stokDilewati: [] };
    }

    const ids = (tx.items || []).map((it) => it?.id).filter(Boolean) as string[];
    const stok = (await FirestoreService.bacaStokServer(ids)) ?? new Map();
    const masalah = tx.type === TransactionType.RETURN ? [] : periksaStokKeranjang(tx.items || [], stok);
    const stokDilewati = uraianMasalahStok(masalah);
    const catatanStok = stokDilewati.length
      ? `Stok tidak dipotong (dicatat ulang ${new Date().toISOString()}): ${stokDilewati.join("; ")}`
      : tx.catatanStok;

    await FirestoreService.addTransaction(
      { ...tx, catatanStok },
      { lewatiStok: masalah.map((m) => m.id), tungguMs: 15000, lepasJurnalBilaLangsungDitolak: false },
    );
    return { sudahAda: false, stokDilewati };
  },

  /**
   * Transaksi yang masih "menunggu" di jurnal dari sesi sebelumnya:
   * tunggu antrean offline terkirim, lalu cek ke server. Yang tidak ada
   * di server berarti ditolak saat dikirim — ditandai agar tampil.
   */
  periksaJurnalSesiLalu: async (): Promise<void> => {
    if (jurnalTransaksi.sisaSesiLalu().length === 0) return;
    await waitForPendingWrites(db);
    for (const e of jurnalTransaksi.sisaSesiLalu()) {
      try {
        const snap = await getDocFromServer(doc(collectionRef("transactions"), e.id));
        if (snap.exists()) jurnalTransaksi.terkirim(e.id);
        else jurnalTransaksi.ditolak(e.id, "Tidak sampai ke server — ditolak saat dikirim setelah internet kembali.");
      } catch {
        // Offline lagi: dicek pada pembukaan berikutnya.
      }
    }
  },
  // Array `items` diganti utuh pada set+merge, jadi pelunasan dan retur
  // atas transaksi lama sekaligus membuang gambar yang dulu ikut tersalin.
  updateTransaction: async (transaction: Transaction) =>
    saveEntity<Transaction>("transactions", tanpaGambarItem(transaction)),

  /**
   * Menambah pesanan pada transaksi yang sudah tersimpan (Add-on / Reopen).
   *
   * Dipisahkan dari updateTransaction dengan sengaja, karena
   * updateTransaction HANYA menulis dokumen transaksinya. Reopen lewat
   * layar Kasir dulu memakai itu, dan akibatnya barang tambahan tidak
   * pernah mengurangi stok: struknya bertambah, barangnya keluar dari
   * rak, angka di aplikasi tidak bergerak. Selisihnya baru muncul saat
   * opname, bulan berikutnya, tanpa jejak apa pun soal sebabnya.
   *
   * `tambahan` adalah SELISIHNYA saja — bukan seluruh isi struk. Kalau
   * yang dikirim seluruh item, barang pesanan pertama akan dikurangi dua
   * kali. Pemanggilnya yang bertanggung jawab atas pembedaan itu.
   *
   * Dipakai batch.update (bukan set+merge) supaya penulisan GAGAL kalau
   * produknya sudah dihapus, bukan membuat ulang dokumen produk yang
   * isinya cuma field stock.
   */
  tambahPesananTransaksi: async (
    transaction: Transaction,
    tambahan: { id: string; qty: number }[],
  ): Promise<Transaction> => {
    const txRef = doc(collectionRef("transactions"), transaction.id);
    const batch = writeBatch(db);

    batch.set(
      txRef,
      cleanUndefined(tanpaGambarItem({ ...transaction, updatedAt: new Date().toISOString() })),
      { merge: true },
    );

    tambahan.forEach(({ id, qty }) => {
      const jumlah = Number(qty) || 0;
      if (!id || jumlah <= 0) return;
      batch.update(doc(collectionRef("products"), id), { stock: increment(-jumlah) });
    });

    // Sama seperti addTransaction: jangan menunggu ack server, karena
    // offline commit() tidak pernah resolve dan kasir menggantung.
    await queueWrite(
      batch.commit(),
      `Tambahan pesanan ${transaction.invoiceNumber || transaction.id}`,
    );
    return transaction;
  },
  deleteTransaction: async (id: string) => {
    const txRef = doc(collectionRef("transactions"), id);
    const txSnap = await getDoc(txRef);
    if (!txSnap.exists()) return;

    const txData = txSnap.data() as Transaction;
    const batch = writeBatch(db);

    // 1. Revert Stock for each item in the main transaction
    if (Array.isArray(txData.items)) {
      txData.items.forEach((item) => {
        if (item && item.id) {
          const productRef = doc(collectionRef("products"), item.id);
          const quantity = Number(item.qty) || 0;
          // Normal sale decremented stock (-qty), so deleting sale INCREMENTS stock back (+qty)
          // Return transaction incremented stock (+qty), so deleting return DECREMENTS stock back (-qty)
          const stockDelta = txData.type === TransactionType.RETURN ? -quantity : quantity;
          batch.update(productRef, { stock: increment(stockDelta) });
        }
      });
    }

    // 2. Find and revert any child return transactions linked to this transaction
    try {
      const returnQuery = query(collectionRef("transactions"), where("originalTransactionId", "==", id));
      const returnSnap = await getDocs(returnQuery);
      returnSnap.docs.forEach((retDoc) => {
        const retData = retDoc.data() as Transaction;
        if (Array.isArray(retData.items)) {
          retData.items.forEach((item) => {
            if (item && item.id) {
              const productRef = doc(collectionRef("products"), item.id);
              const quantity = Number(item.qty) || 0;
              batch.update(productRef, { stock: increment(-quantity) });
            }
          });
        }
        batch.delete(retDoc.ref);
      });
    } catch (e) {
      console.warn("Could not query child return transactions:", e);
    }

    // 3. Find and delete linked Cash Flow entries (Pendapatan Kas Masuk / Pelunasan)
    try {
      const cfQuery = query(collectionRef("cashflow"), where("referenceId", "==", id));
      const cfSnap = await getDocs(cfQuery);
      cfSnap.docs.forEach((cfDoc) => {
        batch.delete(cfDoc.ref);
      });
    } catch (e) {
      console.warn("Could not query linked cash flows by referenceId:", e);
    }

    // 4. Hapus komisi agen travel yang menempel pada transaksi ini.
    //
    // Koleksinya "travel_commissions" — sama dengan yang ditulis
    // addTravelCommission dan checkout beragen di POS. Sebelumnya baris
    // ini menanyakan "travel_booking_commissions", koleksi yang tidak
    // pernah ada dan tidak punya aturan di firestore.rules, jadi
    // kuerinya ditolak lalu ditelan catch di bawah. Akibatnya setiap
    // transaksi beragen yang dihapus meninggalkan komisi yatim yang
    // tetap ikut terhitung di Laporan Komisi Agen, tanpa satu pun
    // tanda di layar.
    try {
      const invoiceNum = txData.invoiceNumber;
      if (invoiceNum) {
        const commQuery = query(collectionRef("travel_commissions"), where("bookingCode", "==", invoiceNum));
        const commSnap = await getDocs(commQuery);
        commSnap.docs.forEach((commDoc) => {
          batch.delete(commDoc.ref);
        });
      }
    } catch (e) {
      console.warn("Could not query linked travel agent commissions:", e);
    }

    // 5. Delete the main transaction document
    batch.delete(txRef);
    await batch.commit();
  },

  getPurchases: async (): Promise<Purchase[]> =>
    getCollectionOrdered<Purchase>("purchases", "date", "desc"),
  addPurchase: async (purchase: Purchase) => {
    const purRef = purchase.id
      ? doc(collectionRef("purchases"), purchase.id)
      : doc(collectionRef("purchases"));
    const purData: Purchase = {
      ...purchase,
      id: purRef.id,
      type: purchase.type || PurchaseType.PURCHASE,
    };
    const batch = writeBatch(db);
    batch.set(purRef, cleanUndefined(purData), { merge: true });
    
    (purData.items || []).forEach((item) => {
      const productRef = doc(collectionRef("products"), item.id);
      const quantity = item.qty || 0;
      const stockDelta = purData.type === PurchaseType.RETURN ? -quantity : quantity;
      batch.update(productRef, { stock: increment(stockDelta) });
    });

    await batch.commit();
  },
  updatePurchase: async (purchase: Purchase) =>
    saveEntity<Purchase>("purchases", purchase),
  deletePurchase: async (id: string) => {
    const purRef = doc(collectionRef("purchases"), id);
    const purSnap = await getDoc(purRef);
    if (!purSnap.exists()) return;

    const purData = purSnap.data() as Purchase;
    const batch = writeBatch(db);

    // Revert Stock for purchase (Purchase increased stock (+qty), deleting purchase DECREMENTS stock (-qty))
    if (Array.isArray(purData.items)) {
      purData.items.forEach((item) => {
        if (item && item.id) {
          const productRef = doc(collectionRef("products"), item.id);
          const quantity = Number(item.qty) || 0;
          const stockDelta = purData.type === PurchaseType.RETURN ? quantity : -quantity;
          batch.update(productRef, { stock: increment(stockDelta) });
        }
      });
    }

    // Delete linked Cash Flow entries for purchase
    try {
      const cfQuery = query(collectionRef("cashflow"), where("referenceId", "==", id));
      const cfSnap = await getDocs(cfQuery);
      cfSnap.docs.forEach((cfDoc) => {
        batch.delete(cfDoc.ref);
      });
    } catch (e) {
      console.warn("Could not query linked cash flows for purchase:", e);
    }

    batch.delete(purRef);
    await batch.commit();
  },

  getCashFlow: async (): Promise<CashFlow[]> =>
    getCollectionOrdered<CashFlow>("cashflow", "date", "desc"),
  addCashFlow: async (cf: CashFlow) => saveEntity<CashFlow>("cashflow", cf),
  deleteCashFlow: async (id: string) =>
    deleteDoc(doc(collectionRef("cashflow"), id)),

  /**
   * Arus kas yang dibutuhkan satu lembar Berita Acara.
   *
   * Dua kueri, digabung dan dibuang duplikatnya:
   *
   *   1. rentang tanggal ±1 hari — menutup pergeseran zona waktu pada
   *      baris berstempel UTC (lihat dayWindow di utils/index.ts);
   *   2. beritaAcaraDate == tanggal — menjaring cerminan Berita Acara
   *      apa pun bentuk field `date`-nya.
   *
   * Yang kedua bukan kemewahan. Perencana sinkronisasi memakai daftar
   * ini untuk mengenali dokumen kas yang SUDAH ada: kalau satu baris
   * lama tidak ikut terbaca, baris itu akan dibuatkan dokumen baru dan
   * nilainya terhitung DUA KALI di laporan. Lebih baik satu kueri
   * tambahan daripada pengeluaran dobel.
   */
  getCashFlowForBeritaAcara: async (date: string): Promise<CashFlow[]> => {
    const { dari, sampai } = dayWindow(date);
    const { start, end } = dayRangeBounds(dari, sampai);

    const [perTanggal, perBeritaAcara] = await Promise.all([
      runQuery<CashFlow>("cashflow", [
        where("date", ">=", start),
        where("date", "<=", end),
        orderBy("date", "desc"),
      ]),
      runQuery<CashFlow>("cashflow", [where("beritaAcaraDate", "==", date)]),
    ]);

    const gabungan = new Map<string, CashFlow>();
    [...perTanggal, ...perBeritaAcara].forEach((cf) => {
      if (cf?.id) gabungan.set(String(cf.id), cf);
    });
    return [...gabungan.values()];
  },

  getStockAdjustmentsByDateRange: async (
    startDay: string,
    endDay: string,
  ): Promise<StockAdjustment[]> => {
    const { start, end } = dayRangeBounds(startDay, endDay);
    return runQuery<StockAdjustment>("stock_adjustments", [
      where("date", ">=", start),
      where("date", "<=", end),
      orderBy("date", "desc"),
    ]);
  },

  getStockAdjustments: async (): Promise<StockAdjustment[]> =>
    getCollectionOrdered<StockAdjustment>("stock_adjustments", "date", "desc"),
  addStockAdjustment: async (adjustment: StockAdjustment) => {
    const batch = writeBatch(db);
    const ref = adjustment.id
      ? doc(collectionRef("stock_adjustments"), adjustment.id)
      : doc(collectionRef("stock_adjustments"));
    const adjustmentData = { ...adjustment, id: ref.id };
    
    batch.set(ref, cleanUndefined(adjustmentData), { merge: true });
    
    const productRef = doc(collectionRef("products"), adjustment.productId);
    const delta = adjustment.type === "INCREASE" ? adjustment.qty : -adjustment.qty;
    batch.update(productRef, { stock: increment(delta) });
    
    await batch.commit();
  },
  deleteStockAdjustment: async (adjustment: StockAdjustment) => {
    const batch = writeBatch(db);
    const ref = doc(collectionRef("stock_adjustments"), adjustment.id);
    batch.delete(ref);

    const productRef = doc(collectionRef("products"), adjustment.productId);
    const delta = adjustment.type === "INCREASE" ? -adjustment.qty : adjustment.qty;
    batch.update(productRef, { stock: increment(delta) });

    await batch.commit();
  },

  getUsers: async (): Promise<User[]> => getCollection<User>("users"),
  saveUser: async (user: User) => saveEntity<User>("users", stripStoredPassword(user)),
  updateUser: async (user: User) => saveEntity<User>("users", stripStoredPassword(user)),
  deleteUser: async (id: string) => deleteDoc(doc(collectionRef("users"), id)),

  // Divisions
  getDivisions: async (): Promise<Division[]> => getCollection<Division>("divisions"),
  saveDivision: async (division: Division) => saveEntity<Division>("divisions", division),
  deleteDivision: async (id: string) => deleteDoc(doc(collectionRef("divisions"), id)),

  resetProducts: async () => deleteCollection("products"),
  resetTransactions: async (startDate?: string, endDate?: string) => deleteCollectionByDateRange("transactions", startDate, endDate),
  resetPurchases: async (startDate?: string, endDate?: string) => deleteCollectionByDateRange("purchases", startDate, endDate),
  resetCashFlow: async (startDate?: string, endDate?: string) => deleteCollectionByDateRange("cashflow", startDate, endDate),
  resetStockAdjustments: async (startDate?: string, endDate?: string) => deleteCollectionByDateRange("stock_adjustments", startDate, endDate),
  resetAllFinancialData: async (startDate?: string, endDate?: string) => {
    await Promise.all([
      deleteCollectionByDateRange("transactions", startDate, endDate),
      deleteCollectionByDateRange("purchases", startDate, endDate),
      deleteCollectionByDateRange("cashflow", startDate, endDate),
      deleteCollectionByDateRange("stock_adjustments", startDate, endDate),
    ]);
  },
  resetMasterData: async () => {
    await Promise.all([
      deleteCollection("products"),
      deleteCollection("categories"),
      deleteCollection("customers"),
      deleteCollection("suppliers"),
    ]);
  },
  resetAllData: async () => {
    await Promise.all([
      deleteCollection("products"),
      deleteCollection("categories"),
      deleteCollection("customers"),
      deleteCollection("suppliers"),
      deleteCollection("transactions"),
      deleteCollection("purchases"),
      deleteCollection("cashflow"),
      deleteCollection("stock_adjustments"),
      deleteCollection("banks"),
      deleteCollection("users"),
      deleteCollection("store_settings"),
      deleteCollection("berita_acara_archives"),
    ]);
  },
  
  getBeritaAcaraArchives: async (): Promise<any[]> => {
    try {
      const list = await getCollection<any>("berita_acara_archives");
      return list.sort((a, b) => {
        // Diurai sebagai waktu toko: arsip lama berformat kanonik tanpa zona
        // terurut salah bila dicampur arsip ber-ISO di perangkat non-WIT.
        const timeA = waktuMs(a.date || a.createdAt) || Number(a.createdAt) || 0;
        const timeB = waktuMs(b.date || b.createdAt) || Number(b.createdAt) || 0;
        return timeB - timeA;
      });
    } catch (e) {
      console.warn("Error fetching berita acara archives:", e);
      return [];
    }
  },
  getBeritaAcaraByDate: async (date: string): Promise<any | null> => {
    if (!date) return null;
    try {
      const docId = `ba_${date}`;
      const directDoc = await getDocument<any>("berita_acara_archives", docId);
      if (directDoc && (directDoc.date === date || directDoc.customExpenses?.length > 0)) {
        return directDoc;
      }
      const all = await getCollection<any>("berita_acara_archives");
      const matched = all.filter((a) => {
        if (!a) return false;
        if (a.date === date) return true;
        if (a.id === docId) return true;
        if (typeof a.date === 'string' && a.date.slice(0, 10) === date) return true;
        return false;
      });
      if (matched.length > 0) {
        // Return the one with the latest updatedAt or with customExpenses
        matched.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
        return matched[0];
      }
      return directDoc || null;
    } catch (e) {
      console.warn("Error in getBeritaAcaraByDate:", e);
      return null;
    }
  },
  saveBeritaAcaraArchive: async (archive: any) => {
    const docId = archive.id || `ba_${archive.date}`;
    return saveEntity<any>("berita_acara_archives", {
      ...archive,
      id: docId,
      updatedAt: archive.updatedAt || Date.now(),
    });
  },
  subscribeBeritaAcaraByDate: (date: string, callback: (data: any) => void): Unsubscribe => {
    if (!date) {
      return (() => {}) as Unsubscribe;
    }
    const docId = `ba_${date}`;
    const docRef = doc(collectionRef("berita_acara_archives"), docId);
    
    // Listen to direct docRef
    return onSnapshot(docRef, (snapshot) => {
      if (snapshot.exists()) {
        callback(toEntity<any>(snapshot));
      } else {
        // Fallback check query by date field
        const q = query(collectionRef("berita_acara_archives"), where("date", "==", date));
        getDocs(q).then((qSnap) => {
          if (!qSnap.empty) {
            const list = qSnap.docs.map(d => toEntity<any>(d));
            list.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
            callback(list[0]);
          } else {
            callback(null);
          }
        }).catch(() => callback(null));
      }
    }, (error) => {
      console.warn("Error in subscribeBeritaAcaraByDate:", error);
    });
  },
  deleteBeritaAcaraArchive: async (id: string) =>
    deleteDoc(doc(collectionRef("berita_acara_archives"), id)),

  // Travel Agents
  getTravelAgents: async (): Promise<TravelAgent[]> =>
    getCollection<TravelAgent>("travel_agents"),
  saveTravelAgent: async (agent: TravelAgent) =>
    saveEntity<TravelAgent>("travel_agents", agent),
  updateTravelAgent: async (agent: TravelAgent) =>
    saveEntity<TravelAgent>("travel_agents", agent),
  deleteTravelAgent: async (id: string) =>
    deleteDoc(doc(collectionRef("travel_agents"), id)),

  // Travel Commissions
  // ── Data Pengunjung Wisatawan ───────────────────────────────
  getVisitorLogs: async (): Promise<VisitorLog[]> =>
    getCollectionOrdered<VisitorLog>("visitor_logs", "date", "desc"),

  /**
   * Kunjungan pada rentang hari tertentu. Dipakai layar Data
   * Pengunjung dan rekap bulanan, agar tidak mengunduh seluruh
   * riwayat kunjungan setiap kali laporan dibuka.
   */
  getVisitorLogsByDateRange: async (
    startDay: string,
    endDay: string,
  ): Promise<VisitorLog[]> => {
    const { start, end } = dayRangeBounds(startDay, endDay);
    return runQuery<VisitorLog>("visitor_logs", [
      where("date", ">=", start),
      where("date", "<=", end),
      orderBy("date", "desc"),
    ]);
  },

  /*
   * Ketiganya lewat queueWrite. Dulu `await setDoc` biasa: saat sinyal
   * putus, janji itu tidak pernah selesai — form pengunjung di kasir
   * berputar "Menyimpan..." selamanya, dan tombol Lengkapi di layar Data
   * Pengunjung berhenti di hari pertama. Padahal datanya sudah aman di
   * antrean lokal Firestore dan akan terkirim sendiri. Saat online,
   * penolakan aturan tetap sampai ke pemanggil seperti biasa.
   */
  saveVisitorLog: async (log: VisitorLog) =>
    queueWrite(saveEntity<VisitorLog>("visitor_logs", log), `Data pengunjung ${log.date}`),
  updateVisitorLog: async (log: VisitorLog) =>
    queueWrite(saveEntity<VisitorLog>("visitor_logs", log), `Data pengunjung ${log.date}`),
  deleteVisitorLog: async (id: string) =>
    queueWrite(deleteDoc(doc(collectionRef("visitor_logs"), id)), `Hapus data pengunjung ${id}`),

  getTravelCommissions: async (): Promise<TravelBookingCommission[]> =>
    getCollectionOrdered<TravelBookingCommission>("travel_commissions", "departureDate", "desc"),
  saveTravelCommission: async (commission: TravelBookingCommission) =>
    // Dipicu dari layar kasir setelah struk tercetak, jadi tidak boleh
    // memblokir reset keranjang saat offline.
    queueWrite(
      saveEntity<TravelBookingCommission>("travel_commissions", commission),
      `Komisi agen ${commission.bookingCode || commission.id}`
    ),
  updateTravelCommission: async (commission: TravelBookingCommission) =>
    saveEntity<TravelBookingCommission>("travel_commissions", commission),
  deleteTravelCommission: async (id: string) =>
    deleteDoc(doc(collectionRef("travel_commissions"), id)),
};
