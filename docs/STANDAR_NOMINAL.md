# Standar Penulisan Nominal & Rupiah

Berlaku untuk semua layar aplikasi, struk (browser & Bluetooth), dokumen PDF,
Berita Acara, dan pesan WhatsApp yang dibuat aplikasi.

## Aturan

| No | Aturan | Benar | Salah |
|----|--------|-------|-------|
| 1 | Tulis **Rp**, diikuti **satu spasi**, lalu angka | `Rp 25.000` | `Rp25.000`, `Rp. 25.000`, `IDR 25.000` |
| 2 | Pemisah ribuan memakai **titik (.)** | `Rp 1.500.000` | `Rp 1,500,000`, `Rp 1500000`, `Rp 1 500 000` |
| 3 | **Tanpa sen**, tanpa `,00` di belakang. Rupiah dibulatkan ke rupiah terdekat | `Rp 15.000` | `Rp 15.000,00` |
| 4 | Nominal **minus**: tanda `-` di depan `Rp` | `-Rp 50.000` | `Rp -50.000`, `(Rp 50.000)` |
| 5 | Nol ditulis `Rp 0` | `Rp 0` | `Rp -`, `Rp 0,-`, `-Rp 0` |
| 6 | Pemisah **desimal** memakai **koma (,)**. Titik selalu berarti ribuan | `12,5%`, `1.234,5 kg` | `12.5%` (terbaca "dua belas ribu lima ratus") |
| 7 | Persentase: angka + `%` tanpa spasi, satu angka di belakang koma | `40,0%`, `12,5%` | `40.0 %` |
| 8 | Angka bukan uang (jumlah barang, pengunjung) juga memakai titik ribuan, tanpa `Rp` | `1.250 pcs`, `2.300 orang` | `1250 pcs` |
| 9 | Singkatan **hanya untuk sumbu grafik**: `rb` (ribu), `jt` (juta), `M` (miliar), `T` (triliun), dengan spasi dan koma desimal | `Rp 250 rb`, `Rp 1,5 jt`, `Rp 2 M` | `250k`, `1.5jt`, `Rp1,5JT` |
| 10 | Angka yang harus **dicocokkan** (struk, setoran, piutang, laporan) **tidak boleh disingkat** | `Rp 1.250.000` | `Rp 1,25 jt` |

## Kolom isian (input) nominal

- Saat diketik, angka langsung tampil bertitik: ketik `1500000`, terlihat `1.500.000`.
- Tulisan `Rp` diletakkan **di luar** angka, sebagai awalan di kiri kolom atau di label
  (mis. "Harga Jual (Rp)"). Pengguna cukup mengetik digit.
- Di HP, kolom nominal membuka **papan angka** (bukan keyboard huruf).
- Judul kolom tabel boleh memakai `(Rp)`, mis. `Jumlah (Rp)`. Isi kolomnya tetap memakai titik ribuan.

## Pengecualian

- **Ekspor Excel/CSV** menyimpan nilai sebagai **angka mentah** (mis. `1500000`) supaya bisa
  dijumlahkan di Excel. Tampilannya mengikuti pengaturan bahasa Excel di komputer pengguna.
- **Struk Bluetooth** hanya bisa mencetak huruf ASCII, dan semua aturan di atas sudah ASCII.

## Untuk pengembang

Semua fungsi ada di [`utils/index.ts`](../utils/index.ts). **Jangan** membuat format sendiri dengan
`toLocaleString`, `Intl.NumberFormat`, `toFixed`, atau `'Rp ' + angka`.

| Kebutuhan | Fungsi | Contoh hasil |
|-----------|--------|--------------|
| Rupiah | `formatIDR(n)` | `Rp 1.500.000`, `-Rp 50.000` |
| Angka biasa | `formatNumber(n)` | `1.250` |
| Angka desimal | `formatNumber(n, 1)` | `1.234,5` |
| Persen | `formatPersen(n)` atau `` `${formatNumber(n, 1)}%` `` | `12,5%` |
| Sumbu grafik | `formatIDRRingkas(n)` | `Rp 1,5 jt` |
| Kolom isian uang | `<InputNominal value={…} onChange={digit => …} />` ([`components/InputNominal.tsx`](../components/InputNominal.tsx)) | tampil `1.500.000`, nilai `"1500000"` |
| Membaca ketikan | `angkaNominal("Rp 1.500.000")` | `1500000` |

Aturan ini dijaga oleh tes `npm run test:nominal` ([`tests/standar-nominal.ts`](../tests/standar-nominal.ts)),
yang ikut berjalan di `npm test`. Tes itu gagal bila ada kode baru yang menulis nominal
di luar fungsi-fungsi di atas.
