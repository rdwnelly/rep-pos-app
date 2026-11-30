/**
 * Uji aturan visitor_logs (Data Pengunjung).
 *
 * Cara menjalankan:
 *   firebase emulators:exec --only firestore "node tests/rules-pengunjung.mjs"
 *
 * Dua hal yang dijaga:
 *
 *   1. Baris ESTIMASI bisa disegarkan oleh petugas mana pun. Dulu petugas
 *      B yang menekan "Lengkapi" untuk hari yang estimasinya pernah
 *      disimpan petugas A selalu ditolak, dan layar hanya berkata
 *      "periksa console".
 *
 *   2. Pengecualian itu TIDAK bocor ke catatan petugas: catatan yang
 *      diisi manusia tetap hanya bisa diubah pencatatnya atau Admin, dan
 *      tidak bisa diubah menjadi "estimasi" untuk menembus aturan itu.
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'uji-rules-pengunjung',
  firestore: { host: '127.0.0.1', port: 8080, rules: readFileSync('firestore.rules', 'utf8') },
});

const sebagai = (uid, role) => env.authenticatedContext(uid, { role }).firestore();
const kasirA = () => sebagai('kasirA', 'CASHIER');
const kasirB = () => sebagai('kasirB', 'CASHIER');
const admin = () => sebagai('admin1', 'ADMIN');

let lolos = 0;
const gagal = [];
const cek = async (nama, janji, harusnya) => {
  try {
    await (harusnya === 'boleh' ? assertSucceeds(janji) : assertFails(janji));
    console.log(`  ✓ ${nama}  (${harusnya})`);
    lolos++;
  } catch {
    console.log(`  ✗ ${nama}  — seharusnya ${harusnya}`);
    gagal.push(nama);
  }
};

const siapkan = async (jalur, data) =>
  env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), jalur), data); });

const log = (o = {}) => ({
  date: '2026-11-28 10:00:00',
  originType: 'NUSANTARA', originRegion: 'Papua Barat Daya', segment: 'UMUM',
  paxTotal: 3, paxAdult: 2, paxChild: 1,
  serviceTypes: ['TIKET_MASUK'],
  recordedById: 'kasirA', recordedByName: 'Kasir A',
  ...o,
});
const estimasi = (o = {}) => log({
  date: '2026-11-28 12:00:00', originRegion: 'BELUM DIDATA', source: 'ESTIMASI_TIKET', ...o,
});

await env.clearFirestore();

console.log('\nMencatat kunjungan\n');
await cek('kasir mencatat atas namanya sendiri', setDoc(doc(kasirA(), 'visitor_logs/a1'), log()), 'boleh');
await cek('kasir mencatat atas nama orang lain', setDoc(doc(kasirB(), 'visitor_logs/b1'), log()), 'ditolak');
await cek('jumlah pecahan (2,5 orang)', setDoc(doc(kasirA(), 'visitor_logs/a2'),
  log({ paxTotal: 2.5, paxAdult: 2.5, paxChild: 0 })), 'ditolak');
await cek('dewasa + anak ≠ total', setDoc(doc(kasirA(), 'visitor_logs/a3'), log({ paxTotal: 5 })), 'ditolak');
await cek('nol pengunjung', setDoc(doc(kasirA(), 'visitor_logs/a4'),
  log({ paxTotal: 0, paxAdult: 0, paxChild: 0 })), 'ditolak');

console.log('\nCatatan petugas tetap terlindungi\n');
await siapkan('visitor_logs/milikA', log());
await cek('kasir B mengubah catatan kasir A', setDoc(doc(kasirB(), 'visitor_logs/milikA'),
  log({ recordedById: 'kasirB', paxTotal: 9, paxAdult: 9, paxChild: 0 })), 'ditolak');
await cek('kasir A mengoreksi catatannya sendiri', setDoc(doc(kasirA(), 'visitor_logs/milikA'),
  log({ paxTotal: 4, paxAdult: 3, paxChild: 1 })), 'boleh');
await cek('admin mengoreksi catatan kasir A', setDoc(doc(admin(), 'visitor_logs/milikA'),
  log({ paxTotal: 5, paxAdult: 4, paxChild: 1 })), 'boleh');

console.log('\nBaris estimasi bisa disegarkan petugas mana pun\n');
await siapkan('visitor_logs/est_2026-11-28', estimasi());
await cek('kasir B menyegarkan estimasi yang disimpan kasir A',
  setDoc(doc(kasirB(), 'visitor_logs/est_2026-11-28'),
    estimasi({ recordedById: 'kasirB', recordedByName: 'Kasir B', paxTotal: 13, paxAdult: 12, paxChild: 1 })), 'boleh');
await cek('kasir B menghapus estimasi basi', deleteDoc(doc(kasirB(), 'visitor_logs/est_2026-11-28')), 'boleh');

console.log('\nPengecualian itu tidak bocor\n');
await siapkan('visitor_logs/est_2026-11-29', estimasi({ date: '2026-11-29 12:00:00' }));
await cek('menyegarkan estimasi ATAS NAMA orang lain',
  setDoc(doc(kasirB(), 'visitor_logs/est_2026-11-29'),
    estimasi({ date: '2026-11-29 12:00:00', recordedById: 'kasirA' })), 'ditolak');
await cek('mengubah estimasi menjadi catatan petugas (sumber dibuang)',
  setDoc(doc(kasirB(), 'visitor_logs/est_2026-11-29'),
    log({ date: '2026-11-29 12:00:00', recordedById: 'kasirB', source: '' })), 'ditolak');

// Catatan petugas yang id-nya kebetulan berawalan est_ tetap terlindungi:
// sumber lamanya bukan estimasi.
await siapkan('visitor_logs/est_palsu', log());
await cek('catatan petugas berid est_ diubah orang lain',
  setDoc(doc(kasirB(), 'visitor_logs/est_palsu'),
    estimasi({ recordedById: 'kasirB' })), 'ditolak');

// Catatan petugas biasa tidak bisa "disulap" jadi estimasi.
await cek('catatan petugas ditandai estimasi oleh orang lain',
  setDoc(doc(kasirB(), 'visitor_logs/milikA'),
    estimasi({ recordedById: 'kasirB' })), 'ditolak');

console.log(gagal.length
  ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}:\n  - ${gagal.join('\n  - ')}\n`
  : `\nSemua ${lolos} uji lolos.\n`);
await env.cleanup();
process.exit(gagal.length ? 1 : 0);
