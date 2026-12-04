/**
 * Label & barcode produk — logika murni (tanpa DOM), dipakai layar
 * Cetak Label & Barcode (screens/BarcodeGenerator.tsx) dan diuji di
 * tests/label-barcode.ts.
 *
 * Aturan yang dijaga, mengikuti kebiasaan label ritel pada umumnya:
 *
 *  1. ISI BARCODE = SKU, PERSIS. Kasir (POS) mencocokkan hasil scan dengan
 *     SKU (tanpa beda huruf besar/kecil). Jadi SKU 13 digit yang sah
 *     dicetak sebagai EAN-13, 8 digit sah sebagai EAN-8 — format kemasan
 *     pabrik — dan selain itu CODE128. Tidak ada digit cek yang
 *     ditambahkan diam-diam, karena hasil scan-nya tidak akan lagi sama
 *     dengan SKU.
 *  2. QUIET ZONE. Minimal 10 modul kosong di kiri dan kanan barcode.
 *     Versi lama memakai margin 0, dan tanpa ruang kosong ini banyak
 *     scanner tidak bisa menemukan awal barcode.
 *  3. UKURAN NYATA DALAM MILIMETER. Label dicetak ke ukuran kertas stiker
 *     yang sebenarnya (gulungan thermal atau lembar A4), bukan persen.
 *  4. BARCODE TIDAK DIREGANGKAN MELEBIHI BATAS. Lebar batang dihitung per
 *     label; bila terlalu tipis untuk printer 203 dpi (umum untuk printer
 *     label thermal), layar memberi peringatan sebelum mencetak.
 */
import JsBarcode from 'jsbarcode';
import { escapeHtml } from './escapeHtml';

export type FormatBarcode = 'EAN13' | 'EAN8' | 'CODE128';

export interface UkuranLabel {
  id: string;
  nama: string;
  /** gulungan: printer label thermal, satu baris per "halaman". lembar: kertas A4 berisi grid. */
  jenis: 'gulungan' | 'lembar';
  lebar: number;   // mm, satu label
  tinggi: number;  // mm, satu label
  kolom: number;
  baris: number;
  margin: { atas: number; kiri: number };
  jarak: { kolom: number; baris: number };
}

const A4 = { lebar: 210, tinggi: 297 };

export const UKURAN_LABEL: UkuranLabel[] = [
  { id: 'gulung-50x30', nama: 'Gulungan thermal 50 × 30 mm', jenis: 'gulungan', lebar: 50, tinggi: 30, kolom: 1, baris: 1, margin: { atas: 0, kiri: 0 }, jarak: { kolom: 0, baris: 0 } },
  { id: 'gulung-40x30', nama: 'Gulungan thermal 40 × 30 mm', jenis: 'gulungan', lebar: 40, tinggi: 30, kolom: 1, baris: 1, margin: { atas: 0, kiri: 0 }, jarak: { kolom: 0, baris: 0 } },
  { id: 'gulung-58x40', nama: 'Gulungan thermal 58 × 40 mm', jenis: 'gulungan', lebar: 58, tinggi: 40, kolom: 1, baris: 1, margin: { atas: 0, kiri: 0 }, jarak: { kolom: 0, baris: 0 } },
  { id: 'gulung-33x15x2', nama: 'Gulungan thermal 2 kolom 33 × 15 mm', jenis: 'gulungan', lebar: 33, tinggi: 15, kolom: 2, baris: 1, margin: { atas: 0, kiri: 1 }, jarak: { kolom: 2, baris: 0 } },
  { id: 'a4-65', nama: 'A4 — 65 label (38,1 × 21,2 mm)', jenis: 'lembar', lebar: 38.1, tinggi: 21.2, kolom: 5, baris: 13, margin: { atas: 10.7, kiri: 4.65 }, jarak: { kolom: 2.5, baris: 0 } },
  { id: 'a4-40', nama: 'A4 — 40 label (52,5 × 29,7 mm)', jenis: 'lembar', lebar: 52.5, tinggi: 29.7, kolom: 4, baris: 10, margin: { atas: 0, kiri: 0 }, jarak: { kolom: 0, baris: 0 } },
  { id: 'a4-24', nama: 'A4 — 24 label (70 × 37 mm)', jenis: 'lembar', lebar: 70, tinggi: 37, kolom: 3, baris: 8, margin: { atas: 0.5, kiri: 0 }, jarak: { kolom: 0, baris: 0 } },
  { id: 'a4-21', nama: 'A4 — 21 label (70 × 42,3 mm)', jenis: 'lembar', lebar: 70, tinggi: 42.3, kolom: 3, baris: 7, margin: { atas: 0.45, kiri: 0 }, jarak: { kolom: 0, baris: 0 } },
];

export interface OpsiIsi {
  tampilNama: boolean;
  tampilHarga: boolean;
  tampilKode: boolean;
  /** Garis putus-putus di tepi label — hanya untuk kertas polos yang digunting. */
  garisPotong: boolean;
}

export const OPSI_ISI_BAWAAN: OpsiIsi = { tampilNama: true, tampilHarga: true, tampilKode: true, garisPotong: false };

/** Batas jumlah, supaya salah ketik "10000" tidak membekukan peramban. */
export const MAKS_PER_PRODUK = 500;
export const MAKS_TOTAL = 2000;

/** Ukuran kertas (halaman cetak) dari sebuah ukuran label. */
export const ukuranKertas = (u: UkuranLabel) =>
  u.jenis === 'lembar'
    ? A4
    : {
        lebar: round(u.margin.kiri * 2 + u.kolom * u.lebar + (u.kolom - 1) * u.jarak.kolom),
        tinggi: u.tinggi,
      };

export const labelPerHalaman = (u: UkuranLabel) => u.kolom * u.baris;

/** Apakah grid label muat di kertasnya. Untuk ukuran kustom. */
export const masalahUkuran = (u: UkuranLabel): string | null => {
  if (!(u.lebar >= 15 && u.lebar <= 120)) return 'Lebar label harus 15–120 mm.';
  if (!(u.tinggi >= 10 && u.tinggi <= 120)) return 'Tinggi label harus 10–120 mm.';
  if (!(Number.isInteger(u.kolom) && u.kolom >= 1 && u.kolom <= 10)) return 'Jumlah kolom harus 1–10.';
  if (!(Number.isInteger(u.baris) && u.baris >= 1 && u.baris <= 30)) return 'Jumlah baris harus 1–30.';
  if (u.jenis === 'lembar') {
    const kanan = u.margin.kiri + u.kolom * u.lebar + (u.kolom - 1) * u.jarak.kolom;
    const bawah = u.margin.atas + u.baris * u.tinggi + (u.baris - 1) * u.jarak.baris;
    if (kanan > A4.lebar + 0.01) return `Label melebar ${round(kanan - A4.lebar)} mm di luar kertas A4.`;
    if (bawah > A4.tinggi + 0.01) return `Label memanjang ${round(bawah - A4.tinggi)} mm di luar kertas A4.`;
  }
  return null;
};

// ---------------------------------------------------------------------------
// Barcode
// ---------------------------------------------------------------------------

export type HasilSku =
  | { ok: true; format: FormatBarcode; pola: string }
  | { ok: false; alasan: string };

const coba = (sku: string, format: FormatBarcode): string | null => {
  const wadah: { encodings?: { data: string }[] } = {};
  try {
    JsBarcode(wadah, sku, { format, flat: true });
    return wadah.encodings?.[0]?.data || null;
  } catch {
    return null;
  }
};

/**
 * Format dan pola batang (string '1'/'0', satu karakter per modul) untuk
 * satu SKU, atau alasan kenapa SKU itu tidak bisa dijadikan barcode.
 */
export const barcodeUntukSku = (sku: string | undefined | null): HasilSku => {
  const s = sku ?? '';
  if (!s.trim()) return { ok: false, alasan: 'SKU kosong' };
  if (s !== s.trim()) return { ok: false, alasan: 'SKU diawali/diakhiri spasi — hasil scan tidak akan cocok' };
  if (/^\d{13}$/.test(s)) {
    const pola = coba(s, 'EAN13');
    if (pola) return { ok: true, format: 'EAN13', pola };
  }
  if (/^\d{8}$/.test(s)) {
    const pola = coba(s, 'EAN8');
    if (pola) return { ok: true, format: 'EAN8', pola };
  }
  if (!/^[\x20-\x7E]+$/.test(s)) {
    return { ok: false, alasan: 'SKU berisi huruf yang tidak bisa dijadikan barcode (pakai huruf, angka, dan tanda baca biasa)' };
  }
  const pola = coba(s, 'CODE128');
  return pola ? { ok: true, format: 'CODE128', pola } : { ok: false, alasan: 'SKU tidak bisa dijadikan barcode' };
};

/**
 * SKU yang dipakai lebih dari satu produk. Kasir mencocokkan scan tanpa
 * membedakan huruf besar/kecil dan mengambil yang pertama ditemukan, jadi
 * label untuk SKU ganda bisa memasukkan produk yang salah ke keranjang.
 */
export const skuGanda = (produk: { id: string; name: string; sku: string }[]): Map<string, string[]> => {
  const kelompok = new Map<string, { id: string; name: string }[]>();
  for (const p of produk) {
    const k = (p.sku || '').trim().toLowerCase();
    if (!k) continue;
    kelompok.set(k, [...(kelompok.get(k) || []), p]);
  }
  const hasil = new Map<string, string[]>();
  for (const daftar of kelompok.values()) {
    if (daftar.length < 2) continue;
    for (const p of daftar) hasil.set(p.id, daftar.filter((x) => x.id !== p.id).map((x) => x.name));
  }
  return hasil;
};

/** Batang barcode sebagai SVG: satu satuan viewBox = satu modul. */
export const svgBarcode = (pola: string, lebarMm: number, tinggiMm: number): string => {
  let rects = '';
  for (let i = 0; i < pola.length; ) {
    if (pola[i] !== '1') { i++; continue; }
    let j = i;
    while (j < pola.length && pola[j] === '1') j++;
    rects += `<rect x="${i}" y="0" width="${j - i}" height="1"/>`;
    i = j;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pola.length} 1" preserveAspectRatio="none" shape-rendering="crispEdges" style="width:${lebarMm}mm;height:${tinggiMm}mm;display:block" fill="#000">${rects}</svg>`;
};

// ---------------------------------------------------------------------------
// Tata letak satu label
// ---------------------------------------------------------------------------

/** Lebar satu titik printer 203 dpi — resolusi printer label thermal yang paling umum. */
const TITIK_203DPI = 25.4 / 203;
/** Modul di bawah 2 titik: batang tidak lagi seragam, banyak scanner gagal. */
export const MODUL_MIN = round(2 * TITIK_203DPI, 3); // ≈ 0,25 mm
/** Di bawah ini praktis tidak terbaca. */
export const MODUL_KRITIS = 0.17;
const MODUL_MAKS = 0.5;
const QUIET_MODUL = 10;
const TINGGI_BATANG_MIN = 5; // mm

export interface TataLetak {
  padding: number;
  fsNama: number; barisNama: number;
  fsKode: number; fsHarga: number;
  lebarBatang: number; tinggiBatang: number; modul: number;
  peringatan: string | null;
  /** true bila tidak akan terbaca sama sekali. */
  kritis: boolean;
}

export const tataLetak = (u: UkuranLabel, jumlahModul: number, isi: OpsiIsi): TataLetak => {
  const padding = u.tinggi < 20 ? 0.8 : 1.5;
  const fsNama = clamp(u.tinggi * 0.1, 1.9, 3.2);
  const fsKode = clamp(u.tinggi * 0.085, 1.7, 2.6);
  const fsHarga = clamp(u.tinggi * 0.12, 2.1, 4);
  const barisNama = u.tinggi >= 28 ? 2 : 1;
  const lh = 1.15;
  const celah = 0.5;
  let terpakai = 0;
  if (isi.tampilNama) terpakai += fsNama * lh * barisNama + celah;
  if (isi.tampilKode) terpakai += fsKode * lh + celah * 0.6;
  if (isi.tampilHarga) terpakai += fsHarga * lh + celah;
  const tinggiBatang = round(Math.max(0, u.tinggi - padding * 2 - terpakai), 2);

  const tersedia = u.lebar - padding * 2;
  const modul = Math.min(MODUL_MAKS, tersedia / (jumlahModul + QUIET_MODUL * 2));
  const lebarBatang = round(modul * jumlahModul, 2);

  // Lembar A4 dicetak printer laser/inkjet (≥300 dpi) yang sanggup batang
  // lebih tipis daripada printer label thermal 203 dpi.
  const min = u.jenis === 'lembar' ? 0.19 : MODUL_MIN;
  const batasKritis = u.jenis === 'lembar' ? 0.13 : MODUL_KRITIS;
  let peringatan: string | null = null;
  let kritis = false;
  if (modul < batasKritis) {
    kritis = true;
    peringatan = 'Batang terlalu rapat, hampir pasti tidak terbaca. Pakai label lebih lebar atau SKU lebih pendek.';
  } else if (modul < min) {
    peringatan = 'Batang rapat, bisa sulit di-scan. Sebaiknya pakai label lebih lebar atau SKU lebih pendek.';
  }
  if (tinggiBatang < TINGGI_BATANG_MIN) {
    kritis = kritis || tinggiBatang < 3;
    peringatan = (peringatan ? peringatan + ' ' : '') +
      'Barcode terlalu pendek. Sembunyikan nama atau harga, atau pakai label lebih tinggi.';
  }
  return { padding, fsNama, barisNama, fsKode, fsHarga, lebarBatang, tinggiBatang, modul: round(modul, 3), peringatan, kritis };
};

// ---------------------------------------------------------------------------
// HTML cetak
// ---------------------------------------------------------------------------

export { escapeHtml };

export interface ItemLabel {
  name: string;
  sku: string;
  harga: string;   // sudah diformat, mis. "Rp 25.000"
  satuan?: string;
}

const htmlLabel = (item: ItemLabel, u: UkuranLabel, isi: OpsiIsi): string => {
  const bc = barcodeUntukSku(item.sku);
  if (!bc.ok) {
    return `<div class="kosong">${escapeHtml(item.name)}<br>(${escapeHtml(bc.alasan)})</div>`;
  }
  const t = tataLetak(u, bc.pola.length, isi);
  const nama = isi.tampilNama
    ? `<div class="nama" style="font-size:${t.fsNama}mm;-webkit-line-clamp:${t.barisNama};max-height:${round(t.fsNama * 1.15 * t.barisNama, 2)}mm">${escapeHtml(item.name)}</div>`
    : '';
  const kode = isi.tampilKode ? `<div class="kode" style="font-size:${t.fsKode}mm">${escapeHtml(item.sku)}</div>` : '';
  const satuan = item.satuan ? `<span class="satuan"> / ${escapeHtml(item.satuan)}</span>` : '';
  const harga = isi.tampilHarga ? `<div class="harga" style="font-size:${t.fsHarga}mm">${escapeHtml(item.harga)}${satuan}</div>` : '';
  return `${nama}<div class="batang">${svgBarcode(bc.pola, t.lebarBatang, t.tinggiBatang)}</div>${kode}${harga}`;
};

export interface OpsiHtml {
  /** Jumlah label kosong di awal lembar A4 yang sudah terpakai sebagian. */
  lewati?: number;
  /** Untuk pratinjau di layar: hanya halaman pertama, tanpa perintah cetak. */
  pratinjau?: boolean;
}

/** Bagi label ke halaman-halaman. null = posisi yang dilewati (stiker sudah terpakai). */
export const bagiHalaman = <T,>(items: T[], u: UkuranLabel, lewati = 0): (T | null)[][] => {
  const per = labelPerHalaman(u);
  const skip = u.jenis === 'lembar' ? Math.max(0, Math.min(per - 1, Math.floor(lewati))) : 0;
  const semua: (T | null)[] = [...Array(skip).fill(null), ...items];
  const hasil: (T | null)[][] = [];
  for (let i = 0; i < semua.length; i += per) hasil.push(semua.slice(i, i + per));
  return hasil;
};

export const buatHtmlCetak = (items: ItemLabel[], u: UkuranLabel, isi: OpsiIsi, opsi: OpsiHtml = {}): string => {
  const kertas = ukuranKertas(u);
  let halaman = bagiHalaman(items, u, opsi.lewati);
  if (opsi.pratinjau) halaman = halaman.slice(0, 1);

  const htmlHalaman = halaman.map((isiHal) => {
    const label = isiHal.map((item, i) => {
      const kol = i % u.kolom;
      const bar = Math.floor(i / u.kolom);
      const kiri = round(u.margin.kiri + kol * (u.lebar + u.jarak.kolom), 2);
      const atas = round(u.margin.atas + bar * (u.tinggi + u.jarak.baris), 2);
      const posisi = `left:${kiri}mm;top:${atas}mm;width:${u.lebar}mm;height:${u.tinggi}mm`;
      if (!item) return opsi.pratinjau ? `<div class="label dilewati" style="${posisi}"></div>` : '';
      const pad = u.tinggi < 20 ? 0.8 : 1.5;
      return `<div class="label" style="${posisi};padding:${pad}mm">${htmlLabel(item, u, isi)}</div>`;
    }).join('');
    return `<div class="halaman" style="width:${kertas.lebar}mm;height:${kertas.tinggi}mm">${label}</div>`;
  }).join('');

  const garis = isi.garisPotong || opsi.pratinjau ? 'outline:0.2mm dashed #bbb;outline-offset:-0.1mm;' : '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Cetak Label Barcode</title><style>
@page { size: ${kertas.lebar}mm ${kertas.tinggi}mm; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: Arial, Helvetica, sans-serif; color: #000; ${opsi.pratinjau ? 'background:#e2e8f0;padding:4mm;' : ''} }
.halaman { position: relative; overflow: hidden; page-break-after: always; break-after: page; ${opsi.pratinjau ? 'background:#fff;margin:0 auto;box-shadow:0 1px 4px rgba(0,0,0,.25);' : ''} }
.halaman:last-child { page-break-after: auto; break-after: auto; }
.label { position: absolute; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.4mm; overflow: hidden; text-align: center; ${garis} }
.label.dilewati { background: repeating-linear-gradient(45deg,#f1f5f9,#f1f5f9 2mm,#e2e8f0 2mm,#e2e8f0 4mm); }
.nama { width: 100%; line-height: 1.15; font-weight: 600; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; word-break: break-word; }
.batang { display: flex; justify-content: center; width: 100%; }
.kode { line-height: 1.15; font-family: 'Courier New', monospace; letter-spacing: 0.05em; }
.harga { line-height: 1.15; font-weight: 800; white-space: nowrap; }
.satuan { font-weight: 400; font-size: 0.75em; }
.kosong { font-size: 2mm; color: #b91c1c; }
</style></head><body>${htmlHalaman}</body></html>`;
};

function round(n: number, d = 2) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}
