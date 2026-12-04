/**
 * Mencetak sebuah dokumen HTML lewat iframe tersembunyi.
 *
 * Iframe tidak bisa diblokir pemblokir popup — berbeda dengan
 * window.open, yang dipakai Cetak Barcode versi lama dan diam saja bila
 * popup diblokir. Pola yang sama dipakai useCetakStruk untuk struk.
 *
 * Melempar Error bila peramban menolak; pemanggil yang menampilkan
 * pesannya di layar (bukan alert, yang juga bisa diblokir).
 */
export const cetakLewatIframe = (html: string): void => {
  const iframe = document.createElement('iframe');
  Object.assign(iframe.style, {
    position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0',
  });
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = win?.document;
  if (!win || !doc) {
    iframe.remove();
    throw new Error('Peramban menolak membuka halaman cetak.');
  }
  doc.open();
  doc.write(html);
  doc.close();

  // Beri waktu tata letak selesai sebelum dialog cetak dibuka.
  setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch (e) {
      console.warn('Cetak iframe gagal:', e);
    }
  }, 300);
  // Dilepas belakangan: di beberapa peramban print() tidak memblokir,
  // dan iframe yang dilepas terlalu cepat membatalkan dialognya.
  setTimeout(() => iframe.remove(), 60000);
};
