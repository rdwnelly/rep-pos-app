/**
 * Uji skrip audit ukuran data terhadap emulator.
 *
 * Cara menjalankan:
 *   firebase emulators:exec --only firestore "node tests/emulator-audit.mjs"
 *
 * Skrip audit akan dijalankan terhadap basis data sungguhan dengan
 * kredensial Admin, dan menjanjikan dua hal yang tidak boleh meleset:
 *   1. HANYA MEMBACA — tidak ada satu dokumen pun yang berubah;
 *   2. HEMAT KUOTA — tidak membaca setiap dokumen untuk mengukurnya.
 * Keduanya diuji di sini, bersama ketepatan angkanya terhadap data yang
 * ukurannya diketahui persis.
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { ukuranDokumen, ukuranGambar } from '../scripts/lib/ukuran-dokumen.mjs';

const PROJECT = 'demo-audit-uji';
if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Jalankan lewat firebase emulators:exec.');
  process.exit(1);
}
initializeApp({ projectId: PROJECT });
const db = getFirestore();

let lolos = 0;
const gagal = [];
const cek = (nama, benar, detail = '') => {
  if (benar) { console.log(`  ✓ ${nama}`); lolos++; }
  else { console.log(`  ✗ ${nama}  ${detail}`); gagal.push(nama); }
};

// ── Data yang ukurannya diketahui ───────────────────────────────────
const GAMBAR = 'data:image/jpeg;base64,' + 'A'.repeat(8000);
const item = { id: 'p1', name: 'Noken', qty: 1, finalPrice: 150000, hpp: 60000, image: GAMBAR };
const tx = (date) => ({ date, type: 'SALE', totalAmount: 300000, amountPaid: 300000, items: [item, item] });

const batch = db.batch();
for (let i = 0; i < 30; i++) batch.set(db.doc(`transactions/a${String(i).padStart(2, '0')}`), tx(`2025-06-${String(1 + (i % 28)).padStart(2, '0')} 10:00:00`));
for (let i = 0; i < 30; i++) batch.set(db.doc(`transactions/b${String(i).padStart(2, '0')}`), tx(`2026-11-${String(1 + (i % 28)).padStart(2, '0')} 10:00:00`));
for (let i = 0; i < 5; i++) batch.set(db.doc(`products/p${i}`), { name: `Produk ${i}`, price: 1000, ...(i < 2 ? { image: GAMBAR } : {}) });
for (let i = 0; i < 10; i++) batch.set(db.doc(`cashflow/c${i}`), { date: `2026-10-${String(10 + i)} 09:00:00`, amount: 5000, category: 'Operasional' });
await batch.commit();
const JUMLAH_DOKUMEN = 75;

// Sidik jari seluruh isi basis data SEBELUM audit.
const sidikJari = async () => {
  const bagian = [];
  for (const k of ['transactions', 'products', 'cashflow']) {
    const s = await db.collection(k).get();
    s.forEach((d) => bagian.push(`${d.ref.path}:${JSON.stringify(d.data())}:${d.updateTime.toMillis()}`));
  }
  return bagian.sort().join('|');
};
const sebelum = await sidikJari();

// ── Jalankan skrip audit apa adanya ─────────────────────────────────
const keluaran = execFileSync('node', ['scripts/audit-ukuran-data.mjs', '--json', '--sampel', '20'], {
  env: { ...process.env, GCLOUD_PROJECT: PROJECT, GOOGLE_APPLICATION_CREDENTIALS: '', FIREBASE_SERVICE_ACCOUNT_JSON: '' },
  encoding: 'utf8',
});
const r = JSON.parse(keluaran.trim().split('\n').pop());
const k = (nama) => r.koleksi.find((x) => x.nama === nama);

console.log('\nHanya membaca\n');
cek('isi basis data sama persis sebelum dan sesudah audit', (await sidikJari()) === sebelum);
const sumber = readFileSync('scripts/audit-ukuran-data.mjs', 'utf8');
cek('tidak ada pemanggilan tulis di kode skrip',
  !/\.(set|update|delete|add|create)\s*\(|\.batch\s*\(|runTransaction|bulkWriter|recursiveDelete/.test(sumber));

console.log('\nHemat kuota\n');
cek(`tidak membaca seluruh dokumen (${r.bacaTerpakai} baca untuk ${JUMLAH_DOKUMEN} dokumen)`,
  r.bacaTerpakai < JUMLAH_DOKUMEN);

console.log('\nAngka sesuai data\n');
const tx1 = tx('2026-11-01 10:00:00');
const ukuranTx = ukuranDokumen('transactions/a00', tx1);
const gambarTx = ukuranGambar(tx1);
cek('jumlah transaksi', k('transactions')?.jumlah === 60, JSON.stringify(k('transactions')?.jumlah));
cek('transaksi diukur dari SAMPEL (bukan dibaca utuh)', k('transactions')?.pastinya === false);
cek('perkiraan ukuran transaksi tepat', Math.abs(k('transactions').total - 60 * ukuranTx) < 60,
  `${k('transactions').total} vs ${60 * ukuranTx}`);
cek('porsi gambar transaksi tepat', Math.abs(k('transactions').totalGambar - 60 * gambarTx) < 60);
cek('gambar adalah bagian terbesar transaksi', k('transactions').totalGambar / k('transactions').total > 0.9,
  `${(k('transactions').totalGambar / k('transactions').total * 100).toFixed(1)}%`);
cek('per tahun: 30 + 30', JSON.stringify(k('transactions').perTahun) === JSON.stringify({ 2025: 30, 2026: 30 }),
  JSON.stringify(k('transactions').perTahun));
cek('365 hari terakhir: 30 transaksi', k('transactions').setahun === 30, String(k('transactions').setahun));
cek('produk dibaca utuh (koleksi kecil), angkanya pasti', k('products')?.pastinya === true && k('products').jumlah === 5);
cek('produk: hanya 2 yang bergambar', Math.abs(k('products').totalGambar - 2 * (GAMBAR.length + 1)) < 1);
cek('arus kas tanpa gambar', k('cashflow')?.totalGambar === 0);
cek('gambar di item dipisahkan dari gambar produk',
  Math.abs(r.totalGambarItem - 60 * gambarTx) < 60 && r.totalGambar - r.totalGambarItem === k('products').totalGambar);
cek('proyeksi tanpa gambar jauh lebih lambat', r.tumbuhTanpaGambar < r.tumbuh / 10,
  `${r.tumbuhTanpaGambar} vs ${r.tumbuh}`);

console.log(gagal.length ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal.length ? 1 : 0);
