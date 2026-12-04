/** Amankan teks sebelum disisipkan ke HTML cetak (struk, label, laporan). */
export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Teks bebas berbaris (mis. alamat) → HTML: aman, dan Enter menjadi <br/>. */
export const teksBerbaris = (s: string | undefined | null) => escapeHtml(s || '').replace(/\r?\n/g, '<br/>');
