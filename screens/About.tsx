import React from 'react';
import {
    Info, MapPin, Building, Users, Clock, WifiOff, Smartphone, ShieldCheck, Printer, ScanBarcode, LayoutGrid, UserCog,
} from 'lucide-react';
import { navGroupsFor } from '../components/navItems';
import { UserRole } from '../types';
import { bagianWaktuToko } from '../utils';

/*
 * Daftar fitur dibaca dari components/navItems.ts — sumber yang sama
 * dengan sidebar — supaya halaman ini tidak tertinggal saat menu
 * berubah. Owner dipakai karena peran itulah yang melihat semua menu.
 */
const KELOMPOK_FITUR = navGroupsFor(UserRole.OWNER);

const CARA_KERJA = [
    { icon: Clock, judul: 'Waktu WIT (Jayapura)', isi: 'Semua tanggal, jam, laporan harian, dan tutup buku memakai zona waktu WIT (UTC+9), di perangkat mana pun.' },
    { icon: WifiOff, judul: 'Tetap jalan saat offline', isi: 'Transaksi disimpan dulu di perangkat dan terkirim otomatis saat internet kembali. Status sinkron tampil di sidebar.' },
    { icon: Smartphone, judul: 'Bisa dipasang seperti aplikasi', isi: 'Dapat dipasang di HP, tablet, atau komputer (PWA) dan tetap bisa dibuka walau internet terputus.' },
    { icon: ShieldCheck, judul: 'Hak akses dijaga server', isi: 'Data tersimpan di Google Cloud Firestore. Apa yang boleh dilihat dan diubah tiap peran diperiksa di server, bukan hanya di layar.' },
    { icon: Printer, judul: 'Cetak struk & laporan', isi: 'Struk lewat printer thermal Bluetooth atau printer biasa; laporan bisa dicetak, diunduh Excel, atau dikirim ke WhatsApp.' },
    { icon: ScanBarcode, judul: 'Scan barcode', isi: 'Label yang dicetak dari menu Cetak Barcode langsung terbaca di Kasir menurut SKU produk.' },
];

const PERAN = [
    { nama: 'Superadmin', isi: 'Membuat dan mengelola akun pengguna, serta mengakses seluruh data dan pengaturan.' },
    { nama: 'Owner', isi: 'Semua menu operasional dan keuangan, termasuk Laba Rugi dan Kas Manual.' },
    { nama: 'Admin', isi: 'Operasional harian, laporan, Cetak Barcode, dan Riwayat Transfer.' },
    { nama: 'Kasir', isi: 'Kasir, Data Pengunjung, Berita Acara, riwayat, piutang, dan Transaksi Susulan.' },
    { nama: 'Gudang', isi: 'Kasir, Data Pengunjung, Produk, dan Pengecekan Stok.' },
];

export const About: React.FC = () => {
    return (
        <div className="space-y-3 md:space-y-6 animate-fade-in pb-10">
            <div>
                <h1 className="text-lg md:text-3xl font-bold text-slate-800 flex items-center gap-2">
                    <Info className="text-primary" />
                    Tentang Aplikasi
                </h1>
                <p className="text-slate-500 text-sm mt-1">
                    KASIR RELY — sistem kasir, keuangan, dan operasional Yayasan Rumah Etnik Papua
                </p>
            </div>

            {/* Yayasan */}
            <section className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="bg-primary/10 px-5 md:px-8 py-3 md:py-5 border-b border-primary/20">
                    <h2 className="text-base md:text-2xl font-bold text-slate-800 flex items-center gap-3">
                        <Building className="text-primary shrink-0" size={26} />
                        Yayasan Rumah Etnik Papua (REP)
                    </h2>
                </div>
                <div className="p-5 md:p-8 space-y-4">
                    <div className="flex items-start gap-3 text-slate-600 bg-slate-50 p-4 rounded-xl border border-slate-100">
                        <MapPin className="text-accent flex-shrink-0 mt-0.5" size={20} />
                        <p className="font-medium text-sm">
                            Jalan Baru Aimas - Klamono Km. 21, Kabupaten Sorong, Provinsi Papua Barat Daya.
                        </p>
                    </div>
                    <p className="text-slate-700 text-sm md:text-base leading-relaxed">
                        Pusat wisata budaya dan edukasi Papua yang berkelanjutan, sekaligus penggerak pelestarian budaya dan pemberdayaan masyarakat asli Papua.
                        REP menghadirkan wisata arsitektur rumah tradisional, Museum Budaya Mini, penyewaan pakaian adat, kuliner khas di <strong>Yaswar Cafe</strong>,
                        atraksi seni pertunjukan, dan akomodasi <strong>Homestay</strong> bernuansa etnik Papua.
                    </p>
                    <p className="text-slate-700 text-sm md:text-base leading-relaxed">
                        Aplikasi ini dipakai untuk mencatat penjualan seluruh unit usaha tersebut, data pengunjung, stok, piutang, dan laporan keuangan
                        hingga tutup buku bulanan — sehingga pengelolaannya tertib, transparan, dan mudah diperiksa.
                    </p>
                </div>
            </section>

            {/* Fitur, mengikuti kelompok menu di sidebar */}
            <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 md:p-8">
                <h2 className="text-lg md:text-xl font-bold text-slate-800 mb-1 flex items-center gap-2">
                    <LayoutGrid className="text-amber-600" size={22} />
                    Fitur Aplikasi
                </h2>
                <p className="text-slate-500 text-xs md:text-sm mb-5">
                    Disusun sama seperti menu di sidebar. Menu yang tampil di akun Anda menyesuaikan peran.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
                    {KELOMPOK_FITUR.map((g) => (
                        <div key={g.id}>
                            <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400 mb-2">{g.label}</h3>
                            <ul className="space-y-2.5">
                                {g.items.map((item) => {
                                    const Icon = item.icon;
                                    return (
                                        <li key={item.id} className="flex items-start gap-3">
                                            <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                                                <Icon size={16} />
                                            </span>
                                            <div className="min-w-0">
                                                <p className="text-sm font-semibold text-slate-800">{item.label}</p>
                                                <p className="text-xs text-slate-500 leading-relaxed">{item.keterangan}</p>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    ))}
                </div>
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 md:gap-6">
                {/* Cara kerja */}
                <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 md:p-8">
                    <h2 className="text-lg md:text-xl font-bold text-slate-800 mb-5">Cara Kerja Sistem</h2>
                    <ul className="space-y-4">
                        {CARA_KERJA.map(({ icon: Icon, judul, isi }) => (
                            <li key={judul} className="flex items-start gap-3">
                                <Icon className="text-blue-600 mt-0.5 shrink-0" size={18} />
                                <div>
                                    <p className="text-sm font-semibold text-slate-800">{judul}</p>
                                    <p className="text-xs text-slate-500 leading-relaxed mt-0.5">{isi}</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                </section>

                <div className="space-y-3 md:space-y-6">
                    {/* Peran */}
                    <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 md:p-8">
                        <h2 className="text-lg md:text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                            <UserCog className="text-emerald-600" size={22} />
                            Peran Pengguna
                        </h2>
                        <dl className="space-y-3">
                            {PERAN.map((p) => (
                                <div key={p.nama} className="flex gap-3 text-sm">
                                    <dt className="w-24 shrink-0 font-semibold text-slate-800">{p.nama}</dt>
                                    <dd className="text-slate-600 text-xs leading-relaxed pt-0.5">{p.isi}</dd>
                                </div>
                            ))}
                        </dl>
                        <p className="text-[11px] text-slate-400 mt-4">Akun baru dibuat oleh Superadmin lewat Pengaturan → Manajemen User.</p>
                    </section>

                    {/* Pengurus */}
                    <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 md:p-8">
                        <h2 className="text-lg md:text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                            <Users className="text-purple-500" size={22} />
                            Susunan Pengurus Yayasan
                        </h2>
                        <div className="space-y-3">
                            {[
                                { inisial: 'FB', nama: 'Fricky Mosche Burdam', jabatan: 'Ketua Pembina Yayasan' },
                                { inisial: 'MW', nama: 'Mitshi Wanma', jabatan: 'Ketua Pengurus / Pimpinan REP' },
                            ].map((o) => (
                                <div key={o.nama} className="flex items-center gap-4 bg-slate-50 p-3 rounded-lg border border-slate-100">
                                    <div className="w-10 h-10 bg-purple-100 rounded-full flex items-center justify-center text-purple-600 font-bold shrink-0">{o.inisial}</div>
                                    <div>
                                        <p className="font-bold text-slate-800 text-sm">{o.nama}</p>
                                        <p className="text-xs text-slate-500 font-medium">{o.jabatan}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>
                </div>
            </div>

            <p className="text-center text-xs text-slate-400">
                © {bagianWaktuToko().tahun} Yayasan Rumah Etnik Papua · Sorong, Papua Barat Daya
            </p>
        </div>
    );
};
