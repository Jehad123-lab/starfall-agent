// Generates Starfall PWA icons (PNG) at build time so the repo stays text-only.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

// Same straight-edge cut-diamond 4-point star as public/favicon.svg and sidebar logo:
// M50 8 L60 40 L92 50 L60 60 L50 92 L40 60 L8 50 L40 40 Z
const STAR_POLY = [
  [50, 8],
  [60, 40],
  [92, 50],
  [60, 60],
  [50, 92],
  [40, 60],
  [8, 50],
  [40, 40],
];

// Ray-casting point-in-polygon check in 0..100 coordinates.
function inPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

const BG = [18, 18, 18]; // #121212 (Shade-DS Base.Surface.1)
const FG = [240, 240, 240]; // #f0f0f0 (Shade-DS Accent.Surface.1)
const SAMPLES = 4;

function png(size, maskable = false) {
  // Maskable icons scale into the central safe zone (max tip radius = 31.5% < 40% safe circle).
  const scale = maskable ? 0.75 : 1;
  const poly = STAR_POLY.map(([x, y]) => [50 + (x - 50) * scale, 50 + (y - 50) * scale]);
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const invTotal = 1 / (SAMPLES * SAMPLES);

  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      let hits = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        const py = ((y + (sy + 0.5) / SAMPLES) / size) * 100;
        for (let sx = 0; sx < SAMPLES; sx++) {
          const px = ((x + (sx + 0.5) / SAMPLES) / size) * 100;
          if (inPolygon(px, py, poly)) hits++;
        }
      }
      const alpha = hits * invTotal;
      const i = row + 1 + x * 4;
      raw[i] = Math.round(BG[0] + (FG[0] - BG[0]) * alpha);
      raw[i + 1] = Math.round(BG[1] + (FG[1] - BG[1]) * alpha);
      raw[i + 2] = Math.round(BG[2] + (FG[2] - BG[2]) * alpha);
      raw[i + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(new URL('../public/icons/', import.meta.url), { recursive: true });
const out = (n, s, m) => writeFileSync(new URL(`../public/icons/${n}`, import.meta.url), png(s, m));
out('icon-192.png', 192);
out('icon-512.png', 512);
out('maskable-512.png', 512, true);
out('apple-touch-icon.png', 180);
console.log('icons generated');
