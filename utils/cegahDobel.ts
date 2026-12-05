/**
 * Pencegahan Unit Usaha dan Produk dobel.
 *
 * Nama dianggap SAMA bila hanya berbeda huruf besar/kecil, spasi, atau
 * tanda baca: "Kafe & Resto", "kafe  &  resto", dan "Kafe-Resto" adalah
 * satu unit usaha. Dobel seperti itu memecah laporan — penjualan satu
 * unit usaha terbagi ke dua baris, stok satu barang ke dua produk.
 *
 * Fungsi di sini murni (tanpa Firestore) supaya bisa diuji; layar
 * Produk memanggilnya dengan daftar TERBARU dari server tepat sebelum
 * menyimpan, bukan daftar yang dimuat saat layar dibuka — perangkat
 * lain bisa saja baru menambah data yang sama.
 */
import type { Category, Product } from '../types';

/** Kunci pembanding: huruf kecil, tanpa aksen, tanpa spasi & tanda baca. */
export const kunciNama = (s: string | undefined | null): string =>
  (s ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Kode SKU/barcode: hanya spasi di tepi dan huruf besar/kecil yang diabaikan. */
export const kunciSku = (s: string | undefined | null): string => (s ?? '').trim().toLowerCase();

/** Nama yang ditampilkan/disimpan: spasi berlebih dirapikan. */
export const rapikanNama = (s: string): string => s.trim().replace(/\s+/g, ' ');

/** Unit usaha lain yang namanya sama. `kecualiId` = unit usaha yang sedang diedit. */
export function cariUnitUsahaDobel(
  nama: string,
  daftar: Category[],
  kecualiId?: string | null,
): Category | undefined {
  const k = kunciNama(nama);
  if (!k) return undefined;
  return daftar.find((c) => c && c.id !== kecualiId && kunciNama(c.name) === k);
}

export type ProdukDobel = { jenis: 'sku' | 'nama'; produk: Product };

/**
 * Produk lain dengan SKU atau nama yang sama. SKU diperiksa lebih dulu:
 * barcode kembar membuat pemindai kasir mengambil produk yang salah.
 *
 * Nama dibandingkan di SEMUA unit usaha. Barang yang sama memang dijual
 * di dua unit usaha harus dibedakan namanya (mis. "Air Mineral (Kafe)"),
 * supaya struk dan laporan Barang Terjual tidak menampilkan dua baris
 * kembar yang tidak bisa dibedakan.
 */
export function cariProdukDobel(
  produk: { name?: string; sku?: string },
  daftar: Product[],
  kecualiId?: string | null,
): ProdukDobel | undefined {
  const sku = kunciSku(produk.sku);
  if (sku) {
    const p = daftar.find((x) => x && x.id !== kecualiId && kunciSku(x.sku) === sku);
    if (p) return { jenis: 'sku', produk: p };
  }
  const nama = kunciNama(produk.name);
  if (nama) {
    const p = daftar.find((x) => x && x.id !== kecualiId && kunciNama(x.name) === nama);
    if (p) return { jenis: 'nama', produk: p };
  }
  return undefined;
}

/** Pesan penolakan yang menunjuk data yang sudah ada. */
export function pesanProdukDobel(d: ProdukDobel, input: { name?: string; sku?: string }): string {
  const ada = `"${d.produk.name}" (SKU ${d.produk.sku || '-'}, unit usaha ${d.produk.categoryName || '-'})`;
  return d.jenis === 'sku'
    ? `Kode SKU / Barcode "${(input.sku ?? '').trim()}" sudah dipakai produk ${ada}.\n\n`
      + `Satu barcode hanya boleh untuk satu produk. Gunakan tombol Edit pada produk itu, atau buat kode baru.`
    : `Produk bernama "${(input.name ?? '').trim()}" sudah ada: ${ada}.\n\n`
      + `Gunakan tombol Edit untuk mengubah produk itu. Bila memang barang berbeda, bedakan namanya `
      + `(contoh: "${rapikanNama(input.name ?? '')} (Kafe)").`;
}

/**
 * Kelompok data yang SUDAH terlanjur dobel, untuk ditampilkan sebagai
 * peringatan supaya admin bisa merapikannya (pindahkan produk, hapus
 * yang kembar). Hanya kelompok berisi ≥ 2 data yang dikembalikan.
 */
export function kelompokDobel<T>(daftar: T[], kunci: (x: T) => string): T[][] {
  const peta = new Map<string, T[]>();
  for (const x of daftar) {
    const k = kunci(x);
    if (!k) continue;
    const isi = peta.get(k);
    if (isi) isi.push(x); else peta.set(k, [x]);
  }
  return [...peta.values()].filter((g) => g.length > 1);
}

/**
 * Impor CSV: baris baru yang SKU/namanya sudah ada (di data maupun di
 * baris sebelumnya dalam berkas yang sama) dilewati. Baris yang membawa
 * ID produk yang ada adalah pembaruan, jadi hanya diperiksa terhadap
 * produk LAIN.
 */
export function saringImporProduk(
  baris: Product[],
  ada: Product[],
): { diterima: Product[]; dilewati: { baris: number; nama: string; alasan: string }[] } {
  const idAda = new Set(ada.map((p) => p.id));
  const terkumpul: Product[] = [...ada];
  const diterima: Product[] = [];
  const dilewati: { baris: number; nama: string; alasan: string }[] = [];

  baris.forEach((p, i) => {
    const pembaruan = !!p.id && idAda.has(p.id);
    const dobel = cariProdukDobel(p, terkumpul, pembaruan ? p.id : null);
    if (dobel) {
      dilewati.push({
        baris: i + 2, // baris 1 = judul kolom
        nama: p.name,
        alasan: dobel.jenis === 'sku'
          ? `SKU ${p.sku} sudah dipakai "${dobel.produk.name}"`
          : `nama sudah dipakai produk SKU ${dobel.produk.sku || '-'}`,
      });
      return;
    }
    diterima.push(p);
    if (pembaruan) {
      const i2 = terkumpul.findIndex((x) => x.id === p.id);
      terkumpul[i2] = p;
    } else {
      terkumpul.push(p);
    }
  });
  return { diterima, dilewati };
}

/**
 * Produk kembar dikelompokkan bila SKU ATAU namanya sama. Salinan dari
 * simpan ulang saat offline biasanya kembar di keduanya; dengan
 * penggabungan ini mereka muncul sebagai SATU kelompok, bukan dua.
 */
export function kelompokProdukKembar(daftar: Product[]): Product[][] {
  const induk = daftar.map((_, i) => i);
  const akar = (i: number): number => (induk[i] === i ? i : (induk[i] = akar(induk[i])));
  const satukan = (a: number, b: number) => { induk[akar(a)] = akar(b); };
  const pertama = new Map<string, number>();
  daftar.forEach((p, i) => {
    for (const k of [`s:${kunciSku(p.sku)}`, `n:${kunciNama(p.name)}`]) {
      if (k.length <= 2) continue; // kunci kosong
      const j = pertama.get(k);
      if (j === undefined) pertama.set(k, i); else satukan(i, j);
    }
  });
  const kelompok = new Map<number, Product[]>();
  daftar.forEach((p, i) => {
    const r = akar(i);
    const isi = kelompok.get(r);
    if (isi) isi.push(p); else kelompok.set(r, [p]);
  });
  return [...kelompok.values()].filter((g) => g.length > 1);
}

/**
 * Daftar terbaru dari server, tapi jangan menunggu selamanya: saat
 * offline Firestore bisa butuh beberapa detik sebelum beralih ke data
 * di perangkat. Lewat batas waktu, daftar cadangan (yang sudah di
 * layar) dipakai.
 */
export function denganBatasWaktu<T>(janji: Promise<T>, cadangan: T, ms = 4000): Promise<T> {
  return new Promise<T>((selesai) => {
    const timer = setTimeout(() => selesai(cadangan), ms);
    janji.then(
      (hasil) => { clearTimeout(timer); selesai(hasil); },
      () => { clearTimeout(timer); selesai(cadangan); },
    );
  });
}
