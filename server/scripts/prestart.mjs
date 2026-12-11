#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Dijalankan di server SEBELUM aplikasi start (lewat Startup Command panel).
//
// Kenapa ada berkas ini: Client API Pterodactyl hanya bisa mengunggah SATU
// berkas per request, dan pada sebagian hosting endpoint `files/decompress`
// ditolak daemon (500 DaemonConnectionException). Akibatnya kode tidak bisa
// dikirim sebagai banyak berkas.
//
// Solusinya: CI mengirim SATU berkas base64 (`miyochat-payload.b64`) lewat
// endpoint files/write, lalu skrip ini mengekstraknya di dalam server itu
// sendiri (di sana `tar` dan `npm` tersedia sebagai proses shell biasa).
//
// Penggunaan (Startup Command panel):
//   node scripts/prestart.mjs && npm start
//
// Skrip ini idempoten: bila payload tidak ada, ia hanya memastikan dependensi
// terpasang lalu keluar. Folder `uploads/` tidak pernah disentuh.
// ---------------------------------------------------------------------------
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const PAYLOAD = path.join(ROOT, 'miyochat-payload.b64');
const ARCHIVE = path.join(ROOT, 'miyochat-payload.tar.gz');

const log = (msg) => console.log(`[prestart] ${msg}`);

function extractPayload() {
  if (!fs.existsSync(PAYLOAD)) {
    log('tidak ada payload baru — melewati ekstraksi');
    return false;
  }
  log('payload ditemukan, mengekstrak');
  const base64 = fs.readFileSync(PAYLOAD, 'utf8').replace(/\s+/g, '');
  fs.writeFileSync(ARCHIVE, Buffer.from(base64, 'base64'));
  execFileSync('tar', ['-xzf', ARCHIVE, '-C', ROOT], { stdio: 'inherit' });
  fs.rmSync(ARCHIVE, { force: true });
  fs.rmSync(PAYLOAD, { force: true });
  log('ekstraksi selesai, payload dihapus');
  return true;
}

function ensureDependencies() {
  const marker = path.join(ROOT, 'node_modules', '.package-lock.json');
  const lock = path.join(ROOT, 'package-lock.json');
  const fresh =
    fs.existsSync(marker) &&
    fs.existsSync(lock) &&
    fs.statSync(marker).mtimeMs >= fs.statSync(lock).mtimeMs;
  if (fresh) {
    log('node_modules sudah mutakhir');
    return;
  }
  log('memasang dependensi produksi (npm ci --omit=dev)');
  execFileSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], {
    stdio: 'inherit',
    cwd: ROOT
  });
}

try {
  extractPayload();
  ensureDependencies();
  log('siap');
} catch (error) {
  // Jangan menelan kegagalan: bila ekstraksi/instalasi gagal, lebih baik
  // server berhenti dengan pesan jelas daripada jalan dengan kode lama
  // sehingga orang mengira deploy berhasil.
  console.error(`[prestart] GAGAL: ${error.message}`);
  process.exit(1);
}
