import { useCallback } from 'react';
import type { StoreSettings, Transaction } from '../types';
import { formatDate, formatIDR } from '../utils';
import { generatePrintInvoice, type PrintInvoiceOptions } from '../utils/printHelpers';
import { generateESCPOSReceipt } from '../utils/escposEncoder';
import { useBluetoothPrinter } from './useBluetoothPrinter';

/**
 * Mencetak struk: Bluetooth bila tersedia, dialog browser bila tidak.
 *
 * Alurnya dipindahkan apa adanya dari printReceipt + printViaBrowser di
 * screens/POS.tsx, termasuk urutan percobaan koneksinya (silentOnly dulu,
 * baru meminta izin) dan iframe tersembunyi yang kebal pemblokir popup.
 *
 * Catatan jujur: pola yang sama masih disalin di POS, Riwayat Pelanggan,
 * Transaksi Susulan, dan Keuangan. Hook ini dibuat saat halaman Tambah
 * Pesanan butuh mencetak, supaya tidak menjadi salinan keenam. Keempat
 * salinan lain belum dipindahkan ke sini — itu pekerjaan tersendiri yang
 * menyentuh empat layar yang sedang dipakai setiap hari.
 */
/** Lewat mana struknya akhirnya keluar. */
export type HasilCetak =
  | { via: 'bluetooth' }
  | { via: 'browser'; sebab?: string };

export const useCetakStruk = (storeSettings?: StoreSettings | null) => {
  const bluetooth = useBluetoothPrinter();

  const cetakLewatBrowser = useCallback(
    (tx: Transaction, opsi?: PrintInvoiceOptions) => {
      const settings = storeSettings || ({ name: 'Kasir REP' } as StoreSettings);
      const html = generatePrintInvoice(tx, settings, formatIDR, formatDate, opsi);

      try {
        // Iframe tersembunyi: tidak bisa diblokir pemblokir popup.
        const iframe = document.createElement('iframe');
        Object.assign(iframe.style, {
          position: 'fixed', right: '0', bottom: '0',
          width: '0', height: '0', border: '0',
        });
        iframe.setAttribute('aria-hidden', 'true');
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow?.document;
        if (doc) {
          doc.open();
          doc.write(html);
          doc.close();

          setTimeout(() => {
            try {
              iframe.contentWindow?.focus();
              iframe.contentWindow?.print();
            } catch (e) {
              console.warn('Iframe print trigger:', e);
            }
          }, 250);

          setTimeout(() => {
            try {
              document.body.removeChild(iframe);
            } catch {
              /* sudah terlepas */
            }
          }, 60000);
          return;
        }
      } catch (e) {
        console.warn('Iframe print gagal, beralih ke window.open:', e);
      }

      const w = window.open('', '_blank', 'width=800,height=600');
      if (!w) {
        // Dilempar, bukan di-alert: pemanggilnya yang menampilkan pesan di
        // layar. alert() di sini bisa diblokir peramban yang sama yang baru
        // saja memblokir popup-nya, sehingga kegagalannya tak bersuara.
        throw new Error('Pemblokir popup mencegah cetak struk. Izinkan popup untuk situs ini.');
      }
      w.document.open();
      w.document.write(html);
      w.document.close();
    },
    [storeSettings],
  );

  const cetakStruk = useCallback(
    async (tx: Transaction, opsi?: PrintInvoiceOptions): Promise<HasilCetak> => {
      const settings = storeSettings || ({ name: 'Kasir REP' } as StoreSettings);
      const modeBt = settings.useBluetoothPrinter || !!localStorage.getItem('bt_printer_paired');

      if (!modeBt) {
        cetakLewatBrowser(tx, opsi);
        return { via: 'browser' };
      }

      let sebab: string | undefined;
      try {
        let tersambung = bluetooth.isConnected;
        for (const silentOnly of [true, false]) {
          if (tersambung) break;
          try {
            tersambung = await bluetooth.connect({ silentOnly });
          } catch (e: any) {
            sebab = e?.message || String(e);
            tersambung = false;
          }
        }

        if (tersambung) {
          await bluetooth.print(generateESCPOSReceipt(tx, settings));
          return { via: 'bluetooth' };
        }
      } catch (error: any) {
        console.error('[BT Printer] Cetak gagal:', error);
        sebab = error?.message || String(error);
      }

      /*
       * Bluetooth gagal — LANGSUNG beralih ke dialog peramban, tanpa
       * bertanya lebih dulu.
       *
       * Sebelumnya di sini ada confirm("… cetak lewat dialog printer
       * browser?"). Peramban boleh menolak memunculkan dialog, dan
       * confirm yang diblokir mengembalikan false — artinya struknya
       * tidak tercetak dan tidak ada satu pun tanda mengapa. Mencetak
       * lewat peramban tidak merusak apa pun kalau ternyata tidak
       * diinginkan: kasir cukup menutup dialog cetaknya.
       */
      console.warn('[BT Printer] beralih ke dialog peramban:', sebab);
      cetakLewatBrowser(tx, opsi);
      return { via: 'browser', sebab };
    },
    [bluetooth, cetakLewatBrowser, storeSettings],
  );

  return { cetakStruk, cetakLewatBrowser, bluetooth };
};
