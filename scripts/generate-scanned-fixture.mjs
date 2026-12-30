/**
 * Generates a real scanned image-only PDF fixture (`/public/fixtures/fixture-scanned.pdf`)
 * with ZERO text operators — every character is rendered solely into a raster PNG image
 * using a crisp deterministic bitmap font so Tesseract.js OCR and invisible text-layer
 * injection (`3 Tr`) can be verified end-to-end offline.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { PDFDocument } from 'pdf-lib';

// Compact 5x7 uppercase + digit + punctuation bitmap font (each row is a 5-bit mask)
const FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  6: ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRgbPng(width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgb.copy(raw, rowStart + 1, y * stride, y * stride + stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function drawText(rgb, width, height, text, startX, startY, scale, color = [20, 24, 32]) {
  let cursorX = startX;
  for (const ch of text.toUpperCase()) {
    const glyph = FONT_5X7[ch] ?? FONT_5X7[' '];
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] !== '1') continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const px = cursorX + gx * scale + sx;
            const py = startY + gy * scale + sy;
            if (px < 0 || py < 0 || px >= width || py >= height) continue;
            const idx = (py * width + px) * 3;
            rgb[idx] = color[0];
            rgb[idx + 1] = color[1];
            rgb[idx + 2] = color[2];
          }
        }
      }
    }
    cursorX += 6 * scale;
  }
}

async function main() {
  const width = 1224;
  const height = 1584;
  const rgb = Buffer.alloc(width * height * 3);

  // Subtle off-white scanned paper background with gentle deterministic grain
  for (let i = 0; i < width * height; i++) {
    const x = i % width;
    const y = (i / width) | 0;
    const grain = ((x * 37 + y * 17) & 3) - 1;
    const base = 248 + grain;
    rgb[i * 3] = base;
    rgb[i * 3 + 1] = base;
    rgb[i * 3 + 2] = Math.min(255, base - 2);
  }

  // Thin crisp header rule
  for (let y = 190; y < 194; y++) {
    for (let x = 96; x < width - 96; x++) {
      const idx = (y * width + x) * 3;
      rgb[idx] = 30;
      rgb[idx + 1] = 41;
      rgb[idx + 2] = 59;
    }
  }

  drawText(rgb, width, height, 'INVOICE 2026-042', 100, 105, 8, [15, 23, 42]);
  drawText(rgb, width, height, 'SCANNED DOCUMENT FIXTURE', 100, 240, 5, [30, 41, 59]);
  drawText(rgb, width, height, 'VENDOR: ACME ARCHIVE SYSTEMS', 100, 340, 5, [15, 23, 42]);
  drawText(rgb, width, height, 'TOTAL DUE: 4820.50 USD', 100, 440, 6, [15, 23, 42]);
  drawText(rgb, width, height, 'REFERENCE CODE: FOLIO OCR TEST', 100, 560, 5, [30, 41, 59]);
  drawText(rgb, width, height, 'THIS PAGE CONTAINS ONLY PIXELS.', 100, 680, 4, [51, 65, 85]);
  drawText(rgb, width, height, 'RUN OFFLINE OCR TO SEARCH TEXT.', 100, 745, 4, [51, 65, 85]);

  const pngBytes = encodeRgbPng(width, height, rgb);
  const doc = await PDFDocument.create({ updateMetadata: false });
  const pngImage = await doc.embedPng(pngBytes);
  const page = doc.addPage([612, 792]);
  page.drawImage(pngImage, {
    x: 0,
    y: 0,
    width: 612,
    height: 792,
  });

  const outPath = path.resolve(process.cwd(), 'public/fixtures/fixture-scanned.pdf');
  const pdfBytes = await doc.save({ useObjectStreams: false });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, pdfBytes);
  console.log(`Generated ${path.relative(process.cwd(), outPath)} (${(pdfBytes.length / 1024).toFixed(1)} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
