import React from 'react';
import { RotateCcw, History } from 'lucide-react';
import type { RentangTanggal } from '../hooks/useRentangTanggal';

/**
 * Dua tombol di samping pemilih tanggal layar riwayat:
 *
 *   ↺      kembali ke 30 hari terakhir (muncul bila rentang diubah)
 *   Semua  tampilkan seluruh riwayat
 *
 * Dulu tombol ↺ mengosongkan tanggal, artinya kembali ke "semua" —
 * pilihan termahal justru yang paling mudah ditekan. Sekarang "semua"
 * punya tombolnya sendiri dengan keterangan bahwa ia membaca seluruh
 * data, supaya tidak dipakai tanpa sadar.
 */
export const TombolRentang: React.FC<{ rentang: RentangTanggal }> = ({ rentang }) => (
  <>
    {!rentang.diBawaan && (
      <button
        type="button"
        onClick={rentang.keBawaan}
        className="p-1 text-slate-400 hover:text-slate-600 bg-slate-200 rounded ml-1"
        title={`Kembali ke ${rentang.hariBawaan} hari terakhir`}
      >
        <RotateCcw size={14} />
      </button>
    )}
    {!rentang.semua && (
      <button
        type="button"
        onClick={rentang.keSemua}
        className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 hover:text-slate-700 bg-slate-200 rounded whitespace-nowrap"
        title="Tampilkan seluruh riwayat — membaca semua data, lebih lambat dan memakai kuota Firebase lebih banyak"
      >
        <History size={12} /> Semua
      </button>
    )}
  </>
);
