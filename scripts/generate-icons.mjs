/**
 * Zero-dependency PNG icon generator for Folio PWA icons.
 * Generates:
 *   - public/icon.svg (crisp vector tab icon)
 *   - public/apple-touch-icon.png (180x180, opaque background)
 *   - public/pwa-192x192.png (192x192, purpose: any)
 *   - public/pwa-512x512.png (512x512, purpose: any)
 *   - public/pwa-maskable-512x512.png (512x512, 15% safe-zone padding, purpose: maskable)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const publicDir = path.resolve(process.cwd(), 'public');
fs.mkdirSync(publicDir, { recursive: true });

// CRC32 table for valid PNG chunks
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, makeChunk('IHDR', ihdr), makeChunk('IDAT', idat), makeChunk('IEND', Buffer.alloc(0))]);
}

function insideRoundedRect(x, y, rx, ry, rw, rh, rad) {
  const cx = Math.max(rx + rad, Math.min(x, rx + rw - rad));
  const cy = Math.max(ry + rad, Math.min(y, ry + rh - rad));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= rad * rad;
}

function renderIcon(size, safePaddingRatio) {
  const rgba = Buffer.alloc(size * size * 4);
  // Deep ink cobalt-slate background (#111827) with subtle vertical sheen
  const pad = size * safePaddingRatio;
  const sheetW = (size - pad * 2) * 0.68;
  const sheetH = (size - pad * 2) * 0.84;
  const sheetX = (size - sheetW) / 2;
  const sheetY = (size - sheetH) / 2;
  const foldSize = sheetW * 0.28;
  const sheetRad = size * 0.045;

  const lineH = Math.max(2, sheetH * 0.055);
  const lineGap = sheetH * 0.125;
  const lineX1 = sheetX + sheetW * 0.18;
  const lineX2Long = sheetX + sheetW * 0.82;
  const lineX2Short = sheetX + sheetW * 0.60;
  const lineYStart = sheetY + sheetH * 0.44;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      // 2x2 supersampling for crisp edges
      let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const x = px + (sx + 0.5) * 0.5;
          const y = py + (sy + 0.5) * 0.5;

          // Full-bleed background (#0F172A -> #1E293B subtle gradient)
          const t = y / size;
          let r = Math.round(17 + t * 13);
          let g = Math.round(24 + t * 17);
          let b = Math.round(39 + t * 22);
          const a = 255;

          // White document sheet with top-right folded corner
          const inSheetBounds = insideRoundedRect(x, y, sheetX, sheetY, sheetW, sheetH, sheetRad);
          const inCutCorner = x > sheetX + sheetW - foldSize && y < sheetY + foldSize && (x - (sheetX + sheetW - foldSize)) > (y - sheetY);

          if (inSheetBounds && !inCutCorner) {
            r = 248;
            g = 250;
            b = 252;

            // Blue accent header bar inside sheet
            if (
              x >= sheetX + sheetW * 0.18 &&
              x <= sheetX + sheetW * 0.56 &&
              y >= sheetY + sheetH * 0.22 &&
              y <= sheetY + sheetH * 0.22 + lineH * 1.4
            ) {
              r = 29;
              g = 78;
              b = 216;
            }

            // Document lines
            for (let li = 0; li < 3; li++) {
              const ly = lineYStart + li * lineGap;
              const endX = li === 2 ? lineX2Short : lineX2Long;
              if (x >= lineX1 && x <= endX && y >= ly && y <= ly + lineH) {
                r = 148;
                g = 163;
                b = 184;
              }
            }
          }

          // Folded triangle flap in crisp cobalt-slate
          const inFoldTri =
            x >= sheetX + sheetW - foldSize &&
            x <= sheetX + sheetW &&
            y >= sheetY &&
            y <= sheetY + foldSize &&
            (x - (sheetX + sheetW - foldSize)) <= (y - sheetY);
          if (inFoldTri) {
            r = 203;
            g = 213;
            b = 225;
          }

          rSum += r;
          gSum += g;
          bSum += b;
          aSum += a;
        }
      }
      const idx = (py * size + px) * 4;
      rgba[idx] = Math.round(rSum / 4);
      rgba[idx + 1] = Math.round(gSum / 4);
      rgba[idx + 2] = Math.round(bSum / 4);
      rgba[idx + 3] = Math.round(aSum / 4);
    }
  }

  return encodePng(size, size, rgba);
}

const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <rect width="64" height="64" rx="14" fill="#111827"/>
  <path d="M18 12h19l9 9v31a3 3 0 0 1-3 3H18a3 3 0 0 1-3-3V15a3 3 0 0 1 3-3Z" fill="#F8FAFC"/>
  <path d="M37 12v9h9" fill="#CBD5E1"/>
  <rect x="21" y="21" width="14" height="4" rx="1" fill="#1D4ED8"/>
  <rect x="21" y="30" width="22" height="2.6" rx="1" fill="#94A3B8"/>
  <rect x="21" y="37" width="22" height="2.6" rx="1" fill="#94A3B8"/>
  <rect x="21" y="44" width="15" height="2.6" rx="1" fill="#94A3B8"/>
</svg>
`;

fs.writeFileSync(path.join(publicDir, 'icon.svg'), iconSvg, 'utf8');
fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), renderIcon(180, 0.08));
fs.writeFileSync(path.join(publicDir, 'pwa-192x192.png'), renderIcon(192, 0.08));
fs.writeFileSync(path.join(publicDir, 'pwa-512x512.png'), renderIcon(512, 0.08));
fs.writeFileSync(path.join(publicDir, 'pwa-maskable-512x512.png'), renderIcon(512, 0.18));
console.log('Generated SVG and PNG PWA icons in public/');
