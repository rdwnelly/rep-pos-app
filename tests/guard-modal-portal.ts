/**
 * Penjaga: setiap modal harus dirender lewat createPortal ke <body>.
 *
 * Cara menjalankan:  npm run test:modal
 *
 * Latar, karena ini bukan aturan gaya penulisan tapi cacat tampilan:
 *
 * Seluruh div akar layar di aplikasi ini memakai kelas `animate-fade-in`.
 * Animasinya berakhir pada `transform: translateY(0)` dengan fill-mode
 * `forwards`, jadi setelah animasinya selesai transform-nya MENETAP.
 * Nilainya bukan `none` — dan menurut CSS, elemen yang punya transform
 * menjadi containing block bagi semua anak `position: fixed` di dalamnya.
 *
 * Akibatnya `fixed inset-0` di dalam sebuah layar tidak lagi mengacu ke
 * jendela, melainkan ke kotak div akar layar itu — yang tingginya bisa
 * setinggi seluruh tabel. Modalnya tetap dirender, hanya diletakkan di
 * puncak kotak itu dan terjebak di dalam stacking context-nya. Di layar,
 * gejalanya: tombol ditekan, tidak ada apa pun yang muncul.
 *
 * Itu persis yang terjadi pada "Lihat Nota" di Riwayat Transfer, dan
 * ternyata pada lima modal lain di layar berbeda. Semuanya satu sebab,
 * dan satu obat: portal ke <body>, keluar dari ancestor ber-transform.
 *
 * Uji ini memindai berkas sumber, bukan perilaku runtime — justru itu
 * yang dibutuhkan, karena yang dijaga adalah cara menuliskannya.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const AKAR = process.cwd();
const DIPINDAI = ['screens', 'components'];

/**
 * Seberapa jauh ke atas `createPortal(` masih dianggap membungkus —
 * dihitung dalam baris KODE. Komentar dan baris kosong dilewati, karena
 * penjelasan panjang di atas sebuah modal pernah membuat penjaga ini
 * melaporkan modal yang sebenarnya sudah diportalkan.
 */
const JANGKAUAN = 12;

const barisKode = (isi: string): boolean => {
  const b = isi.trim();
  return b !== '' && !b.startsWith('*') && !b.startsWith('//') && !b.startsWith('/*');
};

/**
 * Yang bukan modal, jadi tidak perlu portal. Masing-masing dengan
 * alasannya, supaya penambahan berikutnya harus beralasan juga.
 */
const DIKECUALIKAN: Record<string, string> = {
  'components/Layout.tsx':
    'overlay drawer menu — berada di akar, bukan di dalam layar ber-transform',
  'screens/RealStockCheck.tsx':
    'penangkap klik di belakang dropdown, bukan dialog',
  'screens/POS.tsx':
    'panel keranjang layar penuh — bukan dialog, dan akar POS sendiri h-full w-full',
  'screens/BackdateEntry.tsx':
    'panel keranjang layar penuh, sama seperti POS',
};

/** Penanda bahwa sebuah elemen fixed memang dialog yang menutupi layar. */
const TAMPAK_MODAL = (isi: string): boolean =>
  /fixed inset-0/.test(isi)
  && /bg-(black|slate|white)\/|bg-slate-\d{3}\//.test(isi);

const berkasTsx = (dir: string): string[] =>
  readdirSync(join(AKAR, dir))
    .filter((n) => n.endsWith('.tsx'))
    .map((n) => `${dir}/${n}`);

const pelanggaran: string[] = [];
let diperiksa = 0;

for (const rel of DIPINDAI.flatMap(berkasTsx)) {
  const baris = readFileSync(join(AKAR, rel), 'utf8').split('\n');

  baris.forEach((isi, i) => {
    // Komentar yang menyebut `fixed inset-0` bukan markup.
    const bersih = isi.trim();
    if (bersih.startsWith('*') || bersih.startsWith('//')) return;
    if (!TAMPAK_MODAL(isi)) return;

    diperiksa++;
    let terbungkus = false;
    let kode = 0;
    for (let k = i; k >= 0 && kode <= JANGKAUAN; k--) {
      if (baris[k].includes('createPortal(')) {
        terbungkus = true;
        break;
      }
      if (barisKode(baris[k])) kode++;
    }

    if (!terbungkus) {
      if (rel in DIKECUALIKAN) return;
      pelanggaran.push(`${rel}:${i + 1}  ${bersih.slice(0, 70)}`);
    }
  });
}

console.log(`\nMemeriksa ${diperiksa} elemen fixed inset-0 yang tampak sebagai modal\n`);

if (pelanggaran.length) {
  console.log(`  ✗ ${pelanggaran.length} modal TIDAK lewat portal:`);
  pelanggaran.forEach((p) => console.log(`      ${p}`));
  console.log(
    '\n  Bungkus dengan createPortal(<div .../>, document.body).'
    + '\n  Tanpa itu modalnya terjebak di dalam ancestor ber-transform'
    + '\n  (animate-fade-in) dan tidak terlihat sama sekali.\n',
  );
  process.exit(1);
}

console.log('  ✓ semua modal dirender lewat portal ke <body>');

/**
 * Lapisan modal. Panel drawer menu memakai z-50 (lihat catatan di
 * components/BottomNav.tsx), jadi modal yang juga z-50 berada di
 * lapisan yang sama dengan drawer — bukan di atasnya.
 */
const terlalurendah: string[] = [];
for (const rel of DIPINDAI.flatMap(berkasTsx)) {
  if (rel in DIKECUALIKAN) continue;
  readFileSync(join(AKAR, rel), 'utf8').split('\n').forEach((isi, i) => {
    const bersih = isi.trim();
    if (bersih.startsWith('*') || bersih.startsWith('//')) return;
    if (TAMPAK_MODAL(isi) && /\bz-50\b/.test(isi)) {
      terlalurendah.push(`${rel}:${i + 1}`);
    }
  });
}

if (terlalurendah.length) {
  console.log(`  ✗ ${terlalurendah.length} modal masih di z-50, selapis dengan drawer menu:`);
  terlalurendah.forEach((p) => console.log(`      ${p}`));
  console.log('      Pakai z-[60] atau lebih.\n');
  process.exit(1);
}

console.log('  ✓ tidak ada modal yang tertinggal di lapisan drawer (z-50)');

/**
 * Modal yang dibuka DARI modal lain harus berada di lapisan lebih
 * tinggi dari semua modal biasa.
 *
 * Ini bukan aturan gaya: pop-up Tambah Pesanan sempat dipasang di
 * z-[60] sementara modal Detail Transaksi yang membukanya memakai
 * z-[99999]. Pop-up-nya terbuka, tersembunyi utuh di balik modal
 * induknya, dan di layar tampak seperti tombol yang tidak berfungsi.
 *
 * Angka z di aplikasi ini hasil tumpukan sejarah, bukan rancangan.
 * Yang dijaga bukan angkanya, hanya urutannya.
 */
const DI_ATAS_MODAL_LAIN = 'components/TambahPesananModal.tsx';

const zDari = (isi: string): number | null => {
  const kurung = isi.match(/\bz-\[(\d+)\]/);
  if (kurung) return Number(kurung[1]);
  const biasa = isi.match(/\bz-(\d+)\b/);
  return biasa ? Number(biasa[1]) : null;
};

const lapisanModal = (rel: string): number[] => {
  const hasil: number[] = [];
  readFileSync(join(AKAR, rel), 'utf8').split('\n').forEach((isi) => {
    const bersih = isi.trim();
    if (bersih.startsWith('*') || bersih.startsWith('//')) return;
    if (!TAMPAK_MODAL(isi)) return;
    const z = zDari(isi);
    if (z !== null) hasil.push(z);
  });
  return hasil;
};

const zAtas = lapisanModal(DI_ATAS_MODAL_LAIN);
if (zAtas.length === 0) {
  console.log(`  ✗ ${DI_ATAS_MODAL_LAIN} tidak punya lapisan z yang terbaca`);
  process.exit(1);
}

const zLain = DIPINDAI.flatMap(berkasTsx)
  .filter((rel) => rel !== DI_ATAS_MODAL_LAIN && !(rel in DIKECUALIKAN))
  .flatMap((rel) => lapisanModal(rel).map((z) => ({ rel, z })));

const tertinggi = zLain.reduce<{ rel: string; z: number } | null>(
  (puncak, k) => (!puncak || k.z > puncak.z ? k : puncak), null);

const terendahDiAtas = Math.min(...zAtas);
if (tertinggi && terendahDiAtas <= tertinggi.z) {
  console.log(
    `  ✗ ${DI_ATAS_MODAL_LAIN} di z-${terendahDiAtas}, `
    + `tapi ${tertinggi.rel} memakai z-${tertinggi.z}`,
  );
  console.log('      Pop-up yang dibuka dari modal lain akan tertimpa modal induknya.');
  console.log(`      Naikkan lapisannya di atas ${tertinggi.z}.\n`);
  process.exit(1);
}

console.log(
  `  ✓ Tambah Pesanan (z-${terendahDiAtas}) di atas modal tertinggi lain`
  + (tertinggi ? ` (${tertinggi.rel} z-${tertinggi.z})` : '') + '\n',
);
