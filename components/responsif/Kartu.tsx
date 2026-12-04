import React from 'react';
import type { LucideIcon } from 'lucide-react';

/**
 * Kartu: wadah putih untuk satu bagian halaman (styles/responsif/04-tata-letak.css).
 *
 *   <Kartu judul="Pengeluaran" ikon={FileText} aksi={<Tombol …/>}>…</Kartu>
 *
 * `rapat` menghilangkan padding, untuk isi berupa daftar/tabel yang
 * menempel ke tepi kartu.
 */
export function Kartu({
  judul, ikon: Ikon, keterangan, aksi, rapat = false, className = '', children,
}: {
  judul?: React.ReactNode;
  ikon?: LucideIcon;
  keterangan?: React.ReactNode;
  aksi?: React.ReactNode;
  rapat?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const adaKepala = judul || aksi;
  return (
    <section className={`${rapat ? 'kartu-rapat' : 'kartu'} ${className}`}>
      {adaKepala && (
        <div className={`kepala-kartu ${rapat ? 'px-3 md:px-5 pt-3 md:pt-4' : ''}`}>
          <div className="min-w-0">
            {judul && (
              <h3 className="teks-judul-bagian flex items-center gap-2">
                {Ikon && <Ikon size={16} className="text-amber-600 shrink-0" />}
                <span className="truncate">{judul}</span>
              </h3>
            )}
            {/* Keterangan hanya di laptop: di HP layar terlalu berharga untuk teks penjelas. */}
            {keterangan && <p className="hidden md:block teks-keterangan mt-0.5">{keterangan}</p>}
          </div>
          {aksi && <div className="shrink-0">{aksi}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
