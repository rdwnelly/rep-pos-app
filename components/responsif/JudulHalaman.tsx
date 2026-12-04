import React from 'react';
import type { LucideIcon } from 'lucide-react';

/**
 * Judul halaman standar.
 *
 * - `judulPendek` dipakai di HP bila judul lengkapnya panjang
 *   ("Berita Acara & Setoran" vs "Berita Acara & Laporan Setoran Sesi").
 * - `keterangan` hanya tampil di laptop.
 * - `kanan` (tab, tombol) turun ke baris sendiri selebar layar di HP.
 */
export function JudulHalaman({
  judul, judulPendek, keterangan, ikon: Ikon, kanan, className = '',
}: {
  judul: React.ReactNode;
  judulPendek?: React.ReactNode;
  keterangan?: React.ReactNode;
  ikon?: LucideIcon;
  kanan?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={`flex flex-col md:flex-row justify-between items-stretch md:items-center gap-2.5 md:gap-4 border-b border-slate-200 pb-3 md:pb-4 print:hidden ${className}`}>
      <div className="min-w-0">
        <h1 className="teks-judul-halaman flex items-center gap-2">
          {Ikon && <Ikon className="text-amber-600 size-5 md:size-6 shrink-0" />}
          {judulPendek ? (
            <>
              <span className="md:hidden truncate">{judulPendek}</span>
              <span className="hidden md:inline">{judul}</span>
            </>
          ) : (
            <span className="truncate md:whitespace-normal">{judul}</span>
          )}
        </h1>
        {keterangan && <p className="hidden md:block text-sm text-slate-500 mt-1">{keterangan}</p>}
      </div>
      {kanan}
    </header>
  );
}

/**
 * Tab dua-tiga pilihan. Di HP tiap tab sama lebar memenuhi layar;
 * di laptop seukuran isinya.
 */
export function TabHalaman<T extends string>({
  nilai, onChange, pilihan,
}: {
  nilai: T;
  onChange: (v: T) => void;
  pilihan: Array<{ nilai: T; label: React.ReactNode; labelPendek?: React.ReactNode; ikon?: LucideIcon }>;
}) {
  return (
    <div role="tablist" className="grid md:flex gap-1 p-1 bg-white border border-slate-200 rounded-xl shadow-sm" style={{ gridTemplateColumns: `repeat(${pilihan.length}, minmax(0, 1fr))` }}>
      {pilihan.map(({ nilai: n, label, labelPendek, ikon: Ikon }) => {
        const aktif = n === nilai;
        return (
          <button
            key={n}
            type="button"
            role="tab"
            aria-selected={aktif}
            onClick={() => onChange(n)}
            className={`flex items-center justify-center gap-1.5 md:gap-2 px-3 md:px-4 font-bold text-xs whitespace-nowrap rounded-lg transition-all ${aktif ? 'bg-amber-600 text-white shadow-md' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'}`}
            style={{ minHeight: 'var(--tinggi-sentuh-kecil)' }}
          >
            {Ikon && <Ikon size={15} className="shrink-0" />}
            {labelPendek ? (
              <>
                <span className="md:hidden truncate">{labelPendek}</span>
                <span className="hidden md:inline">{label}</span>
              </>
            ) : (
              <span className="truncate">{label}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
