/**
 * Uji estimasi pengunjung dari penjualan tiket.
 *
 * Cara menjalankan:  npm run test:pengunjung
 *
 * Angka di sini adalah angka paling menonjol di layar Data Pengunjung —
 * "Total Pengunjung" — dan ikut tercetak di laporan resmi untuk dinas.
 * Versi sebelumnya menghitung hari yang sudah dilengkapi DUA KALI:
 * 10 pengunjung menjadi 20 begitu tombol Lengkapi ditekan, dan panel
 * "belum dicatat" tidak pernah kosong. Uji ini memakai rumus yang sama
 * dengan layar (lihat totalPengunjungSeluruhnya di screens/VisitorData.tsx).
 */
import { estimateVisitorsFromTransactions, estimateToVisitorLog, VISITOR_SOURCE_ESTIMATE } from '../utils/visitorEstimate';
import type { VisitorLog } from '../types';

let lolos = 0;
const gagal: string[] = [];
const cek = (nama: string, dapat: unknown, harap: unknown) => {
  if (JSON.stringify(dapat) === JSON.stringify(harap)) { console.log(`  ✓ ${nama}  -> ${JSON.stringify(dapat)}`); lolos++; }
  else { console.log(`  ✗ ${nama}\n      dapat ${JSON.stringify(dapat)}, harap ${JSON.stringify(harap)}`); gagal.push(nama); }
};

const kategori = [{ id: 'c1', name: 'Taman Etnik', visitorService: 'TIKET_MASUK' }] as any;
const tiket = (id: string, date: string, qty: number, nama = 'Tiket Dewasa', type = 'SALE') =>
  ({ id, date, type, items: [{ name: nama, categoryName: 'Taman Etnik', qty, finalPrice: 25000 }] }) as any;
const petugas = (day: string, pax: number): VisitorLog => ({
  id: `p-${day}-${pax}`, date: `${day} 09:00:00`, originType: 'NUSANTARA' as any, originRegion: 'Papua',
  segment: 'UMUM' as any, paxTotal: pax, paxAdult: pax, paxChild: 0, serviceTypes: ['TIKET_MASUK' as any],
  recordedById: 'k', recordedByName: 'K',
});

/** Rumus layar: tercatat (tersaring) − porsi estimasi tersimpan + estimasi terbaru. */
const totalLayar = (logs: VisitorLog[], tx: any[]) => {
  const est = estimateVisitorsFromTransactions({ transactions: tx, categories: kategori, existingLogs: logs });
  const tercatat = logs.reduce((a, l) => a + l.paxTotal, 0);
  const porsi = logs.filter(l => l.source === VISITOR_SOURCE_ESTIMATE).reduce((a, l) => a + l.paxTotal, 0);
  return { total: tercatat - porsi + est.reduce((a, e) => a + e.paxTotal, 0), panel: est.filter(e => e.perluDisimpan), est };
};
const simpan = (est: any[]) => est.filter(e => e.paxTotal > 0).map(e => estimateToVisitorLog(e, { id: 'k', name: 'K' }));

const H = '2026-11-28';
const tx10 = [tiket('t1', `${H} 10:00:00`, 10)];

console.log('\nTombol Lengkapi tidak boleh menggandakan angka\n');
const a = totalLayar([], tx10);
cek('sebelum Lengkapi: total', a.total, 10);
cek('sebelum Lengkapi: hari di panel', a.panel.length, 1);
const logs1 = simpan(a.panel);
const b = totalLayar(logs1, tx10);
cek('SESUDAH Lengkapi: total tidak berubah (dulu 20)', b.total, 10);
cek('SESUDAH Lengkapi: panel kosong (dulu tetap 1 hari)', b.panel.length, 0);
cek('menekan Lengkapi lagi tidak mengubah apa pun', totalLayar(simpan(b.panel).length ? [...logs1, ...simpan(b.panel)] : logs1, tx10).total, 10);

console.log('\nAngka berubah setelah disimpan\n');
const tx13 = [...tx10, tiket('t2', `${H} 15:00:00`, 3)];
const c = totalLayar(logs1, tx13);
cek('3 tiket baru: total', c.total, 13);
cek('3 tiket baru: hari itu ditawarkan lagi', c.panel.map(e => [e.day, e.paxTotal, e.paxTersimpan]), [[H, 13, 10]]);

const logs2 = [...logs1, petugas(H, 4)];
const d = totalLayar(logs2, tx10);
cek('petugas mencatat 4 dari 10: total tetap 10', d.total, 10);
cek('estimasi menyusut jadi 6 dan perlu diperbarui', d.panel.map(e => [e.paxTotal, e.paxTersimpan]), [[6, 10]]);

console.log('\nBaris estimasi basi harus dihapus, bukan ditulis 0\n');
const txRetur = [...tx10, tiket('r1', `${H} 16:00:00`, 10, 'Tiket Dewasa', 'RETURN')];
const e = totalLayar(logs1, txRetur);
cek('semua tiket diretur: total 0', e.total, 0);
cek('baris tersimpan ditandai basi (paxTotal 0, perlu ditulis)', e.panel.map(x => [x.paxTotal, x.paxTersimpan, x.perluDisimpan]), [[0, 10, true]]);

const f = totalLayar([...logs1, petugas(H, 10)], tx10);
cek('petugas akhirnya mencatat semuanya: total tetap 10', f.total, 10);
cek('estimasi lama jadi basi', f.panel.map(x => [x.paxTotal, x.paxTersimpan]), [[0, 10]]);

console.log('\nSyarat keras aturan Firestore\n');
const g = estimateVisitorsFromTransactions({
  transactions: [tiket('t1', `${H} 10:00:00`, 7), tiket('t2', `${H} 11:00:00`, 4, 'Tiket Anak')],
  categories: kategori, existingLogs: [petugas(H, 3)],
});
cek('dewasa + anak = total', g.every(x => x.paxAdult + x.paxChild === x.paxTotal), true);
cek('semuanya bilangan bulat', g.every(x => [x.paxTotal, x.paxAdult, x.paxChild].every(Number.isInteger)), true);
cek('sisa dibagi menurut proporsi tiket', g.map(x => [x.paxTotal, x.paxAdult, x.paxChild]), [[8, 5, 3]]);

console.log('\nHari dihitung menurut WIT\n');
// 31 Okt 20:00 UTC = 1 Nov 05:00 WIT
const h = estimateVisitorsFromTransactions({
  transactions: [tiket('t1', '2026-10-31T20:00:00.000Z', 2)], categories: kategori, existingLogs: [],
});
cek('tiket ISO UTC lama masuk ke hari WIT-nya', h.map(x => x.day), ['2026-11-01']);
cek('tanpa tiket dan tanpa estimasi tersimpan: kosong',
  estimateVisitorsFromTransactions({ transactions: [], categories: kategori, existingLogs: [] }).length, 0);

console.log(gagal.length ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal.length ? 1 : 0);
