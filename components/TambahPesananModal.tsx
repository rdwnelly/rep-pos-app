import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Minus, Trash2, X, Search, PlusCircle, Lock } from 'lucide-react';
import { useData } from '../hooks/useData';
import { StorageService } from '../services/storage';
import {
  CartItem, PaymentMethod, PaymentStatus, Product, Transaction,
  TransactionType, User, UserRole,
} from '../types';
import { formatIDR, generateId, toCanonicalDate } from '../utils';
import { periksaBon } from '../utils/batasBon';
import { fakturRevisi, gabungItem, hitungTambahan, selisihStok } from '../utils/tambahanPesanan';
import { useCetakStruk } from '../hooks/useCetakStruk';

import { InputNominal } from './InputNominal';
/**
 * Tambah Pesanan (Add-on Order / Reopen) — pop-up.
 *
 * Struknya SUDAH dipilih oleh layar yang memanggil (Riwayat & Utang,
 * Riwayat Pelanggan), jadi di sini tidak ada langkah memilih struk.
 * Yang tersisa cuma dua pertanyaan: barang apa yang ditambahkan, dan
 * kekurangannya dibayar bagaimana.
 *
 * Catatan yang menentukan bentuknya:
 *
 *   - Semua pesan tampil DI DALAM pop-up, bukan lewat alert(). Peramban
 *     boleh menolak memunculkan dialog, dan penolakan yang tak terlihat
 *     membuat tombolnya tampak tidak melakukan apa-apa.
 *
 *   - Dirender lewat createPortal ke <body>. Div akar setiap layar
 *     memakai `animate-fade-in`, yang meninggalkan `transform` menetap
 *     dan menjadikannya containing block bagi anak `position: fixed`.
 *     Tanpa portal, pop-up ini tidak akan terlihat. Lihat
 *     tailwind.config.js dan tests/guard-modal-portal.ts.
 */

const BOLEH_SEMUA = [UserRole.SUPERADMIN, UserRole.OWNER, UserRole.ADMIN];

type Pesan = { type: 'error' | 'info'; message: string } | null;

interface Props {
  transaksi: Transaction;
  currentUser: User;
  onTutup: () => void;
  /** Dipanggil setelah tersimpan, dengan dokumen transaksi yang baru. */
  onTersimpan?: (tx: Transaction) => void;
}

export const TambahPesananModal: React.FC<Props> = ({
  transaksi, currentUser, onTutup, onTersimpan,
}) => {
  const products = useData(() => StorageService.getProducts(), [], 'products') || [];
  const banks = useData(() => StorageService.getBanks(), [], 'banks') || [];
  const storeSettings = useData(() => StorageService.getStoreSettings(), [], 'store_settings');
  const transaksiTerutang = useData(
    () => StorageService.getOutstandingTransactions(), [], 'transactions') || [];
  const { cetakStruk } = useCetakStruk(storeSettings);

  const [cari, setCari] = useState('');
  const [tambahan, setTambahan] = useState<CartItem[]>([]);
  const [metode, setMetode] = useState<PaymentMethod>(PaymentMethod.CASH);
  const [nominalManual, setNominalManual] = useState<string | null>(null);
  const [bankId, setBankId] = useState('');
  const [menyimpan, setMenyimpan] = useState(false);
  const [pesan, setPesan] = useState<Pesan>(null);
  const [bonDisetujui, setBonDisetujui] = useState(false);

  /**
   * Aturan Firestore hanya mengizinkan non-admin mengubah transaksi yang
   * cashierId-nya dirinya sendiri. Dicegat di sini dengan penjelasan,
   * bukan dibiarkan sampai tombol simpan lalu ditolak server dengan
   * "Missing or insufficient permissions".
   */
  const boleh = transaksi.type !== TransactionType.RETURN
    && (BOLEH_SEMUA.includes(currentUser.role) || transaksi.cashierId === currentUser.id);

  const itemLama = (transaksi.items ?? []) as CartItem[];
  const { subtotalLama, subtotalBaru, diskon, totalBaru, sudahDibayar, kekurangan } =
    hitungTambahan(transaksi, tambahan);

  /** Piutang yang sudah ada pada struk ini sebelum ada tambahan. */
  const sisaLama = Math.max(0, (Number(transaksi.totalAmount) || 0) - sudahDibayar);

  const otomatisPenuh = metode === PaymentMethod.TRANSFER || metode === PaymentMethod.QRIS;
  const nominalTampil = nominalManual ?? String(kekurangan);
  const bayar = otomatisPenuh
    ? kekurangan
    : (parseFloat(nominalTampil.replace(/[^0-9]/g, '')) || 0);
  const totalDibayar = sudahDibayar + bayar;
  const metodeBonTerpilih = metode === PaymentMethod.BON || metode === PaymentMethod.TEMPO;

  const hasilCari = (() => {
    const q = cari.trim().toLowerCase();
    if (!q) return [] as Product[];
    return products
      .filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
      .slice(0, 8);
  })();

  const stokTerpakai = (id: string) =>
    tambahan.filter((i) => i.id === id).reduce((j, i) => j + i.qty, 0);

  const tambahBarang = (p: Product) => {
    setPesan(null);
    if (!p.price) {
      setPesan({ type: 'error', message: `Harga "${p.name}" masih 0 — tidak bisa ditambahkan.` });
      return;
    }
    // Stok dicek terhadap produk SAAT INI, bukan terhadap angka yang
    // menempel di item struk lama — itu potret saat barang dijual.
    if (stokTerpakai(p.id) >= p.stock) {
      setPesan({ type: 'error', message: `Stok "${p.name}" tersisa ${p.stock}.` });
      return;
    }
    setTambahan((prev) => {
      const ada = prev.find((i) => i.id === p.id && i.finalPrice === p.price);
      if (ada) {
        return prev.map((i) =>
          i.id === p.id && i.finalPrice === p.price ? { ...i, qty: i.qty + 1 } : i);
      }
      return [...prev, { ...p, qty: 1, finalPrice: p.price }];
    });
  };

  const ubahQty = (idx: number, delta: number) => {
    const item = tambahan[idx];
    if (!item) return;
    setPesan(null);
    if (item.qty + delta <= 0) {
      setTambahan((prev) => prev.filter((_, i) => i !== idx));
      return;
    }
    // Di luar updater: fungsi updater harus murni, React memanggilnya
    // dua kali di mode ketat.
    const stok = products.find((p) => p.id === item.id)?.stock ?? item.stock;
    if (delta > 0 && stokTerpakai(item.id) + delta > stok) {
      setPesan({ type: 'error', message: `Stok "${item.name}" tersisa ${stok}.` });
      return;
    }
    setTambahan((prev) => prev.map((i, k) => (k === idx ? { ...i, qty: i.qty + delta } : i)));
  };

  /** Seluruh isinya dalam try: tidak ada jalur yang gagal tanpa pesan. */
  const simpan = async () => {
    setPesan(null);
    const tolak = (message: string) => setPesan({ type: 'error', message });

    try {
      if (tambahan.length === 0) {
        tolak('Belum ada barang tambahan.');
        return;
      }

      const kurang = tambahan
        .map((i) => ({ i, stok: products.find((p) => p.id === i.id)?.stock ?? 0 }))
        .filter(({ i, stok }) => stokTerpakai(i.id) > stok);
      if (kurang.length) {
        tolak('Stok tidak cukup — '
          + kurang.map(({ i, stok }) => `${i.name}: diminta ${stokTerpakai(i.id)}, stok ${stok}`).join('; '));
        return;
      }

      if (metode === PaymentMethod.TRANSFER && !bankId) {
        tolak('Pilih rekening bank tujuan transfer dulu.');
        return;
      }
      if (!metodeBonTerpilih && !otomatisPenuh && totalDibayar < totalBaru) {
        tolak(`Pembayaran kurang ${formatIDR(totalBaru - totalDibayar)}. `
          + 'Naikkan nominal bayar, atau pilih BON / Hutang.');
        return;
      }
      if (metodeBonTerpilih && bayar > kekurangan) {
        tolak(`Untuk BON, nominal bayar tidak boleh melebihi ${formatIDR(kekurangan)}.`);
        return;
      }

      const putusan = periksaBon({
        metode,
        totalAmount: totalBaru,
        amountPaid: totalDibayar,
        pelanggan: { customerId: transaksi.customerId, customerName: transaksi.customerName },
        transaksiTerutang,
        kecualikanId: transaksi.id,
      });
      if (putusan?.keputusan === 'tolak') {
        tolak(putusan.pesan);
        return;
      }
      // Persetujuan dua langkah, bukan confirm() yang bisa diblokir dan
      // mengembalikan false tanpa suara.
      if (putusan?.keputusan === 'peringatan' && !bonDisetujui) {
        setPesan({ type: 'info', message: `${putusan.pesan}\n\nTekan "Simpan" sekali lagi untuk melanjutkan.` });
        setBonDisetujui(true);
        return;
      }

      const { revisi, faktur } = fakturRevisi(transaksi);
      const bank = banks.find((b) => b.id === bankId);
      const status = totalDibayar >= totalBaru
        ? PaymentStatus.PAID
        : totalDibayar > 0 ? PaymentStatus.PARTIAL : PaymentStatus.UNPAID;

      const riwayat = bayar > 0
        ? [...(transaksi.paymentHistory || []), {
            id: generateId(),
            date: toCanonicalDate(),
            amount: bayar,
            method: metode,
            bankId: bankId || undefined,
            bankName: bank?.bankName,
            note: `Tambahan Pesanan (${faktur})`,
          }]
        : (transaksi.paymentHistory || []);

      // cashierId, date, dan type TIDAK diubah: aturan Firestore menolak
      // update non-admin yang menggeser ketiganya, dan itulah yang
      // menjaga jejak struk asal.
      const txBaru: Transaction = {
        ...transaksi,
        items: gabungItem(itemLama, tambahan),
        subtotal: subtotalBaru,
        discount: diskon,
        discountType: 'FIXED',
        discountAmount: diskon,
        totalAmount: totalBaru,
        amountPaid: totalDibayar,
        change: totalDibayar - totalBaru,
        paymentStatus: status,
        paymentMethod: metode,
        bankId: bankId || transaksi.bankId,
        bankName: bank?.bankName || transaksi.bankName,
        invoiceNumber: faktur,
        revisionCount: revisi,
        paymentHistory: riwayat,
        updatedAt: new Date().toISOString(),
      };

      setMenyimpan(true);
      // selisihStok(), bukan isi struk gabungan: yang mengurangi stok
      // hanya barang yang baru ditambahkan.
      await StorageService.tambahPesananTransaksi(txBaru, selisihStok(tambahan));

      onTersimpan?.(txBaru);
      try {
        await cetakStruk(txBaru, { bankName: bank?.bankName, qrisCode: bank?.qrisCode });
      } catch (e) {
        console.error('Tersimpan tetapi gagal dicetak:', e);
      }
      onTutup();
    } catch (e: any) {
      console.error('Gagal menyimpan tambahan pesanan:', e);
      const izin = e?.code === 'permission-denied'
        || /insufficient permissions/i.test(String(e?.message ?? ''));
      setPesan({
        type: 'error',
        message: izin
          ? 'DITOLAK server. Struk ini dibuat kasir lain — hanya pembuatnya atau Admin yang boleh menambahnya.'
          : `Gagal menyimpan: ${e?.message || e?.code || 'penyebab tidak diketahui'}.`,
      });
    } finally {
      setMenyimpan(false);
    }
  };

  const baris = 'flex justify-between items-center gap-2';
  const nadaPesan = pesan?.type === 'error'
    ? 'bg-rose-50 border-rose-300 text-rose-700'
    : 'bg-amber-50 border-amber-300 text-amber-800';

    /*
   * z-[1000000] — lapisan PALING ATAS di aplikasi ini.
   *
   * Pop-up ini dibuka DARI modal "Detail Transaksi" (z-[99999]), dan
   * ia satu-satunya modal yang muncul di atas modal lain. Dipasang di
   * z-[60] seperti modal biasa, ia terbuka tapi tersembunyi utuh di
   * balik modal induknya — di layar tampak seperti tombol yang tidak
   * berfungsi.
   *
   * Angkanya setinggi ini karena aplikasi ini sudah punya modal di
   * z-[999999] (Kalkulator HPP, Pendataan Pengunjung). Angka-angka itu
   * hasil tumpukan sejarah, bukan rancangan; yang dijaga hanya
   * urutannya, dan urutan itu diperiksa tests/guard-modal-portal.ts.
   */
  return createPortal(
    <div className="fixed inset-0 z-[1000000] flex items-center justify-center p-3 md:p-4 bg-slate-900/50 backdrop-blur-sm animate-fade-in">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden">

        <div className="px-4 py-3 bg-slate-900 text-white flex justify-between items-center shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <PlusCircle size={18} className="text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-bold text-sm leading-tight">Tambah Pesanan</h3>
              <p className="text-[11px] text-slate-300 truncate font-mono">
                {transaksi.invoiceNumber || transaksi.id.substring(0, 8)}
              </p>
            </div>
          </div>
          <button onClick={onTutup} className="text-slate-400 hover:text-white p-1" aria-label="Tutup">
            <X size={18} />
          </button>
        </div>

        {!boleh ? (
          <div className="p-5 text-center space-y-3">
            <Lock className="w-8 h-8 mx-auto text-rose-400" />
            <p className="text-sm font-semibold text-slate-700">
              {transaksi.type === TransactionType.RETURN
                ? 'Transaksi RETUR tidak bisa ditambah pesanan.'
                : `Struk ini dibuat oleh ${transaksi.cashierName || 'kasir lain'}. Hanya pembuatnya atau Admin yang boleh menambahnya.`}
            </p>
            <button onClick={onTutup} className="px-4 py-2 bg-slate-200 text-slate-700 rounded-xl text-sm font-bold">
              Tutup
            </button>
          </div>
        ) : (
          <>
            <div className="p-4 space-y-3 overflow-y-auto text-xs md:text-sm">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-1">
                <div className={baris}>
                  <span className="text-slate-500">Pelanggan</span>
                  <span className="font-bold text-slate-800 truncate">
                    {transaksi.customerName || 'Pelanggan Umum'}
                    {transaksi.tableNumber ? ` · Meja ${transaksi.tableNumber}` : ''}
                  </span>
                </div>
                <div className={baris}>
                  <span className="text-slate-500">Sudah dibayar</span>
                  <span className="font-bold text-emerald-700">{formatIDR(sudahDibayar)}</span>
                </div>
                {sisaLama > 0 && (
                  <div className={baris}>
                    <span className="text-slate-500">Sisa piutang struk ini</span>
                    <span className="font-bold text-rose-600">{formatIDR(sisaLama)}</span>
                  </div>
                )}
              </div>

              {/*
                * Rincian barang yang SUDAH dipesan, bukan hanya jumlah
                * jenisnya. Tanpa ini kasir harus menutup pop-up, membuka
                * detail transaksi untuk melihat isi pesanannya, lalu
                * membuka pop-up ini lagi — padahal justru daftar itulah
                * yang dipakai memutuskan apa yang perlu ditambah.
                *
                * Terkunci: diubah di sini tidak boleh, karena barangnya
                * sudah keluar dan nominalnya sudah masuk pembayaran.
                */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-2.5 py-2 bg-slate-100 flex items-center gap-1.5">
                  <Lock size={12} className="text-slate-500 shrink-0" />
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                    Sudah dipesan · {itemLama.length} jenis barang
                  </span>
                </div>
                {itemLama.length === 0 ? (
                  <p className="px-2.5 py-2.5 text-slate-500">
                    Struk ini tidak punya rincian barang.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-36 overflow-y-auto">
                    {itemLama.map((i, idx) => (
                      <div key={`${i.id}-${idx}`} className="px-2.5 py-2 flex justify-between items-center gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-700 truncate">{i.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {formatIDR(Number(i.finalPrice) || 0)} × {i.qty}
                          </div>
                        </div>
                        <span className="font-bold text-slate-600 shrink-0">
                          {formatIDR((Number(i.finalPrice) || 0) * (Number(i.qty) || 0))}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="px-2.5 py-2 bg-slate-50 border-t border-slate-200 flex justify-between items-center">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                    Subtotal pesanan lama
                  </span>
                  <span className="font-bold text-slate-800">{formatIDR(subtotalLama)}</span>
                </div>
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  id="cariBarangTambahan"
                  name="cariBarangTambahan"
                  value={cari}
                  onChange={(e) => setCari(e.target.value)}
                  placeholder="Cari barang yang ditambahkan…"
                  className="w-full border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 outline-none focus:ring-2 focus:ring-slate-400"
                />
              </div>

              {hasilCari.length > 0 && (
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-40 overflow-y-auto">
                  {hasilCari.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => tambahBarang(p)}
                      disabled={p.stock <= 0}
                      className="w-full text-left p-2.5 flex justify-between items-center gap-2 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <span className="min-w-0">
                        <span className="block font-semibold text-slate-800 truncate">{p.name}</span>
                        <span className="block text-[11px] text-slate-500">
                          {formatIDR(p.price)} · stok {p.stock}
                        </span>
                      </span>
                      <Plus size={16} className="shrink-0 text-slate-500" />
                    </button>
                  ))}
                </div>
              )}

              {tambahan.length === 0 ? (
                <p className="text-center text-slate-500 py-3">Belum ada barang tambahan.</p>
              ) : (
                <div className="divide-y divide-slate-100 border-y border-slate-100">
                  {tambahan.map((i, idx) => (
                    <div key={`${i.id}-${i.finalPrice}-${idx}`} className="py-2 flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-800 truncate">{i.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {formatIDR(i.finalPrice)} × {i.qty} = {formatIDR(i.finalPrice * i.qty)}
                        </div>
                      </div>
                      <button onClick={() => ubahQty(idx, -1)} className="w-7 h-7 grid place-items-center rounded-lg bg-slate-100 hover:bg-slate-200" aria-label="Kurangi">
                        <Minus size={14} />
                      </button>
                      <span className="w-6 text-center font-bold">{i.qty}</span>
                      <button onClick={() => ubahQty(idx, 1)} className="w-7 h-7 grid place-items-center rounded-lg bg-slate-100 hover:bg-slate-200" aria-label="Tambah">
                        <Plus size={14} />
                      </button>
                      <button
                        onClick={() => setTambahan((prev) => prev.filter((_, k) => k !== idx))}
                        className="w-7 h-7 grid place-items-center rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                        aria-label="Hapus"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="bg-slate-900 text-white rounded-xl p-3 space-y-1">
                <div className={baris}>
                  <span className="text-slate-300">Total baru</span>
                  <span className="font-bold">{formatIDR(totalBaru)}</span>
                </div>
                <div className={`${baris} pt-1 border-t border-white/15`}>
                  <span className="text-amber-300 font-bold uppercase text-[11px]">Kekurangan</span>
                  <span className="text-lg font-extrabold text-amber-300">{formatIDR(kekurangan)}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Metode</span>
                  <select
                    id="metodeTambahan"
                    name="metodeTambahan"
                    value={metode}
                    onChange={(e) => {
                      const m = e.target.value as PaymentMethod;
                      setMetode(m);
                      setPesan(null);
                      setNominalManual(m === PaymentMethod.BON ? '0' : null);
                    }}
                    className="w-full border border-slate-300 rounded-xl px-2.5 py-2.5 bg-white outline-none focus:ring-2 focus:ring-slate-400"
                  >
                    <option value={PaymentMethod.CASH}>Tunai</option>
                    <option value={PaymentMethod.TRANSFER}>Transfer</option>
                    <option value={PaymentMethod.QRIS}>QRIS</option>
                    <option value={PaymentMethod.BON}>BON / Hutang</option>
                  </select>
                </label>
                <label className="block">
                  <span className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Bayar</span>
                  <InputNominal
                    id="bayarTambahan"
                    name="bayarTambahan"
                    value={otomatisPenuh ? String(kekurangan) : nominalTampil}
                    onChange={(d) => { setNominalManual(d); setPesan(null); }}
                    disabled={otomatisPenuh}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2.5 outline-none focus:ring-2 focus:ring-slate-400 disabled:opacity-60"
                  />
                </label>
              </div>

              {(metode === PaymentMethod.TRANSFER || metode === PaymentMethod.QRIS) && (
                <label className="block">
                  <span className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Rekening</span>
                  <select
                    id="bankTambahan"
                    name="bankTambahan"
                    value={bankId}
                    onChange={(e) => setBankId(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-2.5 py-2.5 bg-white outline-none focus:ring-2 focus:ring-slate-400"
                  >
                    <option value="">— pilih —</option>
                    {banks.map((b) => <option key={b.id} value={b.id}>{b.bankName}</option>)}
                  </select>
                </label>
              )}

              {pesan && (
                <div
                  role="status"
                  aria-live="polite"
                  className={`rounded-xl border px-3 py-2.5 font-semibold whitespace-pre-line leading-relaxed ${nadaPesan}`}
                >
                  {pesan.message}
                </div>
              )}
            </div>

            <div className="p-3 bg-slate-50 border-t border-slate-200 flex gap-2 shrink-0">
              <button
                onClick={onTutup}
                disabled={menyimpan}
                className="px-4 py-2.5 bg-slate-200 text-slate-700 rounded-xl font-bold hover:bg-slate-300 disabled:opacity-50 text-sm"
              >
                Batal
              </button>
              <button
                onClick={simpan}
                disabled={menyimpan || tambahan.length === 0}
                className="flex-1 px-4 py-2.5 bg-primary text-white rounded-xl font-bold hover:bg-primary-hover disabled:opacity-50 text-sm"
              >
                {menyimpan ? 'Menyimpan…' : bonDisetujui ? 'Simpan — lanjutkan BON' : 'Simpan & Cetak'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};
