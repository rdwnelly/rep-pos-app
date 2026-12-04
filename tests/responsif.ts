/**
 * Uji penjaga folder tampilan responsif (styles/responsif + components/responsif).
 *
 * Cara menjalankan:  npm run test:responsif
 *
 * Yang dijaga:
 * - globals.css memuat styles/responsif/index.css sebagai baris pertama
 *   (@import wajib paling atas — kalau tidak, browser mengabaikannya).
 * - Setiap berkas CSS di folder terdaftar di index.css (tidak ada yang
 *   terlupa dimuat) dan setiap @import di index.css menunjuk berkas yang ada.
 * - Aturan khusus HP (@media max-width) tidak ditulis lagi di globals.css.
 * - Kelas-kelas baku tersedia.
 * - Menu "⋯" hanya ada satu: components/responsif/MenuLainnya.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

let gagal = 0;
let lolos = 0;
const cek = (nama: string, hasil: unknown, harapan: unknown) => {
  const ok = JSON.stringify(hasil) === JSON.stringify(harapan);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(hasil)}\n      harapan: ${JSON.stringify(harapan)}`}`);
};

const akar = process.cwd();
const baca = (p: string) => readFileSync(join(akar, p), 'utf8');
const tanpaKomentar = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

console.log('\nglobals.css memuat folder responsif\n');
const globals = tanpaKomentar(baca('app/globals.css')).trim();
cek('baris pertama: @import "../styles/responsif/index.css"',
  globals.split('\n')[0].trim(), '@import "../styles/responsif/index.css";');
cek('tidak ada aturan @media max-width di globals.css (tempatnya di styles/responsif)',
  (globals.match(/@media[^{]*max-width/g) || []).length, 0);

console.log('\nSemua berkas CSS di folder terdaftar\n');
const folder = 'styles/responsif';
const berkasCss = readdirSync(join(akar, folder)).filter((n) => n.endsWith('.css') && n !== 'index.css').sort();
const index = tanpaKomentar(baca(`${folder}/index.css`));
const diimpor = [...index.matchAll(/@import\s+["']\.\/([^"']+)["']/g)].map((m) => m[1]);
cek('setiap berkas CSS diimpor index.css', berkasCss.filter((n) => !diimpor.includes(n)), []);
cek('setiap @import menunjuk berkas yang ada', diimpor.filter((n) => !existsSync(join(akar, folder, n))), []);
cek('urutan impor sesuai nomor berkas', diimpor, [...diimpor].sort());
cek('index.css hanya berisi @import', index.replace(/@import[^;]+;/g, '').trim(), '');

console.log('\nKelas baku tersedia\n');
const semuaCss = berkasCss.map((n) => tanpaKomentar(baca(`${folder}/${n}`))).join('\n');
const wajib = [
  '.teks-judul-halaman', '.teks-judul-bagian', '.teks-isi', '.teks-label', '.teks-keterangan', '.teks-nominal-besar',
  '.kartu', '.kisi-ringkas', '.kisi-isian', '.tumpukan', '.daftar-baris',
  '.tombol', '.tombol-utama', '.tombol-kedua', '.tombol-wa', '.tombol-kecil', '.tombol-ikon', '.baris-aksi',
  '.kolom', '.label-kolom', '.input-nominal-besar', '.ruang-bilah-bawah', '.bilah-aksi-bawah', '.tabel-geser',
];
cek('semua kelas baku didefinisikan', wajib.filter((k) => !new RegExp(`\\${k}\\s*[{,:>]`).test(semuaCss)), []);
cek('tinggi sentuh minimal 40px di HP', /--tinggi-sentuh:\s*40px/.test(semuaCss), true);
cek('kolom isian 16px di HP (cegah zoom iPhone)', /font-size:\s*16px\s*!important/.test(semuaCss), true);

console.log('\nKomponen responsif\n');
const komponen = baca('components/responsif/index.ts');
cek('mengekspor Tombol, MenuLainnya, BarisAksi, Kartu, JudulHalaman, TabHalaman, useLayarLebar',
  ['Tombol', 'MenuLainnya', 'BarisAksi', 'Kartu', 'JudulHalaman', 'TabHalaman', 'useLayarLebar'].filter((n) => !new RegExp(`\\b${n}\\b`).test(komponen)), []);

const berkas: string[] = [];
const telusuri = (dir: string) => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) telusuri(p);
    else if (/\.(tsx|jsx)$/.test(n)) berkas.push(p);
  }
};
for (const d of ['screens', 'components', 'app']) telusuri(join(akar, d));
cek('menu "⋯" tidak dibuat ulang di layar lain',
  berkas.filter((f) => /const\s+MenuLainnya\s*=|function\s+MenuLainnya\b/.test(readFileSync(f, 'utf8')))
    .map((f) => relative(akar, f)).filter((f) => f !== 'components/responsif/MenuLainnya.tsx'), []);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
