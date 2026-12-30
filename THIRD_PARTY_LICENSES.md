# Third-Party Licenses

Folio (by **aeuvixlabs**, `aeuvix.xyz`) is distributed under **MIT + Commons Clause v1.0** (source-available, not for resale as a product or PDF-as-a-service). All third-party dependencies intentionally exclude AGPL, GPL, SSPL, and EUPL licenses. Run `npm run check:licenses` at any time to verify compliance across all installed packages.

| Package / Asset | License | Purpose |
| :--- | :--- | :--- |
| `@embedpdf/pdfium` | MIT | JavaScript bindings and WebAssembly build wrapper for PDFium |
| PDFium binary (`public/wasm/pdfium.wasm`) | BSD-3-Clause | Core PDF parsing, object editing, and rasterization engine |
| `konva` | MIT | Canvas-based interactive annotation, search highlight, and redaction overlay |
| `pdf-lib` | MIT | Page reorder/rotate/delete, merge/split, `Tr 3` OCR injection, and metadata stripping |
| `tesseract.js` / `tesseract.js-core` (`public/tesseract/*`) | Apache-2.0 | Offline Web Worker OCR engine and LSTM WebAssembly runtime |
| `@tesseract.js-data/eng` (`public/tessdata/eng.traineddata.gz`) | Apache-2.0 / MIT | Bundled English OCR language pack (no CDN downloads) |
| `@neslinesli93/qpdf-wasm` (`public/wasm/qpdf.*`) | ISC (QPDF: Apache-2.0) | Self-hosted QPDF WebAssembly stream & object-stream optimizer |
| `react` / `react-dom` | MIT | User interface runtime |
| `lucide-react` | ISC | Interface affordance icons |
| `@fontsource/plus-jakarta-sans` | OFL-1.1 | Locally bundled display and UI typeface |
| `@fontsource/ibm-plex-mono` | OFL-1.1 | Locally bundled monospace tabular-numeral typeface |
| `tailwindcss` / `@tailwindcss/vite` | MIT | Utility-first styling framework |
| `vite` / `@vitejs/plugin-react` | MIT | Development server and bundler |
| `vite-plugin-pwa` / `workbox-*` | MIT | Service worker generation and Web App Manifest integration |
| `vitest` | MIT | Unit and fixture verification test runner |
| `typescript` | Apache-2.0 | Static type checking |

## Why PDFium instead of MuPDF / AGPL engines?

PDFium is BSD-3-Clause licensed and powers PDF rendering in Chromium. Using PDFium WebAssembly avoids AGPL/GPL copyleft dependencies in our dependency tree, allowing aeuvixlabs to license Folio cleanly under **MIT + Commons Clause v1.0** without third-party copyleft entanglement.
