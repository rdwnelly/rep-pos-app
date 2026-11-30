/**
 * Penggabungan data untuk layar riwayat yang dimuat per rentang tanggal.
 *
 * Memotong unduhan ke rentang tanggal mudah; yang sulit adalah tidak ikut
 * memotong hal-hal yang memang melintasi rentang:
 *
 *   - piutang dan utang yang belum lunas — dari bulan mana pun, harus
 *     tetap tampil di tab Piutang/Utang;
 *   - dokumen yang DIRUJUK silang — baris arus kas yang menunjuk faktur
 *     lama, retur yang menunjuk transaksi asalnya;
 *   - seluruh retur — dipakai untuk menghitung berapa yang sudah pernah
 *     diretur. Tanpa itu, retur kedua atas transaksi lama bisa melebihi
 *     jumlah yang dijual: stok bertambah dan uang dikembalikan dua kali.
 *
 * Kedua fungsi di sini murni, supaya bisa diuji tanpa Firestore.
 * Lihat tests/rentang-data.ts.
 */

interface BerId {
  id: string;
}

/**
 * Gabungkan beberapa daftar, buang duplikat menurut id.
 * Kemunculan PERTAMA yang dipakai — panggil dengan daftar yang paling
 * mutakhir lebih dulu.
 */
export const gabungUnik = <T extends BerId>(...daftar: (T[] | undefined | null)[]): T[] => {
  const peta = new Map<string, T>();
  daftar.forEach((d) =>
    (d ?? []).forEach((x) => {
      if (x?.id && !peta.has(x.id)) peta.set(x.id, x);
    }),
  );
  return [...peta.values()];
};

interface TransaksiRujuk extends BerId {
  originalTransactionId?: string;
}
interface PembelianRujuk extends BerId {
  originalPurchaseId?: string;
}
interface KasRujuk {
  referenceId?: string;
}

/**
 * Id yang dirujuk tapi belum termuat.
 *
 * `referenceId` pada arus kas bisa menunjuk transaksi ATAU pembelian,
 * dan dari dokumennya sendiri tidak selalu bisa dibedakan yang mana.
 * Karena itu id-nya dicari di kedua koleksi; yang tidak ada di salah
 * satunya cukup tidak menghasilkan apa-apa.
 *
 * `sudahDicoba` mencegah id yang memang tidak ada (dokumennya sudah
 * dihapus) dicari berulang kali.
 */
export const rujukanHilang = (
  transaksi: TransaksiRujuk[],
  pembelian: PembelianRujuk[],
  kas: KasRujuk[],
  sudahDicoba: ReadonlySet<string> = new Set(),
): { idTransaksi: string[]; idPembelian: string[] } => {
  const adaTx = new Set(transaksi.map((t) => t.id));
  const adaPur = new Set(pembelian.map((p) => p.id));
  const butuhTx = new Set<string>();
  const butuhPur = new Set<string>();

  const perlu = (id: string | undefined): id is string =>
    !!id && !sudahDicoba.has(id);

  transaksi.forEach((t) => {
    const id = t.originalTransactionId;
    if (perlu(id) && !adaTx.has(id)) butuhTx.add(id);
  });
  pembelian.forEach((p) => {
    const id = p.originalPurchaseId;
    if (perlu(id) && !adaPur.has(id)) butuhPur.add(id);
  });
  kas.forEach((c) => {
    const id = c.referenceId;
    if (!perlu(id) || adaTx.has(id) || adaPur.has(id)) return;
    butuhTx.add(id);
    butuhPur.add(id);
  });

  return { idTransaksi: [...butuhTx], idPembelian: [...butuhPur] };
};
