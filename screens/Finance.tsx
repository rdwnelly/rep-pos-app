import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useRentangTanggal } from '../hooks/useRentangTanggal';
import { TombolRentang } from '../components/TombolRentang';
import { createPortal } from 'react-dom';
import { useData } from '../hooks/useData';
import { StorageService } from '../services/storage';
import { Transaction, PaymentStatus, CashFlow, CashFlowType, Purchase, Supplier, PaymentMethod, CashFlow as CashFlowTypeInterface, StoreSettings, BankAccount, User, UserRole, TransactionType, PurchaseType, Category } from '../types';
import { formatIDR, formatDate, formatDateDateOnly, formatTimeOnly, exportToCSV, generateId, exportToExcel, toCanonicalDate, hariToko, parseWaktuToko, STORE_TIME_ZONE } from '../utils';
import { jenisKasKeluar } from '../utils/labaRugi';
import { generatePrintInvoice, generatePrintTransactionDetail, generatePrintPurchaseDetail, generatePrintPurchaseNote, buildReportLetterhead, REPORT_LETTERHEAD_STYLES, REPORT_PRINT_SCRIPT, REPORT_LOGO_SRC } from '../utils/printHelpers';
import { generateESCPOSReceipt } from '../utils/escposEncoder';
import { useBluetoothPrinter } from '../hooks/useBluetoothPrinter';
import { ArrowDownLeft, ArrowUpRight, Download, Plus, Printer, FileText, Filter, RotateCcw, X, Eye, ShoppingBag, Calendar, Clock, Search, ArrowUpDown, ArrowUp, ArrowDown, Trash2, FileSpreadsheet, Bluetooth, Receipt, UserCheck, Truck, DollarSign, PieChart, BookOpen, RefreshCw, Tag, Layers, CreditCard, ChevronDown, ChevronRight, CheckCircle2 } from 'lucide-react';
import { ConfirmationModal } from '../components/ui/ConfirmationModal';
import { SortIcon } from '../components/SortIcon';
import { pesanTolakanStok, pesanTolakanHapusTransaksi } from '../utils/pesanTolakanStok';
import { TambahPesananModal } from '../components/TambahPesananModal';

import { InputNominal } from '../components/InputNominal';
import { MenuLainnya, useLayarLebar } from '../components/responsif';
export type FinanceTab = 'history' | 'debt_customer' | 'purchase_history' | 'debt_supplier' | 'cashflow' | 'profit_loss' | 'manual_cash_report';

interface FinanceProps {
    currentUser: User | null;
    defaultTab?: FinanceTab;
    /**
     * Tab yang boleh tampil di halaman ini. Riwayat Transaksi, Piutang
     * Pelanggan, dan Keuangan (Arus Kas/Laba Rugi/Kas Manual) sekarang
     * menu terpisah, tapi tetap satu komponen: proses retur, pelunasan
     * BON, Tambah Pesanan, dan hapus transaksi tidak perlu digandakan.
     * Kosong = semua tab (perilaku lama).
     */
    tabs?: FinanceTab[];
    /** Judul halaman, dipakai bila hanya satu tab yang tampil. */
    judul?: string;
}

export const Finance: React.FC<FinanceProps> = ({ currentUser, defaultTab = 'history', tabs, judul }) => {
    const [activeTab, setActiveTab] = useState<FinanceTab>(defaultTab);

    // Data State with useData
    // Bawaan 30 hari terakhir, bukan "semua". Lihat hooks/useRentangTanggal.ts.
    const rentang = useRentangTanggal();
    const { startDate, setStartDate, endDate, setEndDate } = rentang;
    // Laptop (≥1024px): detail BON di panel samping. HP/tablet: lembar bawah.
    const layarLebar = useLayarLebar();
    // ≥768px: tabel Riwayat Transaksi. Di bawahnya: daftar kartu (tabel tidak
    // dirender sama sekali, supaya penanda "muat berikutnya" ikut daftar HP).
    const layarMd = useLayarLebar(768);
    const [filterHpTerbuka, setFilterHpTerbuka] = useState(false);

    /*
     * Tiga koleksi terbesar di aplikasi, dulu diunduh UTUH setiap kali
     * Riwayat & Utang dibuka — layar yang paling sering dibuka kasir.
     *
     * Sekarang yang diunduh rentangnya, ditambah tiga hal yang tidak boleh
     * ikut terpotong (lihat getDataRentang):
     *
     *   - piutang & utang yang belum lunas, semua waktu — tab Piutang dan
     *     Utang tidak memakai saringan tanggal, dan harus tetap lengkap;
     *   - seluruh retur — openReturnTxModal / openReturnPurchaseModal
     *     menghitung sisa yang boleh diretur dari retur sebelumnya; kalau
     *     retur lama hilang, retur berikutnya bisa melebihi jumlah yang
     *     dijual;
     *   - dokumen yang dirujuk silang — faktur di balik baris arus kas,
     *     transaksi induk sebuah retur.
     *
     * Daftar riwayat, Laba Rugi, dan Kas Manual semuanya memakai versi
     * filtered* yang disaring tanggal, jadi dokumen tambahan itu tidak
     * muncul di sana dan tidak menggeser angka apa pun.
     */
    const dataRentang = useData(
        () => StorageService.getDataRentang(startDate, endDate, { utang: true, pembelian: true, kas: true }),
        [startDate, endDate],
        ['transactions', 'purchases', 'cashflow'],
    );
    const transactions = dataRentang?.transactions || [];
    const purchases = dataRentang?.purchases || [];
    const cashFlows = dataRentang?.cashFlows || [];
    const suppliers = useData(() => StorageService.getSuppliers(), [], 'suppliers') || [];
    const customers = useData(() => StorageService.getCustomers(), [], 'customers') || [];
    const banks = useData(() => StorageService.getBanks(), [], 'banks') || [];
    const divisions = useData(() => StorageService.getDivisions(), [], 'divisions') || [];
    const categories = useData(() => StorageService.getCategories(), [], 'categories') || [];
    const users = useMemo(() => {
        // 1. Group by ID first to merge "username" vs "FullName" for the same user ID
        const usersById = new Map<string, string>(); // ID -> Name

        const processUser = (id: string | number | undefined, name: string | undefined) => {
            if (!id || !name) return;
            const strId = String(id);

            if (!usersById.has(strId)) {
                usersById.set(strId, name);
            } else {
                const existingName = usersById.get(strId)!;
                // Heuristic: Prefer longer name (e.g. "Administrator" over "admin")
                // This helps avoid showing username when proper name is available
                if (name.length > existingName.length) {
                    usersById.set(strId, name);
                }
            }
        };

        transactions.forEach(t => processUser(t.cashierId, t.cashierName));
        cashFlows.forEach(cf => processUser(cf.userId, cf.userName));
        purchases.forEach(p => processUser(p.userId, p.userName));

        // 2. Extract unique names
        // But we want to return the ID as the key, and the Best Name as the label.

        return Array.from(usersById.entries())
            .map(([id, name]) => ({ id, name }))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [transactions, cashFlows, purchases]);
    const [storeSettings, setStoreSettings] = useState<StoreSettings | null>(null);

    // Pagination State
    const [visibleCount, setVisibleCount] = useState(20);
    const loadMoreRef = useRef<HTMLDivElement>(null);

    // Filter State
    const [searchQuery, setSearchQuery] = useState('');
    const [categoryFilter, setCategoryFilter] = useState(''); // Filter category for cashflow
    const [paymentMethodFilter, setPaymentMethodFilter] = useState(''); // Filter payment method for cashflow
    const [statusFilter, setStatusFilter] = useState(''); // Filter payment status/type for transactions/purchases
    const [userFilter, setUserFilter] = useState(''); // Filter by user/cashier
    const [txPaymentMethodFilter, setTxPaymentMethodFilter] = useState<string>(''); // Filter payment method for transactions
    const [txCategoryFilter, setTxCategoryFilter] = useState<string>(''); // Filter category for transactions
    const [txGroupMode, setTxGroupMode] = useState<'none' | 'category' | 'method'>('none'); // Group view mode: none | category | method
    const [groupByPaymentMethod, setGroupByPaymentMethod] = useState<boolean>(false); // Legacy fallback flag

    // Sort State
    const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);

    /**
     * Semua penyaring, urutan, dan paginasi kembali ke awal saat tab
     * berganti.
     *
     * Dulu ini dua useEffect terpisah yang diletakkan DI ATAS deklarasi
     * state yang dipanggilnya — badan efeknya menyebut setCategoryFilter
     * dan kawan-kawan puluhan baris sebelum keduanya ada. Itu jalan
     * hanya karena efek berjalan setelah render; memindahkan satu baris
     * saja bisa membuatnya meledak, dan eslint menandainya enam kali.
     *
     * Sekarang satu blok, diletakkan setelah semua state-nya ada, dan
     * penyesuaiannya dilakukan saat render — pola yang dianjurkan React
     * untuk menyesuaikan state ketika masukannya berubah. Tanpa commit
     * perantara, jadi hasil tab lama tidak sempat terlihat sekejap
     * dengan penyaring tab baru.
     */
    const [tabTerakhir, setTabTerakhir] = useState(activeTab);
    if (tabTerakhir !== activeTab) {
        setTabTerakhir(activeTab);
        setVisibleCount(20);
        setCategoryFilter('');
        setPaymentMethodFilter('');
        setStatusFilter('');
        setTxPaymentMethodFilter('');
        setTxCategoryFilter('');
        setTxGroupMode('none');
        setSortConfig(null);
    }

    const handleSort = (key: string) => {
        setSortConfig(current => {
            if (current?.key === key && current.direction === 'asc') {
                return { key, direction: 'desc' };
            }
            return { key, direction: 'asc' };
        });
    };

    // Helper for Jakarta Date
    // Dulu memakai 'Asia/Jakarta' (WIB): transaksi pukul 00:00–01:59 WIT
    // masuk ke hari sebelumnya. Toko ini ber-WIT.
    // Hari kerja toko (WIT) di perangkat mana pun. Lihat hariToko() di utils/index.ts.
    const getJakartaDateStr = (dateStr: string) => hariToko(dateStr);

    // Detail Modal State
    const bluetooth = useBluetoothPrinter();

    // Struk yang sedang ditambah pesanannya. Pop-up-nya dirender di akhir
    // komponen; strukny sudah dipilih di sini, jadi tidak perlu halaman
    // terpisah dan tidak perlu memilih struk lagi.
    const [tambahPesananTx, setTambahPesananTx] = useState<Transaction | null>(null);
    const [detailTransaction, setDetailTransaction] = useState<Transaction | null>(null);
    const [detailPurchase, setDetailPurchase] = useState<Purchase | null>(null);

    // Debt Payment State (Customer - Piutang)
    const [selectedDebt, setSelectedDebt] = useState<Transaction | null>(null);
    // Nama pelanggan (ternormalisasi) yang riwayat BON-nya sedang dibuka.
    const [expandedDebtors, setExpandedDebtors] = useState<Set<string>>(new Set());
    // Form angsuran disembunyikan secara default; pelunasan penuh cukup satu tombol.
    const [showInstallmentForm, setShowInstallmentForm] = useState(false);
    const [repaymentAmount, setRepaymentAmount] = useState('');
    const [repaymentMethod, setRepaymentMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
    const [repaymentBankId, setRepaymentBankId] = useState('');
    const [repaymentNote, setRepaymentNote] = useState('');

    // Debt Payment State (Supplier - Utang)
    const [selectedPayable, setSelectedPayable] = useState<Purchase | null>(null);
    const [payableRepaymentAmount, setPayableRepaymentAmount] = useState('');
    const [payableRepaymentMethod, setPayableRepaymentMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
    const [payableBankId, setPayableBankId] = useState('');
    const [payableNote, setPayableNote] = useState('');

    // Purchase State (New Stock)
    const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);
    const [purchaseForm, setPurchaseForm] = useState({
        supplierId: '', description: '', amount: '', paid: '', paymentMethod: PaymentMethod.CASH, bankId: ''
    });
    const [purchaseItems, setPurchaseItems] = useState<{ id: string, qty: number, price: number, name: string }[]>([]);
    const [purchaseMode, setPurchaseMode] = useState<'items' | 'manual'>('items');
    const [purchaseProductSearch, setPurchaseProductSearch] = useState('');

    // Cashflow Entry State
    const [cfAmount, setCfAmount] = useState('');
    const [cfType, setCfType] = useState<CashFlowType>(CashFlowType.OUT);
    const [cfDesc, setCfDesc] = useState('');
    const [cfCategory, setCfCategory] = useState(''); // New State
    const [cfDivisionId, setCfDivisionId] = useState('');
    const [cfPaymentMethod, setCfPaymentMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
    const [cfBankId, setCfBankId] = useState('');

    // Return State
    const [isReturnTxModalOpen, setIsReturnTxModalOpen] = useState(false);
    const [returnTxItems, setReturnTxItems] = useState<{ id: string, qty: number, maxQty: number, price: number, name: string }[]>([]);

    const [isReturnPurchaseModalOpen, setIsReturnPurchaseModalOpen] = useState(false);
    const [returnPurchaseItems, setReturnPurchaseItems] = useState<{ id: string, qty: number, maxQty: number, price: number, name: string }[]>([]);
    const products = useData(() => StorageService.getProducts(), [], 'products') || [];
    const [productSearch, setProductSearch] = useState('');
    const [returnPurchaseMethod, setReturnPurchaseMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
    const [returnPurchaseBankId, setReturnPurchaseBankId] = useState('');
    const [returnPurchaseManualAmount, setReturnPurchaseManualAmount] = useState('');
    const [returnPurchaseMode, setReturnPurchaseMode] = useState<'items' | 'manual'>('items');
    const [returnTxNote, setReturnTxNote] = useState('');
    const [returnTxMethod, setReturnTxMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
    const [returnTxBankId, setReturnTxBankId] = useState('');
    const [returnPurchaseNote, setReturnPurchaseNote] = useState('');

    // Confirmation Modal State
    const [confirmation, setConfirmation] = useState<{
        isOpen: boolean;
        title: string;
        message: string;
        confirmLabel: string;
        cancelLabel: string;
        onConfirm: () => void;
        type: 'default' | 'danger' | 'warning';
    }>({
        isOpen: false,
        title: '',
        message: '',
        confirmLabel: 'Konfirmasi',
        cancelLabel: 'Batal',
        onConfirm: () => { },
        type: 'default'
    });

    useEffect(() => {
        StorageService.getStoreSettings().then(setStoreSettings);
    }, []);

    // Return Logic
    const openReturnTxModal = (tx: Transaction) => {
        // Prevent returning a return transaction
        if (tx.type === TransactionType.RETURN) {
            alert("Transaksi Retur tidak dapat diretur kembali.");
            return;
        }

        // Calculate previously returned quantities for this transaction
        const previousReturns = transactions.filter(t =>
            t.type === TransactionType.RETURN &&
            t.originalTransactionId === tx.id
        );

        const returnedQuantities: Record<string, number> = {};
        previousReturns.forEach(ret => {
            ret.items.forEach(item => {
                returnedQuantities[item.id] = (returnedQuantities[item.id] || 0) + item.qty;
            });
        });

        const itemsWithRemainingQty = tx.items.map(i => {
            const returnedQty = returnedQuantities[i.id] || 0;
            const remainingQty = Math.max(0, i.qty - returnedQty);

            return {
                id: i.id,
                qty: 0,
                maxQty: remainingQty,
                price: i.finalPrice,
                name: i.name
            };
        });

        // Check if there are any items left to return
        const canReturn = itemsWithRemainingQty.some(i => i.maxQty > 0);

        if (!canReturn) {
            alert("Transaksi ini sudah diretur sepenuhnya (Full Return).");
            return;
        }

        setReturnTxItems(itemsWithRemainingQty);
        setReturnTxMethod(PaymentMethod.CASH);
        setReturnTxBankId('');
        setIsReturnTxModalOpen(true);
    };

    const openReturnPurchaseModal = (purchase: Purchase) => {
        if (purchase.type === PurchaseType.RETURN) {
            alert("Pembelian Retur tidak dapat diretur kembali.");
            return;
        }

        // Calculate previously returned quantities
        const previousReturns = purchases.filter(p =>
            p.type === PurchaseType.RETURN &&
            p.originalPurchaseId === purchase.id
        );

        const returnedQuantities: Record<string, number> = {};
        previousReturns.forEach(ret => {
            // Purchase.items opsional — pembelian lama bisa tanpa rincian item.
            ret.items?.forEach(item => {
                returnedQuantities[item.id] = (returnedQuantities[item.id] || 0) + item.qty;
            });
        });

        const itemsWithRemainingQty = (purchase.items || []).map(i => {
            const returnedQty = returnedQuantities[i.id] || 0;
            const remainingQty = Math.max(0, i.qty - returnedQty);

            return {
                id: i.id,
                qty: 0,
                maxQty: remainingQty,
                price: i.finalPrice,
                name: i.name
            };
        });

        const canReturn = itemsWithRemainingQty.some(i => i.maxQty > 0);

        if (!canReturn) {
            alert("Pembelian ini sudah diretur sepenuhnya.");
            return;
        }

        setReturnPurchaseItems(itemsWithRemainingQty);
        setReturnPurchaseMode('items');
        setIsReturnPurchaseModalOpen(true);
    };

    const submitReturnTx = async () => {
        try {
            if (!detailTransaction) return;

            if (returnTxMethod === PaymentMethod.TRANSFER && !returnTxBankId) {
                alert("Pilih rekening bank untuk pengembalian dana via transfer.");
                return;
            }

            const itemsToReturn = returnTxItems.filter(i => i.qty > 0);
            if (itemsToReturn.length === 0) {
                alert("Pilih setidaknya satu barang untuk diretur.");
                return;
            }

            const totalReturnValue = itemsToReturn.reduce((sum, i) => sum + (i.qty * i.price), 0);

            // 1. Hitung Hutang Saat Ini (Sisa Tagihan)
            const currentDebt = detailTransaction.totalAmount - detailTransaction.amountPaid;

            // 2. Tentukan Alokasi Nilai Retur
            // Prioritas: Potong Hutang dulu, baru Refund Tunai
            const cutDebtAmount = Math.min(totalReturnValue, currentDebt);
            const cashRefundAmount = totalReturnValue - cutDebtAmount;

            const now = toCanonicalDate();

            // 3. Update Transaksi Asal
            // Always update isReturned status
            let updatedOriginalTx = {
                ...detailTransaction,
                isReturned: true
            };

            // Jika ada potong hutang, update payment info
            if (cutDebtAmount > 0) {
                const newPaid = detailTransaction.amountPaid + cutDebtAmount;
                const newStatus = newPaid >= detailTransaction.totalAmount ? PaymentStatus.PAID : PaymentStatus.PARTIAL;

                const updatedHistory = [...(detailTransaction.paymentHistory || [])];
                updatedHistory.push({
                    date: now,
                    amount: cutDebtAmount,
                    method: PaymentMethod.CASH, // Dianggap sebagai pembayaran via retur
                    note: 'Potong Utang (Retur Barang)'
                });

                updatedOriginalTx = {
                    ...updatedOriginalTx,
                    amountPaid: newPaid,
                    paymentStatus: newStatus,
                    paymentHistory: updatedHistory,
                    change: 0
                };
            }

            await StorageService.updateTransaction(updatedOriginalTx);

            // 4. Buat Transaksi Retur (Record Stock In & History)
            const returnTx: Transaction = {
                id: generateId(),
                type: TransactionType.RETURN,
                originalTransactionId: detailTransaction.id,
                date: now,
                items: itemsToReturn.map(i => {
                    const originalItem = detailTransaction.items.find(oi => oi.id === i.id);
                    return {
                        ...originalItem!,
                        qty: i.qty,
                        finalPrice: i.price
                    };
                }),
                totalAmount: -totalReturnValue, // Negative for return
                amountPaid: -totalReturnValue, // Anggap lunas
                change: 0,
                paymentStatus: PaymentStatus.PAID,
                paymentMethod: returnTxMethod,
                bankId: returnTxMethod === PaymentMethod.TRANSFER ? returnTxBankId : undefined,
                bankName: returnTxMethod === PaymentMethod.TRANSFER ? banks.find(b => b.id === returnTxBankId)?.bankName : undefined,
                paymentNote: `Retur dari ${detailTransaction.invoiceNumber ? `Faktur ${detailTransaction.invoiceNumber}` : `#${detailTransaction.id.substring(0, 6)}`}` + (cutDebtAmount > 0 ? ` (Potong Utang: ${formatIDR(cutDebtAmount)})` : ''),
                returnNote: returnTxNote,
                ...(detailTransaction.customerId && { customerId: detailTransaction.customerId }), // Only include if exists
                customerName: detailTransaction.customerName,
                cashierId: currentUser?.id || 'SYSTEM',
                cashierName: currentUser?.name || 'System',
                skipCashFlow: cutDebtAmount > 0 // Skip backend auto-cashflow if we are cutting debt (complex case)
            };

            await StorageService.addTransaction(returnTx);

            // 5. Record Cash Out (Hanya jika ada uang tunai yang dikembalikan)
            // If we cut debt, we skipped backend auto-cashflow, so we must add it manually here if there is a cash refund
            if (cutDebtAmount > 0 && cashRefundAmount > 0) {
                await StorageService.addCashFlow({
                    id: '',
                    date: now,
                    type: CashFlowType.OUT,
                    amount: cashRefundAmount,
                    category: 'Retur Penjualan',
                    description: `Refund Retur ${detailTransaction.invoiceNumber ? `Faktur ${detailTransaction.invoiceNumber}` : `Transaksi #${detailTransaction.id.substring(0, 6)}`}` + (returnTxMethod === PaymentMethod.TRANSFER ? ` (via ${banks.find(b => b.id === returnTxBankId)?.bankName})` : ''),
                    paymentMethod: returnTxMethod,
                    bankId: returnTxMethod === PaymentMethod.TRANSFER ? returnTxBankId : undefined,
                    bankName: returnTxMethod === PaymentMethod.TRANSFER ? banks.find(b => b.id === returnTxBankId)?.bankName : undefined,
                    userId: currentUser?.id,
                    userName: currentUser?.name,
                    referenceId: returnTx.id // Link to Return Transaction ID
                });
            }

            setIsReturnTxModalOpen(false);
            setDetailTransaction(null);
            setReturnTxNote('');

            let message = 'Retur berhasil diproses.';
            if (cutDebtAmount > 0) message += `\nDipotong dari hutang: ${formatIDR(cutDebtAmount)}`;
            if (cashRefundAmount > 0) message += `\nDikembalikan tunai: ${formatIDR(cashRefundAmount)}`;

            alert(message);
        } catch (error) {
            console.error('Error processing return:', error);
            alert(
                pesanTolakanStok(error, 'mengurangi')
                ?? `Gagal memproses retur: ${error instanceof Error ? error.message : 'Unknown error'}`,
            );
        }
    };

    const submitReturnPurchase = async () => {
        if (!detailPurchase) return;

        let totalRefund = 0;
        let itemsToReturn: any[] = [];
        let description = '';

        if (returnPurchaseMode === 'items') {
            itemsToReturn = returnPurchaseItems.filter(i => i.qty > 0);
            if (itemsToReturn.length === 0) {
                alert("Pilih setidaknya satu barang untuk diretur.");
                return;
            }
            totalRefund = itemsToReturn.reduce((sum, i) => sum + (i.qty * i.price), 0);
            description = `Retur Barang: ${itemsToReturn.map(i => i.name).join(', ')}`;
        } else {
            totalRefund = parseFloat(returnPurchaseManualAmount.replace(/[^0-9]/g, ''));
            if (totalRefund <= 0) {
                alert("Masukkan nominal retur yang valid.");
                return;
            }
            description = `Retur Nominal (Manual) dari Pembelian #${detailPurchase.id.substring(0, 6)}`;
        }

        if (returnPurchaseMethod === PaymentMethod.TRANSFER && !returnPurchaseBankId) {
            alert("Pilih rekening bank tujuan pengembalian dana.");
            return;
        }

        const selectedBank = banks.find(b => b.id === returnPurchaseBankId);

        // 1. Hitung Hutang Saat Ini (Sisa Tagihan)
        const currentDebt = detailPurchase.totalAmount - detailPurchase.amountPaid;

        // 2. Tentukan Alokasi Nilai Retur
        // Prioritas: Potong Hutang dulu, baru Refund Tunai
        const cutDebtAmount = Math.min(totalRefund, currentDebt);
        const cashRefundAmount = totalRefund - cutDebtAmount;

        const now = toCanonicalDate();

        // 3. Update Pembelian Asal (Potong Utang)
        let updatedOriginalPurchase = {
            ...detailPurchase,
            isReturned: true
        };

        if (cutDebtAmount > 0) {
            const newPaid = detailPurchase.amountPaid + cutDebtAmount;
            const newStatus = newPaid >= detailPurchase.totalAmount ? PaymentStatus.PAID : PaymentStatus.PARTIAL;

            const updatedHistory = [...(detailPurchase.paymentHistory || [])];
            updatedHistory.push({
                date: now,
                amount: cutDebtAmount,
                method: PaymentMethod.CASH, // Dianggap sebagai pembayaran via retur
                note: 'Potong Utang (Retur Pembelian)'
            });

            updatedOriginalPurchase = {
                ...updatedOriginalPurchase,
                amountPaid: newPaid,
                paymentStatus: newStatus,
                paymentHistory: updatedHistory
            };
        }

        await StorageService.updatePurchase(updatedOriginalPurchase);

        // 4. Buat Transaksi Retur Pembelian
        const returnPurchase: Purchase = {
            id: generateId(),
            type: PurchaseType.RETURN,
            date: now,
            supplierId: detailPurchase.supplierId,
            supplierName: detailPurchase.supplierName,
            originalPurchaseId: detailPurchase.id,
            description: description,
            items: returnPurchaseMode === 'items' ? itemsToReturn.map(i => {
                const product = products.find(p => p.id === i.id);
                return {
                    ...product,
                    qty: i.qty,
                    finalPrice: i.price
                } as any;
            }) : [],
            totalAmount: -totalRefund,
            amountPaid: -totalRefund,
            paymentStatus: PaymentStatus.PAID,
            paymentMethod: returnPurchaseMethod,
            bankId: returnPurchaseMethod === PaymentMethod.TRANSFER ? returnPurchaseBankId : undefined,
            bankName: selectedBank?.bankName,
            paymentHistory: [],
            returnNote: returnPurchaseNote + (cutDebtAmount > 0 ? ` (Potong Utang: ${formatIDR(cutDebtAmount)})` : ''),
            skipCashFlow: cutDebtAmount > 0 // Skip backend auto-cashflow if we are cutting debt
        };

        await StorageService.addPurchase(returnPurchase);

        // 5. Record Cash In (Hanya jika ada uang tunai yang dikembalikan)
        // If we cut debt, we skipped backend auto-cashflow, so we must add it manually here if there is a cash refund
        if (cutDebtAmount > 0 && cashRefundAmount > 0) {
            await StorageService.addCashFlow({
                id: '',
                date: now,
                type: CashFlowType.IN,
                amount: cashRefundAmount,
                category: 'Retur Pembelian',
                description: `Refund Retur Pembelian ${detailPurchase.invoiceNumber ? `Invoice ${detailPurchase.invoiceNumber}` : `#${detailPurchase.id.substring(0, 6)}`}` + (returnPurchaseMethod === PaymentMethod.TRANSFER ? ` (via ${selectedBank?.bankName})` : ''),
                paymentMethod: returnPurchaseMethod,
                bankId: returnPurchaseMethod === PaymentMethod.TRANSFER ? returnPurchaseBankId : undefined,
                bankName: selectedBank?.bankName,
                userId: currentUser?.id,
                userName: currentUser?.name,
                referenceId: returnPurchase.id
            });
        }

        setIsReturnPurchaseModalOpen(false);
        setDetailPurchase(null);
        setReturnPurchaseItems([]);
        setReturnPurchaseManualAmount('');
        setReturnPurchaseMethod(PaymentMethod.CASH);
        setReturnPurchaseBankId('');
        setReturnPurchaseNote('');

        let message = 'Retur pembelian berhasil diproses.';
        if (cutDebtAmount > 0) message += `\nDipotong dari utang: ${formatIDR(cutDebtAmount)}`;
        if (cashRefundAmount > 0) message += `\nDikembalikan tunai: ${formatIDR(cashRefundAmount)}`;

        alert(message);
    };

    // Filter Logic
    const applyDateFilter = <T extends Record<string, any>>(items: T[]): T[] => {
        if (!startDate && !endDate) return items;

        return items.filter(item => {
            const itemDateStr = getJakartaDateStr(item.date);
            if (startDate && itemDateStr < startDate) return false;
            if (endDate && itemDateStr > endDate) return false;
            return true;
        });
    };

    // Search Logic
    const applySearch = <T extends Record<string, any>>(items: T[], type: 'transaction' | 'purchase' | 'cashflow'): T[] => {
        if (!searchQuery.trim()) return items;
        const query = searchQuery.toLowerCase();

        return items.filter(item => {
            if (type === 'transaction') {
                let matchesParent = false;
                if (item.type === TransactionType.RETURN && item.originalTransactionId) {
                    const parentTx = transactions.find(t => t.id === item.originalTransactionId);
                    if (parentTx && parentTx.invoiceNumber && parentTx.invoiceNumber.toLowerCase().includes(query)) {
                        matchesParent = true;
                    }
                }

                return (
                    item.id.toLowerCase().includes(query) ||
                    (item.invoiceNumber && item.invoiceNumber.toLowerCase().includes(query)) ||
                    item.customerName.toLowerCase().includes(query) ||
                    item.cashierName.toLowerCase().includes(query) ||
                    (item.paymentNote && item.paymentNote.toLowerCase().includes(query)) ||
                    matchesParent
                );
            } else if (type === 'purchase') {
                let matchesParent = false;
                if (item.type === PurchaseType.RETURN && item.originalPurchaseId) {
                    const parentPur = purchases.find(p => p.id === item.originalPurchaseId);
                    if (parentPur && parentPur.invoiceNumber && parentPur.invoiceNumber.toLowerCase().includes(query)) {
                        matchesParent = true;
                    }
                }

                return (
                    item.supplierName.toLowerCase().includes(query) ||
                    item.description.toLowerCase().includes(query) ||
                    item.id.toLowerCase().includes(query) ||
                    (item.invoiceNumber && item.invoiceNumber.toLowerCase().includes(query)) ||
                    matchesParent
                );
            } else if (type === 'cashflow') {
                // Check if referenceId (Transaction/Purchase) has a matching invoice number
                let matchesReference = false;
                if (item.referenceId) {
                    const linkedTx = transactions.find(t => t.id === item.referenceId);
                    if (linkedTx) {
                        if (linkedTx.invoiceNumber && linkedTx.invoiceNumber.toLowerCase().includes(query)) {
                            matchesReference = true;
                        } else if (linkedTx.type === TransactionType.RETURN && linkedTx.originalTransactionId) {
                            // Deep search for parent invoice in case of Return
                            const parentTx = transactions.find(pt => pt.id === linkedTx.originalTransactionId);
                            if (parentTx && parentTx.invoiceNumber && parentTx.invoiceNumber.toLowerCase().includes(query)) {
                                matchesReference = true;
                            }
                        }
                    }

                    if (!matchesReference) {
                        const linkedPurchase = purchases.find(p => p.id === item.referenceId);
                        if (linkedPurchase) {
                            if (linkedPurchase.invoiceNumber && linkedPurchase.invoiceNumber.toLowerCase().includes(query)) {
                                matchesReference = true;
                            } else if (linkedPurchase.type === PurchaseType.RETURN && linkedPurchase.originalPurchaseId) {
                                // Deep search for parent invoice in case of Return Purchase
                                const parentPur = purchases.find(pp => pp.id === linkedPurchase.originalPurchaseId);
                                if (parentPur && parentPur.invoiceNumber && parentPur.invoiceNumber.toLowerCase().includes(query)) {
                                    matchesReference = true;
                                }
                            }
                        }
                    }
                }

                return (
                    item.category.toLowerCase().includes(query) ||
                    item.description.toLowerCase().includes(query) ||
                    matchesReference
                );
            }
            return false;
        });
    };

    // Category Filter Logic for Cashflow
    const applyCategoryFilter = (items: CashFlow[]) => {
        if (!categoryFilter) return items;
        return items.filter(cf => cf.category === categoryFilter);
    };

    const applyPaymentMethodFilter = (items: CashFlow[]) => {
        if (!paymentMethodFilter) return items;
        return items.filter(cf => cf.paymentMethod === paymentMethodFilter);
    };

    const applyCashierFilter = <T extends Record<string, any>>(items: T[], type: 'transaction' | 'purchase' | 'cashflow'): T[] => {
        // Removed to allow cashier to see all transactions in Finance views (if they have access)
        return items;
    };

    const applyStatusFilter = <T extends Record<string, any>>(items: T[], type: 'transaction' | 'purchase'): T[] => {
        if (!statusFilter) return items;

        return items.filter(item => {
            if (statusFilter === 'RETUR') {
                return item.type === (type === 'transaction' ? TransactionType.RETURN : PurchaseType.RETURN);
            }
            if (type === 'transaction' && item.type === TransactionType.RETURN) return false; // Exclude return if filtering by payment status
            if (type === 'purchase' && item.type === PurchaseType.RETURN) return false; // Exclude return if filtering by payment status

            return item.paymentStatus === statusFilter;
        });
    };

    const applyUserFilter = <T extends Record<string, any>>(items: T[], type: 'transaction' | 'purchase' | 'cashflow'): T[] => {
        if (!userFilter) return items;

        return items.filter(item => {
            // Filter by ID now, not Name.
            // Note: Data might have empty or string IDs. We match loosely assuming userFilter is the ID.
            if (type === 'transaction') {
                return String(item.cashierId || '') === userFilter;
            } else if (type === 'purchase') {
                return String(item.userId || '') === userFilter;
            } else if (type === 'cashflow') {
                return String(item.userId || '') === userFilter;
            }
            return true;
        });
    };

    const getExactTimestamp = (item: any): number => {
        if (item.createdAt) {
            const createdStr = typeof item.createdAt === 'string' ? item.createdAt.replace(' ', 'T') : item.createdAt;
            const createdTime = parseWaktuToko(createdStr).getTime();
            if (!isNaN(createdTime) && createdTime > 0) return createdTime;
        }
        if (item.date) {
            const dateStr = typeof item.date === 'string' ? item.date.replace(' ', 'T') : item.date;
            const time = parseWaktuToko(dateStr).getTime();
            if (!isNaN(time) && time > 0) return time;
        }
        if (item.id) {
            const num = Number(item.id);
            if (!isNaN(num) && num > 1000000000000) return num;
        }
        return 0;
    };

    const sortItems = <T extends Record<string, any>>(items: T[]): T[] => {
        if (!sortConfig) {
            return [...items].sort((a, b) => {
                const aTime = getExactTimestamp(a);
                const bTime = getExactTimestamp(b);
                if (bTime !== aTime) return bTime - aTime;
                const aRef = a.invoiceNumber || a.id || '';
                const bRef = b.invoiceNumber || b.id || '';
                return bRef.localeCompare(aRef);
            });
        }

        return [...items].sort((a, b) => {
            let aVal: any = a[sortConfig.key];
            let bVal: any = b[sortConfig.key];

            // Special handling for paymentStatus when sorting transactions with RETURN type
            if (sortConfig.key === 'paymentStatus') {
                // If item is a RETURN transaction, use "RETUR" as the sort value
                aVal = a.type === TransactionType.RETURN ? 'RETUR' : aVal;
                bVal = b.type === TransactionType.RETURN ? 'RETUR' : bVal;
            }

            if (sortConfig.key === 'date') {
                const aTime = getExactTimestamp(a);
                const bTime = getExactTimestamp(b);
                return sortConfig.direction === 'asc' ? aTime - bTime : bTime - aTime;
            } else if (typeof aVal === 'string' && typeof bVal === 'string') {
                aVal = aVal.toLowerCase();
                bVal = bVal.toLowerCase();
            }

            if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
            if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
            return 0;
        });
    };

    // Available categories extracted from store and transactions
    const availableTxCategories = useMemo(() => {
        const set = new Set<string>();
        categories.forEach(c => {
            if (c.name && c.name.trim()) set.add(c.name.trim());
        });
        transactions.forEach(t => {
            t.items?.forEach(item => {
                const cat = item.categoryName && item.categoryName.trim() ? item.categoryName.trim() : '';
                if (cat) set.add(cat);
            });
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [categories, transactions]);

    const applyTxCategoryFilter = (items: Transaction[]) => {
        if (!txCategoryFilter) return items;
        return items.filter(t =>
            t.items?.some(item => {
                const catName = (item.categoryName && item.categoryName.trim())
                    ? item.categoryName.trim()
                    : (categories.find(c => c.id === item.categoryId)?.name || 'Tanpa Unit Usaha');
                return catName.toLowerCase() === txCategoryFilter.toLowerCase() || item.categoryId === txCategoryFilter;
            })
        );
    };

    const applyTxPaymentMethodFilter = (items: Transaction[]) => {
        if (!txPaymentMethodFilter) return items;
        return items.filter(t => {
            if (txPaymentMethodFilter === 'TEMPO' || txPaymentMethodFilter === 'BON') {
                return (t.paymentMethod as string) === 'TEMPO' || t.paymentMethod === PaymentMethod.BON;
            }
            return t.paymentMethod === txPaymentMethodFilter;
        });
    };

    const filteredTransactions = useMemo(() => sortItems(applySearch(applyTxCategoryFilter(applyTxPaymentMethodFilter(applyDateFilter(applyUserFilter(applyStatusFilter(applyCashierFilter(transactions, 'transaction'), 'transaction'), 'transaction')))), 'transaction')), [transactions, searchQuery, startDate, endDate, sortConfig, currentUser, userFilter, statusFilter, txPaymentMethodFilter, txCategoryFilter, categories]);

    const txMethodSummary = useMemo(() => {
        let cashTotal = 0, cashCount = 0;
        let transferTotal = 0, transferCount = 0;
        let bonTotal = 0, bonCount = 0;
        let qrisTotal = 0, qrisCount = 0;

        filteredTransactions.forEach(t => {
            const m = (t.paymentMethod || '').toString().toUpperCase();
            if (m === 'CASH' || m === 'TUNAI') {
                cashTotal += t.totalAmount;
                cashCount++;
            } else if (m === 'TRANSFER' || m === 'BANK') {
                transferTotal += t.totalAmount;
                transferCount++;
            } else if (m === 'TEMPO' || m === 'BON' || m === 'HUTANG') {
                bonTotal += t.totalAmount;
                bonCount++;
            } else if (m === 'QRIS' || m === 'E-WALLET' || m === 'EWALLET') {
                qrisTotal += t.totalAmount;
                qrisCount++;
            } else {
                cashTotal += t.totalAmount;
                cashCount++;
            }
        });

        return {
            cashTotal, cashCount,
            transferTotal, transferCount,
            bonTotal, bonCount,
            qrisTotal, qrisCount
        };
    }, [filteredTransactions]);

    const groupedTransactionsByMethod = useMemo(() => {
        const groups: Record<string, Transaction[]> = {
            'TUNAI (CASH)': [],
            'TRANSFER BANK': [],
            'BON / HUTANG (TEMPO)': [],
            'QRIS / DIGITAL': [],
            'LAINNYA': []
        };

        filteredTransactions.forEach(t => {
            const m = (t.paymentMethod || '').toString().toUpperCase();
            if (m === 'CASH' || m === 'TUNAI') {
                groups['TUNAI (CASH)'].push(t);
            } else if (m === 'TRANSFER' || m === 'BANK') {
                groups['TRANSFER BANK'].push(t);
            } else if (m === 'TEMPO' || m === 'BON' || m === 'HUTANG') {
                groups['BON / HUTANG (TEMPO)'].push(t);
            } else if (m === 'QRIS' || m === 'E-WALLET' || m === 'EWALLET') {
                groups['QRIS / DIGITAL'].push(t);
            } else {
                groups['LAINNYA'].push(t);
            }
        });

        return groups;
    }, [filteredTransactions]);

    // Grouped by Category Calculation for Transactions
    const groupedTransactionsByCategory = useMemo(() => {
        const groups: {
            [catName: string]: {
                categoryName: string;
                txCount: number;
                totalQty: number;
                totalRevenue: number;
                items: {
                    transaction: Transaction;
                    categoryItems: typeof filteredTransactions[0]['items'];
                    categorySubtotal: number;
                }[];
            }
        } = {};

        filteredTransactions.forEach(t => {
            const catMapInTx: { [cat: string]: typeof t.items } = {};
            t.items?.forEach(item => {
                const cat = (item.categoryName && item.categoryName.trim())
                    ? item.categoryName.trim()
                    : (categories.find(c => c.id === item.categoryId)?.name || 'Tanpa Unit Usaha');
                if (!catMapInTx[cat]) catMapInTx[cat] = [];
                catMapInTx[cat].push(item);
            });

            if (!t.items || t.items.length === 0) {
                const cat = 'Tanpa Unit Usaha';
                if (!catMapInTx[cat]) catMapInTx[cat] = [];
            }

            Object.entries(catMapInTx).forEach(([catName, catItems]) => {
                if (!groups[catName]) {
                    groups[catName] = {
                        categoryName: catName,
                        txCount: 0,
                        totalQty: 0,
                        totalRevenue: 0,
                        items: []
                    };
                }
                const catSubtotal = catItems.reduce((s, it) => s + (it.finalPrice * it.qty), 0);
                const catQty = catItems.reduce((s, it) => s + (t.type === TransactionType.RETURN ? -it.qty : it.qty), 0);

                groups[catName].txCount += 1;
                groups[catName].totalQty += catQty;
                groups[catName].totalRevenue += (t.type === TransactionType.RETURN ? -catSubtotal : (catSubtotal || t.totalAmount));
                groups[catName].items.push({
                    transaction: t,
                    categoryItems: catItems,
                    categorySubtotal: catSubtotal || t.totalAmount
                });
            });
        });

        return Object.values(groups).sort((a, b) => b.totalRevenue - a.totalRevenue);
    }, [filteredTransactions, categories]);

    const filteredPurchases = useMemo(() => sortItems(applySearch(applyDateFilter(applyUserFilter(applyStatusFilter(applyCashierFilter(purchases, 'purchase'), 'purchase'), 'purchase')), 'purchase')), [purchases, searchQuery, startDate, endDate, sortConfig, currentUser, userFilter, statusFilter]);
    const filteredCashFlows = useMemo(() => sortItems(applySearch(applyPaymentMethodFilter(applyCategoryFilter(applyDateFilter(applyUserFilter(applyCashierFilter(cashFlows, 'cashflow'), 'cashflow')))), 'cashflow')), [cashFlows, searchQuery, startDate, endDate, categoryFilter, paymentMethodFilter, sortConfig, currentUser, userFilter]);

    const visibleTransactions = useMemo(() => filteredTransactions.slice(0, visibleCount), [filteredTransactions, visibleCount]);
    const visiblePurchases = useMemo(() => filteredPurchases.slice(0, visibleCount), [filteredPurchases, visibleCount]);
    const visibleCashFlows = useMemo(() => filteredCashFlows.slice(0, visibleCount), [filteredCashFlows, visibleCount]);

    const receivables = useMemo(() => sortItems(applySearch(applyUserFilter(applyCashierFilter(transactions.filter(t => t.paymentStatus !== PaymentStatus.PAID), 'transaction'), 'transaction'), 'transaction')), [transactions, searchQuery, sortConfig, currentUser, userFilter]);
    const payables = useMemo(() => sortItems(applySearch(applyUserFilter(applyCashierFilter(purchases.filter(p => p.paymentStatus !== PaymentStatus.PAID), 'purchase'), 'purchase'), 'purchase')), [purchases, searchQuery, sortConfig, currentUser, userFilter]);

    /**
     * BON / piutang dikelompokkan per pelanggan.
     *
     * Kuncinya nama yang sudah dinormalisasi (trim + huruf kecil), supaya
     * "Budi", "budi", dan "Budi " jatuh ke satu kelompok — sebelumnya
     * pelanggan yang sama muncul berulang sebanyak jumlah BON-nya.
     * Nama yang ditampilkan memakai ejaan asli yang pertama ditemui.
     */
    const debtorGroups = useMemo(() => {
        const map = new Map<string, {
            key: string;
            name: string;
            items: Transaction[];
            totalBon: number;
            totalPaid: number;
            totalRemaining: number;
            lastDate: string;
        }>();

        receivables.forEach(t => {
            const nama = (t.customerName || 'Pelanggan Umum').trim();
            const key = nama.toLowerCase() || 'pelanggan umum';
            const sisa = t.totalAmount - t.amountPaid;

            const grup = map.get(key) ?? {
                key,
                name: nama || 'Pelanggan Umum',
                items: [],
                totalBon: 0,
                totalPaid: 0,
                totalRemaining: 0,
                lastDate: t.date,
            };

            grup.items.push(t);
            grup.totalBon += t.totalAmount;
            grup.totalPaid += t.amountPaid;
            grup.totalRemaining += sisa;
            if (t.date > grup.lastDate) grup.lastDate = t.date;

            map.set(key, grup);
        });

        // Utang terbesar lebih dulu — itu yang paling perlu ditagih.
        return [...map.values()].sort((a, b) => b.totalRemaining - a.totalRemaining);
    }, [receivables]);

    const visibleDebtorGroups = useMemo(
        () => debtorGroups.slice(0, visibleCount),
        [debtorGroups, visibleCount],
    );

    const toggleDebtor = (key: string) => {
        setExpandedDebtors(prev => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    const visiblePayables = useMemo(() => payables.slice(0, visibleCount), [payables, visibleCount]);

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
    }, [loadMoreRef.current, activeTab, filteredTransactions, filteredPurchases, filteredCashFlows, receivables, payables]);

    // --- ACTION HANDLERS ---

    /**
     * Inti pelunasan piutang pelanggan.
     *
     * Dibuat berparameter agar dua jalur memakai logika yang sama:
     * form angsuran (nominal bebas) dan tombol "Lunas" satu klik. Sebelumnya
     * logika ini membaca state komponen langsung, sehingga tombol Lunas
     * harus menduplikasi penulisan riwayat pembayaran dan arus kas.
     */
    const settleCustomerDebt = async (
        tx: Transaction,
        pay: number,
        method: PaymentMethod,
        bankId: string,
        note: string,
    ) => {
        const remainingDebt = tx.totalAmount - tx.amountPaid;
        if (pay <= 0 || pay > remainingDebt) return;

        const newPaid = tx.amountPaid + pay;
        const newStatus = newPaid >= tx.totalAmount ? PaymentStatus.PAID : PaymentStatus.PARTIAL;
        const now = toCanonicalDate();
        const selectedBank = banks.find(b => b.id === bankId);

        const updatedHistory = [...(tx.paymentHistory || [])];
        updatedHistory.push({
            date: now,
            amount: pay,
            method,
            bankId,
            bankName: selectedBank?.bankName,
            note,
        });

        await StorageService.updateTransaction({
            ...tx,
            amountPaid: newPaid,
            paymentStatus: newStatus,
            // Pembayaran dibatasi maksimal sisa piutang, jadi tidak ada kembalian.
            change: 0,
            paymentHistory: updatedHistory,
        });

        await StorageService.addCashFlow({
            id: '',
            date: now,
            type: CashFlowType.IN,
            amount: pay,
            category: 'Pelunasan Piutang',
            description: `Pelunasan dari ${tx.customerName} (Tx: ${tx.id.substring(0, 6)}) via ${method}${selectedBank ? ` (${selectedBank.bankName})` : ''}`,
            paymentMethod: method,
            bankId,
            bankName: selectedBank?.bankName,
            userId: currentUser?.id,
            userName: currentUser?.name,
            referenceId: tx.id,
        });
    };

    const handleRepaymentCustomer = async () => {
        if (!selectedDebt) return;
        const pay = parseFloat(repaymentAmount) || 0;
        if (pay <= 0) return;

        if (repaymentMethod === PaymentMethod.TRANSFER && !repaymentBankId) {
            alert("Pilih rekening bank tujuan transfer.");
            return;
        }

        const remainingDebt = selectedDebt.totalAmount - selectedDebt.amountPaid;
        if (pay > remainingDebt) {
            alert(`Nominal pembayaran melebihi sisa piutang (${formatIDR(remainingDebt)}).`);
            return;
        }

        await settleCustomerDebt(
            selectedDebt,
            pay,
            repaymentMethod,
            repaymentBankId,
            repaymentNote || 'Cicilan Piutang',
        );

        setSelectedDebt(null);
        setRepaymentAmount('');
        setRepaymentNote('');
        setRepaymentBankId('');
    };


    const handleRepaymentSupplier = async () => {
        if (!selectedPayable) return;
        const pay = parseFloat(payableRepaymentAmount) || 0;

        if (pay <= 0) return;

        if (payableRepaymentMethod === PaymentMethod.TRANSFER && !payableBankId) {
            alert("Pilih rekening bank sumber transfer.");
            return;
        }

        const remainingDebt = selectedPayable.totalAmount - selectedPayable.amountPaid;
        if (pay > remainingDebt) {
            alert(`Nominal pembayaran melebihi sisa utang (${formatIDR(remainingDebt)}).`);
            return;
        }

        const newPaid = selectedPayable.amountPaid + pay;
        const newStatus = newPaid >= selectedPayable.totalAmount ? PaymentStatus.PAID : PaymentStatus.PARTIAL;
        const now = toCanonicalDate(); // Capture exact time
        const selectedBank = banks.find(b => b.id === payableBankId);

        const updatedHistory = [...(selectedPayable.paymentHistory || [])];
        updatedHistory.push({
            date: now,
            amount: pay,
            method: payableRepaymentMethod,
            bankId: payableBankId,
            bankName: selectedBank?.bankName,
            note: payableNote || 'Cicilan Utang'
        });

        const updatedPurchase = {
            ...selectedPayable,
            amountPaid: newPaid,
            paymentStatus: newStatus,
            paymentHistory: updatedHistory
        };

        await StorageService.updatePurchase(updatedPurchase);

        await StorageService.addCashFlow({
            id: '',
            date: now,
            type: CashFlowType.OUT,
            amount: pay,
            category: 'Pelunasan Utang Supplier',
            description: `Bayar Utang ke ${selectedPayable.supplierName} (Ref: ${selectedPayable.id.substring(0, 6)}) via ${payableRepaymentMethod} ${selectedBank ? `(${selectedBank.bankName})` : ''}`,
            paymentMethod: payableRepaymentMethod,
            bankId: payableBankId,
            bankName: selectedBank?.bankName,
            userId: currentUser?.id,
            userName: currentUser?.name,
            referenceId: selectedPayable.id
        });

        setSelectedPayable(null);
        setPayableRepaymentAmount('');
        setPayableNote('');
        setPayableBankId('');
    };

    const handlePurchaseSubmit = async () => {
        if (!purchaseForm.supplierId) {
            alert("Harap pilih Supplier!");
            return;
        }

        let total = 0;
        let description = purchaseForm.description;
        let items: any[] = [];

        if (purchaseMode === 'items') {
            if (purchaseItems.length === 0) {
                alert("Pilih setidaknya satu barang untuk dibeli.");
                return;
            }
            total = purchaseItems.reduce((sum, i) => sum + (i.qty * i.price), 0);
            const itemsList = purchaseItems.map(i => i.name).join(', ');
            description = purchaseForm.description
                ? `${purchaseForm.description} (${itemsList})`
                : `Pembelian Stok: ${itemsList}`;
            items = purchaseItems.map(i => {
                const product = products.find(p => p.id === i.id);
                return {
                    ...product,
                    qty: i.qty,
                    finalPrice: i.price // Purchase price (HPP)
                };
            });
        } else {
            total = parseFloat(purchaseForm.amount.replace(/[^0-9]/g, ''));
            if (total <= 0) {
                alert("Total pembelian harus lebih dari 0!");
                return;
            }
            if (!description || description.trim() === '') {
                alert("Harap isi deskripsi/keterangan pembelian!");
                return;
            }
        }

        const paid = parseFloat(purchaseForm.paid.replace(/[^0-9]/g, '')) || 0;
        const supplier = suppliers.find(s => s.id === purchaseForm.supplierId);

        if (!supplier) {
            alert("Supplier tidak ditemukan!");
            return;
        }

        const now = toCanonicalDate();

        if (purchaseForm.paymentMethod === PaymentMethod.TRANSFER && !purchaseForm.bankId && paid > 0) {
            alert("Pilih rekening bank untuk pembayaran transfer.");
            return;
        }

        const selectedBank = banks.find(b => b.id === purchaseForm.bankId);
        const status = paid >= total ? PaymentStatus.PAID : (paid > 0 ? PaymentStatus.PARTIAL : PaymentStatus.UNPAID);

        const newPurchase: Purchase = {
            id: generateId(),
            date: now,
            supplierId: purchaseForm.supplierId,
            supplierName: supplier.name,
            description: description.trim(),
            totalAmount: total,
            amountPaid: paid,
            paymentMethod: purchaseForm.paymentMethod,
            paymentStatus: status,
            bankId: purchaseForm.bankId || undefined,
            bankName: selectedBank?.bankName,
            items: items,
            invoiceNumber: undefined, // Let backend generate it
            userId: currentUser?.id,
            userName: currentUser?.name,
            paymentHistory: paid > 0 ? [{
                date: now,
                amount: paid,
                method: purchaseForm.paymentMethod,
                bankId: purchaseForm.bankId,
                bankName: selectedBank?.bankName,
                note: 'Pembayaran Awal'
            }] : []
        };

        console.log("📦 Saving purchase:", newPurchase);

        try {
            await StorageService.addPurchase(newPurchase);
            console.log("✅ Purchase saved successfully!");

            // If paid amount > 0, record cash out - Handled by Backend automatically now

            // Success feedback
            alert("✅ Pembelian berhasil dicatat!");

            setIsPurchaseModalOpen(false);
            setPurchaseForm({ supplierId: '', description: '', amount: '', paid: '', paymentMethod: PaymentMethod.CASH, bankId: '' });
            setPurchaseItems([]);
            setPurchaseMode('items');
        } catch (error) {
            console.error("❌ Error saving purchase:", error);
            alert(
                pesanTolakanStok(error, 'menambah')
                ?? `❌ Gagal menyimpan pembelian!\n\nError: ${error instanceof Error ? error.message : 'Unknown error'}\n\nSilakan cek console untuk detail.`,
            );
        }
    };



    const handleAddCashFlow = async () => {
        const amount = parseFloat(cfAmount);
        if (!amount || !cfDesc || !cfCategory) { // Validate category
            alert("Mohon lengkapi jumlah, akun, dan keterangan.");
            return;
        }

        if (cfPaymentMethod === PaymentMethod.TRANSFER && !cfBankId) {
            alert("Pilih rekening bank.");
            return;
        }

        const selectedBank = banks.find(b => b.id === cfBankId);
        const selectedDivision = divisions.find(d => d.id === cfDivisionId);

        await StorageService.addCashFlow({
            id: '',
            date: toCanonicalDate(),
            type: cfType,
            amount,
            category: cfCategory, // Use selected category
            description: `${cfDesc} (via ${cfPaymentMethod}${selectedBank ? ` - ${selectedBank.bankName} ${selectedBank.accountNumber}` : ''})`,
            paymentMethod: cfPaymentMethod,
            bankId: cfBankId,
            bankName: selectedBank?.bankName,
            userId: currentUser?.id,
            userName: currentUser?.name,
            divisionId: cfDivisionId || undefined,
            divisionName: selectedDivision?.name || undefined
        });
        setCfAmount('');
        setCfDesc('');
        setCfCategory(''); // Reset category
        setCfDivisionId('');
        setCfPaymentMethod(PaymentMethod.CASH);
        setCfBankId('');
    };

    const handleDeleteCashFlow = async (id: string) => {
        const cf = cashFlows.find(c => c.id === id);
        let message = "Hapus catatan arus kas ini?";

        if (cf && cf.referenceId && (cf.category.includes('Pelunasan') || cf.category.includes('Cicilan'))) {
            message = "PERINGATAN: Menghapus data ini akan MENGEMBALIKAN saldo Utang/Piutang ke jumlah sebelum pelunasan ini. Lanjutkan?";
        }

        if (!confirm(message)) return;
        try {
            await StorageService.deleteCashFlow(id);
        } catch (error) {
            console.error("Failed to delete cashflow:", error);
            alert("Gagal menghapus data. Pastikan Anda memiliki izin yang sesuai.");
        }
    };

    const handleDeleteTransaction = async (id: string) => {
        if (!confirm('Yakin ingin menghapus transaksi ini? Stok barang akan otomatis dikembalikan ke inventaris toko dan catatan pendapatan/arus kas terkait akan disesuaikan.')) return;
        try {
            await StorageService.deleteTransaction(id);
            // Modal detail bisa saja yang memicu penghapusan ini. Kalau
            // tidak ditutup, isinya menunjuk dokumen yang sudah tidak ada.
            setDetailTransaction((kini) => (kini?.id === id ? null : kini));
            alert("Transaksi berhasil dihapus. Stok barang dan pendapatan telah otomatis dikembalikan.");
        } catch (error) {
            console.error("Failed to delete transaction:", error);
            alert(
                pesanTolakanHapusTransaksi(error)
                ?? "Gagal menghapus transaksi."
            );
        }
    };

    const handleDeletePurchase = async (id: string) => {
        if (!confirm('Yakin ingin menghapus pembelian ini? Aksi ini tidak dapat dibatalkan.')) return;
        try {
            await StorageService.deletePurchase(id);
            window.dispatchEvent(new Event('purchases_updated'));
            window.dispatchEvent(new Event('products_updated'));
            alert("Pembelian berhasil dihapus.");
        } catch (error) {
            console.error("Failed to delete purchase:", error);
            alert("Gagal menghapus pembelian.");
        }
    };

    // Profit Loss Calculation
    const calculateProfitLoss = () => {
        const txs = filteredTransactions; // Already date filtered
        const cfs = filteredCashFlows; // Already date filtered

        // Calculate Gross Revenue from Item Sales (before discount)
        const grossRevenue = txs.reduce((sum, t) => {
            const txGross = t.items.reduce((isum, item) => isum + (item.finalPrice * item.qty), 0);
            if (t.type === TransactionType.RETURN) {
                return sum - txGross; // Reduce gross revenue for returns (assuming full price return for now)
            }
            return sum + txGross;
        }, 0);

        // Calculate Total Discounts
        // Fix: Ensure discountAmount is treated as a number to prevent string concatenation
        const totalDiscounts = txs.reduce((sum, t) => sum + (Number(t.discountAmount) || 0), 0);

        // Net Revenue
        const revenue = grossRevenue - totalDiscounts;

        // Calculate COGS (HPP)
        // - Untuk penjualan normal: tambahkan HPP
        // - Untuk retur: kurangi HPP (karena barang kembali ke stok)
        const cogs = txs.reduce((sum, t) => {
            const txCogs = t.items.reduce((isum, item) => isum + ((item.hpp || 0) * item.qty), 0);

            // Untuk transaksi RETURN, COGS harus dikurangi (barang kembali)
            if (t.type === TransactionType.RETURN) {
                return sum - txCogs;
            }

            // Untuk transaksi normal, COGS ditambahkan
            return sum + txCogs;
        }, 0);

        const grossProfit = revenue - cogs;

        // Expenses: CashFlow OUT excluding Stock Purchase, Debt Repayment, and Returns
        // Klasifikasi yang sama dengan Berita Acara (utils/labaRugi.ts): refund
        // retur, pembayaran supplier, dan prive bukan beban. Dulu daftar
        // pengecualiannya ditulis di sini sendiri dan melewatkan prive.
        const expenses = cfs
            .filter(c => c.type === CashFlowType.OUT && jenisKasKeluar(c) === 'BEBAN')
            .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);

        const netProfit = grossProfit - expenses;

        return { grossRevenue, totalDiscounts, revenue, cogs, grossProfit, expenses, netProfit };
    };

    const plData = calculateProfitLoss();

    const handleExport = () => {
        let headers: string[] = [];
        let rows: any[][] = [];
        let filename = 'export.csv';

        if (activeTab === 'history') {
            headers = ['ID', 'Tanggal', 'Waktu', 'Faktur', 'Pelanggan', 'Unit Usaha', 'Item', 'Keterangan', 'Kasir', 'Total', 'Dibayar', 'Piutang', 'Kembalian', 'Status', 'Metode'];
            rows = filteredTransactions.map(t => {
                const d = parseWaktuToko(t.date);
                const remaining = t.totalAmount - t.amountPaid;
                const piutang = remaining > 0 ? remaining : 0;
                const kembalian = remaining < 0 ? Math.abs(remaining) : 0;
                const catSummary = Array.from(new Set(t.items?.map(i => i.categoryName || 'Tanpa Unit Usaha') || [])).join(', ');
                const itemsSummary = t.items?.map(i => `${i.name} (${i.qty}x)`).join(', ') || '-';
                let status = t.type === TransactionType.RETURN ? 'RETUR' : (t.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : t.paymentStatus);
                if (t.isReturned && t.type !== TransactionType.RETURN) {
                    status += ' (Ada Retur)';
                }
                return [t.id, d.toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE }), d.toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE }), t.invoiceNumber || '-', t.customerName, catSummary, itemsSummary, t.paymentNote || '-', t.cashierName, t.totalAmount, t.amountPaid, piutang, kembalian, status, t.paymentMethod]
            });
            filename = 'laporan-transaksi.csv';
        } else if (activeTab === 'debt_customer') {
            headers = ['ID', 'Tanggal', 'Faktur', 'Pelanggan', 'Total', 'Dibayar', 'Sisa', 'Status'];
            rows = receivables.map(r => [r.id, formatDate(r.date), r.invoiceNumber || '-', r.customerName, r.totalAmount, r.amountPaid, r.totalAmount - r.amountPaid, r.paymentStatus]);
            filename = 'laporan-piutang-pelanggan.csv';
        } else if (activeTab === 'purchase_history') {
            headers = ['ID', 'Tanggal', 'Waktu', 'Faktur', 'Supplier', 'Keterangan', 'Jml Item', 'Total', 'Dibayar', 'Status'];
            rows = filteredPurchases.map(p => {
                const d = parseWaktuToko(p.date);
                const itemCount = p.items ? p.items.reduce((sum, i) => sum + i.qty, 0) : 0;
                let status = p.type === PurchaseType.RETURN ? 'RETUR' : (p.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : p.paymentStatus);
                if (p.isReturned && p.type !== PurchaseType.RETURN) {
                    status += ' (Ada Retur)';
                }
                let description = p.description;
                if (p.type === PurchaseType.RETURN && p.originalPurchaseId) {
                    const original = purchases.find(op => op.id === p.originalPurchaseId);
                    if (original && original.invoiceNumber) {
                        description += ` (Ref Faktur: ${original.invoiceNumber})`;
                    }
                }
                return [p.id, d.toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE }), d.toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE }), p.invoiceNumber || '-', p.supplierName, description, itemCount, p.totalAmount, p.amountPaid, status]
            });
            filename = 'laporan-pembelian.csv';
        } else if (activeTab === 'debt_supplier') {
            headers = ['ID', 'Tanggal', 'Faktur', 'Supplier', 'Keterangan', 'Total', 'Dibayar', 'Sisa', 'Status'];
            rows = payables.map(p => [p.id, formatDate(p.date), p.invoiceNumber || '-', p.supplierName, p.description, p.totalAmount, p.amountPaid, p.totalAmount - p.amountPaid, p.paymentStatus]);
            filename = 'laporan-utang-supplier.csv';
        } else if (activeTab === 'cashflow') {
            headers = ['ID', 'Tanggal', 'Faktur Ref', 'Tipe', 'Akun', 'Jumlah', 'Keterangan'];
            rows = filteredCashFlows.map(c => {
                let refInvoice = '-';
                let description = c.description;

                if (c.referenceId) {
                    const tx = transactions.find(t => t.id === c.referenceId);
                    if (tx) {
                        refInvoice = tx.invoiceNumber || '-';
                        if (tx.type === TransactionType.RETURN && tx.originalTransactionId) {
                            const originalTx = transactions.find(ot => ot.id === tx.originalTransactionId);
                            if (originalTx && originalTx.invoiceNumber) {
                                description += ` (Ref Faktur: ${originalTx.invoiceNumber})`;
                            }
                        }
                    } else {
                        const pur = purchases.find(p => p.id === c.referenceId);
                        if (pur) {
                            refInvoice = pur.invoiceNumber || '-';
                            if (pur.type === PurchaseType.RETURN && pur.originalPurchaseId) {
                                const originalPur = purchases.find(op => op.id === pur.originalPurchaseId);
                                if (originalPur && originalPur.invoiceNumber) {
                                    description += ` (Ref Faktur: ${originalPur.invoiceNumber})`;
                                }
                            }
                        }
                    }
                }
                return [c.id, formatDate(c.date), refInvoice, c.type, c.category, c.amount, description];
            });
            filename = 'laporan-arus-kas.csv';
        } else if (activeTab === 'profit_loss') {
            headers = ['Item', 'Nilai'];
            rows = [
                ['Penjualan Kotor', plData.grossRevenue],
                ['Diskon Penjualan', plData.totalDiscounts],
                ['Pendapatan Bersih (Net Sales)', plData.revenue],
                ['Harga Pokok Penjualan (HPP)', plData.cogs],
                ['Laba Kotor', plData.grossProfit],
                ['Beban Operasional', plData.expenses],
                ['Laba Bersih', plData.netProfit]
            ];
            filename = 'laporan-laba-rugi.csv';
        } else if (activeTab === 'manual_cash_report') {
            const manualFlows = filteredCashFlows.filter(cf => !cf.referenceId);
            headers = ['Tanggal', 'Waktu', 'Akun', 'Keterangan', 'Uang Masuk', 'Uang Keluar', 'Metode', 'Bank'];
            rows = manualFlows.map(c => {
                const d = parseWaktuToko(c.date);
                return [
                    d.toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE }),
                    d.toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE }),
                    c.category,
                    c.description,
                    c.type === CashFlowType.IN ? c.amount : 0,
                    c.type === CashFlowType.OUT ? c.amount : 0,
                    c.paymentMethod || '-',
                    c.bankName || '-'
                ];
            });
            filename = 'laporan-kas-manual.csv';
        }

        exportToCSV(filename, headers, rows);
    };

    const handleExportExcel = () => {
        let data: any[] = [];
        let sheetName = "";
        let fileNamePrefix = "";
        let cols: any[] = [];

        if (activeTab === 'history') {
            sheetName = "Riwayat Transaksi";
            fileNamePrefix = "Laporan_Transaksi";
            data = filteredTransactions.map(t => {
                const catSummary = Array.from(new Set(t.items?.map(i => i.categoryName || 'Tanpa Unit Usaha') || [])).join(', ');
                const itemsSummary = t.items.map(i => `${i.name} (${i.qty}x)`).join(', ');
                const remaining = t.totalAmount - t.amountPaid;
                const piutang = remaining > 0 ? remaining : 0;
                const kembalian = remaining < 0 ? Math.abs(remaining) : 0;
                let status = t.type === TransactionType.RETURN ? 'RETUR' : (t.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : t.paymentStatus);
                if (t.isReturned && t.type !== TransactionType.RETURN) {
                    status += ' (Ada Retur)';
                }
                return {
                    'ID Transaksi': t.id,
                    'Tanggal': parseWaktuToko(t.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE }),
                    'Waktu': parseWaktuToko(t.date).toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE }),
                    'Faktur': t.invoiceNumber || '-',
                    'Tipe': t.type === TransactionType.RETURN ? 'RETUR' : 'PENJUALAN',
                    'Pelanggan': t.customerName,
                    'Unit Usaha': catSummary,
                    'Item': itemsSummary,
                    'Total': t.totalAmount,
                    'Dibayar': t.amountPaid,
                    'Piutang': piutang,
                    'Kembalian': kembalian,
                    'Status': status,
                    'Metode Bayar': t.paymentMethod,
                    'Bank': t.bankName || '-',
                    'Keterangan': t.paymentNote || '-'
                };
            });
            cols = [
                { wch: 15 }, { wch: 12 }, { wch: 10 }, { wch: 15 }, { wch: 10 }, { wch: 20 },
                { wch: 25 }, { wch: 50 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 },
                { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 20 }
            ];
        } else if (activeTab === 'debt_customer') {
            sheetName = "Piutang Pelanggan";
            fileNamePrefix = "Laporan_Piutang_Pelanggan";
            data = receivables.map(r => ({
                'ID Transaksi': r.id,
                'Tanggal': formatDate(r.date),
                'Faktur': r.invoiceNumber || '-',
                'Pelanggan': r.customerName,
                'Total Tagihan': r.totalAmount,
                'Sudah Dibayar': r.amountPaid,
                'Sisa Piutang': r.totalAmount - r.amountPaid,
                'Status': r.paymentStatus
            }));
            cols = [
                { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 25 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 }
            ];
        } else if (activeTab === 'purchase_history') {
            sheetName = "Riwayat Pembelian";
            fileNamePrefix = "Laporan_Pembelian";
            data = filteredPurchases.map(p => {
                const itemsSummary = p.items ? p.items.map(i => `${i.name} (${i.qty}x)`).join(', ') : '-';
                const itemCount = p.items ? p.items.reduce((sum, i) => sum + i.qty, 0) : 0;
                let status = p.type === PurchaseType.RETURN ? 'RETUR' : (p.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : p.paymentStatus);
                if (p.isReturned && p.type !== PurchaseType.RETURN) {
                    status += ' (Ada Retur)';
                }
                let description = p.description;
                if (p.type === PurchaseType.RETURN && p.originalPurchaseId) {
                    const original = purchases.find(op => op.id === p.originalPurchaseId);
                    if (original && original.invoiceNumber) {
                        description += ` (Ref Faktur: ${original.invoiceNumber})`;
                    }
                }
                return {
                    'ID Pembelian': p.id,
                    'Tanggal': parseWaktuToko(p.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE }),
                    'Waktu': parseWaktuToko(p.date).toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE }),
                    'Faktur': p.invoiceNumber || '-',
                    'Supplier': p.supplierName,
                    'Keterangan': description,
                    'Item': itemsSummary,
                    'Jml Item': itemCount,
                    'Total': p.totalAmount,
                    'Dibayar': p.amountPaid,
                    'Status': status,
                    'Metode Bayar': p.paymentMethod,
                    'Bank': p.bankName || '-'
                };
            });
            cols = [
                { wch: 15 }, { wch: 12 }, { wch: 10 }, { wch: 15 }, { wch: 20 }, { wch: 30 },
                { wch: 40 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 }
            ];
        } else if (activeTab === 'debt_supplier') {
            sheetName = "Utang Supplier";
            fileNamePrefix = "Laporan_Utang_Supplier";
            data = payables.map(p => ({
                'ID Pembelian': p.id,
                'Tanggal': formatDate(p.date),
                'Faktur': p.invoiceNumber || '-',
                'Supplier': p.supplierName,
                'Keterangan': p.description,
                'Total Tagihan': p.totalAmount,
                'Sudah Dibayar': p.amountPaid,
                'Sisa Utang': p.totalAmount - p.amountPaid,
                'Status': p.paymentStatus
            }));
            cols = [
                { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 20 }, { wch: 30 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 }
            ];
        } else if (activeTab === 'cashflow') {
            sheetName = "Arus Kas";
            fileNamePrefix = "Laporan_Arus_Kas";
            data = filteredCashFlows.map(c => {
                let refInvoice = '-';
                let description = c.description;

                if (c.referenceId) {
                    const tx = transactions.find(t => t.id === c.referenceId);
                    if (tx) {
                        refInvoice = tx.invoiceNumber || '-';
                        if (tx.type === TransactionType.RETURN && tx.originalTransactionId) {
                            const originalTx = transactions.find(ot => ot.id === tx.originalTransactionId);
                            if (originalTx && originalTx.invoiceNumber) {
                                description += ` (Ref Faktur: ${originalTx.invoiceNumber})`;
                            }
                        }
                    } else {
                        const pur = purchases.find(p => p.id === c.referenceId);
                        if (pur) {
                            refInvoice = pur.invoiceNumber || '-';
                            if (pur.type === PurchaseType.RETURN && pur.originalPurchaseId) {
                                const originalPur = purchases.find(op => op.id === pur.originalPurchaseId);
                                if (originalPur && originalPur.invoiceNumber) {
                                    description += ` (Ref Faktur: ${originalPur.invoiceNumber})`;
                                }
                            }
                        }
                    }
                }
                return {
                    'Tanggal': parseWaktuToko(c.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE }),
                    'Waktu': parseWaktuToko(c.date).toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE }),
                    'No. Referensi': c.id,
                    'Faktur Ref': refInvoice,
                    'Tipe': c.type === CashFlowType.IN ? 'MASUK' : 'KELUAR',
                    'Unit Usaha': c.category,
                    'Jumlah': c.amount,
                    'Keterangan': description,
                    'Metode': c.paymentMethod,
                    'Bank': c.bankName || '-'
                };
            });
            cols = [
                { wch: 12 }, { wch: 10 }, { wch: 15 }, { wch: 15 }, { wch: 10 }, { wch: 20 }, { wch: 15 }, { wch: 40 }, { wch: 15 }, { wch: 15 }
            ];
        } else if (activeTab === 'profit_loss') {
            sheetName = "Laba Rugi";
            fileNamePrefix = "Laporan_Laba_Rugi";
            data = [
                { 'Item': 'Penjualan Kotor', 'Nilai': plData.grossRevenue },
                { 'Item': 'Diskon Penjualan', 'Nilai': plData.totalDiscounts },
                { 'Item': 'Pendapatan Bersih (Net Sales)', 'Nilai': plData.revenue },
                { 'Item': 'Harga Pokok Penjualan (HPP)', 'Nilai': plData.cogs },
                { 'Item': 'Laba Kotor', 'Nilai': plData.grossProfit },
                { 'Item': 'Beban Operasional', 'Nilai': plData.expenses },
                { 'Item': 'Laba Bersih', 'Nilai': plData.netProfit }
            ];
            cols = [{ wch: 30 }, { wch: 20 }];
        } else if (activeTab === 'manual_cash_report') {
            const manualFlows = filteredCashFlows.filter(cf => !cf.referenceId);
            sheetName = "Kas Manual";
            fileNamePrefix = "Laporan_Kas_Manual";
            data = manualFlows.map(c => ({
                'Tanggal': parseWaktuToko(c.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE }),
                'Waktu': parseWaktuToko(c.date).toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE }),
                'Unit Usaha': c.category,
                'Keterangan': c.description,
                'Uang Masuk': c.type === CashFlowType.IN ? c.amount : 0,
                'Uang Keluar': c.type === CashFlowType.OUT ? c.amount : 0,
                'Metode': c.paymentMethod || '-',
                'Bank': c.bankName || '-'
            }));
            cols = [
                { wch: 12 }, { wch: 10 }, { wch: 20 }, { wch: 40 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 }
            ];
        } else {
            return;
        }

        exportToExcel(data, fileNamePrefix || 'Laporan', sheetName || 'Data', cols || undefined);
    };

    const handleCleanPrint = () => {
        const printWindow = window.open('', '_blank');
        if (!printWindow) return;

        let content = '';
        let title = '';
        let summaryHtml = '';

        if (activeTab === 'history') {
            title = 'Laporan Transaksi Penjualan';

            // Calculate Totals
            const totalTx = filteredTransactions.reduce((sum, t) => sum + t.totalAmount, 0);
            const totalPaid = filteredTransactions.reduce((sum, t) => sum + t.amountPaid, 0);
            const totalDebt = filteredTransactions.reduce((sum, t) => sum + Math.max(0, t.totalAmount - t.amountPaid), 0);

            summaryHtml = `
                <div style="margin-bottom: 20px; font-size: 14px;">
                    <table style="width: auto; border: none;">
                        <tr style="border: none;"><td style="border: none; padding: 4px 10px 4px 0;"><strong>Total Transaksi</strong></td><td style="border: none; padding: 4px;">: ${formatIDR(totalTx)}</td></tr>
                        <tr style="border: none;"><td style="border: none; padding: 4px 10px 4px 0;"><strong>Total Dibayar</strong></td><td style="border: none; padding: 4px;">: ${formatIDR(totalPaid)}</td></tr>
                        <tr style="border: none;"><td style="border: none; padding: 4px 10px 4px 0;"><strong>Total Piutang</strong></td><td style="border: none; padding: 4px;">: ${formatIDR(totalDebt)}</td></tr>
                    </table>
                </div>
            `;

            if (txGroupMode === 'category') {
                const categoryBlocks = groupedTransactionsByCategory.map(catGroup => {
                    const groupRows = catGroup.items.map(({ transaction: t, categoryItems, categorySubtotal }) => {
                        const itemsStr = categoryItems.map(ci => `${ci.qty}x ${ci.name}`).join(', ');
                        return `
                            <tr>
                                <td>${t.id.substring(0, 8)}</td>
                                <td>${formatDate(t.date)}</td>
                                <td>${t.invoiceNumber || '-'}</td>
                                <td>${t.customerName}</td>
                                <td>${itemsStr}</td>
                                <td style="text-align:right">${formatIDR(categorySubtotal)}</td>
                                <td style="text-align:right">${formatIDR(t.totalAmount)}</td>
                                <td>${t.paymentMethod}</td>
                                <td>${t.paymentStatus}</td>
                            </tr>
                        `;
                    }).join('');

                    return `
                        <tr style="background:#fef3c7; font-weight:bold;">
                            <td colspan="9" style="padding:8px;">
                                🏷️ ${catGroup.categoryName} (${catGroup.txCount} Transaksi, ${catGroup.totalQty} Item) — Subtotal Omzet: ${formatIDR(catGroup.totalRevenue)}
                            </td>
                        </tr>
                        ${groupRows}
                    `;
                }).join('');

                content = `<thead><tr><th>ID</th><th>Tanggal & Waktu</th><th>Faktur</th><th>Pelanggan</th><th>Item Unit Usaha</th><th>Subtotal Unit Usaha</th><th>Total Nota</th><th>Metode</th><th>Status</th></tr></thead><tbody>${categoryBlocks}</tbody>`;
            } else {
                const rows = filteredTransactions.map(t => {
                    const remaining = t.totalAmount - t.amountPaid;
                    const piutang = remaining > 0 ? remaining : 0;
                    const kembalian = remaining < 0 ? Math.abs(remaining) : 0;
                    let status = t.type === TransactionType.RETURN ? 'RETUR' : (t.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : t.paymentStatus);
                    if (t.isReturned && t.type !== TransactionType.RETURN) {
                        status += ' (Ada Retur)';
                    }
                    return `
                  <tr>
                      <td>${t.id.substring(0, 8)}</td>
                      <td>${formatDate(t.date)}</td>
                      <td>${t.invoiceNumber || '-'}</td>
                      <td>${t.customerName}</td>
                      <td>${t.paymentNote || '-'}</td>
                      <td>${t.cashierName}</td>
                      <td style="text-align:right">${formatIDR(t.totalAmount)}</td>
                      <td style="text-align:right">${formatIDR(t.amountPaid)}</td>
                      <td style="text-align:right">${piutang > 0 ? formatIDR(piutang) : '-'}</td>
                      <td style="text-align:right">${kembalian > 0 ? formatIDR(kembalian) : '-'}</td>
                      <td>${status}</td>
                  </tr>
              `;
                }).join('');
                content = `<thead><tr><th>ID</th><th>Tanggal & Waktu</th><th>Faktur</th><th>Pelanggan</th><th>Keterangan</th><th>Kasir</th><th>Total</th><th>Dibayar</th><th>Piutang</th><th>Kembalian</th><th>Status</th></tr></thead><tbody>${rows}</tbody>`;
            }
        } else if (activeTab === 'debt_customer') {
            title = 'Laporan Piutang Pelanggan';

            const totalTx = receivables.reduce((sum, r) => sum + r.totalAmount, 0);
            const totalPaid = receivables.reduce((sum, r) => sum + r.amountPaid, 0);
            const totalRemaining = receivables.reduce((sum, r) => sum + (r.totalAmount - r.amountPaid), 0);

            summaryHtml = `
                <div style="margin-bottom: 20px; font-size: 14px;">
                    <table style="width: auto; border: none;">
                        <tr style="border: none;"><td style="border: none; padding: 4px 10px 4px 0;"><strong>Total Piutang</strong></td><td style="border: none; padding: 4px;">: ${formatIDR(totalTx)}</td></tr>
                        <tr style="border: none;"><td style="border: none; padding: 4px 10px 4px 0;"><strong>Sudah Dibayar</strong></td><td style="border: none; padding: 4px;">: ${formatIDR(totalPaid)}</td></tr>
                        <tr style="border: none;"><td style="border: none; padding: 4px 10px 4px 0;"><strong>Sisa Piutang</strong></td><td style="border: none; padding: 4px;">: ${formatIDR(totalRemaining)}</td></tr>
                    </table>
                </div>
            `;

            const rows = receivables.map(r => `
              <tr>
                  <td>${r.id.substring(0, 8)}</td>
                  <td>${formatDate(r.date)}</td>
                  <td>${r.invoiceNumber || '-'}</td>
                  <td>${r.customerName}</td>
                  <td style="text-align:right">${formatIDR(r.totalAmount)}</td>
                  <td style="text-align:right">${formatIDR(r.amountPaid)}</td>
                  <td style="text-align:right; color:red;">${formatIDR(r.totalAmount - r.amountPaid)}</td>
              </tr>
          `).join('');
            content = `<thead><tr><th>ID</th><th>Tanggal</th><th>Faktur</th><th>Pelanggan</th><th>Total</th><th>Dibayar</th><th>Sisa Utang</th></tr></thead><tbody>${rows}</tbody>`;
        } else if (activeTab === 'purchase_history') {
            title = 'Laporan Pembelian Stok';

            const totalPurchase = filteredPurchases.reduce((sum, p) => sum + p.totalAmount, 0);

            summaryHtml = `
                <div style="margin-bottom: 20px; font-size: 14px;">
                    <table style="width: auto; border: none;">
                        <tr style="border: none;"><td style="border: none; padding: 4px 10px 4px 0;"><strong>Total Pembelian</strong></td><td style="border: none; padding: 4px;">: ${formatIDR(totalPurchase)}</td></tr>
                    </table>
                </div>
            `;

            const rows = filteredPurchases.map(p => {
                const itemCount = p.items ? p.items.reduce((sum, i) => sum + i.qty, 0) : 0;
                let status = p.type === PurchaseType.RETURN ? 'RETUR' : (p.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : p.paymentStatus);
                if (p.isReturned && p.type !== PurchaseType.RETURN) {
                    status += ' (Ada Retur)';
                }
                let description = p.description;
                if (p.type === PurchaseType.RETURN && p.originalPurchaseId) {
                    const original = purchases.find(op => op.id === p.originalPurchaseId);
                    if (original && original.invoiceNumber) {
                        description += ` (Ref Faktur: ${original.invoiceNumber})`;
                    }
                }
                return `
              <tr>
                  <td>${p.id.substring(0, 8)}</td>
                  <td>${formatDate(p.date)}</td>
                  <td>${p.invoiceNumber || '-'}</td>
                  <td>${p.supplierName}</td>
                  <td>${description}</td>
                  <td style="text-align:center">${itemCount}</td>
                  <td style="text-align:right">${formatIDR(p.totalAmount)}</td>
                  <td>${status}</td>
              </tr>
          `;
            }).join('');
            content = `<thead><tr><th>ID</th><th>Tanggal & Waktu</th><th>Faktur</th><th>Supplier</th><th>Keterangan</th><th>Item</th><th>Total</th><th>Status</th></tr></thead><tbody>${rows}</tbody>`;
        } else if (activeTab === 'debt_supplier') {
            title = 'Laporan Utang Supplier';

            const totalPurchase = payables.reduce((sum, p) => sum + p.totalAmount, 0);
            const totalPaid = payables.reduce((sum, p) => sum + p.amountPaid, 0);
            const totalRemaining = payables.reduce((sum, p) => sum + (p.totalAmount - p.amountPaid), 0);

            summaryHtml = `
                <div style="margin-bottom: 20px; font-size: 14px;">
                    <table style="width: auto; border: none;">
                        <tr style="border: none;"><td style="border: none; padding: 4px 10px 4px 0;"><strong>Total Utang</strong></td><td style="border: none; padding: 4px;">: ${formatIDR(totalPurchase)}</td></tr>
                        <tr style="border: none;"><td style="border: none; padding: 4px 10px 4px 0;"><strong>Sudah Dibayar</strong></td><td style="border: none; padding: 4px;">: ${formatIDR(totalPaid)}</td></tr>
                        <tr style="border: none;"><td style="border: none; padding: 4px 10px 4px 0;"><strong>Sisa Utang</strong></td><td style="border: none; padding: 4px;">: ${formatIDR(totalRemaining)}</td></tr>
                    </table>
                </div>
            `;

            const rows = payables.map(p => `
              <tr>
                  <td>${p.id.substring(0, 8)}</td>
                  <td>${formatDate(p.date)}</td>
                  <td>${p.invoiceNumber || '-'}</td>
                  <td>${p.supplierName}</td>
                  <td style="text-align:right">${formatIDR(p.totalAmount)}</td>
                  <td style="text-align:right">${formatIDR(p.amountPaid)}</td>
                  <td style="text-align:right; color:red;">${formatIDR(p.totalAmount - p.amountPaid)}</td>
              </tr>
          `).join('');
            content = `<thead><tr><th>ID</th><th>Tanggal</th><th>Faktur</th><th>Supplier</th><th>Total</th><th>Dibayar</th><th>Sisa Utang</th></tr></thead><tbody>${rows}</tbody>`;
        } else if (activeTab === 'cashflow') {
            title = 'Laporan Arus Kas';

            const totalIn = filteredCashFlows.filter(c => c.type === CashFlowType.IN).reduce((sum, c) => sum + c.amount, 0);
            const totalOut = filteredCashFlows.filter(c => c.type === CashFlowType.OUT).reduce((sum, c) => sum + c.amount, 0);

            summaryHtml = `
                <div style="margin-bottom: 20px; font-size: 14px;">
                    <table style="width: auto; border: none;">
                        <tr style="border: none;">
                            <td style="border: none; padding: 4px 10px 4px 0;"><strong>Total Uang Masuk</strong></td>
                            <td style="border: none; padding: 4px; color: green;">: ${formatIDR(totalIn)}</td>
                        </tr>
                        <tr style="border: none;">
                            <td style="border: none; padding: 4px 10px 4px 0;"><strong>Total Uang Keluar</strong></td>
                            <td style="border: none; padding: 4px; color: red;">: ${formatIDR(totalOut)}</td>
                        </tr>
                        <tr style="border: none;">
                            <td style="border: none; padding: 4px 10px 4px 0;"><strong>Selisih (Net)</strong></td>
                            <td style="border: none; padding: 4px; font-weight: bold;">: ${formatIDR(totalIn - totalOut)}</td>
                        </tr>
                    </table>
                </div>
            `;

            const rows = filteredCashFlows.map(c => {
                let refInvoice = '-';
                let description = c.description;

                if (c.referenceId) {
                    const tx = transactions.find(t => t.id === c.referenceId);
                    if (tx) {
                        refInvoice = tx.invoiceNumber || '-';
                        if (tx.type === TransactionType.RETURN && tx.originalTransactionId) {
                            const originalTx = transactions.find(ot => ot.id === tx.originalTransactionId);
                            if (originalTx && originalTx.invoiceNumber) {
                                description += ` (Ref Faktur: ${originalTx.invoiceNumber})`;
                            }
                        }
                    } else {
                        const pur = purchases.find(p => p.id === c.referenceId);
                        if (pur) {
                            refInvoice = pur.invoiceNumber || '-';
                            if (pur.type === PurchaseType.RETURN && pur.originalPurchaseId) {
                                const originalPur = purchases.find(op => op.id === pur.originalPurchaseId);
                                if (originalPur && originalPur.invoiceNumber) {
                                    description += ` (Ref Faktur: ${originalPur.invoiceNumber})`;
                                }
                            }
                        }
                    }
                }
                return `
              <tr>
                  <td>${formatDate(c.date)}</td>
                  <td>${refInvoice}</td>
                  <td>${c.type}</td>
                  <td>${c.category}</td>
                  <td>${description}</td>
                  <td style="text-align:right">${formatIDR(c.amount)}</td>
              </tr>
          `
            }).join('');
            content = `<thead><tr><th>Tanggal & Waktu</th><th>Faktur Ref</th><th>Tipe</th><th>Akun</th><th>Keterangan</th><th>Jumlah</th></tr></thead><tbody>${rows}</tbody>`;
        } else if (activeTab === 'profit_loss') {
            title = 'Laporan Laba Rugi';
            content = `
                <tbody>
                    <tr>
                        <td style="font-weight:bold;">Penjualan Kotor</td>
                        <td style="text-align:right;">${formatIDR(plData.grossRevenue)}</td>
                    </tr>
                    ${plData.totalDiscounts > 0 ? `
                    <tr>
                        <td style="padding-left: 20px;">Diskon Penjualan</td>
                        <td style="text-align:right; color:red;">(${formatIDR(plData.totalDiscounts)})</td>
                    </tr>
                    ` : ''}
                    <tr>
                        <td style="font-weight:bold;">Pendapatan Bersih (Net Sales)</td>
                        <td style="text-align:right; font-weight:bold;">${formatIDR(plData.revenue)}</td>
                    </tr>
                    <tr>
                        <td>Harga Pokok Penjualan (HPP)</td>
                        <td style="text-align:right; color:red;">(${formatIDR(plData.cogs)})</td>
                    </tr>
                    <tr style="background-color:#f0f9ff;">
                        <td style="font-weight:bold;">Laba Kotor</td>
                        <td style="text-align:right; font-weight:bold;">${formatIDR(plData.grossProfit)}</td>
                    </tr>
                    <tr>
                        <td>Beban Operasional</td>
                        <td style="text-align:right; color:red;">(${formatIDR(plData.expenses)})</td>
                    </tr>
                    <tr style="background-color:#f0fdf4;">
                        <td style="font-weight:bold; font-size:1.2em;">Laba Bersih</td>
                        <td style="text-align:right; font-weight:bold; font-size:1.2em;">${formatIDR(plData.netProfit)}</td>
                    </tr>
                </tbody>
            `;
        } else if (activeTab === 'manual_cash_report') {
            const manualFlows = filteredCashFlows.filter(cf => !cf.referenceId);
            const totalIn = manualFlows.filter(cf => cf.type === CashFlowType.IN).reduce((sum, cf) => sum + cf.amount, 0);
            const totalOut = manualFlows.filter(cf => cf.type === CashFlowType.OUT).reduce((sum, cf) => sum + cf.amount, 0);
            title = 'Laporan Kas Manual';
            const rows = manualFlows.map(c => `
              <tr>
                  <td>${formatDate(c.date)}</td>
                  <td>${c.category}</td>
                  <td>${c.description}</td>
                  <td style="text-align:right; color:green;">${c.type === CashFlowType.IN ? formatIDR(c.amount) : '-'}</td>
                  <td style="text-align:right; color:red;">${c.type === CashFlowType.OUT ? formatIDR(c.amount) : '-'}</td>
              </tr>
          `).join('');
            content = `
                <thead>
                    <tr>
                        <th>Tanggal & Waktu</th>
                        <th>Akun</th>
                        <th>Keterangan</th>
                        <th style="text-align:right;">Uang Masuk</th>
                        <th style="text-align:right;">Uang Keluar</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows}
                    <tr style="background-color:#f0fdf4; font-weight:bold; border-top: 2px solid #000;">
                        <td colspan="3" style="text-align:right;">TOTAL:</td>
                        <td style="text-align:right; color:green;">${formatIDR(totalIn)}</td>
                        <td style="text-align:right; color:red;">${formatIDR(totalOut)}</td>
                    </tr>
                    <tr style="background-color:#f0f9ff; font-weight:bold;">
                        <td colspan="3" style="text-align:right;">SELISIH (NET):</td>
                        <td colspan="2" style="text-align:right;">${formatIDR(totalIn - totalOut)}</td>
                    </tr>
                </tbody>
            `;
        }

        printWindow.document.write(`
          <html>
            <head>
                <title>${title}</title>
                <style>
                    body { font-family: sans-serif; padding: 20px; }
                    h2 { text-align: center; }
                    table { width: 100%; border-collapse: collapse; margin-top: 20px; }
                    th, td { border: 1px solid #000; padding: 8px; font-size: 12px; }
                    th { background-color: #eee; }
                ${REPORT_LETTERHEAD_STYLES}
                </style>
            </head>
            <body>
                ${buildReportLetterhead(title)}
                <p style="text-align:center; font-size:12px;">Periode: ${startDate || 'Awal'} s/d ${endDate || 'Sekarang'}</p>
                ${summaryHtml}
                <table>
                    ${content}
                </table>
                <script>window.onload = () => window.print();</script>
            </body>
          </html>
      `);
        printWindow.document.close();
    };

    const printInvoice = (tx: Transaction) => {
        const settings = storeSettings || { name: 'Kasir REP' } as StoreSettings;
        const newWindow = window.open('', '', 'width=800,height=600');
        if (!newWindow) return;

        // Ensure customer address is populated
        let txToPrint = { ...tx };
        if ((!txToPrint.customerAddress || txToPrint.customerAddress === '-') && txToPrint.customerId) {
            const customer = customers.find(c => c.id === txToPrint.customerId);
            if (customer && customer.address) {
                txToPrint.customerAddress = customer.address;
            }
        }

        const html = generatePrintInvoice(txToPrint, settings, formatIDR, formatDate);
        newWindow.document.write(html);
        newWindow.document.close();
    };

    const printBluetoothInvoice = async (tx: Transaction) => {
        try {
            const settings = storeSettings || { name: 'Kasir REP' } as StoreSettings;
            let connected = bluetooth.isConnected;
            if (!connected) {
                try {
                    connected = await bluetooth.connect({ silentOnly: true });
                } catch {
                    connected = false;
                }
            }
            if (connected) {
                const escposData = generateESCPOSReceipt(tx, settings);
                await bluetooth.print(escposData);
            } else {
                alert("Printer Bluetooth tidak terhubung. Pastikan Bluetooth & printer sudah dinyalakan.");
            }
        } catch (error: any) {
            if (error.name !== 'NotFoundError') {
                console.error('Error printing via bluetooth:', error);
                alert(`Gagal mencetak via Bluetooth: ${error.message || 'Periksa koneksi printer.'}`);
            }
        }
    };

    const printTransactionDetail = (tx: Transaction) => {
        const settings = storeSettings || { name: 'Kasir REP' } as StoreSettings;
        const w = window.open('', '', 'width=800,height=600');
        if (!w) return;

        const html = generatePrintTransactionDetail(tx, settings, formatIDR, formatDate);
        w.document.write(html);
        w.document.close();
    };

    const printPurchaseDetail = (purchase: Purchase) => {
        const settings = storeSettings || { name: 'Kasir REP' } as StoreSettings;
        const w = window.open('', '', 'width=800,height=600');
        if (!w) return;

        const html = generatePrintPurchaseDetail(purchase, settings, formatIDR, formatDate);
        w.document.write(html);
        w.document.close();
    };

    const printPurchaseNote = (purchase: Purchase) => {
        const settings = storeSettings || { name: 'Kasir REP' } as StoreSettings;
        const w = window.open('', '', 'width=800,height=600');
        if (!w) return;

        const html = generatePrintPurchaseNote(purchase, settings, formatIDR, formatDate);
        w.document.write(html);
        w.document.close();
    };

    // --- CONFIRMATION WRAPPERS ---

    const initiateRepaymentCustomer = () => {
        if (!selectedDebt) return;
        const pay = parseFloat(repaymentAmount) || 0;
        if (pay <= 0) {
            alert("Masukkan nominal pembayaran yang valid.");
            return;
        }
        if (repaymentMethod === PaymentMethod.TRANSFER && !repaymentBankId) {
            alert("Pilih rekening bank tujuan transfer.");
            return;
        }
        const remainingDebt = selectedDebt.totalAmount - selectedDebt.amountPaid;
        if (pay > remainingDebt) {
            alert(`Nominal pembayaran melebihi sisa piutang (${formatIDR(remainingDebt)}).`);
            return;
        }

        setConfirmation({
            isOpen: true,
            title: 'Konfirmasi Pembayaran Piutang',
            message: `Cek kembali data pembayaran:\n\nPelanggan: ${selectedDebt.customerName}\nNominal: ${formatIDR(pay)}\nMetode: ${repaymentMethod}\n\nLanjutkan proses pembayaran?`,
            confirmLabel: 'Proses',
            cancelLabel: 'Batal',
            onConfirm: handleRepaymentCustomer,
            type: 'warning'
        });
    };

    /**
     * Tombol "Lunas": melunasi sisa satu BON sekaligus, tunai, satu klik.
     * Form angsuran di panel kanan tetap ada untuk pembayaran sebagian.
     */
    const initiateSettleFull = (tx: Transaction) => {
        const sisa = tx.totalAmount - tx.amountPaid;
        if (sisa <= 0) return;

        setConfirmation({
            isOpen: true,
            title: 'Lunaskan BON ini?',
            message: `${tx.customerName}\n${tx.invoiceNumber || '#' + tx.id.substring(0, 6)}\n\nSisa ${formatIDR(sisa)} akan dicatat LUNAS sebagai pembayaran tunai.`,
            confirmLabel: 'Ya, Lunaskan',
            cancelLabel: 'Batal',
            type: 'default',
            onConfirm: () => {
                void settleCustomerDebt(tx, sisa, PaymentMethod.CASH, '', 'Pelunasan BON (tombol Lunas)');
            },
        });
    };

    /** Melunasi seluruh BON milik satu pelanggan sekaligus. */
    const initiateSettleAllForDebtor = (nama: string, items: Transaction[]) => {
        const belumLunas = items.filter(t => t.totalAmount - t.amountPaid > 0);
        const sisa = belumLunas.reduce((sum, t) => sum + (t.totalAmount - t.amountPaid), 0);
        if (sisa <= 0) return;

        setConfirmation({
            isOpen: true,
            title: 'Lunaskan semua BON pelanggan ini?',
            message: `${nama}\n${belumLunas.length} BON\n\nTotal ${formatIDR(sisa)} akan dicatat LUNAS sebagai pembayaran tunai.`,
            confirmLabel: `Ya, Lunaskan ${belumLunas.length} BON`,
            cancelLabel: 'Batal',
            type: 'warning',
            onConfirm: () => {
                void (async () => {
                    // Berurutan, bukan paralel: tiap pelunasan menulis arus kas
                    // sendiri dan urutan riwayatnya ikut menentukan laporan.
                    for (const tx of belumLunas) {
                        await settleCustomerDebt(
                            tx,
                            tx.totalAmount - tx.amountPaid,
                            PaymentMethod.CASH,
                            '',
                            'Pelunasan BON (lunaskan semua)',
                        );
                    }
                })();
            },
        });
    };

    const initiateRepaymentSupplier = () => {
        if (!selectedPayable) return;
        const pay = parseFloat(payableRepaymentAmount) || 0;
        if (pay <= 0) {
            alert("Masukkan nominal pembayaran yang valid.");
            return;
        }
        if (payableRepaymentMethod === PaymentMethod.TRANSFER && !payableBankId) {
            alert("Pilih rekening bank sumber transfer.");
            return;
        }
        const remainingDebt = selectedPayable.totalAmount - selectedPayable.amountPaid;
        if (pay > remainingDebt) {
            alert(`Nominal pembayaran melebihi sisa utang (${formatIDR(remainingDebt)}).`);
            return;
        }

        setConfirmation({
            isOpen: true,
            title: 'Konfirmasi Pembayaran Utang',
            message: `Cek kembali data pembayaran:\n\nSupplier: ${selectedPayable.supplierName}\nNominal: ${formatIDR(pay)}\nMetode: ${payableRepaymentMethod}\n\nLanjutkan proses pembayaran?`,
            confirmLabel: 'Proses',
            cancelLabel: 'Batal',
            onConfirm: handleRepaymentSupplier,
            type: 'warning'
        });
    };

    const initiateAddCashFlow = () => {
        const amount = parseFloat(cfAmount);
        if (!amount || !cfDesc || !cfCategory) {
            alert("Mohon lengkapi jumlah, akun, dan keterangan.");
            return;
        }
        if (cfPaymentMethod === PaymentMethod.TRANSFER && !cfBankId) {
            alert("Pilih rekening bank.");
            return;
        }

        setConfirmation({
            isOpen: true,
            title: 'Konfirmasi Catat Kas Manual',
            message: `Cek kembali data kas manual:\n\nTipe: ${cfType === CashFlowType.IN ? 'Uang Masuk' : 'Uang Keluar'}\nAkun: ${cfCategory}\nNominal: ${formatIDR(amount)}\nKeterangan: ${cfDesc}\n\nSimpan catatan ini?`,
            confirmLabel: 'Catat',
            cancelLabel: 'Batal',
            onConfirm: handleAddCashFlow,
            type: 'warning'
        });
    };

    const netCashFlow = useMemo(() => {
        const inAmt = filteredCashFlows.filter(cf => cf.type === CashFlowType.IN).reduce((s, cf) => s + cf.amount, 0);
        const outAmt = filteredCashFlows.filter(cf => cf.type === CashFlowType.OUT).reduce((s, cf) => s + cf.amount, 0);
        return inAmt - outAmt;
    }, [filteredCashFlows]);

    /** Satu baris transaksi di HP (pengganti baris tabel 10 kolom). */
    const barisTxHp = (
        t: Transaction,
        kunci: string,
        unit?: { categoryItems: { qty: number; name: string }[]; categorySubtotal: number },
    ) => {
        const retur = t.type === TransactionType.RETURN;
        const asal = retur && t.originalTransactionId ? transactions.find(o => o.id === t.originalTransactionId) : undefined;
        const keterangan = asal?.invoiceNumber ? `Retur dari ${asal.invoiceNumber}` : (t.paymentNote || '');
        const waktu = parseWaktuToko(t.createdAt || t.date);
        const status = retur ? 'RETUR' : t.paymentStatus === PaymentStatus.UNPAID ? 'BELUM LUNAS' : t.paymentStatus;
        const warnaStatus = retur
            ? 'bg-purple-50 text-purple-700 border-purple-200'
            : t.paymentStatus === PaymentStatus.PAID
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : t.paymentStatus === PaymentStatus.UNPAID
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200';
        return (
            <li key={kunci} onClick={() => setDetailTransaction(t)} className="p-2.5 flex items-start gap-2 cursor-pointer active:bg-slate-50">
                <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900 truncate">{t.customerName || 'Umum'}</p>
                        <p className={`text-xs font-mono font-black shrink-0 ${retur ? 'text-purple-700' : 'text-slate-900'}`}>{formatIDR(unit ? unit.categorySubtotal : t.totalAmount)}</p>
                    </div>
                    <p className="text-[10px] text-slate-500 font-mono truncate">
                        {t.invoiceNumber || `#${t.id.substring(0, 8)}`} · {waktu.toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE, day: 'numeric', month: 'short' })} {waktu.toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE, hour: '2-digit', minute: '2-digit' })}
                    </p>
                    <div className="flex flex-wrap items-center gap-1 text-[9px] font-extrabold">
                        <span className="px-1.5 py-px rounded bg-slate-100 border border-slate-200 text-slate-700">{t.paymentMethod}{t.bankName ? ` · ${t.bankName}` : ''}</span>
                        <span className={`px-1.5 py-px rounded border ${warnaStatus}`}>{status}{t.isReturned && !retur ? ' · ada retur' : ''}</span>
                        {t.is_manual_entry && <span className="px-1.5 py-px rounded bg-amber-100 text-amber-800 border border-amber-300">⏱️ SUSULAN</span>}
                        {!!t.discountAmount && <span className="text-rose-600">Diskon -{formatIDR(t.discountAmount)}</span>}
                        {unit && <span className="text-slate-400 font-semibold">dari nota {formatIDR(t.totalAmount)}</span>}
                    </div>
                    {unit && (
                        <p className="text-[10px] text-amber-900 truncate">{unit.categoryItems.map(ci => `${ci.qty}× ${ci.name}`).join(', ')}</p>
                    )}
                    {(keterangan || (t.is_manual_entry && t.manual_entry_reason)) && (
                        <p className="text-[10px] text-slate-400 truncate">{keterangan}{t.is_manual_entry && t.manual_entry_reason ? `${keterangan ? ' · ' : ''}Alasan: ${t.manual_entry_reason}` : ''}</p>
                    )}
                </div>
                <div onClick={e => e.stopPropagation()} className="shrink-0">
                    <MenuLainnya
                        items={[
                            { label: 'Cetak Struk (Bluetooth)', ikon: Bluetooth, onClick: () => printBluetoothInvoice(t) },
                            { label: 'Lihat Detail', ikon: Eye, onClick: () => setDetailTransaction(t) },
                            { label: 'Hapus Transaksi', ikon: Trash2, onClick: () => handleDeleteTransaction(t.id), bahaya: true },
                        ]}
                    />
                </div>
            </li>
        );
    };

    /** Isi panel "Detail & Pelunasan BON" — dipakai panel samping (laptop) dan lembar bawah (HP). */
    const isiDetailBon = (selectedDebt: Transaction) => (
                                <div className="space-y-3.5">
                                    <div className="p-3 bg-amber-50/80 rounded-xl border border-amber-200 text-slate-800 text-xs">
                                        <span className="block text-[10px] text-amber-800 uppercase tracking-wider font-extrabold mb-0.5">Pelanggan BON</span>
                                        <span className="font-extrabold text-base text-slate-900">{selectedDebt.customerName}</span>
                                        <div className="text-[11px] text-slate-600 mt-1 font-mono flex justify-between">
                                            <span>{selectedDebt.invoiceNumber ? selectedDebt.invoiceNumber : `#${selectedDebt.id.substring(0, 6)}`}</span>
                                            <span>{formatDate(selectedDebt.date)}</span>
                                        </div>
                                    </div>

                                    {/* Rincian Barang BON */}
                                    {selectedDebt.items && selectedDebt.items.length > 0 && (
                                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                                            <p className="font-bold text-slate-700 mb-2 uppercase text-[10px] tracking-wider">Rincian Barang yang di-BON:</p>
                                            <div className="space-y-1.5 max-h-32 overflow-y-auto">
                                                {selectedDebt.items.map((item, idx) => (
                                                    <div key={idx} className="flex justify-between items-center text-slate-600">
                                                        <span className="truncate max-w-[160px] font-medium">• {item.name} ({item.qty} {item.unit || 'Pcs'})</span>
                                                        <span className="font-mono text-slate-800 font-semibold">{formatIDR(item.finalPrice * item.qty)}</span>
                                                    </div>
                                                ))}
                                            </div>
                                            <div className="mt-2 pt-2 border-t border-slate-200 flex justify-between font-bold text-slate-900">
                                                <span>Total Pembelian BON</span>
                                                <span>{formatIDR(selectedDebt.totalAmount)}</span>
                                            </div>
                                        </div>
                                    )}

                                    <div className="bg-rose-50 p-3 rounded-xl border border-rose-200 flex justify-between items-center">
                                        <div>
                                            <label className="text-[10px] text-rose-700 font-bold block uppercase tracking-wider">Sisa Piutang / Hutang</label>
                                            <div className="text-xl md:text-2xl font-black text-rose-600">{formatIDR(selectedDebt.totalAmount - selectedDebt.amountPaid)}</div>
                                        </div>
                                    </div>

                                    {/* Riwayat Pembayaran Angsuran */}
                                    {selectedDebt.paymentHistory && selectedDebt.paymentHistory.length > 0 && (
                                        <div className="bg-slate-50 p-3 rounded-xl max-h-36 overflow-y-auto border border-slate-200 text-xs">
                                            <p className="font-bold text-slate-600 mb-2 uppercase text-[10px] tracking-wider">Riwayat Pembayaran / Cicilan:</p>
                                            {selectedDebt.paymentHistory.map((ph, idx) => (
                                                <div key={idx} className="flex justify-between text-xs text-slate-600 mb-2 border-b border-dashed border-slate-200 pb-1 last:border-0 last:pb-0 last:mb-0">
                                                    <div className="flex flex-col">
                                                        <span className="font-semibold">{parseWaktuToko(ph.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE })} {parseWaktuToko(ph.date).toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE, hour: '2-digit', minute: '2-digit' })}</span>
                                                        {ph.note && <span className="text-[10px] italic text-slate-500">"{ph.note}"</span>}
                                                    </div>
                                                    <div className="text-right">
                                                        <span className="font-bold text-emerald-600">{formatIDR(ph.amount)}</span>
                                                        <div className="text-[10px] text-slate-400">{ph.method}</div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* Pelunasan satu klik — jalur utama.
                                        Form angsuran disembunyikan agar kasir tidak perlu
                                        mengisi nominal, metode, dan catatan hanya untuk
                                        melunasi BON yang sudah pasti jumlahnya. */}
                                    <button
                                        onClick={() => initiateSettleFull(selectedDebt)}
                                        className="w-full flex items-center justify-center gap-2 bg-emerald-600 text-white py-3 rounded-xl font-extrabold hover:bg-emerald-700 shadow-sm transition-colors text-sm"
                                    >
                                        <CheckCircle2 size={16} />
                                        Lunaskan Sisa {formatIDR(selectedDebt.totalAmount - selectedDebt.amountPaid)}
                                    </button>

                                    {!showInstallmentForm && (
                                        <button
                                            onClick={() => setShowInstallmentForm(true)}
                                            className="w-full text-slate-500 text-xs hover:text-slate-700 py-1 underline decoration-dotted"
                                        >
                                            Bayar sebagian / angsuran
                                        </button>
                                    )}

                                    {showInstallmentForm && (
                                        <div className="space-y-3 pt-2 border-t border-slate-200">
                                        <div>
                                            <label htmlFor="repaymentAmount" className="text-xs font-semibold text-slate-700">Jumlah Pembayaran / Angsuran</label>
                                            <InputNominal
                                                id="repaymentAmount"
                                                name="repaymentAmount"
                                                className="w-full mt-1 px-3.5 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary outline-none text-sm font-bold"
                                                value={repaymentAmount}
                                                onChange={d => setRepaymentAmount(d)}
                                                placeholder="Rp 0"
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor="repaymentMethod" className="text-xs font-semibold text-slate-700">Metode Bayar</label>
                                            <select
                                                id="repaymentMethod"
                                                name="repaymentMethod"
                                                className="w-full mt-1 px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-medium"
                                                value={repaymentMethod}
                                                onChange={e => {
                                                    setRepaymentMethod(e.target.value as PaymentMethod);
                                                    setRepaymentBankId('');
                                                }}
                                            >
                                                <option value={PaymentMethod.CASH}>Tunai</option>
                                                <option value={PaymentMethod.TRANSFER}>Transfer</option>
                                            </select>
                                        </div>
                                        {repaymentMethod === PaymentMethod.TRANSFER && (
                                            <div>
                                                <label htmlFor="repaymentBankId" className="text-xs font-semibold text-slate-700">Ke Rekening</label>
                                                <select
                                                    id="repaymentBankId"
                                                    name="repaymentBankId"
                                                    className="w-full mt-1 px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-medium"
                                                    value={repaymentBankId}
                                                    onChange={e => setRepaymentBankId(e.target.value)}
                                                >
                                                    <option value="">-- Pilih Rekening --</option>
                                                    {banks.sort((a, b) => a.bankName.localeCompare(b.bankName)).map(b => (
                                                        <option key={b.id} value={b.id}>{b.bankName} - {b.accountNumber}</option>
                                                    ))}
                                                </select>
                                            </div>
                                        )}
                                        <div>
                                            <label htmlFor="repaymentNote" className="text-xs font-semibold text-slate-700">Catatan Pelunasan (Opsional)</label>
                                            <input
                                                id="repaymentNote"
                                                name="repaymentNote"
                                                type="text"
                                                className="w-full mt-1 px-3.5 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary outline-none text-xs"
                                                value={repaymentNote}
                                                onChange={e => setRepaymentNote(e.target.value)}
                                                placeholder="Contoh: Cicilan BON ke-1"
                                            />
                                        </div>
                                            <button
                                                onClick={initiateRepaymentCustomer}
                                                className="w-full bg-primary text-white py-2.5 rounded-xl font-bold hover:bg-primary/90 shadow-sm transition-all text-xs"
                                            >
                                                Simpan Pembayaran Sebagian
                                            </button>
                                        </div>
                                    )}

                                    <button
                                        onClick={() => { setSelectedDebt(null); setShowInstallmentForm(false); }}
                                        className="w-full text-slate-400 text-xs hover:text-slate-600 py-1"
                                    >
                                        Tutup
                                    </button>
                                </div>
    );

    const semuaTab: { id: FinanceTab; label: string; icon: React.ElementType; count?: number }[] = [
        { id: 'history', label: 'Riwayat Transaksi', icon: Receipt },
        { id: 'debt_customer', label: 'Piutang Pelanggan', icon: UserCheck, count: receivables.length },
        { id: 'cashflow', label: 'Arus Kas', icon: DollarSign },
        ...(currentUser?.role !== UserRole.CASHIER && currentUser?.role !== UserRole.ADMIN ? [{ id: 'profit_loss' as const, label: 'Laba Rugi', icon: PieChart }] : []),
        ...(currentUser?.role === UserRole.OWNER || currentUser?.role === UserRole.SUPERADMIN ? [{ id: 'manual_cash_report' as const, label: 'Kas Manual', icon: BookOpen }] : [])
    ];
    const daftarTab = tabs ? semuaTab.filter(t => tabs.includes(t.id)) : semuaTab;

    return (
        <div className="space-y-3 md:space-y-6 animate-fade-in min-h-[101vh]">
            {/* Modern Top Header & Action Controls */}
            <div className="flex flex-col gap-3 md:gap-4">
                <div className="flex flex-nowrap md:flex-wrap justify-between items-center gap-2 md:gap-4 bg-white p-2.5 md:p-3 rounded-2xl border border-slate-200 shadow-sm">
                    {daftarTab.length === 1 ? (
                        <h1 className="teks-judul-halaman flex items-center gap-2 px-1 min-w-0">
                            {(() => { const Ikon = daftarTab[0].icon; return <Ikon size={20} className="text-amber-600 shrink-0" />; })()}
                            <span className="truncate">{judul || daftarTab[0].label}</span>
                            {daftarTab[0].count !== undefined && daftarTab[0].count > 0 && (
                                <span className="shrink-0 px-2 py-0.5 rounded-full text-[11px] leading-4 font-mono bg-rose-100 text-rose-700">{daftarTab[0].count}</span>
                            )}
                        </h1>
                    ) : (
                    <div className="flex gap-1 md:gap-2 overflow-x-auto no-scrollbar scrollbar-hide py-1 px-1 bg-slate-100/80 rounded-xl min-w-0 flex-1 md:flex-initial">
                        {daftarTab.map(tab => {
                            const IconComponent = tab.icon;
                            const isActive = activeTab === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    onClick={() => setActiveTab(tab.id)}
                                    className={`shrink-0 flex items-center gap-1.5 md:gap-2 px-2.5 md:px-3.5 py-2 font-medium text-xs rounded-lg transition-all whitespace-nowrap ${
                                        isActive 
                                            ? 'bg-amber-600 text-white shadow-md font-bold' 
                                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                                    }`}
                                >
                                    {IconComponent && <IconComponent size={15} />}
                                    <span>{tab.label}</span>
                                    {tab.count !== undefined && tab.count > 0 && (
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${isActive ? 'bg-amber-700 text-amber-100' : 'bg-slate-200 text-slate-700'}`}>
                                            {tab.count}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                    )}

                    {/* HP: tiga tombol ekspor masuk menu ⋯ */}
                    <MenuLainnya
                        className="md:hidden"
                        items={[
                            { label: 'Print', ikon: Printer, onClick: handleCleanPrint },
                            { label: 'Excel', ikon: FileSpreadsheet, onClick: handleExportExcel },
                            { label: 'CSV', ikon: Download, onClick: handleExport },
                        ]}
                    />
                    <div className="hidden md:flex items-center gap-2">
                        <button onClick={handleCleanPrint} className="text-xs flex items-center gap-1.5 bg-white border border-slate-300 px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-50 font-medium transition-colors shadow-sm">
                            <Printer size={15} /> Print
                        </button>
                        <button onClick={handleExportExcel} className="text-xs flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl text-emerald-700 hover:bg-emerald-100 font-medium transition-colors shadow-sm">
                            <FileSpreadsheet size={15} /> Excel
                        </button>
                        <button onClick={handleExport} className="text-xs flex items-center gap-1.5 bg-white border border-slate-300 px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-50 font-medium transition-colors shadow-sm">
                            <Download size={15} /> CSV
                        </button>
                    </div>
                </div>

                {/* Dashboard Summary Metric Cards */}
                <div className={`${activeTab === 'debt_customer' || activeTab === 'history' ? 'hidden md:grid' : 'grid'} grid-cols-2 lg:grid-cols-4 gap-2 md:gap-3.5`}>
                    <div className="bg-white p-3 md:p-4 rounded-xl md:rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0">
                            <p className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">Total Penjualan</p>
                            <h3 className="text-sm md:text-lg font-extrabold text-slate-900 mt-0.5 md:mt-1 truncate">{formatIDR(filteredTransactions.reduce((s, t) => s + t.totalAmount, 0))}</h3>
                            <p className="text-[10px] md:text-[11px] text-slate-400 mt-0.5 truncate">{filteredTransactions.length} Transaksi</p>
                        </div>
                        <div className="max-md:hidden p-3 bg-amber-50 text-amber-600 rounded-xl shrink-0">
                            <Receipt size={22} />
                        </div>
                    </div>

                    <div className="bg-white p-3 md:p-4 rounded-xl md:rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0">
                            <p className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">Piutang Pelanggan</p>
                            <h3 className="text-sm md:text-lg font-extrabold text-rose-600 mt-0.5 md:mt-1 truncate">{formatIDR(receivables.reduce((s, t) => s + (t.totalAmount - t.amountPaid), 0))}</h3>
                            <p className="text-[10px] md:text-[11px] text-slate-400 mt-0.5 truncate">{receivables.length} Tagihan Belum Lunas</p>
                        </div>
                        <div className="max-md:hidden p-3 bg-rose-50 text-rose-600 rounded-xl shrink-0">
                            <UserCheck size={22} />
                        </div>
                    </div>

                    <div className="bg-white p-3 md:p-4 rounded-xl md:rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0">
                            <p className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">Utang Supplier</p>
                            <h3 className="text-sm md:text-lg font-extrabold text-orange-600 mt-0.5 md:mt-1 truncate">{formatIDR(payables.reduce((s, p) => s + (p.totalAmount - p.amountPaid), 0))}</h3>
                            <p className="text-[10px] md:text-[11px] text-slate-400 mt-0.5 truncate">{payables.length} Utang Pembelian</p>
                        </div>
                        <div className="max-md:hidden p-3 bg-orange-50 text-orange-600 rounded-xl shrink-0">
                            <Truck size={22} />
                        </div>
                    </div>

                    <div className="bg-white p-3 md:p-4 rounded-xl md:rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0">
                            <p className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">Arus Kas (Net)</p>
                            <h3 className={`text-sm md:text-lg font-extrabold mt-0.5 md:mt-1 truncate ${netCashFlow >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{formatIDR(netCashFlow)}</h3>
                            <p className="text-[10px] md:text-[11px] text-slate-400 mt-0.5 truncate">Uang Masuk − Uang Keluar</p>
                        </div>
                        <div className={`max-md:hidden p-3 rounded-xl shrink-0 ${netCashFlow >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                            <DollarSign size={22} />
                        </div>
                    </div>
                </div>
            </div>

            {/* Filter Bar Controls Card */}
            <div className="bg-white p-2.5 md:p-3.5 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center gap-2 md:gap-3">
                {/* Date Filters — di layar Piutang disembunyikan di HP: daftar
                    BON selalu memuat SEMUA yang belum lunas, tidak disaring tanggal. */}
                <div className={`${activeTab === 'debt_customer' ? 'max-md:hidden' : ''} flex flex-wrap items-center gap-2 bg-slate-50 p-2 md:p-2.5 rounded-xl border border-slate-200 max-md:w-full`}>
                    <Filter size={16} className="text-slate-400 hidden sm:block" />
                    <span className="text-xs font-semibold text-slate-600 hidden sm:inline">Tanggal:</span>
                    <div className="relative flex items-center bg-white border border-slate-300 rounded px-2 py-1">
                        <span className="text-xs text-slate-700 pr-6 font-medium">
                            {startDate ? parseWaktuToko(startDate).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric' }) : 'dd/mm/yyyy'}
                        </span>
                        <input
                            id="startDate"
                            name="startDate"
                            type="date"
                            className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                            value={startDate}
                            onChange={e => setStartDate(e.target.value)}
                        />
                        <Calendar size={14} className="absolute right-2 text-slate-400 pointer-events-none" />
                    </div>
                    <span className="text-slate-400">-</span>
                    <div className="relative flex items-center bg-white border border-slate-300 rounded px-2 py-1">
                        <span className="text-xs text-slate-700 pr-6 font-medium">
                            {endDate ? parseWaktuToko(endDate).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric' }) : 'dd/mm/yyyy'}
                        </span>
                        <input
                            id="endDate"
                            name="endDate"
                            type="date"
                            className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                            value={endDate}
                            onChange={e => setEndDate(e.target.value)}
                        />
                        <Calendar size={14} className="absolute right-2 text-slate-400 pointer-events-none" />
                    </div>
                    <TombolRentang rentang={rentang} />
                </div>

                {/* Category Filter for Cashflow */}
                {activeTab === 'cashflow' && (
                    <div className="flex flex-wrap items-center gap-3 flex-1">
                        <div className="relative flex-1 min-w-[130px] md:flex-none md:w-[180px] md:flex-shrink-0">
                            <label htmlFor="categoryFilter" className="sr-only">Filter Akun</label>
                            <select
                                id="categoryFilter"
                                name="categoryFilter"
                                className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all text-xs text-slate-700 pr-8 appearance-none cursor-pointer font-medium"
                                value={categoryFilter}
                                onChange={e => setCategoryFilter(e.target.value)}
                            >
                                <option value="">Semua Akun</option>
                                {Array.from(new Set(cashFlows.map(cf => cf.category))).sort().map(cat => (
                                    <option key={cat} value={cat}>{cat}</option>
                                ))}
                            </select>
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                </svg>
                            </div>
                        </div>

                        <div className="relative flex-1 min-w-[130px] md:flex-none md:w-[180px] md:flex-shrink-0">
                            <label htmlFor="paymentMethodFilter" className="sr-only">Filter Metode Pembayaran</label>
                            <select
                                id="paymentMethodFilter"
                                name="paymentMethodFilter"
                                className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all text-xs text-slate-700 pr-8 appearance-none cursor-pointer font-medium"
                                value={paymentMethodFilter}
                                onChange={e => setPaymentMethodFilter(e.target.value)}
                            >
                                <option value="">Semua Metode</option>
                                <option value={PaymentMethod.CASH}>Tunai</option>
                                <option value={PaymentMethod.TRANSFER}>Transfer</option>
                            </select>
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                </svg>
                            </div>
                        </div>

                        {(currentUser?.role === UserRole.OWNER || currentUser?.role === UserRole.SUPERADMIN || currentUser?.role === UserRole.ADMIN) && (
                            <div className="relative flex-1 min-w-[130px] md:flex-none md:w-[180px] md:flex-shrink-0">
                                <label htmlFor="userFilter" className="sr-only">Filter User</label>
                                <select
                                    id="userFilter"
                                    name="userFilter"
                                    className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all text-xs text-slate-700 pr-8 appearance-none cursor-pointer font-medium"
                                    value={userFilter}
                                    onChange={e => setUserFilter(e.target.value)}
                                >
                                    <option value="">Semua Kasir</option>
                                    {users.filter(u => u.name !== 'Superadmin').map(u => (
                                        <option key={u.id} value={u.id}>{u.name}</option>
                                    ))}
                                </select>
                                <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                    <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                    </svg>
                                </div>
                            </div>
                        )}

                        <div className="relative basis-full md:basis-auto flex-1 md:min-w-[200px]">
                            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                id="searchCashflow"
                                name="searchCashflow"
                                type="text"
                                placeholder="Cari akun atau keterangan..."
                                className="w-full pl-9 pr-8 py-2 bg-white border border-slate-300 rounded-xl focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all text-xs text-slate-700"
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                            />
                            {searchQuery && (
                                <button
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                >
                                    <X size={14} />
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {/* Search Input for generic tabs */}
                {activeTab !== 'profit_loss' && activeTab !== 'cashflow' && (
                    <div className="flex flex-wrap items-center gap-2 md:gap-3 flex-1 min-w-0">
                        {/* Category Dropdown for Manual Cash Report */}
                        {activeTab === 'manual_cash_report' && (
                            <div className="relative min-w-[180px]">
                                <select
                                    id="categoryFilterManual"
                                    name="categoryFilterManual"
                                    className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all text-xs text-slate-700 pr-8 appearance-none cursor-pointer font-medium"
                                    value={categoryFilter}
                                    onChange={e => setCategoryFilter(e.target.value)}
                                >
                                    <option value="">Semua Akun</option>
                                    {Array.from(new Set(
                                        cashFlows
                                            .filter(cf => !cf.referenceId)
                                            .map(cf => cf.category)
                                    )).sort().map(cat => (
                                        <option key={cat} value={cat}>{cat}</option>
                                    ))}
                                </select>
                                <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                    <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                    </svg>
                                </div>
                            </div>
                        )}

                        <div className={`relative ${activeTab === 'history' ? 'min-w-[60%]' : 'basis-full md:basis-auto'} flex-1 md:min-w-[220px]`}>
                            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                id="searchGeneric"
                                name="searchGeneric"
                                type="text"
                                placeholder={
                                    activeTab === 'history' ? 'Cari ID, pelanggan, kasir...' :
                                        activeTab === 'debt_customer' ? 'Cari nama pelanggan...' :
                                            activeTab === 'debt_supplier' ? 'Cari supplier atau keterangan...' :
                                                'Cari akun atau keterangan...'
                                }
                                className="w-full pl-9 pr-8 py-2 bg-white border border-slate-300 rounded-xl focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all text-xs text-slate-700"
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                            />
                            {searchQuery && (
                                <button
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                >
                                    <X size={14} />
                                </button>
                            )}
                        </div>

                        {/* HP, Riwayat Transaksi: saringan tambahan dilipat di balik tombol Filter */}
                        {activeTab === 'history' && (() => {
                            const jumlahSaring = [userFilter, txCategoryFilter, txPaymentMethodFilter, statusFilter].filter(Boolean).length + (txGroupMode !== 'none' ? 1 : 0);
                            return (
                                <button
                                    type="button"
                                    onClick={() => setFilterHpTerbuka(v => !v)}
                                    aria-expanded={filterHpTerbuka}
                                    className={`md:hidden tombol tombol-kecil ${filterHpTerbuka || jumlahSaring > 0 ? 'tombol-lembut text-amber-800' : 'tombol-kedua'}`}
                                >
                                    <Filter size={14} /> Filter
                                    {jumlahSaring > 0 && <span className="ml-0.5 px-1.5 rounded-full bg-amber-600 text-white text-[10px] font-mono">{jumlahSaring}</span>}
                                </button>
                            );
                        })()}

                        {(currentUser?.role === UserRole.OWNER || currentUser?.role === UserRole.SUPERADMIN || currentUser?.role === UserRole.ADMIN) && (
                            <div className={`${activeTab === 'history' && !filterHpTerbuka ? 'max-md:hidden' : ''} relative flex-1 md:flex-none min-w-[140px] md:min-w-[160px]`}>
                                <select
                                    id="userFilterGeneric"
                                    name="userFilterGeneric"
                                    className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all text-xs text-slate-700 pr-8 appearance-none cursor-pointer font-medium"
                                    value={userFilter}
                                    onChange={e => setUserFilter(e.target.value)}
                                >
                                    <option value="">Semua Kasir</option>
                                    {users.filter(u => u.name !== 'Superadmin').map(u => (
                                        <option key={u.id} value={u.id}>{u.name}</option>
                                    ))}
                                </select>
                                <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                    <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                    </svg>
                                </div>
                            </div>
                        )}

                        {activeTab === 'history' && (
                            <div className={`${filterHpTerbuka ? 'flex' : 'max-md:hidden flex'} md:contents flex-wrap items-center gap-2 w-full`}>
                                {/* Category Filter for Transactions */}
                                <div className="relative flex-1 md:flex-none min-w-[140px] md:min-w-[170px]">
                                    <label htmlFor="txCategoryFilter" className="sr-only">Filter Unit Usaha</label>
                                    <select
                                        id="txCategoryFilter"
                                        name="txCategoryFilter"
                                        className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all text-xs text-slate-700 pr-8 appearance-none cursor-pointer font-bold"
                                        value={txCategoryFilter}
                                        onChange={e => setTxCategoryFilter(e.target.value)}
                                    >
                                        <option value="">🏷️ Semua Unit Usaha</option>
                                        {availableTxCategories.map(cat => (
                                            <option key={cat} value={cat}>{cat}</option>
                                        ))}
                                    </select>
                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                        <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                        </svg>
                                    </div>
                                </div>

                                <div className="relative flex-1 md:flex-none min-w-[140px] md:min-w-[170px]">
                                    <label htmlFor="txPaymentMethodFilter" className="sr-only">Filter Metode Pembayaran</label>
                                    <select
                                        id="txPaymentMethodFilter"
                                        name="txPaymentMethodFilter"
                                        className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all text-xs text-slate-700 pr-8 appearance-none cursor-pointer font-bold"
                                        value={txPaymentMethodFilter}
                                        onChange={e => setTxPaymentMethodFilter(e.target.value)}
                                    >
                                        <option value="">Semua Metode Bayar</option>
                                        <option value={PaymentMethod.CASH}>💵 Tunai (CASH)</option>
                                        <option value={PaymentMethod.TRANSFER}>🏦 Transfer Bank</option>
                                        <option value={PaymentMethod.BON}>📑 BON / Hutang (Tempo)</option>
                                        <option value={PaymentMethod.QRIS}>📱 QRIS / E-Wallet</option>
                                    </select>
                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                        <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                        </svg>
                                    </div>
                                </div>

                                {/* Pengganti menu "Riwayat Retur" yang dihapus:
                                    logika saringnya (applyStatusFilter) sudah
                                    ada sejak lama, hanya belum punya kontrol. */}
                                <div className="relative flex-1 md:flex-none min-w-[140px] md:min-w-[150px]">
                                    <label htmlFor="txStatusFilter" className="sr-only">Filter Status Transaksi</label>
                                    <select
                                        id="txStatusFilter"
                                        name="txStatusFilter"
                                        className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all text-xs text-slate-700 pr-8 appearance-none cursor-pointer font-bold"
                                        value={statusFilter}
                                        onChange={e => setStatusFilter(e.target.value)}
                                    >
                                        <option value="">Semua Status</option>
                                        <option value={PaymentStatus.PAID}>✅ Lunas</option>
                                        <option value={PaymentStatus.PARTIAL}>🟡 Sebagian</option>
                                        <option value={PaymentStatus.UNPAID}>⏳ Belum Lunas</option>
                                        <option value="RETUR">↩️ Hanya Retur</option>
                                    </select>
                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                        <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                        </svg>
                                    </div>
                                </div>

                                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0 max-md:w-full max-md:overflow-x-auto scrollbar-hide">
                                    <button
                                        type="button"
                                        onClick={() => { setTxGroupMode('none'); setGroupByPaymentMethod(false); }}
                                        className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 ${txGroupMode === 'none' && !groupByPaymentMethod ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
                                        title="Tampilan Tabel Standar"
                                    >
                                        <Layers size={13} /> Tabel
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => { setTxGroupMode('category'); setGroupByPaymentMethod(false); }}
                                        className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 ${txGroupMode === 'category' ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
                                        title="Kelompokkan Berdasarkan Unit Usaha"
                                    >
                                        <Tag size={13} /> Per Unit Usaha
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => { setTxGroupMode('method'); setGroupByPaymentMethod(true); }}
                                        className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 ${txGroupMode === 'method' || groupByPaymentMethod ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
                                        title="Kelompokkan Berdasarkan Metode Pembayaran"
                                    >
                                        <CreditCard size={13} /> Per Metode
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* --- TAB: PROFIT LOSS --- */}
            {
                activeTab === 'profit_loss' && (
                    <div className="space-y-3 md:space-y-6">
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 md:gap-6">
                            <div className="bg-white p-3 md:p-6 rounded-2xl shadow-sm border border-slate-200">
                                <h3 className="text-slate-500 font-medium mb-2">Pendapatan (Omzet)</h3>
                                <p className="text-xl md:text-2xl font-bold text-slate-800">{formatIDR(plData.revenue)}</p>
                                <p className="text-xs text-slate-400 mt-1">Total penjualan kotor</p>
                            </div>
                            <div className="bg-white p-3 md:p-6 rounded-2xl shadow-sm border border-slate-200">
                                <h3 className="text-slate-500 font-medium mb-2">Laba Kotor</h3>
                                <p className="text-xl md:text-2xl font-bold text-blue-600">{formatIDR(plData.grossProfit)}</p>
                                <p className="text-xs text-slate-400 mt-1">Omzet - HPP</p>
                            </div>
                            <div className="bg-white p-3 md:p-6 rounded-2xl shadow-sm border border-slate-200">
                                <h3 className="text-slate-500 font-medium mb-2">Laba Bersih</h3>
                                <p className={`text-xl md:text-2xl font-bold ${plData.netProfit >= 0 ? 'text-green-600' : 'text-red-600'}`}>{formatIDR(plData.netProfit)}</p>
                                <p className="text-xs text-slate-400 mt-1">Laba Kotor - Beban Operasional</p>
                            </div>
                        </div>

                        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                            <div className="p-4 bg-slate-50 border-b border-slate-100 font-semibold text-slate-700">
                                Detail Laba Rugi
                            </div>
                            <div className="p-3 md:p-6">
                                <div className="space-y-4 max-w-2xl mx-auto">
                                    <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                                        <span className="text-slate-600">Penjualan Kotor</span>
                                        <span className="font-bold text-slate-800 text-right">{formatIDR(plData.grossRevenue)}</span>
                                    </div>
                                    {plData.totalDiscounts > 0 && (
                                        <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                                            <span className="text-slate-600 pl-4">Diskon Penjualan</span>
                                            <span className="font-bold text-red-500 text-right">({formatIDR(plData.totalDiscounts)})</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                                        <span className="text-slate-600 font-bold">Pendapatan Bersih</span>
                                        <span className="font-bold text-slate-800 text-right">{formatIDR(plData.revenue)}</span>
                                    </div>
                                    <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                                        <span className="text-slate-600">Harga Pokok Penjualan (HPP)</span>
                                        <span className="font-bold text-red-500 text-right">({formatIDR(plData.cogs)})</span>
                                    </div>
                                    <div className="flex justify-between items-center bg-blue-50 p-3 rounded-lg">
                                        <span className="font-bold text-blue-800">Laba Kotor</span>
                                        <span className="font-bold text-blue-800 text-right">{formatIDR(plData.grossProfit)}</span>
                                    </div>
                                    <div className="flex justify-between items-center border-b border-slate-100 pb-2 pt-2">
                                        <span className="text-slate-600">Beban Operasional</span>
                                        <span className="font-bold text-red-500 text-right">({formatIDR(plData.expenses)})</span>
                                    </div>
                                    <div className={`flex justify-between items-center p-4 rounded-xl ${plData.netProfit >= 0 ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800'}`}>
                                        <span className="font-bold text-lg">Laba Bersih</span>
                                        <span className="font-bold text-lg text-right">{formatIDR(plData.netProfit)}</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* --- TAB: MANUAL CASH REPORT (ADMIN/SUPERADMIN ONLY) --- */}
            {
                activeTab === 'manual_cash_report' && (
                    <div className="space-y-3 md:space-y-6">
                        {(() => {
                            // Filter only manual entries (no referenceId)
                            // Use filteredCashFlows to respect date filter
                            const manualFlows = filteredCashFlows.filter(cf => !cf.referenceId);
                            const totalIn = manualFlows.filter(cf => cf.type === CashFlowType.IN).reduce((sum, cf) => sum + cf.amount, 0);
                            const totalOut = manualFlows.filter(cf => cf.type === CashFlowType.OUT).reduce((sum, cf) => sum + cf.amount, 0);
                            const net = totalIn - totalOut;

                            return (
                                <>
                                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 md:gap-6">
                                        <div className="bg-white p-3 md:p-6 rounded-2xl shadow-sm border border-slate-200">
                                            <h3 className="text-slate-500 font-medium mb-2">Total Uang Masuk (Manual)</h3>
                                            <p className="text-xl md:text-2xl font-bold text-green-600">{formatIDR(totalIn)}</p>
                                            <p className="text-xs text-slate-400 mt-1">Dari pencatatan manual</p>
                                        </div>
                                        <div className="bg-white p-3 md:p-6 rounded-2xl shadow-sm border border-slate-200">
                                            <h3 className="text-slate-500 font-medium mb-2">Total Uang Keluar (Manual)</h3>
                                            <p className="text-xl md:text-2xl font-bold text-red-600">{formatIDR(totalOut)}</p>
                                            <p className="text-xs text-slate-400 mt-1">Dari pencatatan manual</p>
                                        </div>
                                        <div className="bg-white p-3 md:p-6 rounded-2xl shadow-sm border border-slate-200">
                                            <h3 className="text-slate-500 font-medium mb-2">Selisih (Net)</h3>
                                            <p className={`text-xl md:text-2xl font-bold ${net >= 0 ? 'text-primary' : 'text-red-600'}`}>{formatIDR(net)}</p>
                                            <p className="text-xs text-slate-400 mt-1">Masuk - Keluar</p>
                                        </div>
                                    </div>

                                    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                                        <div className="p-4 bg-slate-50 border-b border-slate-100 font-semibold text-slate-700 flex justify-between">
                                            <span>Rincian Catatan Kas Manual</span>
                                            <span className="text-sm font-normal text-slate-500">{manualFlows.length} item</span>
                                        </div>
                                        {searchQuery && (
                                            <div className="px-4 py-2 bg-primary/10 border-b border-primary/20 text-sm text-primary">
                                                <span className="font-medium">{manualFlows.length}</span> hasil ditemukan untuk "{searchQuery}"
                                            </div>
                                        )}
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-left text-sm">
                                                <thead className="bg-slate-50 border-b border-slate-100 text-slate-500">
                                                    <tr>
                                                        <th className="p-4 font-medium cursor-pointer hover:bg-slate-100" onClick={() => handleSort('date')}>Tanggal <SortIcon column="date" sortConfig={sortConfig} /></th>
                                                        <th className="p-4 font-medium cursor-pointer hover:bg-slate-100" onClick={() => handleSort('type')}>Tipe <SortIcon column="type" sortConfig={sortConfig} /></th>
                                                        <th className="p-4 font-medium cursor-pointer hover:bg-slate-100" onClick={() => handleSort('category')}>Unit Usaha <SortIcon column="category" sortConfig={sortConfig} /></th>
                                                        <th className="p-4 font-medium cursor-pointer hover:bg-slate-100" onClick={() => handleSort('description')}>Keterangan <SortIcon column="description" sortConfig={sortConfig} /></th>
                                                        <th className="p-4 font-medium text-right cursor-pointer hover:bg-slate-100" onClick={() => handleSort('amount')}>Jumlah <SortIcon column="amount" sortConfig={sortConfig} /></th>
                                                        <th className="p-4 font-medium text-center">Aksi</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {manualFlows.length === 0 && (
                                                        <tr>
                                                            <td colSpan={6} className="p-8 text-center text-slate-400">
                                                                Tidak ada data catatan kas manual pada rentang tanggal ini.
                                                            </td>
                                                        </tr>
                                                    )}
                                                    {manualFlows.map(cf => (
                                                        <tr key={cf.id} className="hover:bg-slate-50 group">
                                                            <td className="p-4 text-slate-600">
                                                                <div className="flex flex-col">
                                                                    <span>{parseWaktuToko(cf.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric' })}</span>
                                                                    <span className="text-xs text-slate-400">{parseWaktuToko(cf.date).toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE })}</span>
                                                                </div>
                                                            </td>
                                                            <td className="p-4">
                                                                <span className={`px-2 py-1 rounded-full text-xs font-bold ${cf.type === CashFlowType.IN ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-600'}`}>
                                                                    {cf.type === CashFlowType.IN ? 'UANG MASUK' : 'UANG KELUAR'}
                                                                </span>
                                                            </td>
                                                            <td className="p-4 font-medium text-slate-700">{cf.category}</td>
                                                            <td className="p-4 text-slate-600">{cf.description}</td>
                                                            <td className={`p-4 text-right font-bold ${cf.type === CashFlowType.IN ? 'text-green-600' : 'text-red-600'}`}>
                                                                {cf.type === CashFlowType.IN ? '+' : '-'}{formatIDR(cf.amount)}
                                                            </td>
                                                            <td className="p-4 text-center">
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); handleDeleteCashFlow(cf.id); }}
                                                                    className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                                                                    title="Hapus"
                                                                >
                                                                    <Trash2 size={16} />
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                </>
                            );
                        })()}
                    </div>
                )
            }

            {/* --- TAB: HISTORY --- */}
            {/* --- TAB: SALES TRANSACTION HISTORY --- */}
            {
                activeTab === 'history' && (
                    <div className="space-y-3 md:space-y-4">
                        {/* Rekapitulasi Metode Transaksi (Method Cards Bar) */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 md:gap-2.5">
                            <div
                                onClick={() => setTxPaymentMethodFilter(txPaymentMethodFilter === PaymentMethod.CASH ? '' : PaymentMethod.CASH)}
                                className={`p-2.5 md:p-3 rounded-xl md:rounded-2xl border cursor-pointer transition-all min-w-0 ${txPaymentMethodFilter === PaymentMethod.CASH ? 'bg-emerald-600 text-white border-emerald-700 shadow-md scale-[1.02]' : 'bg-white border-slate-200 text-slate-800 hover:bg-emerald-50/50 shadow-2xs'}`}
                            >
                                <div className="flex justify-between items-center gap-1 text-[10px] md:text-xs font-bold uppercase tracking-wide opacity-80">
                                    <span className="truncate"><span className="md:hidden">💵 Tunai</span><span className="hidden md:inline">💵 Tunai (CASH)</span></span>
                                    <span className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${txPaymentMethodFilter === PaymentMethod.CASH ? 'bg-white/30 text-white' : 'bg-slate-100 text-slate-700'}`}>{txMethodSummary.cashCount} Tx</span>
                                </div>
                                <div className={`text-sm md:text-base font-black mt-0.5 md:mt-1 truncate ${txPaymentMethodFilter === PaymentMethod.CASH ? 'text-white' : 'text-emerald-600'}`}>{formatIDR(txMethodSummary.cashTotal)}</div>
                            </div>

                            <div
                                onClick={() => setTxPaymentMethodFilter(txPaymentMethodFilter === PaymentMethod.TRANSFER ? '' : PaymentMethod.TRANSFER)}
                                className={`p-2.5 md:p-3 rounded-xl md:rounded-2xl border cursor-pointer transition-all min-w-0 ${txPaymentMethodFilter === PaymentMethod.TRANSFER ? 'bg-blue-600 text-white border-blue-700 shadow-md scale-[1.02]' : 'bg-white border-slate-200 text-slate-800 hover:bg-blue-50/50 shadow-2xs'}`}
                            >
                                <div className="flex justify-between items-center gap-1 text-[10px] md:text-xs font-bold uppercase tracking-wide opacity-80">
                                    <span className="truncate"><span className="md:hidden">🏦 Transfer</span><span className="hidden md:inline">🏦 Transfer Bank</span></span>
                                    <span className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${txPaymentMethodFilter === PaymentMethod.TRANSFER ? 'bg-white/30 text-white' : 'bg-slate-100 text-slate-700'}`}>{txMethodSummary.transferCount} Tx</span>
                                </div>
                                <div className={`text-sm md:text-base font-black mt-0.5 md:mt-1 truncate ${txPaymentMethodFilter === PaymentMethod.TRANSFER ? 'text-white' : 'text-blue-600'}`}>{formatIDR(txMethodSummary.transferTotal)}</div>
                            </div>

                            <div
                                onClick={() => setTxPaymentMethodFilter(txPaymentMethodFilter === PaymentMethod.BON ? '' : PaymentMethod.BON)}
                                className={`p-2.5 md:p-3 rounded-xl md:rounded-2xl border cursor-pointer transition-all min-w-0 ${txPaymentMethodFilter === PaymentMethod.BON || txPaymentMethodFilter === 'TEMPO' ? 'bg-rose-600 text-white border-rose-700 shadow-md scale-[1.02]' : 'bg-white border-slate-200 text-slate-800 hover:bg-rose-50/50 shadow-2xs'}`}
                            >
                                <div className="flex justify-between items-center gap-1 text-[10px] md:text-xs font-bold uppercase tracking-wide opacity-80">
                                    <span className="truncate"><span className="md:hidden">📑 BON</span><span className="hidden md:inline">📑 BON / Hutang</span></span>
                                    <span className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${txPaymentMethodFilter === PaymentMethod.BON || txPaymentMethodFilter === 'TEMPO' ? 'bg-white/30 text-white' : 'bg-slate-100 text-slate-700'}`}>{txMethodSummary.bonCount} Tx</span>
                                </div>
                                <div className={`text-sm md:text-base font-black mt-0.5 md:mt-1 truncate ${txPaymentMethodFilter === PaymentMethod.BON || txPaymentMethodFilter === 'TEMPO' ? 'text-white' : 'text-rose-600'}`}>{formatIDR(txMethodSummary.bonTotal)}</div>
                            </div>

                            <div
                                onClick={() => setTxPaymentMethodFilter(txPaymentMethodFilter === PaymentMethod.QRIS ? '' : PaymentMethod.QRIS)}
                                className={`p-2.5 md:p-3 rounded-xl md:rounded-2xl border cursor-pointer transition-all min-w-0 ${txPaymentMethodFilter === PaymentMethod.QRIS ? 'bg-purple-600 text-white border-purple-700 shadow-md scale-[1.02]' : 'bg-white border-slate-200 text-slate-800 hover:bg-purple-50/50 shadow-2xs'}`}
                            >
                                <div className="flex justify-between items-center gap-1 text-[10px] md:text-xs font-bold uppercase tracking-wide opacity-80">
                                    <span className="truncate"><span className="md:hidden">📱 QRIS</span><span className="hidden md:inline">📱 QRIS / Digital</span></span>
                                    <span className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${txPaymentMethodFilter === PaymentMethod.QRIS ? 'bg-white/30 text-white' : 'bg-slate-100 text-slate-700'}`}>{txMethodSummary.qrisCount} Tx</span>
                                </div>
                                <div className={`text-sm md:text-base font-black mt-0.5 md:mt-1 truncate ${txPaymentMethodFilter === PaymentMethod.QRIS ? 'text-white' : 'text-purple-600'}`}>{formatIDR(txMethodSummary.qrisTotal)}</div>
                            </div>
                        </div>

                        <div className="bg-white rounded-2xl shadow-sm md:overflow-hidden border border-slate-200">
                            <div className="p-3 md:p-4 bg-slate-50 border-b border-slate-100 font-semibold text-slate-700 text-xs flex justify-between items-center gap-2 rounded-t-2xl">
                                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold text-slate-800 text-xs md:text-sm min-w-0">
                                    {txGroupMode === 'category' && <Tag className="text-amber-600" size={18} />}
                                    {txGroupMode === 'method' && <CreditCard className="text-amber-600" size={18} />}
                                    {txGroupMode === 'none' && <Receipt className="text-amber-600" size={18} />}
                                    <span className="md:hidden">{filteredTransactions.length} transaksi</span>
                                    <span className="hidden md:inline">Riwayat Transaksi Penjualan ({filteredTransactions.length})</span>
                                    {txGroupMode === 'category' && <span className="bg-amber-100 text-amber-900 text-[10px] px-2 py-0.5 rounded-full font-bold"><span className="md:hidden">per Unit Usaha</span><span className="hidden md:inline">Dikelompokkan per Unit Usaha</span></span>}
                                    {txGroupMode === 'method' && <span className="bg-amber-100 text-amber-900 text-[10px] px-2 py-0.5 rounded-full font-bold"><span className="md:hidden">per Metode</span><span className="hidden md:inline">Dikelompokkan per Metode</span></span>}
                                </span>
                                <span className="text-amber-700 font-extrabold text-sm shrink-0">
                                    <span className="hidden md:inline">Total: </span>{formatIDR(filteredTransactions.reduce((s, t) => s + t.totalAmount, 0))}
                                </span>
                            </div>
                            {searchQuery && (
                                <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 font-medium">
                                    <span>{filteredTransactions.length}</span> hasil untuk &ldquo;{searchQuery}&rdquo;
                                </div>
                            )}
                            {!layarMd ? (
                                <ul className="divide-y divide-slate-100">
                                    {filteredTransactions.length === 0 && (
                                        <li className="p-6 text-center text-xs text-slate-400">Tidak ada transaksi pada rentang ini.</li>
                                    )}
                                    {txGroupMode === 'category' && groupedTransactionsByCategory.map(catGroup => catGroup.items.length === 0 ? null : (
                                        <React.Fragment key={catGroup.categoryName}>
                                            <li className="px-2.5 py-2 bg-amber-50 flex items-center justify-between gap-2 text-[11px] font-black text-amber-950">
                                                <span className="truncate">🏷️ {catGroup.categoryName} · {catGroup.txCount} trx · {catGroup.totalQty} item</span>
                                                <span className="font-mono shrink-0">{formatIDR(catGroup.totalRevenue)}</span>
                                            </li>
                                            {catGroup.items.map(({ transaction: t, categoryItems, categorySubtotal }) =>
                                                barisTxHp(t, `${catGroup.categoryName}-${t.id}`, { categoryItems, categorySubtotal }))}
                                        </React.Fragment>
                                    ))}
                                    {(txGroupMode === 'method' || (txGroupMode === 'none' && groupByPaymentMethod)) && Object.entries(groupedTransactionsByMethod).map(([groupName, groupTxs]) => groupTxs.length === 0 ? null : (
                                        <React.Fragment key={groupName}>
                                            <li className="px-2.5 py-2 bg-slate-100 flex items-center justify-between gap-2 text-[11px] font-black text-slate-900">
                                                <span className="truncate">📁 {groupName} · {groupTxs.length} trx</span>
                                                <span className="font-mono shrink-0">{formatIDR(groupTxs.reduce((sum, t) => sum + t.totalAmount, 0))}</span>
                                            </li>
                                            {groupTxs.map(t => barisTxHp(t, t.id))}
                                        </React.Fragment>
                                    ))}
                                    {txGroupMode === 'none' && !groupByPaymentMethod && visibleTransactions.map(t => barisTxHp(t, t.id))}
                                    {txGroupMode === 'none' && !groupByPaymentMethod && visibleTransactions.length < filteredTransactions.length && (
                                        <li className="p-4 text-center text-xs text-slate-400">
                                            <div ref={loadMoreRef}>Memuat transaksi berikutnya…</div>
                                        </li>
                                    )}
                                </ul>
                            ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-50 border-b border-slate-100 text-slate-500 uppercase tracking-wider font-semibold">
                                        <tr>
                                            <th className="p-3.5 cursor-pointer hover:bg-slate-100 whitespace-nowrap" onClick={() => handleSort('date')}>Tanggal <SortIcon column="date" sortConfig={sortConfig} /></th>
                                            <th className="p-3.5 bg-amber-50/60 border-b-2 border-amber-500/50 cursor-pointer" onClick={() => handleSort('date')}>
                                                <div className="flex items-center gap-1.5 text-amber-900 font-extrabold">
                                                    Waktu / Jam
                                                    <span className="text-[10px] bg-amber-200/80 text-amber-900 px-1.5 py-0.5 rounded-md font-mono tracking-tight shadow-xs">
                                                        ↓ Terbaru
                                                    </span>
                                                </div>
                                            </th>
                                            <th className="p-3.5 cursor-pointer hover:bg-slate-100 whitespace-nowrap" onClick={() => handleSort('invoiceNumber')}>No Faktur & Ref <SortIcon column="invoiceNumber" sortConfig={sortConfig} /></th>
                                            <th className="p-3.5 cursor-pointer hover:bg-slate-100 whitespace-nowrap" onClick={() => handleSort('customerName')}>Pelanggan <SortIcon column="customerName" sortConfig={sortConfig} /></th>
                                            {txGroupMode === 'category' && <th className="p-3.5 whitespace-nowrap">Item Unit Usaha Ini</th>}
                                            <th className="p-3.5 cursor-pointer hover:bg-slate-100 whitespace-nowrap" onClick={() => handleSort('paymentMethod')}>Metode <SortIcon column="paymentMethod" sortConfig={sortConfig} /></th>
                                            <th className="p-3.5 cursor-pointer hover:bg-slate-100 whitespace-nowrap" onClick={() => handleSort('paymentNote')}>Keterangan <SortIcon column="paymentNote" sortConfig={sortConfig} /></th>
                                            <th className="p-3.5 cursor-pointer hover:bg-slate-100 whitespace-nowrap" onClick={() => handleSort('totalAmount')}>
                                                {txGroupMode === 'category' ? 'Subtotal Unit Usaha / Nota' : 'Total'} <SortIcon column="totalAmount" sortConfig={sortConfig} />
                                            </th>
                                            <th className="p-3.5 cursor-pointer hover:bg-slate-100 whitespace-nowrap" onClick={() => handleSort('discountAmount')}>Diskon <SortIcon column="discountAmount" sortConfig={sortConfig} /></th>
                                            <th className="p-3.5 cursor-pointer hover:bg-slate-100 whitespace-nowrap" onClick={() => handleSort('paymentStatus')}>Status <SortIcon column="paymentStatus" sortConfig={sortConfig} /></th>
                                            <th className="p-3.5 text-center whitespace-nowrap">Aksi Cetak & Opsi</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {filteredTransactions.length === 0 && (
                                            <tr>
                                                <td colSpan={txGroupMode === 'category' ? 11 : 10} className="p-8 text-center text-slate-400">Tidak ada riwayat transaksi penjualan ditemukan.</td>
                                            </tr>
                                        )}

                                        {/* --- CATEGORY GROUPED VIEW --- */}
                                        {txGroupMode === 'category' && (
                                            groupedTransactionsByCategory.map((catGroup) => {
                                                if (catGroup.items.length === 0) return null;
                                                return (
                                                    <React.Fragment key={catGroup.categoryName}>
                                                        <tr className="bg-amber-50/80 border-y-2 border-amber-300">
                                                            <td colSpan={11} className="p-3 text-xs font-extrabold text-slate-800">
                                                                <div className="flex flex-wrap justify-between items-center gap-2">
                                                                    <span className="flex items-center gap-2 uppercase tracking-wider text-amber-950 font-black text-xs sm:text-sm">
                                                                        🏷️ {catGroup.categoryName}
                                                                        <span className="bg-white border border-amber-300 text-amber-900 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold shadow-2xs">
                                                                            {catGroup.txCount} Transaksi
                                                                        </span>
                                                                        <span className="bg-amber-200/80 border border-amber-400 text-amber-950 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold shadow-2xs">
                                                                            {catGroup.totalQty} Item Terjual
                                                                        </span>
                                                                    </span>
                                                                    <span className="text-amber-950 font-mono text-xs font-black bg-amber-200/90 border border-amber-400 px-3 py-1 rounded-lg shadow-2xs">
                                                                        Subtotal Omzet: {formatIDR(catGroup.totalRevenue)}
                                                                    </span>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                        {catGroup.items.map(({ transaction: t, categoryItems, categorySubtotal }) => (
                                                            <tr key={`${catGroup.categoryName}-${t.id}`} onClick={() => setDetailTransaction(t)} className="hover:bg-amber-50/30 cursor-pointer transition-colors group">
                                                                <td className="p-3.5 font-semibold text-slate-800 whitespace-nowrap">
                                                                    {formatDateDateOnly(t.date)}
                                                                </td>
                                                                <td className="p-3.5 whitespace-nowrap bg-amber-50/20">
                                                                    <span className="font-mono text-xs font-bold text-amber-800 bg-amber-100/70 px-2 py-0.5 rounded border border-amber-200 inline-block shadow-2xs">
                                                                        {formatTimeOnly(t.createdAt || t.date)}
                                                                    </span>
                                                                </td>
                                                                <td className="p-3.5 whitespace-nowrap">
                                                                    <div className="flex items-center gap-1.5">
                                                                        <span className="font-mono text-xs font-bold text-slate-800">{t.invoiceNumber || '-'}</span>
                                                                        {t.is_manual_entry && (
                                                                            <span className="bg-amber-100 text-amber-800 border border-amber-300 text-[9px] font-extrabold px-1.5 py-0.2 rounded shadow-2xs">
                                                                                ⏱️ SUSULAN
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div className="text-[10px] font-mono text-slate-400">#{t.id.substring(0, 8)}</div>
                                                                </td>
                                                                <td className="p-3.5 whitespace-nowrap">
                                                                    <div className="font-semibold text-slate-800">{t.customerName}</div>
                                                                    {t.customerPhone && <div className="text-[10px] text-slate-400 font-mono">{t.customerPhone}</div>}
                                                                </td>
                                                                <td className="p-3.5 max-w-[220px]">
                                                                    <div className="flex flex-wrap gap-1">
                                                                        {categoryItems.map((ci, idx) => (
                                                                            <span key={idx} className="bg-amber-100/90 text-amber-900 border border-amber-300 text-[10px] font-semibold px-1.5 py-0.5 rounded-md">
                                                                                {ci.qty}x {ci.name}
                                                                            </span>
                                                                        ))}
                                                                    </div>
                                                                </td>
                                                                <td className="p-3.5 text-slate-700 font-medium whitespace-nowrap">
                                                                    <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-bold">
                                                                        {t.paymentMethod} {t.bankName ? `(${t.bankName})` : ''}
                                                                    </span>
                                                                </td>
                                                                <td className="p-3.5 text-slate-600 max-w-[200px] truncate">
                                                                    {t.type === TransactionType.RETURN && t.originalTransactionId
                                                                        ? (() => {
                                                                            const original = transactions.find(orig => orig.id === t.originalTransactionId);
                                                                            return original?.invoiceNumber
                                                                                ? `Retur dari ${original.invoiceNumber}`
                                                                                : (t.paymentNote || '-');
                                                                        })()
                                                                        : (t.paymentNote || '-')
                                                                    }
                                                                    {t.is_manual_entry && t.manual_entry_reason && (
                                                                        <div className="text-[10px] text-amber-800 italic font-medium truncate" title={t.manual_entry_reason}>
                                                                            Alasan: {t.manual_entry_reason}
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td className="p-3.5 whitespace-nowrap">
                                                                    <div className="font-black text-amber-900 font-mono text-xs">
                                                                        {formatIDR(categorySubtotal)}
                                                                    </div>
                                                                    <div className="text-[10px] text-slate-400 font-normal">
                                                                        Total Nota: {formatIDR(t.totalAmount)}
                                                                    </div>
                                                                </td>
                                                                <td className="p-3.5 text-rose-600 font-bold whitespace-nowrap">
                                                                    {t.discountAmount ? `-${formatIDR(t.discountAmount)}` : '-'}
                                                                </td>
                                                                <td className="p-3.5 whitespace-nowrap">
                                                                    <span className={`px-2.5 py-0.5 rounded text-[10px] font-extrabold border ${
                                                                        t.type === TransactionType.RETURN
                                                                            ? 'bg-purple-50 text-purple-700 border-purple-200'
                                                                            : t.paymentStatus === 'LUNAS'
                                                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                                                : t.paymentStatus === 'BELUM_LUNAS'
                                                                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                                                                    }`}>
                                                                        {t.type === TransactionType.RETURN ? 'RETUR' : t.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : t.paymentStatus}
                                                                        {t.isReturned && t.type !== TransactionType.RETURN ? ' (Ada Retur)' : ''}
                                                                    </span>
                                                                </td>
                                                                <td className="p-3.5 text-center whitespace-nowrap">
                                                                    <div className="flex items-center justify-center gap-1.5">
                                                                        <button onClick={(e) => { e.stopPropagation(); printBluetoothInvoice(t); }} className="px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg text-[11px] font-bold border border-emerald-200 transition-colors flex items-center gap-1" title="Cetak Struk Bluetooth">
                                                                            <Bluetooth size={12} /> BT
                                                                        </button>
                                                                        <button onClick={(e) => { e.stopPropagation(); setDetailTransaction(t); }} className="p-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg transition-colors" title="Detail Transaksi">
                                                                            <Eye size={14} />
                                                                        </button>
                                                                        <button onClick={(e) => { e.stopPropagation(); handleDeleteTransaction(t.id); }} className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg transition-colors" title="Hapus Transaksi">
                                                                            <Trash2 size={14} />
                                                                        </button>
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </React.Fragment>
                                                );
                                            })
                                        )}

                                        {/* --- PAYMENT METHOD GROUPED VIEW --- */}
                                        {(txGroupMode === 'method' || (txGroupMode === 'none' && groupByPaymentMethod)) && (
                                            Object.entries(groupedTransactionsByMethod).map(([groupName, groupTxs]) => {
                                                if (groupTxs.length === 0) return null;
                                                const groupSubtotal = groupTxs.reduce((sum, t) => sum + t.totalAmount, 0);

                                                return (
                                                    <React.Fragment key={groupName}>
                                                        <tr className="bg-slate-100 border-y border-slate-300">
                                                            <td colSpan={10} className="p-3 text-xs font-extrabold text-slate-800">
                                                                <div className="flex justify-between items-center">
                                                                    <span className="flex items-center gap-2 uppercase tracking-wider text-slate-900 font-black">
                                                                        📁 {groupName}
                                                                        <span className="bg-white border border-slate-300 text-slate-700 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold">
                                                                            {groupTxs.length} Transaksi
                                                                        </span>
                                                                    </span>
                                                                    <span className="text-amber-900 font-mono text-xs font-black bg-amber-100/80 border border-amber-300 px-2.5 py-1 rounded-lg shadow-2xs">
                                                                        Subtotal: {formatIDR(groupSubtotal)}
                                                                    </span>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                        {groupTxs.map(t => (
                                                            <tr key={t.id} onClick={() => setDetailTransaction(t)} className="hover:bg-slate-50 cursor-pointer transition-colors group">
                                                                <td className="p-3.5 font-semibold text-slate-800 whitespace-nowrap">
                                                                    {formatDateDateOnly(t.date)}
                                                                </td>
                                                                <td className="p-3.5 whitespace-nowrap bg-amber-50/20">
                                                                    <span className="font-mono text-xs font-bold text-amber-800 bg-amber-100/70 px-2 py-0.5 rounded border border-amber-200 inline-block shadow-2xs">
                                                                        {formatTimeOnly(t.createdAt || t.date)}
                                                                    </span>
                                                                </td>
                                                                <td className="p-3.5 whitespace-nowrap">
                                                                    <div className="flex items-center gap-1.5">
                                                                        <span className="font-mono text-xs font-bold text-slate-800">{t.invoiceNumber || '-'}</span>
                                                                        {t.is_manual_entry && (
                                                                            <span className="bg-amber-100 text-amber-800 border border-amber-300 text-[9px] font-extrabold px-1.5 py-0.2 rounded shadow-2xs">
                                                                                ⏱️ SUSULAN
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div className="text-[10px] font-mono text-slate-400">#{t.id.substring(0, 8)}</div>
                                                                </td>
                                                                <td className="p-3.5 whitespace-nowrap">
                                                                    <div className="font-semibold text-slate-800">{t.customerName}</div>
                                                                    {t.customerPhone && <div className="text-[10px] text-slate-400 font-mono">{t.customerPhone}</div>}
                                                                </td>
                                                                <td className="p-3.5 text-slate-700 font-medium whitespace-nowrap">
                                                                    <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-bold">
                                                                        {t.paymentMethod} {t.bankName ? `(${t.bankName})` : ''}
                                                                    </span>
                                                                </td>
                                                                <td className="p-3.5 text-slate-600 max-w-[200px] truncate">
                                                                    {t.type === TransactionType.RETURN && t.originalTransactionId
                                                                        ? (() => {
                                                                            const original = transactions.find(orig => orig.id === t.originalTransactionId);
                                                                            return original?.invoiceNumber
                                                                                ? `Retur dari ${original.invoiceNumber}`
                                                                                : (t.paymentNote || '-');
                                                                        })()
                                                                        : (t.paymentNote || '-')
                                                                    }
                                                                    {t.is_manual_entry && t.manual_entry_reason && (
                                                                        <div className="text-[10px] text-amber-800 italic font-medium truncate" title={t.manual_entry_reason}>
                                                                            Alasan: {t.manual_entry_reason}
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td className="p-3.5 font-extrabold text-slate-900 whitespace-nowrap">
                                                                    {formatIDR(t.totalAmount)}
                                                                </td>
                                                                <td className="p-3.5 text-rose-600 font-bold whitespace-nowrap">
                                                                    {t.discountAmount ? `-${formatIDR(t.discountAmount)}` : '-'}
                                                                </td>
                                                                <td className="p-3.5 whitespace-nowrap">
                                                                    <span className={`px-2.5 py-0.5 rounded text-[10px] font-extrabold border ${
                                                                        t.type === TransactionType.RETURN
                                                                            ? 'bg-purple-50 text-purple-700 border-purple-200'
                                                                            : t.paymentStatus === 'LUNAS'
                                                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                                                : t.paymentStatus === 'BELUM_LUNAS'
                                                                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                                                                    }`}>
                                                                        {t.type === TransactionType.RETURN ? 'RETUR' : t.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : t.paymentStatus}
                                                                        {t.isReturned && t.type !== TransactionType.RETURN ? ' (Ada Retur)' : ''}
                                                                    </span>
                                                                </td>
                                                                <td className="p-3.5 text-center whitespace-nowrap">
                                                                    <div className="flex items-center justify-center gap-1.5">
                                                                        <button onClick={(e) => { e.stopPropagation(); printBluetoothInvoice(t); }} className="px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg text-[11px] font-bold border border-emerald-200 transition-colors flex items-center gap-1" title="Cetak Struk Bluetooth">
                                                                            <Bluetooth size={12} /> BT
                                                                        </button>
                                                                        <button onClick={(e) => { e.stopPropagation(); setDetailTransaction(t); }} className="p-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg transition-colors" title="Detail Transaksi">
                                                                            <Eye size={14} />
                                                                        </button>
                                                                        <button onClick={(e) => { e.stopPropagation(); handleDeleteTransaction(t.id); }} className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg transition-colors" title="Hapus Transaksi">
                                                                            <Trash2 size={14} />
                                                                        </button>
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </React.Fragment>
                                                );
                                            })
                                        )}

                                        {/* --- STANDARD FLAT VIEW --- */}
                                        {txGroupMode === 'none' && !groupByPaymentMethod && (
                                            visibleTransactions.map(t => (
                                                <tr key={t.id} onClick={() => setDetailTransaction(t)} className="hover:bg-slate-50 cursor-pointer transition-colors group">
                                                    <td className="p-3.5 font-semibold text-slate-800 whitespace-nowrap">
                                                        {formatDateDateOnly(t.date)}
                                                    </td>
                                                    <td className="p-3.5 whitespace-nowrap bg-amber-50/20">
                                                        <span className="font-mono text-xs font-bold text-amber-800 bg-amber-100/70 px-2 py-0.5 rounded border border-amber-200 inline-block shadow-2xs">
                                                            {formatTimeOnly(t.createdAt || t.date)}
                                                        </span>
                                                    </td>
                                                    <td className="p-3.5 whitespace-nowrap">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="font-mono text-xs font-bold text-slate-800">{t.invoiceNumber || '-'}</span>
                                                            {t.is_manual_entry && (
                                                                <span className="bg-amber-100 text-amber-800 border border-amber-300 text-[9px] font-extrabold px-1.5 py-0.2 rounded shadow-2xs">
                                                                    ⏱️ SUSULAN
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-[10px] font-mono text-slate-400">#{t.id.substring(0, 8)}</div>
                                                    </td>
                                                    <td className="p-3.5 whitespace-nowrap">
                                                        <div className="font-semibold text-slate-800">{t.customerName}</div>
                                                        {t.customerPhone && <div className="text-[10px] text-slate-400 font-mono">{t.customerPhone}</div>}
                                                    </td>
                                                    <td className="p-3.5 text-slate-700 font-medium whitespace-nowrap">
                                                        <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-bold">
                                                            {t.paymentMethod} {t.bankName ? `(${t.bankName})` : ''}
                                                        </span>
                                                    </td>
                                                    <td className="p-3.5 text-slate-600 max-w-[200px] truncate">
                                                        {t.type === TransactionType.RETURN && t.originalTransactionId
                                                            ? (() => {
                                                                const original = transactions.find(orig => orig.id === t.originalTransactionId);
                                                                return original?.invoiceNumber
                                                                    ? `Retur dari ${original.invoiceNumber}`
                                                                    : (t.paymentNote || '-');
                                                            })()
                                                            : (t.paymentNote || '-')
                                                        }
                                                        {t.is_manual_entry && t.manual_entry_reason && (
                                                            <div className="text-[10px] text-amber-800 italic font-medium truncate" title={t.manual_entry_reason}>
                                                                Alasan: {t.manual_entry_reason}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="p-3.5 font-extrabold text-slate-900 whitespace-nowrap">
                                                        {formatIDR(t.totalAmount)}
                                                    </td>
                                                    <td className="p-3.5 text-rose-600 font-bold whitespace-nowrap">
                                                        {t.discountAmount ? `-${formatIDR(t.discountAmount)}` : '-'}
                                                    </td>
                                                    <td className="p-3.5 whitespace-nowrap">
                                                        <span className={`px-2.5 py-0.5 rounded text-[10px] font-extrabold border ${
                                                            t.type === TransactionType.RETURN
                                                                ? 'bg-purple-50 text-purple-700 border-purple-200'
                                                                : t.paymentStatus === 'LUNAS'
                                                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                                    : t.paymentStatus === 'BELUM_LUNAS'
                                                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                                        : 'bg-amber-50 text-amber-800 border-amber-200'
                                                        }`}>
                                                            {t.type === TransactionType.RETURN ? 'RETUR' : t.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : t.paymentStatus}
                                                            {t.isReturned && t.type !== TransactionType.RETURN ? ' (Ada Retur)' : ''}
                                                        </span>
                                                    </td>
                                                    <td className="p-3.5 text-center whitespace-nowrap">
                                                        <div className="flex items-center justify-center gap-1.5">
                                                            <button onClick={(e) => { e.stopPropagation(); printBluetoothInvoice(t); }} className="px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg text-[11px] font-bold border border-emerald-200 transition-colors flex items-center gap-1" title="Cetak Struk Bluetooth">
                                                                <Bluetooth size={12} /> BT
                                                            </button>
                                                            <button onClick={(e) => { e.stopPropagation(); setDetailTransaction(t); }} className="p-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg transition-colors" title="Detail Transaksi">
                                                                <Eye size={14} />
                                                            </button>
                                                            <button onClick={(e) => { e.stopPropagation(); handleDeleteTransaction(t.id); }} className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg transition-colors" title="Hapus Transaksi">
                                                                <Trash2 size={14} />
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                        {txGroupMode === 'none' && !groupByPaymentMethod && visibleTransactions.length < filteredTransactions.length && (
                                            <tr>
                                                <td colSpan={10} className="p-4 text-center text-slate-400">
                                                    <div ref={loadMoreRef}>Memuat transaksi berikutnya...</div>
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            )}
                        </div>
                    </div>
                )
            }

            {/* --- TAB: CUSTOMER DEBT (PIUTANG) --- */}
            {
                activeTab === 'debt_customer' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-6">
                        <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                            <div className="p-3 md:p-4 bg-slate-50 border-b border-slate-100 font-semibold text-slate-700 flex flex-wrap justify-between items-center gap-x-3 gap-y-0.5">
                                <span className="text-xs md:text-base">
                                    <span className="md:hidden">Sisa piutang · {debtorGroups.length} pelanggan · {receivables.length} BON</span>
                                    <span className="hidden md:inline">Daftar BON &amp; Piutang Pelanggan ({debtorGroups.length} pelanggan &bull; {receivables.length} BON)</span>
                                </span>
                                <span className="text-rose-600 font-extrabold text-lg md:text-base"><span className="hidden md:inline">Total Sisa Piutang: </span>{formatIDR(receivables.reduce((s, t) => s + (t.totalAmount - t.amountPaid), 0))}</span>
                            </div>
                            {searchQuery && (
                                <div className="px-3 md:px-4 py-2 bg-primary/10 border-b border-primary/20 text-xs md:text-sm text-primary">
                                    <span className="font-medium">{receivables.length}</span> hasil untuk &ldquo;{searchQuery}&rdquo;
                                </div>
                            )}
                            <div className="divide-y divide-slate-100 md:max-h-[600px] md:overflow-y-auto">
                                {debtorGroups.length === 0 && <div className="p-8 text-center text-slate-400">Tidak ada data BON / piutang pelanggan.</div>}
                                {visibleDebtorGroups.map(grup => {
                                    const terbuka = expandedDebtors.has(grup.key);
                                    return (
                                        <div key={grup.key}>
                                            {/* Baris pelanggan — ditekan untuk membuka riwayat BON-nya */}
                                            <div
                                                className={`p-3 md:p-4 flex items-center justify-between gap-2 md:gap-3 cursor-pointer transition-colors ${terbuka ? 'bg-amber-50/60' : 'hover:bg-slate-50'}`}
                                                onClick={() => toggleDebtor(grup.key)}
                                            >
                                                <div className="flex items-center gap-2 md:gap-3 min-w-0">
                                                    {terbuka
                                                        ? <ChevronDown size={18} className="text-amber-600 flex-shrink-0" />
                                                        : <ChevronRight size={18} className="text-slate-400 flex-shrink-0" />}
                                                    <div className="min-w-0">
                                                        <h4 className="font-bold text-slate-800 text-sm truncate">{grup.name}</h4>
                                                        <div className="text-[11px] md:text-xs text-slate-500 mt-0.5 truncate">
                                                            {grup.items.length} BON · terakhir <span className="md:hidden">{parseWaktuToko(grup.lastDate).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE, day: 'numeric', month: 'short', year: '2-digit' })}</span><span className="hidden md:inline">{formatDateDateOnly(grup.lastDate)}</span>
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="text-right flex-shrink-0">
                                                    <p className="text-rose-600 font-extrabold text-sm md:text-base">{formatIDR(grup.totalRemaining)}</p>
                                                    {grup.totalPaid > 0 && <p className="text-[10px] text-emerald-600 font-medium"><span className="hidden md:inline">Sudah bayar</span><span className="md:hidden">Dibayar</span>: {formatIDR(grup.totalPaid)}</p>}
                                                </div>
                                            </div>

                                            {/* Riwayat BON & Piutang pelanggan ini */}
                                            {terbuka && (
                                                <div className="bg-slate-50/70 border-t border-slate-100">
                                                    {grup.items.map(t => {
                                                        const sisa = t.totalAmount - t.amountPaid;
                                                        return (
                                                            <div
                                                                key={t.id}
                                                                className={`pl-8 md:pl-10 pr-3 md:pr-4 py-2.5 md:py-3 flex items-center justify-between gap-2 md:gap-3 border-b border-slate-100 last:border-b-0 border-l-4 transition-colors ${selectedDebt?.id === t.id ? 'bg-amber-50 border-l-amber-500' : 'border-l-transparent'}`}
                                                            >
                                                                <div className="min-w-0 flex-1 cursor-pointer" onClick={() => { setSelectedDebt(t); setShowInstallmentForm(false); }}>
                                                                    <div className="flex items-center gap-2 flex-wrap">
                                                                        {t.invoiceNumber
                                                                            ? <span className="font-mono text-xs text-slate-700 font-bold">{t.invoiceNumber}</span>
                                                                            : <span className="font-mono text-xs text-slate-400">#{t.id.substring(0, 6)}</span>}
                                                                        <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                                                                            {((t.paymentMethod as string) === 'TEMPO' || t.paymentMethod === PaymentMethod.BON) ? 'BON' : t.paymentMethod}
                                                                        </span>
                                                                    </div>
                                                                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-1">
                                                                        <Calendar size={11} className="shrink-0" /> <span className="md:hidden">{parseWaktuToko(t.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE, day: 'numeric', month: 'short', year: '2-digit' })} · {parseWaktuToko(t.date).toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE, hour: '2-digit', minute: '2-digit' })}</span><span className="hidden md:inline">{formatDate(t.date)}</span>
                                                                    </div>
                                                                    <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                                                                        {t.items?.length || 0} item · Kasir: {t.cashierName}
                                                                    </div>
                                                                </div>
                                                                <div className="flex items-center gap-2.5 flex-shrink-0">
                                                                    <div className="text-right">
                                                                        <p className="text-rose-600 font-bold text-sm">{formatIDR(sisa)}</p>
                                                                        <p className="text-[10px] text-slate-400">dari {formatIDR(t.totalAmount)}</p>
                                                                    </div>
                                                                    <button
                                                                        onClick={e => { e.stopPropagation(); initiateSettleFull(t); }}
                                                                        title={`Lunaskan sisa ${formatIDR(sisa)} secara tunai`}
                                                                        className="flex items-center gap-1 bg-emerald-600 text-white px-2.5 py-1.5 rounded-lg text-[11px] font-bold hover:bg-emerald-700 shadow-sm transition-colors"
                                                                    >
                                                                        <CheckCircle2 size={13} /> Lunas
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}

                                                    {grup.items.length > 1 && (
                                                        <div className="px-3 md:px-4 py-2.5 md:py-3 bg-white border-t border-slate-100">
                                                            <button
                                                                onClick={() => initiateSettleAllForDebtor(grup.name, grup.items)}
                                                                className="w-full flex items-center justify-center gap-1.5 bg-emerald-600 text-white py-2 rounded-xl text-xs font-bold hover:bg-emerald-700 shadow-sm transition-colors"
                                                            >
                                                                <CheckCircle2 size={14} />
                                                                Lunaskan Semua {grup.items.length} BON ({formatIDR(grup.totalRemaining)})
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                                {visibleDebtorGroups.length < debtorGroups.length && (
                                    <div className="p-4 text-center text-slate-400">
                                        <div ref={loadMoreRef}>Memuat data berikutnya...</div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {layarLebar ? (
                            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-3 md:p-5 h-fit sticky top-6">
                                <h3 className="font-bold text-base mb-3 text-slate-800">Detail & Pelunasan BON</h3>
                                {selectedDebt ? isiDetailBon(selectedDebt) : (
                                    <p className="text-slate-400 text-xs text-center py-3 md:py-6">Pilih transaksi BON dari daftar di samping untuk melihat rincian barang dan memproses angsuran / pelunasan piutang.</p>
                                )}
                            </div>
                        ) : selectedDebt && createPortal(
                            // HP/tablet: lembar bawah, supaya detail langsung terlihat
                            // tanpa menggulir melewati seluruh daftar pelanggan.
                            <div
                                className="fixed inset-0 z-[9000] bg-black/40 flex items-end animate-fade-in"
                                onClick={() => { setSelectedDebt(null); setShowInstallmentForm(false); }}
                            >
                                <div
                                    role="dialog"
                                    aria-modal="true"
                                    aria-labelledby="judulDetailBon"
                                    className="bg-white w-full max-h-[88dvh] overflow-y-auto touch-scroll rounded-t-2xl shadow-2xl px-3 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]"
                                    onClick={e => e.stopPropagation()}
                                >
                                    <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-slate-300" />
                                    <div className="flex items-center justify-between mb-2.5">
                                        <h3 id="judulDetailBon" className="teks-judul-bagian">Detail & Pelunasan BON</h3>
                                        <button
                                            type="button"
                                            aria-label="Tutup"
                                            onClick={() => { setSelectedDebt(null); setShowInstallmentForm(false); }}
                                            className="tombol tombol-hantu tombol-ikon tombol-kecil"
                                        >
                                            <X size={18} />
                                        </button>
                                    </div>
                                    {isiDetailBon(selectedDebt)}
                                </div>
                            </div>,
                            document.body
                        )}
                    </div>
                )
            }

            {/* --- TAB: CASHFLOW --- */}
            {
                activeTab === 'cashflow' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-6">
                        <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                            <div className="p-4 bg-slate-50 border-b border-slate-100">
                                <div className="flex justify-between items-center">
                                    <span className="font-semibold text-slate-700">Riwayat Arus Kas</span>
                                    <div className="flex gap-4 text-sm">
                                        <div className="flex items-center gap-2">
                                            <ArrowDownLeft size={16} className="text-green-600" />
                                            <span className="text-slate-500">Masuk:</span>
                                            <span className="font-bold text-green-600">
                                                {formatIDR(filteredCashFlows.filter(cf => cf.type === CashFlowType.IN).reduce((sum, cf) => sum + cf.amount, 0))}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <ArrowUpRight size={16} className="text-red-600" />
                                            <span className="text-slate-500">Keluar:</span>
                                            <span className="font-bold text-red-600">
                                                {formatIDR(filteredCashFlows.filter(cf => cf.type === CashFlowType.OUT).reduce((sum, cf) => sum + cf.amount, 0))}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            {searchQuery && (
                                <div className="px-4 py-2 bg-primary/10 border-b border-primary/20 text-sm text-primary">
                                    <span className="font-medium">{filteredCashFlows.length}</span> hasil ditemukan untuk "{searchQuery}"
                                </div>
                            )}
                            <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
                                {visibleCashFlows.map(cf => {
                                    const refInvoice = (() => {
                                        if (!cf.referenceId) return null;

                                        // Try finding in Transactions
                                        const tx = transactions.find(t => t.id === cf.referenceId);
                                        if (tx) {
                                            // If it's a return, try to find original invoice
                                            if (tx.type === TransactionType.RETURN && tx.originalTransactionId) {
                                                const originalTx = transactions.find(t => t.id === tx.originalTransactionId);
                                                return originalTx?.invoiceNumber ? `${originalTx.invoiceNumber} (Retur)` : tx.invoiceNumber;
                                            }
                                            return tx.invoiceNumber;
                                        }

                                        // Try finding in Purchases
                                        const pur = purchases.find(p => p.id === cf.referenceId);
                                        if (pur) {
                                            if (pur.type === PurchaseType.RETURN && pur.originalPurchaseId) {
                                                const originalPur = purchases.find(p => p.id === pur.originalPurchaseId);
                                                return originalPur?.invoiceNumber ? `${originalPur.invoiceNumber} (Retur)` : pur.invoiceNumber;
                                            }
                                            return pur.invoiceNumber;
                                        }

                                        return null;
                                    })();
                                    return (
                                        <div key={cf.id} className="p-4 flex items-center justify-between group hover:bg-slate-50 transition-colors">
                                            <div className="flex items-center gap-3">
                                                <div className={`p-2 rounded-full ${cf.type === CashFlowType.IN ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-600'}`}>
                                                    {cf.type === CashFlowType.IN ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
                                                </div>
                                                <div>
                                                    <p className="font-medium text-slate-800">
                                                        {cf.category}
                                                        {refInvoice && <span className="ml-2 text-xs font-mono bg-slate-100 px-1 py-0.5 rounded text-slate-600">{refInvoice}</span>}
                                                    </p>
                                                    <p className="text-xs text-slate-500">
                                                        {cf.description}
                                                        {(() => {
                                                            if (cf.bankId) {
                                                                const bank = banks.find(b => b.id === cf.bankId);
                                                                if (bank && !cf.description.includes(bank.accountNumber)) {
                                                                    if (cf.description.toLowerCase().includes(bank.bankName.toLowerCase())) {
                                                                        return <span> - {bank.accountNumber}</span>;
                                                                    }
                                                                    return <span className="text-blue-600"> (via {bank.bankName} - {bank.accountNumber})</span>;
                                                                }
                                                            }
                                                            return null;
                                                        })()}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-4">
                                                <div className="text-right">
                                                    <p className={`font-bold ${cf.type === CashFlowType.IN ? 'text-green-600' : 'text-red-600'}`}>
                                                        {cf.type === CashFlowType.IN ? '+' : '-'}{formatIDR(cf.amount)}
                                                    </p>
                                                    <div className="flex flex-col">
                                                        <span className="text-xs text-slate-400">{formatDate(cf.date)}</span>
                                                        <span className="text-[10px] text-slate-300">{parseWaktuToko(cf.date).toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE })}</span>
                                                    </div>
                                                </div>
                                                {(!cf.referenceId || ((cf.category.includes('Pelunasan') || cf.category.includes('Cicilan')) && (currentUser?.role === UserRole.OWNER || currentUser?.role === UserRole.SUPERADMIN))) && (
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleDeleteCashFlow(cf.id);
                                                        }}
                                                        className="text-slate-300 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100 p-2"
                                                        title={cf.referenceId ? "Hapus Pelunasan (Kembalikan Saldo Utang/Piutang)" : "Hapus Catatan Manual"}
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    )
                                })}
                                {visibleCashFlows.length < filteredCashFlows.length && (
                                    <div className="p-4 text-center text-slate-400">
                                        <div ref={loadMoreRef}>Loading more...</div>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-3 md:p-6 h-fit">
                            <h3 className="font-bold text-lg mb-4 text-slate-800">Catat Kas Manual</h3>
                            <div className="space-y-4">
                                <div className="flex gap-2 p-1 bg-slate-100 rounded-lg">
                                    <button onClick={() => setCfType(CashFlowType.OUT)} className={`flex-1 py-1.5 rounded-md text-sm font-medium transition-all ${cfType === CashFlowType.OUT ? 'bg-white shadow text-red-600' : 'text-slate-500'}`}>Uang Keluar</button>
                                    <button onClick={() => setCfType(CashFlowType.IN)} className={`flex-1 py-1.5 rounded-md text-sm font-medium transition-all ${cfType === CashFlowType.IN ? 'bg-white shadow text-green-600' : 'text-slate-500'}`}>Uang Masuk</button>
                                </div>
                                <label htmlFor="cfAmount" className="sr-only">Jumlah</label>
                                <InputNominal
                                    id="cfAmount"
                                    name="cfAmount"
                                    placeholder="Jumlah (Rp)"
                                    className="w-full px-4 py-2 border border-slate-200 rounded-lg outline-none focus:border-blue-500"
                                    value={cfAmount}
                                    onChange={d => setCfAmount(d)}
                                />

                                {/* Category Selection */}
                                <label htmlFor="cfCategory" className="sr-only">Akun Biaya / Pendapatan</label>
                                <select
                                    id="cfCategory"
                                    name="cfCategory"
                                    className="w-full px-4 py-2 border border-slate-200 rounded-lg outline-none focus:border-blue-500 text-sm"
                                    value={cfCategory}
                                    onChange={e => setCfCategory(e.target.value)}
                                >
                                    <option value="">-- Pilih Akun --</option>
                                    {cfType === CashFlowType.IN ? (
                                        <>
                                            <option value="Pemasukan Lain">Pemasukan Lain</option>
                                            <option value="Modal Tambahan">Modal Tambahan</option>
                                            <option value="Pendapatan Jasa">Pendapatan Jasa</option>
                                        </>
                                    ) : (
                                        <>
                                            <option value="Operasional">Operasional</option>
                                            <option value="Gaji Karyawan">Gaji Karyawan</option>
                                            <option value="Listrik & Air">Listrik & Air</option>
                                            <option value="Sewa Tempat">Sewa Tempat</option>
                                            <option value="Perbaikan & Maintenance">Perbaikan & Maintenance</option>
                                            <option value="Prive">Prive (Tarik Tunai)</option>
                                            <option value="Pengeluaran Lain">Pengeluaran Lain</option>
                                        </>
                                    )}
                                </select>

                                {/* Division Selection */}
                                <label htmlFor="cfDivision" className="sr-only">Divisi (Opsional)</label>
                                <select
                                    id="cfDivision"
                                    name="cfDivision"
                                    className="w-full px-4 py-2 border border-slate-200 rounded-lg outline-none focus:border-blue-500 text-sm"
                                    value={cfDivisionId}
                                    onChange={e => setCfDivisionId(e.target.value)}
                                >
                                    <option value="">-- Pilih Divisi (Opsional) --</option>
                                    {divisions.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                                </select>

                                <label htmlFor="cfDesc" className="sr-only">Keterangan</label>
                                <textarea
                                    id="cfDesc"
                                    name="cfDesc"
                                    placeholder="Keterangan (misal: Beli plastik, Bayar listrik)"
                                    className="w-full px-4 py-2 border border-slate-200 rounded-lg outline-none focus:border-blue-500 text-sm"
                                    rows={3}
                                    value={cfDesc}
                                    onChange={e => setCfDesc(e.target.value)}
                                ></textarea>
                                <div className="grid grid-cols-2 gap-2">
                                    <label htmlFor="cfPaymentMethod" className="sr-only">Metode Pembayaran</label>
                                    <select
                                        id="cfPaymentMethod"
                                        name="cfPaymentMethod"
                                        className="w-full px-4 py-2 border border-slate-200 rounded-lg outline-none focus:border-blue-500 text-sm"
                                        value={cfPaymentMethod}
                                        onChange={e => {
                                            setCfPaymentMethod(e.target.value as PaymentMethod);
                                            setCfBankId('');
                                        }}
                                    >
                                        <option value={PaymentMethod.CASH}>Tunai</option>
                                        <option value={PaymentMethod.TRANSFER}>Transfer</option>
                                    </select>
                                    {cfPaymentMethod === PaymentMethod.TRANSFER && (
                                        <>
                                            <label htmlFor="cfBankId" className="sr-only">Bank</label>
                                            <select
                                                id="cfBankId"
                                                name="cfBankId"
                                                className="w-full px-4 py-2 border border-slate-200 rounded-lg outline-none focus:border-blue-500 text-sm"
                                                value={cfBankId}
                                                onChange={e => setCfBankId(e.target.value)}
                                            >
                                                <option value="">-- Bank --</option>
                                                {banks.sort((a, b) => a.bankName.localeCompare(b.bankName)).map(b => (
                                                    <option key={b.id} value={b.id}>{b.bankName} - {b.accountNumber}</option>
                                                ))}
                                            </select>
                                        </>
                                    )}
                                </div>
                                <button
                                    onClick={initiateAddCashFlow}
                                    className="w-full bg-primary text-white py-2 rounded-lg font-semibold hover:bg-primary/90"
                                >
                                    Simpan Catatan
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* DETAIL MODAL */}
            {
                detailTransaction && createPortal(
                    <div className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-black/40 backdrop-blur-md z-[99999] flex items-center justify-center p-2.5 md:p-4 overflow-hidden">
                        <div className="bg-white rounded-2xl w-full max-w-lg max-h-[92dvh] flex flex-col shadow-xl overflow-hidden">
                            <div className="px-3.5 py-3 md:p-4 border-b border-slate-100 flex justify-between items-center gap-2 bg-slate-50 shrink-0">
                                <h3 className="font-bold text-sm md:text-base text-slate-800 truncate">
                                    Detail Transaksi {detailTransaction.invoiceNumber ? `(${detailTransaction.invoiceNumber})` : `#${detailTransaction.id.substring(0, 8)}`}
                                </h3>
                                <button onClick={() => setDetailTransaction(null)} aria-label="Tutup" className="shrink-0 p-1"><X size={18} className="text-slate-400" /></button>
                            </div>
                            <div className="p-3 md:p-6 flex-1 min-h-0 overflow-y-auto text-xs md:text-sm">
                                {detailTransaction.is_manual_entry && (
                                    <div className="mb-4 p-3.5 bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 rounded-xl text-xs space-y-1.5 text-amber-900 shadow-2xs">
                                        <div className="font-black text-amber-900 flex items-center gap-1.5 text-xs">
                                            <span>⏱️</span> MODUL TRANSAKSI SUSULAN (BACKDATE ENTRY)
                                        </div>
                                        <div className="text-slate-700">
                                            <span className="font-semibold text-slate-900">Alasan:</span> {detailTransaction.manual_entry_reason || '-'}
                                        </div>
                                        <div className="text-slate-600 flex justify-between text-[11px] pt-1.5 border-t border-amber-200/60">
                                            <span>Diinput oleh: <b>{detailTransaction.manual_entry_by || detailTransaction.cashierName || 'Admin'}</b></span>
                                            {detailTransaction.createdAt && (
                                                <span>Waktu input: {formatDate(detailTransaction.createdAt)}</span>
                                            )}
                                        </div>
                                    </div>
                                )}
                                <div className="grid grid-cols-2 gap-2.5 md:gap-4 mb-3 md:mb-6 text-xs md:text-sm">
                                    <div>
                                        <span className="text-slate-500 block text-xs">Waktu Transaksi</span>
                                        <span className="font-medium text-slate-900">
                                            {formatDate(detailTransaction.date)} <span className="text-slate-400 text-xs">({parseWaktuToko(detailTransaction.date).toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE })})</span>
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-slate-500 block text-xs">Kasir</span>
                                        <span className="font-medium text-slate-900">{detailTransaction.cashierName}</span>
                                    </div>
                                    <div>
                                        <span className="text-slate-500 block text-xs">Pelanggan</span>
                                        <span className="font-medium text-slate-900">{detailTransaction.customerName}</span>
                                    </div>
                                    <div>
                                        <span className="text-slate-500 block text-xs">Metode Awal</span>
                                        <span className="font-medium text-slate-900">{detailTransaction.paymentMethod}</span>
                                        {(() => {
                                            if (detailTransaction.bankId) {
                                                const bank = banks.find(b => b.id === detailTransaction.bankId);
                                                if (bank) return <span className="block text-xs text-blue-600">via {bank.bankName} {bank.accountNumber}</span>;
                                            }
                                            if (detailTransaction.bankName) return <span className="block text-xs text-blue-600">via {detailTransaction.bankName}</span>;
                                            return null;
                                        })()}
                                    </div>
                                    <div>
                                        <span className="text-slate-500 block text-xs">Status Retur</span>
                                        <span className={`font-medium ${detailTransaction.isReturned ? 'text-purple-600' : 'text-slate-900'}`}>
                                            {detailTransaction.isReturned ? 'Sudah Ada Retur' : '-'}
                                        </span>
                                    </div>
                                </div>

                                <h4 className="font-bold text-sm text-slate-800 mb-2">Barang Dibeli</h4>
                                <div className="border rounded-lg overflow-hidden mb-3 md:mb-6">
                                    {detailTransaction.items.map((item, i) => (
                                        <div key={i} className="flex justify-between p-3 border-b last:border-0 text-sm">
                                            <div>
                                                <span className="block font-medium text-slate-700">{item.name}</span>
                                                <span className="text-xs text-slate-500">{item.qty} {item.unit || 'Pcs'} x {formatIDR(item.finalPrice)}</span>
                                            </div>
                                            <span className="font-medium text-slate-800">{formatIDR(item.finalPrice * item.qty)}</span>
                                        </div>
                                    ))}
                                    {(detailTransaction.discountAmount && detailTransaction.discountAmount > 0) && (
                                        <div className="bg-slate-50 p-3 flex justify-between text-red-600 border-b border-slate-200">
                                            <span>Diskon</span>
                                            <span>-{formatIDR(detailTransaction.discountAmount)}</span>
                                        </div>
                                    )}
                                    <div className="bg-slate-50 p-3 flex justify-between font-bold text-slate-900">
                                        <span>Total</span>
                                        <span>{formatIDR(detailTransaction.totalAmount)}</span>
                                    </div>
                                </div>

                                {/* Return History (If this is a Sale) */}
                                {transactions.filter(t => t.type === TransactionType.RETURN && t.originalTransactionId === detailTransaction.id).length > 0 && (
                                    <div className="mb-3 md:mb-6">
                                        <h4 className="font-bold text-sm text-slate-800 mb-2">Riwayat Retur</h4>
                                        <div className="bg-orange-50 rounded-lg p-3 space-y-2 text-sm border border-orange-100">
                                            {transactions
                                                .filter(t => t.type === TransactionType.RETURN && t.originalTransactionId === detailTransaction.id)
                                                .map((ret, i) => (
                                                    <div key={i} className="flex justify-between border-b border-orange-200 last:border-0 pb-2">
                                                        <div>
                                                            <div className="flex gap-1 text-xs text-slate-500">
                                                                <span>{parseWaktuToko(ret.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE })}</span>
                                                                <span className="font-mono bg-slate-200 px-1 rounded text-[10px]">{parseWaktuToko(ret.date).toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE })}</span>
                                                            </div>
                                                            <span className="text-slate-700 block font-medium">Retur #{ret.id.substring(0, 6)}</span>
                                                            <div className="text-xs text-slate-500 mt-1">
                                                                {ret.items.map((item, idx) => (
                                                                    <div key={idx}>- {item.name} ({item.qty}x)</div>
                                                                ))}
                                                            </div>
                                                            {ret.returnNote && (
                                                                <div className="text-xs text-slate-600 mt-1 italic bg-white/50 p-1 rounded border border-orange-200">
                                                                    Catatan: {ret.returnNote}
                                                                </div>
                                                            )}
                                                        </div>
                                                        <span className="font-medium text-red-600">{formatIDR(ret.totalAmount)}</span>
                                                    </div>
                                                ))}
                                        </div>
                                    </div>
                                )}

                                {/* Original Transaction Info (If this is a Return) */}
                                {detailTransaction.type === TransactionType.RETURN && detailTransaction.originalTransactionId && (
                                    <div className="mb-3 md:mb-6">
                                        <h4 className="font-bold text-sm text-slate-800 mb-2">Info Transaksi Induk</h4>
                                        <div className="bg-blue-50 rounded-lg p-3 text-sm border border-blue-100">
                                            {(() => {
                                                const originalTx = transactions.find(t => t.id === detailTransaction.originalTransactionId);
                                                if (originalTx) {
                                                    return (
                                                        <div className="flex justify-between items-center cursor-pointer hover:bg-blue-100 p-2 rounded transition-colors" onClick={() => setDetailTransaction(originalTx)}>
                                                            <div>
                                                                <div className="flex gap-1 text-xs text-slate-500">
                                                                    <span>{parseWaktuToko(originalTx.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE })}</span>
                                                                </div>
                                                                <span className="text-slate-700 font-bold block">#{originalTx.id.substring(0, 8)}</span>
                                                                <span className="text-xs text-slate-600">Total: {formatIDR(originalTx.totalAmount)}</span>
                                                            </div>
                                                            <div className="text-right">
                                                                <span className="text-xs bg-white border border-blue-200 px-2 py-1 rounded text-blue-600 flex items-center gap-1">
                                                                    <Eye size={10} /> Lihat
                                                                </span>
                                                            </div>
                                                        </div>
                                                    );
                                                }
                                                return <span className="text-slate-500 italic">Transaksi induk tidak ditemukan</span>;
                                            })()}
                                        </div>
                                    </div>
                                )}

                                {/* Payment History */}
                                <h4 className="font-bold text-sm text-slate-800 mb-2">Riwayat Pembayaran</h4>
                                <div className="bg-slate-50 rounded-lg p-3 space-y-2 text-sm">
                                    {detailTransaction.paymentHistory?.map((ph, i) => (
                                        <div key={i} className="flex justify-between border-b border-slate-200 last:border-0 pb-1">
                                            <div>
                                                <div className="flex gap-1 text-xs text-slate-500">
                                                    <span>{parseWaktuToko(ph.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE })}</span>
                                                    <span className="font-mono bg-slate-200 px-1 rounded text-[10px]">{parseWaktuToko(ph.date).toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE })}</span>
                                                </div>
                                                <span className="text-slate-700 block">{ph.note || 'Pembayaran'} ({ph.method})</span>
                                                {(() => {
                                                    if (ph.bankId) {
                                                        const bank = banks.find(b => b.id === ph.bankId);
                                                        if (bank) return <span className="text-[10px] text-blue-600 italic">via {bank.bankName} {bank.accountNumber}</span>;
                                                    }
                                                    if (ph.bankName) return <span className="text-[10px] text-blue-600 italic">via {ph.bankName}</span>;
                                                    return null;
                                                })()}
                                            </div>
                                            <span className="font-medium text-green-600">{formatIDR(ph.amount)}</span>
                                        </div>
                                    ))}
                                    {!detailTransaction.paymentHistory && (
                                        <div className="flex justify-between">
                                            <span>Pembayaran Awal</span>
                                            <span>{formatIDR(detailTransaction.amountPaid)}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between pt-2 font-bold border-t border-slate-200">
                                        <span>Total Dibayar</span>
                                        <span>{formatIDR(detailTransaction.amountPaid)}</span>
                                    </div>
                                    {(() => {
                                        const remaining = detailTransaction.totalAmount - detailTransaction.amountPaid;
                                        if (remaining > 0) {
                                            // Ada piutang / belum lunas
                                            return (
                                                <div className="flex justify-between text-red-600 font-bold">
                                                    <span>Sisa Tagihan</span>
                                                    <span>{formatIDR(remaining)}</span>
                                                </div>
                                            );
                                        } else if (remaining < 0) {
                                            // Ada kembalian (customer bayar lebih)
                                            return (
                                                <div className="flex justify-between text-green-600 font-bold">
                                                    <span>Kembalian</span>
                                                    <span>{formatIDR(Math.abs(remaining))}</span>
                                                </div>
                                            );
                                        }
                                        // remaining === 0, lunas pas
                                        return null;
                                    })()}
                                </div>
                            </div>
                            <div className="p-3 md:p-4 border-t border-slate-100 bg-slate-50 flex justify-between items-center gap-2 shrink-0">
                                {/* Tombol ini dulu hanya untuk OWNER/SUPERADMIN, padahal
                                    tombol Hapus di daftar transaksi di belakangnya selalu
                                    terlihat oleh semua peran. Jadi layar yang sama memberi
                                    dua jawaban berbeda atas pertanyaan yang sama. Kini
                                    keduanya sama, dan servernya pun mengizinkan. */}
                                <button
                                    onClick={() => handleDeleteTransaction(detailTransaction.id)}
                                    className="text-red-500 p-2 rounded-lg hover:bg-red-50 transition-colors shrink-0"
                                    title="Hapus Transaksi"
                                >
                                    <Trash2 size={18} className="md:size-5" />
                                </button>
                                <div className="flex justify-end gap-1.5 md:gap-2 ml-auto flex-wrap">
                                    {detailTransaction.type !== TransactionType.RETURN && (
                                        <button
                                            onClick={() => setTambahPesananTx(detailTransaction)}
                                            className="bg-indigo-50 border border-indigo-300 text-indigo-700 px-2.5 py-1.5 md:px-4 md:py-2 rounded-lg text-xs md:text-sm font-bold hover:bg-indigo-100 flex items-center gap-1.5 md:gap-2"
                                            title="Reopen transaksi untuk menambah pesanan barang baru"
                                        >
                                            <RefreshCw size={14} className="md:size-4" /> Tambah Pesanan
                                        </button>
                                    )}
                                    {detailTransaction.type !== TransactionType.RETURN && (
                                        <button
                                            onClick={() => openReturnTxModal(detailTransaction)}
                                            className="bg-orange-50 border border-orange-300 text-orange-700 px-2.5 py-1.5 md:px-4 md:py-2 rounded-lg text-xs md:text-sm font-bold hover:bg-orange-100 flex items-center gap-1.5 md:gap-2"
                                        >
                                            <RotateCcw size={14} className="md:size-4" /> Retur
                                        </button>
                                    )}
                                    <button onClick={() => printBluetoothInvoice(detailTransaction)} className="bg-green-50 border border-green-200 text-green-700 px-2.5 py-1.5 md:px-4 md:py-2 rounded-lg text-xs md:text-sm font-bold flex items-center gap-1.5 md:gap-2 hover:bg-green-100">
                                        <Bluetooth size={14} className="md:size-4" /> Struk BT
                                    </button>
                                    <button onClick={() => setDetailTransaction(null)} className="bg-primary text-white px-3 py-1.5 md:px-4 md:py-2 rounded-lg text-xs md:text-sm font-bold hover:bg-primary/90">Tutup</button>
                                </div>
                            </div>
                        </div>
                    </div>,
                    document.body
                )
            }

            <ConfirmationModal
                isOpen={confirmation.isOpen}
                onClose={() => setConfirmation(prev => ({ ...prev, isOpen: false }))}
                onConfirm={confirmation.onConfirm}
                title={confirmation.title}
                message={confirmation.message}
                confirmLabel={confirmation.confirmLabel}
                cancelLabel={confirmation.cancelLabel}
                type={confirmation.type}
            />

            {/* PURCHASE DETAIL MODAL */}
            {
                detailPurchase && createPortal(
                    <div className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-black/40 backdrop-blur-md z-[99999] flex items-center justify-center p-4 overflow-y-auto">
                        <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
                            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                                <h3 className="font-bold text-slate-800">
                                    Detail Pembelian {detailPurchase.invoiceNumber ? `(${detailPurchase.invoiceNumber})` : `#${detailPurchase.id.substring(0, 8)}`}
                                </h3>
                                <button onClick={() => setDetailPurchase(null)}><X size={20} className="text-slate-400" /></button>
                            </div>
                            <div className="p-3 md:p-6 max-h-[70vh] overflow-y-auto">
                                <div className="grid grid-cols-2 gap-2.5 md:gap-4 mb-3 md:mb-6 text-xs md:text-sm">
                                    <div>
                                        <span className="text-slate-500 block text-xs">Waktu Pembelian</span>
                                        <span className="font-medium text-slate-900">
                                            {formatDate(detailPurchase.date)}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-slate-500 block text-xs">Kasir</span>
                                        <span className="font-medium text-slate-900">{detailPurchase.userName || '-'}</span>
                                    </div>
                                    <div>
                                        <span className="text-slate-500 block text-xs">Supplier</span>
                                        <span className="font-medium text-slate-900">{detailPurchase.supplierName}</span>
                                    </div>
                                    <div>
                                        <span className="text-slate-500 block text-xs">Metode Awal</span>
                                        <span className="font-medium text-slate-900">{detailPurchase.paymentMethod}</span>
                                        {(() => {
                                            if (detailPurchase.bankId) {
                                                const bank = banks.find(b => b.id === detailPurchase.bankId);
                                                if (bank) return <span className="block text-xs text-blue-600">via {bank.bankName} {bank.accountNumber}</span>;
                                            }
                                            if (detailPurchase.bankName) return <span className="block text-xs text-blue-600">via {detailPurchase.bankName}</span>;
                                            return null;
                                        })()}
                                    </div>
                                    <div>
                                        <span className="text-slate-500 block text-xs">Status</span>
                                        <span className={`font-bold ${detailPurchase.paymentStatus === 'LUNAS' ? 'text-green-600' : 'text-red-600'}`}>
                                            {detailPurchase.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : detailPurchase.paymentStatus}
                                        </span>
                                    </div>
                                </div>

                                <h4 className="font-bold text-sm text-slate-800 mb-2">Keterangan Barang</h4>
                                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg mb-3 md:mb-6 text-sm text-slate-700">
                                    {detailPurchase.description}
                                </div>

                                {detailPurchase.items && detailPurchase.items.length > 0 ? (
                                    <div className="mb-3 md:mb-6">
                                        <h4 className="font-bold text-sm text-slate-800 mb-2">Rincian Barang Stok</h4>
                                        <div className="border rounded-lg overflow-hidden">
                                            {detailPurchase.items.map((item, i) => (
                                                <div key={i} className="flex justify-between p-3 border-b last:border-0 text-sm">
                                                    <div>
                                                        <span className="block font-medium text-slate-700">{item.name}</span>
                                                        <span className="text-xs text-slate-500">{item.qty} {item.unit || 'Pcs'} x {formatIDR(item.finalPrice)}</span>
                                                    </div>
                                                    <span className="font-medium text-slate-800">{formatIDR(item.finalPrice * item.qty)}</span>
                                                </div>
                                            ))}
                                            <div className="bg-slate-50 p-3 flex justify-between font-bold text-slate-900">
                                                <span>Total</span>
                                                <span>{formatIDR(detailPurchase.totalAmount)}</span>
                                            </div>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex justify-between font-bold text-slate-900 mb-3 md:mb-6 border-b border-slate-200 pb-2">
                                        <span>Total Pembelian</span>
                                        <span>{formatIDR(detailPurchase.totalAmount)}</span>
                                    </div>
                                )}

                                {/* Return History (If this is a Purchase) */}
                                {purchases.filter(p => p.type === 'RETURN' && (
                                    p.originalPurchaseId === detailPurchase.id ||
                                    p.description.includes(detailPurchase.id) ||
                                    p.description.includes(detailPurchase.id.substring(0, 6))
                                )).length > 0 && (
                                        <div className="mt-3 md:mt-6">
                                            <h4 className="font-bold text-sm text-slate-800 mb-2">Riwayat Retur ke Supplier</h4>
                                            <div className="bg-orange-50 rounded-lg p-3 space-y-2 text-sm border border-orange-100">
                                                {purchases
                                                    .filter(p => p.type === 'RETURN' && (
                                                        p.originalPurchaseId === detailPurchase.id ||
                                                        p.description.includes(detailPurchase.id) ||
                                                        p.description.includes(detailPurchase.id.substring(0, 6))
                                                    ))
                                                    .map((ret, i) => (
                                                        <div key={i} className="flex justify-between border-b border-orange-200 last:border-0 pb-2">
                                                            <div>
                                                                <div className="flex gap-1 text-xs text-slate-500">
                                                                    <span>{parseWaktuToko(ret.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE })}</span>
                                                                    <span className="font-mono bg-slate-200 px-1 rounded text-[10px]">{parseWaktuToko(ret.date).toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE })}</span>
                                                                </div>
                                                                <span className="text-slate-700 block font-medium">Retur #{ret.id.substring(0, 6)}</span>
                                                                <div className="text-xs text-slate-500 mt-1 italic">
                                                                    {ret.description}
                                                                </div>
                                                                {ret.returnNote && (
                                                                    <div className="text-xs text-slate-600 mt-1 italic bg-white/50 p-1 rounded border border-orange-200">
                                                                        Catatan: {ret.returnNote}
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <span className="font-medium text-red-600">{formatIDR(ret.totalAmount)}</span>
                                                        </div>
                                                    ))}
                                            </div>
                                        </div>
                                    )}

                                {/* Original Purchase Info (If this is a Return) */}
                                {detailPurchase.type === 'RETURN' && (
                                    <div className="mt-3 md:mt-6">
                                        <h4 className="font-bold text-sm text-slate-800 mb-2">Info Pembelian Induk</h4>
                                        <div className="bg-blue-50 rounded-lg p-3 text-sm border border-blue-100">
                                            {(() => {
                                                let originalTx = null;

                                                // 1. Try to find by originalPurchaseId (Best)
                                                if (detailPurchase.originalPurchaseId) {
                                                    originalTx = purchases.find(p => p.id === detailPurchase.originalPurchaseId);
                                                }

                                                // 2. Fallback: Extract from description (Legacy)
                                                if (!originalTx) {
                                                    const originalIdMatch = detailPurchase.description.match(/#([a-zA-Z0-9-]+)/);
                                                    const originalId = originalIdMatch ? originalIdMatch[1] : null;
                                                    if (originalId) {
                                                        originalTx = purchases.find(p => p.id === originalId || p.id.startsWith(originalId));
                                                    }
                                                }

                                                if (originalTx) {
                                                    return (
                                                        <div className="flex justify-between items-center cursor-pointer hover:bg-blue-100 p-2 rounded transition-colors" onClick={() => setDetailPurchase(originalTx)}>
                                                            <div>
                                                                <div className="flex gap-1 text-xs text-slate-500">
                                                                    <span>{parseWaktuToko(originalTx.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE })}</span>
                                                                </div>
                                                                <span className="text-slate-700 font-bold block">#{originalTx.id.substring(0, 8)}</span>
                                                                <span className="text-xs text-slate-600">Total: {formatIDR(originalTx.totalAmount)}</span>
                                                            </div>
                                                            <div className="text-right">
                                                                <span className="text-xs bg-white border border-blue-200 px-2 py-1 rounded text-blue-600 flex items-center gap-1">
                                                                    <Eye size={10} /> Lihat
                                                                </span>
                                                            </div>
                                                        </div>
                                                    );
                                                }
                                                return <span className="text-slate-500 italic">Info pembelian induk tidak ditemukan di deskripsi.</span>;
                                            })()}
                                        </div>
                                    </div>
                                )}

                                {/* Payment History */}
                                <h4 className="font-bold text-sm text-slate-800 mb-2 mt-3 md:mt-6">Riwayat Pembayaran</h4>
                                <div className="bg-slate-50 rounded-lg p-3 space-y-2 text-sm">
                                    {detailPurchase.paymentHistory?.map((ph, i) => (
                                        <div key={i} className="flex justify-between border-b border-slate-200 last:border-0 pb-1">
                                            <div>
                                                <div className="flex gap-1 text-xs text-slate-500">
                                                    <span>{parseWaktuToko(ph.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE })}</span>
                                                </div>
                                                <span className="text-slate-700 block">{ph.note || 'Pembayaran'} ({ph.method})</span>
                                                {(() => {
                                                    if (ph.bankId) {
                                                        const bank = banks.find(b => b.id === ph.bankId);
                                                        if (bank) return <span className="text-[10px] text-blue-600 italic">via {bank.bankName} {bank.accountNumber}</span>;
                                                    }
                                                    if (ph.bankName) return <span className="text-[10px] text-blue-600 italic">via {ph.bankName}</span>;
                                                    return null;
                                                })()}
                                            </div>
                                            <span className="font-medium text-green-600">{formatIDR(ph.amount)}</span>
                                        </div>
                                    ))}
                                    {!detailPurchase.paymentHistory && (
                                        <div className="flex justify-between">
                                            <span>Pembayaran Awal</span>
                                            <span>{formatIDR(detailPurchase.amountPaid)}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between pt-2 font-bold border-t border-slate-200">
                                        <span>Total Dibayar</span>
                                        <span>{formatIDR(detailPurchase.amountPaid)}</span>
                                    </div>
                                    <div className="flex justify-between text-red-600 font-bold">
                                        <span>Sisa Utang</span>
                                        <span>{formatIDR(detailPurchase.totalAmount - detailPurchase.amountPaid)}</span>
                                    </div>
                                </div>
                            </div>
                            <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-between items-center">
                                {(currentUser?.role === UserRole.OWNER || currentUser?.role === UserRole.SUPERADMIN) && (
                                    <button
                                        onClick={async () => {
                                            if (confirm('PERINGATAN: Menghapus pembelian ini akan membatalkan perubahan stok dan menghapus arus kas terkait. Tindakan ini tidak dapat dibatalkan. Lanjutkan?')) {
                                                try {
                                                    await StorageService.deletePurchase(detailPurchase.id);
                                                    setDetailPurchase(null);
                                                    alert('Pembelian berhasil dihapus.');
                                                } catch (e) {
                                                    alert('Gagal menghapus pembelian.');
                                                    console.error(e);
                                                }
                                            }
                                        }}
                                        className="text-red-500 p-2 rounded-lg hover:bg-red-50 transition-colors"
                                        title="Hapus Pembelian (Admin Only)"
                                    >
                                        <Trash2 size={20} />
                                    </button>
                                )}
                                <div className="flex justify-end gap-2 ml-auto">
                                    {detailPurchase.type !== PurchaseType.RETURN && (
                                        <button
                                            onClick={() => openReturnPurchaseModal(detailPurchase)}
                                            className="bg-orange-50 border border-orange-300 text-orange-700 px-4 py-2 rounded-lg text-sm font-bold hover:bg-orange-100 flex items-center gap-2"
                                        >
                                            <RotateCcw size={16} /> Retur
                                        </button>
                                    )}
                                    <button onClick={() => printPurchaseDetail(detailPurchase)} className="bg-white border border-slate-300 text-slate-700 px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 hover:bg-slate-50">
                                        <Printer size={16} /> Cetak Detail
                                    </button>
                                    <button onClick={() => setDetailPurchase(null)} className="bg-primary text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-primary/90">Tutup</button>
                                </div>
                            </div>
                        </div>
                    </div>,
                    document.body
                )
            }

            {/* PURCHASE MODAL */}
            {
                isPurchaseModalOpen && createPortal(
                    <div className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-black/40 backdrop-blur-sm z-[99999] flex items-center justify-center p-4 overflow-y-auto">
                        <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
                            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                                <h3 className="font-bold text-slate-800">Catat Pembelian Stok</h3>
                                <button onClick={() => setIsPurchaseModalOpen(false)}><X size={20} className="text-slate-400" /></button>
                            </div>
                            <div className="p-3 md:p-6 max-h-[70vh] overflow-y-auto">
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-sm font-medium text-slate-700 mb-1">Supplier</label>
                                        <select
                                            id="purchaseSupplier"
                                            name="purchaseSupplier"
                                            className="w-full border border-slate-300 p-2 rounded-lg bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                                            value={purchaseForm.supplierId}
                                            onChange={e => setPurchaseForm({ ...purchaseForm, supplierId: e.target.value })}
                                        >
                                            <option value="">-- Pilih Supplier --</option>
                                            {suppliers.sort((a, b) => a.name.localeCompare(b.name)).map(s => (
                                                <option key={s.id} value={s.id}>{s.name}</option>
                                            ))}
                                        </select>
                                    </div>

                                    {/* Mode Selection */}
                                    <div className="flex gap-2 p-1 bg-slate-100 rounded-lg">
                                        <button
                                            onClick={() => setPurchaseMode('items')}
                                            className={`flex-1 py-1.5 rounded-md text-sm font-medium transition-all ${purchaseMode === 'items' ? 'bg-white shadow text-blue-600' : 'text-slate-500'}`}
                                        >
                                            Pilih Barang
                                        </button>
                                        <button
                                            onClick={() => setPurchaseMode('manual')}
                                            className={`flex-1 py-1.5 rounded-md text-sm font-medium transition-all ${purchaseMode === 'manual' ? 'bg-white shadow text-blue-600' : 'text-slate-500'}`}
                                        >
                                            Input Manual
                                        </button>
                                    </div>

                                    {purchaseMode === 'items' ? (
                                        <>
                                            {/* Product Search */}
                                            <div className="relative">
                                                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                                <label htmlFor="purchaseProductSearch" className="sr-only">Cari Barang</label>
                                                <input
                                                    id="purchaseProductSearch"
                                                    name="purchaseProductSearch"
                                                    type="text"
                                                    placeholder="Cari barang untuk dibeli..."
                                                    className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
                                                    value={purchaseProductSearch}
                                                    onChange={e => setPurchaseProductSearch(e.target.value)}
                                                />
                                                {purchaseProductSearch && (
                                                    <div className="absolute z-10 w-full bg-white border border-slate-200 rounded-lg shadow-lg mt-1 max-h-40 overflow-y-auto">
                                                        {products.filter(p => p.name.toLowerCase().includes(purchaseProductSearch.toLowerCase())).map(p => (
                                                            <div
                                                                key={p.id}
                                                                className="p-2 hover:bg-slate-50 cursor-pointer text-sm flex justify-between"
                                                                onClick={() => {
                                                                    if (!purchaseItems.find(i => i.id === p.id)) {
                                                                        setPurchaseItems([...purchaseItems, { id: p.id, qty: 1, price: p.hpp, name: p.name }]);
                                                                    }
                                                                    setPurchaseProductSearch('');
                                                                }}
                                                            >
                                                                <span>{p.name}</span>
                                                                <div className="text-right">
                                                                    <span className="text-slate-500 text-xs block">Stok: {p.stock}</span>
                                                                    <span className="text-slate-700 font-medium text-xs">HPP: {formatIDR(p.hpp)}</span>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Selected Items List */}
                                            <div className="space-y-3">
                                                {purchaseItems.map((item, idx) => (
                                                    <div key={item.id} className="p-3 border border-slate-200 rounded-lg">
                                                        <div className="flex justify-between items-start mb-2">
                                                            <div className="font-medium text-slate-800 text-sm">{item.name}</div>
                                                            <button onClick={() => setPurchaseItems(purchaseItems.filter((_, i) => i !== idx))} className="text-red-500"><X size={16} /></button>
                                                        </div>
                                                        <div className="flex items-center gap-2 text-sm">
                                                            <div className="flex items-center border border-slate-300 rounded overflow-hidden">
                                                                <button
                                                                    onClick={() => {
                                                                        const newItems = [...purchaseItems];
                                                                        if (newItems[idx].qty > 1) newItems[idx].qty--;
                                                                        setPurchaseItems(newItems);
                                                                    }}
                                                                    className="px-2 py-1 bg-slate-50 hover:bg-slate-100 border-r border-slate-300"
                                                                >-</button>
                                                                <input
                                                                    id={`purchaseItemQty-${idx}`}
                                                                    name={`purchaseItemQty-${idx}`}
                                                                    type="text"
                                                                    aria-label="Jumlah Item"
                                                                    className="w-12 text-center outline-none"
                                                                    value={item.qty}
                                                                    onChange={(e) => {
                                                                        const val = parseInt(e.target.value) || 0;
                                                                        const newItems = [...purchaseItems];
                                                                        newItems[idx].qty = val;
                                                                        setPurchaseItems(newItems);
                                                                    }}
                                                                />
                                                                <button
                                                                    onClick={() => {
                                                                        const newItems = [...purchaseItems];
                                                                        newItems[idx].qty++;
                                                                        setPurchaseItems(newItems);
                                                                    }}
                                                                    className="px-2 py-1 bg-slate-50 hover:bg-slate-100 border-l border-slate-300"
                                                                >+</button>
                                                            </div>
                                                            <span className="text-slate-400">x</span>
                                                            <input
                                                                id={`purchaseItemPrice-${idx}`}
                                                                name={`purchaseItemPrice-${idx}`}
                                                                type="text"
                                                                aria-label="Harga Beli per Satuan"
                                                                className="flex-1 border border-slate-300 rounded px-2 py-1 outline-none focus:border-blue-500"
                                                                placeholder="Harga Beli (HPP)"
                                                                value={item.price}
                                                                onChange={(e) => {
                                                                    const val = parseFloat(e.target.value) || 0; // Allow typing
                                                                    const newItems = [...purchaseItems];
                                                                    newItems[idx].price = val;
                                                                    setPurchaseItems(newItems);
                                                                }}
                                                            />
                                                        </div>
                                                        <div className="text-right text-xs font-bold text-slate-700 mt-1">
                                                            Subtotal: {formatIDR(item.qty * item.price)}
                                                        </div>
                                                    </div>
                                                ))}
                                                {purchaseItems.length === 0 && (
                                                    <div className="text-center text-slate-400 py-4 text-sm bg-slate-50 rounded-lg border border-dashed border-slate-300">
                                                        Belum ada barang dipilih.
                                                    </div>
                                                )}
                                            </div>

                                            <div className="mt-4">
                                                <label className="block text-sm font-medium text-slate-700 mb-1">Catatan / Keterangan</label>
                                                <input
                                                    id="purchaseDescriptionItems"
                                                    name="purchaseDescriptionItems"
                                                    type="text"
                                                    className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                                    placeholder="Contoh: Stok tambahan, kiriman pagi..."
                                                    value={purchaseForm.description}
                                                    onChange={e => setPurchaseForm({ ...purchaseForm, description: e.target.value })}
                                                />
                                            </div>

                                            <div className="flex justify-between items-center p-3 bg-blue-50 rounded-lg">
                                                <span className="font-bold text-blue-800">Total Belanja</span>
                                                <span className="font-bold text-blue-800 text-lg">
                                                    {formatIDR(purchaseItems.reduce((sum, i) => sum + (i.qty * i.price), 0))}
                                                </span>
                                            </div>
                                        </>
                                    ) : (
                                        <>
                                            <div>
                                                <label className="block text-sm font-medium text-slate-700 mb-1">Keterangan Barang</label>
                                                <input
                                                    id="purchaseDescriptionManual"
                                                    name="purchaseDescriptionManual"
                                                    type="text"
                                                    className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                                    placeholder="Misal: 10 Bal Keripik Singkong"
                                                    value={purchaseForm.description}
                                                    onChange={e => setPurchaseForm({ ...purchaseForm, description: e.target.value })}
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-sm font-medium text-slate-700 mb-1">Total Belanja (Rp)</label>
                                                <InputNominal
                                                    id="purchaseAmountManual"
                                                    name="purchaseAmountManual"
                                                    className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                                    value={purchaseForm.amount}
                                                    onChange={d => setPurchaseForm({ ...purchaseForm, amount: d })}
                                                />
                                            </div>
                                        </>
                                    )}

                                    <div className="border-t border-slate-200 pt-4 mt-4">
                                        <label className="block text-sm font-medium text-slate-700 mb-1">Dibayar (Rp)</label>
                                        <InputNominal
                                            id="purchasePaid"
                                            name="purchasePaid"
                                            className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                            placeholder="0 jika tempo"
                                            value={purchaseForm.paid}
                                            onChange={val => {
                                                const numVal = parseFloat(val) || 0;

                                                let total = 0;
                                                if (purchaseMode === 'items') {
                                                    total = purchaseItems.reduce((sum, i) => sum + (i.qty * i.price), 0);
                                                } else {
                                                    total = parseFloat(purchaseForm.amount.replace(/[^0-9]/g, '')) || 0;
                                                }

                                                if (numVal > total) {
                                                    alert(`Nominal dibayar tidak boleh melebihi Total Belanja (${formatIDR(total)})`);
                                                    return;
                                                }
                                                setPurchaseForm({ ...purchaseForm, paid: val });
                                            }}
                                        />
                                        <p className="text-xs text-slate-500 mt-1">Sisa akan dicatat sebagai utang supplier.</p>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-slate-700 mb-1">Metode Pembayaran</label>
                                        <select
                                            id="purchasePaymentMethod"
                                            name="purchasePaymentMethod"
                                            className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                            value={purchaseForm.paymentMethod}
                                            onChange={e => setPurchaseForm({ ...purchaseForm, paymentMethod: e.target.value as PaymentMethod, bankId: '' })}
                                        >
                                            <option value={PaymentMethod.CASH}>Tunai</option>
                                            <option value={PaymentMethod.TRANSFER}>Transfer</option>
                                        </select>
                                    </div>
                                    {purchaseForm.paymentMethod === PaymentMethod.TRANSFER && (
                                        <div>
                                            <label className="block text-sm font-medium text-slate-700 mb-1">Rekening Sumber</label>
                                            <select
                                                id="purchaseBankId"
                                                name="purchaseBankId"
                                                className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                                value={purchaseForm.bankId}
                                                onChange={e => setPurchaseForm({ ...purchaseForm, bankId: e.target.value })}
                                            >
                                                <option value="">-- Pilih Rekening --</option>
                                                {banks.sort((a, b) => a.bankName.localeCompare(b.bankName)).map(b => (
                                                    <option key={b.id} value={b.id}>{b.bankName} - {b.accountNumber}</option>
                                                ))}
                                            </select>
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-end gap-2">
                                <button onClick={() => setIsPurchaseModalOpen(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium">Batal</button>
                                <button onClick={handlePurchaseSubmit} className="bg-primary text-white px-4 py-2 rounded-lg font-bold hover:bg-primary/90 shadow-lg">
                                    Simpan
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body
                )
            }

            {/* RETURN TRANSACTION MODAL */}
            {
                isReturnTxModalOpen && createPortal(
                    <div className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-black/40 backdrop-blur-md z-[99999] flex items-center justify-center p-4 overflow-y-auto">
                        <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
                            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                                <h3 className="font-bold text-slate-800">Retur Penjualan</h3>
                                <button onClick={() => setIsReturnTxModalOpen(false)}><X size={20} className="text-slate-400" /></button>
                            </div>
                            <div className="p-3 md:p-6 max-h-[70vh] overflow-y-auto">
                                <p className="text-sm text-slate-600 mb-4">Pilih barang dan jumlah yang ingin diretur dari transaksi ini.</p>
                                <div className="space-y-3">
                                    {returnTxItems.map((item, idx) => (
                                        <div key={item.id} className="flex items-center justify-between p-3 border border-slate-200 rounded-lg">
                                            <div className="flex-1">
                                                <div className="font-medium text-slate-800">{item.name}</div>
                                                <div className="text-xs text-slate-500">Maks: {item.maxQty} | Harga: {formatIDR(item.price)}</div>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <button
                                                    onClick={() => {
                                                        const newItems = [...returnTxItems];
                                                        if (newItems[idx].qty > 0) newItems[idx].qty--;
                                                        setReturnTxItems(newItems);
                                                    }}
                                                    className="w-8 h-8 flex items-center justify-center bg-slate-100 rounded-full hover:bg-slate-200"
                                                >-</button>
                                                <span className="w-8 text-center font-bold">{item.qty}</span>
                                                <button
                                                    onClick={() => {
                                                        const newItems = [...returnTxItems];
                                                        if (newItems[idx].qty < item.maxQty) newItems[idx].qty++;
                                                        setReturnTxItems(newItems);
                                                    }}
                                                    className="w-8 h-8 flex items-center justify-center bg-slate-100 rounded-full hover:bg-slate-200"
                                                >+</button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <div className="mt-4">
                                    <label htmlFor="returnTxNote" className="block text-sm font-medium text-slate-700 mb-1">Catatan Retur (Kondisi Fisik, Alasan, dll)</label>
                                    <textarea
                                        id="returnTxNote"
                                        name="returnTxNote"
                                        className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                                        rows={2}
                                        placeholder="Contoh: Barang rusak, kemasan penyok..."
                                        value={returnTxNote}
                                        onChange={e => setReturnTxNote(e.target.value)}
                                    />
                                </div>
                                {/* Payment Method Selection */}
                                <div className="mt-3 md:mt-6 pt-4 border-t border-slate-100">
                                    <label className="block text-sm font-medium text-slate-700 mb-2">Metode Pengembalian Dana</label>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label htmlFor="returnTxMethod" className="sr-only">Metode Pengembalian Dana</label>
                                            <select
                                                id="returnTxMethod"
                                                name="returnTxMethod"
                                                className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                                                value={returnTxMethod}
                                                onChange={e => {
                                                    setReturnTxMethod(e.target.value as PaymentMethod);
                                                    setReturnTxBankId('');
                                                }}
                                            >
                                                <option value={PaymentMethod.CASH}>Tunai</option>
                                                <option value={PaymentMethod.TRANSFER}>Transfer</option>
                                            </select>
                                        </div>
                                        {returnTxMethod === PaymentMethod.TRANSFER && (
                                            <div>
                                                <label htmlFor="returnTxBankId" className="sr-only">Bank</label>
                                                <select
                                                    id="returnTxBankId"
                                                    name="returnTxBankId"
                                                    className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                                                    value={returnTxBankId}
                                                    onChange={e => setReturnTxBankId(e.target.value)}
                                                >
                                                    <option value="">-- Pilih Bank --</option>
                                                    {banks.sort((a, b) => a.bankName.localeCompare(b.bankName)).map(b => (
                                                        <option key={b.id} value={b.id}>{b.bankName} - {b.accountNumber}</option>
                                                    ))}
                                                </select>
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <div className="mt-3 md:mt-6 p-4 bg-red-50 rounded-xl flex justify-between items-center">
                                    <span className="text-red-800 font-medium">Total Refund</span>
                                    <span className="text-red-800 font-bold text-xl">
                                        {formatIDR(returnTxItems.reduce((sum, i) => sum + (i.qty * i.price), 0))}
                                    </span>
                                </div>
                            </div>
                            <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-end gap-2">
                                <button onClick={() => setIsReturnTxModalOpen(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium">Batal</button>
                                <button onClick={submitReturnTx} className="bg-red-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-red-700 shadow-lg shadow-red-200">
                                    Proses Retur
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body
                )
            }

            {/* RETURN PURCHASE MODAL */}
            {
                isReturnPurchaseModalOpen && createPortal(
                    <div className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-black/40 backdrop-blur-md z-[99999] flex items-center justify-center p-4 overflow-y-auto">
                        <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
                            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                                <h3 className="font-bold text-slate-800">Retur Pembelian (Ke Supplier)</h3>
                                <button onClick={() => setIsReturnPurchaseModalOpen(false)}><X size={20} className="text-slate-400" /></button>
                            </div>
                            <div className="p-3 md:p-6 max-h-[70vh] overflow-y-auto">
                                <p className="text-sm text-slate-600 mb-4">Proses pengembalian barang atau dana dari supplier <b>{detailPurchase?.supplierName}</b>.</p>

                                {/* Mode Selection */}
                                <div className="flex gap-2 p-1 bg-slate-100 rounded-lg mb-3 md:mb-6">
                                    <button
                                        onClick={() => setReturnPurchaseMode('items')}
                                        className={`flex-1 py-1.5 rounded-md text-sm font-medium transition-all ${returnPurchaseMode === 'items' ? 'bg-white shadow text-blue-600' : 'text-slate-500'}`}
                                    >
                                        Pilih Barang
                                    </button>
                                    <button
                                        onClick={() => setReturnPurchaseMode('manual')}
                                        className={`flex-1 py-1.5 rounded-md text-sm font-medium transition-all ${returnPurchaseMode === 'manual' ? 'bg-white shadow text-blue-600' : 'text-slate-500'}`}
                                    >
                                        Nominal Manual
                                    </button>
                                </div>

                                {returnPurchaseMode === 'items' ? (
                                    <div className="space-y-3">
                                        {returnPurchaseItems.map((item, idx) => (
                                            <div key={item.id} className="flex items-center justify-between p-3 border border-slate-200 rounded-lg">
                                                <div className="flex-1">
                                                    <div className="font-medium text-slate-800">{item.name}</div>
                                                    <div className="text-xs text-slate-500">Maks: {item.maxQty} | Refund/Item: {formatIDR(item.price)}</div>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <button
                                                        onClick={() => {
                                                            const newItems = [...returnPurchaseItems];
                                                            if (newItems[idx].qty > 0) newItems[idx].qty--;
                                                            setReturnPurchaseItems(newItems);
                                                        }}
                                                        className="w-8 h-8 flex items-center justify-center bg-slate-100 rounded-full hover:bg-slate-200"
                                                    >-</button>
                                                    <span className="w-8 text-center font-bold">{item.qty}</span>
                                                    <button
                                                        onClick={() => {
                                                            const newItems = [...returnPurchaseItems];
                                                            if (newItems[idx].qty < item.maxQty) newItems[idx].qty++;
                                                            setReturnPurchaseItems(newItems);
                                                        }}
                                                        className="w-8 h-8 flex items-center justify-center bg-slate-100 rounded-full hover:bg-slate-200"
                                                    >+</button>
                                                </div>
                                            </div>
                                        ))}
                                        {returnPurchaseItems.length === 0 && (
                                            <div className="text-center text-slate-400 py-4 text-sm">Tidak ada barang yang dapat diretur.</div>
                                        )}
                                    </div>
                                ) : (
                                    <div className="space-y-4">
                                        <div>
                                            <label htmlFor="returnPurchaseManualAmount" className="block text-sm font-medium text-slate-700 mb-1">Nominal Refund (Rp)</label>
                                            <InputNominal
                                                id="returnPurchaseManualAmount"
                                                name="returnPurchaseManualAmount"
                                                className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-lg font-bold"
                                                value={returnPurchaseManualAmount}
                                                onChange={d => setReturnPurchaseManualAmount(d)}
                                                placeholder="0"
                                            />
                                            <p className="text-xs text-slate-500 mt-1">Masukkan jumlah uang yang dikembalikan oleh supplier.</p>
                                        </div>
                                    </div>
                                )}

                                <div className="mt-4">
                                    <label htmlFor="returnPurchaseNote" className="block text-sm font-medium text-slate-700 mb-1">Catatan Retur (Kondisi Fisik, Alasan, dll)</label>
                                    <textarea
                                        id="returnPurchaseNote"
                                        name="returnPurchaseNote"
                                        className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-primary outline-none text-sm"
                                        rows={2}
                                        placeholder="Contoh: Barang rusak, kemasan penyok..."
                                        value={returnPurchaseNote}
                                        onChange={e => setReturnPurchaseNote(e.target.value)}
                                    />
                                </div>

                                {/* Payment Method Selection */}
                                <div className="mt-3 md:mt-6 pt-4 border-t border-slate-100">
                                    <label className="block text-sm font-medium text-slate-700 mb-2">Metode Pengembalian Dana</label>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label htmlFor="returnPurchaseMethod" className="sr-only">Metode Pengembalian Dana</label>
                                            <select
                                                id="returnPurchaseMethod"
                                                name="returnPurchaseMethod"
                                                className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-primary outline-none text-sm"
                                                value={returnPurchaseMethod}
                                                onChange={e => {
                                                    setReturnPurchaseMethod(e.target.value as PaymentMethod);
                                                    setReturnPurchaseBankId('');
                                                }}
                                            >
                                                <option value={PaymentMethod.CASH}>Tunai</option>
                                                <option value={PaymentMethod.TRANSFER}>Transfer</option>
                                            </select>
                                        </div>
                                        {returnPurchaseMethod === PaymentMethod.TRANSFER && (
                                            <div>
                                                <label htmlFor="returnPurchaseBankId" className="sr-only">Bank</label>
                                                <select
                                                    id="returnPurchaseBankId"
                                                    name="returnPurchaseBankId"
                                                    className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-primary outline-none text-sm"
                                                    value={returnPurchaseBankId}
                                                    onChange={e => setReturnPurchaseBankId(e.target.value)}
                                                >
                                                    <option value="">-- Pilih Bank --</option>
                                                    {banks.sort((a, b) => a.bankName.localeCompare(b.bankName)).map(b => (
                                                        <option key={b.id} value={b.id}>{b.bankName} - {b.accountNumber}</option>
                                                    ))}
                                                </select>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="mt-3 md:mt-6 p-4 bg-green-50 rounded-xl flex justify-between items-center">
                                    <span className="text-green-800 font-medium">Total Refund (Masuk)</span>
                                    <span className="text-green-800 font-bold text-xl">
                                        {returnPurchaseMode === 'items'
                                            ? formatIDR(returnPurchaseItems.reduce((sum, i) => sum + (i.qty * i.price), 0))
                                            : formatIDR(parseFloat(returnPurchaseManualAmount.replace(/[^0-9]/g, '')) || 0)
                                        }
                                    </span>
                                </div>
                            </div>
                            <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-end gap-2">
                                <button onClick={() => setIsReturnPurchaseModalOpen(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium">Batal</button>
                                <button onClick={submitReturnPurchase} className="bg-red-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-red-700 shadow-lg shadow-red-200">
                                    Proses Retur
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body
                )
            }

            {/* Pop-up Tambah Pesanan. Ditutup oleh pop-up-nya sendiri
              * SETELAH mencetak — kalau ditutup lebih awal, komponennya
              * terlepas di tengah pencetakan Bluetooth. Modal detail di
              * belakangnya ditutup begitu tersimpan, karena angkanya
              * sudah basi. */}
            {tambahPesananTx && currentUser && (
                <TambahPesananModal
                    transaksi={tambahPesananTx}
                    currentUser={currentUser}
                    onTersimpan={() => setDetailTransaction(null)}
                    onTutup={() => setTambahPesananTx(null)}
                />
            )}
        </div >
    );
};