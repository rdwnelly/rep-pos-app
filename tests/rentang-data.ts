/**
 * Uji pemuatan data per rentang tanggal.
 *
 * Cara menjalankan:  npm run test:rentang
 *
 * Memotong unduhan ke rentang tanggal menghemat kuota, tapi kesalahannya
 * tidak berbunyi: data yang hilang karena terpotong terlihat persis
 * seperti data yang memang tidak ada. Tiga hal yang dijaga di sini:
 *
 *   - rentangBawaan: tepat 30 hari, termasuk saat melintasi akhir
 *     bulan, akhir tahun, dan tahun kabisat;
 *   - gabungUnik: tidak ada dokumen yang tercatat dua kali saat rentang,
 *     piutang, dan retur digabung — kalau ada, totalnya berlipat;
 *   - rujukanHilang: retur yang transaksi asalnya di luar rentang, dan
 *     baris arus kas yang fakturnya di luar rentang, tetap tersusul.
 */
import { rentangBawaan, HARI_RENTANG_BAWAAN } from '../utils';
import { gabungUnik, rujukanHilang } from '../utils/gabungData';

let lolos = 0;
const gagal: string[] = [];

const cek = (nama: string, dapat: unknown, harap: unknown) => {
  if (JSON.stringify(dapat) === JSON.stringify(harap)) {
    console.log(`  ✓ ${nama}  -> ${JSON.stringify(dapat)}`);
    lolos++;
  } else {
    console.log(`  ✗ ${nama}`);
    console.log(`      dapat     : ${JSON.stringify(dapat)}`);
    console.log(`      seharusnya: ${JSON.stringify(harap)}`);
    gagal.push(nama);
  }
};

const selisihHari = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

console.log('\nRentang bawaan\n');

cek('jumlah hari bawaan', HARI_RENTANG_BAWAAN, 30);
cek('tengah bulan', rentangBawaan('2026-11-30'), { dari: '2026-11-01', sampai: '2026-11-30' });
cek('awal bulan — tidak menyusut jadi satu hari',
  rentangBawaan('2026-12-01'), { dari: '2026-11-02', sampai: '2026-12-01' });
cek('melintasi akhir tahun', rentangBawaan('2027-01-10'), { dari: '2026-12-12', sampai: '2027-01-10' });
cek('Maret tahun biasa (Feb 28 hari)', rentangBawaan('2027-03-15'), { dari: '2027-02-14', sampai: '2027-03-15' });
cek('Maret tahun kabisat (Feb 29 hari)', rentangBawaan('2028-03-15'), { dari: '2028-02-15', sampai: '2028-03-15' });
cek('format kanonik berjam tetap dipotong ke hari',
  rentangBawaan('2026-11-30 23:59:59'), { dari: '2026-11-01', sampai: '2026-11-30' });

// Inklusif di kedua ujung: dari..sampai = 30 hari, jadi selisihnya 29.
for (const hari of ['2026-01-01', '2026-02-28', '2026-07-31', '2028-02-29']) {
  const r = rentangBawaan(hari);
  cek(`selalu tepat 30 hari inklusif (${hari})`, selisihHari(r.dari, r.sampai) + 1, 30);
}

console.log('\nPenggabungan tanpa duplikat\n');

const a = { id: 't1', v: 'rentang' };
const b = { id: 't2', v: 'rentang' };
const a2 = { id: 't1', v: 'piutang' };

cek('duplikat dibuang', gabungUnik([a, b], [a2]).map((x) => x.id), ['t1', 't2']);
cek('kemunculan PERTAMA yang dipakai', gabungUnik([a], [a2])[0].v, 'rentang');
cek('daftar kosong/undefined/null aman', gabungUnik([a], undefined, null, []).map((x) => x.id), ['t1']);
cek('dokumen tanpa id dilewati', gabungUnik([{ id: '' }, a] as { id: string }[]).map((x) => x.id), ['t1']);
cek('tidak ada masukan', gabungUnik(), []);

// Inilah akibat yang dijaga: piutang yang juga masuk rentang tidak
// boleh terhitung dua kali.
const rentang = [{ id: 'x', sisa: 100 }, { id: 'y', sisa: 50 }];
const piutang = [{ id: 'x', sisa: 100 }, { id: 'z', sisa: 25 }];
cek('total piutang tidak berlipat',
  gabungUnik(rentang, piutang).reduce((j, t) => j + t.sisa, 0), 175);

console.log('\nRujukan yang harus disusulkan\n');

cek('retur yang asalnya di luar rentang',
  rujukanHilang([{ id: 'r1', originalTransactionId: 'asal-lama' }], [], []),
  { idTransaksi: ['asal-lama'], idPembelian: [] });

cek('retur yang asalnya sudah termuat — tidak dicari lagi',
  rujukanHilang([{ id: 'asal' }, { id: 'r1', originalTransactionId: 'asal' }], [], []),
  { idTransaksi: [], idPembelian: [] });

cek('retur pembelian yang asalnya di luar rentang',
  rujukanHilang([], [{ id: 'rp1', originalPurchaseId: 'beli-lama' }], []),
  { idTransaksi: [], idPembelian: ['beli-lama'] });

// referenceId arus kas bisa menunjuk transaksi ATAU pembelian, dan
// dari dokumennya tidak selalu bisa dibedakan.
cek('arus kas yang fakturnya di luar rentang — dicari di kedua koleksi',
  rujukanHilang([], [], [{ referenceId: 'faktur-lama' }]),
  { idTransaksi: ['faktur-lama'], idPembelian: ['faktur-lama'] });

cek('arus kas yang fakturnya transaksi termuat',
  rujukanHilang([{ id: 'f1' }], [], [{ referenceId: 'f1' }]),
  { idTransaksi: [], idPembelian: [] });

cek('arus kas yang fakturnya pembelian termuat',
  rujukanHilang([], [{ id: 'p1' }], [{ referenceId: 'p1' }]),
  { idTransaksi: [], idPembelian: [] });

cek('arus kas manual tanpa referenceId diabaikan',
  rujukanHilang([], [], [{}, { referenceId: '' }]),
  { idTransaksi: [], idPembelian: [] });

cek('id yang sudah dicoba tidak dicari ulang (dokumen terhapus)',
  rujukanHilang([{ id: 'r1', originalTransactionId: 'hilang' }], [], [{ referenceId: 'hilang2' }],
    new Set(['hilang', 'hilang2'])),
  { idTransaksi: [], idPembelian: [] });

cek('beberapa retur atas transaksi asal yang sama — satu id saja',
  rujukanHilang([
    { id: 'r1', originalTransactionId: 'asal' },
    { id: 'r2', originalTransactionId: 'asal' },
  ], [], []),
  { idTransaksi: ['asal'], idPembelian: [] });

console.log(
  gagal.length
    ? `\n${gagal.length} GAGAL dari ${lolos + gagal.length}:\n  - ${gagal.join('\n  - ')}\n`
    : `\nSemua ${lolos} uji lolos.\n`,
);
process.exit(gagal.length ? 1 : 0);
