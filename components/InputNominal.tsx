import React, { useLayoutEffect, useRef } from 'react';
import { tampilNominalInput } from '../utils';

type Atribut = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'inputMode'>;

interface InputNominalProps extends Atribut {
  /** Nilai sekarang: angka, atau deretan digit ("1500000"). Kosong boleh. */
  value: number | string | null | undefined;
  /** Dipanggil dengan DIGIT saja ("1500000", atau "" bila dikosongkan). */
  onChange: (digit: string) => void;
}

/**
 * Kolom isian nominal sesuai docs/STANDAR_NOMINAL.md: saat diketik langsung
 * tampil "1.500.000" (titik pemisah ribuan), tetapi nilai yang dikirim
 * ke layar tetap digit murni "1500000" — jadi penyimpanan & perhitungan
 * tidak berubah.
 *
 * Posisi kursor dijaga: menyisipkan angka di tengah "1.500.000" tidak
 * melempar kursor ke ujung kanan walau titiknya bergeser.
 *
 * Tulisan "Rp" diletakkan di LUAR kolom (label atau ikon awalan), bukan
 * di dalam nilainya.
 */
export const InputNominal: React.FC<InputNominalProps> = ({ value, onChange, placeholder = '0', ...rest }) => {
  const ref = useRef<HTMLInputElement>(null);
  // Jumlah digit di kiri kursor, dicatat saat mengetik lalu dipulihkan
  // setelah React menulis ulang teks yang sudah bertitik.
  const digitKiriKursor = useRef<number | null>(null);
  const tampil = tampilNominalInput(value);

  useLayoutEffect(() => {
    const el = ref.current;
    const target = digitKiriKursor.current;
    if (!el || target === null || document.activeElement !== el) return;
    digitKiriKursor.current = null;
    let pos = 0;
    let digit = 0;
    while (pos < tampil.length && digit < target) {
      if (/\d/.test(tampil[pos])) digit++;
      pos++;
    }
    el.setSelectionRange(pos, pos);
  }, [tampil]);

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder={placeholder}
      value={tampil}
      onChange={(e) => {
        const teks = e.target.value;
        const kursor = e.target.selectionStart ?? teks.length;
        digitKiriKursor.current = teks.slice(0, kursor).replace(/\D/g, '').replace(/^0+(?=\d)/, '').length;
        onChange(teks.replace(/\D/g, '').replace(/^0+(?=\d)/, ''));
      }}
    />
  );
};
