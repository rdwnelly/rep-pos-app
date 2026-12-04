import React from 'react';
import type { LucideIcon } from 'lucide-react';

export type VarianTombol = 'utama' | 'aksen' | 'kedua' | 'lembut' | 'sukses' | 'bahaya' | 'hantu' | 'wa';

export interface TombolProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  varian?: VarianTombol;
  ukuran?: 'biasa' | 'kecil';
  /** Ikon lucide, atau komponen ikon lain yang menerima `size`. */
  ikon?: LucideIcon | React.ComponentType<{ size?: number; className?: string }>;
  /** Tampilkan putaran pemuatan menggantikan ikon, dan nonaktifkan tombol. */
  memuat?: boolean;
  /** Tombol ikon saja — wajib bersama `aria-label`. */
  hanyaIkon?: boolean;
}

/**
 * Tombol standar aplikasi. Ukuran, tinggi sentuh, dan warnanya diatur di
 * styles/responsif/05-tombol.css — komponen ini hanya merangkai kelasnya.
 */
export const Tombol = React.forwardRef<HTMLButtonElement, TombolProps>(function Tombol(
  { varian = 'kedua', ukuran = 'biasa', ikon: Ikon, memuat = false, hanyaIkon = false, className = '', children, disabled, type = 'button', ...rest },
  ref,
) {
  const kelas = [
    'tombol',
    `tombol-${varian}`,
    ukuran === 'kecil' ? 'tombol-kecil' : '',
    hanyaIkon ? 'tombol-ikon' : '',
    className,
  ].filter(Boolean).join(' ');
  const besarIkon = ukuran === 'kecil' ? 13 : 15;
  return (
    <button ref={ref} type={type} className={kelas} disabled={disabled || memuat} aria-busy={memuat || undefined} {...rest}>
      {memuat ? (
        <span className="inline-block rounded-full border-2 border-current border-t-transparent animate-spin" style={{ width: besarIkon, height: besarIkon }} aria-hidden="true" />
      ) : Ikon ? (
        <Ikon size={besarIkon} className="shrink-0" />
      ) : null}
      {children}
    </button>
  );
});
