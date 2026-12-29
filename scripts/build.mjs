import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, 'icons'), { recursive: true });

// Minimal pure-Node PNG generator for crisp extension icons (no external deps)
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function makeIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.42;
  const inner = size * 0.24;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const nx = (x - cx) / (size / 2);
      const ny = (y - cy) / (size / 2);
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);

      // Rounded square background (#18181b) with subtle warm-terracotta accent ring (#d97757)
      const corner = Math.max(Math.abs(nx) - 0.65, Math.abs(ny) - 0.65);
      const inBox = Math.abs(nx) <= 0.96 && Math.abs(ny) <= 0.96 && (corner <= 0 || Math.hypot(Math.max(Math.abs(nx) - 0.65, 0), Math.max(Math.abs(ny) - 0.65, 0)) <= 0.31);

      if (!inBox) {
        raw[px] = 0; raw[px + 1] = 0; raw[px + 2] = 0; raw[px + 3] = 0;
        continue;
      }

      // Base dark background
      let red = 24, green = 24, blue = 27, alpha = 255;

      // Gauge arc (270 degrees)
      if (dist >= inner && dist <= r) {
        const angle = Math.atan2(y + 0.5 - cy, x + 0.5 - cx);
        if (angle > -Math.PI * 0.8 && angle < Math.PI * 0.4) {
          red = 217; green = 119; blue = 87; // Claude terracotta
        } else if (dist >= inner + 1) {
          red = 63; green = 63; blue = 70;
        }
      }

      raw[px] = red; raw[px + 1] = green; raw[px + 2] = blue; raw[px + 3] = alpha;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [16, 48, 128]) {
  fs.writeFileSync(path.join(DIST, 'icons', `icon${size}.png`), makeIconPng(size));
}

const common = {
  bundle: true,
  target: ['chrome114'],
  minify: true,
  sourcemap: false,
  logLevel: 'info',
};

await Promise.all([
  esbuild.build({
    ...common,
    entryPoints: ['src/content/interceptor.ts'],
    outfile: 'dist/interceptor.js',
    format: 'iife',
  }),
  esbuild.build({
    ...common,
    entryPoints: ['src/content/index.ts'],
    outfile: 'dist/content.js',
    format: 'iife',
  }),
  esbuild.build({
    ...common,
    entryPoints: ['src/background/index.ts'],
    outfile: 'dist/background.js',
    format: 'esm',
  }),
  esbuild.build({
    ...common,
    entryPoints: ['src/popup/popup.ts'],
    outfile: 'dist/popup.js',
    format: 'iife',
  }),
]);

fs.copyFileSync(path.join(ROOT, 'manifest.json'), path.join(DIST, 'manifest.json'));
fs.copyFileSync(path.join(ROOT, 'src/popup/popup.html'), path.join(DIST, 'popup.html'));
fs.copyFileSync(path.join(ROOT, 'src/popup/popup.css'), path.join(DIST, 'popup.css'));

console.log('Build complete -> dist/');
