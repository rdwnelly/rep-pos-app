/**
 * Profil Toko — normalisasi dan pemeriksaan isian sebelum disimpan.
 * Dipakai components/ProfilToko.tsx, diuji di tests/profil-toko.ts.
 *
 * Yang dijaga adalah hal-hal yang kelihatan di STRUK, karena profil toko
 * terutama dibaca di sana (struk browser dan struk printer Bluetooth).
 */
import type { StoreSettings } from '../types';

/** Lebar satu baris struk printer Bluetooth (lihat utils/escposEncoder.ts). */
export const lebarBarisStruk = (printerType?: string) => (printerType === '80mm' ? 48 : 32);

/**
 * Karakter yang tidak akan tercetak benar di printer Bluetooth.
 *
 * Encoder ESC/POS aplikasi ini mengirim kode karakter apa adanya, jadi
 * hanya ASCII biasa yang aman. Yang paling sering lolos tanpa disadari
 * adalah hasil salin-tempel: tanda kutip miring “ ”, tanda pisah –, titik
 * tiga …, dan emoji.
 */
export const karakterTidakTercetak = (teks: string | undefined | null): string[] => {
  const hasil = new Set<string>();
  for (const ch of teks || '') {
    if (ch === '\n' || ch === '\r') continue;
    const k = ch.codePointAt(0)!;
    if (k < 0x20 || k > 0x7e) hasil.add(ch);
  }
  return [...hasil];
};

/** Ganti karakter "salin-tempel" yang umum dengan padanan ASCII-nya. */
export const rapikanKarakter = (teks: string): string =>
  teks
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[–—−]/g, '-')
    .replace(/…/g, '...')
    .replace(/[   ]/g, ' ');

/**
 * Nama akun Instagram/TikTok dalam bentuk "@nama".
 * Menerima "@nama", "nama", atau tautan profil yang disalin dari aplikasi.
 */
export const normalisasiAkun = (masukan: string | undefined | null): string => {
  let s = (masukan || '').trim();
  if (!s) return '';
  const url = s.match(/^(?:https?:\/\/)?(?:www\.)?(?:instagram\.com|tiktok\.com)\/@?([^/?#\s]+)/i);
  if (url) s = url[1];
  s = s.replace(/^@+/, '').replace(/\s+/g, '');
  return s ? `@${s}` : '';
};

const POLA_AKUN = /^@[A-Za-z0-9._]{1,30}$/;

/** Nomor WhatsApp internasional tanpa "+", mis. "6281234567890", atau null bila tidak sah. */
export const nomorWhatsApp = (telepon: string | undefined | null): string | null => {
  let d = (telepon || '').replace(/[^\d+]/g, '');
  if (!d) return null;
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  d = d.replace(/\D/g, '');
  return d.length >= 10 && d.length <= 15 ? d : null;
};

export type Temuan = { jenis: 'galat' | 'peringatan'; pesan: string };
export type HasilPeriksa = Partial<Record<keyof StoreSettings, Temuan[]>>;

/** Kolom yang ikut tercetak di struk, beserta labelnya. */
export const KOLOM_STRUK: { kunci: keyof StoreSettings; label: string }[] = [
  { kunci: 'name', label: 'Nama toko' },
  { kunci: 'jargon', label: 'Slogan' },
  { kunci: 'address', label: 'Alamat' },
  { kunci: 'phone', label: 'Telepon/WA' },
  { kunci: 'instagram', label: 'Instagram' },
  { kunci: 'tiktok', label: 'TikTok' },
  { kunci: 'bankAccount', label: 'Info rekening' },
  { kunci: 'footerMessage', label: 'Pesan penutup' },
];

export const periksaProfil = (s: StoreSettings): HasilPeriksa => {
  const hasil: HasilPeriksa = {};
  const tambah = (k: keyof StoreSettings, t: Temuan) => { (hasil[k] ||= []).push(t); };
  const lebar = lebarBarisStruk(s.printerType);

  if (!s.name?.trim()) tambah('name', { jenis: 'galat', pesan: 'Nama toko wajib diisi — tampil di bagian atas setiap struk.' });
  else if (s.name.trim().length > lebar) {
    tambah('name', { jenis: 'peringatan', pesan: `Lebih dari ${lebar} karakter, jadi akan terpotong ke baris kedua di printer ${s.printerType === '80mm' ? '80' : '58'} mm.` });
  }

  if (s.phone?.trim() && !nomorWhatsApp(s.phone)) {
    tambah('phone', { jenis: 'galat', pesan: 'Nomor tidak dikenali. Contoh: 0812 3456 7890 atau +62 812 3456 7890.' });
  }
  for (const k of ['instagram', 'tiktok'] as const) {
    const v = s[k]?.trim();
    if (v && !POLA_AKUN.test(v)) {
      tambah(k, { jenis: 'galat', pesan: 'Nama akun hanya boleh huruf, angka, titik, dan garis bawah (maks. 30), diawali @.' });
    }
  }

  for (const { kunci } of KOLOM_STRUK) {
    const aneh = karakterTidakTercetak(s[kunci] as string | undefined);
    if (aneh.length) {
      tambah(kunci, {
        jenis: 'peringatan',
        pesan: `Karakter ${aneh.map((c) => `"${c}"`).join(' ')} tidak tercetak benar di printer Bluetooth.`,
      });
    }
  }
  return hasil;
};

export const adaGalat = (h: HasilPeriksa) =>
  Object.values(h).some((daftar) => daftar?.some((t) => t.jenis === 'galat'));

/** Rapikan sebelum disimpan: spasi di tepi, akun sosial media, karakter salin-tempel. */
export const rapikanProfil = (s: StoreSettings): StoreSettings => {
  const r = { ...s };
  for (const { kunci } of KOLOM_STRUK) {
    const v = r[kunci];
    if (typeof v === 'string') (r as Record<string, unknown>)[kunci] = rapikanKarakter(v).replace(/[ \t]+$/gm, '').trim();
  }
  r.instagram = normalisasiAkun(r.instagram);
  r.tiktok = normalisasiAkun(r.tiktok);
  return r;
};

/** Kolom profil yang dibandingkan untuk menandai "ada perubahan belum disimpan". */
export const samaIsinya = (a: StoreSettings, b: StoreSettings) =>
  JSON.stringify(a, Object.keys(a).sort()) === JSON.stringify(b, Object.keys(b).sort());
