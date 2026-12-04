import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface ItemMenu {
  label: string;
  ikon?: LucideIcon | React.ComponentType<{ size?: number; className?: string }>;
  onClick: () => void;
  disabled?: boolean;
  /** Aksi merusak (hapus): ditampilkan merah. */
  bahaya?: boolean;
}

/**
 * Tombol "⋯" berisi aksi yang jarang dipakai (PDF, Cetak, Sinkron, Hapus).
 * Di HP baris aksi cukup satu tombol utama + menu ini, bukan empat-lima
 * tombol berwarna yang turun beberapa baris.
 *
 * Menu menutup sendiri saat item dipilih, saat mengetuk di luar menu,
 * atau dengan tombol Escape.
 */
export function MenuLainnya({
  items, className = '', label = 'Aksi lainnya',
}: { items: Array<ItemMenu | false | null | undefined>; className?: string; label?: string }) {
  const [buka, setBuka] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!buka) return;
    const tutup = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setBuka(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setBuka(false); };
    document.addEventListener('pointerdown', tutup);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', tutup);
      document.removeEventListener('keydown', esc);
    };
  }, [buka]);

  const daftar = items.filter(Boolean) as ItemMenu[];
  if (daftar.length === 0) return null;

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setBuka((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={buka}
        aria-label={label}
        className="tombol tombol-kedua tombol-ikon h-full"
      >
        <MoreHorizontal size={18} />
      </button>
      {buka && (
        <div role="menu" className="absolute right-0 top-full mt-1.5 z-30 min-w-[12rem] bg-white rounded-xl border border-slate-200 shadow-lg py-1 animate-fade-in">
          {daftar.map(({ label: teks, ikon: Ikon, onClick, disabled, bahaya }) => (
            <button
              key={teks}
              type="button"
              role="menuitem"
              disabled={disabled}
              onClick={() => { setBuka(false); onClick(); }}
              className={`w-full flex items-center gap-2.5 px-3.5 text-xs md:text-sm font-semibold text-left disabled:opacity-50 ${bahaya ? 'text-rose-600 hover:bg-rose-50' : 'text-slate-700 hover:bg-slate-50'}`}
              style={{ minHeight: 'var(--tinggi-sentuh)' }}
            >
              {Ikon && <Ikon size={15} className="shrink-0" />} {teks}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
