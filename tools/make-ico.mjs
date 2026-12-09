#!/usr/bin/env node
// Menulis favicon.ico tanpa dependensi: container ICO berisi payload PNG
// (didukung Windows Vista+, Chrome, Firefox, Edge, Safari modern).
import fs from 'node:fs';

const [outPath, ...pngPaths] = process.argv.slice(2);
if (!outPath || pngPaths.length === 0) {
  console.error('Usage: node tools/make-ico.mjs <out.ico> <16.png> <32.png> <48.png>');
  process.exit(1);
}
const entries = pngPaths.map((p) => {
  const data = fs.readFileSync(p);
  const size = data.readUInt32BE(16); // lebar PNG ada di byte 16
  const height = data.readUInt32BE(20);
  if (data.readUInt32BE(0) !== 0x89504e47) throw new Error(`${p} bukan PNG`);
  return { data, size, height };
});
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(entries.length, 4);
let offset = 6 + 16 * entries.length;
const dir = Buffer.alloc(16 * entries.length);
entries.forEach((e, i) => {
  const b = i * 16;
  dir.writeUInt8(e.size >= 256 ? 0 : e.size, b + 0);
  dir.writeUInt8(e.height >= 256 ? 0 : e.height, b + 1);
  dir.writeUInt8(0, b + 2); // palette
  dir.writeUInt8(0, b + 3); // reserved
  dir.writeUInt16LE(1, b + 4); // color planes
  dir.writeUInt16LE(32, b + 6); // bits per pixel
  dir.writeUInt32LE(e.data.length, b + 8);
  dir.writeUInt32LE(offset, b + 12);
  offset += e.data.length;
});
fs.writeFileSync(outPath, Buffer.concat([header, dir, ...entries.map((e) => e.data)]));
console.log(`wrote ${outPath} (${entries.length} sizes)`);
