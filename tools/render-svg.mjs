#!/usr/bin/env node
// Renderer SVG -> PNG cadangan bila rsvg-convert / ImageMagick tidak tersedia.
// Pakai `sharp` (native, cepat) dan hanya membaca file lokal — tidak ada jaringan.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const candidates = [
  path.join(path.dirname(new URL(import.meta.url).pathname), 'render', 'node_modules', 'sharp'),
  'sharp'
];
let sharp;
for (const c of candidates) {
  try { sharp = require(c); break; } catch { /* coba kandidat berikutnya */ }
}
if (!sharp) {
  console.error('sharp tidak ditemukan. Jalankan: cd tools/render && npm install');
  console.error('Atau pasang librsvg2-bin / imagemagick untuk renderer asli.');
  process.exit(2);
}

const [svgPath, width, height, outPath] = process.argv.slice(2);
if (!svgPath || !outPath) {
  console.error('Usage: node tools/render-svg.mjs <input.svg> <width> <height> <output.png>');
  process.exit(1);
}
const svg = fs.readFileSync(svgPath);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const w = Number(width) || 0;
const h = Number(height) || 0;
await sharp(svg, { density: 384 })
  .resize({ width: w || undefined, height: h || undefined, fit: 'fill' })
  .png({ compressionLevel: 9 })
  .toFile(outPath);
console.log(`rendered ${outPath} (${w}x${h})`);
