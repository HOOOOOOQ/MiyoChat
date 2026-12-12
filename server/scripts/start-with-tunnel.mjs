#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Menjalankan MiyoChat + Cloudflare Tunnel sekaligus, dari dalam container.
//
// Kenapa begini: server Pterodactyl hanya memberi IP:port mentah, sementara
// APK release menolak http:// dan ws://. Cloudflare Tunnel memberi HTTPS
// tanpa membuka port dan tanpa VPS tambahan — cukup satu proses cloudflared
// di samping aplikasi.
//
// Dua mode:
//   1. TOKEN (disarankan)  - tunnel dikelola dari dashboard Cloudflare.
//      Set variable CLOUDFLARE_TUNNEL_TOKEN, lalu hostname publik diatur di
//      Zero Trust -> Networks -> Tunnels -> Public Hostname.
//   2. KREDENSIAL          - tanpa dashboard. Butuh CLOUDFLARE_TUNNEL_ID,
//      CLOUDFLARE_TUNNEL_CREDENTIALS (base64 JSON) dan CLOUDFLARE_HOSTNAME.
//      Skrip ini menulis config.yml sendiri.
//
// Prinsip keamanan:
//   * token/kredensial HANYA lewat environment cloudflared, tidak pernah
//     ditulis ke disk, tidak pernah dicetak, dan disamarkan di log.
//   * tunnel bersifat OPSIONAL: bila cloudflared tidak bisa dijalankan,
//     server tetap menyala (hanya tanpa HTTPS) dan alasannya dicetak jelas.
// ---------------------------------------------------------------------------
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';

// WAJIB: skrip ini dijalankan sebagai proses terpisah (`node scripts/...`),
// jadi TIDAK mewarisi pembacaan .env yang dilakukan src/config.js. Tanpa baris
// ini seluruh variabel CLOUDFLARE_* terbaca kosong meski .env di server sudah
// berisi, dan tunnel tidak pernah dinyalakan.
import 'dotenv/config';

const ROOT = process.cwd();
const BIN = path.join(ROOT, 'bin', 'cloudflared');
const BIN_URL =
  'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64';

const log = (msg) => console.log(`[tunnel] ${msg}`);
const warn = (msg) => console.warn(`[tunnel] ${msg}`);

const TOKEN = (process.env.CLOUDFLARE_TUNNEL_TOKEN || '').trim();
const TUNNEL_ID = (process.env.CLOUDFLARE_TUNNEL_ID || '').trim();
const CREDENTIALS = (process.env.CLOUDFLARE_TUNNEL_CREDENTIALS || '').trim();
const HOSTNAME = (process.env.CLOUDFLARE_HOSTNAME || '').trim();

const enabled = Boolean(TOKEN || (TUNNEL_ID && CREDENTIALS && HOSTNAME));

// ---------------------------------------------------------------------------
// Versi cloudflared bisa dicetak aman (bukan rahasia).
// ---------------------------------------------------------------------------
function binVersion() {
  try {
    return execFileSync(BIN, ['--version'], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

/**
 * Unduh cloudflared bila belum ada. Mengembalikan path, atau null bila gagal.
 * Kegagalan TIDAK fatal: tanpa tunnel, server tetap harus menyala.
 */
function ensureBinary() {
  if (fs.existsSync(BIN)) {
    const version = binVersion();
    if (version) {
      log(`cloudflared sudah ada (${version})`);
      return BIN;
    }
    warn('binari cloudflared ada tetapi tidak bisa dijalankan — mengunduh ulang');
  }
  fs.mkdirSync(path.dirname(BIN), { recursive: true });
  log('mengunduh cloudflared (sekali saja, ±40 MB)');
  try {
    execFileSync('curl', ['-fsSL', '--retry', '3', '--max-time', '300', '-o', BIN, BIN_URL], {
      stdio: 'inherit'
    });
    fs.chmodSync(BIN, 0o755);
  } catch {
    warn('gagal mengunduh cloudflared (jaringan/ruang disk?). Tunnel dilewati.');
    return null;
  }
  const version = binVersion();
  if (!version) {
    warn('cloudflared terunduh tetapi tidak bisa dijalankan. Tunnel dilewati.');
    return null;
  }
  log(`cloudflared siap (${version})`);
  return BIN;
}

/** Argumen cloudflared sesuai mode. Tidak pernah memuat nilai rahasia di argv
 *  untuk mode token: token diberikan lewat environment TUNNEL_TOKEN, sehingga
 *  tidak terlihat di daftar proses. */
function tunnelArgs() {
  const localPort = process.env.PORT || process.env.SERVER_PORT || '7833';
  if (TOKEN) {
    return ['tunnel', '--no-autoupdate', 'run'];
  }
  // Mode kredensial: tulis config.yml (berisi TunnelID, bukan secret) dan
  // berkas kredensial JSON sendiri.
  const configPath = path.join(ROOT, 'cloudflared-config.yml');
  const credsPath = path.join(ROOT, '.cloudflared-credentials.json');

  // Validasi isi kredensial SEBELUM ditulis. Tanpa ini, base64 yang salah
  // copy-paste menghasilkan cloudflared yang mati dengan pesan samar jauh
  // kemudian ("failed to parse credentials"), padahal penyebabnya sepele.
  let credsJson;
  try {
    credsJson = JSON.parse(Buffer.from(CREDENTIALS, 'base64').toString('utf8'));
  } catch {
    throw new Error(
      'CLOUDFLARE_TUNNEL_CREDENTIALS bukan base64 dari JSON yang valid. ' +
        'Ambil ISI berkas <uuid>.json dari folder .cloudflared, lalu ' +
        'jadikan base64 satu baris: base64 -w0 <uuid>.json'
    );
  }
  for (const field of ['AccountTag', 'TunnelID', 'TunnelSecret']) {
    if (!credsJson[field]) {
      throw new Error(
        `Kredensial tunnel tidak memuat "${field}". Pastikan yang di-base64 ` +
          'adalah berkas <uuid>.json (bukan cert.pem atau config.yml).'
      );
    }
  }
  if (credsJson.TunnelID !== TUNNEL_ID) {
    throw new Error(
      `CLOUDFLARE_TUNNEL_ID (${TUNNEL_ID}) tidak sama dengan TunnelID di ` +
        `kredensial (${credsJson.TunnelID}). Keduanya harus dari tunnel yang sama.`
    );
  }
  fs.writeFileSync(credsPath, JSON.stringify(credsJson), { mode: 0o600 });
  fs.writeFileSync(
    configPath,
    [
      `tunnel: ${TUNNEL_ID}`,
      `credentials-file: ${credsPath}`,
      'ingress:',
      `  - hostname: ${HOSTNAME}`,
      // Port harus DIRAKIT, bukan literal: kutip tunggal tidak
      // menginterpolasi ${PORT}, sehingga config berisi teks "${PORT}" dan
      // cloudflared gagal meneruskan.
      `    service: http://127.0.0.1:${localPort}`,
      '  - service: http_status:404',
      ''
    ].join('\n'),
    { mode: 0o600 }
  );
  return ['tunnel', '--no-autoupdate', '--config', configPath, 'run'];
}

function startTunnel() {
  if (!enabled) {
    log('dinonaktifkan (CLOUDFLARE_TUNNEL_TOKEN / kredensial belum diisi) — server jalan tanpa HTTPS');
    return;
  }
  // Siapkan konfigurasi SEBELUM mengunduh. Bila unduhan gagal, config yang
  // sudah ditulis tetap bisa diperiksa manusia, dan urutan ini membuat
  // kesalahan konfigurasi terlihat sebagai pesan yang jelas.
  //
  // Kesalahan konfigurasi TIDAK boleh mematikan server: pengguna tetap bisa
  // memakai aplikasi lewat http://IP:port selama memperbaiki secret-nya.
  let args;
  try {
    args = tunnelArgs();
  } catch (error) {
    warn(`konfigurasi tunnel bermasalah: ${error.message}`);
    warn('server tetap dijalankan tanpa HTTPS');
    return;
  }
  const bin = ensureBinary();
  if (!bin) return;

  const mode = TOKEN ? 'token (dashboard)' : `kredensial (${HOSTNAME})`;
  log(`menjalankan tunnel mode ${mode}`);

  const env = { ...process.env };
  if (TOKEN) env.TUNNEL_TOKEN = TOKEN;
  // Port lokal yang diteruskan ke aplikasi.
  env.TUNNEL_ORIGIN_PORT = String(process.env.PORT || process.env.SERVER_PORT || 7833);

  const child = spawn(bin, args, { env, stdio: 'inherit' });
  child.on('error', (error) => warn(`tunnel gagal start: ${error.message} — server tetap jalan`));
  child.on('exit', (code, signal) => {
    if (code === 0 || signal === 'SIGTERM') {
      log('tunnel berhenti');
    } else {
      warn(`tunnel berhenti dengan kode ${code} — server tetap jalan tanpa HTTPS`);
    }
  });
  // Teruskan sinyal berhenti agar cloudflared tidak tertinggal sebagai zombie.
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => child.kill(sig));
  }
}

startTunnel();

// Aplikasi dijalankan sebagai proses anak agar output-nya tetap terlihat di
// console panel dan exit code-nya bisa diteruskan.
const app = spawn(process.execPath, ['src/server.js'], { stdio: 'inherit' });
app.on('exit', (code) => process.exit(code === null ? 1 : code));
