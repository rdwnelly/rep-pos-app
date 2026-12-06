import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useRentangTanggal } from '../hooks/useRentangTanggal';
import { TombolRentang } from '../components/TombolRentang';
import { createPortal } from 'react-dom';
import { useData } from '../hooks/useData';
import { StorageService } from '../services/storage';
import { Transaction, PaymentStatus, Customer, UserRole, User, PaymentMethod, StoreSettings, TransactionType, Category } from '../types';
import { formatIDR, formatDate, formatDateDateOnly, formatTimeOnly, exportToCSV, exportToExcel, hariToko, parseWaktuToko, STORE_TIME_ZONE } from '../utils';
import { pesanTolakanHapusTransaksi } from '../utils/pesanTolakanStok';
import { TambahPesananModal } from '../components/TambahPesananModal';
import { generatePrintTransactionDetail, generatePrintInvoice, buildReportLetterhead, REPORT_LETTERHEAD_STYLES, REPORT_PRINT_SCRIPT } from '../utils/printHelpers';
import { generateESCPOSReceipt } from '../utils/escposEncoder';
import { useBluetoothPrinter } from '../hooks/useBluetoothPrinter';
import { Download, Search, Filter, RotateCcw, X, Eye, FileText, Printer, FileSpreadsheet, UserCheck, Calendar, Trash2, Bluetooth, RefreshCw, Tag, Layers, CreditCard } from 'lucide-react';
import { useDaftarBertahap } from '../hooks/useDaftarBertahap';
import { MenuLainnya, useLayarLebar } from '../components/responsif';

interface CustomerHistoryProps {
    currentUser: User | null;
}

/**
 * Saringan selain tanggal: pelanggan, unit usaha, dan pencarian.
 *
 * Satu fungsi untuk dua pemakai — daftar riwayat (yang juga disaring
 * tanggal) dan kartu sisa piutang (yang sengaja tidak). Kalau ditulis
 * dua kali, keduanya akan melenceng begitu salah satunya diubah, dan
 * kartu piutang mulai menghitung pelanggan yang berbeda dari daftarnya.
 */
const cocokSaringan = (
    t: Transaction,
    o: { customerId: string; category: string; search: string; categories: Category[] },
): boolean => {
    if (o.customerId && t.customerId !== o.customerId) return false;

    if (o.category) {
        const cocok = t.items?.some(item => {
            const catName = (item.categoryName && item.categoryName.trim())
                ? item.categoryName.trim()
                : (o.categories.find(c => c.id === item.categoryId)?.name || 'Tanpa Unit Usaha');
            return catName.toLowerCase() === o.category.toLowerCase() || item.categoryId === o.category;
        });
        if (!cocok) return false;
    }

    if (o.search) {
        const query = o.search.toLowerCase();
        const cocok =
            t.id.toLowerCase().includes(query) ||
            (t.invoiceNumber && t.invoiceNumber.toLowerCase().includes(query)) ||
            t.customerName.toLowerCase().includes(query) ||
            t.cashierName.toLowerCase().includes(query) ||
            t.items?.some(i => i.name.toLowerCase().includes(query) || (i.categoryName && i.categoryName.toLowerCase().includes(query)));
        if (!cocok) return false;
    }

    return true;
};

export const CustomerHistory: React.FC<CustomerHistoryProps> = ({ currentUser }) => {
    const bluetooth = useBluetoothPrinter();

    // Pop-up Tambah Pesanan. Komponennya sama dengan yang dipakai
    // Riwayat & Utang — satu implementasi, dua pintu masuk.
    const [tambahPesananTx, setTambahPesananTx] = useState<Transaction | null>(null);
    const customers = useData(() => StorageService.getCustomers(), [], 'customers') || [];
    const banks = useData(() => StorageService.getBanks(), [], 'banks') || [];
    const categories = useData(() => StorageService.getCategories(), [], 'categories') || [];

    // State
    const [selectedCustomerId, setSelectedCustomerId] = useState('');
    const [selectedCategory, setSelectedCategory] = useState('');
    const [groupMode, setGroupMode] = useState<'none' | 'category' | 'method'>('none');
    // Bawaan 30 hari terakhir, bukan "semua". Lihat hooks/useRentangTanggal.ts.
    const rentang = useRentangTanggal();
    const { startDate, setStartDate, endDate, setEndDate } = rentang;

    /*
     * Rentang + piutang yang belum lunas (semua waktu) + seluruh retur +
     * transaksi asal yang dirujuk retur. Dokumen di luar rentang tidak
     * muncul di daftar — saringan tanggal di bawah memotongnya — tapi
     * tetap tersedia untuk tiga hal: kartu "Sisa Piutang Pelanggan",
     * bagian "Riwayat Retur" dan "Info Transaksi Induk" di modal detail.
     */
    const transactions = useData(
        () => StorageService.getDataRentang(startDate, endDate, { utang: true }),
        [startDate, endDate],
        'transactions',
    )?.transactions || [];
    const [searchQuery, setSearchQuery] = useState('');

    const [detailTransaction, setDetailTransaction] = useState<Transaction | null>(null);
    const [storeSettings, setStoreSettings] = useState<StoreSettings | null>(null);

    // Pagination State
    // Reset ke 20 saat penyaring berubah ditangani useDaftarBertahap,
  // saat render — bukan lewat useEffect yang membuat daftar lama
  // sempat terlihat sekejap sebelum melompat ke atas.
  const [visibleCount, setVisibleCount] = useDaftarBertahap(20, [selectedCustomerId, selectedCategory, groupMode, startDate, endDate, searchQuery]);
    const loadMoreRef = useRef<HTMLDivElement>(null);
    // ≥768px: tabel. Di bawahnya: daftar kartu (tabel tidak dirender).
    const layarMd = useLayarLebar(768);
    const [filterHpTerbuka, setFilterHpTerbuka] = useState(false);


    // Load store settings
    useEffect(() => {
        StorageService.getStoreSettings().then(setStoreSettings);
    }, []);

    // Helper for WIT Date
    // Dulu `parseWaktuToko(dateStr)`: string kanonik berspasi menjadi Invalid Date
    // di Safari/iPhone, sehingga saringan tanggal rusak total di sana.
    // Hari kerja toko (WIT) di perangkat mana pun. Lihat hariToko() di utils/index.ts.
    const getWITDateStr = (dateStr: string) => hariToko(dateStr);

    // Get selected customer
    const selectedCustomer = useMemo(() => {
        return customers.find(c => c.id === selectedCustomerId) || null;
    }, [customers, selectedCustomerId]);

    // Extract available distinct categories
    const availableCategories = useMemo(() => {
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

    // Helper for exact timestamp parsing (hour, minute, second)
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

    const saringan = useMemo(
        () => ({ customerId: selectedCustomerId, category: selectedCategory, search: searchQuery, categories }),
        [selectedCustomerId, selectedCategory, searchQuery, categories],
    );

    // Filter Logic
    const filteredTransactions = useMemo(() => {
        let items = [...transactions];

        // Pelanggan, unit usaha, dan pencarian — lihat cocokSaringan().
        items = items.filter(t => cocokSaringan(t, saringan));

        // Date Filter
        if (startDate || endDate) {
            items = items.filter(item => {
                const itemDateStr = getWITDateStr(item.date);
                if (startDate && itemDateStr < startDate) return false;
                if (endDate && itemDateStr > endDate) return false;
                return true;
            });
        }

        // Sort (Waktu/Jam Paling Terbaru di Atas - Descending)
        items.sort((a, b) => {
            const aTime = getExactTimestamp(a);
            const bTime = getExactTimestamp(b);
            if (bTime !== aTime) {
                return bTime - aTime;
            }
            const aInvoice = a.invoiceNumber || a.id || '';
            const bInvoice = b.invoiceNumber || b.id || '';
            return bInvoice.localeCompare(aInvoice);
        });

        return items;
    }, [transactions, saringan, startDate, endDate, currentUser]);

    const visibleTransactions = useMemo(() => filteredTransactions.slice(0, visibleCount), [filteredTransactions, visibleCount]);

    // Muat 20 baris berikutnya saat penanda di ujung daftar terlihat.
    // Efek ini sempat terhapus (commit fbf0a3e), sehingga tampilan
    // biasa berhenti di 20 transaksi pertama. Dibuat ulang setiap jumlah
    // tampil berubah: bila penanda masih terlihat setelah 20 baris baru
    // masuk (daftar pendek / layar tinggi), pemuatan langsung berlanjut.
    useEffect(() => {
        const penanda = loadMoreRef.current;
        if (!penanda) return;
        const pengamat = new IntersectionObserver(
            (entri) => { if (entri[0].isIntersecting) setVisibleCount(n => n + 20); },
            { rootMargin: '200px' },
        );
        pengamat.observe(penanda);
        return () => pengamat.disconnect();
    }, [visibleCount, filteredTransactions.length, groupMode, layarMd, setVisibleCount]);

    // Grouped by Category Calculation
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
            // Group items inside this transaction by category
            const catMapInTx: { [cat: string]: typeof t.items } = {};
            t.items?.forEach(item => {
                const cat = (item.categoryName && item.categoryName.trim())
                    ? item.categoryName.trim()
                    : (categories.find(c => c.id === item.categoryId)?.name || 'Tanpa Unit Usaha');
                if (!catMapInTx[cat]) catMapInTx[cat] = [];
                catMapInTx[cat].push(item);
            });

            // If transaction has no items, treat as Tanpa Unit Usaha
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

    // Grouped by Payment Method Calculation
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

    // Calculate totals
    const totals = useMemo(() => {
        const totalSales = filteredTransactions.reduce((sum, t) => sum + t.totalAmount, 0);
        const totalPaid = filteredTransactions.reduce((sum, t) => sum + t.amountPaid, 0);
        const totalDebt = filteredTransactions
            .filter(t => t.paymentStatus !== PaymentStatus.PAID)
            .reduce((sum, t) => sum + (t.totalAmount - t.amountPaid), 0);

        return { totalSales, totalPaid, totalDebt };
    }, [filteredTransactions]);

    /**
     * Sisa piutang SEMUA WAKTU untuk pelanggan/unit usaha/pencarian yang
     * dipilih — sengaja tidak mengikuti rentang tanggal.
     *
     * totals.totalDebt di atas mengikuti rentang, dan memang harus begitu:
     * ia dipakai di cetakan laporan periode dan di bawah tabel, di mana
     * angkanya harus sama dengan jumlah kolom Piutang yang tampil. Tapi
     * kartu "Sisa Piutang Pelanggan" menjawab pertanyaan lain — berapa
     * utang orang ini sekarang. Kalau mengikuti rentang bawaan 30 hari,
     * kartu itu diam-diam berhenti menghitung utang bulan lalu, dan kasir
     * yang menagih akan menagih terlalu sedikit.
     *
     * Datanya tersedia karena getDataRentang menyertakan seluruh piutang
     * yang belum lunas.
     */
    const piutangSemuaWaktu = useMemo(() => {
        const belumLunas = transactions
            .filter(t => t.paymentStatus !== PaymentStatus.PAID)
            .filter(t => cocokSaringan(t, saringan));
        return {
            jumlah: belumLunas.reduce((sum, t) => sum + (t.totalAmount - t.amountPaid), 0),
            transaksi: belumLunas.length,
        };
    }, [transactions, saringan]);

    const handleDeleteTransaction = async (transactionId: string) => {
        if (!confirm('Yakin ingin menghapus transaksi ini? Stok barang akan otomatis dikembalikan ke inventaris toko dan catatan pendapatan/arus kas terkait akan disesuaikan.')) return;
        try {
            await StorageService.deleteTransaction(transactionId);
            if (detailTransaction?.id === transactionId) {
                setDetailTransaction(null);
            }
            alert('Transaksi berhasil dihapus. Stok barang dan pendapatan telah otomatis dikembalikan.');
        } catch (error) {
            console.error("Failed to delete transaction:", error);
            alert(
                pesanTolakanHapusTransaksi(error)
                ?? "Gagal menghapus transaksi."
            );
        }
    };

    const handleExport = () => {
        const headers = ['ID Transaksi', 'No Faktur', 'Tanggal', 'Waktu / Jam', 'Pelanggan', 'Unit Usaha', 'Rincian Item', 'Total', 'Dibayar', 'Piutang', 'Kembalian', 'Status', 'Metode', 'Kasir'];
        const rows = filteredTransactions.map(t => {
            const remaining = t.totalAmount - t.amountPaid;
            const piutang = remaining > 0 ? remaining : 0;
            const kembalian = remaining < 0 ? Math.abs(remaining) : 0;
            const catList = Array.from(new Set(t.items?.map(i => i.categoryName || 'Tanpa Unit Usaha') || [])).join(', ');
            const itemsList = t.items?.map(i => `${i.name} (${i.qty}x)`).join('; ') || '-';
            return [
                t.id,
                t.invoiceNumber || '-',
                formatDateDateOnly(t.date),
                formatTimeOnly(t.date),
                t.customerName,
                catList || '-',
                itemsList,
                t.totalAmount,
                t.amountPaid,
                piutang,
                kembalian,
                t.type === TransactionType.RETURN ? 'RETUR' : (t.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : t.paymentStatus) + (t.isReturned ? ' (Ada Retur)' : ''),
                t.paymentMethod,
                t.cashierName
            ];
        });
        exportToCSV(`riwayat-pelanggan-${selectedCustomer?.name || 'all'}${selectedCategory ? `-${selectedCategory}` : ''}.csv`, headers, rows);
    };

    const handleExportExcel = () => {
        const data = filteredTransactions.map(t => {
            const remaining = t.totalAmount - t.amountPaid;
            const piutang = remaining > 0 ? remaining : 0;
            const kembalian = remaining < 0 ? Math.abs(remaining) : 0;
            const catList = Array.from(new Set(t.items?.map(i => i.categoryName || 'Tanpa Unit Usaha') || [])).join(', ');
            const itemsList = t.items?.map(i => `${i.name} (${i.qty}x)`).join('; ') || '-';
            return {
                'ID Transaksi': t.id,
                'No Faktur': t.invoiceNumber || '-',
                'Tanggal': formatDateDateOnly(t.date),
                'Waktu / Jam': formatTimeOnly(t.date),
                'Pelanggan': t.customerName,
                'Unit Usaha': catList || '-',
                'Rincian Item': itemsList,
                'Total': t.totalAmount,
                'Dibayar': t.amountPaid,
                'Piutang': piutang,
                'Kembalian': kembalian,
                'Status': t.type === TransactionType.RETURN ? 'RETUR' : (t.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : t.paymentStatus) + (t.isReturned ? ' (Ada Retur)' : ''),
                'Metode': t.paymentMethod,
                'Kasir': t.cashierName
            };
        });

        const cols = [
            { wch: 15 }, // ID
            { wch: 20 }, // Faktur
            { wch: 15 }, // Tanggal
            { wch: 15 }, // Waktu Jam
            { wch: 20 }, // Pelanggan
            { wch: 20 }, // Unit Usaha
            { wch: 30 }, // Item
            { wch: 15 }, // Total
            { wch: 15 }, // Dibayar
            { wch: 15 }, // Piutang
            { wch: 15 }, // Kembalian
            { wch: 15 }, // Status
            { wch: 15 }, // Metode
            { wch: 15 }  // Kasir
        ];

        exportToExcel(data, `Riwayat_Pelanggan_${selectedCustomer?.name || 'All'}${selectedCategory ? `_${selectedCategory}` : ''}`, "Riwayat Pelanggan", cols);
    };

    const handlePrint = () => {
        const printWindow = window.open('', '_blank');
        if (!printWindow) return;

        const rows = filteredTransactions.map((t, idx) => {
            const remaining = t.totalAmount - t.amountPaid;
            const piutang = remaining > 0 ? remaining : 0;
            const kembalian = remaining < 0 ? Math.abs(remaining) : 0;
            const catList = Array.from(new Set(t.items?.map(i => i.categoryName || 'Tanpa Unit Usaha') || [])).join(', ');
            return `
            <tr>
                <td>${idx + 1}</td>
                <td>${formatDateDateOnly(t.date)}</td>
                <td>${formatTimeOnly(t.date)}</td>
                <td>${t.id.substring(0, 8)}</td>
                <td>${t.invoiceNumber || '-'}</td>
                <td>${t.customerName}</td>
                <td>${catList || '-'}</td>
                <td style="text-align:right">${formatIDR(t.totalAmount)}</td>
                <td style="text-align:right">${formatIDR(t.amountPaid)}</td>
                <td style="text-align:right">${piutang > 0 ? formatIDR(piutang) : '-'}</td>
                <td style="text-align:right">${kembalian > 0 ? formatIDR(kembalian) : '-'}</td>
                <td>${t.type === TransactionType.RETURN ? 'RETUR' : (t.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : t.paymentStatus) + (t.isReturned ? ' (Ada Retur)' : '')}</td>
                <td>${t.cashierName}</td>
            </tr>
        `;
        }).join('');

        const html = `
            <html>
                <head>
                    <title>Riwayat Pelanggan</title>
                    <style>
                        body { font-family: Arial, sans-serif; padding: 20px; font-size: 12px; }
                        h2 { text-align: center; margin-bottom: 20px; }
                        table { width: 100%; border-collapse: collapse; }
                        th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
                        th { background-color: #f2f2f2; font-weight: bold; }
                        .summary { margin-bottom: 20px; padding: 10px; background: #f9f9f9; border: 1px solid #ddd; }
                    ${REPORT_LETTERHEAD_STYLES}
                    </style>
                </head>
                <body>
                    ${buildReportLetterhead('Riwayat Transaksi Pelanggan')}
                    <div class="summary">
                        <p><strong>Pelanggan:</strong> ${selectedCustomer?.name || 'Semua Pelanggan'}</p>
                        <p><strong>Periode:</strong> ${startDate ? parseWaktuToko(startDate).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE }) : 'Semua'} - ${endDate ? parseWaktuToko(endDate).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE }) : 'Semua'}</p>
                        <p><strong>Total Penjualan:</strong> ${formatIDR(totals.totalSales)}</p>
                        <p><strong>Total Dibayar:</strong> ${formatIDR(totals.totalPaid)}</p>
                        <p><strong>Total Piutang:</strong> ${formatIDR(totals.totalDebt)}</p>
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th>No</th>
                                <th>Tanggal</th>
                                <th>Waktu / Jam</th>
                                <th>ID</th>
                                <th>Faktur</th>
                                <th>Pelanggan</th>
                                <th>Total</th>
                                <th>Dibayar</th>
                                <th>Piutang</th>
                                <th>Kembalian</th>
                                <th>Status</th>
                                <th>Kasir</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${rows}
                        </tbody>
                    </table>
                    ${REPORT_PRINT_SCRIPT}
                </body>
            </html>
        `;

        printWindow.document.write(html);
        printWindow.document.close();
    };

    const printTransactionDetail = (tx: Transaction) => {
        const settings = storeSettings || { name: 'Kasir REP' } as StoreSettings;
        const w = window.open('', '', 'width=800,height=600');
        if (!w) return;

        const html = generatePrintTransactionDetail(tx, settings, formatIDR, formatDate);
        w.document.write(html);
        w.document.close();
    };

    const handlePrintReceipt = async (tx: Transaction) => {
        try {
            const settings = storeSettings || { name: 'Kasir REP' } as StoreSettings;
            const isBtMode = settings?.useBluetoothPrinter || !!localStorage.getItem('bt_printer_paired');

            if (isBtMode) {
                let isBtReady = bluetooth.isConnected;

                // Step 1: Silent connect without popup
                if (!isBtReady) {
                    try {
                        isBtReady = await bluetooth.connect({ silentOnly: true });
                    } catch {
                        isBtReady = false;
                    }
                }

                // Step 2: If silent connect failed, try explicit connect with picker modal
                if (!isBtReady) {
                    try {
                        isBtReady = await bluetooth.connect({ silentOnly: false });
                    } catch {
                        isBtReady = false;
                    }
                }

                // Step 3: Direct ESC/POS thermal print without browser paper setup window
                if (isBtReady) {
                    const escposData = generateESCPOSReceipt(tx, settings);
                    await bluetooth.print(escposData);
                    return;
                }

                // Step 4: Fallback prompt if bluetooth thermal print failed
                if (confirm("Gagal mencetak via Bluetooth. Apakah Anda ingin mencetak menggunakan dialog printer browser?")) {
                    const w = window.open('', '', 'width=800,height=600');
                    if (w) {
                        const html = generatePrintInvoice(tx, settings, formatIDR, formatDate);
                        w.document.write(html);
                        w.document.close();
                    }
                }
                return;
            }

            // Fallback for non-bluetooth mode
            const w = window.open('', '', 'width=800,height=600');
            if (!w) {
                alert("Popup blocker mencegah cetak struk. Mohon izinkan popup untuk website ini.");
                return;
            }
            const html = generatePrintInvoice(tx, settings, formatIDR, formatDate);
            w.document.write(html);
            w.document.close();
        } catch (error: any) {
            console.error('[BT Printer] Cetak gagal:', error);
            alert(`Gagal mencetak struk: ${error.message || 'Periksa koneksi printer.'}`);
        }
    };

    /** Satu baris transaksi di HP (pengganti baris tabel 12 kolom). */
    const barisTxHp = (
        t: Transaction,
        kunci: string,
        unit?: { categoryItems: { qty: number; name: string }[]; categorySubtotal: number },
    ) => {
        const retur = t.type === TransactionType.RETURN;
        const sisa = t.totalAmount - t.amountPaid;
        const waktu = parseWaktuToko(t.createdAt || t.date);
        const bon = (t.paymentMethod as string) === 'TEMPO' || t.paymentMethod === PaymentMethod.BON;
        const status = retur ? 'RETUR' : t.paymentStatus === PaymentStatus.UNPAID ? 'BELUM LUNAS' : t.paymentStatus;
        const warnaStatus = retur
            ? 'bg-purple-50 text-purple-700 border-purple-200'
            : t.paymentStatus === PaymentStatus.PAID
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : t.paymentStatus === PaymentStatus.PARTIAL
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200';
        return (
            <li key={kunci} onClick={() => setDetailTransaction(t)} className="p-2.5 flex items-start gap-2 cursor-pointer active:bg-slate-50">
                <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900 truncate">{t.customerName || 'Umum'}</p>
                        <p className={`text-xs font-mono font-black shrink-0 ${retur ? 'text-purple-700' : 'text-slate-900'}`}>{formatIDR(unit ? unit.categorySubtotal : t.totalAmount)}</p>
                    </div>
                    <p className="text-[10px] text-slate-500 font-mono truncate">
                        {t.invoiceNumber || `#${t.id.substring(0, 8)}`} · {waktu.toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE, day: 'numeric', month: 'short' })} {waktu.toLocaleTimeString('id-ID', { timeZone: STORE_TIME_ZONE, hour: '2-digit', minute: '2-digit' })} · {t.cashierName}
                    </p>
                    <div className="flex flex-wrap items-center gap-1 text-[9px] font-extrabold">
                        <span className="px-1.5 py-px rounded bg-slate-100 border border-slate-200 text-slate-700">{bon ? 'BON' : t.paymentMethod}</span>
                        <span className={`px-1.5 py-px rounded border ${warnaStatus}`}>{status}{t.isReturned && !retur ? ' · ada retur' : ''}</span>
                        {!retur && sisa > 0 && <span className="text-rose-600">Sisa {formatIDR(sisa)}</span>}
                        {!retur && sisa > 0 && t.amountPaid > 0 && <span className="text-emerald-600 font-semibold">Dibayar {formatIDR(t.amountPaid)}</span>}
                        {!retur && sisa < 0 && <span className="text-emerald-600 font-semibold">Kembali {formatIDR(-sisa)}</span>}
                        {unit && <span className="text-slate-400 font-semibold">dari nota {formatIDR(t.totalAmount)}</span>}
                    </div>
                    {unit && (
                        <p className="text-[10px] text-amber-900 truncate">{unit.categoryItems.map(ci => `${ci.qty}× ${ci.name}`).join(', ')}</p>
                    )}
                </div>
                <div onClick={e => e.stopPropagation()} className="shrink-0">
                    <MenuLainnya
                        items={[
                            { label: 'Cetak Struk (Bluetooth)', ikon: Bluetooth, onClick: () => handlePrintReceipt(t) },
                            { label: 'Lihat Detail', ikon: Eye, onClick: () => setDetailTransaction(t) },
                            { label: 'Hapus Transaksi', ikon: Trash2, onClick: () => handleDeleteTransaction(t.id), bahaya: true },
                        ]}
                    />
                </div>
            </li>
        );
    };

    return (
        <div className="space-y-3 md:space-y-6 animate-fade-in">
            {/* Header Controls */}
            <div className="flex justify-between items-center gap-2 md:gap-4 border-b border-slate-200 pb-2.5 md:pb-4">
                <div className="min-w-0">
                    <h1 className="teks-judul-halaman flex items-center gap-2">
                        <UserCheck className="text-amber-600 size-5 md:size-6 shrink-0" />
                        <span className="md:hidden truncate">Riwayat Pelanggan</span>
                        <span className="hidden md:inline">Riwayat Transaksi Pelanggan</span>
                    </h1>
                    <p className="hidden md:block text-slate-500 text-sm mt-1">Lacak seluruh riwayat pembelian, status pembayaran, dan piutang pelanggan</p>
                </div>

                {/* HP: tiga tombol ekspor masuk menu ⋯ */}
                <MenuLainnya
                    className="md:hidden"
                    items={[
                        { label: 'Print', ikon: Printer, onClick: handlePrint },
                        { label: 'Excel', ikon: FileSpreadsheet, onClick: handleExportExcel },
                        { label: 'CSV', ikon: Download, onClick: handleExport },
                    ]}
                />
                <div className="hidden md:flex flex-wrap gap-2">
                    <button onClick={handlePrint} className="flex-1 md:flex-none items-center justify-center gap-1.5 bg-white border border-slate-300 px-3.5 py-2 rounded-xl text-slate-700 hover:bg-slate-50 transition-all flex text-xs font-medium shadow-sm">
                        <Printer size={15} /> Print
                    </button>
                    <button onClick={handleExportExcel} className="flex-1 md:flex-none items-center justify-center gap-1.5 bg-emerald-50 border border-emerald-200 px-3.5 py-2 rounded-xl text-emerald-700 hover:bg-emerald-100 transition-all flex text-xs font-medium shadow-sm">
                        <FileSpreadsheet size={15} /> Excel
                    </button>
                    <button onClick={handleExport} className="flex-1 md:flex-none items-center justify-center gap-1.5 bg-white border border-slate-300 px-3.5 py-2 rounded-xl text-slate-700 hover:bg-slate-50 transition-all flex text-xs font-medium shadow-sm">
                        <Download size={15} /> CSV
                    </button>
                </div>
            </div>

            {/* Metric Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 md:gap-3.5">
                <div className="bg-white p-3 md:p-4 rounded-xl md:rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                        <p className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">Total Penjualan</p>
                        <h3 className="text-sm md:text-lg font-extrabold text-slate-900 mt-0.5 md:mt-1 truncate">{formatIDR(totals.totalSales)}</h3>
                        <p className="text-[10px] md:text-[11px] text-slate-400 mt-0.5 truncate">{filteredTransactions.length} Transaksi</p>
                    </div>
                    <div className="max-md:hidden p-3 bg-blue-50 text-blue-600 rounded-xl shrink-0">
                        <FileText size={22} />
                    </div>
                </div>

                <div className="bg-white p-3 md:p-4 rounded-xl md:rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                        <p className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate"><span className="md:hidden">Terbayar</span><span className="hidden md:inline">Total Terbayar (Lunas)</span></p>
                        <h3 className="text-sm md:text-lg font-extrabold text-emerald-600 mt-0.5 md:mt-1 truncate">{formatIDR(totals.totalPaid)}</h3>
                        <p className="text-[10px] md:text-[11px] text-slate-400 mt-0.5 truncate">Sudah Diterima</p>
                    </div>
                    <div className="max-md:hidden p-3 bg-emerald-50 text-emerald-600 rounded-xl shrink-0">
                        <UserCheck size={22} />
                    </div>
                </div>

                <div className="max-md:col-span-2 bg-white p-3 md:p-4 rounded-xl md:rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                        <p className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate"><span className="md:hidden">Sisa Piutang</span><span className="hidden md:inline">Sisa Piutang Pelanggan</span></p>
                        <h3 className="text-sm md:text-lg font-extrabold text-rose-600 mt-0.5 md:mt-1 truncate">{formatIDR(piutangSemuaWaktu.jumlah)}</h3>
                        <p className="text-[10px] md:text-[11px] text-slate-400 mt-0.5 truncate">
                            {piutangSemuaWaktu.transaksi} <span className="md:hidden">belum lunas</span><span className="hidden md:inline">Transaksi Belum Lunas</span> · semua waktu
                        </p>
                    </div>
                    <div className="max-md:hidden p-3 bg-rose-50 text-rose-600 rounded-xl shrink-0">
                        <X size={22} />
                    </div>
                </div>

                <div className="max-md:hidden bg-white p-3 md:p-4 rounded-xl md:rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                        <p className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">Pelanggan Terpilih</p>
                        <h3 className="text-base font-extrabold text-amber-700 mt-1 truncate max-w-[150px]">
                            {selectedCustomer ? selectedCustomer.name : 'Semua Pelanggan'}
                        </h3>
                        <p className="text-[10px] md:text-[11px] text-slate-400 mt-0.5 truncate">{customers.length} Pelanggan Terdaftar</p>
                    </div>
                    <div className="max-md:hidden p-3 bg-amber-50 text-amber-600 rounded-xl shrink-0">
                        <UserCheck size={22} />
                    </div>
                </div>
            </div>

            {/* Filter Controls Card */}
            <div className="bg-white p-2.5 md:p-3.5 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center gap-2 md:gap-3">
                {/* Customer Selector Dropdown */}
                <div className="relative max-md:w-full md:min-w-[200px]">
                    <select
                        id="customerFilter"
                        name="customerFilter"
                        className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none text-xs font-semibold text-slate-800 pr-8 appearance-none cursor-pointer"
                        value={selectedCustomerId}
                        onChange={e => setSelectedCustomerId(e.target.value)}
                    >
                        <option value="">👤 Semua Pelanggan</option>
                        {customers.sort((a, b) => a.name.localeCompare(b.name)).map(c => (
                            <option key={c.id} value={c.id}>{c.name} {c.phone ? `(${c.phone})` : ''}</option>
                        ))}
                    </select>
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                        <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                        </svg>
                    </div>
                </div>

                {/* Category Filter Dropdown — di HP dilipat di balik tombol Filter */}
                <div className={`${filterHpTerbuka ? '' : 'max-md:hidden'} relative max-md:w-full md:min-w-[170px] max-md:order-last`}>
                    <select
                        id="categoryFilter"
                        name="categoryFilter"
                        className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none text-xs font-semibold text-slate-800 pr-8 appearance-none cursor-pointer"
                        value={selectedCategory}
                        onChange={e => setSelectedCategory(e.target.value)}
                    >
                        <option value="">🏷️ Semua Unit Usaha</option>
                        {availableCategories.map(cat => (
                            <option key={cat} value={cat}>{cat}</option>
                        ))}
                    </select>
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                        <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                        </svg>
                    </div>
                </div>

                {/* Date Filters */}
                <div className="flex flex-wrap items-center gap-2 bg-slate-50 p-2 md:p-2.5 rounded-xl border border-slate-200 max-md:w-full">
                    <Filter size={15} className="text-slate-400 hidden sm:block" />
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

                {/* Search Input */}
                <div className="relative flex-1 min-w-0 md:min-w-[200px]">
                    <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                        id="searchTransaction"
                        name="searchTransaction"
                        type="text"
                        placeholder="Cari transaksi, item, kasir, no faktur..."
                        className="w-full pl-10 pr-10 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all text-xs text-slate-800"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                    />
                    {searchQuery && (
                        <button
                            onClick={() => setSearchQuery('')}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                        >
                            <X size={14} />
                        </button>
                    )}
                </div>

                {/* HP: unit usaha & mode kelompok dilipat di balik tombol ini */}
                <button
                    type="button"
                    onClick={() => setFilterHpTerbuka(v => !v)}
                    aria-expanded={filterHpTerbuka}
                    className={`md:hidden tombol tombol-kecil ${filterHpTerbuka || selectedCategory || groupMode !== 'none' ? 'tombol-lembut text-amber-800' : 'tombol-kedua'}`}
                >
                    <Filter size={14} /> Filter
                    {(selectedCategory ? 1 : 0) + (groupMode !== 'none' ? 1 : 0) > 0 && (
                        <span className="ml-0.5 px-1.5 rounded-full bg-amber-600 text-white text-[10px] font-mono">{(selectedCategory ? 1 : 0) + (groupMode !== 'none' ? 1 : 0)}</span>
                    )}
                </button>

                {/* Grouping Mode Segment Switcher */}
                <div className={`${filterHpTerbuka ? 'flex' : 'max-md:hidden flex'} items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0 max-md:w-full max-md:order-last overflow-x-auto scrollbar-hide`}>
                    <button
                        type="button"
                        onClick={() => setGroupMode('none')}
                        className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 ${groupMode === 'none' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
                        title="Tampilan Tabel Standar"
                    >
                        <Layers size={13} /> Tabel
                    </button>
                    <button
                        type="button"
                        onClick={() => setGroupMode('category')}
                        className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 ${groupMode === 'category' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
                        title="Kelompokkan Berdasarkan Unit Usaha"
                    >
                        <Tag size={13} /> Per Unit Usaha
                    </button>
                    <button
                        type="button"
                        onClick={() => setGroupMode('method')}
                        className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 ${groupMode === 'method' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
                        title="Kelompokkan Berdasarkan Metode Pembayaran"
                    >
                        <CreditCard size={13} /> Per Metode
                    </button>
                </div>
            </div>

            {/* Table Container */}
            <div className="bg-white rounded-2xl shadow-sm md:overflow-hidden border border-slate-200">
                <div className="p-3 md:p-4 bg-slate-50 border-b border-slate-100 font-semibold text-slate-700 text-xs flex justify-between items-center gap-2 rounded-t-2xl">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                        {groupMode === 'category' && <Tag size={16} className="text-amber-600" />}
                        {groupMode === 'method' && <CreditCard size={16} className="text-amber-600" />}
                        {groupMode === 'none' && <Layers size={16} className="text-amber-600" />}
                        <span className="md:hidden">{filteredTransactions.length} transaksi</span>
                        <span className="hidden md:inline">Daftar Transaksi Pelanggan ({filteredTransactions.length})</span>
                        {groupMode === 'category' && <span className="bg-amber-100 text-amber-900 text-[10px] px-2 py-0.5 rounded-full font-bold"><span className="md:hidden">per Unit Usaha</span><span className="hidden md:inline">Dikelompokkan per Unit Usaha</span></span>}
                        {groupMode === 'method' && <span className="bg-amber-100 text-amber-900 text-[10px] px-2 py-0.5 rounded-full font-bold"><span className="md:hidden">per Metode</span><span className="hidden md:inline">Dikelompokkan per Metode Pembayaran</span></span>}
                    </span>
                    <span className="text-rose-700 font-bold shrink-0"><span className="md:hidden">Piutang </span><span className="hidden md:inline">Total Piutang: </span>{formatIDR(totals.totalDebt)}</span>
                </div>
                {!layarMd ? (
                    <ul className="divide-y divide-slate-100">
                        {filteredTransactions.length === 0 && (
                            <li className="p-6 text-center text-xs text-slate-400">Tidak ada transaksi pelanggan pada rentang ini.</li>
                        )}
                        {groupMode === 'category' && groupedTransactionsByCategory.map(catGroup => catGroup.items.length === 0 ? null : (
                            <React.Fragment key={catGroup.categoryName}>
                                <li className="px-2.5 py-2 bg-amber-50 flex items-center justify-between gap-2 text-[11px] font-black text-amber-950">
                                    <span className="truncate">🏷️ {catGroup.categoryName} · {catGroup.txCount} trx · {catGroup.totalQty} item</span>
                                    <span className="font-mono shrink-0">{formatIDR(catGroup.totalRevenue)}</span>
                                </li>
                                {catGroup.items.map(({ transaction: t, categoryItems, categorySubtotal }) =>
                                    barisTxHp(t, `${catGroup.categoryName}-${t.id}`, { categoryItems, categorySubtotal }))}
                            </React.Fragment>
                        ))}
                        {groupMode === 'method' && Object.entries(groupedTransactionsByMethod).map(([groupName, groupTxs]) => groupTxs.length === 0 ? null : (
                            <React.Fragment key={groupName}>
                                <li className="px-2.5 py-2 bg-slate-100 flex items-center justify-between gap-2 text-[11px] font-black text-slate-900">
                                    <span className="truncate">📁 {groupName} · {groupTxs.length} trx</span>
                                    <span className="font-mono shrink-0">{formatIDR(groupTxs.reduce((sum, t) => sum + t.totalAmount, 0))}</span>
                                </li>
                                {groupTxs.map(t => barisTxHp(t, t.id))}
                            </React.Fragment>
                        ))}
                        {groupMode === 'none' && visibleTransactions.map(t => barisTxHp(t, t.id))}
                        {groupMode === 'none' && visibleTransactions.length < filteredTransactions.length && (
                            <li className="p-4 text-center text-xs text-slate-400">
                                <div ref={loadMoreRef}>Memuat transaksi berikutnya…</div>
                            </li>
                        )}
                    </ul>
                ) : (
                <div className="overflow-x-auto touch-scroll">
                    <table className="w-full text-left text-xs min-w-[640px]">
                        <thead className="bg-slate-50 border-b border-slate-100 text-slate-500 uppercase tracking-wider font-semibold">
                            <tr>
                                <th className="p-3.5">Tanggal</th>
                                <th className="p-3.5 bg-amber-50/60 border-b-2 border-amber-500/50">
                                    <div className="flex items-center gap-1.5 text-amber-900 font-extrabold">
                                        Waktu / Jam
                                        <span className="text-[10px] bg-amber-200/80 text-amber-900 px-1.5 py-0.5 rounded-md font-mono tracking-tight shadow-xs">
                                            ↓ Terbaru
                                        </span>
                                    </div>
                                </th>
                                <th className="p-3.5">No Faktur & Ref</th>
                                <th className="p-3.5">Pelanggan</th>
                                {groupMode === 'category' && <th className="p-3.5">Item Unit Usaha Ini</th>}
                                <th className="p-3.5">{groupMode === 'category' ? 'Subtotal Unit Usaha / Nota' : 'Total Belanja'}</th>
                                <th className="p-3.5">Dibayar</th>
                                <th className="p-3.5">Sisa Piutang</th>
                                <th className="p-3.5">Kembalian</th>
                                <th className="p-3.5">Status</th>
                                <th className="p-3.5">Metode</th>
                                <th className="p-3.5">Kasir</th>
                                <th className="p-3.5 text-center">Aksi</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {filteredTransactions.length === 0 && (
                                <tr>
                                    <td colSpan={groupMode === 'category' ? 13 : 12} className="p-8 text-center text-slate-400">Tidak ada riwayat transaksi pelanggan yang ditemukan.</td>
                                </tr>
                            )}

                            {/* --- CATEGORY GROUPED VIEW --- */}
                            {groupMode === 'category' && (
                                groupedTransactionsByCategory.map((catGroup) => {
                                    if (catGroup.items.length === 0) return null;
                                    return (
                                        <React.Fragment key={catGroup.categoryName}>
                                            <tr className="bg-amber-50/80 border-y-2 border-amber-300">
                                                <td colSpan={13} className="p-3 text-xs font-extrabold text-slate-800">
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
                                            {catGroup.items.map(({ transaction: t, categoryItems, categorySubtotal }) => {
                                                const remaining = t.totalAmount - t.amountPaid;
                                                const piutang = remaining > 0 ? remaining : 0;
                                                const kembalian = remaining < 0 ? Math.abs(remaining) : 0;

                                                return (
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
                                                            <div className="font-mono text-xs font-bold text-slate-800">{t.invoiceNumber || '-'}</div>
                                                            <div className="text-[10px] font-mono text-slate-400">#{t.id.substring(0, 8)}</div>
                                                        </td>
                                                        <td className="p-3.5 font-semibold text-slate-800 whitespace-nowrap">
                                                            {t.customerName}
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
                                                        <td className="p-3.5 whitespace-nowrap">
                                                            <div className="font-black text-amber-900 font-mono text-xs">
                                                                {formatIDR(categorySubtotal)}
                                                            </div>
                                                            <div className="text-[10px] text-slate-400 font-normal">
                                                                Total Nota: {formatIDR(t.totalAmount)}
                                                            </div>
                                                        </td>
                                                        <td className="p-3.5 text-emerald-600 font-bold whitespace-nowrap">
                                                            {formatIDR(t.amountPaid)}
                                                        </td>
                                                        <td className="p-3.5 text-rose-600 font-bold whitespace-nowrap">
                                                            {piutang > 0 ? formatIDR(piutang) : '-'}
                                                        </td>
                                                        <td className="p-3.5 text-emerald-600 font-medium whitespace-nowrap">
                                                            {kembalian > 0 ? formatIDR(kembalian) : '-'}
                                                        </td>
                                                        <td className="p-3.5 whitespace-nowrap">
                                                            <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold border ${
                                                                t.type === TransactionType.RETURN
                                                                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                                                                    : t.paymentStatus === PaymentStatus.PAID
                                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                                        : t.paymentStatus === PaymentStatus.PARTIAL
                                                                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                                                                            : 'bg-rose-50 text-rose-700 border-rose-200'
                                                            }`}>
                                                                {t.type === TransactionType.RETURN
                                                                    ? 'RETUR'
                                                                    : (t.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : t.paymentStatus) + (t.isReturned ? ' (Ada Retur)' : '')}
                                                            </span>
                                                        </td>
                                                        <td className="p-3.5 text-slate-600 font-medium whitespace-nowrap">{((t.paymentMethod as string) === 'TEMPO' || t.paymentMethod === PaymentMethod.BON) ? 'BON (Hutang)' : t.paymentMethod}</td>
                                                        <td className="p-3.5 text-slate-600 font-medium whitespace-nowrap">{t.cashierName}</td>
                                                        <td className="p-3.5 text-center whitespace-nowrap">
                                                            <div className="flex items-center justify-center gap-1.5">
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); handlePrintReceipt(t); }}
                                                                    className="px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg font-semibold transition-colors inline-flex items-center gap-1 text-[11px] border border-emerald-200"
                                                                    title="Cetak Struk Thermal Bluetooth"
                                                                >
                                                                    <Bluetooth size={12} /> Struk
                                                                </button>
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); setDetailTransaction(t); }}
                                                                    className="px-2.5 py-1 bg-amber-50 text-amber-700 hover:bg-amber-100 rounded-lg font-semibold transition-colors inline-flex items-center gap-1 text-[11px] border border-amber-200"
                                                                    title="Lihat Detail Transaksi"
                                                                >
                                                                    <Eye size={12} /> Detail
                                                                </button>
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); handleDeleteTransaction(t.id); }}
                                                                    className="px-2.5 py-1 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg font-semibold transition-colors inline-flex items-center gap-1 text-[11px] border border-rose-200"
                                                                    title="Hapus Transaksi"
                                                                >
                                                                    <Trash2 size={12} /> Hapus
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </React.Fragment>
                                    );
                                })
                            )}

                            {/* --- PAYMENT METHOD GROUPED VIEW --- */}
                            {groupMode === 'method' && (
                                Object.entries(groupedTransactionsByMethod).map(([groupName, groupTxs]) => {
                                    if (groupTxs.length === 0) return null;
                                    const groupSubtotal = groupTxs.reduce((sum, t) => sum + t.totalAmount, 0);

                                    return (
                                        <React.Fragment key={groupName}>
                                            <tr className="bg-slate-100 border-y border-slate-300">
                                                <td colSpan={12} className="p-3 text-xs font-extrabold text-slate-800">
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
                                            {groupTxs.map(t => {
                                                const remaining = t.totalAmount - t.amountPaid;
                                                const piutang = remaining > 0 ? remaining : 0;
                                                const kembalian = remaining < 0 ? Math.abs(remaining) : 0;

                                                return (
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
                                                            <div className="font-mono text-xs font-bold text-slate-800">{t.invoiceNumber || '-'}</div>
                                                            <div className="text-[10px] font-mono text-slate-400">#{t.id.substring(0, 8)}</div>
                                                        </td>
                                                        <td className="p-3.5 font-semibold text-slate-800 whitespace-nowrap">
                                                            {t.customerName}
                                                        </td>
                                                        <td className="p-3.5 font-extrabold text-slate-900 whitespace-nowrap">
                                                            {formatIDR(t.totalAmount)}
                                                        </td>
                                                        <td className="p-3.5 text-emerald-600 font-bold whitespace-nowrap">
                                                            {formatIDR(t.amountPaid)}
                                                        </td>
                                                        <td className="p-3.5 text-rose-600 font-bold whitespace-nowrap">
                                                            {piutang > 0 ? formatIDR(piutang) : '-'}
                                                        </td>
                                                        <td className="p-3.5 text-emerald-600 font-medium whitespace-nowrap">
                                                            {kembalian > 0 ? formatIDR(kembalian) : '-'}
                                                        </td>
                                                        <td className="p-3.5 whitespace-nowrap">
                                                            <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold border ${
                                                                t.type === TransactionType.RETURN
                                                                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                                                                    : t.paymentStatus === PaymentStatus.PAID
                                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                                        : t.paymentStatus === PaymentStatus.PARTIAL
                                                                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                                                                            : 'bg-rose-50 text-rose-700 border-rose-200'
                                                            }`}>
                                                                {t.type === TransactionType.RETURN
                                                                    ? 'RETUR'
                                                                    : (t.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : t.paymentStatus) + (t.isReturned ? ' (Ada Retur)' : '')}
                                                            </span>
                                                        </td>
                                                        <td className="p-3.5 text-slate-600 font-medium whitespace-nowrap">{((t.paymentMethod as string) === 'TEMPO' || t.paymentMethod === PaymentMethod.BON) ? 'BON (Hutang)' : t.paymentMethod}</td>
                                                        <td className="p-3.5 text-slate-600 font-medium whitespace-nowrap">{t.cashierName}</td>
                                                        <td className="p-3.5 text-center whitespace-nowrap">
                                                            <div className="flex items-center justify-center gap-1.5">
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); handlePrintReceipt(t); }}
                                                                    className="px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg font-semibold transition-colors inline-flex items-center gap-1 text-[11px] border border-emerald-200"
                                                                    title="Cetak Struk Thermal Bluetooth"
                                                                >
                                                                    <Bluetooth size={12} /> Struk
                                                                </button>
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); setDetailTransaction(t); }}
                                                                    className="px-2.5 py-1 bg-amber-50 text-amber-700 hover:bg-amber-100 rounded-lg font-semibold transition-colors inline-flex items-center gap-1 text-[11px] border border-amber-200"
                                                                    title="Lihat Detail Transaksi"
                                                                >
                                                                    <Eye size={12} /> Detail
                                                                </button>
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); handleDeleteTransaction(t.id); }}
                                                                    className="px-2.5 py-1 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg font-semibold transition-colors inline-flex items-center gap-1 text-[11px] border border-rose-200"
                                                                    title="Hapus Transaksi"
                                                                >
                                                                    <Trash2 size={12} /> Hapus
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </React.Fragment>
                                    );
                                })
                            )}

                            {/* --- STANDARD FLAT VIEW --- */}
                            {groupMode === 'none' && (
                                visibleTransactions.map(t => {
                                    const remaining = t.totalAmount - t.amountPaid;
                                    const piutang = remaining > 0 ? remaining : 0;
                                    const kembalian = remaining < 0 ? Math.abs(remaining) : 0;

                                    return (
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
                                                <div className="font-mono text-xs font-bold text-slate-800">{t.invoiceNumber || '-'}</div>
                                                <div className="text-[10px] font-mono text-slate-400">#{t.id.substring(0, 8)}</div>
                                            </td>
                                            <td className="p-3.5 font-semibold text-slate-800 whitespace-nowrap">
                                                {t.customerName}
                                            </td>
                                            <td className="p-3.5 font-extrabold text-slate-900 whitespace-nowrap">
                                                {formatIDR(t.totalAmount)}
                                            </td>
                                            <td className="p-3.5 text-emerald-600 font-bold whitespace-nowrap">
                                                {formatIDR(t.amountPaid)}
                                            </td>
                                            <td className="p-3.5 text-rose-600 font-bold whitespace-nowrap">
                                                {piutang > 0 ? formatIDR(piutang) : '-'}
                                            </td>
                                            <td className="p-3.5 text-emerald-600 font-medium whitespace-nowrap">
                                                {kembalian > 0 ? formatIDR(kembalian) : '-'}
                                            </td>
                                            <td className="p-3.5 whitespace-nowrap">
                                                <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold border ${
                                                    t.type === TransactionType.RETURN
                                                        ? 'bg-purple-50 text-purple-700 border-purple-200'
                                                        : t.paymentStatus === PaymentStatus.PAID
                                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                            : t.paymentStatus === PaymentStatus.PARTIAL
                                                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                                                : 'bg-rose-50 text-rose-700 border-rose-200'
                                                }`}>
                                                    {t.type === TransactionType.RETURN
                                                        ? 'RETUR'
                                                        : (t.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : t.paymentStatus) + (t.isReturned ? ' (Ada Retur)' : '')}
                                                </span>
                                            </td>
                                            <td className="p-3.5 text-slate-600 font-medium whitespace-nowrap">{((t.paymentMethod as string) === 'TEMPO' || t.paymentMethod === PaymentMethod.BON) ? 'BON (Hutang)' : t.paymentMethod}</td>
                                            <td className="p-3.5 text-slate-600 font-medium whitespace-nowrap">{t.cashierName}</td>
                                            <td className="p-3.5 text-center whitespace-nowrap">
                                                <div className="flex items-center justify-center gap-1.5">
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); handlePrintReceipt(t); }}
                                                        className="px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg font-semibold transition-colors inline-flex items-center gap-1 text-[11px] border border-emerald-200"
                                                        title="Cetak Struk Thermal Bluetooth"
                                                    >
                                                        <Bluetooth size={12} /> Struk
                                                    </button>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); setDetailTransaction(t); }}
                                                        className="px-2.5 py-1 bg-amber-50 text-amber-700 hover:bg-amber-100 rounded-lg font-semibold transition-colors inline-flex items-center gap-1 text-[11px] border border-amber-200"
                                                        title="Lihat Detail Transaksi"
                                                    >
                                                        <Eye size={12} /> Detail
                                                    </button>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); handleDeleteTransaction(t.id); }}
                                                        className="px-2.5 py-1 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg font-semibold transition-colors inline-flex items-center gap-1 text-[11px] border border-rose-200"
                                                        title="Hapus Transaksi"
                                                    >
                                                        <Trash2 size={12} /> Hapus
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}

                            {groupMode === 'none' && visibleTransactions.length < filteredTransactions.length && (
                                <tr>
                                    <td colSpan={12} className="p-4 text-center text-slate-400">
                                        <div ref={loadMoreRef}>Memuat transaksi berikutnya…</div>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
                )}
            </div>

            {/* Detail Modal */}
            {detailTransaction && createPortal(
                <div className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-black/40 backdrop-blur-md z-[99999] flex items-center justify-center p-2.5 md:p-4 overflow-hidden">
                    <div className="bg-white rounded-2xl w-full max-w-lg max-h-[92dvh] flex flex-col shadow-xl overflow-hidden">
                        <div className="px-3.5 py-3 md:p-4 border-b border-slate-100 flex justify-between items-center gap-2 bg-slate-50 shrink-0">
                            <h3 className="font-bold text-sm md:text-base text-slate-800 truncate">
                                Detail Transaksi {detailTransaction.invoiceNumber ? `(${detailTransaction.invoiceNumber})` : `#${detailTransaction.id.substring(0, 8)}`}
                            </h3>
                            <button onClick={() => setDetailTransaction(null)} aria-label="Tutup" className="shrink-0 p-1"><X size={18} className="text-slate-400" /></button>
                        </div>
                        <div className="p-3 md:p-6 flex-1 min-h-0 overflow-y-auto text-xs md:text-sm">
                            <div className="grid grid-cols-2 gap-2.5 md:gap-4 mb-3 md:mb-6 text-xs md:text-sm">
                                <div>
                                    <span className="text-slate-500 block text-xs">Waktu Transaksi</span>
                                    <span className="font-medium text-slate-900">
                                        {formatDate(detailTransaction.date)}
                                    </span>
                                </div>
                                <div>
                                    <span className="text-slate-500 block text-xs">Pelanggan</span>
                                    <span className="font-medium text-slate-900">{detailTransaction.customerName}</span>
                                </div>
                                <div>
                                    <span className="text-slate-500 block text-xs">Kasir</span>
                                    <span className="font-medium text-slate-900">{detailTransaction.cashierName}</span>
                                </div>
                                <div>
                                    <span className="text-slate-500 block text-xs">Metode Awal</span>
                                    <span className="font-medium text-slate-900">
                                        {((detailTransaction.paymentMethod as string) === 'TEMPO' || detailTransaction.paymentMethod === PaymentMethod.BON) ? 'BON (Hutang)' : detailTransaction.paymentMethod}
                                    </span>
                                    {(() => {
                                        if (detailTransaction.bankId) {
                                            const bank = banks.find(b => b.id === detailTransaction.bankId);
                                            if (bank) return <span className="block text-xs text-primary">via {bank.bankName} {bank.accountNumber}</span>;
                                        }
                                        if (detailTransaction.bankName) return <span className="block text-xs text-primary">via {detailTransaction.bankName}</span>;
                                        return null;
                                    })()}
                                </div>
                                <div>
                                    <span className="text-slate-500 block text-xs">Status</span>
                                    <span className={`font-bold ${detailTransaction.type === TransactionType.RETURN ? 'text-purple-600' : detailTransaction.paymentStatus === 'LUNAS' ? 'text-green-600' : detailTransaction.paymentStatus === 'SEBAGIAN' ? 'text-orange-600' : 'text-red-600'}`}>
                                        {detailTransaction.type === TransactionType.RETURN ? 'RETUR' : detailTransaction.paymentStatus === 'BELUM_LUNAS' ? 'BELUM LUNAS' : detailTransaction.paymentStatus}
                                    </span>
                                </div>
                            </div>

                            <h4 className="font-bold text-sm text-slate-800 mb-2">Barang</h4>
                            <div className="border border-slate-200 rounded-lg mb-3 md:mb-6 divide-y divide-slate-100">
                                {detailTransaction.items.map((item, idx) => (
                                    <div key={idx} className="p-3 flex justify-between">
                                        <div>
                                            <span className="block font-medium text-slate-700">{item.name}</span>
                                            <span className="text-xs text-slate-500">{item.qty} {item.unit || 'Pcs'} x {formatIDR(item.finalPrice)}</span>
                                        </div>
                                        <span className="font-medium text-slate-800">{formatIDR(item.finalPrice * item.qty)}</span>
                                    </div>
                                ))}
                                {(detailTransaction.discountAmount && detailTransaction.discountAmount > 0) && (
                                    <div className="p-3 flex justify-between text-red-600 bg-slate-50">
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
                                <div className="mt-3 md:mt-6">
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
                                <div className="mt-3 md:mt-6">
                                    <h4 className="font-bold text-sm text-slate-800 mb-2">Info Transaksi Induk</h4>
                                    <div className="bg-primary/5 rounded-lg p-3 text-sm border border-primary/10">
                                        {(() => {
                                            const originalTx = transactions.find(t => t.id === detailTransaction.originalTransactionId);
                                            if (originalTx) {
                                                return (
                                                    <div className="flex justify-between items-center cursor-pointer hover:bg-primary/10 p-2 rounded transition-colors" onClick={() => setDetailTransaction(originalTx)}>
                                                        <div>
                                                            <div className="flex gap-1 text-xs text-slate-500">
                                                                <span>{parseWaktuToko(originalTx.date).toLocaleDateString('id-ID', { timeZone: STORE_TIME_ZONE })}</span>
                                                            </div>
                                                            <span className="text-slate-700 font-bold block">#{originalTx.id.substring(0, 8)}</span>
                                                            <span className="text-xs text-slate-600">Total: {formatIDR(originalTx.totalAmount)}</span>
                                                        </div>
                                                        <div className="text-right">
                                                            <span className="text-xs bg-white border border-primary/20 px-2 py-1 rounded text-primary flex items-center gap-1">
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
                            <h4 className="font-bold text-sm text-slate-800 mb-2 mt-3 md:mt-6">Riwayat Pembayaran</h4>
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
                                                    if (bank) return <span className="text-[10px] text-primary italic">via {bank.bankName} {bank.accountNumber}</span>;
                                                }
                                                if (ph.bankName) return <span className="text-[10px] text-primary italic">via {ph.bankName}</span>;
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
                                        return (
                                            <div className="flex justify-between text-red-600 font-bold">
                                                <span>Sisa Tagihan</span>
                                                <span>{formatIDR(remaining)}</span>
                                            </div>
                                        );
                                    } else if (remaining < 0) {
                                        return (
                                            <div className="flex justify-between text-green-600 font-bold">
                                                <span>Kembalian</span>
                                                <span>{formatIDR(Math.abs(remaining))}</span>
                                            </div>
                                        );
                                    }
                                    return null;
                                })()}
                            </div>
                        </div>
                        <div className="p-3 md:p-4 border-t border-slate-100 bg-slate-50 flex justify-between items-center flex-wrap gap-2 shrink-0">
                            <button
                                onClick={() => handleDeleteTransaction(detailTransaction.id)}
                                className="bg-rose-50 border border-rose-200 text-rose-600 px-2.5 py-1.5 md:px-3.5 md:py-2 rounded-lg text-xs md:text-sm font-bold flex items-center gap-1.5 hover:bg-rose-100 transition-colors"
                                title="Hapus Transaksi Ini"
                            >
                                <Trash2 size={14} className="md:size-4" /> Hapus Transaksi
                            </button>
                            <div className="flex flex-wrap gap-1.5 md:gap-2">
                                {detailTransaction.type !== TransactionType.RETURN && (
                                    <button
                                        onClick={() => setTambahPesananTx(detailTransaction)}
                                        className="bg-indigo-50 border border-indigo-300 text-indigo-700 px-2.5 py-1.5 md:px-3.5 md:py-2 rounded-lg text-xs md:text-sm font-bold flex items-center gap-1.5 hover:bg-indigo-100 transition-colors"
                                        title="Reopen transaksi untuk menambah pesanan barang baru"
                                    >
                                        <RefreshCw size={14} className="md:size-4" /> Tambah Pesanan
                                    </button>
                                )}
                                <button
                                    onClick={() => handlePrintReceipt(detailTransaction)}
                                    className="bg-emerald-600 text-white border border-emerald-700 px-2.5 py-1.5 md:px-3.5 md:py-2 rounded-lg text-xs md:text-sm font-bold flex items-center gap-1.5 hover:bg-emerald-700 transition-colors shadow-xs"
                                    title="Cetak Langsung Struk Thermal Bluetooth (Tanpa Popup Konfirmasi)"
                                >
                                    <Bluetooth size={14} className="md:size-4" /> Struk BT
                                </button>
                                <button onClick={() => setDetailTransaction(null)} className="bg-primary text-white px-3 py-1.5 md:px-4 md:py-2 rounded-lg text-xs md:text-sm font-bold">Tutup</button>
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}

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
        </div>
    );
};
