import React, { useEffect, useState, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useData } from '../hooks/useData';
import { StorageService } from '../services/storage';
import { Product, Category, UserRole } from '../types';
import { formatIDR, formatNumber, exportToCSV, generateSKU, generateUUID, compressImage, exportToExcel, toCanonicalDay } from '../utils';
import { Edit2, Trash2, Plus, X, Download, Upload, Tag, Barcode, Image as ImageIcon, Search, Printer, ArrowUpDown, ArrowUp, ArrowDown, ChevronLeft, ChevronRight, FileSpreadsheet, Package, Sparkles, Check, AlertTriangle } from 'lucide-react';
import { BentoGrid, StatTile } from '../components/Bento';
import { HPPCalculatorModal } from '../components/HPPCalculatorModal';
import { CategoryReportGroup, REPORT_GROUP_LABEL, VisitorServiceType, VISITOR_SERVICE_LABEL, BATAS_STOK_MAKSIMAL, adalahLayananKunjungan, labelLayanan } from '../types';
import { legacyGroupFromName, legacyVisitorServiceFromName } from '../utils/categoryMapping';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useDaftarBertahap } from '../hooks/useDaftarBertahap';
import { SortIcon } from '../components/SortIcon';

import { InputNominal } from '../components/InputNominal';
import {
  cariProdukDobel, cariUnitUsahaDobel, denganBatasWaktu, kelompokDobel, kelompokProdukKembar, kunciNama,
  pesanProdukDobel, rapikanNama, saringImporProduk,
} from '../utils/cegahDobel';
export const Products: React.FC = () => {
  // Peran dibaca dari AuthContext (custom claim), bukan dari salinan di
  // localStorage yang bisa diubah lewat DevTools dan belum tentu sudah
  // terisi saat render pertama.
  const penggunaAktif = useCurrentUser();
  const products = useData(() => StorageService.getProducts(), [], 'products') || [];
  const categories = useData(() => StorageService.getCategories(), [], 'categories') || [];

  // Filters
  const [filterCategory, setFilterCategory] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [isHPPModalOpen, setIsHPPModalOpen] = useState(false);

  // Sort State
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);

  // Pagination State
  // Reset ke 20 saat penyaring berubah ditangani useDaftarBertahap,
  // saat render — bukan lewat useEffect yang membuat daftar lama
  // sempat terlihat sekejap sebelum melompat ke atas.
  const [visibleCount, setVisibleCount] = useDaftarBertahap(20, [filterCategory, searchQuery, sortConfig]);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  const scroll = (direction: 'left' | 'right') => {
    if (scrollContainerRef.current) {
      const { current } = scrollContainerRef;
      const scrollAmount = 200;
      if (direction === 'left') {
        current.scrollBy({ left: -scrollAmount, behavior: 'smooth' });
      } else {
        current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
      }
    }
  };

  const [editingId, setEditingId] = useState<string | null>(null);
  // Satu penyimpanan pada satu waktu. Tombol Simpan yang tertekan dua
  // kali sebelum layar sempat berubah dulu menghasilkan dua data kembar;
  // ref dipakai karena state baru terbaca pada render berikutnya.
  const [menyimpan, setMenyimpan] = useState(false);
  const kunciSimpan = useRef(false);
  // ID tetap per formulir baru. Simpan yang diulang — misalnya karena
  // offline dan layar tampak belum berubah — menimpa dokumen yang SAMA,
  // bukan mengantrekan dokumen baru yang kelak menjadi dobel.
  const idSesiProduk = useRef('');
  const idSesiUnit = useRef('');
  // Yang disimpan di sesi ini. Saat internet "nyala tapi tidak jalan",
  // baca ke server bisa lewat batas waktu dan daftar di layar belum
  // memuat simpanan offline barusan — daftar ini menutup celah itu.
  const produkSesiIni = useRef<Product[]>([]);
  const unitSesiIni = useRef<Category[]>([]);
  /** Pemberitahuan setelah simpan, mis. "tersimpan di perangkat" saat offline. */
  const [pesanSimpan, setPesanSimpan] = useState<string | null>(null);
  const [rapikanBuka, setRapikanBuka] = useState(false);
  const [pertahankan, setPertahankan] = useState<Record<string, string>>({});
  const [merapikan, setMerapikan] = useState<string | null>(null);
  const [categoryFormName, setCategoryFormName] = useState('');
  // '' berarti belum disetel — sistem memakai tebakan nama seperti dulu.
  const [categoryFormGroup, setCategoryFormGroup] = useState<CategoryReportGroup | ''>('');
  const [categoryFormService, setCategoryFormService] = useState<VisitorServiceType | ''>('');
  const [categorySearchQuery, setCategorySearchQuery] = useState('');
  const [categoryFeedback, setCategoryFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Product Form State
  const [formData, setFormData] = useState<Partial<Product>>({
    name: '', sku: '', stock: 0, hpp: 0, price: 0, categoryId: '', categoryName: '', image: '', unit: 'Pcs'
  });



  // --- PRODUCT ACTIONS ---

  const simpanProduk = async () => {
    // 1. Validasi Nama Produk
    if (!formData.name || !formData.name.trim()) {
      alert("Nama produk wajib diisi!");
      return;
    }

    // 2. Validasi Kode SKU / Barcode
    if (!formData.sku || !formData.sku.trim()) {
      alert("Kode SKU / Barcode wajib diisi! Silakan scan barcode atau gunakan tombol generate.");
      return;
    }

    // 3. Validasi Unit Usaha (Wajib dipilih unit usaha resmi)
    if (!formData.categoryId || !formData.categoryId.trim()) {
      alert("Unit usaha produk wajib dipilih! Silakan pilih salah satu unit usaha yang tersedia pada pilihan unit usaha.");
      return;
    }

    const availableCategories = categories.filter(c => c && c.name && c.name.trim().toLowerCase() !== 'umum');
    const selectedCat = availableCategories.find(c => c.id === formData.categoryId);
    if (!selectedCat || !selectedCat.name || selectedCat.name.trim().toLowerCase() === 'umum') {
      alert("Unit usaha produk yang dipilih tidak valid. Silakan pilih unit usaha resmi yang tersedia.");
      return;
    }

    // 4. Validasi Satuan Produk
    if (!formData.unit || !formData.unit.trim()) {
      alert("Satuan produk wajib diisi (Contoh: Pcs, Box, Porsi, dll)!");
      return;
    }

    // 5. Validasi Stok Awal
    if (formData.stock === undefined || formData.stock === null || isNaN(Number(formData.stock)) || Number(formData.stock) < 0) {
      alert("Stok awal wajib diisi dengan angka minimal 0!");
      return;
    }

    // Batas atas stok. Penegaknya firestore.rules; pemeriksaan di sini
    // hanya supaya pengguna tahu sebelum simpanannya ditolak server.
    //
    // Produk yang stoknya sudah terlanjur di atas batas tetap boleh
    // disimpan ASAL tidak dinaikkan — aturan di server pun begitu.
    // Tanpa pengecualian ini, produk lama berstok 500 tidak akan bisa
    // diubah namanya sekalipun.
    {
      const stokBaru = Number(formData.stock);
      const stokLama = editingId ? Number(products.find(p => p.id === editingId)?.stock ?? 0) : 0;
      if (stokBaru > BATAS_STOK_MAKSIMAL && stokBaru > stokLama) {
        alert(
          `Stok tidak boleh melebihi ${BATAS_STOK_MAKSIMAL} unit per jenis produk.\n\n`
          + `Anda mengisi ${formatNumber(stokBaru)} unit.`
          + (stokLama > BATAS_STOK_MAKSIMAL
            ? `\n\nStok produk ini sekarang ${formatNumber(stokLama)} unit — di atas batas. `
              + `Anda masih boleh menurunkannya, tapi tidak menaikkannya lagi.`
            : ''),
        );
        return;
      }
    }

    // 6. Validasi HPP (Harga Modal)
    if (formData.hpp === undefined || formData.hpp === null || isNaN(Number(formData.hpp)) || Number(formData.hpp) < 0) {
      alert("HPP (Harga Modal) wajib diisi dengan nominal angka minimal 0!");
      return;
    }

    // 7. Validasi Harga Jual (Eceran)
    if (!formData.price || isNaN(Number(formData.price)) || Number(formData.price) <= 0) {
      alert("Harga jual wajib diisi dengan nominal lebih dari Rp 0!");
      return;
    }

    // 8. Cegah produk dobel — SKU atau nama yang sama (huruf besar/kecil,
    // spasi, dan tanda baca diabaikan). Berlaku untuk tambah DAN edit:
    // mengganti nama produk menjadi nama produk lain juga membuat dobel.
    //
    // Dicek terhadap daftar TERBARU dari server, bukan daftar saat layar
    // dibuka: perangkat lain bisa saja baru menambah produk yang sama.
    // Bila server tak terjangkau, daftar di layar tetap dipakai.
    // Saat offline, daftar dari perangkat dipakai — termasuk produk yang
    // disimpan offline dan masih menunggu dikirim.
    const daftarTerbaru = await denganBatasWaktu(StorageService.getProducts(), products);
    if (!idSesiProduk.current) idSesiProduk.current = generateUUID();
    const idProduk = editingId || idSesiProduk.current;
    const dobel = cariProdukDobel(formData, [...daftarTerbaru, ...produkSesiIni.current], idProduk);
    if (dobel) {
      alert(pesanProdukDobel(dobel, formData));
      return;
    }

    const payload = {
      ...formData,
      id: idProduk,
      name: rapikanNama(formData.name),
      sku: formData.sku.trim(),
      categoryName: selectedCat.name.trim(),
      categoryId: selectedCat.id,
      image: formData.image || '',
      stock: Number(formData.stock) || 0,
      hpp: Number(formData.hpp) || 0,
      price: Number(formData.price) || 0,
      unit: formData.unit.trim()
    } as Product;

    await StorageService.saveProduct(payload);
    produkSesiIni.current = [...produkSesiIni.current.filter((p) => p.id !== payload.id), payload];
    setIsProductModalOpen(false);
    setEditingId(null);
    resetProductForm();
    beriTahuSimpan(`Produk "${payload.name}"`);
  };

  /** Offline: data aman di antrean perangkat — jangan diinput ulang. */
  const beriTahuSimpan = (apa: string) => {
    if (typeof navigator === 'undefined' || navigator.onLine !== false) return;
    setPesanSimpan(
      `${apa} tersimpan di perangkat dan akan dikirim otomatis saat internet kembali. `
      + 'Tidak perlu diinput ulang.',
    );
    setTimeout(() => setPesanSimpan(null), 10000);
  };

  const handleEditProduct = (p: Product) => {
    setFormData(p);
    setEditingId(p.id);
    setIsProductModalOpen(true);
  };

  const handleDeleteProduct = async (id: string) => {
    if (confirm('Yakin hapus produk ini?')) {
      await StorageService.deleteProduct(id);
    }
  };

  const handleGenerateCode = () => {
    setFormData({ ...formData, sku: generateSKU() });
  };

  const resetProductForm = () => {
    idSesiProduk.current = generateUUID();
    setFormData({ name: '', sku: '', stock: 0, hpp: 0, price: 0, categoryId: '', categoryName: '', image: '', unit: 'Pcs' });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      try {
        const compressed = await compressImage(file);
        setFormData({ ...formData, image: compressed });
      } catch (error) {
        console.error("Gagal memproses gambar", error);
      }
    }
  };

  const handleRemoveImage = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setFormData({ ...formData, image: '' });
  };

  // Hanya HPP yang diisi dari kalkulator; harga jual ditentukan sendiri
  // di form produk (dulu diisi otomatis dari saran harga AI).
  const handleApplyHPP = (hpp: number) => {
    setFormData(prev => ({ ...prev, hpp }));
    setIsHPPModalOpen(false);
  };

  // Helper for numeric input
  const handleNumericInput = (key: keyof Product, value: string) => {
    const numericValue = value.replace(/[^0-9]/g, '');
    setFormData({ ...formData, [key]: parseInt(numericValue) || 0 });
  };

  const simpanUnitUsaha = async () => {
    const trimmed = rapikanNama(categoryFormName);
    if (!trimmed) {
      alert('Nama unit usaha tidak boleh kosong!');
      return;
    }
    if (kunciNama(trimmed) === 'umum') {
      alert('Nama unit usaha "Umum" tidak diperbolehkan. Silakan gunakan nama unit usaha spesifik.');
      return;
    }

    // Cegah unit usaha dobel: "Kafe & Resto", "kafe  &  resto", dan
    // "Kafe-Resto" dianggap sama. Unit usaha kembar memecah laporan
    // pendapatan menjadi dua baris. Dicek terhadap daftar terbaru dari
    // server (lihat simpanProduk).
    const daftarTerbaru = await denganBatasWaktu(StorageService.getCategories(), categories);
    if (!idSesiUnit.current) idSesiUnit.current = generateUUID();
    const idUnit = editingId || idSesiUnit.current;
    const kembar = cariUnitUsahaDobel(trimmed, [...daftarTerbaru, ...unitSesiIni.current], idUnit);
    if (kembar) {
      setCategoryFeedback({
        type: 'error',
        message: `Unit usaha "${kembar.name}" sudah ada. Pakai unit usaha itu, atau beri nama yang berbeda.`,
      });
      setTimeout(() => setCategoryFeedback(null), 6000);
      return;
    }

    const isEdit = !!editingId;
    const oldCat = categories.find(c => c.id === editingId);

    await StorageService.saveCategory({
      id: idUnit,
      name: trimmed,
      ...(categoryFormGroup ? { reportGroup: categoryFormGroup } : {}),
      ...(categoryFormService ? { visitorService: categoryFormService } : {}),
    }, { baru: !isEdit });
    unitSesiIni.current = [...unitSesiIni.current.filter((c) => c.id !== idUnit), { id: idUnit, name: trimmed }];
    if (!isEdit) idSesiUnit.current = '';
    
    setCategoryFormName('');
    setCategoryFormGroup('');
    setCategoryFormService('');
    setEditingId(null);
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    setCategoryFeedback({
      type: 'success',
      message: (isEdit
        ? `Unit Usaha "${oldCat?.name}" berhasil diubah menjadi "${trimmed}" & disinkronkan ke Berita Acara!`
        : `Unit Usaha "${trimmed}" berhasil ditambahkan!`)
        + (offline
          ? ' Tersimpan di perangkat — dikirim otomatis saat internet kembali, tidak perlu diinput ulang.'
          : ''),
    });
    setTimeout(() => setCategoryFeedback(null), offline ? 10000 : 4000);
  };

  const jagaSekali = (simpan: () => Promise<void>) => async () => {
    if (kunciSimpan.current) return;
    kunciSimpan.current = true;
    setMenyimpan(true);
    try {
      await simpan();
    } finally {
      kunciSimpan.current = false;
      setMenyimpan(false);
    }
  };
  const handleSaveProduct = jagaSekali(simpanProduk);
  const handleSaveCategory = jagaSekali(simpanUnitUsaha);

  /** Data yang SUDAH terlanjur dobel, ditampilkan supaya admin merapikannya. */
  // Tanpa useMemo: React Compiler sudah memoisasi, dan daftarnya kecil.
  const unitUsahaKembar = kelompokDobel(categories, (c) => kunciNama(c.name));
  const produkKembar = kelompokProdukKembar(products);
  const bolehRapikanUnit = [UserRole.SUPERADMIN, UserRole.OWNER, UserRole.ADMIN].includes(penggunaAktif.role);
  const bolehRapikanProduk = bolehRapikanUnit || penggunaAktif.role === UserRole.WAREHOUSE;
  const kunciKelompok = (ids: string[]) => [...ids].sort().join('|');
  const jumlahProdukDi = (unitId: string) => products.filter((p) => p.categoryId === unitId).length;

  /**
   * Satukan unit usaha kembar: produk dari unit lain dipindah ke unit
   * yang dipertahankan, lalu unit lain dihapus. Urutannya penting —
   * StorageService.deleteCategory menolak unit yang masih dipakai produk.
   */
  const satukanUnitUsaha = async (kelompok: Category[], idTetap: string) => {
    const tetap = kelompok.find((c) => c.id === idTetap);
    if (!tetap) return;
    const lain = kelompok.filter((c) => c.id !== idTetap);
    const pindah = products.filter((p) => lain.some((c) => c.id === p.categoryId));
    if (!confirm(
      `Satukan ke unit usaha "${tetap.name}"?\n\n`
      + `${pindah.length} produk dipindahkan ke "${tetap.name}", lalu ${lain.length} unit usaha kembar dihapus:\n`
      + lain.map((c) => `- ${c.name}`).join('\n'),
    )) return;
    setMerapikan(kunciKelompok(kelompok.map((c) => c.id)));
    try {
      if (pindah.length > 0) {
        await StorageService.saveProductsBulk(pindah.map((p) => ({ ...p, categoryId: tetap.id, categoryName: tetap.name })));
      }
      for (const c of lain) await StorageService.deleteCategory(c.id);
    } catch (error: any) {
      alert('Gagal merapikan unit usaha: ' + (error?.message || error));
    } finally {
      setMerapikan(null);
    }
  };

  /**
   * Hapus salinan produk kembar, pertahankan satu. Stok TIDAK dijumlahkan:
   * salinan dari simpan ulang saat offline membawa stok awal yang sama,
   * dan penjualan hanya mengurangi salah satunya — admin yang memilih
   * salinan dengan stok yang benar.
   */
  const hapusSalinanProduk = async (kelompok: Product[], idTetap: string) => {
    const tetap = kelompok.find((p) => p.id === idTetap);
    if (!tetap) return;
    const lain = kelompok.filter((p) => p.id !== idTetap);
    if (!confirm(
      `Pertahankan "${tetap.name}" (SKU ${tetap.sku}, stok ${tetap.stock}) dan hapus ${lain.length} salinan lainnya?\n\n`
      + lain.map((p) => `- ${p.name} · SKU ${p.sku} · stok ${p.stock}`).join('\n')
      + '\n\nStok tidak dijumlahkan. Riwayat transaksi lama tetap utuh.',
    )) return;
    setMerapikan(kunciKelompok(kelompok.map((p) => p.id)));
    try {
      for (const p of lain) await StorageService.deleteProduct(p.id);
    } catch (error: any) {
      alert('Gagal menghapus salinan produk: ' + (error?.message || error));
    } finally {
      setMerapikan(null);
    }
  };

  const handleDeleteCategory = async (id: string) => {
    const cat = categories.find(c => c.id === id);
    const count = products.filter(p => p.categoryId === id).length;
    const confirmMsg = count > 0 
      ? `Unit Usaha "${cat?.name}" masih digunakan oleh ${count} produk.\n\nPenghapusan akan ditolak. Pindahkan produknya ke unit usaha lain terlebih dahulu.`
      : `Yakin ingin menghapus unit usaha "${cat?.name}"?`;

    if (confirm(confirmMsg)) {
      try {
        await StorageService.deleteCategory(id);
      } catch (error: any) {
        // Unit usaha yang masih dipakai produk ditolak oleh StorageService,
        // agar produk tidak menggantung menunjuk unit usaha yang hilang.
        setCategoryFeedback({ type: 'error', message: error?.message || 'Gagal menghapus unit usaha.' });
        setTimeout(() => setCategoryFeedback(null), 7000);
        return;
      }
      if (editingId === id) {
        setEditingId(null);
        setCategoryFormName('');
        setCategoryFormGroup('');
        setCategoryFormService('');
      }
      setCategoryFeedback({
        type: 'success',
        message: `Unit Usaha "${cat?.name}" berhasil dihapus.`
      });
      setTimeout(() => setCategoryFeedback(null), 3000);
    }
  };

  // --- SORTING ---
  const handleSort = (key: string) => {
    setSortConfig(current => {
      if (current?.key === key && current.direction === 'asc') {
        return { key, direction: 'desc' };
      }
      return { key, direction: 'asc' };
    });
  };

  // --- IMPORT / EXPORT ---

  const handleExport = () => {
    const showHPP = penggunaAktif.role !== UserRole.CASHIER
      && penggunaAktif.role !== UserRole.ADMIN
      && penggunaAktif.role !== UserRole.WAREHOUSE;

    const headers = ['ID', 'Nama Produk', 'SKU', 'Unit Usaha', 'Satuan', 'Stok'];
    if (showHPP) headers.push('HPP');
    headers.push('Harga Jual');

    const rows = products.map(p => {
      const row = [p.id, p.name, p.sku, p.categoryName, p.unit || 'Pcs', p.stock];
      if (showHPP) row.push(p.hpp);
      row.push(p.price);
      return row;
    });

    exportToCSV(`produk-${toCanonicalDay()}.csv`, headers, rows);
  };

  const handleExportExcel = () => {
    const showHPP = penggunaAktif.role !== UserRole.CASHIER
      && penggunaAktif.role !== UserRole.ADMIN
      && penggunaAktif.role !== UserRole.WAREHOUSE;

    const data = filteredProducts.map(p => {
      const row: any = {
        'ID': p.id,
        'Nama Produk': p.name,
        'SKU': p.sku,
        'Unit Usaha': p.categoryName,
        'Satuan': p.unit || 'Pcs',
        'Stok': p.stock,
      };
      if (showHPP) {
        row['HPP'] = p.hpp;
      }
      row['Harga Jual'] = p.price;
      return row;
    });

    // Auto-width columns
    const cols = [
      { wch: 15 }, // ID
      { wch: 30 }, // Nama
      { wch: 15 }, // SKU
      { wch: 15 }, // Unit Usaha
      { wch: 10 }, // Satuan
      { wch: 10 }, // Stok
    ];
    if (showHPP) {
      cols.push({ wch: 15 }); // HPP
    }
    cols.push(
      { wch: 15 }  // Harga Jual
    );

    exportToExcel(data, "Produk", "Daftar Produk", cols);
  };

  const handlePrint = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const showHPP = penggunaAktif.role !== UserRole.CASHIER
      && penggunaAktif.role !== UserRole.ADMIN
      && penggunaAktif.role !== UserRole.WAREHOUSE;

    const rows = filteredProducts.map(p => `
      <tr>
        <td>${p.name}</td>
        <td style="font-family: monospace; font-size: 11px;">${p.sku}</td>
        <td>${p.categoryName}</td>
        <td style="text-align: center;">${p.unit || 'Pcs'}</td>
        <td style="text-align: center;">${p.stock}</td>
        ${showHPP ? `<td style="text-align: right;">${formatIDR(p.hpp || 0)}</td>` : ''}
        <td style="text-align: right;">
          <div style="font-size: 11px;">
            <div style="color: #1d4ed8; font-weight: bold;">${formatIDR(p.price)}</div>
          </div>
        </td>
      </tr>
    `).join('');

    printWindow.document.write(`
      <html>
        <head>
          <title>Daftar Produk</title>
          <style>
            body { font-family: sans-serif; padding: 20px; }
            h2 { text-align: center; margin-bottom: 5px; }
            .subtitle { text-align: center; color: #666; font-size: 12px; margin-bottom: 20px; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; }
            th, td { border: 1px solid #000; padding: 8px; font-size: 12px; }
            th { background-color: #eee; font-weight: bold; }
          </style>
        </head>
        <body>
          <h2>Daftar Produk</h2>
          <p class="subtitle">Total: ${filteredProducts.length} produk${filterCategory !== 'ALL' ? ` - Unit Usaha: ${categories.find(c => c.id === filterCategory)?.name || 'Semua'}` : ''}</p>
          <table>
            <thead>
              <tr>
                <th>Nama Produk</th>
                <th>SKU</th>
                <th>Unit Usaha</th>
                <th>Satuan</th>
                <th>Stok</th>
                ${showHPP ? '<th>HPP (Modal)</th>' : ''}
                <th>Harga Jual</th>
              </tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>
          <script>window.print();</script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      let text = event.target?.result as string;

      // Remove BOM if present
      if (text.charCodeAt(0) === 0xFEFF) {
        text = text.slice(1);
      }

      // Split by newline, handling \r\n and \n
      const lines = text.split(/\r?\n/).filter(l => l.trim());

      if (lines.length < 2) {
        alert('Format CSV tidak valid atau kosong.');
        return;
      }

      // Detect Delimiter (priority to semicolon if more common in header)
      const firstLine = lines[0];
      const commaCount = (firstLine.match(/,/g) || []).length;
      const semiCount = (firstLine.match(/;/g) || []).length;
      const delimiter = semiCount > commaCount ? ';' : ',';

      console.log('CSV Import Debug (Products):', { delimiter, firstLine });

      // Parse Headers
      const headers = firstLine.split(delimiter).map(h => h.replace(/"/g, '').trim().toLowerCase());
      console.log('Parsed Headers (Products):', headers);

      const colMap = {
        id: headers.findIndex(h => h === 'id'),
        name: headers.findIndex(h => h.includes('nama') || h.includes('name')),
        sku: headers.findIndex(h => h.includes('sku') || h.includes('kode')),
        category: headers.findIndex(h => h.includes('unit usaha') || h.includes('category')),
        stock: headers.findIndex(h => h.includes('stok') || h.includes('stock')),
        hpp: headers.findIndex(h => h.includes('hpp') || h.includes('modal')),
        retail: headers.findIndex(h => h.includes('eceran') || h.includes('retail')),
        employee: headers.findIndex(h => h.includes('karyawan') || h.includes('employee')),
        unit: headers.findIndex(h => h.includes('satuan') || h.includes('unit')),
        wholesale: headers.findIndex(h => h.includes('grosir') || h.includes('wholesale'))
      };

      // Basic validation: Name is required
      if (colMap.name === -1) {
        alert(`Kolom "Nama Produk" tidak ditemukan dalam CSV (Delimiter terdeteksi: "${delimiter}").`);
        return;
      }

      const newProducts: Product[] = [];

      for (let i = 1; i < lines.length; i++) {
        // Robust CSV split handling quoted fields
        const rowLine = lines[i];
        const cols: string[] = [];
        let current = '';
        let inQuote = false;

        for (let j = 0; j < rowLine.length; j++) {
          const char = rowLine[j];
          if (char === '"') {
            inQuote = !inQuote;
            current += char;
          } else if (char === delimiter && !inQuote) {
            cols.push(current);
            current = '';
          } else {
            current += char;
          }
        }
        cols.push(current);

        if (cols.length < headers.length && cols.length === 1 && cols[0] === '') continue; // Skip empty rows

        const getValue = (index: number, type: 'string' | 'float' | 'int' = 'string') => {
          if (index === -1) return type === 'string' ? '' : 0;
          let val = cols[index]?.trim() || '';

          // Remove surrounding quotes if present and unescape double quotes
          if (val.startsWith('"') && val.endsWith('"')) {
            val = val.slice(1, -1).replace(/""/g, '"');
          } else {
            val = val.replace(/"/g, ''); // Fallback cleanup
          }

          if (type === 'int') return parseInt(val) || 0;
          if (type === 'float') return parseFloat(val) || 0;
          return val;
        };

        const existingId = getValue(colMap.id);
        const rawCatName = (getValue(colMap.category) as string) || '';
        const validCatName = (!rawCatName || rawCatName.trim().toLowerCase() === 'umum') ? 'TOKO SOUVENIR' : rawCatName.trim();
        const foundCat = categories.find(c => c && c.name && c.name.toLowerCase() === validCatName.toLowerCase()) || categories[0];

        newProducts.push({
          id: (existingId as string) || generateSKU(), // Use existing ID if present (update), else generate
          name: getValue(colMap.name) as string,
          sku: (getValue(colMap.sku) as string) || generateSKU(),
          categoryId: foundCat ? foundCat.id : '',
          categoryName: foundCat ? foundCat.name : validCatName,
          unit: (getValue(colMap.unit) as string) || 'Pcs',
          stock: getValue(colMap.stock, 'int') as number,
          hpp: getValue(colMap.hpp, 'float') as number,
          price: getValue(colMap.retail, 'float') as number,
          image: ''
        });
      }

      if (newProducts.length === 0) {
        alert('Tidak ada data yang dapat diproses.');
        return;
      }

      // Baris yang SKU/namanya sudah ada — di data maupun di baris
      // sebelumnya dalam berkas yang sama — dilewati, bukan ditambahkan.
      StorageService.getProducts()
        .catch(() => products)
        .then(async (terbaru) => {
          const { diterima, dilewati } = saringImporProduk(newProducts, terbaru);
          if (diterima.length > 0) await StorageService.saveProductsBulk(diterima);
          const rincian = dilewati.slice(0, 10).map((d) => `- baris ${d.baris}: ${d.nama} (${d.alasan})`).join('\n');
          alert(
            `Berhasil memproses ${diterima.length} produk (Tambah/Update).`
            + (dilewati.length
              ? `\n\n${dilewati.length} baris DILEWATI karena dobel:\n${rincian}`
                + (dilewati.length > 10 ? `\n… dan ${dilewati.length - 10} baris lainnya` : '')
              : ''),
          );
          if (diterima.length > 0) window.location.reload(); // Reload to refresh list
        });
    };
    reader.readAsText(file);
    e.target.value = ''; // Reset input
  };

  // --- RENDER ---
  // --- RENDER ---
  const filteredProducts = useMemo(() => {
    return products
      .filter(p => filterCategory === 'ALL' || p.categoryId === filterCategory)
      .filter(p => {
        if (!searchQuery.trim()) return true;
        const query = searchQuery.toLowerCase();
        return (
          p.name.toLowerCase().includes(query) ||
          p.sku.toLowerCase().includes(query) ||
          p.categoryName.toLowerCase().includes(query)
        );
      })
      .sort((a, b) => {
        if (!sortConfig) return 0;

        let aVal: any = a[sortConfig.key as keyof Product];
        let bVal: any = b[sortConfig.key as keyof Product];

        // Handle numeric vs string
        if (typeof aVal === 'string') {
          aVal = aVal.toLowerCase();
          bVal = bVal.toLowerCase();
        }

        if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
        if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
  }, [products, filterCategory, searchQuery, sortConfig]);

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

  return (
    <div className="space-y-2.5 md:space-y-6 animate-fade-in">
      {/* Header Controls */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-base md:text-2xl font-bold text-slate-800 flex items-center gap-2">
            <Package className="text-amber-600" />
            Daftar Produk & Inventaris
          </h1>
          <p className="text-slate-500 text-sm mt-1">Kelola stok barang, harga modal (HPP), harga jual eceran & grosir</p>
        </div>

        <div className="flex flex-wrap gap-2 w-full md:w-auto">
          <button onClick={() => setIsCategoryModalOpen(true)} className="flex-1 md:flex-none items-center justify-center gap-1.5 bg-white border border-slate-300 px-3.5 py-2 rounded-xl text-slate-700 hover:bg-slate-50 transition-all flex text-xs font-medium shadow-sm">
            <Tag size={15} /> Unit Usaha
          </button>

          {/* Hide Import CSV for Cashier and Warehouse */}
          {!['CASHIER', 'GUDANG'].includes(penggunaAktif.role) && (
            <label className="flex-1 md:flex-none items-center justify-center gap-1.5 bg-white border border-slate-300 px-3.5 py-2 rounded-xl text-slate-700 hover:bg-slate-50 transition-all flex text-xs font-medium shadow-sm cursor-pointer">
              <Upload size={15} /> Import CSV
              <input id="csvProductImport" name="csvProductImport" type="file" accept=".csv" className="hidden" onChange={handleImport} />
            </label>
          )}
          <button onClick={handlePrint} className="flex-1 md:flex-none items-center justify-center gap-1.5 bg-white border border-slate-300 px-3.5 py-2 rounded-xl text-slate-700 hover:bg-slate-50 transition-all flex text-xs font-medium shadow-sm">
            <Printer size={15} /> Print
          </button>
          <button onClick={handleExportExcel} className="flex-1 md:flex-none items-center justify-center gap-1.5 bg-emerald-50 border border-emerald-200 px-3.5 py-2 rounded-xl text-emerald-700 hover:bg-emerald-100 transition-all flex text-xs font-medium shadow-sm">
            <FileSpreadsheet size={15} /> Excel
          </button>
          <button onClick={handleExport} className="flex-1 md:flex-none items-center justify-center gap-1.5 bg-white border border-slate-300 px-3.5 py-2 rounded-xl text-slate-700 hover:bg-slate-50 transition-all flex text-xs font-medium shadow-sm">
            <Download size={15} /> CSV
          </button>
          {/* Hide Add Button for Warehouse */}
          {penggunaAktif.role !== UserRole.WAREHOUSE && (
            <button onClick={() => { resetProductForm(); setIsProductModalOpen(true); }} className="flex-1 md:flex-none items-center justify-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-md">
              <Plus size={16} /> Tambah Produk
            </button>
          )}
        </div>
      </div>

      {/* Ubin statistik Bento. Nilai HPP bisa mencapai delapan digit, dan
          StatTile mengecilkan fontnya sendiri mengikuti panjang teks agar
          tidak terpotong di lebar separuh layar HP. */}
      <BentoGrid>
        <StatTile
          label="Total Jenis Produk"
          value={`${products.length} item`}
          icon={Package}
          tone="primary"
          hint={`${categories.length} Unit Usaha Terdaftar`}
        />
        <StatTile
          label="Total Stok Produk"
          value={`${formatNumber(products.reduce((acc, p) => acc + (p.stock || 0), 0))} unit`}
          icon={Tag}
          tone="greenSoft"
          hint="Semua stok fisik"
        />
        <StatTile
          label="Total Aset Modal (HPP)"
          value={formatIDR(products.reduce((acc, p) => acc + ((p.hpp || 0) * (p.stock || 0)), 0))}
          icon={FileSpreadsheet}
          tone="accentSoft"
          hint="Nilai total modal stok"
        />
        <StatTile
          label="Stok Menipis (< 10)"
          value={`${formatNumber(products.filter(p => (p.stock || 0) < 10).length)} produk`}
          icon={AlertTriangle}
          tone={products.filter(p => (p.stock || 0) < 10).length > 0 ? 'red' : 'default'}
          hint="Perlu restok segera"
        />
      </BentoGrid>

      {/* Filter Category & Search Bar Container */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {/* Category Carousel Chips */}
        <div className="flex items-center gap-1.5 flex-1 overflow-hidden">
          <button
            onClick={() => scroll('left')}
            className="p-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors shrink-0"
          >
            <ChevronLeft size={16} />
          </button>

          <div
            ref={scrollContainerRef}
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-1 scroll-smooth py-1"
          >
            <button
              onClick={() => setFilterCategory('ALL')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                filterCategory === 'ALL'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              Semua ({products.length})
            </button>
            {categories.map(c => {
              const count = products.filter(p => p.categoryId === c.id).length;
              return (
                <button
                  key={c.id}
                  onClick={() => setFilterCategory(c.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                    filterCategory === c.id
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {c.name} ({count})
                </button>
              );
            })}
          </div>

          <button
            onClick={() => scroll('right')}
            className="p-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors shrink-0"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        {/* Search Input */}
        <div className="relative min-w-[240px]">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            id="productSearchMain"
            name="productSearchMain"
            type="text"
            placeholder="Cari nama produk, SKU, atau unit usaha..."
            className="w-full pl-10 pr-10 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all text-xs text-slate-800"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
              title="Hapus pencarian"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {pesanSimpan && (
        <div role="status" className="rounded-2xl border border-sky-200 bg-sky-50 p-3 text-xs font-semibold text-sky-900">
          {pesanSimpan}
        </div>
      )}

      {(unitUsahaKembar.length > 0 || produkKembar.length > 0) && (
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-3 md:p-4 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex-1 min-w-0">
            <p className="font-bold flex items-center gap-1.5">
              <AlertTriangle size={15} className="shrink-0" /> Ditemukan data dobel
            </p>
            <p className="mt-0.5">
              {[
                unitUsahaKembar.length ? `${unitUsahaKembar.length} kelompok unit usaha` : '',
                produkKembar.length ? `${produkKembar.length} kelompok produk` : '',
              ].filter(Boolean).join(' dan ')} kembar — biasanya dari simpan ulang saat internet putus.
              Rapikan supaya laporan dan stok tidak terpecah.
            </p>
          </div>
          {(bolehRapikanProduk || bolehRapikanUnit) && (
            <button
              onClick={() => setRapikanBuka(true)}
              className="shrink-0 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-sm"
            >
              Rapikan
            </button>
          )}
        </div>
      )}

      {rapikanBuka && createPortal(
        <div className="fixed inset-0 z-[99999] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 md:p-6">
          <div className="bg-white rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
            <div className="px-4 md:px-6 py-3 md:py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-800 text-base">Rapikan Data Dobel</h3>
                <p className="text-[11px] text-slate-500">Pilih satu yang dipertahankan di setiap kelompok.</p>
              </div>
              <button onClick={() => setRapikanBuka(false)} aria-label="Tutup" className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full">
                <X size={18} />
              </button>
            </div>

            <div className="overflow-y-auto p-4 md:p-6 space-y-5">
              {unitUsahaKembar.length === 0 && produkKembar.length === 0 && (
                <p className="text-sm text-emerald-700 font-semibold text-center py-6">Semua sudah rapi — tidak ada data dobel lagi.</p>
              )}

              {unitUsahaKembar.length > 0 && (
                <section className="space-y-2.5">
                  <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Unit Usaha</h4>
                  {!bolehRapikanUnit && (
                    <p className="text-[11px] text-slate-500">Hanya Admin / Owner yang dapat menyatukan unit usaha.</p>
                  )}
                  {unitUsahaKembar.map((kelompok) => {
                    const kunci = kunciKelompok(kelompok.map((c) => c.id));
                    const dipilih = pertahankan[kunci];
                    return (
                      <div key={kunci} className="rounded-xl border border-slate-200 p-3 space-y-2">
                        {kelompok.map((c) => (
                          <label key={c.id} className="flex items-center gap-2.5 text-sm cursor-pointer">
                            <input type="radio" name={kunci} checked={dipilih === c.id} disabled={!bolehRapikanUnit}
                              onChange={() => setPertahankan((x) => ({ ...x, [kunci]: c.id }))} className="accent-amber-600" />
                            <span className="font-semibold text-slate-800">{c.name}</span>
                            <span className="text-xs text-slate-500">· {jumlahProdukDi(c.id)} produk</span>
                          </label>
                        ))}
                        <button
                          disabled={!dipilih || !bolehRapikanUnit || merapikan === kunci}
                          onClick={() => satukanUnitUsaha(kelompok, dipilih)}
                          className="w-full sm:w-auto px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-bold disabled:opacity-40"
                        >
                          {merapikan === kunci ? 'Merapikan…' : 'Satukan ke unit terpilih'}
                        </button>
                      </div>
                    );
                  })}
                </section>
              )}

              {produkKembar.length > 0 && (
                <section className="space-y-2.5">
                  <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Produk</h4>
                  <p className="text-[11px] text-slate-500 leading-snug">
                    Stok tidak dijumlahkan: salinan dari simpan ulang membawa stok awal yang sama, dan penjualan hanya
                    mengurangi salah satunya. Pilih salinan yang stoknya benar. Bila sebenarnya barang berbeda,
                    tutup jendela ini dan bedakan nama/SKU-nya lewat tombol Edit.
                  </p>
                  {produkKembar.map((kelompok) => {
                    const kunci = kunciKelompok(kelompok.map((p) => p.id));
                    const dipilih = pertahankan[kunci];
                    return (
                      <div key={kunci} className="rounded-xl border border-slate-200 p-3 space-y-2">
                        {kelompok.map((p) => (
                          <label key={p.id} className="flex items-start gap-2.5 text-sm cursor-pointer">
                            <input type="radio" name={kunci} checked={dipilih === p.id} disabled={!bolehRapikanProduk}
                              onChange={() => setPertahankan((x) => ({ ...x, [kunci]: p.id }))} className="accent-amber-600 mt-1" />
                            <span className="min-w-0">
                              <span className="font-semibold text-slate-800">{p.name}</span>
                              <span className="block text-xs text-slate-500">
                                SKU {p.sku || '-'} · {p.categoryName || '-'} · stok <strong className="text-slate-700">{p.stock}</strong> · {formatIDR(p.price)}
                              </span>
                            </span>
                          </label>
                        ))}
                        <button
                          disabled={!dipilih || !bolehRapikanProduk || merapikan === kunci}
                          onClick={() => hapusSalinanProduk(kelompok, dipilih)}
                          className="w-full sm:w-auto px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-bold disabled:opacity-40"
                        >
                          {merapikan === kunci ? 'Merapikan…' : `Pertahankan terpilih, hapus ${kelompok.length - 1} salinan`}
                        </button>
                      </div>
                    );
                  })}
                </section>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Table Container */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-slate-100 font-semibold text-slate-700 text-xs flex justify-between items-center">
          <span>Daftar Produk ({filteredProducts.length})</span>
          <span className="text-emerald-700 font-bold">Total Stok Tampil: {filteredProducts.reduce((acc, p) => acc + (p.stock || 0), 0)} unit</span>
        </div>
        <div className="overflow-x-auto touch-scroll">
          <table className="w-full text-left text-xs min-w-[640px]">
            <thead className="bg-slate-50 border-b border-slate-100 text-slate-500 uppercase tracking-wider font-semibold">
              <tr>
                <th className="p-3.5 cursor-pointer hover:bg-slate-100 transition-colors" onClick={() => handleSort('name')}>
                  Produk <SortIcon column="name" sortConfig={sortConfig} />
                </th>
                <th className="p-3.5 cursor-pointer hover:bg-slate-100 transition-colors" onClick={() => handleSort('sku')}>
                  SKU / Barcode <SortIcon column="sku" sortConfig={sortConfig} />
                </th>
                <th className="p-3.5 text-center cursor-pointer hover:bg-slate-100 transition-colors" onClick={() => handleSort('stock')}>
                  Stok <SortIcon column="stock" sortConfig={sortConfig} />
                </th>
                <th className="p-3.5 cursor-pointer hover:bg-slate-100 transition-colors" onClick={() => handleSort('hpp')}>
                  HPP (Modal) <SortIcon column="hpp" sortConfig={sortConfig} />
                </th>
                <th className="p-3.5 text-center cursor-pointer hover:bg-slate-100 transition-colors" onClick={() => handleSort('unit')}>
                  Satuan <SortIcon column="unit" sortConfig={sortConfig} />
                </th>
                <th className="p-3.5 cursor-pointer hover:bg-slate-100 transition-colors" onClick={() => handleSort('price')}>
                  Harga Jual <SortIcon column="price" sortConfig={sortConfig} />
                </th>
                <th className="p-3.5 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProducts.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">Tidak ada produk yang ditemukan.</td>
                </tr>
              )}
              {visibleProducts.map(p => {
                const marginPercent = p.price > 0 && p.hpp ? Math.round(((p.price - p.hpp) / p.price) * 100) : 0;
                return (
                  <tr key={p.id} className="hover:bg-slate-50 cursor-pointer transition-colors group">
                    <td className="p-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-3">
                        {p.image && !p.image.includes('picsum.photos') ? (
                          <img src={p.image} alt="" loading="lazy" className="w-10 h-10 rounded-xl object-cover bg-slate-100 border border-slate-200 shrink-0" />
                        ) : (
                          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0 text-amber-600 font-bold">
                            <Package size={18} />
                          </div>
                        )}
                        <div>
                          <span className="font-bold text-slate-800 text-xs block">{p.name}</span>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            {p.categoryName ? (
                              <span className="text-[10px] font-semibold text-slate-500 px-1.5 py-0.5 bg-slate-100 rounded-md border border-slate-200">{p.categoryName}</span>
                            ) : null}
                            {marginPercent > 0 && (
                              <span className="text-[10px] font-extrabold text-emerald-700 px-1.5 py-0.5 bg-emerald-50 rounded-md border border-emerald-200">
                                Margin: +{marginPercent}%
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3.5 text-slate-600 font-mono text-xs font-bold whitespace-nowrap">{p.sku}</td>
                    <td className="p-3.5 text-center whitespace-nowrap">
                      <span className={`px-2.5 py-1 rounded-lg font-extrabold text-xs border ${
                        p.stock < 10 ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        {formatNumber(p.stock)}
                      </span>
                    </td>
                    <td className="p-3.5 text-slate-700 font-semibold whitespace-nowrap">{formatIDR(p.hpp || 0)}</td>
                    <td className="p-3.5 text-center text-slate-600 font-medium whitespace-nowrap">{p.unit || 'Pcs'}</td>
                    <td className="p-3.5 whitespace-nowrap">
                      <span className="text-amber-700 font-extrabold text-xs">{formatIDR(p.price)}</span>
                    </td>
                    <td className="p-3.5 text-center whitespace-nowrap">
                      {/* Actions - Block for Warehouse */}
                      {penggunaAktif.role !== UserRole.WAREHOUSE && (
                        <div className="flex items-center justify-center gap-1">
                          <button onClick={() => handleEditProduct(p)} className="p-1.5 text-amber-700 hover:bg-amber-50 rounded-lg transition-colors" title="Edit Produk">
                            <Edit2 size={15} />
                          </button>
                          <button onClick={() => handleDeleteProduct(p.id)} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors" title="Hapus Produk">
                            <Trash2 size={15} />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {/* Sentinel for Infinite Scroll */}
              {visibleProducts.length < filteredProducts.length && (
                <tr>
                  <td colSpan={7} className="p-4 text-center text-slate-400">
                    <div ref={loadMoreRef}>Memuat produk berikutnya...</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* PRODUCT MODAL */}
      {isProductModalOpen && createPortal(
        <div className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-black/40 backdrop-blur-md z-[99999] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-3 md:p-6 border-b border-slate-100 flex justify-between items-center sticky top-0 bg-white z-10">
              <h3 className="font-bold text-lg text-slate-800">{editingId ? 'Edit Produk' : 'Produk Baru'}</h3>
              <button onClick={() => setIsProductModalOpen(false)}><X size={24} className="text-slate-400 hover:text-slate-600" /></button>
            </div>
            <div className="p-3 md:p-6 grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-5">
              {/* Image Uploader */}
              <div className="col-span-2 flex justify-center relative group-container">
                <label className="relative w-full max-w-xs aspect-video bg-slate-100 border-2 border-dashed border-slate-300 rounded-xl flex flex-col items-center justify-center cursor-pointer hover:border-blue-500 group overflow-hidden">
                  {formData.image ? (
                    <img src={formData.image} className="w-full h-full object-cover" />
                  ) : (
                    <>
                      <ImageIcon className="text-slate-400 mb-2 group-hover:text-primary" size={32} />
                      <span className="text-xs text-slate-500">Upload Gambar Produk (Auto-Crop 150px)</span>
                    </>
                  )}
                  <input id="productImage" name="productImage" type="file" className="hidden" accept="image/*" onChange={handleImageUpload} />

                  {/* Overlay for Change Image */}
                  <div className={`absolute inset-0 bg-black/40 flex items-center justify-center text-white font-bold transition-opacity ${formData.image ? 'opacity-0 group-hover:opacity-100' : 'hidden'}`}>
                    Ganti Gambar
                  </div>
                </label>

                {/* Delete Button - Outside the label or absolutely positioned but handling click event carefully */}
                {formData.image && (
                  <button
                    onClick={handleRemoveImage}
                    className="absolute top-2 right-2 md:right-32 bg-white text-red-600 p-2 rounded-full shadow-lg hover:bg-red-50 z-10 transition-transform hover:scale-110"
                    title="Hapus Gambar"
                    type="button"
                  >
                    <Trash2 size={18} />
                  </button>
                )}
              </div>

              <div className="col-span-2 md:col-span-1">
                <label htmlFor="productName" className="block text-sm font-medium text-slate-700 mb-1">
                  Nama Produk <span className="text-rose-500 font-bold">*</span>
                </label>
                <input id="productName" name="productName" type="text" className="w-full border border-slate-300 p-2.5 rounded-lg focus:ring-2 focus:ring-primary outline-none" value={formData.name ?? ''} onChange={e => setFormData({ ...formData, name: e.target.value })} placeholder="Contoh: Keripik Singkong..." />
              </div>
              <div className="col-span-2 md:col-span-1">
                <label htmlFor="sku" className="block text-sm font-medium text-slate-700 mb-1">
                  Kode SKU / Barcode <span className="text-rose-500 font-bold">*</span>
                </label>
                <div className="flex gap-2">
                  <input id="sku" name="sku" type="text" className="w-full border border-slate-300 p-2.5 rounded-lg focus:ring-2 focus:ring-primary outline-none font-mono" value={formData.sku ?? ''} onChange={e => setFormData({ ...formData, sku: e.target.value })} placeholder="Scan atau ketik..." />
                  <button onClick={handleGenerateCode} className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg" title="Generate Code"><Barcode size={20} /></button>
                </div>
              </div>
              <div className="col-span-2 md:col-span-1">
                <label htmlFor="category" className="block text-sm font-medium text-slate-700 mb-1">
                  Unit Usaha <span className="text-rose-500 font-bold">*</span>
                </label>
                <select
                  id="category"
                  name="category"
                  className="w-full border border-slate-300 p-2.5 rounded-lg focus:ring-2 focus:ring-primary outline-none bg-white font-medium"
                  value={formData.categoryId ?? ''}
                  onChange={e => setFormData({ ...formData, categoryId: e.target.value })}
                >
                  <option value="">-- Pilih Unit Usaha (Wajib) --</option>
                  {categories
                    .filter(c => c && c.name && c.name.trim().toLowerCase() !== 'umum')
                    .map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="col-span-2 md:col-span-1">
                <label htmlFor="unit" className="block text-sm font-medium text-slate-700 mb-1">
                  Satuan Produk <span className="text-rose-500 font-bold">*</span>
                </label>
                <input id="unit" name="unit" type="text" className="w-full border border-slate-300 p-2.5 rounded-lg focus:ring-2 focus:ring-primary outline-none" value={formData.unit || 'Pcs'} onChange={e => setFormData({ ...formData, unit: e.target.value })} placeholder="Pcs, Box, Porsi, dll..." />
              </div>
              <div className="col-span-2 md:col-span-1">
                <label htmlFor="stock" className="block text-sm font-medium text-slate-700 mb-1">
                  Stok Awal <span className="text-rose-500 font-bold">*</span>
                  <span className="ml-1 font-normal text-slate-400">(maks {BATAS_STOK_MAKSIMAL})</span>
                </label>
                <input id="stock" name="stock" type="text" className="w-full border border-slate-300 p-2.5 rounded-lg focus:ring-2 focus:ring-primary outline-none" value={formData.stock ?? ''} onChange={e => handleNumericInput('stock', e.target.value)} />
              </div>

              <div className="col-span-2 my-2 p-4 bg-slate-50 rounded-xl border border-slate-200">
                <div className="flex items-center gap-2 mb-3">
                  <Tag size={18} className="text-primary" />
                  <p className="text-sm font-bold text-slate-800">Harga & Modal</p>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {true && (
                    <div className="col-span-2 md:col-span-2 mb-2">
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="hpp" className="block text-xs font-bold text-red-500">
                          HPP (Harga Modal) <span className="text-rose-500 font-bold">*</span>
                        </label>
                        <button onClick={(e) => { e.preventDefault(); setIsHPPModalOpen(true); }} className="text-xs bg-indigo-100 text-indigo-700 px-2 py-1 rounded-md font-bold hover:bg-indigo-200 flex items-center gap-1 transition-colors">
                          <Sparkles size={12} /> Kalkulator AI
                        </button>
                      </div>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs">Rp</span>
                        <InputNominal id="hpp" name="hpp" className="w-full border border-red-200 bg-red-50/50 p-2 pl-8 rounded-lg focus:ring-2 focus:ring-red-500 outline-none" value={formData.hpp ?? ''} onChange={d => handleNumericInput('hpp', d)} />
                      </div>
                    </div>
                  )}
                  <div className="col-span-2 md:col-span-2">
                    <label htmlFor="price" className="block text-xs font-bold text-slate-700 mb-1">
                      Harga Jual (Eceran) <span className="text-rose-500 font-bold">*</span>
                    </label>
                    <InputNominal id="price" name="price" className="w-full border border-slate-300 p-2 rounded-lg focus:ring-2 focus:ring-primary outline-none font-semibold text-slate-900" value={formData.price ?? ''} onChange={d => handleNumericInput('price', d)} />
                  </div>
                </div>
              </div>

              <div className="col-span-2 text-[11px] text-slate-500 flex items-center gap-1 bg-amber-50/80 p-2.5 rounded-lg border border-amber-200/60">
                <span className="text-amber-700 font-bold">Catatan:</span> Semua kolom bertanda bintang merah (<span className="text-rose-600 font-bold">*</span>) wajib diisi lengkap sebelum produk disimpan.
              </div>
            </div>
            <div className="p-3 md:p-6 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
              <button onClick={() => setIsProductModalOpen(false)} className="px-5 py-2.5 text-slate-600 hover:bg-slate-200 rounded-lg font-medium">Batal</button>
              <button onClick={handleSaveProduct} disabled={menyimpan} className="px-5 py-2.5 bg-primary text-white rounded-lg font-semibold hover:bg-primary-hover shadow-lg shadow-primary/20 disabled:opacity-60 disabled:cursor-wait">{menyimpan ? 'Menyimpan…' : 'Simpan Produk'}</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* CATEGORY MODAL */}
      {isCategoryModalOpen && createPortal(
        <div className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-slate-950/60 backdrop-blur-md z-[99999] flex items-center justify-center p-4 overflow-y-auto animate-fadeIn">
          <div className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl border border-slate-100 flex flex-col max-h-[90vh]">
            
            {/* Modal Header */}
            <div className="p-3 md:p-5 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex justify-between items-center relative overflow-hidden">
              <div className="flex items-center gap-3 z-10">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-400">
                  <Tag size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-lg text-white flex items-center gap-2">
                    Kelola Unit Usaha
                    <span className="text-xs bg-amber-500/20 text-amber-300 font-semibold px-2.5 py-0.5 rounded-full border border-amber-400/30">
                      {categories.length} Unit Usaha
                    </span>
                  </h3>
                  <p className="text-xs text-slate-300">
                    Tambah, ubah nama, dan sinkronkan unit usaha ke seluruh sistem
                  </p>
                </div>
              </div>
              <button 
                onClick={() => {
                  setIsCategoryModalOpen(false);
                  setEditingId(null);
                  setCategoryFormName('');
                  setCategorySearchQuery('');
                  setCategoryFeedback(null);
                }}
                className="text-slate-400 hover:text-white p-2 rounded-xl hover:bg-white/10 transition-all z-10"
              >
                <X size={20} />
              </button>
            </div>

            {/* Notification / Feedback Banner */}
            {categoryFeedback && (
              <div className={`p-3 text-xs font-semibold px-5 flex items-center gap-2 transition-all ${
                categoryFeedback.type === 'success' ? 'bg-emerald-50 text-emerald-800 border-b border-emerald-100' : 'bg-rose-50 text-rose-800 border-b border-rose-100'
              }`}>
                <Check size={16} className="text-emerald-600 shrink-0" />
                <span>{categoryFeedback.message}</span>
              </div>
            )}

            {/* Input Form Card */}
            <div className="p-3 md:p-5 bg-slate-50 border-b border-slate-200/80">
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="newCategoryName" className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  {editingId ? (
                    <>
                      <Edit2 size={13} className="text-amber-600" />
                      <span>Ubah Nama Unit Usaha</span>
                    </>
                  ) : (
                    <>
                      <Plus size={14} className="text-primary" />
                      <span>Tambah Unit Usaha Baru</span>
                    </>
                  )}
                </label>
                {editingId && (
                  <button
                    onClick={() => {
                      setEditingId(null);
                      setCategoryFormName('');
                      setCategoryFormGroup('');
                      setCategoryFormService('');
                    }}
                    className="text-xs text-slate-500 hover:text-slate-800 underline font-medium"
                  >
                    Batal Edit
                  </button>
                )}
              </div>

              <div className="flex gap-2">
                <input 
                  id="newCategoryName" 
                  name="newCategoryName" 
                  type="text" 
                  autoFocus
                  className="flex-1 border border-slate-300 bg-white p-2.5 px-3.5 rounded-xl text-sm font-medium text-slate-800 placeholder-slate-400 focus:ring-2 focus:ring-primary focus:border-primary outline-none transition-all shadow-2xs" 
                  value={categoryFormName} 
                  onChange={e => setCategoryFormName(e.target.value)} 
                  placeholder={editingId ? "Ketik nama unit usaha baru..." : "Contoh: Tiket Masuk, Kafe & Resto, dsb..."} 
                  onKeyDown={e => e.key === 'Enter' && handleSaveCategory()} 
                />
              </div>

              {/* Penyetelan makna unit usaha. Dibiarkan kosong berarti sistem
                  menebak dari nama, persis seperti perilaku sebelumnya. */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2.5">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                    Unit Usaha di SIK-REP
                  </label>
                  <select
                    value={categoryFormGroup}
                    onChange={e => setCategoryFormGroup(e.target.value as CategoryReportGroup | '')}
                    className="w-full border border-slate-300 bg-white p-2 px-3 rounded-xl text-xs font-medium text-slate-700 outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="">Tebak dari nama (bawaan)</option>
                    {Object.values(CategoryReportGroup).map(g => (
                      <option key={g} value={g}>{REPORT_GROUP_LABEL[g]}</option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                    {categoryFormGroup
                      ? 'Kode ini yang dikirim ke SIK-REP, jadi tetap sama walau namanya diubah.'
                      : `Saat ini terbaca sebagai: ${
                          categoryFormName.trim()
                            ? REPORT_GROUP_LABEL[legacyGroupFromName(categoryFormName) ?? CategoryReportGroup.LAINNYA]
                            : '—'
                        }`}
                  </p>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                    Menandakan Kunjungan Tamu
                  </label>
                  <select
                    value={categoryFormService}
                    onChange={e => setCategoryFormService(e.target.value as VisitorServiceType | '')}
                    className="w-full border border-slate-300 bg-white p-2 px-3 rounded-xl text-xs font-medium text-slate-700 outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="">Tebak dari nama (bawaan)</option>
                    {Object.values(VisitorServiceType).map(t => (
                      <option key={t} value={t}>{VISITOR_SERVICE_LABEL[t]}</option>
                    ))}
                  </select>
                  {(() => {
                    const lama = categories.find(c => c.id === editingId)?.visitorService;
                    return lama && !adalahLayananKunjungan(lama) && !categoryFormService ? (
                      <p className="text-[10px] text-amber-700 mt-1 leading-snug">
                        Dulu disetel ke <strong>{labelLayanan(lama)}</strong>, jenis yang sudah dihapus —
                        penjualannya tidak dihitung sebagai kunjungan. Pilih Tiket Masuk atau Tarif
                        Masuk bila unit usaha ini memang dijual per orang.
                      </p>
                    ) : null;
                  })()}
                  <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                    {categoryFormService
                      ? 'Penjualan unit usaha ini memunculkan pendataan pengunjung (1 qty = 1 orang).'
                      : `Saat ini terbaca sebagai: ${
                          categoryFormName.trim() && legacyVisitorServiceFromName(categoryFormName)
                            ? VISITOR_SERVICE_LABEL[legacyVisitorServiceFromName(categoryFormName)!]
                            : 'bukan kunjungan'
                        }`}
                  </p>
                </div>
              </div>

              <div className="flex gap-2 mt-2.5">
                <button 
                  onClick={handleSaveCategory} 
                  disabled={menyimpan}
                  className={`px-4 py-2.5 text-white rounded-xl font-bold text-sm shadow-md transition-all flex items-center gap-1.5 shrink-0 disabled:opacity-60 disabled:cursor-wait ${
                    editingId 
                      ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/20' 
                      : 'bg-primary hover:bg-primary-hover shadow-primary/20'
                  }`}
                >
                  {editingId ? (
                    <>
                      <Check size={16} /> Simpan
                    </>
                  ) : (
                    <>
                      <Plus size={16} /> Tambah
                    </>
                  )}
                </button>
              </div>

              {editingId && (
                <div className="mt-2 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2 flex items-center gap-1.5">
                  <Sparkles size={13} className="shrink-0 text-amber-600" />
                  <span>
                    Perubahan nama akan otomatis memperbarui produk terkait, arsip draf, dan lembar Berita Acara.
                  </span>
                </div>
              )}
            </div>

            {/* Search Filter Bar */}
            <div className="px-5 pt-3 pb-2 flex items-center gap-2 border-b border-slate-100">
              <div className="relative flex-1">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input 
                  type="text"
                  placeholder="Cari unit usaha..."
                  value={categorySearchQuery}
                  onChange={e => setCategorySearchQuery(e.target.value)}
                  className="w-full pl-9 pr-8 py-1.5 bg-slate-100/70 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 placeholder-slate-400 outline-none focus:bg-white focus:ring-1 focus:ring-primary"
                />
                {categorySearchQuery && (
                  <button 
                    onClick={() => setCategorySearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            {/* Categories List */}
            <div className="flex-1 overflow-y-auto p-3 md:p-5 space-y-2 max-h-[340px]">
              {categories
                .filter(c => !categorySearchQuery.trim() || c.name.toLowerCase().includes(categorySearchQuery.toLowerCase().trim()))
                .map((c, idx) => {
                  const productCount = products.filter(p => p.categoryId === c.id || p.categoryName === c.name).length;
                  const isCurrentlyEditing = editingId === c.id;

                  return (
                    <div 
                      key={c.id} 
                      className={`flex justify-between items-center border p-3 rounded-xl transition-all ${
                        isCurrentlyEditing 
                          ? 'border-amber-400 bg-amber-50/50 shadow-sm ring-1 ring-amber-300' 
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-xs'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1 pr-2">
                        <span className="w-6 h-6 rounded-lg bg-slate-100 text-slate-500 text-xs font-mono font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-slate-800 text-sm block truncate">
                            {c.name}
                          </span>
                          <span className="text-[11px] text-slate-400 flex items-center gap-1 font-medium">
                            <Package size={11} className="text-slate-400 inline" /> {productCount} Produk terhubung
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button 
                          onClick={() => { 
                            setCategoryFormName(c.name);
                            setCategoryFormGroup(c.reportGroup || '');
                            // Jenis yang sudah dihapus (Paket Tour, Sewa Kostum, …)
                            // tidak ada di pilihan; ditampilkan sebagai bawaan,
                            // dengan catatan di bawah pemilihnya.
                            setCategoryFormService(adalahLayananKunjungan(c.visitorService) ? c.visitorService : '');
                            setEditingId(c.id); 
                          }} 
                          className={`p-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
                            isCurrentlyEditing
                              ? 'bg-amber-600 text-white'
                              : 'text-slate-600 hover:text-primary hover:bg-primary/10'
                          }`}
                          title="Ubah Nama Unit Usaha"
                        >
                          <Edit2 size={14} />
                          <span className="hidden sm:inline">Ubah</span>
                        </button>
                        <button 
                          onClick={() => handleDeleteCategory(c.id)} 
                          className="text-slate-400 hover:text-red-600 hover:bg-red-50 p-1.5 rounded-lg transition-colors"
                          title="Hapus Unit Usaha"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}

              {categories.length === 0 && (
                <div className="text-center py-8 text-slate-400">
                  <Tag size={32} className="mx-auto mb-2 opacity-40" />
                  <p className="text-sm font-medium">Belum ada unit usaha yang ditambahkan.</p>
                </div>
              )}
            </div>

            {/* Modal Footer Note */}
            <div className="p-3 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between px-5">
              <span className="flex items-center gap-1.5">
                <Sparkles size={13} className="text-amber-500" />
                <span>Otomatis sinkron dengan POS & Berita Acara</span>
              </span>
              <button 
                onClick={() => {
                  setIsCategoryModalOpen(false);
                  setEditingId(null);
                  setCategoryFormName('');
                  setCategorySearchQuery('');
                  setCategoryFeedback(null);
                }}
                className="px-3.5 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold rounded-lg text-xs transition-colors"
              >
                Tutup
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

      {/* HPP Calculator Modal */}
      <HPPCalculatorModal
        isOpen={isHPPModalOpen}
        onClose={() => setIsHPPModalOpen(false)}
        productName={formData.name || ''}
        onApply={handleApplyHPP}
      />
    </div>
  );
};