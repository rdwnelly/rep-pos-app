/**
 * Uji ujung-ke-ujung: gambar produk TIDAK ikut tersimpan di transaksi.
 *
 * Cara menjalankan:
 *   firebase emulators:exec --only firestore "npx tsx tests/emulator-tanpa-gambar.ts"
 *
 * Memanggil fungsi penyimpanan yang sebenarnya (services/firestore.ts)
 * lalu membaca kembali dokumen yang benar-benar tersimpan. Yang dijaga:
 * gambar hilang dari item, sementara SEMUA data lain — nama, qty, harga,
 * HPP, unit usaha — tetap utuh; dan gambar di dokumen PRODUK tidak
 * tersentuh, karena layar Kasir menampilkannya dari sana.
 */
const PROJECT = 'uji-tanpa-gambar';
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = PROJECT;
process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'uji-bukan-kunci-asli';
process.env.NEXT_PUBLIC_FIREBASE_APP_ID = 'uji';

let lolos = 0;
const gagal: string[] = [];
const cek = (nama: string, dapat: unknown, harap: unknown) => {
  if (JSON.stringify(dapat) === JSON.stringify(harap)) { console.log(`  ✓ ${nama}`); lolos++; }
  else { console.log(`  ✗ ${nama}\n      dapat ${JSON.stringify(dapat)}\n      harap ${JSON.stringify(harap)}`); gagal.push(nama); }
};

const GAMBAR = 'data:image/jpeg;base64,' + 'A'.repeat(12_000);

(async () => {
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const { connectFirestoreEmulator, doc, getDoc, setDoc } = await import('firebase/firestore');
  const env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: {
      host: '127.0.0.1', port: 8080,
      rules: `rules_version = '2'; service cloud.firestore { match /databases/{d}/documents {
        match /{x=**} { allow read, write: if true; } } }`,
    },
  });
  await env.clearFirestore();

  const { db } = await import('../src/lib/firebase');
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const { FirestoreService } = await import('../services/firestore');

  const produk = {
    id: 'p1', name: 'Noken', sku: 'NK1', categoryId: 'c1', categoryName: 'Kerajinan',
    stock: 50, hpp: 60000, price: 150000, unit: 'Pcs', image: GAMBAR,
  };
  await setDoc(doc(db, 'products', 'p1'), produk);

  const item = { ...produk, qty: 2, finalPrice: 150000 };          // persis seperti keranjang POS
  const tanpaGambar = (({ image, ...s }) => s)(item);
  const baca = async (jalur: string) => (await getDoc(doc(db, jalur))).data() as any;
  const adaGambar = (d: any) => (d?.items || []).some((i: any) => 'image' in i);

  const dasar = {
    date: '2026-11-30 10:00:00', type: 'SALE', totalAmount: 300000, amountPaid: 300000, change: 0,
    paymentStatus: 'LUNAS', paymentMethod: 'CASH', customerName: 'Uji', cashierId: 'k', cashierName: 'K',
  };

  console.log('\nTransaksi baru dari Kasir\n');
  const tx = await FirestoreService.addTransaction({ ...dasar, id: 'tx1', items: [item] } as any);
  const tx1 = await baca('transactions/tx1');
  cek('gambar tidak tersimpan', adaGambar(tx1), false);
  cek('data item lain tetap utuh', tx1.items[0], tanpaGambar);
  cek('nilai kembalian ke kasir juga tanpa gambar', adaGambar(tx), false);
  cek('stok produk tetap berkurang', (await baca('products/p1')).stock, 48);
  cek('gambar di dokumen PRODUK tidak tersentuh', (await baca('products/p1')).image === GAMBAR, true);

  console.log('\nTransaksi LAMA yang sudah terlanjur bergambar\n');
  await setDoc(doc(db, 'transactions', 'lama'), { ...dasar, id: 'lama', items: [item, item] });
  cek('prasyarat: transaksi lama memang bergambar', adaGambar(await baca('transactions/lama')), true);
  await FirestoreService.updateTransaction({ ...dasar, id: 'lama', items: [item, item], amountPaid: 300000 } as any);
  const lama = await baca('transactions/lama');
  cek('pelunasan/retur membersihkan gambarnya', adaGambar(lama), false);
  cek('kedua baris barang tetap ada', lama.items.length, 2);

  console.log('\nTambah Pesanan\n');
  await setDoc(doc(db, 'transactions', 'tp'), { ...dasar, id: 'tp', items: [item] });
  await FirestoreService.tambahPesananTransaksi(
    { ...dasar, id: 'tp', items: [item, { ...item, qty: 1 }], totalAmount: 450000 } as any,
    [{ id: 'p1', qty: 1 }],
  );
  cek('struk revisi tanpa gambar', adaGambar(await baca('transactions/tp')), false);

  console.log('\nOpen bill (pesanan meja)\n');
  await FirestoreService.saveOpenBill({ id: 'ob1', billNumber: 'OB-1', items: [item] } as any);
  cek('open bill tanpa gambar', adaGambar(await baca('open_bills/ob1')), false);
  await FirestoreService.saveOpenBillsBulk([
    { id: 'ob2', billNumber: 'OB-2', items: [item] },
    { id: 'ob3', billNumber: 'OB-3', items: [item] },
  ] as any);
  cek('pemindahan open bill tanpa gambar',
    [adaGambar(await baca('open_bills/ob2')), adaGambar(await baca('open_bills/ob3'))], [false, false]);

  console.log(gagal.length ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}\n` : `\nSemua ${lolos} uji lolos.\n`);
  await env.cleanup();
  process.exit(gagal.length ? 1 : 0);
})().catch((e) => { console.error('Uji gagal berjalan:', e); process.exit(1); });
