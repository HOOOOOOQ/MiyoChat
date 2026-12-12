#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Deploy server MiyoChat ke Pterodactyl lewat **Client API** (bukan
// Application API — key user tidak bisa membuat server, tapi bisa mengelola
// server yang sudah ada).
//
// Catatan API (penting, hasil percobaan langsung di panel sungguhan):
//   * files/upload?directory=/  → menjawab 2xx tetapi berkas TIDAK muncul di
//     root (run 48750272590). Tidak dipakai untuk kode.
//   * files/write?file=/x       → POST teks biasa, menulis isi persis. INI
//     yang dipakai: satu berkas base64 berisi seluruh paket.
//   * files/decompress          → 500 DaemonConnectionException di hosting ini.
//   * Perintah shell            → TIDAK ADA di Client API. Karena itu ekstraksi
//     + `scripts/prestart.mjs` dikirim sebagai berkas mandiri SEBELUM payload,
//       karena Startup Command memanggilnya dan berkas itu belum ada sebelum
//       payload diekstrak (masalah ayam-dan-telur).
//
// Alur: stop → tulis miyochat-payload.b64 (files/write) → start.
// Server menjalankan `node scripts/prestart.mjs && npm start` (lihat Startup
// Command di docs/DEPLOYMENT.md), yang mengekstrak payload + npm ci.
//
// Pemakaian:
//   node tools/deploy_pterodactyl.mjs --dry-run       # hanya menyusun paket
//   PTERO_PANEL_URL=... PTERO_API_KEY=... PTERO_SERVER_ID=... \
//     node tools/deploy_pterodactyl.mjs
//
// Tidak pernah mencetak nilai rahasia (API key, isi .env); hanya nama variabel.
// ---------------------------------------------------------------------------
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_DIR = path.join(ROOT, 'server');
const REMOTE_DIR = '/'; // root server Pterodactyl = /home/container

// `new Set(process.argv)` memasukkan SEMUA argumen (termasuk path skrip dan
// nilai apa pun), sehingga `args.has('--with-deps')` bisa benar tanpa flag.
const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
// node_modules TIDAK dikirim: Client API hanya menerima satu berkas per
// request, dan 7000+ request membuat job kehabisan waktu (terbukti: run
// 48743431108 dibatalkan di menit 20). Dependensi dipasang di server lewat
// Startup Command sekali jalan (lihat docs/DEPLOYMENT.md), bukan dari sini.
// --with-deps tetap tersedia untuk keperluan khusus.
const INCLUDE_DEPS = args.has('--with-deps') || process.env.DEPLOY_WITH_DEPS === 'true';
const keepPackage = args.has('--keep-package');

const log = (msg) => console.log(`[deploy] ${msg}`);
const warn = (msg) => console.warn(`[deploy][warn] ${redact(msg)}`);

// ---------------------------------------------------------------------------
// Penyamaran rahasia.
//
// `::add-mask::` HANYA menyensor tampilan log di UI Actions — nilai aslinya
// tetap tertulis di berkas log. Karena itu setiap nilai rahasia disimpan di
// daftar di bawah dan dihapus dari teks (redact) SEBELUM ditulis ke berkas
// mana pun, termasuk ringkasan ci-logs.
// ---------------------------------------------------------------------------
const SECRETS = [];

const mask = (value) => {
  if (!value) return;
  if (!SECRETS.includes(value)) SECRETS.push(value);
  console.log(`::add-mask::${value}`);
};

/**
 * Daftarkan rahasia dari environment TANPA mencetak apa pun.
 *
 * Kenapa penting: `console.log('::add-mask::VALUE')` tetap menuliskan nilai
 * aslinya ke stdout, dan stdout itulah yang masuk ke berkas log. Pemanggil
 * `tee` menyimpan baris tersebut apa adanya. Karena itu pemanggilan mask()
 * untuk nilai rahasia HARUS dihindari; GitHub sudah menyensor nilai yang
 * berasal dari `secrets.*` tanpa perlu ::add-mask::.
 */
const registerSecret = (value) => {
  if (value && !SECRETS.includes(value)) SECRETS.push(value);
};

const SECRET_ENV_KEYS = [
  'PTERO_API_KEY',
  'MONGODB_URI',
  'JWT_SECRET',
  'GOOGLE_CLIENT_ID',
  'FIREBASE_SERVICE_ACCOUNT_BASE64',
  'MEDIA_SIGNING_SECRET'
];

/** Ganti setiap nilai rahasia yang muncul di teks dengan [DISAMARKAN]. */
const redact = (text) => {
  let out = String(text ?? '');
  for (const value of SECRETS) {
    if (value && value.length >= 4) out = out.split(value).join('[DISAMARKAN]');
  }
  // Jaring pengaman: token panel Pterodactyl selalu berawalan ptlc_/ptla_.
  return out.replace(/\b(ptl[ac]_[A-Za-z0-9]{8,})\b/g, '[DISAMARKAN]');
};

/** log yang aman ditulis ke berkas/ringkasan. */
const safeLog = (msg) => console.log(redact(msg));

/**
 * Variabel yang ditulis ke `.env` di server. Urutan mengikuti .env.example.
 * PORT sengaja TIDAK ditulis: Pterodactyl menyuntikkannya sendiri dan menulis
 * PORT di .env bisa bentrok dengan alokasi port panel.
 */
const ENV_SPEC = [
  { key: 'NODE_ENV', required: false, fallback: 'production' },
  { key: 'MONGODB_URI', required: true },
  { key: 'JWT_SECRET', required: true },
  { key: 'JWT_ACCESS_TTL', required: false, fallback: '15m' },
  { key: 'JWT_REFRESH_TTL', required: false, fallback: '30d' },
  { key: 'GOOGLE_CLIENT_ID', required: true },
  { key: 'CORS_ORIGINS', required: false, optional: true },
  { key: 'UPLOAD_DIR', required: false, fallback: '/home/container/uploads' },
  { key: 'TRUST_PROXY', required: false, fallback: '1' },
  { key: 'FIREBASE_SERVICE_ACCOUNT_BASE64', required: false, optional: true },
  { key: 'MEDIA_SIGNING_SECRET', required: false, optional: true },
  { key: 'MAX_UPLOAD_BYTES', required: false, optional: true },
  { key: 'MEDIA_URL_TTL_SECONDS', required: false, optional: true },
  { key: 'WS_PATH', required: false, optional: true },
  { key: 'RATE_LIMIT_MAX', required: false, optional: true },
  // --- Cloudflare Tunnel (opsional) ---
  // Bila token diisi, server menjalankan cloudflared di samping aplikasi
  // sehingga alamat publik memakai HTTPS tanpa membuka port.
  { key: 'CLOUDFLARE_TUNNEL_TOKEN', required: false, optional: true },
  { key: 'CLOUDFLARE_TUNNEL_ID', required: false, optional: true },
  { key: 'CLOUDFLARE_TUNNEL_CREDENTIALS', required: false, optional: true },
  { key: 'CLOUDFLARE_HOSTNAME', required: false, optional: true }
];

function buildEnvFile(env) {
  const lines = [
    '# Dibuat otomatis oleh tools/deploy_pterodactyl.mjs — jangan edit manual,',
    '# perubahan akan tertimpa pada deploy berikutnya.',
    ''
  ];
  const missing = [];
  for (const spec of ENV_SPEC) {
    const value = env[spec.key] || (spec.required ? '' : spec.fallback || '');
    if (!value) {
      if (spec.required) missing.push(spec.key);
      // Variabel opsional yang kosong tidak ditulis sama sekali, bukan ditulis
      // kosong: server membedakan "tidak diset" dari "diset tapi kosong".
      continue;
    }
    lines.push(`${spec.key}=${value}`);
  }
  if (missing.length) {
    throw new Error(`Variabel wajib belum diisi: ${missing.join(', ')}`);
  }
  return `${lines.join('\n')}\n`;
}

/** Daftar berkas yang dikirim: hanya kode, tanpa node_modules/test/uploads. */
function collectServerFiles(dir = SERVER_DIR, base = '') {
  const entries = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = path.posix.join(base, item.name);
    if (item.name === '.env' || item.name === 'uploads') continue;
    // node_modules SENGAJA dikirim: konsol Pterodactyl hanya meneruskan stdin
    // ke proses aplikasi, bukan shell, sehingga `npm ci` tidak bisa dijalankan
    // dari jauh. Semua dependensi produksi murni JavaScript (tidak ada modul
    // native .node), jadi hasil install di runner Linux dipakai apa adanya.
    if (item.name === 'node_modules' && !INCLUDE_DEPS) continue;
    if (item.name.endsWith('.log') || item.name === '.DS_Store') continue;
    if (item.isDirectory()) {
      if (rel === 'test' || rel.startsWith('test/')) continue;
      entries.push(...collectServerFiles(path.join(dir, item.name), rel));
    } else {
      entries.push(rel);
    }
  }
  return entries;
}

/** Bungkus file menjadi .tar.gz berisi kode server + .env yang sudah diisi. */
function createPackage({ workDir, env }) {
  const stage = path.join(workDir, 'stage');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });

  const files = collectServerFiles();
  for (const rel of files) {
    const target = path.join(stage, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(SERVER_DIR, rel), target);
  }
  fs.writeFileSync(path.join(stage, '.env'), buildEnvFile(env), { mode: 0o600 });
  log(`isi paket: ${files.length} berkas`);

  // Wings memakai libarchive dan lebih andal mendeteksi .tar.gz yang dibuat
  // dengan header eksplisit (bukan stream gzip dari pipe). `--format=gnu`
  // dan tanpa path absolut menghindari entri aneh seperti ././@LongLink.
  // Daftar entri arsip DITURUNKAN dari berkas yang benar-benar dikumpulkan.
  //
  // Sebelumnya daftar ini di-hardcode dan tidak memuat `scripts`, padahal
  // collectServerFiles() mengumpulkannya. Akibatnya `scripts/prestart.mjs`
  // TIDAK pernah sampai ke server, sementara package.json yang dikirim
  // memanggil `node scripts/prestart.mjs` — server pasti gagal start dengan
  // "Cannot find module". Bug ini tidak terdeteksi karena `tar` hanya
  // memperingatkan entri yang hilang, dan peringatan itu tidak menggagalkan
  // langkah mana pun.
  // Entri arsip = nama tingkat atas dari setiap berkas yang dikumpulkan
  // (`src/app.js` → `./src`), plus berkas tunggal seperti `./package.json`.
  // `.env` SENGAJA tidak ikut di `files`: collectServerFiles() melewatinya
  // (di repo tidak boleh ada .env) dan berkasnya baru dibuat di sini. Tanpa
  // baris berikut, .env tidak pernah masuk arsip dan server start tanpa
  // MONGODB_URI/JWT_SECRET — dulu tertutup karena daftar entri di-hardcode.
  const tops = new Set(['.env']);
  for (const rel of files) tops.add(rel.split('/')[0]);
  const entries = [...tops].map((name) => `./${name}`);
  if (INCLUDE_DEPS) entries.push('./node_modules');

  log(`entri arsip: ${entries.join(' ')}`);

  const archive = path.join(workDir, 'miyochat-server.tar.gz');
  execFileSync(
    'tar',
    [
      '-czf',
      archive,
      '--format=gnu',
      '--owner=0',
      '--group=0',
      '--numeric-owner',
      '-C',
      stage,
      ...entries
    ],
    { stdio: 'inherit' }
  );

  // Penjaga NYATA: baca kembali isi arsip dan pastikan setiap berkas yang
  // dikumpulkan benar-benar ada di dalamnya. Bug sebelumnya (scripts/ tidak
  // masuk daftar) lolos karena `tar` hanya memperingatkan entri yang hilang.
  const listed = new Set(
    execFileSync('tar', ['-tzf', archive], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
      .split('\n')
      .map((line) => line.replace(/^\.\//, '').trim())
      .filter(Boolean)
  );
  const expected = [...files, '.env'];
  const missing = expected.filter((rel) => !listed.has(rel));
  if (missing.length) {
    throw new Error(
      `Arsip tidak lengkap: ${missing.length} berkas hilang, mis. ${missing.slice(0, 5).join(', ')}. ` +
        'Deploy dibatalkan agar server tidak crash karena berkas yang tidak ada.'
    );
  }
  log(`verifikasi arsip: ${expected.length} berkas lengkap (termasuk .env)`);
  return archive;
}

async function api(panelUrl, apiKey, endpoint, init = {}) {
  const url = `${panelUrl.replace(/\/+$/, '')}/api/client${endpoint}`;
  let response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        ...(init.headers || {})
      }
    });
  } catch (error) {
    // Kegagalan jaringan bukan bug kode: sebut host, jangan tampilkan promise
    // mentah ("fetch failed") yang membingungkan saat membaca log CI.
    const host = new URL(url).host;
    throw new Error(
      `Tidak bisa menghubungi panel di ${host} (${error.cause?.code || error.message}). ` +
        'Periksa PTERO_PANEL_URL (harus https://panel…, tanpa /api) dan apakah panel dapat diakses dari internet.'
    );
  }
  const text = await response.text();
  if (!response.ok) {
    // Jangan pernah mencetak header permintaan; hanya status + pesan server.
    const hint =
      response.status === 401 || response.status === 403
        ? ' (key salah tipe? gunakan Client API key, bukan Application API key)'
        : response.status === 404
          ? ' (PTERO_SERVER_ID salah, atau Client API dinonaktifkan panel)'
          : '';
    throw new Error(
      `Pterodactyl ${init.method || 'GET'} ${endpoint} → ${response.status}${hint} ${text.slice(0, 300)}`
    );
  }
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * Normalisasi PTERO_SERVER_ID. Nilai yang diisi manusia sering berupa URL
 * panel (mis. https://panel.host/server/c46249c0) atau UUID, bukan angka.
 * Ambil bagian yang benar-benar mengidentifikasi server.
 */
function normalizeServerId(raw) {
  let value = String(raw || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) {
    const match = /\/server\/([^/?#]+)/i.exec(value) || /\/servers\/([^/?#]+)/i.exec(value);
    if (match) value = match[1];
  }
  return decodeURIComponent(value.replace(/\/+$/, ''));
}

/** Ambil identitas server (identifier = short UUID) dari daftar server akun. */
async function resolveServer(panelUrl, apiKey, serverId) {
  const wanted = normalizeServerId(serverId);
  const data = await api(panelUrl, apiKey, '/');
  const servers = data?.data || [];
  // Client API memakai `identifier` (short UUID) di semua endpoint-nya.
  const found = servers.find(
    (item) =>
      item.attributes?.identifier === wanted ||
      String(item.attributes?.uuid) === wanted ||
      String(item.attributes?.id) === wanted
  );
  if (!found) {
    const visible = servers
      .map((s) => `${s.attributes?.identifier} (${redact(s.attributes?.name)})`)
      .join(', ');
    throw new Error(
      `Server "${wanted}" tidak terlihat oleh API key ini. Isi PTERO_SERVER_ID dengan ` +
        `identifier short-UUID (bagian setelah /server/ di URL panel), bukan URL lengkap. ` +
        `Server yang terlihat: ${visible || '(tidak ada)'}`
    );
  }
  return { identifier: found.attributes.identifier, name: found.attributes.name };
}

/** Unggah satu berkas ke direktori server lewat Client API. */
async function uploadFile(panelUrl, apiKey, serverIdentifier, remotePath, buffer, filename) {
  const form = new FormData();
  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  // Client API: POST /files/upload dengan field "files" + query directory.
  form.append('files', blob, filename);
  const endpoint = `/servers/${serverIdentifier}/files/upload?directory=${encodeURIComponent(remotePath)}`;
  // Client API Pterodactyl mengekspos unggahan sebagai GET dengan body
  // multipart. `fetch` (undici) MENOLAK body pada GET — "Request with
  // GET/HEAD method cannot have body" — jadi digunakan curl.
  const url = `${panelUrl.replace(/\/+$/, '')}/api/client${endpoint}`;
  // Berkas sementara agar curl membaca dari disk (arsip bisa puluhan MB).
  const tmp = path.join(process.env.RUNNER_TEMP || '/tmp', `upload-${Date.now()}.tar.gz`);
  fs.writeFileSync(tmp, buffer);
  try {
    const output = execFileSync(
      'curl',
      [
        '-sS',
        '-X', 'GET',
        '-H', `Authorization: Bearer ${apiKey}`,
        '-H', 'Accept: application/json',
        '-F', `files=@${tmp};filename=${filename}`,
        '-w', '\n%{http_code}',
        url
      ],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
    );
    const lines = output.trim().split('\n');
    const status = Number(lines.pop());
    const body = lines.join('\n');
    if (!Number.isFinite(status) || status < 200 || status >= 300) {
      const hint = status === 404 ? ' (server id atau endpoint salah)' : '';
      throw new Error(`Unggah gagal: HTTP ${status}${hint} ${redact(body.slice(0, 300))}`);
    }
    return body ? JSON.parse(body) : null;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** Daftar isi sebuah direktori di server. */
async function listDirectory(panelUrl, apiKey, serverIdentifier, directory) {
  const data = await api(
    panelUrl,
    apiKey,
    `/servers/${serverIdentifier}/files/list?directory=${encodeURIComponent(directory)}`
  );
  return (data?.data || []).map((item) => item.attributes);
}

/** Tulis berkas teks (mis. .env) lewat endpoint write. */
async function writeRemoteFile(panelUrl, apiKey, serverIdentifier, remotePath, content) {
  return api(panelUrl, apiKey, `/servers/${serverIdentifier}/files/write?file=${encodeURIComponent(remotePath)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: content
  });
}

/** Unggah seluruh isi folder satu berkas per request (fallback tanpa shell). */
async function uploadTree(panelUrl, apiKey, serverIdentifier, stageDir, base = '') {
  // Directory tujuan: '/' untuk root server, '/sub/dir' untuk subfolder.
  const directory = base ? `/${base}` : '/';
  const entries = fs.readdirSync(stageDir, { withFileTypes: true });
  for (const entry of entries) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const abs = path.join(stageDir, entry.name);
    if (entry.isDirectory()) {
      await ensureFolder(panelUrl, apiKey, serverIdentifier, directory, entry.name);
      await uploadTree(panelUrl, apiKey, serverIdentifier, abs, rel);
    } else {
      const buffer = fs.readFileSync(abs);
      // Verifikasi: kegagalan satu berkas tidak boleh lewat diam-diam.
      try {
        await uploadFile(panelUrl, apiKey, serverIdentifier, directory, buffer, entry.name);
      } catch (error) {
        throw new Error(`Gagal mengunggah ${rel}: ${error.message}`);
      }
    }
  }
}

/** Buat folder (abaikan bila sudah ada). */
async function ensureFolder(panelUrl, apiKey, serverIdentifier, root, name) {
  // Root kosong berarti direktori server itu sendiri; create-folder dengan
  // root '' akan ditolak panel. Jangan membuat apa pun untuk kasus itu.
  if (!root || root === '.' || root === '') return;
  try {
    await api(panelUrl, apiKey, `/servers/${serverIdentifier}/files/create-folder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root, name })
    });
  } catch (error) {
    // Panel membalas error bila folder sudah ada; itu bukan kegagalan.
    if (!/already exists|sudah ada|exists/i.test(error.message)) {
      warn(`folder ${name}: ${error.message}`);
    }
  }
}

/** Status resource server: running | starting | stopping | offline. */
async function getState(panelUrl, apiKey, serverIdentifier) {
  const data = await api(panelUrl, apiKey, `/servers/${serverIdentifier}/resources`);
  return data?.attributes?.current_state || 'unknown';
}

/** Tunggu sampai server mencapai status tertentu. */
async function waitForState(panelUrl, apiKey, serverIdentifier, wanted, { timeoutMs = 90_000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last = 'unknown';
  while (Date.now() < deadline) {
    last = await getState(panelUrl, apiKey, serverIdentifier);
    if (last === wanted) return last;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw new Error(`status terakhir "${last}", diharapkan "${wanted}"`);
}

/** Kirim sinyal power: start | stop | restart | kill. */
async function setPower(panelUrl, apiKey, serverIdentifier, signal) {
  return api(panelUrl, apiKey, `/servers/${serverIdentifier}/power`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signal })
  });
}

async function main() {
  const panelUrl = process.env.PTERO_PANEL_URL || '';
  const apiKey = process.env.PTERO_API_KEY || '';
  const serverId = process.env.PTERO_SERVER_ID || '';

  if (!dryRun) {
    const missing = [
      ['PTERO_PANEL_URL', panelUrl],
      ['PTERO_API_KEY', apiKey],
      ['PTERO_SERVER_ID', serverId]
    ].filter(([, value]) => !value).map(([name]) => name);
    if (missing.length) {
      throw new Error(`Tidak bisa deploy, variabel ini kosong: ${missing.join(', ')}`);
    }
  }
  // Daftarkan rahasia lebih dulu supaya bisa disamarkan dari log apa pun.
  // Tanpa ::add-mask:: — lihat catatan di registerSecret().
  for (const key of SECRET_ENV_KEYS) registerSecret(process.env[key]);
  // Jaring pengaman: token panel selalu berawalan ptlc_/ptla_.
  for (const item of Object.values(process.env)) {
    const token = /^ptl[ac]_[A-Za-z0-9]{8,}$/.exec(item || '');
    if (token) registerSecret(token[0]);
  }

  const workDir = process.env.RUNNER_TEMP || fs.mkdtempSync(path.join('/tmp', 'miyo-deploy-'));
  fs.mkdirSync(workDir, { recursive: true });

  log('menyusun paket server');
  const archive = createPackage({ workDir, env: process.env });
  const sizeKb = (fs.statSync(archive).size / 1024).toFixed(0);
  log(`paket siap: ${path.basename(archive)} (${sizeKb} KB)`);

  if (args.has('--diagnose')) {
    const panelUrl = process.env.PTERO_PANEL_URL || '';
    const apiKey = process.env.PTERO_API_KEY || '';
    const server = await resolveServer(panelUrl, apiKey, process.env.PTERO_SERVER_ID || '');
    log(`server: ${redact(server.name)} (${server.identifier})`);
    const probe = async (directory, label) => {
      try {
        await uploadFile(panelUrl, apiKey, server.identifier, directory, Buffer.from('diagnose'), 'miyo-probe.txt');
      } catch (error) {
        log(`${label}: unggah melempar error → ${redact(error.message)}`);
        return false;
      }
      const items = await listDirectory(panelUrl, apiKey, server.identifier, directory).catch(() => []);
      const ok = items.some((f) => f.name === 'miyo-probe.txt');
      log(`${label}: ${ok ? 'TERLIHAT' : 'TIDAK terlihat'} (isi: ${items.map((f) => f.name).join(', ') || 'kosong'})`);
      if (ok) {
        await api(panelUrl, apiKey, `/servers/${server.identifier}/files/delete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ root: directory, files: ['miyo-probe.txt'] })
        }).catch(() => {});
      }
      return ok;
    };

    const before = await listDirectory(panelUrl, apiKey, server.identifier, '/');
    log(`root awal: ${before.map((f) => f.name).join(', ') || '(kosong)'}`);

    const rootOk = await probe('/', 'root "/"');
    // Uji kedua: subfolder yang pasti ada (src).
    const srcOk = await probe('/src', 'subfolder "/src"');
    log(`HASIL: root ${rootOk ? 'BISA' : 'TIDAK bisa'} ditulisi; subfolder ${srcOk ? 'BISA' : 'TIDAK bisa'} ditulisi`);
    return;
  }

  if (dryRun) {
    log('mode --dry-run: tidak ada permintaan jaringan. Paket + .env ada di folder kerja.');
    if (keepPackage) log(`paket: ${archive}`);
    return;
  }

  log('mengambil identitas server dari panel');
  const server = await resolveServer(panelUrl, apiKey, serverId);
  log(`server: ${redact(server.name)} (${server.identifier})`);

  // 1. Pastikan folder uploads tetap ada dan SERVER BERHENTI dulu.
  //    Mengganti node_modules saat proses Node masih berjalan bisa membuat
  //    proses lama memakai berkas yang sedang ditimpa.
  log('memastikan folder uploads ada (tidak dihapus)');
  await ensureFolder(panelUrl, apiKey, server.identifier, REMOTE_DIR, 'uploads');

  const before = await listDirectory(panelUrl, apiKey, server.identifier, REMOTE_DIR).catch(() => []);
  log(`root sebelum deploy: ${before.map((f) => f.name).join(', ') || '(kosong)'}`);

  if (!args.has('--skip-stop')) {
    log('menghentikan server sebelum mengganti berkas');
    await setPower(panelUrl, apiKey, server.identifier, 'stop');
    await waitForState(panelUrl, apiKey, server.identifier, 'offline', { timeoutMs: 90_000 }).catch((error) =>
      warn(`server belum offline: ${error.message}`)
    );
  }

  // 2. Kirim kode sebagai SATU berkas base64 lewat files/write.
  //
  //    Tidak memakai files/upload: pada hosting ini endpoint itu menjawab
  //    sukses tetapi berkas tidak pernah muncul di root (terbukti di run
  //    48750272590), dan files/decompress ditolak daemon (500). files/write
  //    adalah POST teks biasa yang menulis isi persis ke sebuah path.
  //
  //    Server mengekstraknya sendiri saat start lewat server/scripts/prestart.mjs
  //    (lihat Startup Command di Summary / docs/DEPLOYMENT.md).
  // 2a. Kirim SEMUA skrip di server/scripts/ sebagai berkas MANDIRI.
  //
  //     Masalah ayam-dan-telur: Startup Command memanggil
  //     `node scripts/prestart.mjs`, tetapi berkas itu ada DI DALAM payload
  //     yang baru diekstrak oleh skrip tersebut. Tanpa langkah ini, console
  //     panel menampilkan:
  //       Error: Cannot find module '/home/container/scripts/prestart.mjs'
  //     dan server crash sebelum sempat mengekstrak apa pun.
  //
  //     Semua skrip dikirim (bukan hanya prestart) karena `npm start` juga
  //     memanggil start-with-tunnel.mjs. Kalau salah satu tertinggal,
  //     kegagalannya sama persis.
  //
  //     Berkas ini bukan rahasia (logika ekstraksi, npm ci, dan tunnel), jadi
  //     aman ditulis sebagai teks biasa lewat files/write.
  const scriptNames = fs
    .readdirSync(path.join(SERVER_DIR, 'scripts'))
    .filter((name) => name.endsWith('.mjs'));
  log(`mengirim ${scriptNames.length} skrip lebih dulu: ${scriptNames.join(', ')}`);
  await ensureFolder(panelUrl, apiKey, server.identifier, '/', 'scripts');
  for (const name of scriptNames) {
    await writeRemoteFile(
      panelUrl,
      apiKey,
      server.identifier,
      `/scripts/${name}`,
      fs.readFileSync(path.join(SERVER_DIR, 'scripts', name), 'utf8')
    );
  }
  const scriptCheck = await listDirectory(panelUrl, apiKey, server.identifier, '/scripts').catch(() => []);
  const missingScripts = scriptNames.filter((name) => !scriptCheck.some((f) => f.name === name));
  if (missingScripts.length) {
    throw new Error(
      `Skrip tidak terlihat setelah files/write: ${missingScripts.join(', ')}. ` +
        'Startup Command akan gagal. Isi folder: ' +
        (scriptCheck.map((f) => f.name).join(', ') || 'kosong')
    );
  }
  log(`skrip siap: ${scriptNames.join(', ')}`);

  log('mengirim paket sebagai payload base64 lewat files/write');
  const base64 = fs.readFileSync(archive).toString('base64');
  const payloadPath = '/miyochat-payload.b64';
  await writeRemoteFile(panelUrl, apiKey, server.identifier, payloadPath, base64);
  const payloadCheck = await listDirectory(panelUrl, apiKey, server.identifier, REMOTE_DIR);
  const payloadThere = payloadCheck.some((f) => f.name === 'miyochat-payload.b64');
  if (!payloadThere) {
    throw new Error(
      `Payload tidak terlihat di root setelah files/write. Isi root: ` +
        `${payloadCheck.map((f) => f.name).join(', ')}`
    );
  }
  log(`payload terkirim (${(base64.length / 1024 / 1024).toFixed(1)} MB, base64)`);

  // 3. RESTART, bukan start.
  //
  //    `start` hanya berlaku saat server berhenti; bila masih running panel
  //    mengabaikannya dan proses Node lama tetap jalan dengan kode lama.
  //    Akibatnya `npm start` (dan karena itu cloudflared) tidak pernah
  //    dijalankan ulang setelah payload baru diekstrak — terbukti saat
  //    kredensial tunnel ditambahkan: .env berubah, tapi server masih
  //    memakai konfigurasi lama sehingga tunnel tidak menyala.
  //
  //    `restart` memaksa proses baru, sehingga prestart mengekstrak payload
  //    terbaru (termasuk .env) lalu menjalankan ulang aplikasi + tunnel.
  log('me-restart server agar payload dan .env terbaru dipakai');
  await setPower(panelUrl, apiKey, server.identifier, 'restart');
  await waitForState(panelUrl, apiKey, server.identifier, 'running', { timeoutMs: 120_000 }).catch((error) =>
    warn(`server belum running: ${error.message}`)
  );

  log('deploy selesai');
}

main().catch((error) => {
  console.error(`[deploy][error] ${redact(error.message)}`);
  process.exit(1);
});
