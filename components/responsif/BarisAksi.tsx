import React from 'react';
import { Tombol, type TombolProps } from './Tombol';
import { MenuLainnya, type ItemMenu } from './MenuLainnya';

export interface AksiTambahan extends ItemMenu {
  /**
   * Di laptop: 'tombol' (default) = tampil sebagai tombol sendiri,
   * 'menu' = tetap di menu "⋯" (cocok untuk aksi berisiko seperti Hapus),
   * 'sembunyi' = tidak tampil di laptop (karena di laptop sudah ada tombolnya
   * di tempat lain di halaman).
   * Di HP semua aksi tambahan selalu masuk menu "⋯".
   */
  diLaptop?: 'tombol' | 'menu' | 'sembunyi';
}

/**
 * Baris aksi standar — pola "satu tombol utama + menu ⋯":
 *
 *   HP     : [ ████ Kirim WhatsApp ████ ] [⋯]
 *   Laptop : [Kirim WhatsApp] [Download PDF] [Cetak]   (+ [⋯] bila ada aksi 'menu')
 *
 * Contoh:
 *   <BarisAksi
 *     utama={{ children: 'Kirim WhatsApp', varian: 'wa', ikon: WhatsAppIcon, onClick: kirim }}
 *     lainnya={[
 *       { label: 'Download PDF', ikon: Download, onClick: unduh },
 *       { label: 'Hapus', ikon: Trash2, onClick: hapus, bahaya: true, diLaptop: 'menu' },
 *     ]}
 *   />
 */
export function BarisAksi({
  utama, lainnya = [], className = '',
}: {
  utama: TombolProps;
  lainnya?: Array<AksiTambahan | false | null | undefined>;
  className?: string;
}) {
  const aksi = lainnya.filter(Boolean) as AksiTambahan[];
  const tombolLaptop = aksi.filter((a) => !a.diLaptop || a.diLaptop === 'tombol');
  const menuLaptop = aksi.filter((a) => a.diLaptop === 'menu');

  return (
    <div className={`baris-aksi ${className}`}>
      <Tombol varian="utama" {...utama} />
      {tombolLaptop.map((a) => (
        <Tombol
          key={a.label}
          varian={a.bahaya ? 'bahaya' : 'kedua'}
          ikon={a.ikon}
          onClick={a.onClick}
          disabled={a.disabled}
          className="hidden md:inline-flex"
        >
          {a.label}
        </Tombol>
      ))}
      <MenuLainnya items={aksi} className="md:hidden" />
      {menuLaptop.length > 0 && <MenuLainnya items={menuLaptop} className="hidden md:block" />}
    </div>
  );
}
