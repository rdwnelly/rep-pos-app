/**
 * Audit ukuran data Firestore — HANYA MEMBACA, tidak mengubah apa pun.
 *
 * Menjawab tiga pertanyaan sebelum memutuskan kebijakan penyimpanan:
 *   1. Seberapa besar data per koleksi, dan seberapa jauh dari batas
 *      1 GiB paket Spark?
 *   2. Berapa porsi yang berupa gambar produk yang tersalin ke setiap
 *      item transaksi?
 *   3. Seberapa cepat tumbuhnya — dan kapan batas itu tercapai, dengan
 *      dan tanpa gambar tersebut?
 *
 * Pemakaian (sama seperti skrip komisi yatim):
 *   export GOOGLE_APPLICATION_CREDENTIALS=~/rep-secrets/sa.json
 *   node scripts/audit-ukuran-data.mjs
 *   node scripts/audit-ukuran-data.mjs --sampel 100     # lebih hemat kuota
 *
 * ────────────────────────────────────────────────────────────────────
 * HEMAT KUOTA — dan kenapa itu penting.
 *
 * Pembacaan lewat Admin SDK memakai kuota 50.000 baca/hari yang SAMA
 * dengan aplikasi kasir. Audit yang membaca setiap dokumen untuk
 * mengukurnya bisa menghabiskan kuota itu, dan kasir berhenti sampai
 * pukul 17:00 WIT. Karena itu:
 *   - jumlah dokumen dihitung dengan count(): 1 baca per 1.000 dokumen;
 *   - ukuran diukur dari SAMPEL (bawaan 200 per koleksi: 100 terbaru +
 *     100 tertua), lalu dikalikan jumlah dokumennya;
 *   - koleksi kecil (≤ ukuran sampel) dibaca utuh, jadi angkanya pasti.
 * Jumlah baca yang terpakai dicetak di akhir.
 *
 * Ukuran yang dicetak adalah PERKIRAAN data dokumen, menurut rumus
 * penyimpanan Firestore (scripts/lib/ukuran-dokumen.mjs). Entri indeks
 * tidak termasuk; bandingkan dengan "Stored data" di Firebase Console.
 * ────────────────────────────────────────────────────────────────────
 */
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'node:fs';
import {
  ukuranDokumen, ukuranGambar, formatUkuran, biayaHitung,
} from './lib/ukuran-dokumen.mjs';

// ── Argumen ─────────────────────────────────────────────────────────
const argNilai = (nama, bawaan) => {
  const i = process.argv.indexOf(nama);
  return i >= 0 ? process.argv[i + 1] : bawaan;
};
const SAMPEL = Math.min(1000, Math.max(10, Number(argNilai('--sampel', 200)) || 200));
const KELUARAN_JSON = process.argv.includes('--json');
const BATAS_SPARK = 1024 ** 3;

// ── Kredensial ──────────────────────────────────────────────────────
// Emulator (untuk uji) tidak butuh kredensial; produksi wajib.
const keEmulator = !!process.env.FIRESTORE_EMULATOR_HOST;
const inline = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!keEmulator && !inline && !keyPath) {
  console.error('Kredensial belum diset.\n  export GOOGLE_APPLICATION_CREDENTIALS=/path/di/luar/repo/sa.json');
  process.exit(1);
}
initializeApp(
  keEmulator && !inline && !keyPath
    ? { projectId: process.env.GCLOUD_PROJECT || 'demo-audit' }
    : { credential: cert(inline ? JSON.parse(inline) : JSON.parse(readFileSync(keyPath, 'utf8'))) },
);
const db = getFirestore();

// ── Tanggal toko (WIT) ──────────────────────────────────────────────
const hariIniWIT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jayapura', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
const mundurHari = (hari, n) => {
  const d = new Date(`${hari}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const setahunLalu = mundurHari(hariIniWIT, 365);

let bacaTerpakai = 0;
const hitung = async (query) => {
  const n = (await query.count().get()).data().count;
  bacaTerpakai += biayaHitung(n);
  return n;
};
const ambil = async (query) => {
  const snap = await query.get();
  bacaTerpakai += Math.max(1, snap.size); // kueri kosong tetap dihitung 1 baca
  return snap.docs;
};

const angka = (n) => Number(n || 0).toLocaleString('id-ID');
const persen = (a, b) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '-');

if (!KELUARAN_JSON) {
  console.log('AUDIT UKURAN DATA FIRESTORE — hanya membaca, tidak ada yang diubah.');
  console.log(`Tanggal (WIT): ${hariIniWIT}   Sampel per koleksi: ${SAMPEL}\n`);
}

// ── Ukur setiap koleksi ─────────────────────────────────────────────
const hasil = [];
for (const ref of await db.listCollections()) {
  const nama = ref.id;
  const jumlah = await hitung(ref);
  if (jumlah === 0) {
    hasil.push({ nama, jumlah: 0, rataRata: 0, rataGambar: 0, total: 0, totalGambar: 0, pastinya: true, perTahun: {}, setahun: 0 });
    continue;
  }

  let sampel;
  let pastinya = false;
  if (jumlah <= SAMPEL) {
    sampel = await ambil(ref);
    pastinya = true;
  } else {
    const separuh = Math.floor(SAMPEL / 2);
    const terbaru = await ambil(ref.orderBy('date', 'desc').limit(separuh));
    if (terbaru.length > 0) {
      const tertua = await ambil(ref.orderBy('date', 'asc').limit(separuh));
      const peta = new Map([...terbaru, ...tertua].map((d) => [d.ref.path, d]));
      sampel = [...peta.values()];
    } else {
      sampel = await ambil(ref.limit(SAMPEL)); // koleksi tanpa field `date`
    }
  }

  const ukuran = sampel.map((d) => ukuranDokumen(d.ref.path, d.data()));
  const gambar = sampel.map((d) => ukuranGambar(d.data()));
  const rataRata = ukuran.reduce((a, b) => a + b, 0) / sampel.length;
  const rataGambar = gambar.reduce((a, b) => a + b, 0) / sampel.length;

  // Per tahun dan pertumbuhan setahun terakhir, untuk koleksi bertanggal.
  // Rentang string "YYYY" .. "YYYY+1" cocok untuk format kanonik maupun
  // ISO, karena keduanya diawali tahun.
  const tahunSampel = sampel
    .map((d) => d.get('date'))
    .filter((v) => typeof v === 'string' && /^\d{4}/.test(v))
    .map((v) => Number(v.slice(0, 4)));
  const perTahun = {};
  let setahun = 0;
  if (tahunSampel.length > 0) {
    const dari = Math.min(...tahunSampel);
    const sampai = Math.max(...tahunSampel);
    for (let t = dari; t <= sampai; t++) {
      perTahun[t] = pastinya
        ? tahunSampel.filter((x) => x === t).length
        : await hitung(ref.where('date', '>=', String(t)).where('date', '<', String(t + 1)));
    }
    setahun = await hitung(ref.where('date', '>=', setahunLalu));
  }

  hasil.push({
    nama, jumlah, rataRata, rataGambar, pastinya, perTahun, setahun,
    total: rataRata * jumlah,
    totalGambar: rataGambar * jumlah,
  });
}

// ── Ringkasan ───────────────────────────────────────────────────────
hasil.sort((a, b) => b.total - a.total);
/**
 * Koleksi yang menyimpan SALINAN gambar produk di dalam itemnya.
 * Gambar di sini tidak dipakai layar mana pun — beda dengan gambar di
 * koleksi `products`, yang memang ditampilkan di grid Kasir.
 */
const KOLEKSI_ITEM = new Set(['transactions', 'open_bills']);
const total = hasil.reduce((a, h) => a + h.total, 0);
const totalGambar = hasil.reduce((a, h) => a + h.totalGambar, 0);
const totalGambarItem = hasil
  .filter((h) => KOLEKSI_ITEM.has(h.nama))
  .reduce((a, h) => a + h.totalGambar, 0);
const tumbuh = hasil.reduce((a, h) => a + h.setahun * h.rataRata, 0);
const tumbuhTanpaGambar = hasil.reduce(
  (a, h) => a + h.setahun * (h.rataRata - (KOLEKSI_ITEM.has(h.nama) ? h.rataGambar : 0)),
  0,
);
const sisa = Math.max(0, BATAS_SPARK - total);
const tahunLagi = (laju) => (laju > 0 ? sisa / laju : Infinity);

if (KELUARAN_JSON) {
  console.log(JSON.stringify({ hariIniWIT, total, totalGambar, totalGambarItem, tumbuh, tumbuhTanpaGambar, bacaTerpakai, koleksi: hasil }));
  process.exit(0);
}

console.log(`${'Koleksi'.padEnd(26)}${'Dokumen'.padStart(10)}${'Rata-rata'.padStart(12)}${'Perkiraan'.padStart(12)}${'Gambar'.padStart(9)}`);
console.log('─'.repeat(69));
for (const h of hasil) {
  console.log(
    `${(h.nama + (h.pastinya ? '' : '*')).padEnd(26)}`
    + `${angka(h.jumlah).padStart(10)}`
    + `${formatUkuran(h.rataRata).padStart(12)}`
    + `${formatUkuran(h.total).padStart(12)}`
    + `${persen(h.totalGambar, h.total).padStart(9)}`,
  );
}
console.log('─'.repeat(69));
console.log('* = diperkirakan dari sampel; tanpa tanda = dibaca utuh, angkanya pasti.\n');

console.log(`TOTAL data dokumen     : ${formatUkuran(total)}  (${persen(total, BATAS_SPARK)} dari 1 GiB Spark)`);
console.log(`  gambar tersalin ke item transaksi / open bill (tidak dipakai): ${formatUkuran(totalGambarItem)}  (${persen(totalGambarItem, total)})`);
console.log(`  gambar lain, terutama produk (dipakai layar Kasir)         : ${formatUkuran(totalGambar - totalGambarItem)}  (${persen(totalGambar - totalGambarItem, total)})`);
console.log('  Belum termasuk indeks — "Stored data" di Firebase Console biasanya lebih besar.\n');

const fmtTahun = (t) => {
  if (!Number.isFinite(t)) return 'tidak tercapai';
  if (t > 100) return 'lebih dari 100 tahun lagi';
  return `± ${t.toFixed(1).replace('.', ',')} tahun lagi`;
};
console.log(`Pertumbuhan 365 hari terakhir: +${formatUkuran(tumbuh)}/tahun`);
console.log(`  → batas 1 GiB tercapai      : ${fmtTahun(tahunLagi(tumbuh))}`);
console.log(`  → bila tanpa gambar di item : +${formatUkuran(tumbuhTanpaGambar)}/tahun, ${fmtTahun(tahunLagi(tumbuhTanpaGambar))}`);
console.log('    (perbaikan "gambar tidak lagi tersalin ke transaksi" sudah ada di kode; berlaku setelah deploy)\n');

const bertanggal = hasil.filter((h) => Object.keys(h.perTahun).length > 0);
if (bertanggal.length > 0) {
  console.log('Dokumen per tahun:');
  for (const h of bertanggal) {
    const isi = Object.entries(h.perTahun).map(([t, n]) => `${t}: ${angka(n)}`).join('   ');
    console.log(`  ${h.nama.padEnd(24)}${isi}`);
  }
  console.log('');
}

console.log(`Kuota baca yang dipakai audit ini: ± ${angka(bacaTerpakai)} dari 50.000 per hari.`);
