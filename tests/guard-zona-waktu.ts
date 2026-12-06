/**
 * Penjaga: waktu toko selalu WIT, di perangkat mana pun.
 *
 * Cara menjalankan:  npm run test:zona
 *
 * Tanggal tersimpan berformat "YYYY-MM-DD HH:mm:ss" pada WIT, tanpa
 * keterangan zona. Setiap cara JavaScript yang "biasa" untuk membaca
 * atau menyusun tanggal memakai jam PERANGKAT atau UTC:
 *
 *   new Date("2026-11-30 10:00:00")   jam perangkat; Invalid Date di Safari
 *   d.toISOString().split('T')[0]     hari UTC — salah pukul 00:00–08:59 WIT
 *   d.getHours() / getDate() / ...    jam perangkat
 *   d.setHours(0, 0, 0, 0)            tengah malam perangkat (02:00 WIT di WIB)
 *   new Date(thn, bln, tgl)           tengah malam perangkat
 *   d.toLocaleDateString('id-ID')     ditampilkan dalam jam perangkat
 *
 * Semuanya benar di HP kasir yang disetel WIT dan salah di laptop admin
 * ber-WIB atau di server (UTC) — jenis bug yang tidak pernah terlihat
 * oleh orang yang menulisnya. Pakai parseWaktuToko, hariToko,
 * bagianWaktuToko, waktuToko, awalHariToko, tambahHari, dan
 * STORE_TIME_ZONE dari utils/index.ts.
 *
 * Memindai .js/.jsx juga: Berita Acara ditulis dalam .jsx, dan pemindaian
 * pertama yang hanya melihat .ts/.tsx melewatkannya.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const AKAR = process.cwd();
const DIPINDAI = ['screens', 'components', 'hooks', 'utils', 'services', 'app', 'context', 'lib'];
const EKSTENSI = /\.(ts|tsx|js|jsx|mjs)$/;

const ATURAN: { nama: string; pola: RegExp; kecuali?: (baris: string) => boolean }[] = [
  { nama: 'zona WIB (Asia/Jakarta)', pola: /Asia\/Jakarta/ },
  {
    nama: 'hari UTC lewat toISOString()',
    pola: /toISOString\(\)\.(split\(['"]T['"]\)\[0\]|slice\(0,\s*10\)|substring\(0,\s*10\))/,
  },
  {
    nama: 'tampilan tanggal tanpa timeZone',
    pola: /\.toLocale(Date|Time)?String\(/,
    // toLocaleString pada ANGKA (rupiah, persen) tidak menyangkut zona.
    kecuali: (b) => /timeZone|maximumFractionDigits|minimumFractionDigits|style:\s*['"]currency/.test(b),
  },
  { nama: 'komponen jam perangkat', pola: /\.(getHours|getMinutes|getDate|getMonth|getFullYear|getDay)\(\)/ },
  { nama: 'menyetel jam perangkat', pola: /\.(setHours|setDate|setMonth|setFullYear)\(/ },
  { nama: 'new Date(thn, bln, ...) — jam perangkat', pola: /new Date\(\s*[A-Za-z_][\w.]*\s*,\s*[\w.+\- ()]+\s*,/ },
];

/**
 * Aritmetika kalender yang SENGAJA memakai UTC: tanggal dijangkar ke
 * tengah hari UTC ("YYYY-MM-DDT12:00:00Z"), digeser, lalu dibaca kembali
 * dengan toISOString(). Tidak ada zona yang terlibat — hanya kalender.
 */
const DIKECUALIKAN: Record<string, string[]> = {
  'utils/index.ts': ['hari UTC lewat toISOString()'],
  'lib/portal-integration.ts': ['hari UTC lewat toISOString()'],
};

const kumpulkan = (jalur: string, hasil: string[] = []): string[] => {
  const penuh = join(AKAR, jalur);
  let st;
  try { st = statSync(penuh); } catch { return hasil; }
  if (st.isFile()) {
    if (EKSTENSI.test(jalur)) hasil.push(penuh);
    return hasil;
  }
  for (const nama of readdirSync(penuh)) {
    if (nama === 'node_modules' || nama === '.next') continue;
    kumpulkan(join(jalur, nama), hasil);
  }
  return hasil;
};

const berkas = DIPINDAI.flatMap((d) => kumpulkan(d));
const pelanggaran: string[] = [];

for (const f of berkas) {
  const rel = relative(AKAR, f);
  readFileSync(f, 'utf8').split('\n').forEach((isi, i) => {
    const bersih = isi.trim();
    if (bersih.startsWith('//') || bersih.startsWith('*') || bersih.startsWith('/*')) return;
    for (const a of ATURAN) {
      if (!a.pola.test(isi)) continue;
      if (a.kecuali?.(isi)) continue;
      if (DIKECUALIKAN[rel]?.includes(a.nama)) continue;
      pelanggaran.push(`${rel}:${i + 1}  [${a.nama}]  ${bersih.slice(0, 80)}`);
    }
  });
}

console.log(`\nMemindai ${berkas.length} berkas untuk pemakaian jam perangkat\n`);
if (pelanggaran.length) {
  console.log(`  ✗ ${pelanggaran.length} tempat membaca atau menampilkan waktu bukan dalam WIT:`);
  pelanggaran.forEach((p) => console.log(`      ${p}`));
  console.log('\n  Pakai fungsi waktu toko di utils/index.ts (parseWaktuToko, hariToko, ...).\n');
  process.exit(1);
}
console.log('  ✓ semua waktu dibaca, disusun, dan ditampilkan dalam WIT\n');
