# KASIR RELY

**Sistem kasir, pembukuan, dan operasional toko berbasis web.**

> **© RELY STUDIO — Milik pribadi. Hak cipta dilindungi.**
> Ini **bukan** perangkat lunak sumber terbuka. Kode dapat dilihat, tetapi
> **tidak boleh disalin, dipakai, diubah, di-deploy, atau didistribusikan**
> tanpa izin tertulis dari pemilik. Lihat [LICENSE](LICENSE).
>
> *Private property. All rights reserved. Not open source — see [LICENSE](LICENSE).*

---

## Identitas Aplikasi

| | |
|---|---|
| **Nama aplikasi** | KASIR RELY |
| **Versi** | 0.2.2 |
| **Jenis** | Aplikasi web kasir (Point of Sale) & pembukuan toko — dapat dipasang sebagai aplikasi (PWA) |
| **Pengembang & pemilik** | **RELY STUDIO** — Application & Web Development |
| **Status kepemilikan** | **Milik pribadi**, tertutup (*proprietary*). Tidak dijual bebas dan tidak berlisensi terbuka |
| **Diterapkan di** | Yaswar Cafe & Toko Souvenir, Yayasan Rumah Etnik Papua — Sorong, Papua Barat Daya (atas izin pemilik) |
| **Bahasa antarmuka** | Bahasa Indonesia |
| **Mata uang** | Rupiah (IDR) |
| **Zona waktu operasional** | WIT — Waktu Indonesia Timur (UTC+9) |
| **Kontak pemilik** | [github.com/rdwnelly](https://github.com/rdwnelly) |

---

## Spesifikasi Teknis

| Komponen | Spesifikasi |
|---|---|
| Platform | Aplikasi web progresif (PWA), berjalan di peramban modern |
| Kerangka kerja | Next.js 16 · React 19 |
| Bahasa pemrograman | TypeScript (mode ketat) |
| Tampilan | Tailwind CSS · ikon lucide · tata letak responsif HP–tablet–laptop |
| Basis data | Google Firebase Cloud Firestore (awan) |
| Autentikasi | Firebase Authentication (email & kata sandi) |
| Hak akses | Berbasis peran, ditegakkan langsung di server basis data |
| Mode luring (*offline*) | Transaksi tetap bisa dicatat saat internet putus, lalu dikirim otomatis saat jaringan kembali |
| Grafik & laporan | Grafik interaktif · ekspor Excel, CSV, dan PDF |
| Pencetakan | Printer thermal Bluetooth (ESC/POS) kertas **58 mm** dan **80 mm** · cetak via peramban · label barcode |
| Berbagi | Laporan & struk dapat dikirim lewat WhatsApp |

### Perangkat yang didukung

| Perangkat | Keterangan |
|---|---|
| HP Android / iPhone | Tampilan khusus layar kecil untuk staf (daftar ringkas, tombol besar, menu ⋯) |
| Tablet | Tampilan kasir dan tabel laporan |
| Laptop / PC | Tampilan lengkap untuk admin dan pemilik |
| Printer struk | Thermal Bluetooth 58/80 mm — pengaturan printer disimpan per perangkat |

---

## Modul & Fitur

### 1. Operasional Harian
- **Kasir (POS)** — pencarian & pemindaian barcode produk, keranjang, diskon (nominal/persen), pembayaran **Tunai, Transfer, QRIS, dan BON (tempo)**, cetak struk, pesanan tambahan (*open bill*).
- **Data Pengunjung** — pencatatan tamu/wisatawan (dewasa & anak, kanal langsung / agen perjalanan / OTA), visualisasi dan laporan resmi.
- **Berita Acara & Laporan Setoran Sesi** — rekap setoran kasir per sesi, akun biaya, dokumen A4 resmi, arsip, kirim via WhatsApp / unduh PDF.
- **Transaksi Susulan** — pencatatan transaksi yang terlewat (dengan alasan wajib dan penanda khusus).

### 2. Transaksi & Pelanggan
- **Riwayat Transaksi** — saring per tanggal, kasir, unit usaha, metode bayar, dan status; kelompokkan per unit usaha atau per metode; cetak ulang struk; retur.
- **Piutang Pelanggan (BON)** — daftar BON per pelanggan, pelunasan sekali ketuk, cicilan, riwayat pembayaran, batas maksimal BON.
- **Riwayat Transaksi Pelanggan** — riwayat belanja dan status pembayaran per pelanggan.

### 3. Produk & Stok
- **Produk** — data produk, kategori/unit usaha, harga jual, kalkulator HPP (modal), batas stok.
- **Pengecekan Stok** — stock opname dan penyesuaian stok.
- **Barang Terjual** — rekap barang terjual per periode.
- **Cetak Barcode** — label barcode produk siap cetak.

### 4. Keuangan & Laporan
- **Dashboard** — ringkasan penjualan, tren, dan kinerja usaha.
- **Keuangan** — arus kas (masuk/keluar), laba rugi, kas manual, pembelian & utang supplier.
- **Laporan Bulanan** — periode tutup buku (tanggal 18–17) atau kalender, laba rugi, pendapatan per unit usaha, rekap piutang, arus kas & beban operasional, rekap harian, dokumen Berita Acara bulanan.
- **Komisi Agen** — perhitungan komisi mitra agen perjalanan / pemandu, target dan bonus.
- **Riwayat Transfer** — riwayat pembayaran lewat bank dan e-wallet beserta buktinya.

### 5. Sistem
- **Pengaturan** — profil toko (nama, slogan, logo pada struk), rekening bank, pengguna & peran, printer per perangkat.
- **Tentang Aplikasi** — identitas aplikasi dan yayasan.

---

## Peran Pengguna

| Peran | Cakupan akses |
|---|---|
| **SUPERADMIN** | Seluruh fitur, termasuk pengelolaan pengguna |
| **OWNER** | Seluruh laporan dan keuangan, penghapusan data |
| **ADMIN** | Data master dan seluruh laporan operasional |
| **CASHIER** (Kasir) | Kasir/POS, transaksi, piutang, dan berita acara |
| **GUDANG** | Produk dan stok, tanpa akses data pelanggan |

Akun hanya dibuat oleh SUPERADMIN. Tidak ada pendaftaran mandiri dan tidak ada akun bawaan.

---

## Standar Aplikasi

| Standar | Ketentuan |
|---|---|
| Penulisan nominal | `Rp 1.500.000` — pemisah ribuan titik, tanpa sen; negatif `-Rp 50.000`. Rincian: [docs/STANDAR_NOMINAL.md](docs/STANDAR_NOMINAL.md) |
| Tanggal & waktu | Selalu mengikuti WIT, apa pun zona waktu perangkatnya |
| Tampilan HP | Satu tombol utama per bagian, aksi lain di menu ⋯, tabel lebar diganti daftar ringkas |
| Keamanan data | Akses dibatasi per peran di tingkat basis data · kata sandi dikelola Firebase Authentication · rahasia tidak pernah disimpan di kode |
| Mutu | Pengujian otomatis untuk perhitungan keuangan, aturan akses data, standar nominal, dan zona waktu |

---

## Struktur Folder

| Folder | Isi |
|---|---|
| `app/` | Rute Next.js: halaman, tata letak, dan API portal |
| `screens/` | Isi tiap layar (Kasir, Keuangan, Laporan, dst.) |
| `components/` | Komponen tampilan bersama; `responsif/` untuk tata letak HP–laptop |
| `hooks/` · `context/` | Logika React bersama dan status login |
| `services/` | Akses data Firestore dan penyimpanan perangkat |
| `lib/` | Sambungan Firebase (peramban & server) dan integrasi portal |
| `utils/` | Fungsi murni: format Rupiah & waktu WIT (`index.ts`), struk, stok, dll. |
| `styles/` | Gaya responsif bersama |
| `public/` | Ikon, logo, gambar, dan *service worker* |
| `tests/` | Pengujian otomatis (`npm test`) |
| `scripts/` | Skrip pemeliharaan data, dijalankan manual oleh admin |
| `docs/` | Dokumen pendukung |

Berkas di akar: `types.ts` (tipe data bersama), `proxy.ts` (pemeriksa token login untuk API), `firestore.rules` (hak akses basis data), dan berkas konfigurasi.

---

## Dokumen Terkait

- [docs/FITUR_APLIKASI.md](docs/FITUR_APLIKASI.md) — katalog fitur lengkap per layar.
- [docs/STANDAR_NOMINAL.md](docs/STANDAR_NOMINAL.md) — standar penulisan Rupiah.
- [LICENSE](LICENSE) — ketentuan hak cipta.

---

## Hak Cipta & Kepemilikan

**KASIR RELY** adalah karya dan **milik pribadi RELY STUDIO**.
Hak cipta dilindungi Undang-Undang Republik Indonesia Nomor 28 Tahun 2014 tentang Hak Cipta.

Repositori ini dapat dilihat publik **semata-mata untuk keperluan dokumentasi dan portofolio**.
Tanpa izin tertulis dari pemilik, setiap bentuk penyalinan, pemakaian, modifikasi, penerapan
(*deploy*), penjualan, maupun distribusi — seluruhnya atau sebagian — **dilarang**.

Permohonan izin atau kerja sama: [github.com/rdwnelly](https://github.com/rdwnelly).

---

**KASIR RELY** · © RELY STUDIO — Application & Web Development · Sorong, Papua Barat Daya
