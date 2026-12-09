#!/usr/bin/env node
/**
 * Mengukur kontras teks splash dari PIKsel render, bukan dari stop gradien.
 *
 * Latar splash adalah gradien, jadi menghitung rasio terhadap satu warna stop
 * bisa menyesatkan (dulu sempat dilaporkan aman padahal di piksel nyata hanya
 * 3.43:1). Skrip ini menghapus elemen <text>, merender latar pada density 72
 * (agar 1 satuan viewBox = 1 piksel), lalu memindai seluruh kotak teks untuk
 * mencari warna latar yang paling dekat luminansinya dengan warna teks.
 *
 * Pakai: node tools/scan-splash.cjs
 */
const path = require('path');
const fs = require('fs');
const sharp = require(path.join(__dirname, 'render', 'node_modules', 'sharp'));

const ROOT = path.join(__dirname, '..');
const SVG = path.join(ROOT, 'branding', 'splash.svg');

const srgb = (c) => {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};
const lum = (r, g, b) => 0.2126 * srgb(r) + 0.7152 * srgb(g) + 0.0722 * srgb(b);
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const hexLum = (hex) => {
  const h = hex.replace('#', '');
  return lum(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16));
};

// Kotak teks pada viewBox 1080x2400
const REGIONS = [
  { label: 'wordmark 86px', x0: 200, x1: 880, y0: 1345, y1: 1412, fg: '#FFFFFF', need: 3.0 },
  { label: 'tagline 26px', x0: 250, x1: 830, y0: 1448, y1: 1476, fg: '#D9CCFF', need: 4.5 },
];

(async () => {
  const svg = fs.readFileSync(SVG, 'utf8').replace(/[ \t]*<text[\s\S]*?<\/text>\n?/g, '');
  const { data, info } = await sharp(Buffer.from(svg), { density: 72 })
    .flatten({ background: '#000000' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (info.width !== 1080 || info.height !== 2400) {
    console.error(`Render ${info.width}x${info.height}, diharapkan 1080x2400 — koordinat tidak valid.`);
    process.exit(1);
  }

  let worstRatio = Infinity;
  let failed = 0;

  for (const r of REGIONS) {
    const fgL = hexLum(r.fg);
    let worst = null;
    for (let y = r.y0; y < r.y1; y++) {
      for (let x = r.x0; x < r.x1; x++) {
        const i = (y * info.width + x) * info.channels;
        const L = lum(data[i], data[i + 1], data[i + 2]);
        // Simpan latar yang rasionya paling kecil terhadap warna teks
        if (worst === null || ratio(fgL, L) < ratio(fgL, worst.L)) {
          worst = {
            L,
            px: '#' + [data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join(''),
          };
        }
      }
    }
    if (worst === null) {
      console.error(`${r.label}: kotak sampel kosong — periksa koordinat.`);
      process.exit(1);
    }
    const got = ratio(fgL, worst.L);
    worstRatio = Math.min(worstRatio, got);
    const ok = got >= r.need;
    if (!ok) failed++;
    console.log(
      `${r.label.padEnd(14)} fg ${r.fg}  latar terburuk ${worst.px}  ` +
      `${got.toFixed(2)}:1 (butuh ${r.need.toFixed(1)})  ${ok ? 'OK' : 'GAGAL'}`,
    );
  }

  console.log('');
  if (failed) {
    console.log(`GAGAL — ${failed} area teks di bawah ambang.`);
    process.exit(1);
  }
  console.log(`Lulus — semua area teks memenuhi ambang (terendah ${worstRatio.toFixed(2)}:1).`);
})();
