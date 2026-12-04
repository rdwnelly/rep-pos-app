import { useSyncExternalStore } from 'react';

/**
 * `true` bila lebar layar ≥ `minPx` (bawaan 1024px = `lg` Tailwind).
 *
 * Dipakai bila HP dan laptop butuh **struktur** berbeda, bukan sekadar
 * kelas `hidden md:block` — misalnya panel samping di laptop yang di HP
 * menjadi lembar bawah (bottom sheet). Merender dua-duanya lalu
 * menyembunyikan satu dengan CSS akan menggandakan `id` kolom isian.
 *
 * Di server (SSR) selalu `false`.
 */
export function useLayarLebar(minPx = 1024): boolean {
  const query = `(min-width: ${minPx}px)`;
  return useSyncExternalStore(
    (ubah) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', ubah);
      return () => mql.removeEventListener('change', ubah);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
