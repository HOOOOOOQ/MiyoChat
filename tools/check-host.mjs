#!/usr/bin/env node
/**
 * =============================================================================
 * check-host.mjs — periksa kesiapan satu hostname untuk dipakai APK.
 *
 * Menjawab tiga pertanyaan berurutan, karena tiga-tiganya sering tertukar:
 *   1. DNS  — apakah hostname menunjuk ke suatu tempat?
 *   2. TLS  — apakah HTTPS bisa dihubungi (sertifikat valid)?
 *   3. API  — apakah /api/health membalas 200?
 *
 * Pemakaian:
 *   node tools/check-host.mjs api.miyo.my.id
 *
 * Tidak butuh secret, tidak menulis apa pun, aman dijalankan di mana saja.
 * Kode keluar: 0 siap, 1 DNS belum, 2 TLS gagal, 3 health bukan 200.
 * =============================================================================
 */
import { lookup } from 'node:dns/promises';
import net from 'node:net';

const host = (process.argv[2] || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');

if (!host) {
  console.error('Pemakaian: node tools/check-host.mjs <hostname>');
  console.error('Contoh  : node tools/check-host.mjs api.miyo.my.id');
  process.exit(1);
}

console.log(`Memeriksa: ${host}`);
console.log('');

// ---- 1. DNS -----------------------------------------------------------------
let addresses = [];
try {
  addresses = await lookup(host, { all: true });
} catch (error) {
  console.log(`DNS   : TIDAK RESOLVE (${error.code || error.message})`);
  console.log('');
  console.log('Artinya hostname ini belum menunjuk ke mana pun.');
  console.log('Untuk Cloudflare Tunnel, domain harus lebih dulu memakai nameserver');
  console.log('Cloudflare (dash.cloudflare.com -> Add a site), lalu tambahkan');
  console.log('Public Hostname di tunnel. Detail: docs/DEPLOYMENT.md');
  process.exit(1);
}

const v4 = addresses.filter((a) => a.family === 4).map((a) => a.address);
const v6 = addresses.filter((a) => a.family === 6).map((a) => a.address);
console.log(`DNS   : OK -> ${[...v4, ...v6].join(', ')}`);

// Cloudflare memakai rentang IP publiknya sendiri; petunjuk berguna, bukan bukti.
const CF_RANGES = ['104.16.', '104.17.', '104.18.', '104.19.', '104.20.', '104.21.', '104.22.',
  '172.64.', '172.65.', '172.66.', '172.67.', '188.114.', '162.158.', '198.41.'];
const looksCloudflare = v4.some((ip) => CF_RANGES.some((prefix) => ip.startsWith(prefix)));
if (looksCloudflare) {
  console.log('Catatan: IP terlihat seperti milik Cloudflare (cocok untuk Tunnel/proxy).');
}

// ---- 2. TLS ---------------------------------------------------------------
const url = `https://${host}/api/health`;
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), 15000);
let response;
try {
  response = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    signal: controller.signal,
    headers: { 'User-Agent': 'miyochat-check-host' }
  });
} catch (error) {
  clearTimeout(timer);
  const code = error.cause?.code || error.message;
  console.log(`TLS   : GAGAL (${code})`);
  console.log('');
  console.log('Penyebab umum:');
  console.log('- tunnel belum berjalan (connector belum terhubung)');
  console.log('- Public Hostname belum ditambahkan di tunnel');
  console.log('- sertifikat belum diterbitkan Cloudflare (tunggu beberapa menit)');
  process.exit(2);
} finally {
  clearTimeout(timer);
}

console.log(`TLS   : OK (HTTP ${response.status})`);

// ---- 3. API ---------------------------------------------------------------
const text = await response.text();
console.log(`API   : ${url}`);
console.log('');
if (response.ok) {
  let body = text;
  try {
    body = JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    /* bukan JSON, tampilkan apa adanya */
  }
  console.log(body.slice(0, 400));
  console.log('');
  console.log('HASIL: SIAP. Nilai aman untuk diisi:');
  console.log(`  API_BASE_URL=https://${host}/api`);
  console.log(`  WS_BASE_URL=wss://${host}/ws`);
  process.exit(0);
}

console.log(`Respons (${response.status}):`);
console.log(text.slice(0, 300));
console.log('');
console.log('HASIL: DNS & TLS sudah benar, tetapi /api/health tidak 200.');
console.log('Periksa: server menyala? port di Public Hostname sama dengan PORT panel?');
process.exit(3);
