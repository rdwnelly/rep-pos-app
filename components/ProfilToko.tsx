import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Image as ImageIcon, Loader2, Save, Store } from 'lucide-react';
import type { StoreSettings, Transaction } from '../types';
import { formatDate, formatIDR } from '../utils';
import { generatePrintInvoice, PESAN_PENUTUP_BAWAAN, SLOGAN_BAWAAN } from '../utils/printHelpers';
import { lebarBarisStruk, nomorWhatsApp, normalisasiAkun, type HasilPeriksa } from '../utils/profilToko';

/*
 * Tab "Profil Toko" di Pengaturan.
 *
 * Profil toko terutama dibaca di STRUK, jadi setiap isian yang tercetak
 * punya sakelar "Tampil di struk" tepat di sebelahnya (dulu sakelarnya
 * terpisah di tab Pengaturan Cetak), dan ada pratinjau struk langsung
 * yang memakai pembuat struk yang sama dengan Kasir.
 */

export type StatusSimpan = { jenis: 'ok' | 'galat'; teks: string } | null;

type KunciTampil = 'showLogo' | 'showJargon' | 'showAddress' | 'showPhone' | 'showInstagram' | 'showTiktok' | 'showBank';

/**
 * Cara struk membaca sakelar tidak seragam: rekening hanya tampil bila
 * bernilai true, sisanya tampil kecuali bernilai false
 * (lihat utils/printHelpers.ts dan utils/escposEncoder.ts). Sakelar di
 * sini mengikuti cara baca itu supaya yang terlihat = yang tercetak.
 */
const aktif = (s: StoreSettings, k: KunciTampil) =>
  k === 'showBank' ? !!s[k] : s[k] !== false;

const CONTOH_TX = {
  id: 'contoh', invoiceNumber: 'INV-CONTOH-0001', date: '2026-12-04 10:30:00',
  type: 'SALE', paymentMethod: 'CASH', paymentStatus: 'LUNAS',
  items: [
    { id: 'a', name: 'Kopi Papua Arabika', sku: 'KOPI-01', qty: 2, price: 25000, finalPrice: 25000, categoryId: 'c', categoryName: 'Cafe', stock: 0, hpp: 0 },
    { id: 'b', name: 'Tiket Masuk', sku: 'TIKET', qty: 1, price: 20000, finalPrice: 20000, categoryId: 'c', categoryName: 'Tiket', stock: 0, hpp: 0 },
  ],
  subtotal: 70000, discountAmount: 0, totalAmount: 70000, amountPaid: 100000, change: 30000,
  cashierName: 'Kasir', customerName: 'Pelanggan Umum',
} as unknown as Transaction;

interface Props {
  settings: StoreSettings;
  ubah: (patch: Partial<StoreSettings>) => void;
  temuan: HasilPeriksa;
  berubah: boolean;
  sedangSimpan: boolean;
  status: StatusSimpan;
  onSimpan: () => void;
  onKeTab: (tab: 'payments' | 'print') => void;
}

const kelasInput = (salah?: boolean) =>
  `w-full border p-2 rounded-lg text-sm outline-none focus:ring-2 ${salah ? 'border-rose-400 focus:ring-rose-200' : 'border-slate-300 focus:ring-primary/40'}`;

const Sakelar: React.FC<{ id: string; nyala: boolean; onUbah: (v: boolean) => void }> = ({ id, nyala, onUbah }) => (
  <label htmlFor={id} className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 cursor-pointer select-none">
    <input id={id} type="checkbox" className="w-3.5 h-3.5 rounded text-primary" checked={nyala} onChange={(e) => onUbah(e.target.checked)} />
    Tampil di struk
  </label>
);

const Pesan: React.FC<{ daftar?: { jenis: 'galat' | 'peringatan'; pesan: string }[] }> = ({ daftar }) =>
  daftar?.length ? (
    <ul className="mt-1 space-y-0.5">
      {daftar.map((t) => (
        <li key={t.pesan} className={`flex items-start gap-1 text-[11px] ${t.jenis === 'galat' ? 'text-rose-700' : 'text-amber-700'}`}>
          <AlertTriangle size={11} className="shrink-0 mt-0.5" /> {t.pesan}
        </li>
      ))}
    </ul>
  ) : null;

export const ProfilToko: React.FC<Props> = ({ settings: s, ubah, temuan, berubah, sedangSimpan, status, onSimpan, onKeTab }) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [tinggiPratinjau, setTinggiPratinjau] = useState(520);

  const lebar = lebarBarisStruk(s.printerType);
  const wa = nomorWhatsApp(s.phone);
  const htmlPratinjau = generatePrintInvoice(CONTOH_TX, s, formatIDR, formatDate);
  const lebarKertasPx = s.printerType === 'A4' ? 794 : s.printerType === '80mm' ? 302 : 230;
  const skala = Math.min(1.25, 300 / lebarKertasPx);

  const kolom = (
    id: string, label: string, kunci: keyof StoreSettings, opsi: {
      tampil?: KunciTampil; placeholder?: string; baris?: number; bantuan?: React.ReactNode; onBlur?: () => void; hitung?: boolean;
    } = {},
  ) => {
    const nilai = (s[kunci] as string | undefined) || '';
    const salah = temuan[kunci]?.some((t) => t.jenis === 'galat');
    const props = {
      id, value: nilai, placeholder: opsi.placeholder, className: kelasInput(salah), 'aria-invalid': salah || undefined,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => ubah({ [kunci]: e.target.value } as Partial<StoreSettings>),
      onBlur: opsi.onBlur,
    };
    return (
      <div>
        <div className="flex items-end justify-between gap-2 mb-1">
          <label htmlFor={id} className="text-sm font-medium text-slate-700">{label}</label>
          {opsi.tampil && <Sakelar id={`${id}-tampil`} nyala={aktif(s, opsi.tampil)} onUbah={(v) => ubah({ [opsi.tampil!]: v } as Partial<StoreSettings>)} />}
        </div>
        {opsi.baris ? <textarea rows={opsi.baris} {...props} /> : <input type="text" {...props} />}
        <div className="flex justify-between gap-2">
          <div className="min-w-0">
            {opsi.bantuan && <p className="text-[11px] text-slate-400 mt-1">{opsi.bantuan}</p>}
            <Pesan daftar={temuan[kunci]} />
          </div>
          {opsi.hitung && nilai && (
            <span className={`text-[10px] mt-1 shrink-0 tabular-nums ${Math.max(...nilai.split('\n').map((b) => b.length)) > lebar ? 'text-amber-600' : 'text-slate-400'}`}>
              {Math.max(...nilai.split('\n').map((b) => b.length))}/{lebar}
            </span>
          )}
        </div>
      </div>
    );
  };

  const bagian = (judul: string, keterangan: string, isi: React.ReactNode) => (
    <section className="space-y-4">
      <div>
        <h3 className="text-sm font-bold text-slate-800">{judul}</h3>
        <p className="text-xs text-slate-500">{keterangan}</p>
      </div>
      {isi}
    </section>
  );

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-3 md:gap-6 animate-fade-in">
      <div className="bg-white p-4 md:p-6 rounded-2xl shadow-sm border border-slate-200 space-y-7">
        <div className="flex items-center gap-3">
          <div className="bg-primary/10 p-3 rounded-full"><Store size={28} className="text-primary" /></div>
          <div>
            <h2 className="font-bold text-slate-800">Profil Toko</h2>
            <p className="text-xs text-slate-500">Identitas yang tampil di struk, nota, dan laporan.</p>
          </div>
        </div>

        {bagian('Identitas', 'Nama, logo, dan slogan toko.', (
          <div className="space-y-4">
            {kolom('storeName', 'Nama toko *', 'name', { placeholder: 'Contoh: Yaswar Cafe & Toko Souvenir', hitung: true, bantuan: `Muat ${lebar} karakter per baris di printer ${s.printerType === '80mm' ? '80' : '58'} mm.` })}
            {kolom('storeJargon', 'Slogan', 'jargon', { tampil: 'showJargon', placeholder: SLOGAN_BAWAAN, hitung: true, bantuan: 'Dicetak di bagian bawah struk. Kosongkan untuk memakai slogan bawaan.' })}
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center gap-3 min-w-0">
                <img src="/logo-rep.png" alt="" className="h-9 w-auto shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-700 flex items-center gap-1.5"><ImageIcon size={14} /> Logo Rumah Etnik Papua</p>
                  <p className="text-[11px] text-slate-400">Tampil di struk yang dicetak lewat browser.</p>
                </div>
              </div>
              <Sakelar id="showLogo" nyala={aktif(s, 'showLogo')} onUbah={(v) => ubah({ showLogo: v })} />
            </div>
          </div>
        ))}

        {bagian('Alamat & Kontak', 'Supaya pelanggan bisa menemukan dan menghubungi toko.', (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              {kolom('storeAddress', 'Alamat lengkap', 'address', { tampil: 'showAddress', baris: 2, hitung: true, bantuan: 'Tekan Enter untuk memecah alamat panjang menjadi beberapa baris struk.' })}
            </div>
            {kolom('storePhone', 'Telepon / WhatsApp', 'phone', {
              tampil: 'showPhone', placeholder: '0812 3456 7890',
              bantuan: wa ? (
                <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-emerald-700 hover:underline">
                  Coba buka di WhatsApp <ExternalLink size={11} />
                </a>
              ) : undefined,
            })}
            <div />
            {kolom('storeInstagram', 'Instagram', 'instagram', {
              tampil: 'showInstagram', placeholder: '@rumah_etnik_papua',
              onBlur: () => ubah({ instagram: normalisasiAkun(s.instagram) }),
              bantuan: 'Boleh tempel tautan profil — otomatis diubah jadi @nama.',
            })}
            {kolom('storeTiktok', 'TikTok', 'tiktok', {
              tampil: 'showTiktok', placeholder: '@rumahetnikpapua',
              onBlur: () => ubah({ tiktok: normalisasiAkun(s.tiktok) }),
            })}
          </div>
        ))}

        {bagian('Isi Struk', 'Informasi tambahan di bagian bawah struk.', (
          <div className="space-y-4">
            {kolom('storeBankInfo', 'Info rekening di struk', 'bankAccount', {
              tampil: 'showBank', baris: 3, placeholder: 'BRI 1234 5678 9012 a.n. Yayasan Rumah Etnik Papua', hitung: true,
              bantuan: (
                <>Teks bebas untuk pelanggan. Rekening yang dipakai saat menerima transfer/QRIS diatur di{' '}
                  <button type="button" onClick={() => onKeTab('payments')} className="text-primary font-semibold hover:underline">Bank &amp; E-Wallet</button>.
                </>
              ),
            })}
            {kolom('storeFooter', 'Pesan penutup', 'footerMessage', { placeholder: PESAN_PENUTUP_BAWAAN, hitung: true, bantuan: 'Kosongkan untuk memakai kalimat bawaan.' })}
          </div>
        ))}

        {bagian('Catatan Internal', 'Hanya terlihat di halaman ini, tidak pernah tercetak.', (
          <textarea
            id="storeNotes" rows={3} className={kelasInput()}
            value={s.notes || ''} onChange={(e) => ubah({ notes: e.target.value })}
            placeholder="Mis. nomor izin usaha, kontak teknisi printer, jadwal servis…"
          />
        ))}

        <div className="sticky bottom-0 -mx-4 md:-mx-6 -mb-4 md:-mb-6 px-4 md:px-6 py-3 bg-white/95 backdrop-blur border-t border-slate-200 rounded-b-2xl flex flex-wrap items-center justify-end gap-3">
          <div role="status" className="mr-auto text-xs">
            {status ? (
              <span className={`inline-flex items-center gap-1.5 font-semibold ${status.jenis === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>
                {status.jenis === 'ok' ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />} {status.teks}
              </span>
            ) : berubah ? (
              <span className="text-amber-700 font-semibold">Ada perubahan yang belum disimpan.</span>
            ) : (
              <span className="text-slate-400">Semua perubahan sudah tersimpan.</span>
            )}
          </div>
          <button
            onClick={onSimpan} disabled={!berubah || sedangSimpan}
            className="bg-primary text-white px-5 py-2.5 rounded-lg font-bold hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 text-sm"
          >
            {sedangSimpan ? <Loader2 size={17} className="animate-spin" /> : <Save size={17} />} Simpan Profil
          </button>
        </div>
      </div>

      <aside className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 xl:sticky xl:top-4 self-start">
        <div className="flex items-baseline justify-between mb-1">
          <h3 className="text-sm font-bold text-slate-800">Pratinjau Struk</h3>
          <button type="button" onClick={() => onKeTab('print')} className="text-[11px] text-primary font-semibold hover:underline">
            Kertas {s.printerType === 'A4' ? 'A4' : s.printerType || '58mm'}
          </button>
        </div>
        <p className="text-[11px] text-slate-400 mb-3">Contoh transaksi. Berubah langsung saat Anda mengetik.</p>
        <div className="rounded-xl bg-slate-100 p-3 flex justify-center overflow-hidden">
          <div style={{ width: lebarKertasPx * skala, height: tinggiPratinjau * skala }}>
            <iframe
              ref={iframeRef}
              title="Pratinjau struk"
              srcDoc={htmlPratinjau}
              // Tanpa allow-scripts: perintah cetak otomatis di dalam HTML
              // struk tidak berjalan. allow-same-origin hanya agar tinggi
              // isinya bisa dibaca untuk menyesuaikan bingkai.
              sandbox="allow-same-origin"
              onLoad={() => {
                const h = iframeRef.current?.contentDocument?.documentElement.scrollHeight;
                if (h) setTinggiPratinjau(h);
              }}
              style={{ width: lebarKertasPx, height: tinggiPratinjau, border: 0, background: '#fff', transform: `scale(${skala})`, transformOrigin: '0 0' }}
            />
          </div>
        </div>
      </aside>
    </div>
  );
};
