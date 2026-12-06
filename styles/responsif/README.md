# Tampilan Responsif (HP) — panduan

Semua aturan tampilan layar HP ada di **dua folder**:

| Folder | Isi | Kapan dipakai |
|--------|-----|---------------|
| `styles/responsif/` | Berkas CSS: ukuran huruf, tata letak kolom, tombol, formulir, tabel | Ketika menulis `className` di layar mana pun |
| `components/responsif/` | Komponen React siap pakai yang memakai kelas-kelas di atas | Ketika membuat judul halaman, kartu, tombol, atau baris aksi |

Tujuannya: setiap layar memakai ukuran dan pola yang **sama**, bukan merakit
`text-[11px] md:text-sm px-3 py-1.5 …` sendiri-sendiri.

## Isi folder `styles/responsif/`

| Berkas | Mengatur |
|--------|----------|
| `index.css` | Pintu masuk — dimuat oleh `app/globals.css` |
| `01-token.css` | Angka dasar: tinggi sentuh tombol (40px), lengkung sudut, jarak antarbagian |
| `02-dasar.css` | Font dasar HP 14px, ruang untuk bilah navigasi bawah, bilah aksi bawah |
| `03-tipografi.css` | 6 ukuran huruf baku (`.teks-*`) |
| `04-tata-letak.css` | Kartu, kisi ringkasan, kisi isian, tumpukan, daftar baris |
| `05-tombol.css` | Tombol (`.tombol` + varian warna) dan baris aksi |
| `06-formulir.css` | Kolom isian 16px di HP (cegah zoom iPhone), kolom nominal, label |
| `07-tabel.css` | Tabel padat di HP, wadah tabel yang bisa digeser |

## Aturan tampilan HP

1. **Satu kolom.** Di HP bagian-bagian halaman ditumpuk ke bawah. Pengecualian:
   angka ringkasan (2 kolom) dan kolom isian pendek berpasangan (tanggal + nama).
2. **Satu tombol utama per bagian.** Aksi lain masuk menu **⋯** (`BarisAksi`).
   Jangan menjajarkan 4–5 tombol berwarna yang turun beberapa baris.
3. **Tombol minimal 40px tingginya** supaya mudah diketuk jempol.
4. **Kolom isian 16px** di HP (otomatis), supaya iPhone tidak memperbesar halaman.
5. **Teks penjelas hanya di laptop.** Di HP sembunyikan keterangan panjang (`hidden md:block`).
6. **Tabel lebar diganti daftar** di HP: `<ul className="md:hidden daftar-baris">` + `<table className="hidden md:table">`.
7. **Nominal** mengikuti [STANDAR_NOMINAL.md](../../docs/STANDAR_NOMINAL.md).

## Ukuran huruf

| Kelas | HP | Laptop | Untuk |
|-------|----|--------|-------|
| `teks-judul-halaman` | 16px tebal | 24px | Judul halaman (1 per halaman) |
| `teks-judul-bagian` | 14px tebal | 16px | Judul kartu/bagian |
| `teks-isi` | 12px | 14px | Isi biasa |
| `teks-label` | 10px KAPITAL | 12px | Label di atas angka/kolom |
| `teks-keterangan` | 11px abu-abu | 12px | Keterangan kecil |
| `teks-nominal-besar` | 24px | 30px | Angka yang dicocokkan dengan uang fisik |

## Tombol

```jsx
<button className="tombol tombol-utama">Simpan</button>
<button className="tombol tombol-kedua tombol-kecil">Batal</button>
<button className="tombol tombol-kedua tombol-ikon" aria-label="Tutup"><X size={16} /></button>
```

Varian: `tombol-utama` (cokelat), `tombol-aksen` (oranye), `tombol-kedua` (putih bergaris),
`tombol-lembut` (abu), `tombol-sukses` (hijau), `tombol-bahaya` (merah), `tombol-hantu`
(tanpa latar), `tombol-wa` (hijau WhatsApp). Ukuran: `tombol-kecil`, `tombol-ikon`.

Kelas di sini masih bisa ditimpa utilitas Tailwind: `className="tombol tombol-utama px-8"` → `px-8` menang.

## Komponen (`components/responsif`)

```jsx
import { JudulHalaman, TabHalaman, Kartu, Tombol, BarisAksi, MenuLainnya } from '../components/responsif';

<JudulHalaman
  ikon={FileText}
  judul="Berita Acara & Laporan Setoran Sesi"
  judulPendek="Berita Acara & Setoran"          // dipakai di HP
  keterangan="Rekapitulasi resmi …"              // hanya di laptop
  kanan={<TabHalaman nilai={tab} onChange={setTab} pilihan={[…]} />}
/>

<Kartu judul="Pengeluaran" ikon={FileText} aksi={<Tombol ukuran="kecil">Kelola</Tombol>}>
  …
</Kartu>

<BarisAksi
  utama={{ varian: 'wa', ikon: WhatsAppIcon, onClick: kirim, children: 'Kirim WhatsApp' }}
  lainnya={[
    { label: 'Download PDF', ikon: Download, onClick: unduh },
    { label: 'Cetak', ikon: Printer, onClick: cetak },
    { label: 'Hapus', ikon: Trash2, onClick: hapus, bahaya: true, diLaptop: 'menu' },
  ]}
/>
```

`BarisAksi` di HP menampilkan **tombol utama selebar layar + menu ⋯**; di laptop semua aksi
tampil sebagai tombol, kecuali yang ditandai `diLaptop: 'menu'` (tetap di menu ⋯) atau
`diLaptop: 'sembunyi'` (di laptop sudah ada tombolnya di tempat lain).

## Contoh layar yang sudah memakai sistem ini

- `app/(protected)/berita-acara/page.jsx` — `JudulHalaman`, `TabHalaman`, `BarisAksi`.
- `screens/MonthlyReport.tsx` (Laporan Bulanan) — `JudulHalaman`, `TabHalaman`, `BarisAksi`,
  `MenuLainnya` per baris, tabel → daftar di HP (Piutang, Pelunasan, OPEX, Harian),
  dokumen A4 dilipat di HP.
- `screens/Finance.tsx` (Piutang Pelanggan) — tombol Print/Excel/CSV masuk menu ⋯ di HP,
  detail BON tampil sebagai **lembar bawah** di HP/tablet lewat `useLayarLebar()`
  (di laptop tetap panel samping).
- `screens/Finance.tsx` (Riwayat Transaksi) dan `screens/CustomerHistory.tsx` (Riwayat
  Pelanggan) — tabel → daftar kartu di HP (`useLayarLebar(768)`, tabel tidak dirender),
  aksi per baris di menu ⋯, saringan tambahan dilipat di balik tombol **Filter**.

> Kartu yang berisi menu ⋯ per baris jangan diberi `overflow-hidden` di HP
> (pakai `md:overflow-hidden`), supaya menu di baris terakhir tidak terpotong.

## Hook `useLayarLebar(minPx = 1024)`

Pakai hanya bila HP dan laptop butuh **struktur** berbeda (panel samping ↔ lembar bawah).
Untuk sekadar menyembunyikan/menampilkan, cukup kelas `hidden md:block`. Merender dua
versi lalu menyembunyikan salah satunya akan menggandakan `id` kolom isian.

## Aturan untuk pengembang

- Aturan khusus HP (`@media (max-width: …)`) **ditulis di folder ini**, bukan di
  `app/globals.css` atau di berkas layar. Tes `npm run test:responsif` menjaganya.
- Boleh memakai `@apply` (termasuk `md:`/`lg:`) di berkas-berkas folder ini.
- Batas layar mengikuti Tailwind: HP < 640px · tablet kecil 640–767px · `md` ≥ 768px · `lg` ≥ 1024px.
- Berkas baru di folder ini harus didaftarkan di `index.css`.
