"use client";

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Users, Globe, MapPin, CheckCircle2, Loader2, Ticket, Plus, Minus, Trash2 } from 'lucide-react';
import {
  COMMON_COUNTRIES,
  INDONESIAN_PROVINCES,
  VisitorLog,
  VisitorOrigin,
  VisitorSegment,
  VisitorServiceType,
  VISITOR_SERVICE_LABEL,
  adalahLayananKunjungan,
  VisitorBookingChannel,
  VISITOR_CHANNEL_LABEL,
  COMMON_OTA_PLATFORMS,
} from '../types';
import { StorageService } from '../services/storage';
import { generateId, toCanonicalDate } from '../utils';
import { bagiPendapatan, paxDariTiket, periksaAsal, sisaAsalPertama } from '../utils/asalPengunjung';
import { PilihWilayah } from './PilihWilayah';

export interface VisitorPrefill {
  transactionId?: string;
  invoiceNumber?: string;
  ticketRevenue?: number;
  /**
   * Jumlah Tiket Masuk + Tarif Masuk. Satu tiket = satu orang; bila
   * diisi, jumlah pengunjung TIDAK bisa diketik di formulir.
   */
  suggestedPax?: number;
  /** Bagian dari suggestedPax yang berupa tiket anak. */
  suggestedChild?: number;
  /** Bagian dari ticketRevenue yang berasal dari tiket anak. */
  ticketRevenueChild?: number;
  /** Layanan kunjungan yang terdeteksi dari keranjang. */
  serviceTypes?: VisitorServiceType[];
  /** Ringkasan item tiket, ditampilkan sebagai konteks. */
  soldSummary?: string;
  agentId?: string;
  agentName?: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  prefill?: VisitorPrefill;
  recordedById: string;
  recordedByName: string;
  onSaved?: () => void;
  /**
   * Mode kasir: formulir diisi SEBELUM transaksi disimpan dan tidak bisa
   * dilewati. Isian tidak langsung disimpan ke server — dikembalikan
   * lewat `onLanjutBayar` (satu catatan per asal), lalu kasir
   * menyimpannya bersama nomor faktur setelah transaksi berhasil.
   * Menutup formulir berarti kembali ke layar pembayaran.
   */
  wajibSebelumBayar?: boolean;
  onLanjutBayar?: (logs: VisitorLog[]) => void;
  /** Isian sebelumnya, misalnya saat kasir mengubah keranjang lalu bayar lagi. */
  awal?: VisitorLog[];
}

/** Satu asal daerah. Untuk asal pertama, dewasa/anak dihitung (sisa tiket). */
interface BarisAsal {
  kunci: string;
  jenis: VisitorOrigin;
  wilayah: string;
  dewasa: number;
  anak: number;
}

const SEGMENT_LABEL: Record<VisitorSegment, string> = {
  [VisitorSegment.UMUM]: 'Umum / Perorangan',
  [VisitorSegment.KELUARGA]: 'Keluarga',
  [VisitorSegment.PELAJAR]: 'Pelajar / Mahasiswa',
  [VisitorSegment.INSTANSI]: 'Instansi / Dinas',
  [VisitorSegment.KOMUNITAS]: 'Komunitas / Organisasi',
};

const label = 'text-[11px] font-bold uppercase tracking-wide text-slate-500 block mb-1.5';
const isian = 'w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary bg-white';
const pil = (aktif: boolean) =>
  `rounded-xl border text-xs font-bold transition-colors ${aktif
    ? 'bg-primary text-white border-primary'
    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`;

const Pengatur: React.FC<{
  nama: string; nilai: number; kurang: () => void; tambah: () => void; bisaKurang: boolean; bisaTambah: boolean;
}> = ({ nama, nilai, kurang, tambah, bisaKurang, bisaTambah }) => (
  <div className="flex items-center gap-1.5">
    <span className="text-[11px] font-semibold text-slate-500 w-12">{nama}</span>
    <button type="button" onClick={kurang} disabled={!bisaKurang} aria-label={`Kurangi ${nama}`}
      className="size-8 grid place-items-center rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-50">
      <Minus size={14} />
    </button>
    <span className="w-6 text-center text-sm font-extrabold tabular-nums text-slate-800">{nilai}</span>
    <button type="button" onClick={tambah} disabled={!bisaTambah} aria-label={`Tambah ${nama}`}
      className="size-8 grid place-items-center rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-50">
      <Plus size={14} />
    </button>
  </div>
);

/**
 * Pendataan kunjungan wisatawan.
 *
 * Di kasir formulir ini WAJIB sebelum transaksi bertiket disimpan.
 *   - Jumlah pengunjung tidak diketik: satu Tiket Masuk / Tarif Masuk =
 *     satu orang, tiket anak dikenali dari namanya.
 *   - Provinsi/negara asal dimulai KOSONG dan wajib dipilih kasir.
 *   - Lebih dari satu tiket: bawaannya satu rombongan dari satu asal.
 *     Bila tamunya dari daerah berbeda, kasir menambah asal lain dan
 *     membagi jumlah orangnya dengan tombol −/+. Asal pertama selalu
 *     mendapat sisa tiket, jadi totalnya tidak mungkin meleset. Setiap
 *     asal disimpan sebagai satu catatan dengan faktur yang sama.
 *
 * Tanpa tiket (tombol "Catat Kunjungan" di layar Data Pengunjung),
 * jumlah dewasa dan anak masih diisi petugas.
 *
 * paxAdult + paxChild == paxTotal pada setiap catatan, sesuai syarat
 * firestore.rules.
 */
export const VisitorLogModal: React.FC<Props> = ({
  isOpen, onClose, prefill, recordedById, recordedByName, onSaved,
  wajibSebelumBayar = false, onLanjutBayar, awal,
}) => {
  // Pemanggil memberi `key` yang berbeda tiap keranjang/transaksi sehingga
  // modal ter-mount ulang dengan isian bersih.
  const tiket = paxDariTiket(prefill ?? {});
  const dariTiket = tiket.paxTotal > 0;
  const pertama = awal?.[0];

  const [baris, setBaris] = useState<BarisAsal[]>(() => {
    if (!awal || awal.length === 0) {
      return [{ kunci: generateId(), jenis: VisitorOrigin.NUSANTARA, wilayah: '', dewasa: 0, anak: 0 }];
    }
    // Pembagian lama dipakai lagi hanya bila masih cocok dengan tiket
    // sekarang; kalau tiket berubah, cukup asal pertamanya yang dibawa.
    const lain = awal.slice(1).map((l) => ({ dewasa: l.paxAdult, anak: l.paxChild }));
    const masihCocok = dariTiket
      && awal.reduce((n, l) => n + l.paxTotal, 0) === tiket.paxTotal
      && sisaAsalPertama(tiket, lain) !== null;
    const dipakai = masihCocok ? awal : awal.slice(0, 1);
    return dipakai.map((l) => ({
      kunci: generateId(), jenis: l.originType, wilayah: l.originRegion, dewasa: l.paxAdult, anak: l.paxChild,
    }));
  });
  const [segment, setSegment] = useState<VisitorSegment>(pertama?.segment ?? VisitorSegment.UMUM);
  // Hanya untuk pencatatan tanpa tiket.
  const [paxAdultManual, setPaxAdultManual] = useState<string>('1');
  const [paxChildManual, setPaxChildManual] = useState<string>('0');
  const [groupName, setGroupName] = useState(pertama?.groupName ?? '');
  const [serviceTypes, setServiceTypes] = useState<VisitorServiceType[]>(
    prefill?.serviceTypes && prefill.serviceTypes.length > 0
      ? prefill.serviceTypes
      : [VisitorServiceType.TIKET_MASUK],
  );
  const [bookingChannel, setBookingChannel] = useState<VisitorBookingChannel>(
    prefill?.agentId
      ? VisitorBookingChannel.TRAVEL_AGENT
      : pertama?.bookingChannel ?? VisitorBookingChannel.LANGSUNG,
  );
  const [otaName, setOtaName] = useState(pertama?.otaName ?? '');
  const [isSaving, setIsSaving] = useState(false);
  /**
   * Pesan di DALAM form, bukan alert(). Peramban boleh menolak
   * memunculkan dialog; penolakan validasi yang tak terlihat membuat
   * tombol Simpan tampak tidak melakukan apa-apa.
   */
  const [pesan, setPesan] = useState<string | null>(null);
  const [barisGalat, setBarisGalat] = useState<number | null>(null);

  // ── Jumlah orang per asal ──────────────────────────────────────────
  const lainnya = baris.slice(1).map((b) => ({ dewasa: b.dewasa, anak: b.anak }));
  const manual = {
    dewasa: parseInt(paxAdultManual) || 0,
    anak: parseInt(paxChildManual) || 0,
  };
  const sisa = dariTiket ? sisaAsalPertama(tiket, lainnya) : manual;
  const jumlahPerBaris = baris.map((b, i) => (i === 0 ? sisa ?? { dewasa: 0, anak: 0 } : { dewasa: b.dewasa, anak: b.anak }));
  const paxTotal = dariTiket ? tiket.paxTotal : manual.dewasa + manual.anak;
  const sisaTotal = (sisa?.dewasa ?? 0) + (sisa?.anak ?? 0);

  const ubahBaris = (i: number, ubah: Partial<BarisAsal>) => {
    setPesan(null);
    setBarisGalat(null);
    setBaris((lama) => lama.map((b, j) => (j === i ? { ...b, ...ubah } : b)));
  };

  /** Ubah jumlah asal ke-i (i ≥ 1); ditolak bila asal pertama jadi kosong. */
  const bisaUbah = (i: number, kolom: 'dewasa' | 'anak', delta: number) => {
    const uji = lainnya.map((b, j) => (j === i - 1 ? { ...b, [kolom]: b[kolom] + delta } : b));
    return sisaAsalPertama(tiket, uji) !== null;
  };
  const ubahJumlah = (i: number, kolom: 'dewasa' | 'anak', delta: number) => {
    if (!bisaUbah(i, kolom, delta)) return;
    ubahBaris(i, { [kolom]: baris[i][kolom] + delta });
  };

  const tambahAsal = () => {
    if (!sisa || sisaTotal < 2) return;
    // Satu orang dipindah dari asal pertama; dewasa didahulukan.
    const ambilDewasa = sisa.dewasa >= 1;
    setPesan(null);
    setBaris((lama) => [...lama, {
      kunci: generateId(), jenis: VisitorOrigin.NUSANTARA, wilayah: '',
      dewasa: ambilDewasa ? 1 : 0, anak: ambilDewasa ? 0 : 1,
    }]);
  };
  const hapusAsal = (i: number) => {
    setPesan(null);
    setBarisGalat(null);
    setBaris((lama) => lama.filter((_, j) => j !== i));
  };

  const toggleService = (t: VisitorServiceType) => {
    setPesan(null);
    setServiceTypes(prev => prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t]);
  };

  /** Laporan Data Pengunjung hanya menghitung kunjungan bertiket masuk. */
  const tanpaTiketMasuk = !serviceTypes.some(adalahLayananKunjungan);

  const handleSave = async () => {
    setPesan(null);
    setBarisGalat(null);
    if (paxTotal <= 0 || !sisa) {
      setPesan('Jumlah pengunjung minimal 1 orang.');
      return;
    }
    const asal: string[] = [];
    for (let i = 0; i < baris.length; i++) {
      const hasil = periksaAsal(baris[i].jenis, baris[i].wilayah);
      if ('pesan' in hasil) {
        setPesan(baris.length > 1 ? `Asal ${i + 1}: ${hasil.pesan}` : hasil.pesan);
        setBarisGalat(i);
        return;
      }
      asal.push(hasil.asal);
    }
    if (bookingChannel === VisitorBookingChannel.OTA && !otaName.trim()) {
      setPesan('Sebutkan platform pemesanannya, misalnya Traveloka atau Booking.com.');
      return;
    }
    if (!recordedById) {
      // Aturan Firestore mewajibkan pencatat = pengguna yang masuk.
      setPesan('Data pengguna belum terbaca. Muat ulang halaman, lalu coba lagi.');
      return;
    }

    const orang = jumlahPerBaris.map((j) => j.dewasa + j.anak);
    const pendapatan = prefill?.ticketRevenue !== undefined
      ? bagiPendapatan(
        prefill.ticketRevenue,
        { ...tiket, pendapatanAnak: prefill.ticketRevenueChild },
        jumlahPerBaris,
      )
      : null;
    const sekarang = toCanonicalDate();
    const logs: VisitorLog[] = baris.map((b, i) => ({
      id: generateId(),
      date: sekarang,
      groupName: groupName.trim() || undefined,
      originType: b.jenis,
      originRegion: asal[i],
      segment,
      paxTotal: orang[i],
      paxAdult: jumlahPerBaris[i].dewasa,
      paxChild: jumlahPerBaris[i].anak,
      serviceTypes: serviceTypes.length > 0 ? serviceTypes : undefined,
      bookingChannel,
      otaName: bookingChannel === VisitorBookingChannel.OTA ? otaName.trim() : undefined,
      transactionId: prefill?.transactionId,
      invoiceNumber: prefill?.invoiceNumber,
      ticketRevenue: pendapatan ? pendapatan[i] : undefined,
      agentId: prefill?.agentId,
      agentName: prefill?.agentName,
      recordedById,
      recordedByName,
      createdAt: sekarang,
    }));

    if (wajibSebelumBayar) {
      // Belum disimpan: kasir menyimpannya bersama nomor faktur setelah
      // transaksi berhasil.
      setBaris((lama) => lama.map((b, i) => ({ ...b, wilayah: asal[i] })));
      onLanjutBayar?.(logs);
      return;
    }

    setIsSaving(true);
    try {
      for (const log of logs) await StorageService.saveVisitorLog(log);
      onSaved?.();
      onClose();
    } catch (error: any) {
      console.error('Gagal menyimpan data pengunjung:', error);
      const ditolak = error?.code === 'permission-denied'
        || /insufficient permissions/i.test(String(error?.message ?? ''));
      setPesan(ditolak
        ? 'Ditolak server. Periksa jumlah dewasa dan anak (harus bilangan bulat), lalu coba lagi.'
        : 'Gagal menyimpan: ' + (error?.message || error));
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const judulKecil = wajibSebelumBayar
    ? 'Wajib diisi sebelum pembayaran'
    : prefill?.invoiceNumber ? `Faktur ${prefill.invoiceNumber}` : 'Pencatatan kunjungan wisatawan';
  const banyakAsal = baris.length > 1;

  return createPortal(
    <div className="fixed inset-0 z-[999999] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 md:p-6">
      <div className="bg-white rounded-2xl w-full max-w-lg md:max-w-4xl shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col">

        {/* Kepala */}
        <div className="px-4 md:px-6 py-3 md:py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 bg-primary/10 text-primary rounded-xl shrink-0"><Users size={18} /></div>
            <div className="min-w-0">
              <h3 className="font-bold text-slate-800 text-base leading-tight">Data Pengunjung</h3>
              <p className="text-[11px] text-slate-500 truncate">{judulKecil}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label={wajibSebelumBayar ? 'Kembali ke pembayaran' : 'Tutup'}
            title={wajibSebelumBayar ? 'Kembali ke pembayaran' : 'Tutup'}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/*
          HP: satu kolom — jumlah, asal, lalu detail.
          Laptop: kiri jumlah + detail, kanan asal (bisa memanjang bila
          tamunya dari beberapa daerah).
        */}
        <div className="overflow-y-auto p-4 md:p-6 grid gap-4 md:gap-x-8 md:gap-y-5 md:grid-cols-2 md:grid-rows-[auto_1fr] md:items-start">

          {/* ── Jumlah ── */}
          <div className="space-y-4 md:col-start-1 md:row-start-1">
            {dariTiket ? (
              <div className="rounded-2xl bg-primary/5 border border-primary/15 p-3.5 md:p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className={label + ' !mb-0.5'}>Jumlah pengunjung</p>
                    <p className="text-[11px] text-slate-500">1 tiket = 1 orang · dihitung otomatis</p>
                  </div>
                  <p className="text-3xl font-extrabold text-primary leading-none tabular-nums shrink-0">
                    {tiket.paxTotal}<span className="text-sm font-bold text-primary/70 ml-1">orang</span>
                  </p>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5 text-xs font-semibold">
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700">Dewasa {tiket.paxAdult}</span>
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700">Anak {tiket.paxChild}</span>
                  {serviceTypes.map(t => (
                    <span key={t} className="px-2.5 py-1 rounded-lg bg-primary/10 text-primary">{VISITOR_SERVICE_LABEL[t]}</span>
                  ))}
                </div>
                {prefill?.soldSummary && (
                  <p className="mt-2.5 flex items-start gap-1.5 text-[11px] leading-snug text-slate-500">
                    <Ticket size={13} className="shrink-0 mt-px" />
                    <span>{prefill.soldSummary}</span>
                  </p>
                )}
              </div>
            ) : (
              <>
                <div>
                  <span className={label}>Jenis Layanan</span>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.values(VisitorServiceType).map(t => (
                      <button key={t} onClick={() => toggleService(t)} className={`${pil(serviceTypes.includes(t))} px-3 py-1.5`}>
                        {VISITOR_SERVICE_LABEL[t]}
                      </button>
                    ))}
                  </div>
                  {tanpaTiketMasuk && (
                    <p className="mt-1.5 text-[11px] leading-snug text-amber-800">
                      Pilih Tiket Masuk atau Tarif Masuk — tanpa salah satunya kunjungan ini tidak dihitung di laporan.
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    ['Dewasa', paxAdultManual, setPaxAdultManual],
                    ['Anak', paxChildManual, setPaxChildManual],
                  ] as const).map(([nama, nilai, ubah]) => (
                    <label key={nama} className="block">
                      <span className={label}>{nama}</span>
                      <input
                        type="number" min="0" inputMode="numeric"
                        value={nilai}
                        onChange={e => ubah(e.target.value.replace(/[^0-9]/g, ''))}
                        className={`${isian} text-center font-bold`}
                      />
                    </label>
                  ))}
                  <div>
                    <span className={label}>Total</span>
                    <div className="px-3 py-2.5 bg-primary/10 rounded-xl text-sm font-extrabold text-center text-primary">{paxTotal}</div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* ── Asal ── */}
          <div className="md:col-start-2 md:row-start-1 md:row-span-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className={label}>Asal Pengunjung<span className="text-rose-600"> *</span></span>
              {banyakAsal && (
                <span className="text-[11px] font-semibold text-slate-500">{baris.length} asal · {paxTotal} orang</span>
              )}
            </div>

            <div className="space-y-2.5">
              {baris.map((b, i) => {
                const j = jumlahPerBaris[i];
                return (
                  <div
                    key={b.kunci}
                    className={banyakAsal ? `rounded-xl border p-2.5 space-y-2 ${barisGalat === i ? 'border-rose-300' : 'border-slate-200'}` : 'space-y-2'}
                  >
                    {banyakAsal && (
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-700">
                          Asal {i + 1}
                          <span className="font-semibold text-slate-400"> · {j.dewasa + j.anak} orang</span>
                        </p>
                        {i > 0 && (
                          <button type="button" onClick={() => hapusAsal(i)} aria-label={`Hapus asal ${i + 1}`}
                            className="p-1.5 -m-1 text-slate-400 hover:text-rose-600 rounded-lg">
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-1.5">
                      {[
                        { v: VisitorOrigin.NUSANTARA, l: 'Nusantara', ikon: <MapPin size={13} /> },
                        { v: VisitorOrigin.MANCANEGARA, l: 'Mancanegara', ikon: <Globe size={13} /> },
                      ].map(o => (
                        <button
                          key={o.v}
                          type="button"
                          onClick={() => b.jenis !== o.v && ubahBaris(i, { jenis: o.v, wilayah: '' })}
                          className={`${pil(b.jenis === o.v)} flex items-center justify-center gap-1.5 py-2`}
                        >
                          {o.ikon} {o.l}
                        </button>
                      ))}
                    </div>

                    <PilihWilayah
                      nilai={b.wilayah}
                      onUbah={(v) => ubahBaris(i, { wilayah: v })}
                      pilihan={b.jenis === VisitorOrigin.NUSANTARA ? INDONESIAN_PROVINCES : COMMON_COUNTRIES}
                      hanyaDaftar={b.jenis === VisitorOrigin.NUSANTARA}
                      placeholder={b.jenis === VisitorOrigin.NUSANTARA ? 'Pilih provinsi asal…' : 'Pilih atau ketik negara asal…'}
                      ariaLabel={`${b.jenis === VisitorOrigin.NUSANTARA ? 'Provinsi' : 'Negara'} asal ${i + 1}`}
                      galat={barisGalat === i}
                    />

                    {banyakAsal && (i === 0 ? (
                      <p className="text-[11px] text-slate-500">
                        Dewasa {j.dewasa} · Anak {j.anak} <span className="text-slate-400">— sisa tiket, otomatis</span>
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                        <Pengatur nama="Dewasa" nilai={b.dewasa}
                          kurang={() => ubahJumlah(i, 'dewasa', -1)} tambah={() => ubahJumlah(i, 'dewasa', 1)}
                          bisaKurang={bisaUbah(i, 'dewasa', -1)} bisaTambah={bisaUbah(i, 'dewasa', 1)} />
                        {tiket.paxChild > 0 && (
                          <Pengatur nama="Anak" nilai={b.anak}
                            kurang={() => ubahJumlah(i, 'anak', -1)} tambah={() => ubahJumlah(i, 'anak', 1)}
                            bisaKurang={bisaUbah(i, 'anak', -1)} bisaTambah={bisaUbah(i, 'anak', 1)} />
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>

            {dariTiket && tiket.paxTotal > 1 && (
              sisaTotal >= 2 ? (
                <button type="button" onClick={tambahAsal}
                  className="mt-2.5 w-full flex items-center justify-center gap-1.5 py-2 rounded-xl border border-dashed border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-50 hover:border-slate-400">
                  <Plus size={14} /> Tambah asal lain
                  {!banyakAsal && <span className="font-medium text-slate-400">— bila tamu dari daerah berbeda</span>}
                </button>
              ) : (
                <p className="mt-2 text-[11px] text-slate-400 text-center">Setiap asal minimal 1 orang — semua tiket sudah terbagi.</p>
              )
            )}
          </div>

          {/* ── Detail kunjungan ── */}
          <div className="space-y-4 md:col-start-1 md:row-start-2">
            <div>
              <span className={label}>Kanal Pemesanan</span>
              <div className="grid grid-cols-3 gap-1.5">
                {Object.values(VisitorBookingChannel).map(c => (
                  <button key={c} onClick={() => setBookingChannel(c)} className={`${pil(bookingChannel === c)} py-2 px-1 leading-tight text-[11px]`}>
                    {VISITOR_CHANNEL_LABEL[c]}
                  </button>
                ))}
              </div>
              {bookingChannel === VisitorBookingChannel.OTA && (
                <>
                  <input
                    list="visitor-ota-options"
                    value={otaName}
                    onChange={e => setOtaName(e.target.value)}
                    placeholder="Platform pemesanan, cth: Traveloka"
                    aria-label="Platform pemesanan"
                    className={`${isian} mt-2`}
                  />
                  <datalist id="visitor-ota-options">
                    {COMMON_OTA_PLATFORMS.map(o => <option key={o} value={o} />)}
                  </datalist>
                </>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className={label}>Segmen</span>
                <select
                  value={segment}
                  onChange={e => setSegment(e.target.value as VisitorSegment)}
                  className={`${isian} font-medium`}
                >
                  {Object.entries(SEGMENT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label className="block">
                <span className={label}>
                  Rombongan <span className="normal-case font-normal tracking-normal text-slate-400">(opsional)</span>
                </span>
                <input
                  value={groupName}
                  onChange={e => setGroupName(e.target.value)}
                  placeholder="Cth: SMA Negeri 1 Sorong"
                  className={isian}
                />
              </label>
            </div>
          </div>
        </div>

        {/* Kaki */}
        <div className="px-4 md:px-6 py-3 md:py-4 border-t border-slate-100 flex flex-col gap-2 md:flex-row md:items-center md:justify-end md:gap-3">
          {pesan && (
            <p role="status" className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 md:flex-1 md:min-w-0">
              {pesan}
            </p>
          )}
          <button
            onClick={handleSave}
            disabled={isSaving || paxTotal <= 0}
            className={`md:order-2 w-full md:w-auto md:min-w-[240px] md:shrink-0 whitespace-nowrap flex items-center justify-center gap-2 py-3 md:py-2.5 px-5 rounded-xl font-bold text-sm shadow-sm transition-colors ${
              isSaving || paxTotal <= 0
                ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                : 'bg-primary text-white hover:bg-primary/90'}`}
          >
            {isSaving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
            {isSaving
              ? 'Menyimpan...'
              : wajibSebelumBayar ? `Lanjut Bayar · ${paxTotal} Pengunjung` : `Simpan ${paxTotal} Pengunjung`}
          </button>
          {wajibSebelumBayar ? (
            <button onClick={onClose} className="md:order-1 md:ml-auto md:shrink-0 whitespace-nowrap w-full md:w-auto text-slate-500 text-xs font-semibold hover:text-slate-700 py-1 md:px-3">
              Kembali ke pembayaran
            </button>
          ) : (
            <button onClick={onClose} className="md:order-1 md:ml-auto md:shrink-0 whitespace-nowrap w-full md:w-auto text-slate-400 text-xs hover:text-slate-600 py-1 md:px-3">
              {dariTiket ? 'Lewati pencatatan' : 'Batal'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
