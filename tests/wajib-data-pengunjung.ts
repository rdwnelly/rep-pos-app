/**
 * Uji Data Pengunjung WAJIB saat menjual Tiket Masuk / Tarif Masuk.
 *
 * Cara menjalankan:  npm run test:wajibtamu
 *
 * Dulu formulir pendataan muncul SETELAH transaksi tersimpan dan bisa
 * dilewati; hari yang tidak didata hanya bisa direkam sebagai estimasi
 * berasal "BELUM DIDATA". Yang dijaga di sini:
 *   1. asal daerah harus nama provinsi/negara sungguhan,
 *   2. kasir meminta formulir SEBELUM transaksi disimpan dan tidak bisa
 *      melewatinya,
 *   3. isian hanya berlaku untuk tiket yang sama di keranjang.
 */
import { readFileSync } from 'node:fs';
import { bagiPendapatan, paxDariTiket, periksaAsal, sisaAsalPertama, tandaTiketKeranjang } from '../utils/asalPengunjung';
import { VisitorOrigin } from '../types';

let lolos = 0;
let gagal = 0;
const cek = (nama: string, dapat: unknown, harap: unknown) => {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(dapat)}\n      harapan: ${JSON.stringify(harap)}`}`);
};
const N = VisitorOrigin.NUSANTARA;
const M = VisitorOrigin.MANCANEGARA;
const asal = (j: VisitorOrigin, t: string) => {
  const h = periksaAsal(j, t);
  return 'asal' in h ? h.asal : 'DITOLAK';
};

console.log('\nAsal daerah harus diisi dengan benar\n');
cek('kosong ditolak', asal(N, '   '), 'DITOLAK');
cek('"BELUM DIDATA" ditolak', asal(N, 'BELUM DIDATA'), 'DITOLAK');
cek('"belum didata" (huruf kecil) ditolak', asal(N, 'belum didata'), 'DITOLAK');
cek('"-" ditolak', asal(N, '-'), 'DITOLAK');
cek('"tidak tahu" ditolak', asal(M, 'tidak tahu'), 'DITOLAK');
cek('"lainnya" ditolak', asal(N, 'Lainnya'), 'DITOLAK');

console.log('\nNusantara: hanya nama provinsi\n');
cek('Papua Barat Daya diterima', asal(N, 'Papua Barat Daya'), 'Papua Barat Daya');
cek('huruf kecil & spasi dirapikan', asal(N, '  jawa   timur '), 'Jawa Timur');
cek('awalan "Provinsi" dibuang', asal(N, 'Provinsi Maluku'), 'Maluku');
cek('sebutan "Jakarta" → DKI Jakarta', asal(N, 'jakarta'), 'DKI Jakarta');
cek('sebutan "Jogja" → DI Yogyakarta', asal(N, 'Jogja'), 'DI Yogyakarta');
cek('singkatan "Sulsel" → Sulawesi Selatan', asal(N, 'SULSEL'), 'Sulawesi Selatan');
cek('nama kota (Sorong) ditolak — minta provinsi', asal(N, 'Sorong'), 'DITOLAK');
cek('nama negara di Nusantara ditolak', asal(N, 'Australia'), 'DITOLAK');

console.log('\nMancanegara: nama negara\n');
cek('negara di daftar dirapikan', asal(M, 'australia'), 'Australia');
cek('negara di luar daftar tetap boleh', asal(M, 'Kanada'), 'Kanada');
cek('Indonesia ditolak — pakai Nusantara', asal(M, 'Indonesia'), 'DITOLAK');
cek('provinsi di Mancanegara ditolak', asal(M, 'Papua'), 'DITOLAK');
cek('angka saja ditolak', asal(M, '12'), 'DITOLAK');

console.log('\nIsian berlaku hanya untuk tiket yang sama\n');
const a = tandaTiketKeranjang({ suggestedPax: 3, soldSummary: 'Tiket Masuk ×3' });
cek('keranjang sama → penanda sama', tandaTiketKeranjang({ suggestedPax: 3, soldSummary: 'Tiket Masuk ×3' }), a);
cek('tiket bertambah → penanda berubah', tandaTiketKeranjang({ suggestedPax: 4, soldSummary: 'Tiket Masuk ×4' }) === a, false);
cek('jenis tiket berubah → penanda berubah',
  tandaTiketKeranjang({ suggestedPax: 3, soldSummary: 'Tarif Masuk Anak ×3' }) === a, false);

console.log('\nJumlah orang = jumlah tiket (tidak diketik)\n');
cek('3 tiket, 1 anak → 2 dewasa + 1 anak', paxDariTiket({ suggestedPax: 3, suggestedChild: 1 }), { paxTotal: 3, paxAdult: 2, paxChild: 1 });
cek('tanpa tiket anak → semua dewasa', paxDariTiket({ suggestedPax: 4 }), { paxTotal: 4, paxAdult: 4, paxChild: 0 });
cek('anak tidak boleh melebihi total', paxDariTiket({ suggestedPax: 2, suggestedChild: 5 }), { paxTotal: 2, paxAdult: 0, paxChild: 2 });
cek('tanpa tiket → 0 (formulir pakai isian manual)', paxDariTiket({}), { paxTotal: 0, paxAdult: 0, paxChild: 0 });

console.log('\nLebih dari 1 tiket: tamu dari beberapa asal\n');
const t5 = { paxAdult: 4, paxChild: 1 };
cek('satu asal → asal pertama dapat semua tiket', sisaAsalPertama(t5, []), { dewasa: 4, anak: 1 });
cek('asal ke-2 ambil 2 dewasa → asal pertama sisa 2 dewasa + 1 anak',
  sisaAsalPertama(t5, [{ dewasa: 2, anak: 0 }]), { dewasa: 2, anak: 1 });
cek('tiga asal tetap menjumlah ke 5 tiket',
  sisaAsalPertama(t5, [{ dewasa: 1, anak: 1 }, { dewasa: 2, anak: 0 }]), { dewasa: 1, anak: 0 });
cek('asal pertama tidak boleh kosong', sisaAsalPertama(t5, [{ dewasa: 4, anak: 1 }]), null);
cek('anak melebihi tiket anak ditolak', sisaAsalPertama(t5, [{ dewasa: 0, anak: 2 }]), null);
cek('asal tambahan tidak boleh 0 orang', sisaAsalPertama(t5, [{ dewasa: 0, anak: 0 }]), null);
cek('1 tiket → tidak bisa dibagi', sisaAsalPertama({ paxAdult: 1, paxChild: 0 }, [{ dewasa: 1, anak: 0 }]), null);

console.log('\nPendapatan tiket dibagi per asal sesuai harga, tanpa dobel\n');
// 2 dewasa @Rp20.000 + 1 anak @Rp10.000 = Rp50.000
const tk = { paxAdult: 2, paxChild: 1, pendapatanAnak: 10000 };
cek('asal 1 (1 anak) Rp10.000, asal 2 (2 dewasa) Rp40.000',
  bagiPendapatan(50000, tk, [{ dewasa: 0, anak: 1 }, { dewasa: 2, anak: 0 }]), [10000, 40000]);
cek('satu asal dapat seluruhnya', bagiPendapatan(50000, tk, [{ dewasa: 2, anak: 1 }]), [50000]);
cek('pembulatan: Rp100.000 / 3 dewasa menjumlah tepat',
  bagiPendapatan(100000, { paxAdult: 3, paxChild: 0 }, [{ dewasa: 1, anak: 0 }, { dewasa: 1, anak: 0 }, { dewasa: 1, anak: 0 }]),
  [33334, 33333, 33333]);
cek('jumlah selalu sama dengan total',
  bagiPendapatan(95000, { paxAdult: 6, paxChild: 4, pendapatanAnak: 20000 },
    [{ dewasa: 2, anak: 1 }, { dewasa: 3, anak: 0 }, { dewasa: 1, anak: 3 }]).reduce((x, y) => x + y, 0), 95000);
cek('tiket gratis → dibagi per orang, tetap 0', bagiPendapatan(0, tk, [{ dewasa: 1, anak: 0 }, { dewasa: 1, anak: 1 }]), [0, 0]);

console.log('\nKasir: formulir diminta SEBELUM transaksi disimpan\n');
const pos = readFileSync('screens/POS.tsx', 'utf8');
const awalCheckout = pos.indexOf('const prosesCheckout = async');
const gerbang = pos.indexOf("mintaDataPengunjung('bayar')", awalCheckout);
const simpanTx = pos.indexOf('StorageService.addTransaction(transaction', awalCheckout);
const cekBon = pos.indexOf('const putusan = periksaBon(', awalCheckout);
cek('handleCheckout meminta formulir sebelum addTransaction', awalCheckout > 0 && gerbang > awalCheckout && gerbang < simpanTx, true);
cek('formulir diminta sebelum konfirmasi BON (tidak dobel)', gerbang < cekBon, true);
const awalQr = pos.indexOf('const tampilkanQr = async');
const qrTampil = pos.indexOf('setShowQrisModal(true)', awalQr);
cek('QR/transfer: formulir diminta SEBELUM QR tampil (tamu belum membayar)',
  awalQr > 0 && pos.indexOf("mintaDataPengunjung('qr')", awalQr) > awalQr && pos.indexOf("mintaDataPengunjung('qr')", awalQr) < qrTampil, true);
cek('setelah formulir mode QR, yang dibuka QR — bukan langsung menyimpan',
  /if \(lanjut === 'qr'\) \{[\s\S]{0,200}setShowQrisModal\(true\);\s*return;/.test(pos), true);
cek('formulir kasir memakai mode wajibSebelumBayar', /<VisitorLogModal[^>]*?\n\s+wajibSebelumBayar\n/.test(pos), true);
cek('setiap asal disimpan bersama nomor faktur', /logPengunjung\.map\(\(l\) => StorageService\.saveVisitorLog\(l\)\)/.test(pos), true);
cek('isian dihapus saat keranjang direset',
  /const resetCartAndState = \(\) => \{[^}]*visitorDraftRef\.current = null/.test(pos), true);

const modal = readFileSync('components/VisitorLogModal.tsx', 'utf8');
const bagianWajib = modal.slice(modal.indexOf('{wajibSebelumBayar ? ('), modal.indexOf(') : (', modal.indexOf('{wajibSebelumBayar ? (')));
cek('mode wajib tidak punya tombol "Lewati"', bagianWajib.includes('Lewati'), false);
cek('mode wajib tidak menyimpan sendiri (kasir yang menyimpan)',
  /if \(wajibSebelumBayar\) \{[\s\S]*?onLanjutBayar\?\.\(logs\);\s*return;/.test(modal), true);
cek('setiap asal diperiksa periksaAsal', modal.includes('periksaAsal(baris[i].jenis, baris[i].wilayah)'), true);
cek('provinsi asal dimulai KOSONG (tidak terisi otomatis)',
  /jenis: VisitorOrigin\.NUSANTARA, wilayah: ''/.test(modal) && !/'Papua Barat Daya'/.test(modal), true);
cek('provinsi dipilih dari daftar dropdown (PilihWilayah), bukan datalist',
  modal.includes('<PilihWilayah') && !modal.includes('visitor-region-options'), true);
const cabangTiket = modal.slice(modal.indexOf('{dariTiket ? ('), modal.indexOf(') : (', modal.indexOf('{dariTiket ? (')));
cek('mode tiket: tidak ada kolom angka yang bisa diketik', /<input/.test(cabangTiket), false);
cek('jumlah di log berasal dari pembagian tiket, bukan ketikan', /paxTotal: orang\[i\],\s*paxAdult: jumlahPerBaris\[i\]\.dewasa,\s*paxChild: jumlahPerBaris\[i\]\.anak/.test(modal), true);
cek('isian Fasilitas Dikunjungi sudah dihapus', /Fasilitas Dikunjungi|setFacilities/.test(modal), false);
cek('isian Catatan sudah dihapus', /setNotes|>\s*Catatan/.test(modal), false);
cek('kasir meneruskan jumlah tiket anak', (pos.match(/suggestedChild: (infoTiket|visitorInfo)\.suggestedChild/g) || []).length, 2);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
