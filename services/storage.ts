import { Product, Transaction, User, CashFlow, Category, Division, Customer, Supplier, Purchase, StoreSettings, BankAccount, TravelAgent, TravelBookingCommission, OpenBill, VisitorLog, StockAdjustment } from "../types";
import { ApiService } from "./api";
import { periksaStokKeranjang, type MasalahStok } from "../utils/stokKeranjang";
import { denganBatasWaktu } from "../utils/cegahDobel";
import { terapkanPrinterPerangkat, tanpaKolomPerangkat, printerBawaanToko } from "../utils/printerPerangkat";

// Simple Event Bus for Data Changes
// Simple Event Bus for Data Changes
type ChangeListener = (entity?: string) => void;
const listeners: ChangeListener[] = [];

export const notifyListeners = (entity?: string) => {
  listeners.forEach(l => l(entity));
};

export const notifyDataChange = (entity?: string) => {
  notifyListeners(entity);
};

export const subscribeToChanges = (listener: ChangeListener) => {
  listeners.push(listener);
  return () => {
    const index = listeners.indexOf(listener);
    if (index > -1) listeners.splice(index, 1);
  };
};

const KUNCI_OPEN_BILLS_LAMA = 'pos_open_bills';
const KUNCI_MIGRASI_OPEN_BILLS = 'pos_open_bills_migrated_v1';
const KUNCI_AKUN_BIAYA_LAMA = 'custom_expense_categories';

const bacaDaftarLokal = (kunci: string): unknown[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(kunci);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const bacaAkunBiayaLokal = (): string[] =>
  bacaDaftarLokal(KUNCI_AKUN_BIAYA_LAMA).filter((o): o is string => typeof o === 'string');

/**
 * Memindahkan open bill yang masih tertinggal di localStorage ke Firestore.
 *
 * Dijalankan sekali per perangkat. Salinan localStorage-nya SENGAJA tidak
 * dihapus: kalau pemindahannya bermasalah, pesanan meja yang belum dibayar
 * adalah hal terakhir yang boleh hilang, dan datanya masih bisa dibaca
 * manual dari perangkat itu.
 *
 * Penanda migrasi baru ditulis setelah pengunggahannya berhasil, jadi
 * kegagalan akan dicoba lagi pada pembacaan berikutnya.
 */
let migrasiBerjalan: Promise<void> | null = null;

const migrasiOpenBills = (): Promise<void> => {
  if (typeof window === 'undefined') return Promise.resolve();
  if (localStorage.getItem(KUNCI_MIGRASI_OPEN_BILLS)) return Promise.resolve();
  // Beberapa pemanggilan bersamaan harus berbagi satu proses yang sama,
  // supaya bill yang sama tidak terunggah dua kali.
  if (migrasiBerjalan) return migrasiBerjalan;

  migrasiBerjalan = (async () => {
    try {
      const bills = bacaDaftarLokal(KUNCI_OPEN_BILLS_LAMA) as OpenBill[];
      if (bills.length > 0) {
        await ApiService.saveOpenBillsBulk(bills);
      }
      localStorage.setItem(KUNCI_MIGRASI_OPEN_BILLS, new Date().toISOString());
    } catch (error) {
      console.error('Gagal memindahkan open bill ke Firestore, akan dicoba lagi:', error);
    } finally {
      migrasiBerjalan = null;
    }
  })();

  return migrasiBerjalan;
};

export const StorageService = {
  notifyChange: (entity?: string) => {
    notifyListeners(entity);
  },
  refreshAll: () => {
    notifyListeners();
  },
  /**
   * Antrean offline tidak lagi dikelola di sini. Firestore sudah
   * menyimpan tulisan ke IndexedDB lalu mengirimnya saat jaringan
   * kembali; statusnya dipantau lewat services/syncStatus.ts.
   *
   * Dua stub lama ("Fully MySQL mode") dihapus karena menyesatkan:
   * aplikasi ini berjalan di atas Firestore, bukan MySQL, dan tidak
   * ada pemanggil keduanya.
   */

  // Store Settings
  // Pengaturan printer (kertas, Bluetooth, laci kasir) disimpan PER
  // PERANGKAT — lihat utils/printerPerangkat.ts. Di sini ditimpakan ke
  // pengaturan toko, jadi semua layar cetak otomatis memakainya.
  getStoreSettings: async (): Promise<StoreSettings> => {
    return terapkanPrinterPerangkat(await ApiService.getStoreSettings());
  },
  /** Profil toko saja; kolom printer tidak ikut, supaya tidak menimpa bawaan toko. */
  saveStoreSettings: async (settings: StoreSettings) => {
    await ApiService.saveStoreSettings(tanpaKolomPerangkat(settings) as StoreSettings);
    notifyListeners('store_settings');
  },
  /** Pengaturan printer bawaan toko — dipakai perangkat yang belum diatur sendiri. */
  getPrinterBawaanToko: async () => printerBawaanToko(await ApiService.getStoreSettings()),
  // Sengaja tanpa notifyListeners: Pengaturan memuat ulang profil toko
  // saat diberi tahu, dan isian profil yang belum disimpan akan hilang.
  // Layar lain sedang tidak terbuka dan membaca ulang saat dibuka.
  savePrinterBawaanToko: async (p: Pick<StoreSettings, 'printerType' | 'useBluetoothPrinter' | 'openCashDrawer'>) => {
    await ApiService.saveStoreSettings(p as StoreSettings);
  },


  // Banks
  getBanks: async (): Promise<BankAccount[]> => {
    const banks = await ApiService.getBanks();
    const bankPapuaQRIS = '00020101021126650019ID.CO.BANKPAPUA.WWW011893600132064973534202096497353420303UMI51440014ID.CO.QRIS.WWW0215ID10243300948390303UMI5204569953033605802ID5924MITSHI RUMAH ETNIK PAPUA6006SORONG61059845762070703A016304F40A';

    const existingBankPapua = banks.find(b => b.bankName?.toLowerCase().includes('bank papua') || b.bankName?.toLowerCase().includes('papua'));

    if (!existingBankPapua) {
      const bankPapua: BankAccount = {
        id: 'bank-papua-qris',
        bankName: 'Bank Papua',
        accountNumber: 'ID1024330094839',
        holderName: 'MITSHI RUMAH ETNIK PAPUA',
        qrisCode: bankPapuaQRIS
      };
      ApiService.saveBank(bankPapua).catch(console.error);
      return [bankPapua, ...banks];
    } else if (!existingBankPapua.qrisCode || existingBankPapua.qrisCode !== bankPapuaQRIS) {
      const updated: BankAccount = {
        ...existingBankPapua,
        bankName: existingBankPapua.bankName || 'Bank Papua',
        holderName: existingBankPapua.holderName || 'MITSHI RUMAH ETNIK PAPUA',
        qrisCode: bankPapuaQRIS
      };
      ApiService.updateBank(updated).catch(console.error);
      return banks.map(b => b.id === existingBankPapua.id ? updated : b);
    }
    return banks;
  },
  saveBank: async (bank: BankAccount) => {
    if (!bank.id) await ApiService.saveBank(bank);
    else await ApiService.updateBank(bank);
    notifyListeners('banks');
  },
  deleteBank: async (id: string) => {
    await ApiService.deleteBank(id);
    notifyListeners('banks');
  },

  // Divisions
  getDivisions: async (): Promise<Division[]> => {
    return await ApiService.getDivisions();
  },
  saveDivision: async (division: Division) => {
    await ApiService.saveDivision(division);
    notifyListeners('divisions');
  },
  deleteDivision: async (id: string) => {
    await ApiService.deleteDivision(id);
    notifyListeners('divisions');
  },

  // Categories
  /**
   * Unit usaha "umum" peninggalan versi lama disembunyikan dari tampilan,
   * TAPI tidak lagi dihapus di sini.
   *
   * Sebelumnya setiap pemanggilan getCategories() menghapus dokumennya
   * di basis data — pembacaan yang diam-diam mengubah data. Pembersihan
   * sesungguhnya kini dilakukan sekali lewat scripts/cleanup-umum-category.mjs.
   */
  getCategories: async (): Promise<Category[]> => {
    const cats = await ApiService.getCategories();
    return cats
      .filter(c => c.name?.trim().toLowerCase() !== 'umum')
      .filter(c => c.isActive !== false)
      .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)
        || (a.name || '').localeCompare(b.name || ''));
  },

  /** Termasuk unit usaha non-aktif — untuk layar pengelolaan unit usaha. */
  getAllCategories: async (): Promise<Category[]> => {
    const cats = await ApiService.getCategories();
    return cats
      .filter(c => c.name?.trim().toLowerCase() !== 'umum')
      .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)
        || (a.name || '').localeCompare(b.name || ''));
  },
  /**
   * `baru`: unit usaha yang belum ada di server. Layar Produk memberinya
   * ID tetap lebih dulu (supaya simpan ulang saat offline tidak membuat
   * dobel), jadi `id` saja tidak lagi menandakan "sudah ada". Unit baru
   * tidak punya produk maupun nama lama, sehingga sinkronisasi nama ke
   * produk dan Berita Acara dilewati — langkah itu membaca seluruh
   * produk dan lambat saat offline.
   */
  saveCategory: async (category: Category, opsi: { baru?: boolean } = {}) => {
    if (!category.id || opsi.baru) {
      await ApiService.saveCategory(category);
    } else {
      const existingCats = await ApiService.getCategories();
      const oldCat = existingCats.find(c => c.id === category.id);
      const oldName = oldCat?.name;

      await ApiService.updateCategory(category);

      // Cascade the name update to all products that use this category
      const allProducts = await ApiService.getProducts();
      const productsToUpdate = allProducts.filter(p => p.categoryId === category.id && p.categoryName !== category.name);

      if (productsToUpdate.length > 0) {
        const updatedProducts = productsToUpdate.map(p => ({ ...p, categoryName: category.name }));
        await ApiService.saveProductsBulk(updatedProducts);
        notifyListeners('products');
      }

      // Cascade rename to Berita Acara drafts & options in localStorage
      if (oldName && oldName.trim().toLowerCase() !== category.name.trim().toLowerCase() && typeof window !== 'undefined') {
        const oldLower = oldName.trim().toLowerCase();
        const newName = category.name.trim();

        // 1. Update custom_expense_categories in localStorage
        try {
          const rawOpts = localStorage.getItem('custom_expense_categories');
          if (rawOpts) {
            const parsed = JSON.parse(rawOpts);
            if (Array.isArray(parsed)) {
              const updatedOpts = parsed.map(opt => {
                const clean = opt.replace(/^\d+\)\s*/, '').trim().toLowerCase();
                if (clean === oldLower) {
                  const numMatch = opt.match(/^(\d+\)\s*)/);
                  return numMatch ? `${numMatch[1]}${newName}` : newName;
                }
                return opt;
              });
              localStorage.setItem('custom_expense_categories', JSON.stringify(updatedOpts));
            }
          }
        } catch (e) {
          console.error("Failed to sync renamed category to custom_expense_categories:", e);
        }

        // 2. Update all active Berita Acara drafts in localStorage
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith('rep_ba_draft_')) {
              const rawDraft = localStorage.getItem(key);
              if (rawDraft) {
                const draft = JSON.parse(rawDraft);
                let changed = false;

                // Update salesRows in draft
                if (Array.isArray(draft.salesRows)) {
                  draft.salesRows = draft.salesRows.map((r: any) => {
                    if (r && r.name && r.name.trim().toLowerCase() === oldLower) {
                      changed = true;
                      return { ...r, name: newName };
                    }
                    return r;
                  });
                }

                // Update customExpenses in draft
                if (Array.isArray(draft.customExpenses)) {
                  draft.customExpenses = draft.customExpenses.map((c: any) => {
                    if (c && c.category) {
                      const clean = c.category.replace(/^\d+\)\s*/, '').trim().toLowerCase();
                      if (clean === oldLower) {
                        changed = true;
                        const numMatch = c.category.match(/^(\d+\)\s*)/);
                        return { ...c, category: numMatch ? `${numMatch[1]}${newName}` : newName };
                      }
                    }
                    return c;
                  });
                }

                // Update expenseRows in draft
                if (Array.isArray(draft.expenseRows)) {
                  draft.expenseRows = draft.expenseRows.map((r: any) => {
                    if (r && r.name && r.name.trim().toLowerCase() === oldLower) {
                      changed = true;
                      return { ...r, name: newName };
                    }
                    return r;
                  });
                }

                if (changed) {
                  localStorage.setItem(key, JSON.stringify(draft));
                }
              }
            }
          }
        } catch (e) {
          console.error("Failed to sync renamed category to local drafts:", e);
        }

        // 3. Dispatch global window event
        window.dispatchEvent(new CustomEvent('category_renamed', {
          detail: { id: category.id, oldName, newName }
        }));
      }
    }
    notifyListeners('categories');
  },
  /**
   * Menolak penghapusan unit usaha yang masih dipakai produk.
   *
   * Sebelumnya dokumen unit usaha langsung dihapus sementara produk tetap
   * menyimpan categoryId yang sudah tidak ada — padahal pesan
   * konfirmasi di layar menjanjikan produknya dipindahkan. Unit usaha
   * yang tidak dipakai lagi sebaiknya dinonaktifkan, bukan dihapus,
   * agar laporan periode lama tetap terbaca.
   */
  deleteCategory: async (id: string) => {
    const products = await ApiService.getProducts();
    const dipakai = products.filter(p => p.categoryId === id);
    if (dipakai.length > 0) {
      throw new Error(
        `Unit usaha ini masih dipakai ${dipakai.length} produk. ` +
        `Pindahkan produknya ke unit usaha lain terlebih dahulu, ` +
        `atau nonaktifkan unit usaha ini agar tetap tersimpan di laporan lama.`
      );
    }
    await ApiService.deleteCategory(id);
    notifyListeners('categories');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('category_deleted', { detail: { id } }));
    }
  },

  // Products
  /**
   * Unit usaha "umum" dikosongkan pada hasil baca saja. Penulisan balik
   * ke basis data sengaja dihapus: membaca daftar produk tidak boleh
   * mengubah data produk.
   */
  getProducts: async (): Promise<Product[]> => {
    const products = await ApiService.getProducts();
    return products.map(p =>
      p.categoryName?.trim().toLowerCase() === 'umum'
        ? { ...p, categoryName: '', categoryId: '' }
        : p);
  },
  saveProduct: async (product: Product) => {
    if (product.categoryName?.trim().toLowerCase() === 'umum') {
      product.categoryName = 'TOKO SOUVENIR';
    }
    if (!product.id) await ApiService.saveProduct(product);
    else await ApiService.updateProduct(product);
    notifyListeners('products');
  },
  deleteProduct: async (id: string) => {
    await ApiService.deleteProduct(id);
    notifyListeners('products');
  },
  saveProductsBulk: async (newProducts: Product[]) => {
    await ApiService.saveProductsBulk(newProducts);
    notifyListeners('products');
  },

  // Customers & Suppliers — hanya dibaca. Penulisnya dulu layar
  // "Daftar Kontak", yang sudah dihapus permanen. Lihat catatan di
  // services/firestore.ts.
  getCustomers: async (): Promise<Customer[]> => {
    return await ApiService.getCustomers();
  },
  getSuppliers: async (): Promise<Supplier[]> => {
    return await ApiService.getSuppliers();
  },

  // Transactions (Sales)
  getTransactions: async (): Promise<Transaction[]> => {
    return await ApiService.getTransactions();
  },

  /**
   * ── Pengganti getTransactions() yang mengunduh seluruh koleksi ──────
   *
   * getTransactions() mengambil SEMUA transaksi sejak awal lalu difilter
   * di memori, jadi biaya dan waktu muatnya tumbuh terus seiring umur
   * data. Keempat metode di bawah membatasi di sisi server.
   *
   * Prasyarat: field `date` harus sudah berformat kanonik. Jalankan
   * scripts/normalize-dates.mjs lebih dulu.
   */
  getTransactionsByDateRange: async (startDay: string, endDay: string): Promise<Transaction[]> => {
    return await ApiService.getTransactionsByDateRange(startDay, endDay);
  },
  /** Piutang — sengaja TANPA batas tanggal, lihat catatan di firestore.ts. */
  getOutstandingTransactions: async (): Promise<Transaction[]> => {
    return await ApiService.getOutstandingTransactions();
  },

  /** Transaksi dalam rentang terbuka; kosong di kedua ujung = semua. */
  getTransactionsDalamRentang: async (dari?: string, sampai?: string): Promise<Transaction[]> =>
    ApiService.getTransactionsDalamRentang(dari, sampai),

  /**
   * Data layar riwayat per rentang, tanpa memotong piutang/utang yang
   * belum lunas, retur, dan dokumen yang dirujuk silang.
   * Lihat getDataRentang di services/firestore.ts.
   */
  getDataRentang: async (
    dari: string | undefined,
    sampai: string | undefined,
    opsi: { utang?: boolean; pembelian?: boolean; kas?: boolean } = {},
  ) => ApiService.getDataRentang(dari, sampai, opsi),
  getTransactionsByCustomer: async (customerId: string): Promise<Transaction[]> => {
    return await ApiService.getTransactionsByCustomer(customerId);
  },
  /** Arus kas untuk satu lembar Berita Acara (lihat catatan di firestore.ts). */
  getStockAdjustmentsByDateRange: async (startDay: string, endDay: string): Promise<StockAdjustment[]> =>
    ApiService.getStockAdjustmentsByDateRange(startDay, endDay),
  getCashFlowForBeritaAcara: async (date: string): Promise<CashFlow[]> =>
    ApiService.getCashFlowForBeritaAcara(date),
  getCashFlowByDateRange: async (startDay: string, endDay: string): Promise<CashFlow[]> => {
    return await ApiService.getCashFlowByDateRange(startDay, endDay);
  },
  getPurchasesByDateRange: async (startDay: string, endDay: string): Promise<Purchase[]> => {
    return await ApiService.getPurchasesByDateRange(startDay, endDay);
  },
  /** Utang supplier — juga tanpa batas tanggal. */
  getOutstandingPurchases: async (): Promise<Purchase[]> => {
    return await ApiService.getOutstandingPurchases();
  },
  addTransaction: async (transaction: Transaction, opsi?: { lewatiStok?: string[]; tungguMs?: number }) => {
    const result = await ApiService.addTransaction(transaction, opsi);
    notifyListeners('transactions');
    notifyListeners('products');
    notifyListeners('cashflow');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('transactions_updated'));
      window.dispatchEvent(new Event('products_updated'));
      window.dispatchEvent(new Event('cashflow_updated'));
      window.dispatchEvent(new CustomEvent('transaction_added', { detail: result }));
    }
    return result;
  },
  /** Stok terbaru di server untuk barang di keranjang (null = offline). */
  bacaStokServer: (ids: string[]) => ApiService.bacaStokServer(ids),
  /**
   * Keranjang dibandingkan dengan stok TERBARU di server (lihat
   * utils/stokKeranjang.ts). null = tidak bisa dicek (offline / server
   * lambat) — transaksi tetap boleh jalan seperti biasa. Bila ada
   * masalah, daftar produk di layar ikut dimuat ulang.
   */
  periksaKeranjangKeServer: async (
    items: { id?: string; name?: string; qty?: number }[],
    batasMs = 3000,
  ): Promise<MasalahStok[] | null> => {
    const stok = await denganBatasWaktu(
      ApiService.bacaStokServer(items.map((i) => i.id || '')).catch(() => null),
      null,
      batasMs,
    );
    if (!stok) return null;
    const masalah = periksaStokKeranjang(items, stok);
    if (masalah.length > 0) notifyListeners('products');
    return masalah;
  },
  /** Catat ulang transaksi yang ditolak server — lihat jurnalTransaksi.ts. */
  catatUlangTransaksi: async (tx: Transaction) => {
    const hasil = await ApiService.catatUlangTransaksi(tx);
    notifyListeners('transactions');
    notifyListeners('products');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('transactions_updated'));
      window.dispatchEvent(new Event('products_updated'));
    }
    return hasil;
  },
  periksaJurnalSesiLalu: () => ApiService.periksaJurnalSesiLalu(),
  /**
   * Tambahan pesanan: menulis transaksi DAN mengurangi stok barang yang
   * baru ditambahkan, dalam satu batch. Lihat catatan panjang di
   * services/firestore.ts soal mengapa ini bukan updateTransaction.
   */
  tambahPesananTransaksi: async (
    transaction: Transaction,
    tambahan: { id: string; qty: number }[],
  ): Promise<Transaction> => {
    const hasil = await ApiService.tambahPesananTransaksi(transaction, tambahan);
    notifyListeners('transactions');
    notifyListeners('products');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('transactions_updated'));
      window.dispatchEvent(new Event('products_updated'));
    }
    return hasil;
  },

  updateTransaction: async (transaction: Transaction) => {
    await ApiService.updateTransaction(transaction);
    notifyListeners('transactions');
    notifyListeners('products');
    notifyListeners('cashflow');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('transactions_updated'));
      window.dispatchEvent(new Event('products_updated'));
      window.dispatchEvent(new Event('cashflow_updated'));
    }
  },
  deleteTransaction: async (id: string) => {
    await ApiService.deleteTransaction(id);
    notifyListeners('transactions');
    notifyListeners('products');
    notifyListeners('cashflow');
    notifyListeners('travel_booking_commissions');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('transactions_updated'));
      window.dispatchEvent(new Event('products_updated'));
      window.dispatchEvent(new Event('cashflow_updated'));
      window.dispatchEvent(new Event('commissions_updated'));
    }
  },

  // Purchases (Stock In)
  getPurchases: async (): Promise<Purchase[]> => {
    return await ApiService.getPurchases();
  },
  addPurchase: async (purchase: Purchase) => {
    await ApiService.addPurchase(purchase);
    notifyListeners('purchases');
    notifyListeners('products');
    notifyListeners('cashflow');
  },
  updatePurchase: async (purchase: Purchase) => {
    await ApiService.updatePurchase(purchase);
    notifyListeners('purchases');
    notifyListeners('products');
    notifyListeners('cashflow');
  },
  deletePurchase: async (id: string) => {
    await ApiService.deletePurchase(id);
    notifyListeners('purchases');
    notifyListeners('products');
    notifyListeners('cashflow');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('purchases_updated'));
      window.dispatchEvent(new Event('products_updated'));
      window.dispatchEvent(new Event('cashflow_updated'));
    }
  },

  // Cash Flow
  getCashFlow: async (): Promise<CashFlow[]> => {
    return await ApiService.getCashFlow();
  },
  addCashFlow: async (cf: CashFlow) => {
    await ApiService.addCashFlow(cf);
    notifyListeners('cashflow');
  },
  updateCashFlow: async (cf: CashFlow) => {
    await ApiService.addCashFlow(cf);
    notifyListeners('cashflow');
  },
  deleteCashFlow: async (id: string) => {
    await ApiService.deleteCashFlow(id);
    notifyListeners('cashflow');
  },

  // Stock Adjustments
  getStockAdjustments: async (): Promise<any[]> => {
    return await ApiService.getStockAdjustments();
  },
  addStockAdjustment: async (adjustment: any) => {
    await ApiService.addStockAdjustment(adjustment);
    notifyListeners('stock_adjustments');
    notifyListeners('products'); // Stock changed
  },
  deleteStockAdjustment: async (adjustment: any) => {
    await ApiService.deleteStockAdjustment(adjustment);
    notifyListeners('stock_adjustments');
    notifyListeners('products'); // Stock changed
  },

  // Users
  getUsers: async (): Promise<User[]> => {
    return await ApiService.getUsers();
  },
  saveUser: async (user: User) => {
    if (!user.id) await ApiService.saveUser(user);
    else await ApiService.updateUser(user);
    notifyListeners('users');
  },
  deleteUser: async (id: string) => {
    await ApiService.deleteUser(id);
    notifyListeners('users');
  },

  // Reset Functions (SUPERADMIN ONLY)
  resetProducts: async () => {
    await ApiService.resetProducts();
    notifyListeners('products');
    notifyListeners('stock_adjustments');
  },
  resetTransactions: async (startDate?: string, endDate?: string) => {
    await ApiService.resetTransactions(startDate, endDate);
    notifyListeners('transactions');
    notifyListeners('products');
    notifyListeners('cashflow');
  },
  resetPurchases: async (startDate?: string, endDate?: string) => {
    await ApiService.resetPurchases(startDate, endDate);
    notifyListeners('purchases');
    notifyListeners('products');
    notifyListeners('cashflow');
  },
  resetCashFlow: async (startDate?: string, endDate?: string) => {
    await ApiService.resetCashFlow(startDate, endDate);
    notifyListeners('cashflow');
  },
  resetStockAdjustments: async (startDate?: string, endDate?: string) => {
    await ApiService.resetStockAdjustments(startDate, endDate);
    notifyListeners('stock_adjustments');
  },
  resetAllFinancialData: async (startDate?: string, endDate?: string) => {
    await ApiService.resetAllFinancialData(startDate, endDate);
    notifyListeners('transactions');
    notifyListeners('purchases');
    notifyListeners('cashflow');
    notifyListeners('products');
    notifyListeners('stock_adjustments');
  },
  resetMasterData: async () => {
    await ApiService.resetMasterData();
    notifyListeners('products');
    notifyListeners('categories');
    notifyListeners('customers');
    notifyListeners('suppliers');
  },
  resetAllData: async () => {
    await ApiService.resetAllData();
    notifyListeners(); // All changed
  },

  // Berita Acara Archives
  getBeritaAcaraArchives: async (): Promise<any[]> => {
    return await ApiService.getBeritaAcaraArchives();
  },
  getBeritaAcaraByDate: async (date: string): Promise<any | null> => {
    return await ApiService.getBeritaAcaraByDate(date);
  },
  saveBeritaAcaraArchive: async (archive: any, notify: boolean = true) => {
    const docId = archive.id || `ba_${archive.date}`;
    await ApiService.saveBeritaAcaraArchive({
      ...archive,
      id: docId,
      updatedAt: archive.updatedAt || Date.now(),
    });
    if (notify) {
      notifyListeners('berita_acara_archives');
    }
  },
  subscribeBeritaAcaraByDate: (date: string, callback: (data: any) => void) => {
    return ApiService.subscribeBeritaAcaraByDate(date, callback);
  },
  deleteBeritaAcaraArchive: async (id: string) => {
    await ApiService.deleteBeritaAcaraArchive(id);
    notifyListeners('berita_acara_archives');
  },

  // Travel Agents
  getTravelAgents: async (): Promise<TravelAgent[]> => {
    return await ApiService.getTravelAgents();
  },
  saveTravelAgent: async (agent: TravelAgent) => {
    if (!agent.id) await ApiService.saveTravelAgent(agent);
    else await ApiService.updateTravelAgent(agent);
    notifyListeners('travel_agents');
  },
  deleteTravelAgent: async (id: string) => {
    await ApiService.deleteTravelAgent(id);
    notifyListeners('travel_agents');
  },

  // Travel Commissions
  // ── Data Pengunjung Wisatawan ───────────────────────────────
  getVisitorLogs: async (): Promise<VisitorLog[]> => {
    return await ApiService.getVisitorLogs();
  },
  getVisitorLogsByDateRange: async (startDay: string, endDay: string): Promise<VisitorLog[]> => {
    return await ApiService.getVisitorLogsByDateRange(startDay, endDay);
  },
  saveVisitorLog: async (log: VisitorLog) => {
    if (!log.id) await ApiService.saveVisitorLog(log);
    else await ApiService.updateVisitorLog(log);
    notifyListeners('visitor_logs');
  },
  deleteVisitorLog: async (id: string) => {
    await ApiService.deleteVisitorLog(id);
    notifyListeners('visitor_logs');
  },

  getTravelCommissions: async (): Promise<TravelBookingCommission[]> => {
    return await ApiService.getTravelCommissions();
  },
  saveTravelCommission: async (commission: TravelBookingCommission) => {
    if (!commission.id) await ApiService.saveTravelCommission(commission);
    else await ApiService.updateTravelCommission(commission);
    notifyListeners('travel_commissions');
  },
  deleteTravelCommission: async (id: string) => {
    await ApiService.deleteTravelCommission(id);
    notifyListeners('travel_commissions');
  },

  // Open Bills (Tagihan Terbuka) — kini di Firestore, lihat migrasi di bawah.
  getOpenBills: async (): Promise<OpenBill[]> => {
    await migrasiOpenBills();
    return ApiService.getOpenBills();
  },
  saveOpenBill: async (bill: OpenBill) => {
    await ApiService.saveOpenBill(bill);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('open_bills_updated'));
    }
    notifyListeners('open_bills');
  },
  deleteOpenBill: async (id: string) => {
    await ApiService.deleteOpenBill(id);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('open_bills_updated'));
    }
    notifyListeners('open_bills');
  },

  /** Daftar akun biaya Berita Acara, dipakai bersama semua perangkat. */
  getExpenseAccounts: async (): Promise<string[]> => {
    const tersimpan = await ApiService.getExpenseAccounts();
    if (tersimpan.length > 0) return tersimpan;

    // Belum pernah disimpan ke Firestore. Kalau perangkat ini masih
    // memegang daftar lamanya di localStorage, daftar itulah yang
    // dipakai sebagai isi awal — supaya akun biaya yang sudah disusun
    // karyawan tidak hilang saat pindah ke penyimpanan bersama.
    const warisan = bacaAkunBiayaLokal();
    if (warisan.length > 0) {
      // Kegagalan menyimpan tidak boleh menggagalkan pembacaan: daftarnya
      // sudah ada di tangan, dan melempar di sini hanya akan memunculkan
      // banner merah untuk masalah yang tidak dirasakan pengguna.
      // Penyimpanannya akan dicoba lagi pada pemuatan berikutnya.
      try {
        await ApiService.saveExpenseAccounts(warisan);
      } catch (error) {
        console.error('Gagal memindahkan akun biaya ke Firestore, akan dicoba lagi:', error);
      }
      return warisan;
    }
    return [];
  },

  saveExpenseAccounts: async (options: string[]) => {
    await ApiService.saveExpenseAccounts(options);
    notifyListeners('expense_accounts');
  },
};