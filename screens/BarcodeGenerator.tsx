import React, { useEffect, useState } from 'react';
import { useData } from '../hooks/useData';
import { StorageService } from '../services/storage';
import { Product } from '../types';
import { AlertTriangle, Barcode, Printer, Search, Settings2, X } from 'lucide-react';
import { formatIDR } from '../utils';
import {
  UKURAN_LABEL, OPSI_ISI_BAWAAN, MAKS_PER_PRODUK, MAKS_TOTAL,
  barcodeUntukSku, skuGanda, tataLetak, buatHtmlCetak, ukuranKertas, labelPerHalaman, masalahUkuran,
  type UkuranLabel, type OpsiIsi, type ItemLabel,
} from '../utils/labelBarcode';
import { cetakLewatIframe } from '../utils/cetakIframe';

/*
 * Cetak Label & Barcode Produk.
 *
 * Semua perhitungan (format barcode, quiet zone, ukuran milimeter, tata
 * letak halaman) ada di utils/labelBarcode.ts dan diuji di
 * tests/label-barcode.ts. Layar ini hanya memilih produk, mengatur
 * ukuran, menampilkan pratinjau, dan memanggil cetak.
 */

const KUNCI_SIMPAN = 'rep_label_barcode_v1';
const KUSTOM_BAWAAN: UkuranLabel = {
  id: 'kustom', nama: 'Ukuran kustom', jenis: 'gulungan', lebar: 50, tinggi: 30,
  kolom: 1, baris: 1, margin: { atas: 0, kiri: 0 }, jarak: { kolom: 0, baris: 0 },
};

interface Tersimpan { ukuranId: string; kustom: UkuranLabel; isi: OpsiIsi }

const bacaTersimpan = (): Tersimpan => {
  const bawaan: Tersimpan = { ukuranId: UKURAN_LABEL[0].id, kustom: KUSTOM_BAWAAN, isi: OPSI_ISI_BAWAAN };
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(KUNCI_SIMPAN) : null;
    if (!raw) return bawaan;
    const v = JSON.parse(raw);
    return {
      ukuranId: typeof v.ukuranId === 'string' ? v.ukuranId : bawaan.ukuranId,
      kustom: { ...KUSTOM_BAWAAN, ...(v.kustom || {}), id: 'kustom' },
      isi: { ...OPSI_ISI_BAWAAN, ...(v.isi || {}) },
    };
  } catch {
    return bawaan;
  }
};

const MM_KE_PX = 96 / 25.4;
const LEBAR_PRATINJAU = 320;

type Pesan = { jenis: 'galat' | 'info'; teks: string } | null;

export const BarcodeGenerator: React.FC = () => {
  const products = useData(() => StorageService.getProducts(), [], 'products') || [];

  const [awal] = useState(bacaTersimpan);
  const [ukuranId, setUkuranId] = useState(awal.ukuranId);
  const [kustom, setKustom] = useState<UkuranLabel>(awal.kustom);
  const [isi, setIsi] = useState<OpsiIsi>(awal.isi);
  const [lewati, setLewati] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [kategori, setKategori] = useState('');
  const [antrian, setAntrian] = useState<{ productId: string; count: number }[]>([]);
  const [drafJumlah, setDrafJumlah] = useState<Record<string, string>>({});
  const [yakinKosongkan, setYakinKosongkan] = useState(false);
  const [pesan, setPesan] = useState<Pesan>(null);

  // Pengaturan ukuran dan isi label diingat per perangkat — biasanya satu
  // perangkat memang tersambung ke satu jenis printer/kertas label.
  useEffect(() => {
    try {
      localStorage.setItem(KUNCI_SIMPAN, JSON.stringify({ ukuranId, kustom, isi }));
    } catch {
      /* penyimpanan penuh/dimatikan — pengaturan hanya berlaku sesi ini */
    }
  }, [ukuranId, kustom, isi]);

  const ukuran: UkuranLabel = ukuranId === 'kustom' ? kustom : (UKURAN_LABEL.find((u) => u.id === ukuranId) || UKURAN_LABEL[0]);
  const galatUkuran = masalahUkuran(ukuran);
  const kertas = ukuranKertas(ukuran);
  const perHalaman = labelPerHalaman(ukuran);

  const ganda = skuGanda(products);
  /** Masalah yang membuat label produk ini TIDAK boleh dicetak. */
  const masalahProduk = (p: Product): string | null => {
    const bc = barcodeUntukSku(p.sku);
    if (!bc.ok) return bc.alasan;
    const lain = ganda.get(p.id);
    if (lain) return `SKU sama dengan ${lain.join(', ')} — Kasir bisa memasukkan produk yang salah`;
    return null;
  };
  /** Peringatan kerapatan/tinggi barcode untuk ukuran label terpilih. */
  const cekTataLetak = (p: Product) => {
    const bc = barcodeUntukSku(p.sku);
    return bc.ok ? tataLetak(ukuran, bc.pola.length, isi) : null;
  };

  const daftarKategori = [...new Set(products.map((p) => p.categoryName).filter(Boolean))].sort();
  const q = searchQuery.trim().toLowerCase();
  const filteredProducts = products.filter((p) =>
    (!kategori || p.categoryName === kategori) &&
    (!q || p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q)),
  );

  // Produk dibaca ulang dari data terbaru, bukan salinan saat ditambahkan:
  // harga yang baru diubah di menu Produk langsung ikut ke label.
  const antrianHidup = antrian
    .map((a) => ({ ...a, product: products.find((p) => p.id === a.productId) }))
    .filter((a): a is { productId: string; count: number; product: Product } => !!a.product);
  const totalLabel = antrianHidup.reduce((s, a) => s + a.count, 0);
  const jumlahHalaman = totalLabel === 0 ? 0 : Math.ceil((totalLabel + (ukuran.jenis === 'lembar' ? Math.min(lewati, perHalaman - 1) : 0)) / perHalaman);

  const batasi = (n: number) => Math.max(1, Math.min(MAKS_PER_PRODUK, Math.floor(n) || 1));

  const tambah = (p: Product) => {
    setPesan(null);
    setYakinKosongkan(false);
    setAntrian((prev) => prev.some((a) => a.productId === p.id)
      ? prev.map((a) => a.productId === p.id ? { ...a, count: batasi(a.count + 1) } : a)
      : [...prev, { productId: p.id, count: 1 }]);
  };
  const ubahJumlah = (id: string, n: number) => {
    setAntrian((prev) => prev.map((a) => a.productId === id ? { ...a, count: batasi(n) } : a));
  };
  const hapus = (id: string) => setAntrian((prev) => prev.filter((a) => a.productId !== id));
  const pilihSemua = () => {
    setAntrian((prev) => {
      const ada = new Set(prev.map((a) => a.productId));
      return [...prev, ...filteredProducts.filter((p) => !ada.has(p.id) && !masalahProduk(p)).map((p) => ({ productId: p.id, count: 1 }))];
    });
  };
  const semuaSesuaiStok = () => {
    setAntrian((prev) => prev.map((a) => {
      const p = products.find((x) => x.id === a.productId);
      return { ...a, count: batasi(p?.stock ?? 1) };
    }));
  };
  const kosongkan = () => {
    if (!yakinKosongkan) { setYakinKosongkan(true); return; }
    setAntrian([]);
    setYakinKosongkan(false);
  };

  const keItem = (p: Product): ItemLabel => ({ name: p.name, sku: p.sku, harga: formatIDR(p.price), satuan: p.unit || 'Pcs' });

  const handlePrint = () => {
    setPesan(null);
    if (galatUkuran) { setPesan({ jenis: 'galat', teks: `Ukuran label belum benar: ${galatUkuran}` }); return; }
    if (totalLabel === 0) return;
    if (totalLabel > MAKS_TOTAL) {
      setPesan({ jenis: 'galat', teks: `Maksimal ${MAKS_TOTAL} label sekali cetak (sekarang ${totalLabel}). Cetak bertahap.` });
      return;
    }
    const bermasalah = antrianHidup.filter((a) => masalahProduk(a.product) || cekTataLetak(a.product)?.kritis);
    if (bermasalah.length) {
      setPesan({ jenis: 'galat', teks: `Label untuk ${bermasalah.map((a) => a.product.name).join(', ')} tidak akan terbaca scanner. Perbaiki atau keluarkan dari antrian dulu.` });
      return;
    }
    const items = antrianHidup.flatMap((a) => Array<ItemLabel>(a.count).fill(keItem(a.product)));
    try {
      cetakLewatIframe(buatHtmlCetak(items, ukuran, isi, { lewati }));
      setPesan({ jenis: 'info', teks: `Dialog cetak dibuka: ${totalLabel} label, ${jumlahHalaman} ${ukuran.jenis === 'lembar' ? 'lembar A4' : 'halaman label'}. Pilih printer yang benar dan atur skala ke 100% / "Actual size".` });
    } catch (e) {
      setPesan({ jenis: 'galat', teks: e instanceof Error ? e.message : 'Gagal membuka dialog cetak.' });
    }
  };

  // Pratinjau: halaman pertama persis seperti yang akan dicetak.
  const contoh = products.find((p) => !masalahProduk(p));
  const itemPratinjau: ItemLabel[] = antrianHidup.length
    ? antrianHidup.flatMap((a) => Array<ItemLabel>(Math.min(a.count, perHalaman)).fill(keItem(a.product))).slice(0, perHalaman)
    : [contoh ? keItem(contoh) : { name: 'Contoh Produk', sku: 'REP-001', harga: formatIDR(25000), satuan: 'Pcs' }];
  const htmlPratinjau = galatUkuran ? '' : buatHtmlCetak(itemPratinjau, ukuran, isi, { pratinjau: true, lewati });
  const pxLebar = (kertas.lebar + 8) * MM_KE_PX;
  const pxTinggi = (kertas.tinggi + 8) * MM_KE_PX;
  const skala = Math.min(2, LEBAR_PRATINJAU / pxLebar);

  const ubahKustom = (patch: Partial<UkuranLabel>) => setKustom((k) => ({ ...k, ...patch }));
  const angka = (v: string) => (v === '' ? 0 : Number(v.replace(',', '.')));

  const kelasInput = 'w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20';
  const kelasCentang = 'flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none';

  return (
    <div className="space-y-3 md:space-y-5 animate-fade-in p-2 md:p-0">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-base md:text-2xl font-bold text-slate-800 flex items-center gap-2">
            <Barcode className="text-amber-600" />
            Cetak Label & Barcode Produk
          </h1>
          <p className="text-slate-500 text-sm mt-1">Pilih ukuran kertas label, pilih produk, lalu cetak. Barcode berisi SKU produk dan bisa langsung di-scan di Kasir.</p>
        </div>
        <div className="flex flex-wrap gap-2 w-full md:w-auto">
          {antrianHidup.length > 0 && (
            <button
              onClick={kosongkan}
              onBlur={() => setYakinKosongkan(false)}
              className={`flex-1 md:flex-none inline-flex items-center justify-center gap-1.5 border px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${yakinKosongkan ? 'bg-rose-600 border-rose-600 text-white' : 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'}`}
            >
              <X size={15} /> {yakinKosongkan ? 'Ketuk lagi untuk mengosongkan' : 'Kosongkan Antrian'}
            </button>
          )}
          <button
            onClick={handlePrint}
            disabled={totalLabel === 0}
            className="flex-1 md:flex-none inline-flex items-center justify-center gap-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-md"
          >
            <Printer size={16} /> Cetak {totalLabel > 0 ? `${totalLabel} Label` : ''}
          </button>
        </div>
      </div>

      {pesan && (
        <div role={pesan.jenis === 'galat' ? 'alert' : 'status'} className={`flex items-start gap-2 p-3 rounded-xl border text-xs ${pesan.jenis === 'galat' ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
          {pesan.jenis === 'galat' && <AlertTriangle size={15} className="shrink-0 mt-0.5" />}
          <span className="flex-1">{pesan.teks}</span>
          <button onClick={() => setPesan(null)} className="p-0.5 opacity-60 hover:opacity-100" aria-label="Tutup pesan"><X size={14} /></button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-5">
        {/* Pengaturan */}
        <section className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-200 p-3 md:p-5 space-y-4">
          <h2 className="font-bold text-slate-800 text-sm flex items-center gap-2"><Settings2 size={16} className="text-amber-600" /> Pengaturan Label</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="ukuranLabel" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">Ukuran kertas label</label>
              <select id="ukuranLabel" className={kelasInput} value={ukuranId} onChange={(e) => { setUkuranId(e.target.value); setLewati(0); }}>
                <optgroup label="Printer label thermal (gulungan)">
                  {UKURAN_LABEL.filter((u) => u.jenis === 'gulungan').map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}
                </optgroup>
                <optgroup label="Kertas stiker A4 (printer biasa)">
                  {UKURAN_LABEL.filter((u) => u.jenis === 'lembar').map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}
                </optgroup>
                <option value="kustom">Ukuran kustom…</option>
              </select>
              <p className="text-[11px] text-slate-400 mt-1">
                Kertas {kertas.lebar} × {kertas.tinggi} mm · {perHalaman} label per {ukuran.jenis === 'lembar' ? 'lembar' : 'baris'}
              </p>
            </div>

            {ukuran.jenis === 'lembar' && (
              <div>
                <label htmlFor="lewatiLabel" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">Lewati label terpakai</label>
                <input
                  id="lewatiLabel" type="number" min={0} max={perHalaman - 1} className={kelasInput}
                  value={lewati || ''} placeholder="0"
                  onChange={(e) => setLewati(Math.max(0, Math.min(perHalaman - 1, Math.floor(angka(e.target.value)) || 0)))}
                />
                <p className="text-[11px] text-slate-400 mt-1">Untuk lembar stiker yang sebagian sudah dipakai. Hitung dari kiri atas.</p>
              </div>
            )}
          </div>

          {ukuranId === 'kustom' && (
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
              <div className="flex flex-wrap gap-2">
                {(['gulungan', 'lembar'] as const).map((j) => (
                  <button key={j} type="button" onClick={() => ubahKustom(j === 'lembar' ? { jenis: j } : { jenis: j, baris: 1, margin: { atas: 0, kiri: kustom.margin.kiri }, jarak: { kolom: kustom.jarak.kolom, baris: 0 } })}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${kustom.jenis === j ? 'bg-amber-600 border-amber-600 text-white' : 'bg-white border-slate-300 text-slate-600'}`}>
                    {j === 'gulungan' ? 'Gulungan thermal' : 'Lembar A4'}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {([
                  ['Lebar label (mm)', kustom.lebar, (v: number) => ubahKustom({ lebar: v })],
                  ['Tinggi label (mm)', kustom.tinggi, (v: number) => ubahKustom({ tinggi: v })],
                  ['Kolom', kustom.kolom, (v: number) => ubahKustom({ kolom: Math.floor(v) })],
                  ...(kustom.jenis === 'lembar' ? [['Baris', kustom.baris, (v: number) => ubahKustom({ baris: Math.floor(v) })]] : []),
                  ['Margin kiri (mm)', kustom.margin.kiri, (v: number) => ubahKustom({ margin: { ...kustom.margin, kiri: v } })],
                  ...(kustom.jenis === 'lembar' ? [['Margin atas (mm)', kustom.margin.atas, (v: number) => ubahKustom({ margin: { ...kustom.margin, atas: v } })]] : []),
                  ['Jarak antar kolom (mm)', kustom.jarak.kolom, (v: number) => ubahKustom({ jarak: { ...kustom.jarak, kolom: v } })],
                  ...(kustom.jenis === 'lembar' ? [['Jarak antar baris (mm)', kustom.jarak.baris, (v: number) => ubahKustom({ jarak: { ...kustom.jarak, baris: v } })]] : []),
                ] as [string, number, (v: number) => void][]).map(([label, nilai, set]) => (
                  <label key={label} className="block">
                    <span className="block text-[10px] font-semibold text-slate-500 mb-1">{label}</span>
                    <input type="number" step="0.1" min={0} className={kelasInput} value={nilai} onChange={(e) => set(Math.max(0, angka(e.target.value)))} />
                  </label>
                ))}
              </div>
              {galatUkuran && <p className="text-xs text-rose-700 flex items-center gap-1.5"><AlertTriangle size={13} /> {galatUkuran}</p>}
            </div>
          )}

          <fieldset>
            <legend className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">Isi label</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {([
                ['tampilNama', 'Nama produk'],
                ['tampilHarga', 'Harga & satuan'],
                ['tampilKode', 'Kode di bawah barcode'],
                ['garisPotong', 'Garis bantu potong (kertas polos)'],
              ] as [keyof OpsiIsi, string][]).map(([k, label]) => (
                <label key={k} className={kelasCentang}>
                  <input type="checkbox" className="w-4 h-4 accent-amber-600" checked={isi[k]} onChange={(e) => setIsi((v) => ({ ...v, [k]: e.target.checked }))} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </section>

        {/* Pratinjau */}
        <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-3 md:p-5 flex flex-col">
          <h2 className="font-bold text-slate-800 text-sm mb-1">Pratinjau</h2>
          <p className="text-[11px] text-slate-400 mb-3">
            {antrianHidup.length ? 'Halaman pertama, sesuai yang akan dicetak.' : 'Contoh label. Tambahkan produk untuk melihat hasil cetak.'}
          </p>
          <div className="flex-1 flex items-start justify-center overflow-hidden rounded-xl bg-slate-100 min-h-[140px]">
            {htmlPratinjau ? (
              <div style={{ width: pxLebar * skala, height: pxTinggi * skala }}>
                <iframe
                  title="Pratinjau label"
                  srcDoc={htmlPratinjau}
                  sandbox=""
                  style={{ width: pxLebar, height: pxTinggi, border: 0, transform: `scale(${skala})`, transformOrigin: '0 0' }}
                />
              </div>
            ) : (
              <p className="text-xs text-rose-600 p-4">Pratinjau muncul setelah ukuran label benar.</p>
            )}
          </div>
        </section>

        {/* Katalog */}
        <section className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-200 p-3 md:p-5 flex flex-col h-[560px]">
          <div className="flex flex-col sm:flex-row gap-2 mb-3">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                id="productSearch" type="text"
                placeholder="Cari nama produk atau SKU…"
                className="w-full pl-10 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none text-xs text-slate-800"
                value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button onClick={() => setSearchQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1" aria-label="Hapus pencarian"><X size={14} /></button>
              )}
            </div>
            {daftarKategori.length > 1 && (
              <select aria-label="Filter kategori" className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 sm:w-44" value={kategori} onChange={(e) => setKategori(e.target.value)}>
                <option value="">Semua kategori</option>
                {daftarKategori.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            )}
            {filteredProducts.length > 0 && (
              <button onClick={pilihSemua} className="px-3.5 py-2 bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200 rounded-xl text-xs font-bold shrink-0">
                + Pilih Semua ({filteredProducts.filter((p) => !masalahProduk(p)).length})
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto pr-1 space-y-2">
            {filteredProducts.length === 0 ? (
              <div className="text-center text-slate-400 py-16 text-xs">Tidak ada produk ditemukan.</div>
            ) : filteredProducts.map((p) => {
              const dalam = antrian.find((a) => a.productId === p.id);
              const masalah = masalahProduk(p);
              const tl = masalah ? null : cekTataLetak(p);
              return (
                <div key={p.id} className={`flex items-center justify-between gap-3 p-3 border rounded-xl transition-all ${masalah ? 'border-rose-100 bg-rose-50/40' : 'border-slate-100 hover:border-amber-200 hover:bg-slate-50/80'}`}>
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 text-xs truncate">{p.name}</div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500 mt-0.5">
                      <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 font-bold">{p.sku || '—'}</span>
                      <span>Stok: {p.stock} {p.unit || 'Pcs'}</span>
                      <span className="font-bold text-amber-700">{formatIDR(p.price)}</span>
                    </div>
                    {masalah && <p className="text-[10px] text-rose-700 mt-1 flex items-start gap-1"><AlertTriangle size={11} className="shrink-0 mt-px" /> {masalah}. Perbaiki SKU di menu Produk.</p>}
                    {tl?.peringatan && <p className={`text-[10px] mt-1 flex items-start gap-1 ${tl.kritis ? 'text-rose-700' : 'text-amber-700'}`}><AlertTriangle size={11} className="shrink-0 mt-px" /> {tl.peringatan}</p>}
                  </div>
                  <button
                    onClick={() => tambah(p)}
                    disabled={!!masalah}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${dalam ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100' : 'bg-amber-600 text-white hover:bg-amber-700 shadow-sm'}`}
                  >
                    {dalam ? `+1 (${dalam.count})` : 'Tambah'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Antrian */}
        <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-3 md:p-5 flex flex-col h-[560px]">
          <div className="flex justify-between items-center mb-3 pb-3 border-b border-slate-100">
            <h2 className="font-bold text-slate-800 text-sm flex items-center gap-2"><Printer size={16} className="text-amber-600" /> Antrian Cetak</h2>
            {antrianHidup.length > 0 && (
              <button onClick={semuaSesuaiStok} className="text-[11px] font-bold text-amber-700 hover:underline" title="Jumlah label setiap produk = stoknya saat ini">
                Semua sesuai stok
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
            {antrianHidup.length === 0 ? (
              <div className="text-center text-slate-400 py-20 text-xs">Belum ada produk dipilih.<br />Ketuk <strong>Tambah</strong> pada produk.</div>
            ) : antrianHidup.map(({ product: p, count }) => {
              const masalah = masalahProduk(p);
              const tl = masalah ? null : cekTataLetak(p);
              return (
                <div key={p.id} className={`p-3 rounded-xl border space-y-2 ${masalah || tl?.kritis ? 'bg-rose-50 border-rose-200' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <span className="font-bold text-xs text-slate-800 block truncate">{p.name}</span>
                      <span className="text-[10px] font-mono text-slate-500">{p.sku} · {formatIDR(p.price)}</span>
                    </div>
                    <button onClick={() => hapus(p.id)} className="p-1 text-slate-400 hover:text-rose-600" aria-label={`Keluarkan ${p.name} dari antrian`}><X size={15} /></button>
                  </div>
                  {(masalah || tl?.kritis) && <p className="text-[10px] text-rose-700">{masalah || tl?.peringatan}</p>}
                  <div className="flex items-center justify-between pt-1 border-t border-slate-200/60 text-xs">
                    <button onClick={() => ubahJumlah(p.id, p.stock)} className="text-[10px] font-semibold text-slate-500 hover:text-amber-700" title="Jumlah label = stok saat ini">
                      = stok ({p.stock})
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => ubahJumlah(p.id, count - 1)} disabled={count <= 1} className="w-7 h-7 flex items-center justify-center bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-100 font-bold disabled:opacity-40" aria-label="Kurangi">−</button>
                      <input
                        type="number" inputMode="numeric" min={1} max={MAKS_PER_PRODUK}
                        aria-label={`Jumlah label ${p.name}`}
                        className="w-14 text-center font-bold text-xs bg-white border border-slate-300 rounded-lg py-1 outline-none focus:border-amber-500"
                        value={drafJumlah[p.id] ?? String(count)}
                        onChange={(e) => {
                          const v = e.target.value;
                          // Boleh kosong sementara mengetik; angka disimpan saat sah.
                          setDrafJumlah((d) => ({ ...d, [p.id]: v }));
                          if (v !== '' && Number(v) >= 1) ubahJumlah(p.id, Number(v));
                        }}
                        onBlur={() => setDrafJumlah((d) => { const n = { ...d }; delete n[p.id]; return n; })}
                      />
                      <button onClick={() => ubahJumlah(p.id, count + 1)} disabled={count >= MAKS_PER_PRODUK} className="w-7 h-7 flex items-center justify-center bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-100 font-bold disabled:opacity-40" aria-label="Tambah">+</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex justify-between text-xs font-bold text-slate-700">
              <span>{totalLabel} label</span>
              <span className="text-slate-500 font-semibold">{jumlahHalaman} {ukuran.jenis === 'lembar' ? 'lembar A4' : 'halaman'}</span>
            </div>
            <button
              onClick={handlePrint}
              disabled={totalLabel === 0}
              className="w-full py-2.5 bg-amber-600 text-white rounded-xl font-bold hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 shadow-md text-xs"
            >
              <Printer size={16} /> Cetak {totalLabel} Label Barcode
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
