/**
 * Penjaga rahasia: tidak boleh ada kunci/kata sandi di berkas yang dilacak git.
 *
 * Cara menjalankan:  npm run test:rahasia
 *
 * Repositori ini PUBLIK. Pada Juni 2026 berkas .env.local berisi kunci
 * Gemini API asli sempat ter-commit dan baru terhapus Oktober — selama
 * itu siapa pun bisa membacanya, dan riwayat git menyimpannya selamanya.
 * Tes ini menolak pola kunci yang dikenal dan berkas rahasia yang terlacak.
 *
 * Pengecualian sengaja: konfigurasi Firebase web (NEXT_PUBLIC_FIREBASE_*)
 * memang publik, tapi tetap DIBACA dari .env — bukan ditulis di kode —
 * supaya mudah diganti. Karena itu kunci "AIza…" pun ikut ditolak di sini.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

let gagal = 0;
let lolos = 0;
const cek = (nama: string, hasil: unknown, harapan: unknown) => {
  const ok = JSON.stringify(hasil) === JSON.stringify(harapan);
  if (ok) lolos++; else gagal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nama}${ok ? '' : `\n      dapat:   ${JSON.stringify(hasil)}\n      harapan: ${JSON.stringify(harapan)}`}`);
};

const terlacak = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);

console.log('\nBerkas rahasia tidak dilacak git\n');
const namaTerlarang = [
  /(^|\/)\.env(\..+)?$/,            // .env, .env.local, .env.production, …
  /serviceAccount.*\.json$/i,
  /-adminsdk-.*\.json$/i,
  /firebase-adminsdk.*\.json$/i,
  /\.(pem|p12|pfx|key)$/i,
  /(^|\/)id_(rsa|ed25519)$/,
  /(^|\/)\.claude\/settings\.local\.json$/,
];
const pengecualianNama = [/(^|\/)\.env(\.local)?\.example$/];
cek('tidak ada .env / service account / kunci privat yang terlacak',
  terlacak.filter((f) => namaTerlarang.some((r) => r.test(f)) && !pengecualianNama.some((r) => r.test(f))), []);

console.log('\nTidak ada pola kunci di isi berkas\n');
const pola: Array<[string, RegExp]> = [
  ['kunci Google API (AIza…)', /AIza[0-9A-Za-z_-]{35}/],
  ['kunci privat PEM', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['service account "private_key"', /"private_key"\s*:\s*"-----BEGIN/],
  ['kunci rahasia Stripe', /\bsk_live_[0-9A-Za-z]{16,}/],
  ['kunci AWS', /\bAKIA[0-9A-Z]{16}\b/],
  ['token GitHub', /\b(ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{36}\b|\bgithub_pat_[0-9A-Za-z_]{40,}/],
  ['token Slack', /\bxox[baprs]-[0-9A-Za-z-]{10,}/],
  ['kunci OpenAI/Anthropic', /\bsk-(proj-|ant-)?[0-9A-Za-z_-]{32,}/],
];
const lewati = /\.(png|jpe?g|gif|webp|ico|pdf|woff2?|ttf|otf|mp3|mp4|zip)$|(^|\/)package-lock\.json$/i;
const temuan: string[] = [];
for (const f of terlacak) {
  if (lewati.test(f) || f === 'tests/guard-rahasia.ts') continue;
  let isi: string;
  try { isi = readFileSync(f, 'utf8'); } catch { continue; }
  for (const [nama, r] of pola) if (r.test(isi)) temuan.push(`${f}: ${nama}`);
}
cek('tidak ada kunci/token di berkas terlacak', temuan, []);

console.log('\n.gitignore tetap menutup berkas rahasia\n');
const gitignore = readFileSync('.gitignore', 'utf8');
cek('.gitignore memuat .env, .env.*, service account',
  ['.env', '.env.*', '*serviceAccount*.json', '*-adminsdk-*.json'].filter((p) => !gitignore.split('\n').map((l) => l.trim()).includes(p)), []);

console.log(gagal ? `\n${gagal} uji GAGAL, ${lolos} lolos.\n` : `\nSemua ${lolos} uji lolos.\n`);
process.exit(gagal ? 1 : 0);
