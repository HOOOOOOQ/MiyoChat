#!/usr/bin/env node
/**
 * Mengukur kontras teks pada aset brand LANGSUNG DARI PIKEL render.
 *
 * Untuk aset yang latarnya gradien/gambar (banner, OG, splash), menghitung
 * rasio terhadap satu warna "stop gradien" bisa menyesatkan — pernah terjadi:
 * banner dinyatakan aman 8.18:1 padahal di piksel nyata hanya 3.70:1.
 *
 * Cara kerja: elemen <text> dihapus dari SVG, latar dirender pada density 72
 * (1 satuan viewBox = 1 piksel), lalu tiap kotak teks dipindai untuk mencari
 * warna latar yang paling dekat luminansinya dengan warna teks (kasus terburuk).
 *
 * Pakai: node tools/check-brand-pixels.cjs
 */
const path = require('path');
const fs = require('fs');
const sharp = require(path.join(__dirname, 'render', 'node_modules', 'sharp'));

const ROOT = path.join(__dirname, '..');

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

// Kotak teks pada viewBox masing-masing aset (koordinat asli SVG).
const TARGETS = [
  {
    file: 'branding/banner.svg',
    w: 1024,
    h: 500,
    haloPattern: '<ellipse[^>]*#bn-panel[^>]*/>',
    regions: [
      { label: 'banner "MiyoChat" (96px bold)', x0: 428, x1: 986, y0: 186, y1: 278, fg: '#FFFFFF', need: 3.0 },
      { label: 'banner "CHAT, SIMPLY." (24px)', x0: 430, x1: 760, y0: 300, y1: 330, fg: '#E7DBFF', need: 4.5 },
      { label: 'banner "END-TO-END..." (19px)', x0: 430, x1: 830, y0: 360, y1: 388, fg: '#C9B6FF', need: 4.5 },
      { label: 'banner "FLUTTER + WEB" (19px)', x0: 430, x1: 730, y0: 396, y1: 424, fg: '#9FD8FF', need: 4.5 },
    ],
  },
  {
    file: 'branding/og-banner.svg',
    w: 1200,
    h: 630,
    haloPattern: '<rect[^>]*#og-halo[^>]*/>',
    regions: [
      { label: 'og "MiyoChat" (86px bold)', x0: 330, x1: 880, y0: 488, y1: 558, fg: '#FFFFFF', need: 3.0 },
      { label: 'og tagline (23px)', x0: 250, x1: 950, y0: 588, y1: 616, fg: '#E3D4FF', need: 4.5 },
    ],
  },
  {
    file: 'branding/splash.svg',
    w: 1080,
    h: 2400,
    regions: [
      { label: 'splash "MiyoChat" (86px bold)', x0: 200, x1: 880, y0: 1345, y1: 1412, fg: '#FFFFFF', need: 3.0 },
      { label: 'splash tagline (26px)', x0: 250, x1: 830, y0: 1448, y1: 1476, fg: '#D9CCFF', need: 4.5 },
    ],
  },
];

async function measureTarget(t) {
  const svgPath = path.join(ROOT, t.file);
  // Hapus <text> BESERTA halo bayangannya. Halo itu bagian dari teks, bukan
  // latar — kalau ikut terukur, hasilnya selalu "aman" palsu.
  let svg = fs.readFileSync(svgPath, 'utf8').replace(/[ \t]*<text[\s\S]*?<\/text>\n?/g, '');
  if (t.haloPattern) {
    const drop = new RegExp(t.haloPattern, 'g');
    const before = svg.length;
    svg = svg.replace(drop, '');
    if (svg.length === before) {
      throw new Error(`${t.file}: pola halo tidak cocok — perbarui TARGETS di skrip ini`);
    }
  }
  const { data, info } = await sharp(Buffer.from(svg), { density: 72 })
    .flatten({ background: '#000000' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (info.width !== t.w || info.height !== t.h) {
    throw new Error(`${t.file}: render ${info.width}x${info.height}, diharapkan ${t.w}x${t.h}`);
  }

  console.log(`\n${t.file}  (${info.width}x${info.height})`);
  let fails = 0;
  let lowest = Infinity;

  for (const r of t.regions) {
    const fgL = hexLum(r.fg);
    // Klip ke batas gambar: kotak teks yang meleset sedikit tidak boleh
    // membaca piksel di luar buffer (itu menghasilkan warna sampah).
    const x0 = Math.max(0, r.x0), x1 = Math.min(info.width, r.x1);
    const y0 = Math.max(0, r.y0), y1 = Math.min(info.height, r.y1);
    if (x1 <= x0 || y1 <= y0) throw new Error(`${t.file}: kotak "${r.label}" di luar gambar`);

    let worst = null;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * info.width + x) * info.channels;
        const L = lum(data[i], data[i + 1], data[i + 2]);
        if (worst === null || ratio(fgL, L) < ratio(fgL, worst.L)) {
          worst = {
            L,
            px: '#' + [data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join(''),
          };
        }
      }
    }
    if (worst === null) throw new Error(`${t.file}: kotak "${r.label}" kosong`);

    const got = ratio(fgL, worst.L);
    lowest = Math.min(lowest, got);
    const ok = got >= r.need;
    if (!ok) fails++;
    console.log(
      `  ${(ok ? 'OK   ' : 'GAGAL')}  ${r.label.padEnd(34)} ` +
      `fg ${r.fg}  latar ${worst.px}  ${got.toFixed(2)}:1 (butuh ${r.need.toFixed(1)})`,
    );
  }
  return { fails, lowest };
}

(async () => {
  let totalFails = 0;
  let globalLowest = Infinity;
  for (const t of TARGETS) {
    const { fails, lowest } = await measureTarget(t);
    totalFails += fails;
    globalLowest = Math.min(globalLowest, lowest);
  }
  console.log('');
  if (totalFails) {
    console.log(`GAGAL — ${totalFails} area teks di bawah ambang WCAG AA.`);
    process.exit(1);
  }
  console.log(`Lulus — semua area teks memenuhi ambang (terendah ${globalLowest.toFixed(2)}:1).`);
})();
