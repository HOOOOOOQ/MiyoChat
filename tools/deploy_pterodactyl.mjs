#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Deploy server MiyoChat ke Pterodactyl lewat **Client API** (bukan
// Application API — key user tidak bisa membuat server, tapi bisa mengelola
// server yang sudah ada).
//
// Kenapa tar.gz dan bukan unggah file satu per satu:
//   * Client API hanya punya endpoint unggah satu berkas; mengunggah ±40 file
//     berarti 40 request dan rawan gagal di tengah (server setengah terbarui).
//   * Satu arsip = satu operasi tulis, sehingga kegagalan tidak meninggalkan
//     campuran kode lama/baru.
//
// Yang TIDAK disentuh: `uploads/`, `.env`, dan apa pun di luar daftar yang
// dikirim. Folder uploads dibuat/dipertahankan secara eksplisit.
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

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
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
  { key: 'RATE_LIMIT_MAX', required: false, optional: true }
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
    if (item.name === 'node_modules' || item.name === '.env' || item.name === 'uploads') continue;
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

  for (const rel of collectServerFiles()) {
    const target = path.join(stage, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(SERVER_DIR, rel), target);
  }
  fs.writeFileSync(path.join(stage, '.env'), buildEnvFile(env), { mode: 0o600 });

  const archive = path.join(workDir, 'miyochat-server.tar.gz');
  execFileSync('tar', ['-czf', archive, '-C', stage, '.'], { stdio: 'inherit' });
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
  const result = await api(panelUrl, apiKey, endpoint, { method: 'POST', body: form });
  return result;
}

/** Tulis berkas teks (mis. .env) lewat endpoint write. */
async function writeRemoteFile(panelUrl, apiKey, serverIdentifier, remotePath, content) {
  return api(panelUrl, apiKey, `/servers/${serverIdentifier}/files/write?file=${encodeURIComponent(remotePath)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: content
  });
}

/** Jalankan perintah di server lalu kembalikan keluaran (poll hingga selesai). */
async function runCommand(panelUrl, apiKey, serverIdentifier, command) {
  const started = await api(panelUrl, apiKey, `/servers/${serverIdentifier}/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ command })
  });
  const identifier = started?.identifier;
  if (!identifier) return { output: '(tidak ada identifier perintah)' };

  // Poll keluaran; batas waktu total ±3 menit agar CI tidak menggantung.
  const deadline = Date.now() + 180_000;
  let output = '';
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    try {
      const logs = await api(
        panelUrl,
        apiKey,
        `/servers/${serverIdentifier}/command/${identifier}`
      );
      output = logs?.output || output;
      if (logs && logs.finished === true) break;
    } catch {
      break;
    }
  }
  return { output };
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
  for (const key of [
    'PTERO_API_KEY',
    'MONGODB_URI',
    'JWT_SECRET',
    'GOOGLE_CLIENT_ID',
    'FIREBASE_SERVICE_ACCOUNT_BASE64',
    'CORS_ORIGINS',
    'MEDIA_SIGNING_SECRET'
  ]) {
    mask(process.env[key]);
  }

  const workDir = process.env.RUNNER_TEMP || fs.mkdtempSync(path.join('/tmp', 'miyo-deploy-'));
  fs.mkdirSync(workDir, { recursive: true });

  log('menyusun paket server');
  const archive = createPackage({ workDir, env: process.env });
  const sizeKb = (fs.statSync(archive).size / 1024).toFixed(0);
  log(`paket siap: ${path.basename(archive)} (${sizeKb} KB)`);

  if (dryRun) {
    log('mode --dry-run: tidak ada permintaan jaringan. Paket + .env ada di folder kerja.');
    if (keepPackage) log(`paket: ${archive}`);
    return;
  }

  log('mengambil identitas server dari panel');
  const server = await resolveServer(panelUrl, apiKey, serverId);
  log(`server: ${redact(server.name)} (${server.identifier})`);

  // 1. Pastikan folder uploads tetap ada (jangan pernah menghapus).
  log('memastikan folder uploads ada (tidak dihapus)');
  await api(panelUrl, apiKey, `/servers/${server.identifier}/files/create-folder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ root: REMOTE_DIR, name: 'uploads' })
  }).catch((error) => warn(`folder uploads: ${error.message}`));

  // 2. Unggah paket ke root server.
  log('mengunggah paket');
  const buffer = fs.readFileSync(archive);
  await uploadFile(panelUrl, apiKey, server.identifier, REMOTE_DIR, buffer, 'miyochat-deploy.tar.gz');

  // 3. Ekstrak. `-k` tidak dipakai: kode harus terbarui; uploads tidak ada di
  //    arsip sehingga tidak mungkin tertimpa.
  log('mengekstrak paket di server');
  const extract = await runCommand(
    panelUrl,
    apiKey,
    server.identifier,
    'tar -xzf miyochat-deploy.tar.gz && rm -f miyochat-deploy.tar.gz && echo EXTRACT_OK'
  );
  if (!/EXTRACT_OK/.test(extract.output || '')) {
    warn('keluaran ekstraksi tidak memuat EXTRACT_OK — periksa konsol server');
  }

  // 4. Pasang dependensi produksi.
  log('npm ci --omit=dev');
  const install = await runCommand(
    panelUrl,
    apiKey,
    server.identifier,
    'npm ci --omit=dev --no-audit --no-fund 2>&1 | tail -20; echo INSTALL_EXIT=$?'
  );
  if (install.output) log(`install: ${install.output.split('\n').slice(-5).join(' | ')}`);

  // 5. Restart supaya kode + .env baru dipakai.
  log('mengirim perintah power restart');
  await api(panelUrl, apiKey, `/servers/${server.identifier}/power`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signal: 'restart' })
  });

  log('deploy selesai');
}

main().catch((error) => {
  console.error(`[deploy][error] ${redact(error.message)}`);
  process.exit(1);
});
