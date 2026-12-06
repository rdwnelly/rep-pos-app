import React, { useEffect, useState, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Search, Trash2, User, Plus, Minus, ShoppingBag, Printer, CreditCard, Banknote, Clock, ScanLine, StickyNote, Image as ImageIcon, X, ChevronLeft, ClipboardList, CheckCircle, BadgePercent, Receipt } from 'lucide-react';
import { useData } from '../hooks/useData';
import { StorageService } from '../services/storage';
import { pesanPerbaikiKeranjang, uraianMasalahStok, type MasalahStok } from '../utils/stokKeranjang';
import { Product, CartItem, PaymentStatus, Transaction, PaymentMethod, User as UserType, Customer, StoreSettings, TransactionType, Category, TravelBookingCommission, CommissionMethod, CommissionStatus, OpenBill, VisitorLog } from '../types';
import { formatIDR, formatNumber, generateId, formatDate, toCanonicalDate, toCanonicalDay } from '../utils';
import { generatePrintInvoice, PrintInvoiceOptions } from '../utils/printHelpers';
import { useBluetoothPrinter } from '../hooks/useBluetoothPrinter';
import { generateESCPOSReceipt } from '../utils/escposEncoder';
import { playBeep } from '../utils/soundEffect';
import { QrisPaymentModal } from '../components/QrisPaymentModal';
import { BankSelectorGrid } from '../components/BankSelectorGrid';
import { VisitorLogModal, VisitorPrefill } from '../components/VisitorLogModal';
import { analyzeVisitorServices } from '../utils/visitorEstimate';
import { tandaTiketKeranjang } from '../utils/asalPengunjung';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useDaftarBertahap } from '../hooks/useDaftarBertahap';
import { periksaBon, sisaBonPelanggan, bisaDibebaniBon, metodeBon } from '../utils/batasBon';
import { BATAS_PERINGATAN_BON, BATAS_TOLAK_BON } from '../types';

import { InputNominal } from '../components/InputNominal';
const FlyingItem = ({ item, cartRect }: { item: any, cartRect?: DOMRect }) => {
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    const timer = requestAnimationFrame(() => {
      requestAnimationFrame(() => setAnimate(true));
    });
    return () => cancelAnimationFrame(timer);
  }, []);

  const endX = cartRect ? cartRect.left + cartRect.width / 2 : window.innerWidth;
  const endY = cartRect ? cartRect.top + cartRect.height / 2 : 0;

  return (
    <div
      className="fixed z-[9999] pointer-events-none transition-all duration-500 ease-in-out"
      style={{
        left: item.startX - 25,
        top: item.startY - 25,
        transform: animate ? `translate(${endX - item.startX}px, ${endY - item.startY}px) scale(0.1)` : 'translate(0px, 0px) scale(1)',
        opacity: animate ? 0.3 : 1
      }}
    >
      {item.image && !item.image.includes('picsum.photos') ? (
        <img src={item.image} alt="" className="w-[50px] h-[50px] object-cover rounded-full shadow-lg border-2 border-primary" />
      ) : (
        <div className="w-[50px] h-[50px] bg-primary rounded-full shadow-lg flex items-center justify-center">
          <ShoppingBag size={24} className="text-white" />
        </div>
      )}
    </div>
  );
};
/**
 * Mengenali layanan kunjungan dari isi keranjang.
 *
 * Keempat layanan berikut sama-sama menandakan ada tamu yang datang:
 * tiket masuk, paket tour/edukasi, sewa kostum, dan homestay. Semuanya
 * dijual sebagai produk biasa, jadi penandanya hanya nama unit usaha.
 * Pola pencocokan disamakan dengan pemetaan unit usaha pada Berita Acara.
 */
export const POS: React.FC = () => {
  const bluetooth = useBluetoothPrinter();
  const products = useData(() => StorageService.getProducts(), [], 'products') || [];
  const customers = useData(() => StorageService.getCustomers(), [], 'customers') || [];
  const banks = useData(() => StorageService.getBanks(), [], 'banks') || [];
  const categories = useData(() => StorageService.getCategories(), [], 'categories') || [];
  const travelAgents = useData(() => StorageService.getTravelAgents(), [], 'travel_agents') || [];
  const storeSettings = useData(() => StorageService.getStoreSettings(), [], 'store_settings');

  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('');

  const [search, setSearch] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');

  // Customer State
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [selectedTravelAgentId, setSelectedTravelAgentId] = useState<string>('');
  const [customerName, setCustomerName] = useState('Pelanggan Umum'); // Still used for display or custom walk-in name
  const [customerPhone, setCustomerPhone] = useState('');
  const [tableNumber, setTableNumber] = useState('');

  // Payment State
  const [amountPaid, setAmountPaid] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  // Di HP rincian item pada pop-up pembayaran dilipat (hanya total yang
  // tampil), supaya form pembayaran dan tombol Bayar muat satu layar.
  const [rincianStrukTerbuka, setRincianStrukTerbuka] = useState(false);
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [paymentNote, setPaymentNote] = useState('');
  const [discount, setDiscount] = useState<number>(0);
  const [discountType, setDiscountType] = useState<'PERCENTAGE' | 'FIXED'>('FIXED');
  const [showQrisModal, setShowQrisModal] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);

  // Open Bill State
  const openBills = useData(() => StorageService.getOpenBills(), [], 'open_bills') || [];

  // Hanya transaksi yang MASIH berutang, bukan seluruh riwayat. Kuerinya
  // sudah disaring di server (paymentStatus in SEBAGIAN/BELUM_LUNAS),
  // jadi layar kasir tidak ikut mengunduh ribuan transaksi lunas hanya
  // untuk menghitung batas BON. Dipakai juga untuk menampilkan BON lama
  // pelanggan di modal pembayaran, sebelum kasir menekan simpan.
  const transaksiTerutang = useData(() => StorageService.getOutstandingTransactions(), [], 'transactions') || [];
  const [activeOpenBillId, setActiveOpenBillId] = useState<string | null>(null);
  const [showOpenBillsModal, setShowOpenBillsModal] = useState(false);
  const [openBillSearch, setOpenBillSearch] = useState('');

  // Pendataan pengunjung WAJIB sebelum transaksi bertiket disimpan.
  //
  // Dulu formulirnya muncul SETELAH transaksi tersimpan dan bisa
  // dilewati; hari yang tidak didata hanya bisa direkam sebagai estimasi
  // berasal "BELUM DIDATA". Kini handleCheckout berhenti dulu dan
  // meminta formulir ini (visitorGate). Isiannya disimpan di
  // visitorDraftRef — beserta penanda tiket di keranjang — lalu ditulis
  // ke Firestore bersama nomor faktur begitu transaksi berhasil.
  // Satu catatan per asal daerah: tamu dalam satu transaksi bisa dari
  // beberapa provinsi/negara (lihat VisitorLogModal).
  // `lanjut`: setelah formulir diisi, lanjut menyimpan ('bayar') atau
  // menampilkan QR ('qr'). Untuk QR/transfer formulir diminta SEBELUM
  // QR tampil — kalau sesudahnya, tamu sudah membayar padahal transaksi
  // belum tersimpan, dan menutup formulir berarti transaksinya hilang.
  const [visitorGate, setVisitorGate] = useState<{ prefill: VisitorPrefill; tanda: string; awal?: VisitorLog[]; lanjut: 'bayar' | 'qr' } | null>(null);
  const visitorDraftRef = useRef<{ logs: VisitorLog[]; tanda: string } | null>(null);
  // Cadangan: formulir setelah transaksi, hanya bila penyimpanan
  // otomatis di atas ditolak server — isiannya ikut dibawa.
  const [visitorPrefill, setVisitorPrefill] = useState<(VisitorPrefill & { awal?: VisitorLog[] }) | null>(null);

  // Create/Edit Open Bill Popup Modal State
  const [showCreateOpenBillModal, setShowCreateOpenBillModal] = useState(false);
  const [openBillTableInput, setOpenBillTableInput] = useState('');
  const [openBillNameInput, setOpenBillNameInput] = useState('');
  const [openBillPhoneInput, setOpenBillPhoneInput] = useState('');
  const [openBillNoteInput, setOpenBillNoteInput] = useState('');

  // Reset Cart & Open Bill State
  const resetCartAndState = () => {
    setCart([]);
    visitorDraftRef.current = null;
    setActiveOpenBillId(null);
    setSelectedCustomerId('');
    setCustomerName('Pelanggan Umum');
    setCustomerPhone('');
    setTableNumber('');
    setDiscount(0);
    setDiscountType('FIXED');
    setSelectedTravelAgentId('');
    setPaymentNote('');
    setAmountPaid('');
    setPaymentMethod(PaymentMethod.CASH);
    setSelectedBankId('');
    setOpenBillTableInput('');
    setOpenBillNameInput('');
    setOpenBillPhoneInput('');
    setOpenBillNoteInput('');
  };

  // Open Save Open Bill Pop-up Modal (or Direct Update if existing)
  const handleOpenSaveOpenBillModal = async () => {
    if (cart.length === 0) {
      alert('Keranjang masih kosong! Silakan tambahkan pesanan terlebih dahulu.');
      return;
    }

    // Jika sedang mengedit Open Bill yang sudah ada, langsung perbarui secara otomatis tanpa popup modal!
    if (activeOpenBillId) {
      const existingBill = openBills.find(b => b.id === activeOpenBillId);
      if (existingBill) {
        const targetTable = tableNumber.trim() || existingBill.tableNumber || '';
        const targetCustomer = customerName.trim() || existingBill.customerName || 'Pelanggan Umum';
        const nowIso = new Date().toISOString();

        const updatedBill: OpenBill = {
          ...existingBill,
          tableNumber: targetTable || undefined,
          customerName: targetCustomer,
          items: [...cart],
          subtotal,
          discount,
          discountType,
          discountAmount: discountAmountValue,
          totalAmount,
          notes: paymentNote || existingBill.notes,
          updatedAt: nowIso
        };

        await StorageService.saveOpenBill(updatedBill);
        playBeep();

        alert(`✓ Open Bill #${existingBill.billNumber} (${targetTable ? `Meja ${targetTable}` : targetCustomer}) berhasil diperbarui!`);
        resetCartAndState();
        return;
      }
    }

    // Jika Open Bill BARU, buka modal popup pengisian Meja / Pelanggan
    setOpenBillTableInput(tableNumber || '');
    setOpenBillNameInput(customerName === 'Pelanggan Umum' ? '' : customerName);
    setOpenBillPhoneInput(customerPhone || '');
    setOpenBillNoteInput(paymentNote || '');
    setShowCreateOpenBillModal(true);
  };

  // Execute Save or Update Open Bill from Pop-up Modal
  const executeSaveOpenBill = async () => {
    const targetTable = openBillTableInput.trim();
    const targetCustomer = openBillNameInput.trim() || (selectedCustomerId ? customers.find(c => c.id === selectedCustomerId)?.name : '') || 'Pelanggan Umum';

    if (!targetTable && (!targetCustomer || targetCustomer === 'Pelanggan Umum')) {
      alert('Mohon isi Nomor Meja atau Nama Pelanggan terlebih dahulu untuk mencatat Open Bill!');
      return;
    }

    // Also update parent state if filled
    if (targetTable) setTableNumber(targetTable);
    if (targetCustomer) setCustomerName(targetCustomer);
    if (openBillPhoneInput) setCustomerPhone(openBillPhoneInput);
    if (openBillNoteInput) setPaymentNote(openBillNoteInput);

    const existingBill = activeOpenBillId ? openBills.find(b => b.id === activeOpenBillId) : null;
    const billId = activeOpenBillId || generateId();
    const billNumber = existingBill?.billNumber || `OB-${targetTable ? `M${targetTable}-` : ''}${Math.floor(1000 + Math.random() * 9000)}`;
    const nowIso = new Date().toISOString();

    const newOpenBill: OpenBill = {
      id: billId,
      billNumber: billNumber,
      tableNumber: targetTable || undefined,
      customerName: targetCustomer,
      customerId: selectedCustomerId || undefined,
      customerPhone: openBillPhoneInput || undefined,
      items: [...cart],
      subtotal,
      discount,
      discountType,
      discountAmount: discountAmountValue,
      totalAmount,
      cashierId: currentUser.id || 'cashier',
      cashierName: currentUser.name || 'Kasir',
      travelAgentId: selectedTravelAgentId || undefined,
      notes: openBillNoteInput || undefined,
      status: 'OPEN',
      createdAt: existingBill?.createdAt || nowIso,
      updatedAt: nowIso
    };

    await StorageService.saveOpenBill(newOpenBill);
    playBeep();

    alert(`✓ Open Bill #${billNumber} (${targetTable ? `Meja ${targetTable}` : targetCustomer}) berhasil disimpan!`);
    setShowCreateOpenBillModal(false);
    resetCartAndState();
  };

  // Load Open Bill to Cart
  const handleLoadOpenBill = (bill: OpenBill) => {
    setActiveOpenBillId(bill.id);
    setCart(bill.items || []);
    setTableNumber(bill.tableNumber || '');
    setCustomerName(bill.customerName || 'Pelanggan Umum');
    setSelectedCustomerId(bill.customerId || '');
    setCustomerPhone(bill.customerPhone || '');
    setDiscount(bill.discount || 0);
    setDiscountType(bill.discountType || 'FIXED');
    setSelectedTravelAgentId(bill.travelAgentId || '');
    setPaymentNote(bill.notes || '');
    setAmountPaid('');
    setPaymentMethod(PaymentMethod.CASH);
    setSelectedBankId('');
    setShowOpenBillsModal(false);
  };

  // Delete Open Bill
  const handleDeleteOpenBill = async (id: string, billNumber: string) => {
    if (confirm(`Hapus / Batalkan Open Bill #${billNumber}?`)) {
      await StorageService.deleteOpenBill(id);
      if (activeOpenBillId === id) {
        resetCartAndState();
      }
    }
  };

  // Browser Print Helper (uses hidden iframe to bypass popup blocker, with window.open fallback)
  const printViaBrowser = (tx: Transaction, printOptions?: PrintInvoiceOptions) => {
    const settings = storeSettings || ({ name: 'Kasir REP' } as StoreSettings);
    const html = generatePrintInvoice(tx, settings, formatIDR, formatDate, printOptions);

    try {
      // Prioritas 1: Gunakan hidden iframe (100% kebal dari pemblokiran popup browser)
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.setAttribute('aria-hidden', 'true');
      document.body.appendChild(iframe);

      const doc = iframe.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(html);
        doc.close();

        setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch (e) {
            console.warn('Iframe print trigger:', e);
          }
        }, 250);

        setTimeout(() => {
          try {
            document.body.removeChild(iframe);
          } catch (e) {}
        }, 60000);
        return;
      }
    } catch (e) {
      console.warn('Iframe print error, falling back to window.open:', e);
    }

    // Prioritas 2: Fallback ke window.open
    const w = window.open('', '_blank', 'width=800,height=600');
    if (!w) {
      alert("Popup blocker mencegah cetak struk. Mohon izinkan popup untuk website ini di pengaturan browser Anda.");
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.focus();
  };

  const handlePrintTemporarySlip = async (bill: OpenBill) => {
    const billTx: Transaction = {
      id: bill.id,
      invoiceNumber: bill.billNumber,
      date: bill.createdAt,
      items: bill.items,
      totalAmount: bill.totalAmount,
      amountPaid: 0,
      change: 0,
      paymentStatus: PaymentStatus.UNPAID,
      paymentMethod: PaymentMethod.CASH,
      customerName: bill.customerName || 'Pelanggan Umum',
      customerPhone: bill.customerPhone,
      tableNumber: bill.tableNumber,
      cashierId: bill.cashierId,
      cashierName: bill.cashierName || currentUser.name || 'Kasir',
      discount: bill.discount,
      discountType: bill.discountType,
      discountAmount: bill.discountAmount,
      paymentNote: bill.notes
    };

    const isBtMode = storeSettings?.useBluetoothPrinter || !!localStorage.getItem('bt_printer_paired');

    if (isBtMode) {
      try {
        let connected = bluetooth.isConnected;
        if (!connected) {
          try {
            connected = await bluetooth.connect({ silentOnly: true });
          } catch {
            connected = false;
          }
        }
        if (!connected) {
          try {
            connected = await bluetooth.connect({ silentOnly: false });
          } catch {
            connected = false;
          }
        }

        if (connected) {
          // storeSettings masih undefined sebelum termuat; pakai pola
          // fallback yang sama seperti printReceipt di atas.
          const baseSettings = storeSettings || ({ name: 'Kasir REP' } as StoreSettings);
          const options = { ...baseSettings, cashierName: bill.cashierName || currentUser.name || 'Kasir', isTemporarySlip: true };
          await bluetooth.print(generateESCPOSReceipt(billTx, options));
          alert(`Struk pesanan sementara Open Bill #${bill.billNumber} berhasil dicetak!`);
          return;
        }

        // Jika Bluetooth tidak terhubung / dibatalkan, tawarkan cetak via browser
        if (confirm("Printer Bluetooth tidak terhubung. Apakah Anda ingin mencetak menggunakan dialog printer browser?")) {
          printViaBrowser(billTx, { isTemporarySlip: true });
        }
      } catch (err: any) {
        console.error("[BT Printer] Cetak gagal:", err);
        if (confirm(`Gagal mencetak struk via Bluetooth: ${err.message || 'Periksa koneksi printer.'}. Apakah Anda ingin mencetak menggunakan printer browser?`)) {
          printViaBrowser(billTx, { isTemporarySlip: true });
        }
      }
      return;
    }

    // Default Browser Print
    printViaBrowser(billTx, { isTemporarySlip: true });
  };

  // Kasir yang sedang login. Dibaca dari AuthContext, bukan dari salinan
  // di localStorage: salinan itu ditulis pada onAuthStateChanged sementara
  // layar sudah mulai merender pada event yang sama, jadi pembacaan
  // pertama bisa mendapat objek kosong — dan cashierId pada transaksi
  // pertama sesi itu sempat kosong.
  const currentUser = useCurrentUser();
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Pagination / Virtualization State
  // Reset ke 20 saat penyaring berubah ditangani useDaftarBertahap,
  // saat render — bukan lewat useEffect yang membuat daftar lama
  // sempat terlihat sekejap sebelum melompat ke atas.
  const [visibleCount, setVisibleCount] = useDaftarBertahap(20, [search, selectedCategory]);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  // Mobile State
  const [showMobileCart, setShowMobileCart] = useState(false);

  // Micro-animations State
  const cartIconRef = useRef<HTMLDivElement>(null);
  const [flyingItems, setFlyingItems] = useState<Array<{ id: string, startX: number, startY: number, image?: string }>>([]);

  useEffect(() => {
    // Auto focus search for scanner
    searchInputRef.current?.focus();
  }, []);

  // Update customer name & phone when ID changes
  useEffect(() => {
    if (selectedCustomerId) {
      const c = customers.find(cust => cust.id === selectedCustomerId);
      if (c) {
        setCustomerName(c.name);
        setCustomerPhone(c.phone || '');
      }
    } else {
      setCustomerName('Pelanggan Umum');
      setCustomerPhone('');
    }
  }, [selectedCustomerId, customers]);

  // Scan Logic (Enter Key)
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && search) {
      // Try to find exact match first (Scanner behavior)
      const exactMatch = products.find(p => p.sku.toLowerCase() === search.toLowerCase());
      if (exactMatch) {
        playBeep();
        addToCart(exactMatch);
        setSearch(''); // Clear for next scan
      }
    }
  };

  const addToCart = (product: Product, event?: React.MouseEvent) => {
    const price = product.price;
    if (price === 0) {
      alert(`Peringatan: Harga produk "${product.name}" adalah 0 / belum diset untuk tipe harga ini. Item tidak dapat ditambahkan.`);
      return;
    }

    setCart(prev => {
      // Validate Stock: Check total quantity of this product across all cart items (mixed price types)
      const currentTotalQty = prev
        .filter(item => item.id === product.id)
        .reduce((sum, item) => sum + item.qty, 0);

      if (currentTotalQty >= product.stock) {
        alert(`Gagal menambah: Stok produk "${product.name}" tersisa ${product.stock}.`);
        return prev;
      }

      const existing = prev.find(item => item.id === product.id);
      if (existing) {
        return prev.map(item =>
          (item.id === product.id)
            ? { ...item, qty: item.qty + 1 }
            : item
        );
      }
      // price calculated above is used here
      return [...prev, { ...product, qty: 1, finalPrice: price }];
    });

    if (event && cartIconRef.current) {
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      const startX = rect.left + rect.width / 2;
      const startY = rect.top + rect.height / 2;
      const id = Date.now().toString() + Math.random().toString();
      setFlyingItems(prev => [...prev, { id, startX, startY, image: product.image }]);
      setTimeout(() => {
        setFlyingItems(prev => prev.filter(item => item.id !== id));
      }, 500);
    }
  };

  const updateCartItem = (index: number, updates: Partial<CartItem>) => {
    setCart(prev => {
      const newCart = [...prev];
      newCart[index] = { ...newCart[index], ...updates };
      return newCart;
    });
  };

  const removeFromCart = (index: number) => {
    setCart(prev => prev.filter((_, i) => i !== index));
  };


  const subtotal = useMemo(() => {
    return cart.reduce((sum, item) => sum + (item.finalPrice * item.qty), 0);
  }, [cart]);

  const discountAmountValue = useMemo(() => {
    if (discountType === 'PERCENTAGE') {
      // Limit max 100%
      const val = Math.min(discount, 100);
      return Math.round((subtotal * val) / 100);
    }
    // Limit max to subtotal
    return Math.min(discount, subtotal);
  }, [subtotal, discount, discountType]);

  const totalAmount = useMemo(() => {
    return Math.max(0, subtotal - discountAmountValue);
  }, [subtotal, discountAmountValue]);

  /**
   * BON pelanggan ini yang sudah ada, dihitung ulang setiap kali
   * pelanggannya berganti. Ditampilkan di modal pembayaran supaya
   * kasir melihat angkanya SEBELUM menekan simpan — bukan setelah
   * ditolak.
   */
  const bonLamaPelanggan = useMemo(
    () => sisaBonPelanggan(
      transaksiTerutang,
      { customerId: selectedCustomerId, customerName },
    ),
    [transaksiTerutang, selectedCustomerId, customerName],
  );

  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const matchSearch = p.name.toLowerCase().includes(search.toLowerCase()) || p.sku.toLowerCase().includes(search.toLowerCase());
      const matchCategory = selectedCategory ? p.categoryId === selectedCategory : true;
      return matchSearch && matchCategory;
    });
  }, [products, search, selectedCategory]);

  const visibleProducts = useMemo(() => {
    return filteredProducts.slice(0, visibleCount);
  }, [filteredProducts, visibleCount]);


  // Infinite Scroll Observer
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setVisibleCount((prev) => prev + 20);
        }
      },
      { threshold: 0.5 }
    );

    if (loadMoreRef.current) {
      observer.observe(loadMoreRef.current);
    }

    return () => {
      if (loadMoreRef.current) {
        observer.unobserve(loadMoreRef.current);
      }
    };
  }, [loadMoreRef.current, filteredProducts]);

  /**
   * Buka formulir Data Pengunjung bila keranjang berisi Tiket/Tarif Masuk
   * yang belum didata. true = formulir dibuka, proses berhenti dulu.
   */
  const mintaDataPengunjung = (lanjut: 'bayar' | 'qr'): boolean => {
    const infoTiket = analyzeVisitorServices(cart, categories);
    if (infoTiket.serviceTypes.length === 0) return false;
    const tanda = tandaTiketKeranjang(infoTiket);
    if (visitorDraftRef.current?.tanda === tanda) return false;
    setVisitorGate({
      tanda,
      lanjut,
      awal: visitorDraftRef.current?.logs,
      prefill: {
        ticketRevenue: infoTiket.revenue,
        suggestedPax: infoTiket.suggestedPax,
        suggestedChild: infoTiket.suggestedChild,
        ticketRevenueChild: infoTiket.revenueChild,
        serviceTypes: infoTiket.serviceTypes,
        soldSummary: infoTiket.soldSummary,
        agentId: selectedTravelAgentId || undefined,
        agentName: travelAgents.find(a => a.id === selectedTravelAgentId)?.name,
      },
    });
    return true;
  };

  /**
   * Stok TERBARU di server untuk barang di keranjang. Daftar produk di
   * layar ini dimuat sekali, jadi barang yang sudah dihapus/digabung atau
   * stoknya habis di perangkat lain tetap terlihat — dan server menolak
   * SELURUH transaksi bila keranjang memuatnya. null = tidak bisa dicek
   * (offline / lambat); transaksi tetap jalan seperti biasa.
   */
  const cekStokServer = (): Promise<MasalahStok[] | null> =>
    StorageService.periksaKeranjangKeServer(cart);

  /** Generate QRIS: periksa keranjang & data pengunjung SEBELUM tamu membayar. */
  const tampilkanQr = async () => {
    if (!selectedBankId) {
      alert("Pilih rekening bank tujuan terlebih dahulu!");
      return;
    }
    const masalah = await cekStokServer();
    if (masalah?.length) {
      alert(pesanPerbaikiKeranjang(masalah));
      return;
    }
    if (mintaDataPengunjung('qr')) return;
    setAmountPaid(totalAmount.toString());
    setShowQrisModal(true);
  };

  // Satu proses bayar dalam satu waktu: ketukan ganda pada "Bayar &
  // Cetak" / "Konfirmasi Sukses" tidak boleh mencatat transaksi dua kali.
  const sedangBayarRef = useRef(false);
  const handleCheckout = async () => {
    if (sedangBayarRef.current) return;
    sedangBayarRef.current = true;
    try {
      await prosesCheckout();
    } finally {
      sedangBayarRef.current = false;
    }
  };

  const prosesCheckout = async () => {
    // PENTING: connect bluetooth SEGERA di awal handler (dalam user gesture context).
    // requestDevice() akan ditolak browser jika dipanggil setelah beberapa await,
    // karena gesture context sudah hilang.
    if (storeSettings?.useBluetoothPrinter && !bluetooth.isConnected) {
      try {
        await bluetooth.connect({ silentOnly: true });
      } catch (e: any) {
        console.error("Bluetooth connect failed:", e);
        // Lanjut proses transaksi — print akan di-skip jika tidak terhubung
      }
    }

    let paid = (paymentMethod === PaymentMethod.TRANSFER || paymentMethod === PaymentMethod.QRIS)
      ? totalAmount
      : (parseFloat(amountPaid) || 0);

    // Validation: Check for zero price items
    const zeroPriceItems = cart.filter(item => item.finalPrice === 0);
    if (zeroPriceItems.length > 0) {
      alert(`Peringatan: Terdapat item dengan harga 0 / tanpa harga di keranjang. Mohon periksa kembali.`);
      return;
    }

    // Validation: Ensure no items exceed stock
    // Group quantities by Product ID
    const productQuantities: Record<string, number> = {};
    cart.forEach(item => {
      productQuantities[item.id] = (productQuantities[item.id] || 0) + item.qty;
    });

    const stockErrors: string[] = [];
    Object.keys(productQuantities).forEach(productId => {
      const item = cart.find(i => i.id === productId);
      if (item) {
        if (productQuantities[productId] > item.stock) {
          stockErrors.push(`- ${item.name}: Pesan ${productQuantities[productId]}, Stok tersedia ${item.stock}`);
        }
      }
    });

    if (stockErrors.length > 0) {
      alert(`Transaksi tidak dapat diproses! Item berikut melebihi stok:\n${stockErrors.join('\n')}`);
      return;
    }


    // Validation
    if ((paymentMethod === PaymentMethod.TEMPO || paymentMethod === PaymentMethod.BON) && paid === 0) {
      paid = 0;
    } else if ((paymentMethod === PaymentMethod.TEMPO || paymentMethod === PaymentMethod.BON) && paid > totalAmount) {
      alert('Peringatan: Jumlah pembayaran tidak boleh melebihi total harga barang untuk metode pembayaran BON / Hutang!');
      return;
    } else if (paymentMethod !== PaymentMethod.TEMPO && paymentMethod !== PaymentMethod.BON && paymentMethod !== PaymentMethod.TRANSFER && paymentMethod !== PaymentMethod.QRIS && paid < totalAmount) {
      alert('Pembayaran kurang!');
      return;
    }

    if (paymentMethod === PaymentMethod.TRANSFER && !selectedBankId) {
      alert('Silakan pilih rekening bank tujuan transfer.');
      return;
    }

    // ── Stok terbaru di server ──────────────────────────────────
    // Sebelum formulir pengunjung, supaya kasir tidak mengisi formulir
    // lalu ditolak. Untuk QR/transfer pemeriksaan pertama sudah terjadi
    // sebelum QR tampil; yang tertangkap di sini hanya perubahan selama
    // tamu memindai — uangnya SUDAH diterima, jadi transaksinya tetap
    // dicatat tanpa memotong stok barang bermasalah.
    const masalahStok = await cekStokServer();
    let lewatiStok: string[] = [];
    let catatanStok: string | undefined;
    if (masalahStok?.length) {
      const sudahDibayarQr = paymentMethod === PaymentMethod.TRANSFER || paymentMethod === PaymentMethod.QRIS;
      if (!sudahDibayarQr) {
        alert(pesanPerbaikiKeranjang(masalahStok));
        return;
      }
      const uraian = uraianMasalahStok(masalahStok);
      if (!confirm(
        'Uang QR/transfer sudah diterima, tetapi menurut server:\n\n'
        + uraian.map((u) => `- ${u}`).join('\n')
        + '\n\nOK = tetap catat transaksi ini (stok barang di atas TIDAK dipotong; periksa saat cek stok).\n'
        + 'Batal = kembali ke keranjang.',
      )) return;
      lewatiStok = masalahStok.map((m) => m.id);
      catatanStok = `Stok tidak dipotong saat bayar: ${uraian.join('; ')}`;
    }

    // ── Data Pengunjung wajib untuk Tiket Masuk / Tarif Masuk ───────
    // Diminta SETELAH validasi pembayaran (supaya kasir tidak mengisi
    // formulir lalu ditolak karena uang kurang) dan SEBELUM batas BON,
    // supaya konfirmasi BON tidak muncul dua kali. Isian hanya berlaku
    // untuk tiket yang sama; keranjang berubah → formulir diminta lagi
    // dengan isian sebelumnya sebagai awal.
    if (mintaDataPengunjung('bayar')) return;

    // ── Batas BON ─────────────────────────────────────────────────
    // Diperiksa SETELAH semua validasi lain dan SEBELUM dokumennya
    // dibangun, supaya tidak ada transaksi separuh jadi kalau ditolak.
    //
    // Yang dibandingkan bukan nilai transaksi ini, tapi total utang
    // pelanggan setelahnya. Lihat utils/batasBon.ts.
    const putusan = periksaBon({
      metode: paymentMethod,
      totalAmount,
      amountPaid: paid,
      pelanggan: { customerId: selectedCustomerId, customerName },
      transaksiTerutang,
    });
    if (putusan?.keputusan === 'tolak') {
      alert(putusan.pesan);
      return;
    }
    if (putusan?.keputusan === 'peringatan' && !confirm(putusan.pesan)) {
      return;
    }

    const isDebt = paid < totalAmount;
    const status = isDebt ? (paid > 0 ? PaymentStatus.PARTIAL : PaymentStatus.UNPAID) : PaymentStatus.PAID;
    const selectedBank = banks.find(b => b.id === selectedBankId);

    const transaction: Transaction = {
      // id: generateId(), // Handled by backend (F3)
      id: '', // Send empty or handle in backend logic
      type: TransactionType.SALE,
      date: toCanonicalDate(),
      items: cart,
      totalAmount,
      amountPaid: paid,
      change: paid - totalAmount,
      paymentStatus: status,
      paymentMethod: paymentMethod,
      paymentNote: paymentNote || '',
      bankId: selectedBankId || '',
      bankName: selectedBank?.bankName || '',
      customerId: selectedCustomerId || '',
      customerName: customerName || 'Pelanggan Umum',
      customerPhone: customerPhone || (selectedCustomerId ? customers.find(c => c.id === selectedCustomerId)?.phone : ''),
      customerAddress: selectedCustomerId ? customers.find(c => c.id === selectedCustomerId)?.address || '' : '',
      cashierId: currentUser.id || 'unknown',
      cashierName: currentUser.name || 'Kasir',
      discount: discount > 0 ? discount : 0,
      discountType: discount > 0 ? discountType : 'FIXED',
      discountAmount: discountAmountValue > 0 ? discountAmountValue : 0,
      tableNumber: tableNumber || undefined,
      catatanStok,
    };

    let savedTransaction: Transaction;
    try {
      savedTransaction = await StorageService.addTransaction(transaction, { lewatiStok });
    } catch (error) {
      console.error(error);
      // "Silakan coba lagi" saja menyesatkan kalau yang menolak adalah
      // aturan Firestore: mengulang akan gagal lagi dengan cara yang
      // sama. Penyebab paling sering adalah stok yang sudah habis
      // diambil perangkat lain — penjaga stok di server menolak
      // transaksi yang membuat stok berakhir minus.
      const err = error as { code?: string; message?: string };
      const ditolakAturan =
        err?.code === 'permission-denied' ||
        /permission|insufficient/i.test(String(err?.message ?? ''));
      alert(
        ditolakAturan
          ? 'Transaksi DITOLAK server dan TIDAK tersimpan.\n\n'
            + 'Penyebab paling sering: ada barang yang stoknya sudah habis '
            + 'atau produknya sudah dihapus/digabung di perangkat lain.\n\n'
            + 'Muat ulang halaman untuk melihat stok terbaru, lalu '
            + 'sesuaikan keranjangnya. Mengulang tanpa mengubah keranjang akan '
            + 'ditolak lagi.'
          : 'Gagal memproses transaksi — transaksi TIDAK tersimpan. Silakan coba lagi.',
      );
      return;
    }

    // ── Transaksi SUDAH tersimpan ───────────────────────────────────
    // Langkah sesudahnya (cetak, komisi agen, tutup Open Bill, data
    // pengunjung) tidak boleh lagi berakhir dengan "Gagal memproses
    // transaksi": kasir akan menginput ulang dan transaksinya DOBEL —
    // dan dulu keranjang juga tidak direset, Open Bill tidak ditutup,
    // dan data pengunjung tidak tersimpan. Kegagalannya kini dilaporkan
    // tersendiri, setelah layar sukses.
    const susulan: string[] = [];

    // Profil toko sudah dimuat layar ini; membacanya ulang dari server
    // bisa tertahan lama saat sinyal buruk, padahal tamu menunggu struk.
    const settings: StoreSettings = storeSettings
      || await StorageService.getStoreSettings().catch(() => ({ name: 'Kasir REP' } as StoreSettings));
    const txToPrint: Transaction = { ...transaction, ...savedTransaction };

    // Build print options with QRIS code from the selected bank
    const printOptions: PrintInvoiceOptions = {
      qrisCode: selectedBank?.qrisCode,
      bankName: selectedBank?.bankName,
    };

    void printReceipt(txToPrint, settings, printOptions);

    // Otomatis buat entri Komisi Agen jika Mitra Agen dipilih saat transaksi POS
    if (selectedTravelAgentId) {
      const agent = travelAgents.find(a => a.id === selectedTravelAgentId);
      if (agent) {
        const invoiceNum = savedTransaction.invoiceNumber || `TRV-POS-${Date.now().toString().slice(-6)}`;
        const commMethod = agent.commissionMethod || CommissionMethod.PERCENTAGE;
        const commRate = agent.commissionRate !== undefined && agent.commissionRate !== null ? Number(agent.commissionRate) : 10;

        let totalComm = 0;
        if (commMethod === CommissionMethod.PERCENTAGE) {
          totalComm = Math.round((totalAmount * commRate) / 100);
        } else if (commMethod === CommissionMethod.FLAT_PER_PAX) {
          totalComm = Math.round(commRate * 1);
        } else if (commMethod === CommissionMethod.FLAT_PER_GROUP) {
          totalComm = Math.round(commRate);
        }

        const autoCommission: TravelBookingCommission = {
          id: generateId(),
          bookingCode: invoiceNum,
          agentId: agent.id,
          agentName: agent.name,
          agentCategory: agent.category,
          customerId: selectedCustomerId || '',
          touristName: customerName || 'Wisatawan POS',
          paxCount: 1,
          tourPackage: `Penjualan Kasir POS (${cart.slice(0, 2).map(i => i.name).join(', ')}${cart.length > 2 ? '...' : ''})`,
          departureDate: toCanonicalDay(),
          totalSales: totalAmount,
          commissionMethod: commMethod,
          commissionRate: commRate,
          totalCommission: totalComm,
          status: CommissionStatus.PENDING,
          notes: `Otomatis dari Kasir POS (${invoiceNum}) - Skema: ${commMethod === CommissionMethod.PERCENTAGE ? `${commRate}%` : formatIDR(commRate)}`,
          createdAt: new Date().toISOString()
        };

        try {
          await StorageService.saveTravelCommission(autoCommission);
        } catch (e: any) {
          console.error('Komisi agen gagal:', e);
          susulan.push(
            `Komisi agen ${agent.name} (${formatIDR(totalComm)}) GAGAL dicatat: ${e?.message || 'ditolak server'}. `
            + 'Catat manual lewat menu Komisi Agen.',
          );
        }
      }
    }

    // Delete Open Bill if this transaction was from an Open Bill
    if (activeOpenBillId) {
      try {
        await StorageService.deleteOpenBill(activeOpenBillId);
      } catch (e: any) {
        console.error('Open Bill gagal ditutup:', e);
        susulan.push(
          `Open Bill${tableNumber ? ` meja ${tableNumber}` : ''} gagal ditutup dan masih ada di daftar Open Bill. `
          + 'HAPUS manual dari daftar itu — JANGAN dibayar lagi, pembayarannya sudah tercatat.',
        );
      }
    }

    // Data pengunjung dikumpulkan dari keranjang SEBELUM direset.
    const visitorInfo = analyzeVisitorServices(cart, categories);
    const draftPengunjung = visitorDraftRef.current;

    // Reset
    resetCartAndState();
    setShowPaymentModal(false);
    searchInputRef.current?.focus();
    setShowSuccessModal(true);

    // Ada Tiket Masuk atau Tarif Masuk terjual -> simpan data tamu
    // yang sudah diisi kasir sebelum pembayaran, kini dengan nomor
    // fakturnya.
    //
    // Hanya dua layanan itu yang dihitung sebagai kunjungan. Keranjang
    // berisi paket tour atau sewa kostum saja tidak memerlukan data
    // ini: kostum adalah layanan tambahan bagi tamu yang sudah didata
    // saat membeli tiketnya, dan paket tidak berarti jumlah orang.
    if (visitorInfo.serviceTypes.length > 0) {
      const prefillPengunjung: VisitorPrefill = {
        transactionId: savedTransaction.id,
        invoiceNumber: savedTransaction.invoiceNumber,
        ticketRevenue: visitorInfo.revenue,
        suggestedPax: visitorInfo.suggestedPax,
        suggestedChild: visitorInfo.suggestedChild,
        ticketRevenueChild: visitorInfo.revenueChild,
        serviceTypes: visitorInfo.serviceTypes,
        soldSummary: visitorInfo.soldSummary,
        agentId: selectedTravelAgentId || undefined,
        agentName: travelAgents.find(a => a.id === selectedTravelAgentId)?.name,
      };
      if (draftPengunjung) {
        const sekarang = toCanonicalDate();
        // Pendapatan tiket sudah dibagi per asal di formulir (jumlahnya
        // tepat sama dengan visitorInfo.revenue), jadi tidak ditimpa.
        const logPengunjung: VisitorLog[] = draftPengunjung.logs.map((l) => ({
          ...l,
          date: sekarang,
          createdAt: sekarang,
          transactionId: prefillPengunjung.transactionId,
          invoiceNumber: prefillPengunjung.invoiceNumber,
        }));
        // Tidak ditunggu: saat internet putus Firestore menahan tulisan
        // ini dan mengirimnya nanti, kasir tidak boleh tertahan. Yang
        // ditangkap hanya penolakan server — formulir dibuka lagi
        // dengan isian yang sama supaya kasir tinggal menyimpan ulang.
        Promise.all(logPengunjung.map((l) => StorageService.saveVisitorLog(l))).catch((err) => {
          console.error('Data pengunjung gagal disimpan otomatis:', err);
          setVisitorPrefill({ ...prefillPengunjung, awal: logPengunjung });
        });
      } else {
        // Seharusnya tidak terjadi (handleCheckout meminta formulir
        // lebih dulu); tetap jaga agar kunjungan tidak hilang.
        setVisitorPrefill(prefillPengunjung);
      }
    }

    // Auto close after 3 seconds
    setTimeout(() => {
      setShowSuccessModal(false);
    }, 3000);

    if (susulan.length) {
      alert(
        `Transaksi ${savedTransaction.invoiceNumber || ''} SUDAH TERSIMPAN — jangan diinput ulang.\n\n`
        + susulan.join('\n\n'),
      );
    }
  };

  const printReceipt = async (tx: Transaction, settings: StoreSettings, printOptions?: PrintInvoiceOptions) => {
    const isBtMode = settings.useBluetoothPrinter || !!localStorage.getItem('bt_printer_paired');

    if (isBtMode) {
      try {
        let connected = bluetooth.isConnected;
        if (!connected) {
          try {
            connected = await bluetooth.connect({ silentOnly: true });
          } catch {
            connected = false;
          }
        }
        if (!connected) {
          try {
            connected = await bluetooth.connect({ silentOnly: false });
          } catch {
            connected = false;
          }
        }
        if (connected) {
          const escposData = generateESCPOSReceipt(tx, settings);
          await bluetooth.print(escposData);
          return;
        }

        if (confirm("Gagal mencetak via Bluetooth. Apakah Anda ingin mencetak menggunakan dialog printer browser?")) {
          printViaBrowser(tx, printOptions);
        }
      } catch (error: any) {
        console.error("[BT Printer] Cetak gagal:", error);
        alert(`Gagal mencetak struk via Bluetooth: ${error.message || 'Periksa koneksi printer.'}`);
      }
      return;
    }

    // Default Browser Print
    printViaBrowser(tx, printOptions);
  };

  return (
    <div className="flex flex-col lg:flex-row flex-1 h-full w-full gap-0 relative bg-slate-50 overflow-x-hidden">
      {flyingItems.map(item => (
        <FlyingItem key={item.id} item={item} cartRect={cartIconRef.current?.getBoundingClientRect()} />
      ))}

      {/* Product Catalog Grid Container */}
      <div className="flex-1 flex flex-col bg-slate-50 lg:border-r border-slate-200 overflow-hidden min-w-0">
        {/* Search Bar Header */}
        <div className="p-2 sm:p-4 border-b border-slate-200 flex gap-1.5 sm:gap-3 bg-white shadow-sm z-10">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4 sm:w-4.5 sm:h-4.5" />
            <label htmlFor="posSearch" className="sr-only">Cari Produk POS</label>
            <input
              id="posSearch"
              name="posSearch"
              ref={searchInputRef}
              type="text"
              placeholder="Scan Barcode atau Cari Nama Produk / Kode SKU..."
              className="w-full pl-9 pr-16 sm:pl-10 sm:pr-20 py-2 sm:py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none text-[11px] sm:text-xs font-semibold text-slate-800 transition-all"
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={handleSearchKeyDown}
            />
            {search && (
              <button
                onClick={() => {
                  setSearch('');
                  searchInputRef.current?.focus();
                }}
                className="absolute right-8 sm:right-10 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors p-1 hover:bg-slate-200 rounded-lg"
                title="Hapus pencarian"
              >
                <X size={14} />
              </button>
            )}
            <ScanLine className="absolute right-2.5 sm:right-3.5 top-1/2 -translate-y-1/2 text-amber-600 w-4 h-4 sm:w-4.5 sm:h-4.5" />
          </div>

          {/* Open Bill Button */}
          <button
            onClick={() => setShowOpenBillsModal(true)}
            className="relative flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 sm:py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-xl font-bold text-[11px] sm:text-xs transition-all shadow-xs shrink-0 cursor-pointer"
            title="Lihat Daftar Tagihan Terbuka (Open Bill / Pesanan Meja)"
          >
            <Clock size={15} className="text-amber-700 animate-spin-slow" />
            <span className="hidden sm:inline font-bold">Open Bill</span>
            {openBills.length > 0 ? (
              <span className="bg-amber-600 text-white px-1.5 sm:px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-extrabold animate-pulse">
                {openBills.length} Meja
              </span>
            ) : (
              <span className="bg-amber-200/70 text-amber-900 px-1.5 sm:px-2 py-0.5 rounded-full text-[9px] sm:text-[10px]">
                0
              </span>
            )}
          </button>
        </div>

        {/* Category Filter Horizontal Carousel */}
        <div className="bg-white border-b border-slate-200 px-2 sm:px-4 py-1.5 sm:py-2.5 sticky top-0 z-10 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-max">
            <button
              onClick={() => setSelectedCategory('')}
              className={`px-2 sm:px-3.5 py-0.5 sm:py-1.5 rounded-lg sm:rounded-xl text-[9px] sm:text-xs font-bold transition-all ${selectedCategory === ''
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
            >
              Semua Menu ({products.length})
            </button>
            {categories.map(cat => {
              const catCount = products.filter(p => p.categoryId === cat.id).length;
              return (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-2 sm:px-3.5 py-0.5 sm:py-1.5 rounded-lg sm:rounded-xl text-[9px] sm:text-xs font-bold transition-all whitespace-nowrap flex items-center gap-1 ${selectedCategory === cat.id
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                >
                  <span>{cat.name}</span>
                  <span className={`text-[8px] sm:text-[10px] px-1 py-0.2 rounded-full ${selectedCategory === cat.id ? 'bg-amber-700/50 text-white' : 'bg-slate-200 text-slate-700'
                    }`}>{catCount}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Product Cards Grid - Clear Legible Multi-Line Layout */}
        <div className="flex-1 overflow-y-auto p-2 sm:p-3.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-1.5 sm:gap-3.5 content-start pb-28 lg:pb-3 touch-scroll">
          {visibleProducts.map(product => (
            <button
              key={product.id}
              onClick={(e) => addToCart(product, e)}
              className="group flex flex-col justify-between items-start text-left bg-white border border-primary/10 rounded-2xl shadow-sm p-1.5 sm:p-2.5 hover:shadow-md hover:border-amber-500/60 transition-all active:scale-[0.98] relative overflow-hidden cursor-pointer"
              title={product.name}
            >
              <div className="w-full aspect-[4/3] sm:aspect-square bg-slate-50 rounded-lg sm:rounded-xl mb-1 sm:mb-2 overflow-hidden relative border border-slate-100 flex items-center justify-center shrink-0">
                {product.image && !product.image.includes('picsum.photos') ? (
                  <img src={product.image} alt={product.name} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-amber-50/50 text-amber-600">
                    <ImageIcon className="text-amber-400 w-6 h-6 sm:w-8 sm:h-8" />
                  </div>
                )}
                <span className={`absolute bottom-1 right-1 sm:bottom-1.5 sm:right-1.5 text-[8px] sm:text-[10px] font-extrabold px-1.5 sm:px-2 py-0.5 rounded-full backdrop-blur-md shadow-xs ${product.stock <= 5 ? 'bg-rose-600/90 text-white' : 'bg-slate-900/80 text-white'
                  }`}>
                  {product.stock} {product.unit || 'Pcs'}
                </span>
              </div>

              <div className="w-full flex-1 flex flex-col justify-between">
                <h4
                  className="font-bold text-slate-800 text-xs sm:text-[13px] leading-snug line-clamp-2 min-h-[1.7rem] sm:min-h-[2.4rem] mb-0.5 sm:mb-1 group-hover:text-amber-700 transition-colors"
                  title={product.name}
                >
                  {product.name}
                </h4>
                <div className="mt-auto pt-1 flex items-center justify-between border-t border-slate-100">
                  <span className="font-extrabold text-amber-700 text-xs sm:text-sm">
                    {product.price === 0 ? 'Rp 0' : formatIDR(product.price)}
                  </span>
                  <span className="p-1 sm:p-1.5 bg-amber-50 text-amber-700 rounded-lg group-hover:bg-amber-600 group-hover:text-white transition-colors shrink-0">
                    <Plus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  </span>
                </div>
              </div>
            </button>
          ))}
          {/* Sentinel for Infinite Scroll */}
          {visibleProducts.length < filteredProducts.length && (
            <div ref={loadMoreRef} className="col-span-full h-10 flex items-center justify-center text-slate-400 text-xs">
              Memuat lebih banyak...
            </div>
          )}
        </div>
      </div>

      {/* Mobile Bottom Bar */}
      <div className="lg:hidden fixed left-0 right-0 bilah-aksi-bawah bg-white border-t border-slate-200 px-3 py-2 sm:p-4 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)] z-[34] flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex flex-col min-w-0">
          <span className="text-[10px] sm:text-xs text-slate-500">{cart.reduce((acc, item) => acc + item.qty, 0)} Item di Keranjang</span>
          <span className="text-sm sm:text-lg font-bold text-primary truncate">{formatIDR(totalAmount)}</span>
        </div>
        <button
          onClick={() => setShowMobileCart(true)}
          className="bg-primary text-white px-3.5 sm:px-6 py-2 sm:py-3 rounded-lg sm:rounded-xl font-bold text-xs sm:text-sm hover:bg-primary-hover transition-colors shadow-lg shadow-primary/30 flex items-center gap-1.5 sm:gap-2 shrink-0"
        >
          <ShoppingBag size={16} className="sm:size-[18px]" />
          Lihat Keranjang
        </button>
      </div>

      {/* Cart Sidebar / Mobile Modal */}
      <div ref={cartIconRef} className={`
        flex flex-col bg-white
        lg:w-96 lg:static lg:h-full lg:overflow-hidden
        fixed inset-0 h-[100dvh] z-[60] transition-transform duration-300 ease-in-out w-full max-w-full overflow-hidden
        ${showMobileCart ? 'translate-x-0 pointer-events-auto visible' : 'translate-x-full pointer-events-none invisible lg:pointer-events-auto lg:visible lg:translate-x-0'}
      `}>
        <div className="p-2.5 sm:p-4 pb-[calc(0.625rem+env(safe-area-inset-bottom))] lg:pb-4 border-b border-slate-100 bg-slate-50 flex flex-col flex-1 min-h-0 overflow-hidden w-full max-w-full">

          {/* Mobile Header for Cart */}
          <div className="lg:hidden flex items-center justify-between gap-2 mb-1.5 pb-1.5 border-b border-slate-200 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                onClick={() => setShowMobileCart(false)}
                aria-label="Kembali ke katalog"
                className="p-1.5 -ml-1 hover:bg-slate-200 rounded-lg text-slate-600 shrink-0"
              >
                <ChevronLeft size={20} />
              </button>
              <h3 className="font-bold text-sm sm:text-base text-slate-800 truncate">Keranjang Belanja</h3>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary shrink-0">
              {cart.reduce((acc, item) => acc + item.qty, 0)} item
            </span>
          </div>

          {/* Active Open Bill Banner */}
          {activeOpenBillId && (
            <div className="bg-amber-500 text-white p-2 rounded-xl flex justify-between items-center text-xs font-bold mb-2 shadow-md animate-fade-in border border-amber-400 shrink-0">
              <div className="flex items-center gap-1.5">
                <Clock size={14} className="animate-spin-slow" />
                <span className="text-[11px]">Mengedit: {tableNumber ? `Meja ${tableNumber}` : customerName}</span>
              </div>
              <button
                onClick={resetCartAndState}
                className="bg-amber-700/90 hover:bg-amber-800 text-white px-2 py-0.5 rounded-lg text-[9px] uppercase font-black transition-colors"
                title="Batal mengedit Open Bill ini"
              >
                Batal Edit
              </button>
            </div>
          )}


          {/* Customer & Agent Selector Card */}
          <div className="mb-1.5 sm:mb-2 p-2 bg-white rounded-xl border border-slate-200 shadow-2xs shrink-0 space-y-1.5 min-w-0">
            <div className="relative">
              <label htmlFor="customerSearch" className="sr-only">Cari Pelanggan</label>
              <input
                id="customerSearch"
                name="customerSearch"
                type="text"
                placeholder="Cari nama pelanggan..."
                className="w-full px-2.5 pr-7 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
              />
              {customerSearch && (
                <button
                  onClick={() => setCustomerSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors p-0.5 hover:bg-slate-100 rounded"
                  title="Hapus pencarian"
                >
                  <X size={12} />
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <User size={15} className="text-slate-400 shrink-0" />
              <label htmlFor="customerSelect" className="sr-only">Pilih Pelanggan</label>
              <select
                id="customerSelect"
                name="customerSelect"
                className="bg-transparent font-semibold text-xs text-slate-700 focus:outline-none border-b border-dashed border-slate-300 w-full min-w-0 focus:border-primary transition-colors py-0.5"
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
              >
                <option value="">Pelanggan Umum (Walk-in)</option>
                {customers
                  .filter(c => c.name.toLowerCase().includes(customerSearch.toLowerCase()))
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
              </select>
            </div>

            {/* Travel Agent Selector for POS Commission */}
            {travelAgents.length > 0 && (
              <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100 min-w-0">
                <BadgePercent size={14} className="text-amber-600 flex-shrink-0" />
                <select
                  className="bg-amber-50/90 text-amber-900 font-semibold text-[11px] rounded-lg px-2 py-1 border border-amber-200 w-full min-w-0 outline-none"
                  value={selectedTravelAgentId}
                  onChange={(e) => setSelectedTravelAgentId(e.target.value)}
                >
                  <option value="">-- Pilihan Mitra Agen (Opsional Komisi) --</option>
                  {travelAgents.map(a => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.category})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Sticky/Fixed TOP Total & Checkout Summary Block */}
          <div className="mb-1.5 sm:mb-2 p-2 sm:p-2.5 bg-white rounded-xl border border-slate-200 shadow-sm shrink-0 space-y-1.5 z-10">
            <div className="flex justify-between items-center text-xs text-slate-500">
              <span>Subtotal</span>
              <span className="font-semibold text-slate-700">{formatIDR(subtotal)}</span>
            </div>
            <div className="flex justify-between items-center text-xs text-slate-500">
              <div className="flex items-center gap-1.5">
                <span>Diskon</span>
                <div className="flex items-center bg-slate-100 border border-slate-300 rounded overflow-hidden">
                  <button
                    onClick={() => { setDiscountType('FIXED'); setDiscount(0); }}
                    className={`px-1.5 py-0.5 text-[9px] font-bold ${discountType === 'FIXED' ? 'bg-primary text-white' : 'text-slate-600 hover:bg-slate-200'}`}
                  >
                    Rp
                  </button>
                  <button
                    onClick={() => { setDiscountType('PERCENTAGE'); setDiscount(0); }}
                    className={`px-1.5 py-0.5 text-[9px] font-bold ${discountType === 'PERCENTAGE' ? 'bg-primary text-white' : 'text-slate-600 hover:bg-slate-200'}`}
                  >
                    %
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1 w-20">
                <label htmlFor="discountInput" className="sr-only">Diskon</label>
                <InputNominal
                  id="discountInput"
                  name="discountInput"
                  className={`w-full text-right bg-transparent border-b border-dashed outline-none font-bold text-xs pb-0.5 ${(discountType === 'PERCENTAGE' && discount > 100) || (discountType === 'FIXED' && discount > subtotal)
                    ? 'border-red-500 text-red-600'
                    : 'border-slate-300 focus:border-primary text-slate-900'
                    }`}
                  value={discount === 0 ? '' : discount}
                  placeholder="0"
                  onChange={d => setDiscount(d ? parseFloat(d) : 0)}
                />
              </div>
            </div>

            {/* Validation Warning */}
            {discountType === 'PERCENTAGE' && discount > 100 && (
              <div className="text-right">
                <span className="text-[9px] text-red-500 font-bold">⚠ Max 100%</span>
              </div>
            )}
            {discountType === 'FIXED' && discount > subtotal && (
              <div className="text-right">
                <span className="text-[9px] text-red-500 font-bold">⚠ Max Subtotal</span>
              </div>
            )}

            {discount > 0 && (
              <div className="flex justify-between items-center text-xs text-red-500 font-medium">
                <span>Potongan</span>
                <span>-{formatIDR(discountAmountValue)}</span>
              </div>
            )}
            <div className="flex justify-between items-center pt-1 border-t border-slate-100">
              <span className="text-slate-700 font-bold text-xs">Total Tagihan</span>
              <span className="text-lg font-black text-slate-900">{formatIDR(totalAmount)}</span>
            </div>

            {/* Dual Action Buttons: Open Bill & Close Bill */}
            <div className="grid grid-cols-2 gap-1.5 sm:gap-2 pt-1">
              <button
                onClick={handleOpenSaveOpenBillModal}
                disabled={cart.length === 0}
                className="py-2 px-1.5 sm:px-2 bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-white rounded-xl font-bold shadow-md shadow-amber-500/20 transition-all flex items-center justify-center gap-1 text-[11px] sm:text-xs whitespace-nowrap disabled:opacity-50 cursor-pointer"
                title="Simpan pesanan ke Open Bill (Tagihan Terbuka)"
              >
                <Receipt size={14} className="shrink-0 sm:size-[15px]" />
                <span>{activeOpenBillId ? 'Perbarui Bill' : 'Simpan Open Bill'}</span>
              </button>

              <button
                onClick={() => {
                  if (discountType === 'PERCENTAGE' && discount > 100) {
                    alert('Diskon tidak valid: Tidak boleh lebih dari 100%');
                    return;
                  }
                  if (discountType === 'FIXED' && discount > subtotal) {
                    alert('Diskon tidak valid: Tidak boleh melebihi subtotal');
                    return;
                  }
                  setAmountPaid('');
                  setRincianStrukTerbuka(false);
                  setShowPaymentModal(true);
                }}
                disabled={cart.length === 0}
                className="py-2 px-1.5 sm:px-2 bg-primary hover:bg-primary-hover active:bg-primary text-white rounded-xl font-extrabold shadow-md shadow-primary/30 transition-all disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1 text-[11px] sm:text-xs whitespace-nowrap"
                title="Bayar dan selesaikan transaksi"
              >
                <Printer size={14} className="shrink-0 sm:size-[15px]" />
                <span>Bayar</span>
              </button>
            </div>

            {cart.length > 0 && (
              <button
                onClick={() => {
                  if (confirm('Hapus semua item di keranjang?')) {
                    setCart([]);
                  }
                }}
                className="py-1 text-[11px] text-red-600 hover:underline transition-colors flex items-center justify-center gap-1 w-full"
              >
                <Trash2 size={12} />
                Kosongkan Keranjang
              </button>
            )}
          </div>

          {/* Cart Items List - Bottom Scrollable Area */}
          <div className="flex-1 overflow-y-auto space-y-1.5 sm:space-y-2 py-1 pr-0.5 touch-scroll min-h-0">
            {cart.length === 0 && (
              <div className="flex flex-col items-center justify-center h-full text-slate-400 py-8">
                <ShoppingBag size={36} className="mb-1.5 opacity-20" />
                <p className="text-xs">Keranjang Belanja Kosong</p>
              </div>
            )}
            {cart.map((item, idx) => (
              <div key={idx} className="flex flex-col gap-1.5 p-2 bg-white rounded-xl border border-slate-200 text-xs">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <h5 className="font-bold text-slate-800 text-[11px] sm:text-xs leading-snug line-clamp-2 flex-1 min-w-0">{item.name}</h5>
                  <button
                    onClick={() => removeFromCart(idx)}
                    className="p-1 -mr-0.5 -mt-0.5 hover:bg-red-50 rounded text-red-500 hover:text-red-600 transition-colors shrink-0"
                    title="Hapus item"
                    aria-label={`Hapus ${item.name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="text-[10px] text-slate-500 font-medium truncate min-w-0">
                    @{formatIDR(item.finalPrice)} / {item.unit || 'Pcs'}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center bg-slate-100 rounded-lg border border-slate-200">
                      <button onClick={() => item.qty > 1 ? updateCartItem(idx, { qty: item.qty - 1 }) : removeFromCart(idx)} className="p-1 hover:bg-slate-200 rounded text-slate-600"><Minus size={12} /></button>
                      <label htmlFor={`qty-${idx}`} className="sr-only">Quantity</label>
                      <input
                        id={`qty-${idx}`}
                        name={`qty-${idx}`}
                        type="text"
                        inputMode="numeric"
                        className="text-xs font-extrabold w-8 text-center bg-transparent outline-none p-0"
                        value={item.qty === 0 ? '' : item.qty}
                        onChange={(e) => {
                          const val = e.target.value.replace(/[^0-9]/g, '');
                          if (val === '') {
                            updateCartItem(idx, { qty: 0 });
                            return;
                          }
                          let newQty = parseInt(val);
                          const otherEntriesQty = cart.reduce((sum, cItem, cIdx) => (cItem.id === item.id && cIdx !== idx) ? sum + cItem.qty : sum, 0);
                          if (newQty + otherEntriesQty > item.stock) {
                            alert(`Jumlah melebihi stok! Stok tersedia: ${item.stock}.`);
                            newQty = Math.max(0, item.stock - otherEntriesQty);
                          }
                          updateCartItem(idx, { qty: newQty });
                        }}
                        onBlur={() => {
                          if (item.qty === 0) updateCartItem(idx, { qty: 1 });
                        }}
                      />
                      <button
                        onClick={() => {
                          const totalQty = cart.filter(cItem => cItem.id === item.id).reduce((sum, cItem) => sum + cItem.qty, 0);
                          if (totalQty < item.stock) {
                            updateCartItem(idx, { qty: item.qty + 1 });
                          } else {
                            alert(`Stok habis! Maksimal ${item.stock}`);
                          }
                        }}
                        className={`p-1 rounded ${cart.filter(cItem => cItem.id === item.id).reduce((sum, cItem) => sum + cItem.qty, 0) >= item.stock ? 'text-slate-300 cursor-not-allowed' : 'hover:bg-slate-200 text-slate-600'}`}
                        disabled={cart.filter(cItem => cItem.id === item.id).reduce((sum, cItem) => sum + cItem.qty, 0) >= item.stock}
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                    <span className="text-[11px] sm:text-xs font-extrabold text-slate-800 whitespace-nowrap text-right">{formatIDR(item.finalPrice * item.qty)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>


      {/* Payment Modal */}
      {
        showPaymentModal && createPortal(
          <div className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-black/50 backdrop-blur-sm z-[9999] flex items-center justify-center p-0 md:p-4 overflow-hidden animate-fade-in">
            {/* Di HP pop-up ini memenuhi layar (h-full mengikuti fixed inset-0,
                sehingga selalu pas dengan viewport meski keyboard muncul atau
                bilah alamat peramban berubah). */}
            <div className="bg-white rounded-none md:rounded-2xl w-full max-w-5xl shadow-2xl overflow-hidden flex flex-col md:flex-row h-full md:h-auto md:max-h-[90vh]">

              {/* Sisi Kiri: Receipt Preview */}
              <div className="w-full md:w-5/12 bg-slate-50 border-b md:border-b-0 md:border-r border-slate-200 px-3 py-2 md:p-6 flex flex-col relative overflow-hidden max-h-[38dvh] md:max-h-none shrink-0 md:shrink">
                {/* Di HP rincian item dilipat: yang tampil hanya total dan
                    tombol "Rincian". Bila dibuka, daftar item bergulir di
                    dalam panel ini sehingga form pembayaran tetap terlihat. */}
                <div className="md:hidden flex justify-between items-center pb-1 mb-1 border-b border-slate-200 shrink-0">
                  <h3 className="text-sm font-bold text-slate-800">Detail Pembayaran</h3>
                  <button onClick={() => setShowPaymentModal(false)} aria-label="Tutup" className="p-1 -mr-1 hover:bg-slate-100 rounded-full text-slate-500 transition-colors cursor-pointer">
                    <X size={18} />
                  </button>
                </div>
                <div className="hidden md:block text-center mb-4 pb-4 border-b border-dashed border-slate-300 shrink-0">
                  <h4 className="font-bold text-lg text-slate-800">{storeSettings?.name || 'Toko'}</h4>
                  <p className="text-xs text-slate-500">Preview Struk Pembayaran</p>
                </div>
                <div className={`${rincianStrukTerbuka ? 'block' : 'hidden'} md:block flex-1 min-h-0 overflow-y-auto pr-1 md:pr-2 pb-1.5 md:pb-0 space-y-1.5 md:space-y-3 font-mono text-[11px] md:text-sm text-slate-700`}>
                  {cart.map((item, idx) => (
                    <div key={idx}>
                      <div className="font-semibold break-words">{item.name}</div>
                      <div className="flex justify-between gap-2 text-[10px] md:text-xs text-slate-500 mt-0.5">
                        <span>{item.qty} x {formatIDR(item.finalPrice)}</span>
                        <span className="font-medium text-slate-700 whitespace-nowrap">{formatIDR(item.finalPrice * item.qty)}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className={`${rincianStrukTerbuka ? 'pt-1.5 border-t border-dashed' : ''} md:pt-4 md:mt-4 md:border-t md:border-dashed border-slate-300 font-mono text-[11px] md:text-sm shrink-0`}>
                  <div className={`${rincianStrukTerbuka ? 'flex' : 'hidden'} md:flex justify-between mb-0.5 md:mb-1 text-slate-600`}>
                    <span>Subtotal</span>
                    <span>{formatIDR(subtotal)}</span>
                  </div>
                  {discountAmountValue > 0 && (
                    <div className={`${rincianStrukTerbuka ? 'flex' : 'hidden'} md:flex justify-between mb-0.5 md:mb-1 text-red-500`}>
                      <span>Diskon</span>
                      <span>-{formatIDR(discountAmountValue)}</span>
                    </div>
                  )}
                  <div className={`flex flex-wrap justify-between items-center gap-x-2 gap-y-1 font-bold text-sm md:text-lg text-slate-900 ${rincianStrukTerbuka ? 'mt-1 pt-1 border-t border-slate-300' : ''} md:mt-3 md:pt-3 md:border-t md:border-slate-300`}>
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span>TOTAL</span>
                      <button
                        type="button"
                        onClick={() => setRincianStrukTerbuka(v => !v)}
                        aria-expanded={rincianStrukTerbuka}
                        className="md:hidden font-sans text-[10px] font-semibold text-primary bg-primary/10 rounded-full px-2 py-0.5 whitespace-nowrap cursor-pointer"
                      >
                        {rincianStrukTerbuka ? 'Tutup ▴' : `Rincian ${cart.reduce((s, i) => s + i.qty, 0)} item ▾`}
                      </button>
                    </span>
                    <span className="whitespace-nowrap">{formatIDR(totalAmount)}</span>
                  </div>
                </div>
              </div>

              {/* Sisi Kanan: Input Pembayaran & Numpad */}
              <div className="w-full md:w-7/12 flex flex-col bg-white overflow-hidden flex-1 min-h-0 md:max-h-[90vh]">
                {/* Header (Fixed) */}
                <div className="hidden md:flex justify-between items-center px-6 py-4 border-b border-slate-100 shrink-0">
                  <h3 className="text-xl font-bold text-slate-800">Detail Pembayaran</h3>
                  <button onClick={() => setShowPaymentModal(false)} aria-label="Tutup" className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition-colors cursor-pointer">
                    <X size={20} />
                  </button>
                </div>

                {/* Scrollable Form Body */}
                <div className="flex-1 min-h-0 overflow-y-auto p-2.5 md:p-6 space-y-2.5 md:space-y-4.5 touch-scroll">
                  {/* Customer & Phone & Table */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 md:gap-3">
                    <div className="col-span-2 sm:col-span-1 min-w-0">
                      <label htmlFor="customerNameInput" className="block text-[10px] md:text-xs font-semibold text-slate-500 mb-0.5 md:mb-1.5 uppercase tracking-wider">Pelanggan</label>
                      <input
                        id="customerNameInput"
                        type="text"
                        className="w-full px-2.5 py-1.5 md:p-2.5 bg-slate-50 border border-slate-200 rounded-lg md:rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-xs"
                        placeholder="Nama (Opsional)"
                        value={customerName === 'Pelanggan Umum' ? '' : customerName}
                        onChange={(e) => setCustomerName(e.target.value || 'Pelanggan Umum')}
                        disabled={!!selectedCustomerId}
                      />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="customerPhoneInput" className="block text-[10px] md:text-xs font-semibold text-slate-500 mb-0.5 md:mb-1.5 uppercase tracking-wider">No. HP / WA</label>
                      <input
                        id="customerPhoneInput"
                        type="text"
                        className="w-full px-2.5 py-1.5 md:p-2.5 bg-slate-50 border border-slate-200 rounded-lg md:rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-xs"
                        placeholder="0812..."
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        disabled={!!selectedCustomerId}
                      />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="tableNumberInput" className="block text-[10px] md:text-xs font-semibold text-slate-500 mb-0.5 md:mb-1.5 uppercase tracking-wider">Meja</label>
                      <input
                        id="tableNumberInput"
                        type="text"
                        className="w-full px-2.5 py-1.5 md:p-2.5 bg-slate-50 border border-slate-200 rounded-lg md:rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-xs"
                        placeholder="Cth: 04"
                        value={tableNumber}
                        onChange={(e) => setTableNumber(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Payment Method */}
                  <div>
                    <span className="block text-[10px] md:text-xs font-semibold text-slate-500 mb-1 md:mb-2 uppercase tracking-wider">Metode Pembayaran</span>
                    <div className="grid grid-cols-3 gap-1.5 md:gap-3">
                      <button
                        onClick={() => {
                          setPaymentMethod(PaymentMethod.CASH);
                          setSelectedBankId('');
                          if (paymentNote === 'BON Pembelian Barang (Hutang)') setPaymentNote('');
                        }}
                        className={`px-1 py-1.5 md:p-3 rounded-lg md:rounded-xl border-2 text-[10px] md:text-sm leading-tight text-center font-bold flex flex-col items-center gap-0.5 md:gap-1.5 transition-all cursor-pointer ${paymentMethod === PaymentMethod.CASH ? 'border-primary bg-primary/5 text-primary shadow-xs' : 'border-slate-100 bg-white text-slate-500 hover:border-slate-200 hover:bg-slate-50'}`}
                      >
                        <Banknote size={22} className="size-4 md:size-[22px] shrink-0" /> TUNAI
                      </button>
                      <button
                        onClick={() => {
                          setPaymentMethod(PaymentMethod.TRANSFER);
                          setAmountPaid(totalAmount.toString());
                          if (paymentNote === 'BON Pembelian Barang (Hutang)') setPaymentNote('');
                        }}
                        className={`px-1 py-1.5 md:p-3 rounded-lg md:rounded-xl border-2 text-[10px] md:text-sm leading-tight text-center font-bold flex flex-col items-center gap-0.5 md:gap-1.5 transition-all cursor-pointer ${paymentMethod === PaymentMethod.TRANSFER ? 'border-primary bg-primary/5 text-primary shadow-xs' : 'border-slate-100 bg-white text-slate-500 hover:border-slate-200 hover:bg-slate-50'}`}
                      >
                        <CreditCard size={22} className="size-4 md:size-[22px] shrink-0" /> TRANSFER
                      </button>
                      <button
                        onClick={() => {
                          if (paymentMethod !== PaymentMethod.TEMPO && paymentMethod !== PaymentMethod.BON) setPaymentNote('BON Pembelian Barang (Hutang)');
                          setPaymentMethod(PaymentMethod.BON);
                          setAmountPaid('0');
                          setSelectedBankId('');
                        }}
                        className={`px-1 py-1.5 md:p-3 rounded-lg md:rounded-xl border-2 text-[10px] md:text-sm leading-tight text-center font-bold flex flex-col items-center gap-0.5 md:gap-1.5 transition-all cursor-pointer ${(paymentMethod === PaymentMethod.TEMPO || paymentMethod === PaymentMethod.BON) ? 'border-primary bg-primary/5 text-primary shadow-xs' : 'border-slate-100 bg-white text-slate-500 hover:border-slate-200 hover:bg-slate-50'}`}
                      >
                        <Receipt size={22} className="size-4 md:size-[22px] shrink-0" /> BON / HUTANG
                      </button>
                    </div>
                  </div>

                  {/* Bank Selector */}
                  {(paymentMethod === PaymentMethod.TRANSFER || paymentMethod === PaymentMethod.TEMPO) && (
                    <BankSelectorGrid
                      banks={banks}
                      selectedBankId={selectedBankId}
                      onSelect={setSelectedBankId}
                      label={paymentMethod === PaymentMethod.TRANSFER ? 'Rekening / E-Wallet Tujuan' : 'Rekening Tujuan (Jika DP)'}
                      accent="primary"
                      allowDeselect={paymentMethod === PaymentMethod.TEMPO}
                    />
                  )}

                  {/* Amount & Numpad (Only for Cash or Tempo) */}
                  {(paymentMethod === PaymentMethod.CASH || paymentMethod === PaymentMethod.TEMPO) && (
                    <div className="animate-fade-in space-y-2 md:space-y-4">
                      <div>
                        <div className="flex justify-between items-center mb-0.5 md:mb-1.5">
                          <label className="block text-[10px] md:text-xs font-semibold text-slate-500 uppercase tracking-wider">Jumlah Diterima</label>
                        </div>
                        <div className="relative">
                          <span className="absolute left-2.5 md:left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm md:text-xl">Rp</span>
                          <input
                            type="text"
                            readOnly
                            className="w-full pl-8 md:pl-12 pr-2.5 md:pr-4 py-1.5 md:py-3 input-nominal-besar font-bold text-slate-900 bg-white border-2 border-slate-200 rounded-lg md:rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                            value={formatNumber(parseFloat(amountPaid || '0'))}
                            placeholder="0"
                          />
                        </div>

                        {/* Quick Cash Buttons */}
                        <div className="grid grid-cols-4 gap-1.5 md:gap-2 mt-1.5 md:mt-2">
                          <button onClick={() => setAmountPaid(totalAmount.toString())} className="px-1 py-1.5 md:py-2 bg-primary/10 text-primary font-bold rounded-lg text-[10px] sm:text-xs md:text-sm whitespace-nowrap hover:bg-primary/20 transition-colors cursor-pointer">Uang Pas</button>
                          <button onClick={() => setAmountPaid((parseInt(amountPaid || '0') + 50000).toString())} className="px-1 py-1.5 md:py-2 bg-slate-100 text-slate-700 font-bold rounded-lg text-[10px] sm:text-xs md:text-sm whitespace-nowrap hover:bg-slate-200 transition-colors cursor-pointer">+50.000</button>
                          <button onClick={() => setAmountPaid((parseInt(amountPaid || '0') + 100000).toString())} className="px-1 py-1.5 md:py-2 bg-slate-100 text-slate-700 font-bold rounded-lg text-[10px] sm:text-xs md:text-sm whitespace-nowrap hover:bg-slate-200 transition-colors cursor-pointer">+100.000</button>
                          <button onClick={() => setAmountPaid('')} className="px-1 py-1.5 md:py-2 bg-red-100 text-red-600 font-bold rounded-lg text-[10px] sm:text-xs md:text-sm whitespace-nowrap hover:bg-red-200 transition-colors cursor-pointer">Clear</button>
                        </div>
                      </div>

                      {/* Numeric Keypad */}
                      <div className="grid grid-cols-3 gap-1.5 md:gap-2 select-none">
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(num => (
                          <button key={num} onClick={() => setAmountPaid(prev => (prev === '0' || !prev ? num.toString() : prev + num))} className="py-1.5 md:py-3 text-sm md:text-xl font-bold bg-slate-50 border border-slate-200 rounded-lg md:rounded-xl hover:bg-slate-100 active:bg-slate-200 transition-colors cursor-pointer">
                            {num}
                          </button>
                        ))}
                        <button onClick={() => setAmountPaid(prev => prev ? prev + '000' : '0')} className="py-1.5 md:py-3 text-sm md:text-xl font-bold bg-slate-50 border border-slate-200 rounded-lg md:rounded-xl hover:bg-slate-100 active:bg-slate-200 transition-colors cursor-pointer">000</button>
                        <button onClick={() => setAmountPaid(prev => (prev === '0' || !prev ? '0' : prev + '0'))} className="py-1.5 md:py-3 text-sm md:text-xl font-bold bg-slate-50 border border-slate-200 rounded-lg md:rounded-xl hover:bg-slate-100 active:bg-slate-200 transition-colors cursor-pointer">0</button>
                        <button onClick={() => setAmountPaid(prev => prev.slice(0, -1))} className="py-1.5 md:py-3 text-sm md:text-xl font-bold bg-slate-100 border border-slate-200 rounded-lg md:rounded-xl hover:bg-slate-200 active:bg-slate-300 transition-colors flex justify-center items-center cursor-pointer">
                          ⌫
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Notes (Fully visible & clean) */}
                  <div className="md:pt-1">
                    <label htmlFor="modalPaymentNote" className="block text-[10px] md:text-xs font-semibold text-slate-500 mb-0.5 md:mb-1.5 uppercase tracking-wider">
                      Catatan Transaksi (Opsional)
                    </label>
                    <div className="relative">
                      <StickyNote size={18} className="absolute left-3 md:left-3.5 top-1/2 -translate-y-1/2 size-4 md:size-[18px] text-slate-400" />
                      <input
                        id="modalPaymentNote"
                        type="text"
                        className="w-full pl-9 md:pl-11 pr-3 md:pr-4 py-1.5 md:py-2.5 bg-slate-50 border border-slate-200 rounded-lg md:rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-xs sm:text-sm font-medium text-slate-800 placeholder:text-slate-400"
                        placeholder="Tambahkan catatan jika ada..."
                        value={paymentNote}
                        onChange={e => setPaymentNote(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Summary / Change */}
                  {(paymentMethod === PaymentMethod.CASH) && parseFloat(amountPaid) >= totalAmount && (
                    <div className="px-2.5 py-1.5 md:p-4 bg-emerald-50 rounded-lg md:rounded-xl border border-emerald-200 flex justify-between items-center gap-2 animate-fade-in">
                      <span className="text-emerald-700 font-bold uppercase tracking-wider text-[10px] md:text-sm">Kembalian</span>
                      <span className="text-sm md:text-2xl font-black text-emerald-600 whitespace-nowrap">{formatIDR(parseFloat(amountPaid) - totalAmount)}</span>
                    </div>
                  )}

                  {(paymentMethod === PaymentMethod.TEMPO || paymentMethod === PaymentMethod.BON || (paymentMethod === PaymentMethod.CASH && parseFloat(amountPaid) < totalAmount)) && (() => {
                    const bonBaru = totalAmount - (parseFloat(amountPaid) || 0);
                    const totalBon = bonBaru + bonLamaPelanggan;
                    const tanpaNama = metodeBon(paymentMethod)
                      && !bisaDibebaniBon({ customerId: selectedCustomerId, customerName });
                    const ditolak = metodeBon(paymentMethod) && totalBon > BATAS_TOLAK_BON;
                    const diperingatkan = metodeBon(paymentMethod)
                      && !ditolak && totalBon > BATAS_PERINGATAN_BON;

                    // Warna panel mengikuti keputusan, bukan sekadar hiasan:
                    // merah berarti simpan akan ditolak, kuning berarti
                    // boleh tapi sudah dekat batas.
                    const warna = (ditolak || tanpaNama)
                      ? 'bg-rose-50 border-rose-300'
                      : diperingatkan
                        ? 'bg-amber-50 border-amber-300'
                        : 'bg-orange-50 border-orange-200';

                    return (
                      <div className={`px-2.5 py-1.5 md:p-4 rounded-lg md:rounded-xl border animate-fade-in space-y-1 md:space-y-2 ${warna}`}>
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-orange-700 font-bold uppercase tracking-wider text-[10px] md:text-sm">Sisa Hutang BON</span>
                          <span className="text-sm md:text-2xl font-black text-orange-600 whitespace-nowrap">{formatIDR(bonBaru)}</span>
                        </div>

                        {bonLamaPelanggan > 0 && (
                          <div className="pt-1.5 md:pt-2 border-t border-orange-200/70 space-y-0.5 md:space-y-1">
                            <div className="flex justify-between items-center gap-2 text-[11px] md:text-[13px]">
                              <span className="text-slate-600 font-semibold min-w-0 truncate">BON lama {customerName}</span>
                              <span className="font-bold text-slate-700 whitespace-nowrap">{formatIDR(bonLamaPelanggan)}</span>
                            </div>
                            <div className="flex justify-between items-center gap-2 text-[11px] md:text-[13px]">
                              <span className="text-slate-800 font-bold uppercase tracking-wide">Total BON</span>
                              <span className="font-black text-slate-900 whitespace-nowrap">{formatIDR(totalBon)}</span>
                            </div>
                          </div>
                        )}

                        {tanpaNama && (
                          <p className="text-[11px] md:text-[13px] font-bold text-rose-700 leading-snug pt-0.5 md:pt-1">
                            BON butuh nama pelanggan — isi dulu nama atau pilih pelanggan terdaftar.
                          </p>
                        )}
                        {!tanpaNama && ditolak && (
                          <p className="text-[11px] md:text-[13px] font-bold text-rose-700 leading-snug pt-0.5 md:pt-1">
                            Melebihi batas {formatIDR(BATAS_TOLAK_BON)}. BON akan ditolak —
                            {customerName} harus melunasi {formatIDR(totalBon - BATAS_TOLAK_BON)} lebih dulu.
                          </p>
                        )}
                        {!tanpaNama && diperingatkan && (
                          <p className="text-[11px] md:text-[13px] font-bold text-amber-800 leading-snug pt-0.5 md:pt-1">
                            Sudah melewati {formatIDR(BATAS_PERINGATAN_BON)}. Sisa ruang BON {formatIDR(BATAS_TOLAK_BON - totalBon)}.
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Fixed Footer Action */}
                <div className="px-2.5 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:p-6 bg-white border-t border-slate-200 flex gap-2 md:gap-3 shrink-0 shadow-lg z-20">
                  <button onClick={() => setShowPaymentModal(false)} className="px-3 md:px-6 py-2 md:py-3.5 text-xs md:text-base text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg md:rounded-xl font-bold transition-colors cursor-pointer">Batal</button>
                  <button
                    onClick={() => {
                      if (paymentMethod === PaymentMethod.TRANSFER) {
                        void tampilkanQr();
                      } else {
                        handleCheckout();
                      }
                    }}
                    className="flex-1 py-2 md:py-3.5 bg-primary text-white rounded-lg md:rounded-xl font-bold shadow-xl shadow-primary/30 hover:bg-primary-hover hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center justify-center gap-1.5 md:gap-2 text-sm md:text-lg cursor-pointer"
                  >
                    {paymentMethod === PaymentMethod.TRANSFER ? (
                      <>Generate QRIS <ScanLine size={22} className="size-4 md:size-[22px]" /></>
                    ) : (
                      <><Printer size={22} className="size-4 md:size-[22px]" /> Bayar & Cetak</>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )
      }

      {/* QRIS Dedicated Popup Modal */}
      <QrisPaymentModal
        isOpen={showQrisModal && paymentMethod === PaymentMethod.TRANSFER && !!selectedBankId}
        onClose={() => setShowQrisModal(false)}
        onConfirm={() => {
          setShowQrisModal(false);
          handleCheckout();
        }}
        amount={totalAmount}
        bank={banks.find(b => b.id === selectedBankId)}
        storeName={storeSettings?.name}
        accent="primary"
      />

      {/* Success Modal */}
      {showSuccessModal && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-sm"
          onClick={() => setShowSuccessModal(false)}
          style={{ animation: 'fadeIn 0.2s ease-out' }}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl p-10 flex flex-col items-center gap-4 max-w-sm mx-4"
            onClick={e => e.stopPropagation()}
            style={{ animation: 'scaleIn 0.3s ease-out' }}
          >
            <div className="w-20 h-20 rounded-full bg-emerald-100 flex items-center justify-center">
              <CheckCircle size={48} className="text-emerald-500" />
            </div>
            <h3 className="text-base md:text-2xl font-bold text-slate-800">Transaksi Berhasil!</h3>
            <p className="text-slate-500 text-center text-sm">Transaksi telah berhasil diproses dan disimpan.</p>
            <button
              onClick={() => setShowSuccessModal(false)}
              className="mt-2 px-8 py-3 bg-emerald-500 text-white rounded-xl font-semibold hover:bg-emerald-600 active:scale-95 transition-all shadow-lg shadow-emerald-500/25"
            >
              OK
            </button>
          </div>
          <style>{`
            @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
            @keyframes scaleIn { from { opacity: 0; transform: scale(0.85); } to { opacity: 1; transform: scale(1); } }
          `}</style>
        </div>,
        document.body
      )}

      {/* Modal Daftar Open Bill Aktif */}
      {showOpenBillsModal && createPortal(
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[99999] flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] animate-scale-in">
            {/* Header Modal */}
            <div className="p-3 md:p-6 bg-gradient-to-r from-amber-600 to-amber-700 text-white flex justify-between items-center shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <Clock size={24} className="animate-spin-slow" />
                  <h3 className="text-xl font-bold">Daftar Open Bill Aktif</h3>
                  <span className="bg-white/20 text-white px-2.5 py-0.5 rounded-full text-xs font-bold">
                    {openBills.length} Meja/Bill
                  </span>
                </div>
                <p className="text-xs text-amber-100 mt-1">Kelola pesanan terbuka (pasca-bayar) pelanggan sebelum Close Bill</p>
              </div>
              <button
                onClick={() => setShowOpenBillsModal(false)}
                className="p-2 hover:bg-white/20 rounded-full transition-colors text-white"
              >
                <X size={20} />
              </button>
            </div>

            {/* Sub-header Search */}
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center gap-3 shrink-0">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input
                  type="text"
                  placeholder="Cari Meja, Nama Pelanggan, No. HP, atau Kode Open Bill..."
                  className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                  value={openBillSearch}
                  onChange={(e) => setOpenBillSearch(e.target.value)}
                />
              </div>
            </div>

            {/* List Body */}
            <div className="p-3 md:p-6 overflow-y-auto flex-1 space-y-4">
              {openBills.filter(b =>
                (b.tableNumber && b.tableNumber.toLowerCase().includes(openBillSearch.toLowerCase())) ||
                b.customerName.toLowerCase().includes(openBillSearch.toLowerCase()) ||
                b.billNumber.toLowerCase().includes(openBillSearch.toLowerCase())
              ).length === 0 ? (
                <div className="text-center py-12 text-slate-400">
                  <Clock size={48} className="mx-auto mb-3 opacity-30" />
                  <p className="font-semibold text-slate-600">Tidak ada Open Bill aktif</p>
                  <p className="text-xs text-slate-400 mt-1">Buat Open Bill baru dari layar Kasir dengan memasukkan nomor meja atau nama pelanggan</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {openBills
                    .filter(b =>
                      (b.tableNumber && b.tableNumber.toLowerCase().includes(openBillSearch.toLowerCase())) ||
                      b.customerName.toLowerCase().includes(openBillSearch.toLowerCase()) ||
                      b.billNumber.toLowerCase().includes(openBillSearch.toLowerCase())
                    )
                    .map(b => (
                      <div key={b.id} className="bg-white border border-amber-200/80 rounded-2xl p-4 shadow-sm hover:shadow-md transition-all flex flex-col justify-between space-y-3 relative overflow-hidden group">
                        <div className="flex justify-between items-start">
                          <div>
                            <div className="flex items-center gap-2">
                              {b.tableNumber ? (
                                <span className="px-2.5 py-1 bg-amber-500 text-white rounded-lg text-xs font-black uppercase tracking-wider">
                                  MEJA {b.tableNumber}
                                </span>
                              ) : (
                                <span className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-lg text-xs font-bold">
                                  PELANGGAN
                                </span>
                              )}
                              <span className="font-mono text-xs font-bold text-slate-500">#{b.billNumber}</span>
                            </div>
                            <h4 className="font-bold text-slate-800 text-base mt-2">{b.customerName}</h4>
                            {b.customerPhone && <p className="text-xs text-slate-500">{b.customerPhone}</p>}
                          </div>
                          <div className="text-right">
                            <span className="text-xs text-slate-400 block font-mono">{formatDate(b.createdAt)}</span>
                            <span className="text-lg font-black text-amber-600 mt-1 block">{formatIDR(b.totalAmount)}</span>
                          </div>
                        </div>

                        {/* Items preview */}
                        <div className="bg-slate-50 p-2.5 rounded-xl text-xs text-slate-600 font-mono space-y-1 max-h-24 overflow-y-auto">
                          {b.items.map((item, idx) => (
                            <div key={idx} className="flex justify-between">
                              <span className="truncate max-w-[200px]">{item.qty}x {item.name}</span>
                              <span className="font-semibold text-slate-700">{formatIDR(item.finalPrice * item.qty)}</span>
                            </div>
                          ))}
                        </div>

                        {/* Action buttons */}
                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => handlePrintTemporarySlip(b)}
                              className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1 transition-colors"
                              title="Cetak Struk Pesanan Sementara / Slip Dapur"
                            >
                              <Printer size={15} />
                              <span className="hidden sm:inline">Cetak Slip</span>
                            </button>
                            <button
                              onClick={() => handleDeleteOpenBill(b.id, b.billNumber)}
                              className="p-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl text-xs font-semibold transition-colors"
                              title="Hapus / Batalkan Open Bill"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>

                          <div className="flex gap-1.5">
                            <button
                              onClick={() => handleLoadOpenBill(b)}
                              className="px-3 py-2 bg-amber-100 hover:bg-amber-200 text-amber-900 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors"
                            >
                              <Plus size={15} />
                              Tambah Pesanan
                            </button>
                            <button
                              onClick={() => {
                                handleLoadOpenBill(b);
                                setRincianStrukTerbuka(false);
                                setShowPaymentModal(true);
                              }}
                              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-sm transition-colors"
                            >
                              <CreditCard size={15} />
                              Close Bill
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal Popup Input Open Bill Baru */}
      {showCreateOpenBillModal && createPortal(
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[99999] flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col animate-scale-in">
            {/* Header Modal */}
            <div className="p-3 md:p-6 bg-gradient-to-r from-amber-500 to-amber-600 text-white flex justify-between items-center shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <Receipt size={22} />
                  <h3 className="text-lg font-bold">
                    {activeOpenBillId ? 'Perbarui Open Bill' : 'Catat Open Bill Baru'}
                  </h3>
                </div>
                <p className="text-xs text-amber-100 mt-1">Masukkan Nomor Meja atau Nama Pelanggan</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateOpenBillModal(false)}
                className="p-2 hover:bg-white/20 rounded-full transition-colors text-white"
              >
                <X size={20} />
              </button>
            </div>

            {/* Form Body */}
            <div className="p-3 md:p-6 space-y-4 text-slate-800">
              {/* Quick Select Meja Pills */}
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">Pilih Cepat Meja</label>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1 bg-slate-50 rounded-xl border border-slate-200">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'VIP 1', 'VIP 2', 'Bungkus'].map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setOpenBillTableInput(m)}
                      className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all ${openBillTableInput === m
                        ? 'bg-amber-500 text-white shadow-sm scale-105'
                        : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
                        }`}
                    >
                      {m === 'Bungkus' ? 'Takeaway' : `Meja ${m}`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Input Nomor Meja */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nomor Meja <span className="text-amber-600">*</span>
                </label>
                <input
                  type="text"
                  autoFocus
                  placeholder="Cth: 04, Meja 12, atau VIP"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-semibold focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
                  value={openBillTableInput}
                  onChange={(e) => setOpenBillTableInput(e.target.value)}
                />
              </div>

              {/* Input Nama Pelanggan */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama Pelanggan / Pemesan <span className="text-amber-600">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Cth: Pak Budi / Rian"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-semibold focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
                  value={openBillNameInput}
                  onChange={(e) => setOpenBillNameInput(e.target.value)}
                />
              </div>

              {/* Input No HP */}
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">No. HP / WA (Opsional)</label>
                <input
                  type="text"
                  placeholder="0812..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-amber-500"
                  value={openBillPhoneInput}
                  onChange={(e) => setOpenBillPhoneInput(e.target.value)}
                />
              </div>

              {/* Order Notes */}
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Catatan Meja / Pesanan (Opsional)</label>
                <input
                  type="text"
                  placeholder="Cth: Tanpa pedas, Minta garpu ekstra..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-amber-500"
                  value={openBillNoteInput}
                  onChange={(e) => setOpenBillNoteInput(e.target.value)}
                />
              </div>

              {/* Summary Preview */}
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 flex justify-between items-center text-xs">
                <span className="font-semibold text-amber-900">Total Tagihan ({cart.reduce((s, i) => s + i.qty, 0)} item)</span>
                <span className="font-black text-amber-700 text-sm">{formatIDR(totalAmount)}</span>
              </div>
            </div>

            {/* Footer Action */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex gap-3">
              <button
                type="button"
                onClick={() => setShowCreateOpenBillModal(false)}
                className="w-1/3 py-3 text-slate-600 bg-slate-200 hover:bg-slate-300 rounded-xl font-bold text-xs transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeSaveOpenBill}
                className="w-2/3 py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-extrabold text-xs shadow-lg shadow-amber-500/30 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Receipt size={16} />
                Simpan & Catat Open Bill
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Data Pengunjung WAJIB sebelum transaksi bertiket disimpan */}
      <VisitorLogModal
        key={visitorGate?.tanda || 'visitor-gate-idle'}
        isOpen={!!visitorGate}
        wajibSebelumBayar
        onClose={() => setVisitorGate(null)}
        prefill={visitorGate?.prefill}
        awal={visitorGate?.awal}
        recordedById={currentUser.id || ''}
        recordedByName={currentUser.name || 'Kasir'}
        onLanjutBayar={(logs) => {
          if (!visitorGate) return;
          visitorDraftRef.current = { logs, tanda: visitorGate.tanda };
          const lanjut = visitorGate.lanjut;
          setVisitorGate(null);
          if (lanjut === 'qr') {
            // Data tamu sudah lengkap — baru sekarang QR ditampilkan.
            setAmountPaid(totalAmount.toString());
            setShowQrisModal(true);
            return;
          }
          // Masih dalam klik kasir, jadi printer Bluetooth tetap boleh
          // disambungkan oleh handleCheckout.
          void handleCheckout();
        }}
      />

      {/* Cadangan: data pengunjung yang ditolak server saat disimpan otomatis */}
      <VisitorLogModal
        key={visitorPrefill?.transactionId || 'visitor-idle'}
        isOpen={!!visitorPrefill}
        onClose={() => setVisitorPrefill(null)}
        prefill={visitorPrefill || undefined}
        awal={visitorPrefill?.awal}
        recordedById={currentUser.id || ''}
        recordedByName={currentUser.name || 'Kasir'}
      />

    </div>
  );
};