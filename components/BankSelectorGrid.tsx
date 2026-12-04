import React, { useMemo } from 'react';
import { CheckCircle2, CreditCard, QrCode } from 'lucide-react';
import { BankAccount } from '../types';

interface BankSelectorGridProps {
  banks: BankAccount[];
  selectedBankId: string;
  onSelect: (bankId: string) => void;
  label?: string;
  accent?: 'primary' | 'orange';
  allowDeselect?: boolean;
}

/**
 * Pemilih rekening bank / e-wallet berbentuk grid card.
 * Menggantikan dropdown <select> agar kasir (terutama di layar HP) bisa
 * langsung mengetuk bank tujuan tanpa membuka picker sistem yang sempit.
 */
export const BankSelectorGrid: React.FC<BankSelectorGridProps> = ({
  banks,
  selectedBankId,
  onSelect,
  label = 'Rekening / E-Wallet Tujuan',
  accent = 'primary',
  allowDeselect = false,
}) => {
  const sortedBanks = useMemo(
    () => [...banks].sort((a, b) => a.bankName.localeCompare(b.bankName)),
    [banks],
  );

  const selectedStyle =
    accent === 'orange'
      ? 'border-orange-500 bg-orange-50/80 text-orange-700 ring-1 ring-orange-500/30 shadow-xs'
      : 'border-primary bg-primary/5 text-primary ring-1 ring-primary/25 shadow-xs';

  const iconSelectedStyle =
    accent === 'orange' ? 'bg-orange-100 text-orange-600' : 'bg-primary/15 text-primary';

  return (
    <div className="animate-fade-in">
      <div className="flex items-center justify-between gap-2 mb-1 md:mb-1.5">
        <span className="block text-[10px] md:text-xs font-semibold text-slate-500 uppercase tracking-wider">
          {label}
        </span>
        {!selectedBankId && sortedBanks.length > 0 && (
          <span className="text-[10px] text-slate-400">Pilih salah satu</span>
        )}
      </div>

      {sortedBanks.length === 0 ? (
        <div className="p-3 rounded-xl border border-dashed border-slate-200 bg-slate-50 text-center text-[11px] md:text-xs text-slate-400">
          Belum ada rekening bank / e-wallet terdaftar.
        </div>
      ) : (
        <div
          role="radiogroup"
          aria-label={label}
          className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 md:gap-2.5"
        >
          {sortedBanks.map((bank) => {
            const isSelected = selectedBankId === bank.id;
            const hasQris = Boolean(bank.qrisCode && bank.qrisCode.trim().length >= 20);

            return (
              <button
                key={bank.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => {
                  if (allowDeselect && isSelected) {
                    onSelect('');
                  } else {
                    onSelect(bank.id);
                  }
                }}
                className={`relative text-left p-2 md:p-2.5 rounded-xl border-2 transition-all cursor-pointer flex flex-col justify-between gap-1 min-w-0 ${
                  isSelected
                    ? selectedStyle
                    : 'border-slate-200/80 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <div
                      className={`w-5 h-5 md:w-6 md:h-6 rounded-lg flex items-center justify-center shrink-0 ${
                        isSelected ? iconSelectedStyle : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <CreditCard size={12} className="md:size-[13px]" />
                    </div>
                    <span className="font-bold text-[11px] md:text-xs truncate">
                      {bank.bankName}
                    </span>
                  </div>

                  {isSelected ? (
                    <CheckCircle2
                      size={14}
                      className={`shrink-0 ${accent === 'orange' ? 'text-orange-600' : 'text-primary'}`}
                    />
                  ) : hasQris ? (
                    <span
                      title="Mendukung QRIS"
                      className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[8px] md:text-[9px] font-bold shrink-0"
                    >
                      <QrCode size={9} /> QR
                    </span>
                  ) : null}
                </div>

                <div className="min-w-0">
                  <p className="font-mono text-[10px] md:text-[11px] font-semibold text-slate-700 truncate">
                    {bank.accountNumber}
                  </p>
                  {bank.holderName && (
                    <p className="text-[9px] md:text-[10px] text-slate-400 truncate">
                      a.n {bank.holderName}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
