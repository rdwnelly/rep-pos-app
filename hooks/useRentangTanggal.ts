import { useState } from 'react';
import { HARI_RENTANG_BAWAAN, rentangBawaan } from '../utils';

/**
 * Rentang tanggal layar riwayat, dengan bawaan 30 hari terakhir.
 *
 * Mengganti pasangan `useState('')` yang dulu ada di setiap layar
 * riwayat. String kosong berarti "semua", jadi setiap layar itu
 * membuka dengan mengunduh seluruh riwayat — dan tombol reset-nya pun
 * mengembalikan ke "semua". Di sini keduanya dibalik: bawaan dan reset
 * kembali ke 30 hari terakhir, sedangkan "semua" menjadi pilihan yang
 * harus diambil dengan sadar lewat keSemua().
 *
 * Rentang bawaannya dihitung SEKALI saat layar dibuka. Kalau dihitung
 * ulang setiap render, layar yang dibiarkan terbuka melewati tengah
 * malam akan diam-diam menggeser rentangnya sendiri.
 */
export const useRentangTanggal = () => {
  const [bawaan] = useState(() => rentangBawaan());
  const [startDate, setStartDate] = useState(bawaan.dari);
  const [endDate, setEndDate] = useState(bawaan.sampai);

  const semua = !startDate && !endDate;
  const diBawaan = startDate === bawaan.dari && endDate === bawaan.sampai;

  return {
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    /** Sedang menampilkan seluruh riwayat (kedua ujung kosong). */
    semua,
    /** Sedang di rentang bawaan. */
    diBawaan,
    hariBawaan: HARI_RENTANG_BAWAAN,
    keBawaan: () => {
      setStartDate(bawaan.dari);
      setEndDate(bawaan.sampai);
    },
    keSemua: () => {
      setStartDate('');
      setEndDate('');
    },
  };
};

export type RentangTanggal = ReturnType<typeof useRentangTanggal>;
