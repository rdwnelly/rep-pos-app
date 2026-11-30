/**
 * Uji waktu toko (WIT) — harus memberi hasil SAMA di perangkat mana pun.
 *
 * Cara menjalankan:  npm run test:waktu
 *   (menjalankan berkas ini di bawah empat zona waktu perangkat:
 *    Asia/Jayapura, Asia/Jakarta, UTC, America/Los_Angeles)
 *
 * Setiap harapan di sini ditulis sebagai nilai mutlak, bukan dihitung
 * dari jam perangkat. Jadi kalau satu fungsi diam-diam membaca jam
 * perangkat, uji ini lolos di satu zona dan GAGAL di zona lain — persis
 * gejala yang ingin dicegah: aplikasi yang benar di HP kasir (WIT) tapi
 * salah di laptop admin (WIB) dan di server (UTC).
 *
 * Los Angeles disertakan karena offsetnya negatif dan punya musim panas:
 * kalau ada yang lolos di sana, tidak ada perangkat Indonesia yang bisa
 * membuatnya gagal.
 */
import {
  parseWaktuToko, hariToko, waktuMs, bagianWaktuToko, waktuToko,
  formatDate, formatDateDateOnly, formatTimeOnly, toCanonicalDate, toCanonicalDay,
} from '../utils';

const ZONA = process.env.TZ || '(bawaan sistem)';
let lolos = 0;
const gagal: string[] = [];

const cek = (nama: string, dapat: unknown, harap: unknown) => {
  if (JSON.stringify(dapat) === JSON.stringify(harap)) {
    lolos++;
  } else {
    console.log(`  ✗ [${ZONA}] ${nama}`);
    console.log(`      dapat     : ${JSON.stringify(dapat)}`);
    console.log(`      seharusnya: ${JSON.stringify(harap)}`);
    gagal.push(nama);
  }
};

const iso = (d: Date) => d.toISOString();

// ── parseWaktuToko ────────────────────────────────────────────────────
cek('kanonik dibaca sebagai WIT', iso(parseWaktuToko('2026-11-30 10:00:00')), '2026-11-30T01:00:00.000Z');
cek('kanonik dengan T, tanpa zona', iso(parseWaktuToko('2026-11-30T10:00:00')), '2026-11-30T01:00:00.000Z');
cek('kanonik tanpa detik', iso(parseWaktuToko('2026-11-30 10:00')), '2026-11-30T01:00:00.000Z');
cek('kanonik bermilidetik', iso(parseWaktuToko('2026-11-30 10:00:00.250')), '2026-11-30T01:00:00.250Z');
cek('tanggal saja = tengah malam WIT, bukan UTC',
  iso(parseWaktuToko('2026-11-30')), '2026-11-29T15:00:00.000Z');
cek('ISO ber-Z dipakai apa adanya', iso(parseWaktuToko('2026-11-30T01:00:00.000Z')), '2026-11-30T01:00:00.000Z');
cek('ISO ber-offset dipakai apa adanya', iso(parseWaktuToko('2026-11-30T08:00:00+07:00')), '2026-11-30T01:00:00.000Z');
cek('Date dipakai apa adanya', iso(parseWaktuToko(new Date('2026-11-30T01:00:00Z'))), '2026-11-30T01:00:00.000Z');
cek('angka epoch', iso(parseWaktuToko(Date.UTC(2026, 10, 30, 1))), '2026-11-30T01:00:00.000Z');
cek('objek ala Timestamp Firestore',
  iso(parseWaktuToko({ toDate: () => new Date('2026-11-30T01:00:00Z') })), '2026-11-30T01:00:00.000Z');
cek('Timestamp terserialisasi { seconds }',
  iso(parseWaktuToko({ seconds: Date.UTC(2026, 10, 30, 1) / 1000, nanoseconds: 250_000_000 })), '2026-11-30T01:00:00.250Z');
cek('Timestamp terserialisasi → hari toko', hariToko({ seconds: Date.UTC(2026, 10, 30, 16) / 1000 }), '2026-12-01');
cek('string rusak → tidak valid, tidak melempar', Number.isNaN(parseWaktuToko('bukan tanggal').getTime()), true);
cek('kosong → tidak valid', Number.isNaN(parseWaktuToko('').getTime()), true);
cek('null → tidak valid', Number.isNaN(parseWaktuToko(null).getTime()), true);

// ── hariToko: inti dari semua saringan tanggal ─────────────────────────
// Jam 00:00–08:59 WIT adalah hari SEBELUMNYA menurut UTC. Di sinilah
// toISOString().split('T')[0] selalu salah.
cek('00:30 WIT tetap hari itu', hariToko('2026-12-01 00:30:00'), '2026-12-01');
cek('08:59 WIT tetap hari itu', hariToko('2026-12-01 08:59:59'), '2026-12-01');
cek('23:59 WIT tetap hari itu', hariToko('2026-11-30 23:59:59'), '2026-11-30');
cek('ISO UTC lama: 31 Okt 20:00Z = 1 Nov WIT', hariToko('2026-10-31T20:00:00.000Z'), '2026-11-01');
cek('ISO UTC lama: 1 Nov 14:59Z = 1 Nov WIT', hariToko('2026-11-01T14:59:59.000Z'), '2026-11-01');
cek('ISO UTC lama: 1 Nov 15:00Z = 2 Nov WIT', hariToko('2026-11-01T15:00:00.000Z'), '2026-11-02');
cek('tanggal saja tetap hari itu', hariToko('2026-11-30'), '2026-11-30');
cek('rusak → string kosong', hariToko('xx'), '');

// ── waktuMs: pengurutan ────────────────────────────────────────────────
cek('kanonik dan ISO setara terurut benar',
  waktuMs('2026-11-30 10:00:00') === waktuMs('2026-11-30T01:00:00.000Z'), true);
cek('rusak → 0', waktuMs('rusak'), 0);

// ── bagianWaktuToko ────────────────────────────────────────────────────
cek('komponen jam WIT', bagianWaktuToko('2026-12-01 00:30:00'),
  { tahun: 2026, bulan: 11, tanggal: 1, jam: 0, menit: 30, detik: 0, hari: 2 });
cek('komponen dari ISO UTC', bagianWaktuToko('2026-12-31T15:30:00.000Z'),
  { tahun: 2027, bulan: 0, tanggal: 1, jam: 0, menit: 30, detik: 0, hari: 5 });

// ── waktuToko: pengganti new Date(thn, bln, tgl) ───────────────────────
cek('awal bulan WIT', iso(waktuToko(2026, 10, 1)), '2026-10-31T15:00:00.000Z');
cek('akhir hari WIT', iso(waktuToko(2026, 10, 30, 23, 59, 59, 999)), '2026-11-30T14:59:59.999Z');
cek('tanggal 0 = hari terakhir bulan sebelumnya', hariToko(waktuToko(2026, 2, 0)), '2026-02-28');
cek('tahun kabisat', hariToko(waktuToko(2028, 2, 0)), '2028-02-29');
cek('bolak-balik: waktuToko → bagianWaktuToko',
  (() => { const b = bagianWaktuToko(waktuToko(2026, 6, 15, 13, 45)); return [b.tahun, b.bulan, b.tanggal, b.jam, b.menit]; })(),
  [2026, 6, 15, 13, 45]);

// ── toCanonicalDate tetap simetris dengan parseWaktuToko ───────────────
const sekarang = new Date('2026-11-30T23:30:00Z'); // 1 Des 08:30 WIT
cek('kanonik dari instan', toCanonicalDate(sekarang), '2026-12-01 08:30:00');
cek('hari kanonik dari instan', toCanonicalDay(sekarang), '2026-12-01');
cek('bolak-balik kanonik', iso(parseWaktuToko(toCanonicalDate(sekarang))), sekarang.toISOString());

// ── Format tampilan: dulu membaca jam perangkat ────────────────────────
cek('formatTimeOnly dari kanonik', formatTimeOnly('2026-11-30 10:00:00'), '10.00.00 WIT');
cek('formatDateDateOnly dari kanonik 00:30',
  formatDateDateOnly('2026-12-01 00:30:00'), 'Selasa, 1 Desember 2026');
cek('formatDate dari kanonik', formatDate('2026-11-30 10:05:00'), 'Senin, 30 November 2026 pukul 10.05');

if (gagal.length) {
  console.log(`\n[${ZONA}] ${gagal.length} GAGAL dari ${lolos + gagal.length}\n`);
  process.exit(1);
}
console.log(`  ✓ [${ZONA}] semua ${lolos} uji lolos`);
