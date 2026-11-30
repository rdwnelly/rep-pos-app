/**
 * Uji skrip pembersih gambar transaksi terhadap emulator.
 *
 * Cara menjalankan:
 *   firebase emulators:exec --only firestore "node tests/emulator-bersihkan-gambar.mjs"
 *
 * Skrip ini MENULIS ke data keuangan produksi, jadi yang dijaga:
 *   - simulasi tidak mengubah apa pun;
 *   - --apply membuang HANYA gambar — setiap field lain sama persis;
 *   - dokumen yang sudah bersih, dan produk, tidak ditulis ulang;
 *   - aman dijalankan ulang; --batas dipatuhi;
 *   - prasyarat lastUpdateTime benar-benar mencegah penimpaan perubahan
 *     kasir yang terjadi di tengah jalan.
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const PROJECT = 'demo-bersih-uji';
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error('Jalankan lewat firebase emulators:exec.'); process.exit(1); }
initializeApp({ projectId: PROJECT });
const db = getFirestore();

let lolos = 0;
const gagal = [];
const cek = (nama, benar, detail = '') => {
  if (benar) { console.log(`  ✓ ${nama}`); lolos++; } else { console.log(`  ✗ ${nama}  ${detail}`); gagal.push(nama); }
};
const jalankan = (...arg) => {
  try {
    const out = execFileSync('node', ['scripts/bersihkan-gambar-transaksi.mjs', '--json', ...arg], {
      env: { ...process.env, GCLOUD_PROJECT: PROJECT, GOOGLE_APPLICATION_CREDENTIALS: '', FIREBASE_SERVICE_ACCOUNT_JSON: '' },
      encoding: 'utf8',
    });
    return JSON.parse(out.trim().split('\n').pop());
  } catch (e) {
    return JSON.parse(String(e.stdout).trim().split('\n').pop());
  }
};

const G = 'data:image/jpeg;base64,' + 'A'.repeat(4000);
const item = (id, gambar = true) => ({
  id, name: `Barang ${id}`, qty: 2, finalPrice: 15000, hpp: 9000, categoryName: 'Taman Etnik', unit: 'Pcs',
  ...(gambar ? { image: G } : {}),
});
const tx = (items, extra = {}) => ({
  date: '2026-06-01 10:00:00', type: 'SALE', totalAmount: 30000, amountPaid: 30000, paymentStatus: 'LUNAS',
  customerName: 'Uji', paymentHistory: [{ amount: 30000, method: 'CASH' }], items, ...extra,
});
const buangGambar = (d) => ({ ...d, items: Array.isArray(d.items) ? d.items.map(({ image, ...s }) => s) : d.items });

// ── Data: 650 transaksi bergambar (> 2 halaman), plus kasus khusus ───
const seed = async () => {
  for (let awal = 0; awal < 650; awal += 400) {
    const b = db.batch();
    for (let i = awal; i < Math.min(650, awal + 400); i++) b.set(db.doc(`transactions/g${String(i).padStart(4, '0')}`), tx([item('a'), item('b')]));
    await b.commit();
  }
  const b = db.batch();
  b.set(db.doc('transactions/bersih'), tx([item('a', false)]));
  b.set(db.doc('transactions/campur'), tx([item('a'), item('b', false)]));
  b.set(db.doc('transactions/aneh'), tx('bukan array'));
  b.set(db.doc('open_bills/ob1'), { billNumber: 'OB-1', items: [item('a')] });
  b.set(db.doc('products/p1'), { name: 'Noken', price: 150000, image: G });
  await b.commit();
};
await seed();

const potret = async () => {
  const m = new Map();
  for (const k of ['transactions', 'open_bills', 'products']) {
    (await db.collection(k).get()).forEach((d) => m.set(d.ref.path, { data: d.data(), waktu: d.updateTime.toMillis() }));
  }
  return m;
};
const awal = await potret();
const BERGAMBAR = 650 + 1 /*campur*/ + 1 /*ob1*/;

console.log('\nSimulasi\n');
const sim = jalankan();
cek('menemukan semua dokumen bergambar', sim.bergambar === BERGAMBAR, `${sim.bergambar} vs ${BERGAMBAR}`);
cek('memindai melewati beberapa halaman', sim.dipindai === 650 + 3 + 1, String(sim.dipindai));
const sesudahSim = await potret();
cek('TIDAK ADA yang berubah', [...awal].every(([p, v]) => sesudahSim.get(p)?.waktu === v.waktu));
cek('tidak ada penulisan', sim.tulis === 0);

console.log('\nJalankan (--apply)\n');
const r = jalankan('--apply');
cek('semua dokumen bergambar diperbarui', r.diperbarui === BERGAMBAR, `${r.diperbarui}`);
cek('tidak ada yang gagal', r.gagal === 0, JSON.stringify(r.contohGagal));
const akhir = await potret();
const masihBergambar = [...akhir].filter(([p, v]) => !p.startsWith('products/')
  && Array.isArray(v.data.items) && v.data.items.some((i) => i && 'image' in i));
cek('tidak tersisa satu gambar pun di transaksi / open bill', masihBergambar.length === 0, masihBergambar.map(([p]) => p).join(','));
const berubahSelainGambar = [...awal].filter(([p, v]) => !p.startsWith('products/')
  && JSON.stringify(buangGambar(v.data)) !== JSON.stringify(akhir.get(p).data));
cek('SETIAP field lain sama persis (harga, qty, HPP, pembayaran, tanggal)', berubahSelainGambar.length === 0,
  berubahSelainGambar.slice(0, 3).map(([p]) => p).join(','));
cek('gambar PRODUK tidak tersentuh', akhir.get('products/p1').data.image === G
  && akhir.get('products/p1').waktu === awal.get('products/p1').waktu);
cek('transaksi yang sudah bersih tidak ditulis ulang', akhir.get('transactions/bersih').waktu === awal.get('transactions/bersih').waktu);
cek('items yang bukan array dibiarkan', akhir.get('transactions/aneh').waktu === awal.get('transactions/aneh').waktu);

console.log('\nDijalankan ulang\n');
const ulang = jalankan('--apply');
cek('putaran kedua tidak menulis apa pun', ulang.diperbarui === 0 && ulang.tulis === 0, JSON.stringify(ulang));

console.log('\nBatas penulisan\n');
for (let i = 0; i < 12; i++) await db.doc(`transactions/baru${i}`).set(tx([item('a')]));
const dibatasi = jalankan('--apply', '--batas', '5');
cek('hanya 5 yang ditulis', dibatasi.diperbarui === 5, String(dibatasi.diperbarui));
cek('sisanya dilaporkan tertunda', dibatasi.tersisaBatas === 7, String(dibatasi.tersisaBatas));

console.log('\nTidak menimpa perubahan kasir di tengah jalan\n');
// Persis langkah yang dipakai skrip: baca lewat select('items'), lalu
// tulis dengan prasyarat waktu pembaruan hasil bacaan itu.
await db.doc('transactions/rebutan').set(tx([item('a')], { amountPaid: 0, paymentStatus: 'BELUM_LUNAS' }));
const [snap] = (await db.collection('transactions').where('__name__', '==', db.doc('transactions/rebutan')).select('items').get()).docs;
await db.doc('transactions/rebutan').update({ amountPaid: 30000, paymentStatus: 'LUNAS', items: [item('a'), item('c')] }); // kasir melunasi & menambah barang
let ditolak = false;
try {
  await snap.ref.update({ items: [item('a', false)] }, { lastUpdateTime: snap.updateTime });
} catch (e) {
  ditolak = e?.code === 9;
}
const rebutan = (await db.doc('transactions/rebutan').get()).data();
cek('penulisan dengan bacaan basi DITOLAK (FAILED_PRECONDITION)', ditolak);
cek('pelunasan dan barang tambahan kasir tetap utuh', rebutan.paymentStatus === 'LUNAS' && rebutan.items.length === 2);
cek('skrip memang memakai prasyarat itu',
  /update\(\{ items: itemsBersih \}, \{ lastUpdateTime: snap\.updateTime \}\)/.test(readFileSync('scripts/bersihkan-gambar-transaksi.mjs', 'utf8')));

console.log(gagal.length ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal.length ? 1 : 0);
