/**
 * Uji ujung-ke-ujung pemuat per rentang, terhadap emulator Firestore.
 *
 * Cara menjalankan:
 *   firebase emulators:exec --only firestore "npx tsx tests/emulator-rentang.ts"
 *
 * Yang diuji adalah getDataRentang() di services/firestore.ts apa
 * adanya — bukan salinan logikanya. `db` milik aplikasi diarahkan ke
 * emulator dari sini, tanpa mengubah kode aplikasi.
 *
 * Datanya disusun untuk setiap jebakan: piutang lama, retur yang asalnya
 * lama, retur lama yang asalnya lebih lama lagi (dua lompatan), arus kas
 * yang fakturnya lama, dokumen berformat ISO UTC yang jatuh di tepi
 * rentang, dan lebih dari 30 rujukan sekaligus (batas kueri `in`).
 *
 * Batasnya, dicatat jujur: emulator TIDAK menegakkan indeks komposit.
 * Kebutuhan indeks kueri-kueri ini diperiksa terpisah terhadap
 * firestore.indexes.json — semuanya memakai indeks yang sudah ada.
 */

const PROJECT = 'uji-rentang-data';

// Harus diatur SEBELUM modul aplikasi dimuat: src/lib/firebase.ts membaca
// konfigurasi dari sini saat pertama di-import.
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = PROJECT;
process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'uji-bukan-kunci-asli';
process.env.NEXT_PUBLIC_FIREBASE_APP_ID = 'uji';

let lolos = 0;
const gagal: string[] = [];

const cek = (nama: string, dapat: unknown, harap: unknown) => {
  if (JSON.stringify(dapat) === JSON.stringify(harap)) {
    console.log(`  ✓ ${nama}`);
    lolos++;
  } else {
    console.log(`  ✗ ${nama}`);
    console.log(`      dapat     : ${JSON.stringify(dapat)}`);
    console.log(`      seharusnya: ${JSON.stringify(harap)}`);
    gagal.push(nama);
  }
};

const urut = (xs: { id: string }[]) => xs.map((x) => x.id).sort();

(async () => {
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const { connectFirestoreEmulator, doc, setDoc } = await import('firebase/firestore');

  // Aturan longgar KHUSUS proyek uji ini. Aturan asli diuji di
  // tests/rules-*.mjs; di sini yang diuji kuerinya.
  const env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: `rules_version = '2';
        service cloud.firestore { match /databases/{d}/documents {
          match /{doc=**} { allow read, write: if true; } } }`,
    },
  });
  await env.clearFirestore();

  const { db } = await import('../src/lib/firebase');
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const { FirestoreService } = await import('../services/firestore');

  const tx = (id: string, date: string, extra: Record<string, unknown> = {}) =>
    setDoc(doc(db, 'transactions', id), {
      id, date, type: 'SALE', paymentStatus: 'LUNAS', totalAmount: 100, amountPaid: 100,
      items: [], customerName: 'Uji', cashierId: 'k', cashierName: 'K', ...extra,
    });
  const beli = (id: string, date: string, extra: Record<string, unknown> = {}) =>
    setDoc(doc(db, 'purchases', id), {
      id, date, type: 'PURCHASE', paymentStatus: 'LUNAS', totalAmount: 100, amountPaid: 100,
      supplierName: 'S', ...extra,
    });
  const kas = (id: string, date: string, extra: Record<string, unknown> = {}) =>
    setDoc(doc(db, 'cashflow', id), {
      id, date, type: 'MASUK', category: 'Penjualan', amount: 100, description: 'uji', ...extra,
    });

  await Promise.all([
    // Di dalam rentang 2026-11-01 .. 2026-11-30
    tx('t-dalam', '2026-11-15 10:00:00'),
    // Lama, lunas, tak dirujuk — HARUS terpotong
    tx('t-lama-lunas', '2026-08-01 10:00:00'),
    tx('t-jauh-di-luar', '2026-10-29 10:00:00'),
    // Lama, belum lunas — HARUS ikut (piutang)
    tx('t-lama-piutang', '2026-07-01 10:00:00', { paymentStatus: 'BELUM_LUNAS', amountPaid: 0 }),
    // Retur di dalam rentang, asalnya lama — asalnya HARUS tersusul
    tx('t-asal-lama', '2026-06-01 10:00:00'),
    tx('r-dalam', '2026-11-20 10:00:00', { type: 'RETURN', originalTransactionId: 't-asal-lama' }),
    // Retur LAMA (di luar rentang) — HARUS ikut, untuk hitungan sisa retur
    tx('r-lama', '2026-05-01 10:00:00', { type: 'RETURN', originalTransactionId: 't-asal-sangat-lama' }),
    tx('t-asal-sangat-lama', '2026-04-01 10:00:00'),
    // Faktur lama di balik arus kas dalam rentang — HARUS tersusul
    tx('t-dirujuk-kas', '2026-03-01 10:00:00'),
    // Format ISO UTC lama: 31 Okt 20:00 UTC = 1 Nov 05:00 WIT.
    // Menurut string mentah ia 31 Okt; bantalan ±1 hari yang menyelamatkannya.
    tx('t-iso-tepi', '2026-10-31T20:00:00.000Z'),

    kas('k-dalam', '2026-11-10 09:00:00', { referenceId: 't-dirujuk-kas' }),
    kas('k-beli-dalam', '2026-11-12 09:00:00', { type: 'KELUAR', category: 'Pelunasan Utang', referenceId: 'p-dirujuk-kas' }),
    kas('k-lama', '2026-02-01 09:00:00'),
    kas('k-rujukan-terhapus', '2026-11-11 09:00:00', { referenceId: 'sudah-dihapus' }),

    beli('p-dalam', '2026-11-05 10:00:00'),
    beli('p-lama-utang', '2026-01-01 10:00:00', { paymentStatus: 'BELUM_LUNAS', amountPaid: 0 }),
    beli('p-lama-lunas', '2026-01-02 10:00:00'),
    beli('p-dirujuk-kas', '2025-12-01 10:00:00'),
  ]);

  const R = { dari: '2026-11-01', sampai: '2026-11-30' };

  console.log('\nRiwayat & Utang: utang + pembelian + kas\n');
  const penuh = await FirestoreService.getDataRentang(R.dari, R.sampai, { utang: true, pembelian: true, kas: true });

  cek('transaksi = rentang + piutang + seluruh retur + rujukan (dua lompatan)', urut(penuh.transactions), [
    'r-dalam', 'r-lama', 't-asal-lama', 't-asal-sangat-lama', 't-dalam',
    't-dirujuk-kas', 't-iso-tepi', 't-lama-piutang',
  ].sort());
  cek('transaksi lama yang lunas & tak dirujuk TIDAK ikut',
    penuh.transactions.some((t) => t.id === 't-lama-lunas' || t.id === 't-jauh-di-luar'), false);
  cek('pembelian = rentang + utang + rujukan arus kas', urut(penuh.purchases),
    ['p-dalam', 'p-dirujuk-kas', 'p-lama-utang'].sort());
  cek('arus kas hanya rentangnya', urut(penuh.cashFlows),
    ['k-beli-dalam', 'k-dalam', 'k-rujukan-terhapus'].sort());
  cek('tidak ada dokumen ganda',
    new Set(penuh.transactions.map((t) => t.id)).size, penuh.transactions.length);
  cek('rujukan ke dokumen yang sudah dihapus tidak membuat galat', true, true);

  console.log('\nRiwayat Retur / Transfer: tanpa piutang\n');
  const tanpaUtang = await FirestoreService.getDataRentang(R.dari, R.sampai, { pembelian: true, kas: true });
  cek('piutang lama TIDAK ikut bila utang:false',
    tanpaUtang.transactions.some((t) => t.id === 't-lama-piutang'), false);
  cek('utang pembelian lama TIDAK ikut bila utang:false',
    tanpaUtang.purchases.some((p) => p.id === 'p-lama-utang'), false);
  cek('retur lama TETAP ikut (dipakai hitungan sisa retur)',
    tanpaUtang.transactions.some((t) => t.id === 'r-lama'), true);

  console.log('\nBarang Terjual / Riwayat Pelanggan: tanpa pembelian & kas\n');
  const minimal = await FirestoreService.getDataRentang(R.dari, R.sampai, { utang: true });
  cek('pembelian tidak dimuat', minimal.purchases.length, 0);
  cek('arus kas tidak dimuat', minimal.cashFlows.length, 0);
  cek('piutang lama ikut', minimal.transactions.some((t) => t.id === 't-lama-piutang'), true);

  console.log('\n"Semua" — kedua ujung kosong\n');
  const semua = await FirestoreService.getDataRentang('', '', { utang: true, pembelian: true, kas: true });
  // Dibandingkan per id, bukan per jumlah: versi pertama uji ini
  // mengharapkan angka 11 dan salah — yang disemai memang 10.
  cek('seluruh transaksi', urut(semua.transactions), [
    'r-dalam', 'r-lama', 't-asal-lama', 't-asal-sangat-lama', 't-dalam', 't-dirujuk-kas',
    't-iso-tepi', 't-jauh-di-luar', 't-lama-lunas', 't-lama-piutang',
  ].sort());
  cek('seluruh pembelian', urut(semua.purchases),
    ['p-dalam', 'p-dirujuk-kas', 'p-lama-lunas', 'p-lama-utang'].sort());
  cek('seluruh arus kas', urut(semua.cashFlows),
    ['k-beli-dalam', 'k-dalam', 'k-lama', 'k-rujukan-terhapus'].sort());

  console.log('\nRentang satu ujung\n');
  const sejak = await FirestoreService.getTransactionsDalamRentang('2026-11-01', '');
  cek('hanya "dari": tanpa batas akhir', sejak.some((t) => t.id === 't-dalam'), true);
  cek('hanya "dari": yang lebih tua terpotong', sejak.some((t) => t.id === 't-lama-lunas'), false);

  console.log('\nLebih dari 30 rujukan (batas kueri `in`)\n');
  const banyak = Array.from({ length: 35 }, (_, i) => `t-banyak-${String(i).padStart(2, '0')}`);
  await Promise.all(banyak.map((id) => tx(id, '2025-01-01 10:00:00')));
  const hasil = await FirestoreService.getTransactionsByIds([...banyak, 'tidak-ada', banyak[0]]);
  cek('35 id dipecah per 30, semuanya kembali, tanpa ganda', hasil.length, 35);

  console.log(
    gagal.length
      ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}:\n  - ${gagal.join('\n  - ')}\n`
      : `\nSemua ${lolos} uji lolos.\n`,
  );
  await env.cleanup();
  process.exit(gagal.length ? 1 : 0);
})().catch((e) => {
  console.error('Uji gagal berjalan:', e);
  process.exit(1);
});
