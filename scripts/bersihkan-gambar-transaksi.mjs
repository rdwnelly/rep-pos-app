/**
 * Membuang gambar produk yang tersalin ke item transaksi LAMA.
 *
 * Latar: keranjang dulu menyalin seluruh produk — termasuk gambar base64
 * — ke setiap item transaksi. Audit produksi 30 Nov 2026: 57,4 MB dari
 * 63,2 MB data (91%) adalah gambar itu, tidak dipakai layar mana pun.
 * Sejak commit a6e940f transaksi baru tidak lagi menyimpannya; skrip ini
 * membersihkan yang sudah terlanjur ada. Hasilnya bukan soal kuota
 * penyimpanan (masih jauh), tapi KECEPATAN: Laporan Bulanan mengunduh
 * seluruh transaksi setiap kali dibuka — ±62 MB, menjadi ±4 MB.
 *
 * Pemakaian:
 *   export GOOGLE_APPLICATION_CREDENTIALS=~/rep-secrets/sa.json
 *   node scripts/bersihkan-gambar-transaksi.mjs            # simulasi
 *   node scripts/bersihkan-gambar-transaksi.mjs --apply    # jalankan
 *
 * ────────────────────────────────────────────────────────────────────
 * YANG DIUBAH DAN YANG TIDAK — bagian terpenting dari skrip ini.
 *
 *   - HANYA field `image` di dalam `items` pada koleksi transactions dan
 *     open_bills. Tidak ada dokumen yang dihapus. Nama, qty, harga, HPP,
 *     tanggal, pembayaran — tidak tersentuh.
 *   - Sebelum menulis, hasilnya dibandingkan dengan aslinya: harus sama
 *     persis kecuali `image`. Selisih sekecil apa pun → dokumen dilewati.
 *   - Setiap penulisan memakai prasyarat "belum berubah sejak dibaca".
 *     Kasir yang sedang mengubah transaksi yang sama (pelunasan, retur,
 *     Tambah Pesanan) tidak tertimpa — dokumen itu dilewati dan bisa
 *     dibersihkan pada putaran berikutnya.
 *   - Gambar di koleksi `products` TIDAK disentuh: itu yang ditampilkan
 *     di grid Kasir.
 *
 * KUOTA (Spark: 50.000 baca dan 20.000 tulis per hari, dipakai bersama
 * aplikasi kasir): setiap transaksi dibaca sekali, termasuk pada mode
 * simulasi; yang bergambar ditulis sekali. Penulisan dibatasi --batas
 * (bawaan 15.000) supaya kasir tetap punya sisa kuota tulis. Jalankan di
 * luar jam ramai. Skrip aman dijalankan ulang: dokumen yang sudah bersih
 * tidak ditulis lagi.
 * ────────────────────────────────────────────────────────────────────
 */
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldPath } from 'firebase-admin/firestore';
import { readFileSync } from 'node:fs';
import { bersihkanItem, samaKecualiGambar } from './lib/bersihkan-gambar.mjs';
import { formatUkuran } from './lib/ukuran-dokumen.mjs';

const apply = process.argv.includes('--apply');
const KELUARAN_JSON = process.argv.includes('--json');
const argNilai = (nama, bawaan) => {
  const i = process.argv.indexOf(nama);
  return i >= 0 ? process.argv[i + 1] : bawaan;
};
const BATAS = Math.max(0, Number(argNilai('--batas', 15000)) || 0);
const UKURAN_HALAMAN = 300;
const SERENTAK = 8;

// ── Kredensial (emulator untuk uji tidak membutuhkannya) ────────────
const keEmulator = !!process.env.FIRESTORE_EMULATOR_HOST;
const inline = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!keEmulator && !inline && !keyPath) {
  console.error('Kredensial belum diset.\n  export GOOGLE_APPLICATION_CREDENTIALS=/path/di/luar/repo/sa.json');
  process.exit(1);
}
initializeApp(
  keEmulator && !inline && !keyPath
    ? { projectId: process.env.GCLOUD_PROJECT || 'demo-bersih' }
    : { credential: cert(inline ? JSON.parse(inline) : JSON.parse(readFileSync(keyPath, 'utf8'))) },
);
const db = getFirestore();

const log = (...a) => { if (!KELUARAN_JSON) console.log(...a); };
const angka = (n) => Number(n || 0).toLocaleString('id-ID');

log(apply
  ? 'MODE JALANKAN — gambar di item transaksi akan dibuang.\n'
  : 'MODE SIMULASI — tidak ada yang diubah. Tambahkan --apply untuk menjalankan.\n');

const ringkas = {
  dipindai: 0, bergambar: 0, item: 0, byte: 0,
  diperbarui: 0, dilewatiBersamaan: 0, dilewatiPemeriksaan: 0, gagal: 0, tersisaBatas: 0,
  baca: 0, tulis: 0,
};
const contohGagal = [];

/** Tulis satu dokumen, hanya bila belum berubah sejak dibaca. */
const tulis = async (snap, itemsBersih) => {
  try {
    await snap.ref.update({ items: itemsBersih }, { lastUpdateTime: snap.updateTime });
    ringkas.tulis += 1;
    ringkas.diperbarui += 1;
  } catch (e) {
    // 9 = FAILED_PRECONDITION: dokumennya diubah orang lain sesudah dibaca.
    if (e?.code === 9 || /FAILED_PRECONDITION/i.test(String(e?.message))) {
      ringkas.dilewatiBersamaan += 1;
    } else {
      ringkas.gagal += 1;
      if (contohGagal.length < 5) contohGagal.push(`${snap.ref.path}: ${e?.message || e}`);
    }
  }
};

for (const nama of ['transactions', 'open_bills']) {
  let terakhir = null;
  for (;;) {
    let q = db.collection(nama).orderBy(FieldPath.documentId()).select('items').limit(UKURAN_HALAMAN);
    if (terakhir) q = q.startAfter(terakhir);
    const halaman = await q.get();
    ringkas.baca += Math.max(1, halaman.size);
    if (halaman.empty) break;
    terakhir = halaman.docs[halaman.docs.length - 1];

    const antrean = [];
    for (const snap of halaman.docs) {
      ringkas.dipindai += 1;
      const asli = snap.get('items');
      const { items: bersih, dibuang, byte } = bersihkanItem(asli);
      if (dibuang === 0) continue;

      ringkas.bergambar += 1;
      ringkas.item += dibuang;
      ringkas.byte += byte;

      if (!samaKecualiGambar(asli, bersih)) {
        ringkas.dilewatiPemeriksaan += 1;
        continue;
      }
      if (!apply) continue;
      if (ringkas.diperbarui + antrean.length >= BATAS) {
        ringkas.tersisaBatas += 1;
        continue;
      }
      antrean.push([snap, bersih]);
    }

    // Beberapa penulisan sekaligus, tapi tidak terlalu banyak.
    for (let i = 0; i < antrean.length; i += SERENTAK) {
      await Promise.all(antrean.slice(i, i + SERENTAK).map(([s, b]) => tulis(s, b)));
    }
    if (halaman.size < UKURAN_HALAMAN) break;
  }
}

if (KELUARAN_JSON) {
  console.log(JSON.stringify({ apply, ...ringkas, contohGagal }));
  process.exit(ringkas.gagal > 0 ? 1 : 0);
}

log(`Dokumen dipindai              : ${angka(ringkas.dipindai)}`);
log(`Masih menyimpan gambar        : ${angka(ringkas.bergambar)} dokumen (${angka(ringkas.item)} item)`);
log(`${(apply ? 'Ruang yang dibebaskan' : 'Ruang yang akan dibebaskan').padEnd(30)}: ± ${formatUkuran(ringkas.byte)}`);
if (ringkas.dilewatiPemeriksaan) {
  log(`Dilewati (pemeriksaan gagal)  : ${angka(ringkas.dilewatiPemeriksaan)} — bentuk datanya tidak terduga, tidak disentuh`);
}
if (apply) {
  log(`\nDiperbarui                    : ${angka(ringkas.diperbarui)}`);
  if (ringkas.dilewatiBersamaan) log(`Dilewati (sedang diubah kasir): ${angka(ringkas.dilewatiBersamaan)} — jalankan ulang nanti`);
  if (ringkas.tersisaBatas) log(`Tertunda (batas --batas)      : ${angka(ringkas.tersisaBatas)} — jalankan ulang besok`);
  if (ringkas.gagal) {
    log(`GAGAL                         : ${angka(ringkas.gagal)}`);
    contohGagal.forEach((c) => log(`   ${c}`));
  }
} else if (ringkas.bergambar > 0) {
  log(`\nPerkiraan penulisan bila --apply: ${angka(Math.min(ringkas.bergambar, BATAS))} dari kuota 20.000 per hari.`);
}
log(`\nKuota terpakai: ± ${angka(ringkas.baca)} baca, ${angka(ringkas.tulis)} tulis.`);
process.exit(ringkas.gagal > 0 ? 1 : 0);
