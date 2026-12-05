"use client";

import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Check } from 'lucide-react';

interface Props {
  nilai: string;
  onUbah: (nilai: string) => void;
  pilihan: readonly string[];
  placeholder: string;
  /** Bila false, isian di luar daftar tetap boleh (mis. negara). */
  hanyaDaftar?: boolean;
  ariaLabel: string;
  galat?: boolean;
}

/**
 * Kolom pilih provinsi/negara: dimulai KOSONG, daftar muncul saat
 * disentuh dan tersaring saat diketik ("jaw" → Jawa Barat/Tengah/Timur).
 *
 * Tidak memakai <datalist>: di banyak HP Android daftarnya tidak muncul
 * sama sekali, dan di laptop tampilannya berbeda-beda per peramban.
 */
export const PilihWilayah: React.FC<Props> = ({
  nilai, onUbah, pilihan, placeholder, hanyaDaftar = true, ariaLabel, galat = false,
}) => {
  const idDaftar = useId();
  const [buka, setBuka] = useState(false);
  const [sorot, setSorot] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const bungkusRef = useRef<HTMLDivElement>(null);

  // Ketukan di luar kolom selalu menutup daftar, juga di perangkat yang
  // tidak mengirim blur (mis. ketuk area kosong di beberapa HP).
  useEffect(() => {
    if (!buka) return;
    const tutup = (e: PointerEvent) => {
      if (!bungkusRef.current?.contains(e.target as Node)) setBuka(false);
    };
    document.addEventListener('pointerdown', tutup);
    return () => document.removeEventListener('pointerdown', tutup);
  }, [buka]);

  const kata = nilai.trim().toLowerCase();
  // Nilai yang persis sama dengan pilihan → tampilkan seluruh daftar,
  // supaya kasir bisa mengganti pilihan tanpa menghapus teks dulu.
  const persis = pilihan.some((p) => p.toLowerCase() === kata);
  const tersaring = !kata || persis ? pilihan : pilihan.filter((p) => p.toLowerCase().includes(kata));

  const pilih = (p: string) => {
    onUbah(p);
    setBuka(false);
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setBuka(true);
      setSorot((i) => Math.min(i + 1, tersaring.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSorot((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && buka && tersaring[sorot]) {
      e.preventDefault();
      pilih(tersaring[sorot]);
    } else if (e.key === 'Escape') {
      setBuka(false);
    }
  };

  return (
    <div ref={bungkusRef} className="relative">
      <input
        ref={inputRef}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={buka}
        aria-controls={idDaftar}
        aria-autocomplete="list"
        autoComplete="off"
        value={nilai}
        placeholder={placeholder}
        onChange={(e) => { onUbah(e.target.value); setBuka(true); setSorot(0); }}
        onFocus={() => { setBuka(true); setSorot(0); }}
        // Setelah memilih, kolom masih fokus: ketukan berikutnya tidak
        // memicu onFocus lagi, jadi daftar dibuka juga lewat klik.
        onClick={() => setBuka(true)}
        onBlur={() => setBuka(false)}
        onKeyDown={onKey}
        className={`w-full pl-3 pr-9 py-2.5 border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary bg-white ${
          galat ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200'}`}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Buka daftar"
        onMouseDown={(e) => {
          e.preventDefault();
          if (buka) setBuka(false); else inputRef.current?.focus();
        }}
        className="absolute right-1 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-600"
      >
        <ChevronDown size={16} className={`transition-transform ${buka ? 'rotate-180' : ''}`} />
      </button>

      {buka && (
        <ul
          id={idDaftar}
          role="listbox"
          className="absolute z-20 left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-sm"
        >
          {tersaring.length === 0 ? (
            <li className="px-3 py-2 text-xs text-slate-500">
              {hanyaDaftar ? 'Tidak ada provinsi yang cocok.' : 'Tidak ada di daftar — teks ketikan akan dipakai.'}
            </li>
          ) : tersaring.map((p, i) => {
            const dipilih = p.toLowerCase() === kata;
            return (
              <li
                key={p}
                role="option"
                aria-selected={dipilih}
                // mousedown, bukan click: blur pada input menutup daftar
                // lebih dulu sehingga click tidak pernah sampai.
                onMouseDown={(e) => { e.preventDefault(); pilih(p); }}
                onMouseEnter={() => setSorot(i)}
                className={`px-3 py-2 cursor-pointer flex items-center justify-between gap-2 ${
                  i === sorot ? 'bg-primary/10 text-primary' : 'text-slate-700'}`}
              >
                <span>{p}</span>
                {dipilih && <Check size={14} className="shrink-0" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
