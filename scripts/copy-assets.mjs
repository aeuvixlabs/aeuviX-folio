/**
 * Syncs binary WebAssembly and Tesseract language pack assets from node_modules
 * into public/ so they are served same-origin and precached by the service worker.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const copies = [
  {
    src: path.join(root, 'node_modules/@embedpdf/pdfium/dist/pdfium.wasm'),
    dest: path.join(root, 'public/wasm/pdfium.wasm'),
    writeSha: true,
  },
  {
    src: path.join(root, 'node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm'),
    dest: path.join(root, 'public/wasm/qpdf.wasm'),
    writeSha: true,
  },
  {
    src: path.join(root, 'node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.js'),
    dest: path.join(root, 'public/wasm/qpdf.js'),
    writeSha: false,
  },
  {
    src: path.join(root, 'node_modules/tesseract.js/dist/worker.min.js'),
    dest: path.join(root, 'public/tesseract/worker.min.js'),
    writeSha: false,
  },
  {
    src: path.join(root, 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js'),
    dest: path.join(root, 'public/tesseract/tesseract-core-lstm.wasm.js'),
    writeSha: false,
  },
  {
    src: path.join(root, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
    dest: path.join(root, 'public/tessdata/eng.traineddata.gz'),
    writeSha: false,
  },
];

for (const item of copies) {
  if (!fs.existsSync(item.src)) {
    throw new Error(`Missing source asset: ${item.src}. Run npm install first.`);
  }
  fs.mkdirSync(path.dirname(item.dest), { recursive: true });
  fs.copyFileSync(item.src, item.dest);
  const bytes = fs.readFileSync(item.dest);
  if (item.writeSha) {
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    fs.writeFileSync(`${item.dest}.sha256`, `${hash}  ${path.basename(item.dest)}\n`, 'utf8');
  }
  console.log(`Synced ${path.relative(root, item.dest)} (${(bytes.length / 1024 / 1024).toFixed(2)} MB)`);
}
