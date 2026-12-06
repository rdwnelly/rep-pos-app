"use client";

import React, { useEffect, useState } from 'react';
import { AlertOctagon, RotateCcw, Trash2, ChevronDown } from 'lucide-react';
import { jurnalTransaksi, type EntriJurnal } from '../services/jurnalTransaksi';
import { StorageService } from '../services/storage';
import { formatDate, formatIDR } from '../utils';

/**
 * Peringatan merah untuk transaksi yang DITOLAK server setelah kasir
 * sudah melihat "berhasil" (struk tercetak). Tanpa ini transaksinya
 * hanya lenyap dari laporan — uang QR/transfer sudah masuk, catatannya
 * tidak ada. Tampil di semua layar dan bertahan setelah refresh, sampai
 * dicatat ulang atau sengaja dibuang.
 */
export const TransaksiTertolakBanner: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [daftar, setDaftar] = useState<EntriJurnal[]>([]);
  const [rinci, setRinci] = useState(false);
  const [proses, setProses] = useState<string | null>(null);

  useEffect(() => {
    const lepas = jurnalTransaksi.dengarkan(setDaftar);
    // Tulisan dari sesi sebelumnya (tab ditutup sebelum server menjawab)
    // dinilai setelah antrean offline terkirim.
    StorageService.periksaJurnalSesiLalu().catch(() => {});
    return lepas;
  }, []);

  const tertolak = daftar.filter((e) => e.status === 'ditolak');
  if (tertolak.length === 0) return null;

  const catatUlang = async (e: EntriJurnal) => {
    setProses(e.id);
    try {
      const { sudahAda, stokDilewati } = await StorageService.catatUlangTransaksi(e.tx);
      alert(
        sudahAda
          ? 'Transaksi ini ternyata sudah tercatat di server. Peringatannya dihapus.'
          : 'Transaksi berhasil dicatat ulang dan sudah masuk laporan.'
            + (stokDilewati.length
              ? '\n\nStok barang berikut TIDAK dipotong — periksa saat cek stok:\n'
                + stokDilewati.map((s) => `- ${s}`).join('\n')
              : ''),
      );
    } catch (err) {
      const pesan = err instanceof Error ? err.message : String(err);
      alert(`Belum berhasil dicatat ulang.\n\n${pesan}\n\nPeringatan tetap ditampilkan; coba lagi nanti atau hubungi admin.`);
    } finally {
      setProses(null);
    }
  };

  const buang = (e: EntriJurnal) => {
    if (!confirm(
      `Buang transaksi ${e.tx.invoiceNumber || ''} ${formatIDR(e.tx.totalAmount)}?\n\n`
      + 'Pilih ini HANYA bila transaksinya memang batal / tamu tidak jadi membayar, '
      + 'atau sudah diinput ulang lewat Kasir. Transaksi yang dibuang tidak bisa dipulihkan.',
    )) return;
    jurnalTransaksi.buang(e.id);
  };

  return (
    <div
      role="alert"
      className={`mb-2.5 md:mb-4 rounded-xl md:rounded-2xl border-2 border-rose-400 bg-rose-50 text-rose-900 shadow-sm print:hidden ${className}`}
    >
      <div className="flex items-start gap-2 md:gap-3 p-2.5 md:p-3.5">
        <AlertOctagon size={18} className="shrink-0 mt-0.5 text-rose-600" />
        <div className="min-w-0 flex-1">
          <p className="text-xs md:text-sm font-extrabold leading-snug">
            {tertolak.length} transaksi TIDAK TERCATAT — ditolak server setelah struk tercetak
          </p>
          <p className="text-[11px] md:text-xs text-rose-800/90 leading-snug mt-0.5">
            Uangnya mungkin sudah diterima. Tekan <b>Catat ulang</b> supaya masuk laporan.
          </p>

          <ul className="mt-2 space-y-1.5">
            {tertolak.map((e) => (
              <li key={e.id} className="rounded-lg bg-white/70 border border-rose-200 p-2 md:p-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] md:text-xs">
                  <span className="font-bold">{e.tx.invoiceNumber || e.id.slice(0, 8)}</span>
                  <span className="text-rose-800/80">{formatDate(e.tx.date)}</span>
                  <span className="font-semibold">{e.tx.paymentMethod}{e.tx.bankName ? ` · ${e.tx.bankName}` : ''}</span>
                  <span className="font-extrabold">{formatIDR(e.tx.totalAmount)}</span>
                  <span className="text-rose-800/80 truncate">· {e.tx.cashierName}</span>
                </div>
                {rinci && (
                  <div className="mt-1 text-[11px] md:text-xs text-rose-800/90 leading-snug">
                    <p>{(e.tx.items || []).map((it) => `${it.name} ×${it.qty}`).join(', ')}</p>
                    <p className="italic mt-0.5">{e.pesan}</p>
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  <button
                    type="button"
                    disabled={proses === e.id}
                    onClick={() => catatUlang(e)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-600 text-white text-[11px] md:text-xs font-bold hover:bg-rose-700 disabled:opacity-60 transition-colors"
                  >
                    <RotateCcw size={12} /> {proses === e.id ? 'Mencatat…' : 'Catat ulang'}
                  </button>
                  <button
                    type="button"
                    onClick={() => buang(e)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-rose-300 text-[11px] md:text-xs font-semibold hover:bg-rose-100 transition-colors"
                  >
                    <Trash2 size={12} /> Buang
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <button
            type="button"
            onClick={() => setRinci((v) => !v)}
            className="mt-2 inline-flex items-center gap-1 text-[11px] md:text-xs font-semibold text-rose-700 hover:underline"
          >
            <ChevronDown size={12} className={rinci ? 'rotate-180 transition-transform' : 'transition-transform'} />
            {rinci ? 'Sembunyikan rincian' : 'Lihat barang & alasan'}
          </button>
        </div>
      </div>
    </div>
  );
};
