"use client";

import React, { useMemo, useRef, useState } from 'react';
import {
  Users, Globe, MapPin, CalendarDays, Download, FileSpreadsheet,
  Trash2, Search, TrendingUp, School, Plus, Ticket,
  Sparkles, Loader2, CheckCircle2, FileText, type LucideIcon,
} from 'lucide-react';
import { useData } from '../hooks/useData';
import { StorageService } from '../services/storage';
import { User, VisitorLog, VisitorOrigin, VisitorSegment, adalahLayananKunjungan, labelLayanan, VisitorBookingChannel, VISITOR_CHANNEL_LABEL, Transaction, Category } from '../types';
import { exportToCSV, exportToExcel, formatIDR, formatNumber, hariToko, bagianWaktuToko, waktuToko } from '../utils';
import {
  estimateVisitorsFromTransactions,
  estimateToVisitorLog,
  VISITOR_SOURCE_ESTIMATE,
  type DailyVisitorEstimate,
} from '../utils/visitorEstimate';
import { ConfirmationModal } from '../components/ui/ConfirmationModal';
import { VisitorLogModal } from '../components/VisitorLogModal';
import { VisitorReportDocument } from '../components/VisitorReportDocument';
import { exportElementToPdf } from '../utils/pdfExport';
import { BaganTrenHarian, BaganPeringkat } from '../components/VisitorCharts';
import { StatTile, type TileTone } from '../components/Bento';

const SEGMENT_LABEL: Record<string, string> = {
  UMUM: 'Umum / Perorangan',
  KELUARGA: 'Keluarga',
  PELAJAR: 'Pelajar / Mahasiswa',
  INSTANSI: 'Instansi / Dinas',
  KOMUNITAS: 'Komunitas',
};

/** Rujukan tetap agar dependensi useMemo tidak berubah tiap render. */
const NO_LOGS: VisitorLog[] = [];
const NO_TRANSACTIONS: Transaction[] = [];
const NO_CATEGORIES: Category[] = [];

// Hari toko (WIT). Dulu disusun dari getFullYear()/getDate() — jam perangkat.
const asDay = (d: Date) => hariToko(d);

interface Props {
  currentUser?: User;
}

/**
 * Laporan kunjungan wisatawan.
 *
 * Pemisahan wisatawan nusantara dan mancanegara beserta daerah asalnya
 * ditampilkan paling menonjol, karena itulah yang diminta dalam
 * pelaporan kunjungan ke dinas pariwisata.
 */
export const VisitorData: React.FC<Props> = ({ currentUser }) => {
  const today = new Date();
  const { tahun, bulan } = bagianWaktuToko(today);
  const firstOfMonth = waktuToko(tahun, bulan, 1);

  const [startDate, setStartDate] = useState(asDay(firstOfMonth));
  const [endDate, setEndDate] = useState(asDay(today));
  const [originFilter, setOriginFilter] = useState<'ALL' | VisitorOrigin>('ALL');
  const [segmentFilter, setSegmentFilter] = useState<'ALL' | VisitorSegment>('ALL');
  const [channelFilter, setChannelFilter] = useState<'ALL' | VisitorBookingChannel>('ALL');
  const [search, setSearch] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<VisitorLog | null>(null);
  // Pencatatan manual untuk tamu yang tidak lewat kasir, misalnya tamu
  // homestay yang reservasinya ditangani sistem terpisah.
  const [manualOpen, setManualOpen] = useState(false);
  const [manualKey, setManualKey] = useState(0);

  // Dibatasi rentang tanggal di sisi server, bukan diunduh seluruhnya.
  const logs = useData(
    () => StorageService.getVisitorLogsByDateRange(startDate, endDate),
    [startDate, endDate],
    'visitor_logs',
  ) ?? NO_LOGS;

  // Dipakai hanya untuk panel estimasi di bawah: menurunkan jumlah
  // pengunjung dari tiket yang terjual pada periode yang sama.
  const transaksi = useData(
    () => StorageService.getTransactionsByDateRange(startDate, endDate),
    [startDate, endDate],
    'transactions',
  ) ?? NO_TRANSACTIONS;
  const kategori = useData(() => StorageService.getCategories(), [], 'categories') ?? NO_CATEGORIES;
  // Dipakai pada kop laporan resmi.
  const storeSettings = useData(() => StorageService.getStoreSettings(), [], 'store_settings');

  const [sedangMenyimpan, setSedangMenyimpan] = useState(false);
  const [hasilSimpan, setHasilSimpan] = useState<string | null>(null);
  // Pesan hasil dulu selalu hijau, termasuk ketika sebagian hari gagal.
  const [hasilGagal, setHasilGagal] = useState(false);

  /**
   * Estimasi dihitung dari SELURUH log periode ini, bukan dari `filtered`:
   * penanda "sudah ada catatan" harus melihat kenyataan di hari itu,
   * bukan hasil penyaringan yang sedang aktif di layar.
   */
  const estimasi = useMemo(
    () => estimateVisitorsFromTransactions({
      transactions: transaksi,
      categories: kategori,
      existingLogs: logs,
    }),
    [transaksi, kategori, logs],
  );

  /**
   * Hari yang baris estimasinya perlu DITULIS: belum ada, atau angkanya
   * sudah berubah (ada tiket baru, retur, atau catatan petugas baru).
   *
   * Dulu seluruh hari estimasi ditawarkan terus, termasuk yang sudah
   * disimpan — panelnya tidak pernah kosong, dan petugas menekan
   * Lengkapi berulang kali untuk hari yang sama.
   */
  const estimasiBaru = useMemo(() => estimasi.filter(e => e.perluDisimpan), [estimasi]);

  /**
   * Pengunjung dari tiket yang BELUM terwakili baris tersimpan — angka
   * "belum dicatat" di bawah Total. Bisa negatif sementara bila tiket
   * diretur setelah estimasinya disimpan; yang ditampilkan hanya bila
   * positif.
   */
  const selisihBelumDicatat = useMemo(
    () => estimasi.reduce((a, e) => a + (e.paxTotal - e.paxTersimpan), 0),
    [estimasi],
  );

  const totalEstimasiBaru = useMemo(
    () => estimasiBaru.reduce(
      (a, e) => ({
        pax: a.pax + e.paxTotal,
        dewasa: a.dewasa + e.paxAdult,
        anak: a.anak + e.paxChild,
        pendapatan: a.pendapatan + e.ticketRevenue,
      }),
      { pax: 0, dewasa: 0, anak: 0, pendapatan: 0 },
    ),
    [estimasiBaru],
  );

  /**
   * Unit Usaha apa saja yang benar-benar terjual pada periode ini.
   *
   * Dipakai saat estimasi kosong: tanpa ini, "tidak ada penjualan
   * tiket" tidak bisa dibedakan dari "tiketnya ada tapi nama
   * unit usahanya belum dikenali", dan layarnya hanya terlihat kosong
   * tanpa petunjuk apa pun.
   */
  const kategoriTerjual = useMemo(() => {
    const map = new Map<string, number>();
    transaksi.forEach(tx => {
      if (!Array.isArray(tx.items)) return;
      tx.items.forEach((item: any) => {
        const nama = (item?.categoryName || '').trim() || '(tanpa unit usaha)';
        map.set(nama, (map.get(nama) || 0) + (Number(item?.qty) || 0));
      });
    });
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [transaksi]);

  const handleSimpanEstimasi = async () => {
    if (estimasiBaru.length === 0) return;
    const uid = currentUser?.id || (currentUser as any)?.uid;
    if (!uid) {
      alert('Data pengguna tidak terbaca. Muat ulang halaman lalu coba lagi.');
      return;
    }

    const diperbarui = estimasiBaru.filter(e => e.paxTersimpan > 0).length;
    const setuju = confirm(
      `Simpan ${estimasiBaru.length} hari (${formatNumber(totalEstimasiBaru.pax)} pengunjung) ` +
      `sebagai Data Pengunjung?` +
      (diperbarui > 0 ? ` ${diperbarui} di antaranya memperbarui estimasi yang sudah ada.` : '') +
      `\n\n` +
      `Baris ini masuk sebagai data resmi di layar ini dan ikut terhitung pada ` +
      `laporan kunjungan. Asal daerahnya diisi "BELUM DIDATA" dan segmennya "Umum", ` +
      `karena data transaksi tidak memuat asal maupun segmentasi pengunjung.\n\n` +
      `Hari yang sudah punya catatan kunjungan dilewati agar tidak terhitung dua kali.`
    );
    if (!setuju) return;

    setSedangMenyimpan(true);
    setHasilSimpan(null);
    try {
      let tersimpan = 0;
      let dihapus = 0;
      const gagal: string[] = [];
      for (const e of estimasiBaru) {
        try {
          if (e.paxTotal > 0) {
            await StorageService.saveVisitorLog(
              estimateToVisitorLog(e, {
                id: uid,
                name: currentUser?.name || currentUser?.username || 'Petugas',
              }),
            );
            tersimpan += 1;
          } else {
            // Baris basi: seluruh tiketnya kini terwakili catatan petugas
            // atau sudah diretur. Ditulis 0 akan ditolak aturan Firestore
            // (pengunjung minimal 1), jadi barisnya dihapus.
            await StorageService.deleteVisitorLog(`est_${e.day}`);
            dihapus += 1;
          }
        } catch (err: any) {
          console.error('Gagal menyimpan estimasi', e.day, err);
          const ditolak = err?.code === 'permission-denied'
            || /insufficient permissions/i.test(String(err?.message ?? ''));
          gagal.push(`${e.day}: ${ditolak
            ? 'ditolak server — estimasi hari ini dibuat petugas lain'
            : (err?.message || 'galat tidak dikenal')}`);
        }
      }
      setHasilSimpan(
        [
          tersimpan > 0 ? `${tersimpan} hari tersimpan sebagai Data Pengunjung` : '',
          dihapus > 0 ? `${dihapus} estimasi lama yang sudah tidak berlaku dihapus` : '',
          gagal.length > 0 ? `${gagal.length} hari GAGAL — ${gagal.join('; ')}` : '',
        ].filter(Boolean).join('. ') + '.',
      );
      setHasilGagal(gagal.length > 0);
    } finally {
      setSedangMenyimpan(false);
    }
  };

  /**
   * Hanya log yang memuat Tiket Masuk atau Tarif Masuk.
   *
   * Keduanya diinput sesuai jumlah orang, sehingga satu-satunya penanda
   * bahwa seseorang benar-benar datang. Paket tour, sewa kostum, dan
   * homestay sudah dihapus dari pendataan kunjungan (lihat
   * VisitorServiceType di types.ts).
   *
   * Dengan penyaringan ini, ringkasan, bagan, tabel, dan ekspor
   * semuanya menunjukkan angka dari Tiket Masuk dan Tarif Masuk saja.
   */
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter(l => {
      // Syarat utama: harus ada Tiket Masuk atau Tarif Masuk
      const hasTicket = Array.isArray(l.serviceTypes)
        && l.serviceTypes.some(adalahLayananKunjungan);
      if (!hasTicket) return false;

      if (originFilter !== 'ALL' && l.originType !== originFilter) return false;
      if (segmentFilter !== 'ALL' && l.segment !== segmentFilter) return false;
      if (channelFilter !== 'ALL' && (l.bookingChannel || VisitorBookingChannel.LANGSUNG) !== channelFilter) return false;
      if (!q) return true;
      return (
        (l.originRegion || '').toLowerCase().includes(q) ||
        (l.groupName || '').toLowerCase().includes(q) ||
        (l.invoiceNumber || '').toLowerCase().includes(q)
      );
    });
  }, [logs, originFilter, segmentFilter, channelFilter, search]);

  /**
   * Catatan yang TIDAK dihitung karena tidak memuat Tiket Masuk maupun
   * Tarif Masuk — termasuk catatan lama Paket Tour / Sewa Kostum.
   *
   * Laporan ini sengaja berdasarkan penjualan Tiket Masuk (lihat
   * `filtered`), dan keputusan itu tidak diubah di sini. Yang diubah:
   * catatan seperti ini dulu lenyap tanpa jejak. Form pengunjung di
   * kasir muncul untuk layanan kunjungan APA PUN — paket tour, homestay —
   * dan pencatatan manual memang dibuat untuk tamu homestay; petugas
   * mengisinya, menyimpannya, lalu tidak menemukannya di mana pun.
   * Sekarang jumlahnya diberitahukan dan barisnya bisa dilihat dan
   * dihapus, walau tetap tidak masuk hitungan.
   */
  const tanpaTiket = useMemo(
    () => logs.filter(l => !(Array.isArray(l.serviceTypes)
      && l.serviceTypes.some(adalahLayananKunjungan))),
    [logs],
  );
  const [tampilTanpaTiket, setTampilTanpaTiket] = useState(false);
  const [menghapusTanpaTiket, setMenghapusTanpaTiket] = useState(false);

  /**
   * Hapus seluruh catatan yang tidak dihitung pada RENTANG yang sedang
   * tampil — terutama catatan lama Paket Tour / Edukasi dan Sewa Kostum,
   * yang jenis layanannya sudah dihapus. Hanya catatan tanpa Tiket Masuk
   * maupun Tarif Masuk: catatan bertiket yang KEBETULAN juga memuat
   * paket atau kostum tetap utuh dan tetap terhitung lewat tiketnya.
   */
  const handleHapusTanpaTiket = async () => {
    if (tanpaTiket.length === 0) return;
    const pax = tanpaTiket.reduce((a, l) => a + (l.paxTotal || 0), 0);
    const setuju = confirm(
      `Hapus ${tanpaTiket.length} catatan (${pax} orang) tanpa Tiket Masuk / Tarif Masuk ` +
      `pada ${startDate} s/d ${endDate}?\n\n` +
      `Catatan ini tidak dihitung di laporan. Penghapusan tidak bisa dibatalkan.`,
    );
    if (!setuju) return;
    setMenghapusTanpaTiket(true);
    let gagal = 0;
    for (const l of tanpaTiket) {
      try {
        await StorageService.deleteVisitorLog(l.id);
      } catch (err) {
        gagal += 1;
        console.error('Gagal menghapus catatan', l.id, err);
      }
    }
    setMenghapusTanpaTiket(false);
    setTampilTanpaTiket(false);
    setHasilGagal(gagal > 0);
    setHasilSimpan(
      `${tanpaTiket.length - gagal} catatan tanpa Tiket Masuk / Tarif Masuk dihapus` +
      (gagal > 0 ? ` — ${gagal} GAGAL dihapus.` : '.'),
    );
  };

  const ringkasan = useMemo(() => {
    let kunjungan = 0, pax = 0, wisnus = 0, wisman = 0, dewasa = 0, anak = 0, pendapatan = 0;
    filtered.forEach(l => {
      kunjungan += 1;
      pax += l.paxTotal || 0;
      dewasa += l.paxAdult || 0;
      anak += l.paxChild || 0;
      pendapatan += l.ticketRevenue || 0;
      if (l.originType === VisitorOrigin.MANCANEGARA) wisman += l.paxTotal || 0;
      else wisnus += l.paxTotal || 0;
    });
    return { kunjungan, pax, wisnus, wisman, dewasa, anak, pendapatan };
  }, [filtered]);

  const perDaerah = useMemo(() => {
    const map = new Map<string, { nama: string; jenis: VisitorOrigin; pax: number; kunjungan: number }>();
    filtered.forEach(l => {
      const nama = (l.originRegion || '-').trim();
      const key = `${l.originType}|${nama.toLowerCase()}`;
      const g = map.get(key) ?? { nama, jenis: l.originType, pax: 0, kunjungan: 0 };
      g.pax += l.paxTotal || 0;
      g.kunjungan += 1;
      map.set(key, g);
    });
    return [...map.values()].sort((a, b) => b.pax - a.pax);
  }, [filtered]);

  const perLayanan = useMemo(() => {
    const map = new Map<string, { pax: number; kunjungan: number }>();
    filtered.forEach(l => {
      // Hanya Tiket Masuk dan Tarif Masuk. Catatan lama yang juga memuat
      // Paket Tour atau Sewa Kostum tetap dihitung lewat tiketnya, tapi
      // jenis yang sudah dihapus itu tidak lagi muncul sebagai baris.
      const jenis = (l.serviceTypes || []).filter(adalahLayananKunjungan);
      // Satu kunjungan bisa memakai beberapa layanan, sehingga ikut
      // terhitung pada masing-masing. Totalnya memang bisa melebihi
      // jumlah pengunjung, dan itu disebutkan pada keterangan kartu.
      jenis.forEach(t => {
        const g = map.get(t) ?? { pax: 0, kunjungan: 0 };
        g.pax += l.paxTotal || 0;
        g.kunjungan += 1;
        map.set(t, g);
      });
    });
    return [...map.entries()].sort((a, b) => b[1].pax - a[1].pax);
  }, [filtered]);

  const perKanal = useMemo(() => {
    const map = new Map<string, { pax: number; kunjungan: number; platform: Set<string> }>();
    filtered.forEach(l => {
      const kanal = l.bookingChannel || VisitorBookingChannel.LANGSUNG;
      const g = map.get(kanal) ?? { pax: 0, kunjungan: 0, platform: new Set<string>() };
      g.pax += l.paxTotal || 0;
      g.kunjungan += 1;
      if (l.otaName) g.platform.add(l.otaName);
      map.set(kanal, g);
    });
    return [...map.entries()].sort((a, b) => b[1].pax - a[1].pax);
  }, [filtered]);

  const perSegmen = useMemo(() => {
    const map = new Map<string, number>();
    filtered.forEach(l => map.set(l.segment, (map.get(l.segment) || 0) + (l.paxTotal || 0)));
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [filtered]);

  /** Rekap harian — diminta instansi untuk melihat sebaran kunjungan. */
  const perHari = useMemo(() => {
    const map = new Map<string, { pax: number; wisnus: number; wisman: number; kunjungan: number }>();
    filtered.forEach(l => {
      const hari = (l.date || '').slice(0, 10);
      if (!hari) return;
      const g = map.get(hari) ?? { pax: 0, wisnus: 0, wisman: 0, kunjungan: 0 };
      const pax = l.paxTotal || 0;
      g.pax += pax;
      g.kunjungan += 1;
      if (l.originType === VisitorOrigin.MANCANEGARA) g.wisman += pax;
      else g.wisnus += pax;
      map.set(hari, g);
    });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  /**
   * Berapa banyak angka dalam laporan ini yang berasal dari estimasi.
   * Laporan untuk instansi WAJIB menyebutkannya — menyerahkan angka
   * perkiraan tanpa keterangan sama saja menyatakannya sebagai hasil
   * pendataan.
   */
  const porsiEstimasi = useMemo(() => {
    let baris = 0;
    let pax = 0;
    filtered.forEach(l => {
      if (l.source !== VISITOR_SOURCE_ESTIMATE) return;
      baris += 1;
      pax += l.paxTotal || 0;
    });
    return { baris, pax };
  }, [filtered]);

  /**
   * Total pengunjung sebenarnya pada periode ini: yang sudah tercatat
   * DITAMBAH tiket yang belum sempat dicatat.
   *
   * Menampilkan angka tercatat saja membuat layar ini melaporkan
   * jumlah yang lebih kecil dari kenyataan selama masih ada tiket yang
   * belum dilengkapi — padahal tiketnya sudah terjual dan tamunya
   * sudah datang. Angka ini tidak berubah setelah tombol "Lengkapi"
   * ditekan: yang pindah hanyalah porsinya, dari "belum dicatat"
   * menjadi "tercatat".
   */
  const totalPengunjungSeluruhnya = useMemo(
    // Baris estimasi yang SUDAH tersimpan ada di ringkasan.pax (lewat
    // porsiEstimasi) dan juga di estimasi terbaru. Dulu keduanya
    // dijumlahkan begitu saja: 10 pengunjung menjadi 20 begitu tombol
    // Lengkapi ditekan. Porsi tersimpan dikeluarkan dulu, lalu diganti
    // angka estimasi terbaru — sehingga totalnya benar-benar tidak
    // berubah setelah Lengkapi, seperti yang dijanjikan di atas.
    () => ringkasan.pax - porsiEstimasi.pax + estimasi.reduce((a, e) => a + e.paxTotal, 0),
    [ringkasan.pax, porsiEstimasi.pax, estimasi],
  );

  /** Bentuk data untuk bagan tren harian. */
  const dataTren = useMemo(
    () => perHari.map(([hari, v]) => ({
      hari,
      // Sumbu cukup menampilkan tanggalnya; bulan sudah jelas dari
      // rentang yang dipilih di penyaring.
      label: hari.slice(8, 10),
      wisnus: v.wisnus,
      wisman: v.wisman,
    })),
    [perHari],
  );

  const dataDaerah = useMemo(
    () => perDaerah.map(d => ({ nama: d.nama, nilai: d.pax })),
    [perDaerah],
  );

  const dataSegmen = useMemo(
    () => perSegmen.map(([seg, pax]) => ({ nama: SEGMENT_LABEL[seg] || seg, nilai: pax })),
    [perSegmen],
  );

  const barisEkspor = () => filtered.map(l => ({
    Tanggal: (l.date || '').slice(0, 10),
    Waktu: (l.date || '').slice(11, 16),
    'Jenis Wisatawan': l.originType === VisitorOrigin.MANCANEGARA ? 'Mancanegara' : 'Nusantara',
    'Daerah / Negara Asal': l.originRegion || '-',
    Segmen: SEGMENT_LABEL[l.segment] || l.segment,
    'Jenis Layanan': (l.serviceTypes || []).map(labelLayanan).join(', ') || '-',
    'Kanal Pemesanan': VISITOR_CHANNEL_LABEL[l.bookingChannel || VisitorBookingChannel.LANGSUNG],
    'Platform OTA': l.otaName || '-',
    Rombongan: l.groupName || '-',
    Sumber: l.source === VISITOR_SOURCE_ESTIMATE ? 'Estimasi dari tiket' : 'Dicatat petugas',
    Dewasa: l.paxAdult || 0,
    Anak: l.paxChild || 0,
    'Total Pengunjung': l.paxTotal || 0,
    'Pendapatan Tiket': l.ticketRevenue || 0,
    Faktur: l.invoiceNumber || '-',
    Petugas: l.recordedByName || '-',
  }));

  const handleExportExcel = () => {
    if (filtered.length === 0) { alert('Tidak ada data kunjungan pada rentang ini.'); return; }
    exportToExcel(barisEkspor(), `Laporan_Kunjungan_${startDate}_sd_${endDate}`, 'Kunjungan Wisatawan');
  };

  const handleExportCSV = () => {
    if (filtered.length === 0) { alert('Tidak ada data kunjungan pada rentang ini.'); return; }
    const data = barisEkspor();
    exportToCSV(
      `laporan-kunjungan-${startDate}-sd-${endDate}.csv`,
      Object.keys(data[0]),
      data.map(r => Object.values(r) as any[]),
    );
  };

  const dokumenRef = useRef<HTMLDivElement>(null);
  const [menyiapkanPdf, setMenyiapkanPdf] = useState(false);

  const handleUnduhPdf = async () => {
    if (filtered.length === 0) {
      alert('Tidak ada data kunjungan pada rentang ini.');
      return;
    }
    setMenyiapkanPdf(true);
    try {
      // Dokumennya baru dirender setelah state ini menyala. Dua frame
      // ditunggu supaya React sempat memasangnya DAN browser sempat
      // menata letaknya — html2canvas memotret apa yang sudah ada, jadi
      // memotret terlalu cepat menghasilkan halaman kosong.
      await new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))),
      );
      const el = dokumenRef.current;
      if (!el) throw new Error('Dokumen laporan belum siap dirender.');
      await exportElementToPdf(el, `Laporan_Kunjungan_${startDate}_sd_${endDate}.pdf`);
    } catch (err: any) {
      console.error('Gagal membuat PDF laporan kunjungan:', err);
      alert(`Gagal membuat PDF: ${err?.message || err}`);
    } finally {
      setMenyiapkanPdf(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    try {
      await StorageService.deleteVisitorLog(confirmDelete.id);
    } catch (error: any) {
      alert('Gagal menghapus: ' + (error?.message || error));
    } finally {
      setConfirmDelete(null);
    }
  };

  /**
   * Satu angka memimpin layar, sisanya jadi tile pendamping.
   *
   * Empat kartu berukuran sama membuat pembaca harus memilih sendiri
   * mana yang penting. Total pengunjung adalah angka yang dicari orang
   * saat membuka layar ini, jadi ia tampil paling besar.
   */
  const tile: { label: string; nilai: string; sub: string; icon: LucideIcon; nada: TileTone }[] = [
    { label: 'Nusantara', nilai: formatNumber(ringkasan.wisnus), sub: 'Wisatawan domestik', icon: MapPin, nada: 'accentSoft' },
    { label: 'Mancanegara', nilai: formatNumber(ringkasan.wisman), sub: 'Wisatawan asing', icon: Globe, nada: 'soft' },
    { label: 'Dewasa / Anak', nilai: `${formatNumber(ringkasan.dewasa)} / ${formatNumber(ringkasan.anak)}`, sub: 'Komposisi usia', icon: Users, nada: 'default' },
    { label: 'Pendapatan Tiket', nilai: formatIDR(ringkasan.pendapatan), sub: 'Tercatat pada periode ini', icon: TrendingUp, nada: 'greenSoft' },
  ];

  return (
    <div className="space-y-2.5 md:space-y-5">

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-800 tracking-tight">Data Pengunjung</h1>
          <p className="text-xs text-slate-500 mt-0.5">Pendataan kunjungan wisatawan berdasarkan Tiket Masuk dan Tarif Masuk — diinput sesuai jumlah orang</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => { setManualKey(k => k + 1); setManualOpen(true); }}
            className="flex items-center gap-1.5 bg-primary text-white px-3 py-2 rounded-xl hover:bg-primary/90 transition-colors text-xs font-bold shadow-sm"
          >
            <Plus size={14} /> Catat Kunjungan
          </button>
          <button
            onClick={handleUnduhPdf}
            disabled={menyiapkanPdf}
            className="flex items-center gap-1.5 bg-[#3b1604] text-white px-3 py-2 rounded-xl hover:bg-[#4a1d06] disabled:opacity-60 disabled:cursor-not-allowed transition-colors text-xs font-bold shadow-sm"
            title="Unduh laporan resmi berkop untuk diserahkan ke instansi"
          >
            {menyiapkanPdf
              ? <><Loader2 size={14} className="animate-spin" /> Menyiapkan...</>
              : <><FileText size={14} /> PDF Laporan Resmi</>}
          </button>
          <button onClick={handleExportExcel} className="flex items-center gap-1.5 bg-emerald-50 border border-emerald-300 text-emerald-800 px-3 py-2 rounded-xl hover:bg-emerald-100 transition-colors text-xs font-bold">
            <FileSpreadsheet size={14} /> Excel
          </button>
          <button onClick={handleExportCSV} className="flex items-center gap-1.5 bg-white border border-slate-300 text-slate-700 px-3 py-2 rounded-xl hover:bg-slate-50 transition-colors text-xs font-bold">
            <Download size={14} /> CSV
          </button>
        </div>
      </div>

      {/* Penyaring */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div>
          <label className="text-[11px] font-bold text-slate-600 block mb-1">Dari Tanggal</label>
          <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-primary" />
        </div>
        <div>
          <label className="text-[11px] font-bold text-slate-600 block mb-1">Sampai Tanggal</label>
          <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-primary" />
        </div>
        <div>
          <label className="text-[11px] font-bold text-slate-600 block mb-1">Jenis Wisatawan</label>
          <select value={originFilter} onChange={e => setOriginFilter(e.target.value as any)}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium">
            <option value="ALL">Semua</option>
            <option value={VisitorOrigin.NUSANTARA}>Nusantara</option>
            <option value={VisitorOrigin.MANCANEGARA}>Mancanegara</option>
          </select>
        </div>
        <div>
          <label className="text-[11px] font-bold text-slate-600 block mb-1">Segmen</label>
          <select value={segmentFilter} onChange={e => setSegmentFilter(e.target.value as any)}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium">
            <option value="ALL">Semua</option>
            {Object.entries(SEGMENT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="text-[11px] font-bold text-slate-600 block mb-1">Kanal</label>
          <select value={channelFilter} onChange={e => setChannelFilter(e.target.value as any)}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium">
            <option value="ALL">Semua</option>
            {Object.values(VisitorBookingChannel).map(c => (
              <option key={c} value={c}>{VISITOR_CHANNEL_LABEL[c]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-[11px] font-bold text-slate-600 block mb-1">Cari</label>
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Daerah / rombongan / faktur"
              className="w-full pl-8 pr-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-primary" />
          </div>
        </div>
      </div>

      {/* Ringkasan: satu angka utama, empat tile pendamping */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="bg-gradient-to-br from-[#3b1604] to-[#6b2f0d] text-white p-3 md:p-5 rounded-2xl shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-[.12em] text-white/70">
              Total Pengunjung
            </span>
            <div className="p-1.5 rounded-lg bg-white/15"><Users size={15} /></div>
          </div>
          <div className="mt-3">
            <p className="text-4xl font-black leading-none tabular-nums">
              {formatNumber(totalPengunjungSeluruhnya)}
            </p>
            <p className="text-[11px] text-white/70 mt-1.5">
              {selisihBelumDicatat > 0 ? (
                <>
                  {formatNumber(totalPengunjungSeluruhnya - selisihBelumDicatat)} tercatat ·{' '}
                  <span className="text-amber-200 font-semibold">
                    {formatNumber(selisihBelumDicatat)} dari tiket belum dicatat
                  </span>
                </>
              ) : (
                <>
                  dari {formatNumber(ringkasan.kunjungan)} kunjungan tercatat
                  {porsiEstimasi.pax > 0 && ` · ${formatNumber(porsiEstimasi.pax)} dilengkapi dari tiket`}
                </>
              )}
            </p>
          </div>
        </div>

        <div className="lg:col-span-2 grid grid-cols-2 gap-2.5 md:gap-3">
          {tile.map(k => (
            <StatTile
              key={k.label}
              label={k.label}
              value={k.nilai}
              icon={k.icon}
              tone={k.nada}
              hint={k.sub}
            />
          ))}
        </div>
      </div>

      {hasilSimpan && (
        <div
          role="status"
          className={`flex items-start gap-2 text-[11px] font-semibold rounded-xl px-3 py-2 border ${
            hasilGagal
              ? 'text-rose-800 bg-rose-50 border-rose-200'
              : 'text-emerald-800 bg-emerald-50 border-emerald-200'
          }`}
        >
          <CheckCircle2 size={13} className="shrink-0 mt-0.5" /> <span>{hasilSimpan}</span>
        </div>
      )}

      {/*
        * Panel Lengkapi di ATAS tabel, selalu terlihat bila ada hari yang
        * perlu ditulis. Dulu tombol ini hanya ada di dalam tampilan tabel
        * KOSONG: begitu ada satu saja catatan pada rentang itu, tombolnya
        * hilang, padahal hari-hari lain masih punya tiket yang belum
        * tercatat.
        */}
      {filtered.length > 0 && estimasiBaru.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
          <p className="text-[11px] text-amber-900">
            <strong>{formatNumber(estimasiBaru.length)} hari</strong> punya penjualan tiket yang belum
            tercatat atau angkanya berubah
            {selisihBelumDicatat > 0 && <> — <strong>{formatNumber(selisihBelumDicatat)} pengunjung</strong> belum dicatat</>}.
          </p>
          <button
            onClick={handleSimpanEstimasi}
            disabled={sedangMenyimpan}
            className="inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-60 disabled:cursor-not-allowed text-white px-3 py-1.5 rounded-lg transition-colors text-[11px] font-bold shadow-sm"
          >
            {sedangMenyimpan
              ? <><Loader2 size={13} className="animate-spin" /> Melengkapi...</>
              : <><Sparkles size={13} /> Lengkapi {estimasiBaru.length} Hari</>}
          </button>
        </div>
      )}

      {/* Jenis layanan */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-slate-100 font-bold text-slate-700 text-sm flex items-center justify-between">
          <span className="flex items-center gap-2"><Ticket size={15} /> Kunjungan per Jenis Layanan</span>
          <span className="text-[11px] font-normal text-slate-500">
            Satu kunjungan bisa memakai lebih dari satu layanan
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-x divide-y sm:divide-y-0 divide-slate-100">
          {perLayanan.length === 0 && <p className="col-span-full p-3 md:p-6 text-center text-slate-400 text-xs">Belum ada data.</p>}
          {perLayanan.map(([jenis, d]) => (
            <div key={jenis} className="p-4">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                {labelLayanan(jenis)}
              </p>
              <p className="text-lg font-black text-slate-800">{formatNumber(d.pax)}</p>
              <p className="text-[11px] text-slate-400">{d.kunjungan} kunjungan</p>
            </div>
          ))}
        </div>
      </div>

      {/* Kanal pemesanan */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-slate-100 font-bold text-slate-700 text-sm">
          Kunjungan per Kanal Pemesanan
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 divide-x divide-y sm:divide-y-0 divide-slate-100">
          {perKanal.length === 0 && <p className="col-span-full p-3 md:p-6 text-center text-slate-400 text-xs">Belum ada data.</p>}
          {perKanal.map(([kanal, d]) => (
            <div key={kanal} className="p-4">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                {VISITOR_CHANNEL_LABEL[kanal as VisitorBookingChannel] || kanal}
              </p>
              <p className="text-lg font-black text-slate-800">{formatNumber(d.pax)}</p>
              <p className="text-[11px] text-slate-400">
                {d.kunjungan} kunjungan
                {d.platform.size > 0 && ` · ${[...d.platform].join(', ')}`}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Bagan statistik. Tren harian lebar penuh karena sumbu waktunya
          butuh ruang; dua daftar peringkat berdampingan di bawahnya. */}
      <BaganTrenHarian data={dataTren} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <BaganPeringkat
          judul="Asal Pengunjung Terbanyak"
          keterangan="Daerah dan negara asal, diurutkan dari yang terbanyak"
          data={dataDaerah}
          pesanKosong="Belum ada data asal pengunjung"
        />
        <BaganPeringkat
          judul="Segmentasi Pengunjung"
          keterangan="Komposisi pengunjung menurut jenis rombongan"
          data={dataSegmen}
          pesanKosong="Belum ada data segmentasi"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Asal pengunjung */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-100 font-bold text-slate-700 text-sm flex items-center gap-2">
            <MapPin size={15} /> Daerah / Negara Asal
          </div>
          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {perDaerah.length === 0 && <p className="p-3 md:p-6 text-center text-slate-400 text-xs">Belum ada data.</p>}
            {perDaerah.map(d => (
              <div key={`${d.jenis}-${d.nama}`} className="px-4 py-2.5 flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold ${d.jenis === VisitorOrigin.MANCANEGARA ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                    {d.jenis === VisitorOrigin.MANCANEGARA ? 'WISMAN' : 'WISNUS'}
                  </span>
                  <span className="text-xs font-semibold text-slate-700 truncate">{d.nama}</span>
                </div>
                <div className="text-right flex-shrink-0">
                  <span className="text-sm font-black text-slate-800">{formatNumber(d.pax)}</span>
                  <span className="text-[10px] text-slate-400 ml-1">orang</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Segmen */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-100 font-bold text-slate-700 text-sm flex items-center gap-2">
            <School size={15} /> Komposisi Segmen
          </div>
          <div className="divide-y divide-slate-100">
            {perSegmen.length === 0 && <p className="p-3 md:p-6 text-center text-slate-400 text-xs">Belum ada data.</p>}
            {perSegmen.map(([seg, pax]) => {
              const persen = ringkasan.pax > 0 ? (pax / ringkasan.pax) * 100 : 0;
              return (
                <div key={seg} className="px-4 py-2.5">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold text-slate-700">{SEGMENT_LABEL[seg] || seg}</span>
                    <span className="text-xs font-black text-slate-800">{formatNumber(pax)} <span className="font-normal text-slate-400">({formatNumber(persen, 1)}%)</span></span>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-primary rounded-full" style={{ width: `${persen}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Rincian */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-slate-100 font-bold text-slate-700 text-sm flex items-center justify-between">
          <span className="flex items-center gap-2"><CalendarDays size={15} /> Rincian Kunjungan</span>
          <span className="text-xs font-normal text-slate-500">{filtered.length} catatan</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left font-bold">Tanggal</th>
                <th className="px-3 py-2 text-left font-bold">Jenis</th>
                <th className="px-3 py-2 text-left font-bold">Asal</th>
                <th className="px-3 py-2 text-left font-bold">Rombongan</th>
                <th className="px-3 py-2 text-center font-bold">Dws</th>
                <th className="px-3 py-2 text-center font-bold">Anak</th>
                <th className="px-3 py-2 text-center font-bold">Total</th>
                <th className="px-3 py-2 text-right font-bold">Tiket</th>
                <th className="px-3 py-2 text-center font-bold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-7">
                    {/* Keadaan kosong yang menjelaskan sebabnya.
                        "Belum ada data" saja menyisakan pertanyaan
                        apakah memang tidak ada kunjungan, atau ada
                        penjualan tiket yang unit usahanya tak dikenali. */}
                    <div className="max-w-xl mx-auto text-center space-y-2">
                      <p className="text-sm font-bold text-slate-600">
                        Belum ada catatan kunjungan Tiket Masuk atau Tarif Masuk pada rentang ini.
                      </p>
                      {transaksi.length === 0 ? (
                        <p className="text-[11px] text-slate-500">
                          Tidak ada transaksi penjualan apa pun pada periode ini, jadi tidak ada
                          tiket yang bisa dipakai untuk melengkapinya.
                        </p>
                      ) : estimasiBaru.length > 0 ? (
                        <div className="space-y-2.5">
                          <p className="text-[11px] text-slate-500">
                            Ada <strong>{formatNumber(estimasiBaru.length)} hari</strong> dengan penjualan tiket
                            yang belum tercatat, setara{' '}
                            <strong>{formatNumber(totalEstimasiBaru.pax)} pengunjung</strong>.
                          </p>
                          <button
                            onClick={handleSimpanEstimasi}
                            disabled={sedangMenyimpan}
                            className="inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-60 disabled:cursor-not-allowed text-white px-3.5 py-2 rounded-xl transition-colors text-xs font-bold shadow-sm"
                          >
                            {sedangMenyimpan
                              ? <><Loader2 size={14} className="animate-spin" /> Melengkapi...</>
                              : <><Sparkles size={14} /> Lengkapi {estimasiBaru.length} Hari dari Tiket</>}
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-[11px] text-slate-500">
                            Ada <strong>{formatNumber(transaksi.length)} transaksi</strong> pada periode ini,
                            tetapi tidak satu pun memuat penjualan <strong>Tiket Masuk</strong> atau{' '}
                            <strong>Tarif Masuk</strong> — hanya keduanya yang jumlahnya berarti orang.
                          </p>
                          {kategoriTerjual.length > 0 && (
                            <div>
                              <p className="text-[10px] font-semibold text-slate-500 mb-1">
                                Unit Usaha yang terjual pada periode ini:
                              </p>
                              <div className="flex flex-wrap justify-center gap-1">
                                {kategoriTerjual.map(([nama, qty]) => (
                                  <span key={nama} className="inline-flex items-center gap-1 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                                    {nama}<span className="text-slate-400">×{formatNumber(qty)}</span>
                                  </span>
                                ))}
                              </div>
                              <p className="text-[10px] text-slate-400 mt-1.5">
                                Bila tiket sebenarnya terjual, sesuaikan nama unit usahanya di
                                Produk → Unit Usaha, atau setel jenis layanan kunjungannya.
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              )}
              {filtered.map(l => (
                <tr key={l.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                    {(l.date || '').slice(0, 10)}<span className="text-slate-400 ml-1">{(l.date || '').slice(11, 16)}</span>
                  </td>
                  <td className="px-3 py-2">
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold ${l.originType === VisitorOrigin.MANCANEGARA ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                      {l.originType === VisitorOrigin.MANCANEGARA ? 'WISMAN' : 'WISNUS'}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-semibold text-slate-700">{l.originRegion || '-'}</td>
                  <td className="px-3 py-2 text-slate-600">
                    {l.groupName || <span className="text-slate-300">-</span>}
                    <div className="text-[10px] text-slate-400">{SEGMENT_LABEL[l.segment] || l.segment}</div>
                    {/* Baris hasil perkiraan harus bisa dibedakan dari
                        pencatatan petugas, karena asal daerah dan
                        segmentasinya memang tidak diketahui. */}
                    {l.source === VISITOR_SOURCE_ESTIMATE && (
                      <span className="inline-flex items-center gap-1 mt-1 text-[9px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                        <Sparkles size={8} /> Estimasi dari tiket
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-center">{l.paxAdult || 0}</td>
                  <td className="px-3 py-2 text-center">{l.paxChild || 0}</td>
                  <td className="px-3 py-2 text-center font-black text-slate-800">{l.paxTotal || 0}</td>
                  <td className="px-3 py-2 text-right text-slate-600">{l.ticketRevenue ? formatIDR(l.ticketRevenue) : '-'}</td>
                  <td className="px-3 py-2 text-center">
                    <button onClick={() => setConfirmDelete(l)} title="Hapus catatan"
                      className="p-1.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors">
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {tanpaTiket.length > 0 && (
          <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-600">
                <strong>{formatNumber(tanpaTiket.length)} catatan</strong>{' '}
                ({formatNumber(tanpaTiket.reduce((a, l) => a + (l.paxTotal || 0), 0))} orang) pada rentang ini
                <strong> tidak dihitung</strong>, karena tidak memuat Tiket Masuk maupun Tarif Masuk
                — termasuk catatan lama Paket Tour / Edukasi dan Sewa Kostum.
              </p>
              <div className="flex gap-1.5">
                <button
                  onClick={() => setTampilTanpaTiket(v => !v)}
                  className="text-[11px] font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 px-2.5 py-1 rounded-lg"
                >
                  {tampilTanpaTiket ? 'Sembunyikan' : 'Lihat'}
                </button>
                <button
                  onClick={handleHapusTanpaTiket}
                  disabled={menghapusTanpaTiket}
                  className="text-[11px] font-bold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 disabled:opacity-60 px-2.5 py-1 rounded-lg"
                >
                  {menghapusTanpaTiket ? 'Menghapus…' : `Hapus semua (${formatNumber(tanpaTiket.length)})`}
                </button>
              </div>
            </div>
            {tampilTanpaTiket && (
              <div className="mt-2.5 overflow-x-auto">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-100">
                    {tanpaTiket.map(l => (
                      <tr key={l.id} className="text-slate-500">
                        <td className="px-2 py-1.5 whitespace-nowrap">{(l.date || '').slice(0, 10)}</td>
                        <td className="px-2 py-1.5">{l.originRegion || '-'}</td>
                        <td className="px-2 py-1.5">{l.groupName || '-'}</td>
                        <td className="px-2 py-1.5">
                          {(l.serviceTypes || []).map(labelLayanan).join(', ') || 'tanpa layanan'}
                        </td>
                        <td className="px-2 py-1.5 text-center font-bold">{l.paxTotal || 0} org</td>
                        <td className="px-2 py-1.5 text-center">
                          <button onClick={() => setConfirmDelete(l)} title="Hapus catatan"
                            className="p-1 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg">
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dokumen laporan resmi.
          Digeser ke luar layar, BUKAN display:none — html2canvas hanya
          bisa memotret elemen yang benar-benar ditata letaknya oleh
          browser. Dirender hanya saat PDF sedang dibuat, supaya tidak
          membebani layar sehari-hari. */}
      {menyiapkanPdf && (
        <div style={{ position: 'fixed', left: -10000, top: 0, zIndex: -1 }} aria-hidden="true">
          <VisitorReportDocument
            ref={dokumenRef}
            periodeMulai={startDate}
            periodeSelesai={endDate}
            ringkasan={ringkasan}
            perDaerah={perDaerah}
            perSegmen={perSegmen}
            perLayanan={perLayanan}
            perKanal={perKanal}
            perHari={perHari}
            porsiEstimasi={porsiEstimasi}
            storeSettings={storeSettings}
            dibuatOleh={currentUser?.name || currentUser?.username || ''}
          />
        </div>
      )}

      <VisitorLogModal
        key={`manual-${manualKey}`}
        isOpen={manualOpen}
        onClose={() => setManualOpen(false)}
        recordedById={currentUser?.id || (currentUser as any)?.uid || ''}
        recordedByName={currentUser?.name || 'Petugas'}
      />

      <ConfirmationModal
        isOpen={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        onConfirm={handleDelete}
        title="Hapus catatan kunjungan?"
        message={confirmDelete
          ? `${confirmDelete.originRegion} — ${confirmDelete.paxTotal} orang\n${(confirmDelete.date || '').slice(0, 10)}\n\nCatatan ini akan hilang dari laporan kunjungan.`
          : ''}
        confirmLabel="Hapus"
        cancelLabel="Batal"
        type="danger"
      />
    </div>
  );
};
