#!/usr/bin/env node
/**
 * =============================================================================
 * check-allocation.mjs — Tahap 4: cek alamat server & kesiapan HTTPS.
 *
 * APK release MiyoChat menolak koneksi `http://` dan `ws://` (Android
 * cleartext diblokir untuk aplikasi release). Jadi sebelum mengisi
 * API_BASE_URL / WS_BASE_URL, alamat server HARUS bisa diakses lewat HTTPS.
 *
 * Skrip ini menjawab tiga pertanyaan:
 *   1. Alamat mana yang diberikan panel? (allocation IP:port + status)
 *   2. Apakah alamat itu bisa diakses lewat HTTPS?
 *   3. Kalau ya, apakah /api/health membalas 200?
 *
 * Yang dicetak hanya host/port/status — TIDAK pernah API key atau nilai
 * rahasia lain. Skrip ini juga TIDAK menulis apa pun ke repo.
 *
 * Pemakaian:
 *   PTERO_PANEL_URL=https://panel.host \
 *   PTERO_API_KEY=... \
 *   PTERO_SERVER_ID=abc123 \
 *   node tools/check-allocation.mjs
 *
 *   # Kalau domain HTTPS sudah ada (mis. lewat Cloudflare Tunnel):
 *   ... node tools/check-allocation.mjs --https-host=miyochat.contoh.com
 *
 * Kode keluar:
 *   0 = ada HTTPS yang sehat (siap isi API_BASE_URL/WS_BASE_URL)
 *   1 = belum ada HTTPS, atau /api/health tidak 200
 *   2 = gagal menghubungi panel (URL/key/ID salah, atau API diblokir)
 * =============================================================================
 */

const REQUIRED = ['PTERO_PANEL_URL', 'PTERO_API_KEY', 'PTERO_SERVER_ID'];

/** Argumen `--nama=nilai` sederhana, tanpa dependensi. */
function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

function info(msg) {
  console.log(`[allocation] ${msg}`);
}
function fail(msg) {
  console.error(`[allocation] GAGAL: ${msg}`);
}

/**
 * Panggil Client API Pterodactyl. Dipisah dari deploy_pterodactyl.mjs karena
 * skrip ini harus bisa jalan SENDIRIAN (tanpa mengimpor skrip deploy yang
 * punya efek samping mengunggah berkas).
 */
async function api(panelUrl, apiKey, endpoint) {
  const url = `${panelUrl.replace(/\/+$/, '')}/api/client${endpoint}`;
  let response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }
    });
  } catch (error) {
    throw new Error(
      `tidak bisa menghubungi panel (${error.cause?.code || error.message}). ` +
        'Periksa PTERO_PANEL_URL — harus https://panel… tanpa /api.'
    );
  }
  const text = await response.text();
  if (!response.ok) {
    const hint =
      response.status === 401 || response.status === 403
        ? ' (key salah tipe? pakai Client API key, bukan Application API key)'
        : response.status === 404
          ? ' (PTERO_SERVER_ID salah, atau Client API dinonaktifkan)'
          : '';
    throw new Error(`GET ${endpoint} → ${response.status}${hint}`);
  }
  return text ? JSON.parse(text) : null;
}

/** Ambil identifier server dari daftar server yang terlihat oleh key. */
async function resolveServer(panelUrl, apiKey, raw) {
  let wanted = String(raw || '').trim();
  if (/^https?:\/\//i.test(wanted)) {
    const m = /\/server\/([^/?#]+)/i.exec(wanted);
    if (m) wanted = m[1];
  }
  wanted = decodeURIComponent(wanted.replace(/\/+$/, ''));
  const data = await api(panelUrl, apiKey, '/');
  const servers = data?.data || [];
  const found = servers.find(
    (s) =>
      s.attributes?.identifier === wanted ||
      String(s.attributes?.uuid) === wanted ||
      String(s.attributes?.id) === wanted
  );
  if (!found) {
    throw new Error(
      `server "${wanted}" tidak terlihat oleh key ini. Isi PTERO_SERVER_ID dengan ` +
        'short-UUID dari URL panel (bagian setelah /server/), bukan URL lengkap.'
    );
  }
  return found.attributes;
}

/**
 * Cek HTTPS pada satu host. Mengembalikan hasil terstruktur agar pemanggil
 * bisa memutuskan, bukan melempar.
 */
async function probeHttps(host, path = '/api/health') {
  const url = `https://${host}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'miyochat-check-allocation' }
    });
    return { ok: response.ok, status: response.status, url };
  } catch (error) {
    return { ok: false, status: 0, url, error: error.cause?.code || error.message };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (missing.length) {
    fail(`variabel belum diisi: ${missing.join(', ')}`);
    process.exit(2);
  }
  const panelUrl = process.env.PTERO_PANEL_URL;
  const apiKey = process.env.PTERO_API_KEY;

  let server;
  try {
    server = await resolveServer(panelUrl, apiKey, process.env.PTERO_SERVER_ID);
  } catch (error) {
    fail(error.message);
    process.exit(2);
  }

  // ---- 1. Allocation dari panel -------------------------------------------
  // Client API menaruh allocation utama di relationships.allocations.
  const allocations = server?.relationships?.allocations?.data || [];
  const primary =
    allocations.find((a) => a.attributes?.is_default) || allocations[0] || null;

  console.log('');
  console.log(`Server   : ${server.name}`);
  console.log(`Identifier: ${server.identifier}`);
  // Status server: "running"/"offline"/"starting". Membaca field ini aman.
  console.log(`Status   : ${server.status || '(tidak dilaporkan)'}`);

  if (!primary) {
    console.log('Allocation: (tidak ada alokasi terbaca dari API)');
  } else {
    const ip = primary.attributes.ip;
    const port = primary.attributes.port;
    console.log(`Allocation: ${ip}:${port}`);
    if (ip === '0.0.0.0' || ip === '::') {
      // Panel kadang menyimpan 0.0.0.0 sebagai "semua antarmuka". Alamat ini
      // tidak bisa dihubungi dari luar, jadi jangan sampai dikira alamat nyata.
      console.log('');
      console.log('CATATAN: 0.0.0.0 berarti "semua antarmuka" di dalam container.');
      console.log('Alamat itu TIDAK bisa dihubungi dari internet. IP publik yang');
      console.log('sebenarnya ada di halaman server panel (atau di DNS domain Anda).');
    }
  }
  console.log('');

  // ---- 2. Apakah ada HTTPS? -----------------------------------------------
  const explicitHost = arg('https-host');
  const candidates = explicitHost ? [explicitHost] : [];

  if (!explicitHost && primary) {
    // Hostname domain (bukan IP mentah) kadang dipakai panel untuk port 443.
    const ip = primary.attributes.ip;
    const isIpLiteral = /^[\d.]+$/.test(ip) || ip.includes(':');
    if (!isIpLiteral) candidates.push(ip);
  }

  if (!candidates.length) {
    info('Belum ada domain HTTPS yang bisa diuji.');
    info('');
    info('Artinya API_BASE_URL / WS_BASE_URL BELUM boleh diisi:');
    info('APK release menolak http:// dan ws://, jadi aplikasi tidak akan');
    info('bisa login walau APK dibangun.');
    info('');
    info('Pilihan (pilih satu, lalu jalankan ulang dengan --https-host=DOMAIN):');
    info('  a) Cloudflare Tunnel  — gratis, tanpa buka port, TLS otomatis');
    info('  b) Domain + reverse proxy (Caddy/Nginx) dengan sertifikat Let\'s Encrypt');
    console.log('');
    console.log('HASIL: HTTPS belum tersedia.');
    process.exit(1);
  }

  // ---- 3. Uji /api/health lewat HTTPS -------------------------------------
  let healthy = false;
  for (const host of candidates) {
    const result = await probeHttps(host, '/api/health');
    if (result.ok) {
      info(`HTTPS OK: https://${host}/api/health → 200`);
      healthy = true;
      console.log('');
      console.log('HASIL: siap. Nilai yang aman diisi:');
      console.log(`  API_BASE_URL=https://${host}/api`);
      console.log(`  WS_BASE_URL=wss://${host}/ws`);
      break;
    }
    const reason = result.status ? `HTTP ${result.status}` : result.error;
    info(`https://${host}/api/health → ${reason}`);
  }

  console.log('');
  if (!healthy) {
    console.log('HASIL: HTTPS ada tetapi /api/health tidak membalas 200.');
    console.log('Jangan isi API_BASE_URL dulu. Periksa: server berjalan?');
    console.log('reverse proxy meneruskan ke port aplikasi? CORS_ORIGINS?');
    process.exit(1);
  }
  process.exit(0);
}

main().catch((error) => {
  fail(error.message);
  process.exit(2);
});
