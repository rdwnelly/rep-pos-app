import React from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { BankAccount } from '../types';
import { formatIDR } from '../utils';
import { PaymentQRCode } from './ui/PaymentQRCode';

interface QrisPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  amount: number;
  bank: BankAccount | undefined;
  storeName?: string;
  accent?: 'primary' | 'orange';
}

/**
 * Modal QRIS Pembayaran yang responsif untuk layar HP maupun desktop.
 * Di HP: header dan tombol "Konfirmasi Sukses" tetap tersemat rapi agar
 * tidak terpotong, sementara area QR bisa digulir bila layar sangat pendek.
 */
export const QrisPaymentModal: React.FC<QrisPaymentModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  amount,
  bank,
  storeName,
  accent = 'primary',
}) => {
  if (!isOpen || !bank) return null;

  const amountColor = accent === 'orange' ? 'text-orange-600' : 'text-primary';

  return createPortal(
    <div className="fixed inset-0 top-0 left-0 right-0 bottom-0 bg-slate-900/95 backdrop-blur-md z-[10000] flex items-center justify-center p-2.5 md:p-8 animate-fade-in">
      <div className="bg-white rounded-2xl md:rounded-[2rem] w-full max-w-4xl max-h-[94dvh] md:max-h-[90vh] shadow-2xl overflow-hidden flex flex-col md:flex-row relative animate-scale-in">
        {/* Header khusus HP agar tombol tutup tidak menumpuk di atas kartu QR */}
        <div className="md:hidden flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-100 bg-white shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-800 leading-tight">Selesaikan Pembayaran</h3>
            <p className="text-[10px] text-slate-500 truncate">Tunjukkan layar ini kepada pelanggan untuk dipindai.</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Tutup"
            className="p-1.5 -mr-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 rounded-full transition-colors shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tombol tutup desktop */}
        <button
          onClick={onClose}
          aria-label="Tutup"
          className="hidden md:flex absolute top-4 right-4 p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 rounded-full transition-colors z-10"
        >
          <X size={24} />
        </button>

        {/* Sisi Kiri (di HP area tengah yang dapat digulir): QR Code */}
        <div className="flex-1 min-h-0 overflow-y-auto md:overflow-visible w-full md:w-1/2 bg-slate-50 p-2.5 md:p-6 flex flex-col items-center justify-start md:justify-center border-b md:border-b-0 md:border-r border-slate-200">
          <div className="w-full max-w-[340px] md:max-w-[320px] mx-auto">
            <PaymentQRCode
              amount={amount}
              bank={bank}
              storeName={storeName}
              size={280}
            />
          </div>
        </div>

        {/* Sisi Kanan (di HP footer tetap di bawah): Total & Konfirmasi */}
        <div className="w-full md:w-1/2 px-3.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] md:p-12 flex flex-col justify-center bg-white shrink-0 border-t md:border-t-0 border-slate-100">
          <h3 className="hidden md:block text-3xl font-black text-slate-800 mb-2">Selesaikan Pembayaran</h3>
          <p className="hidden md:block text-slate-500 mb-10 text-lg">Mohon tunjukkan layar ini kepada pelanggan untuk dipindai.</p>

          <div className="flex items-center justify-between gap-2 mb-2 md:block md:mb-12">
            <p className="text-[10px] md:text-sm font-bold text-slate-400 uppercase tracking-wider md:mb-2">Total Tagihan</p>
            <p className={`text-lg md:text-5xl font-black ${amountColor} whitespace-nowrap`}>{formatIDR(amount)}</p>
          </div>

          <button
            onClick={onConfirm}
            className="w-full py-2.5 md:py-5 bg-emerald-500 text-white rounded-xl md:rounded-2xl font-bold shadow-lg shadow-emerald-500/25 hover:bg-emerald-600 hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center justify-center gap-2 md:gap-3 text-sm md:text-xl cursor-pointer"
          >
            Konfirmasi Sukses <Printer size={28} className="size-4 md:size-7" />
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
