# Folio — Local PDF Studio

A tool from **[aeuvixlabs](https://aeuvix.xyz)** (`aeuvix.xyz`).

A local-first web PDF viewer and editor built with **React + TypeScript + Vite + Tailwind CSS**, **PDFium WebAssembly**, **Tesseract.js (offline)**, **QPDF WebAssembly**, **Konva**, and **pdf-lib**. Zero backend, zero telemetry, zero uploads, and zero network calls after initial asset load.

![Folio local PDF viewer preview](docs/screenshots/viewer-preview.jpg)

> **Honest ceiling:** Designed for PDFs up to **~150 MB / 300 pages**; larger files may hit browser RAM or canvas backing-store limits.

---

## Why No Server?

Most web PDF tools ask you to upload contracts, tax records, medical forms, and internal specs to a cloud bucket just to view, OCR, or redact them. Folio runs 100% inside your browser:

- **Privacy by architecture:** No upload endpoint, no account system, no analytics, and no cloud OCR.
- **Fast local rendering:** A dedicated Web Worker initializes `pdfium.wasm` once and transfers `ImageBitmap`s zero-copy to `<canvas>`.
- **Full offline PWA:** After the first visit, the Service Worker precaches the app shell, local fonts, `pdfium.wasm`, `qpdf.wasm`, `tesseract-core-lstm.wasm.js`, `eng.traineddata.gz`, and all fixtures.
- **Clean dependency licensing:** Third-party dependencies are strictly MIT / Apache-2.0 / BSD-3-Clause / ISC — CI rejects any AGPL, GPL, SSPL, or EUPL package. Folio itself is licensed under **MIT + Commons Clause** (see [License](#license) below).

---

## Feature Matrix

### Implemented

| Capability | Status | Details |
| :--- | :--- | :--- |
| Local drag-and-drop & file picker | Implemented | `ArrayBuffer` transferred straight to PDFium Web Worker |
| PDFium WebAssembly rendering | Implemented | BSD-3-Clause engine served from `/wasm/pdfium.wasm` |
| Virtualized viewport & thumbnails | Implemented | Renders visible pages + 1 buffer page above/below; 60fps target on 200p fixture |
| Single coordinate contract | Implemented | `src/coords/index.ts` tested at zoom `1.0`, `1.5`, `2.0` + rotations; zero inline DPI math |
| OPFS session + Command stack | Implemented | Undo/redo for rotate, delete, reorder, annotations; OPFS cleared after export |
| Konva `<canvas>` annotation overlay | Implemented | Highlight, underline, strikethrough, ink, sticky note, callout, redaction boxes (never in DOM) |
| True destructive redaction | Implemented | Removes PDFium text/path/shading objects, strips & garbage-collects Info/XMP metadata, self-audits bytes |
| Offline OCR (Web Worker) | Implemented | Self-hosted `tesseract.js` LSTM core + `eng.traineddata.gz`, progress events, cancel, Undo OCR |
| Invisible searchable text injection (`Tr 3`) | Implemented | Maps Tesseract bboxes via `/src/coords` into `pdf-lib` `3 Tr` streams; verified pixel-identical (`0` changed pixels) |
| In-app `Ctrl+F` text search & copy | Implemented | PDFium `FPDFText_GetUnicode` search with Konva highlight rects & one-click page text copy |
| Merge & Split PDFs | Implemented | `pdf-lib` multi-file append & range extraction (`1-3, 5`) |
| Compress PDF | Implemented | Browser JPEG image downsampling + self-hosted `qpdf.wasm` stream/object-stream compression |
| Export page → PNG / JPEG | Implemented | PDFium snapshot rasterization at 1× / 2× / 3× scale |
| File System Access API export | Implemented | Direct save picker when supported, `<a download>` fallback otherwise |
| Offline PWA + COOP/COEP | Implemented | Precaches shell + all WASM binaries + English OCR pack; `window.crossOriginIsolated === true` |
| License gate & CI pipeline | Implemented | Rejects AGPL/GPL/SSPL/EUPL in `npm run check:licenses` and GitHub Actions |

### Planned (see [ROADMAP.md](ROADMAP.md))

- **v0.5:** Burned-in annotation flattening, AcroForm viewing & filling, multi-language batch OCR & deskew, drag-and-drop thumbnail multi-select, headers/footers/watermarks, native drag text selection.
- **v1.0:** Cryptographic digital signatures (PAdES/PKCS#12), AES-256 password encryption/decryption (`qpdf.wasm`), opt-in rasterized Form/Image XObject redaction, Markdown→PDF studio, side-by-side PDF comparison, bookmark/outline editor.

### Known Limitations

1. **File size & page ceiling:** Designed for PDFs up to **~150 MB / 300 pages**. Larger documents may exhaust tab WASM heap or trigger browser canvas allocation limits.
2. **Redaction caveats (never silently leaks):**
   - **Form XObjects (`/Subtype /Form`)** abort loudly with `RedactionUnsupportedError` because shared XObjects cannot be safely rewritten across pages without full stream garbage collection (verify with `fixture-form-xobject.pdf`).
   - **Image XObjects (`/Subtype /Image`)** abort loudly rather than hiding pixels beneath a black box.
   - **Whole text-run granularity:** PDFium removes intersecting `FPDF_PAGEOBJ_TEXT` objects completely so zero bytes survive in the stream.
   - **Test environment:** Automated redaction verification runs real `pdfium.wasm` extraction, object enumeration, `zlib.inflateSync` FlateDecode stream scanning, and `pdf-lib` metadata checks inside Vitest.
3. **OCR caveats:**
   - Only English (`eng.traineddata.gz`) is bundled by default to keep initial precache compact. Additional languages must be self-hosted (see below) — Folio never falls back to a public CDN.
   - Standard Helvetica (`WinAnsi`) encoding is used for the invisible `Tr 3` layer; non-Latin scripts require embedding a matching Unicode font subset in a future release.
4. **Compression caveats:**
   - Image downsampling currently targets embedded `DCTDecode` (JPEG) Image XObjects. Flate/JBIG2/JPX images are left untouched so visual fidelity is never corrupted; `qpdf.wasm` handles structural/object-stream compression for all PDFs.

---

## How We Verify No-Server

Every release guarantees zero runtime backend calls. You can verify this yourself in 60 seconds:

1. **Browser Network tab check:** Build & preview (`npm run build && npm run preview`), open `http://localhost:4173`, wait for initial load, clear DevTools → **Network**, then open `fixture-200p.pdf`, scroll, zoom, annotate, search (`Ctrl+F`), run OCR on `fixture-scanned.pdf`, compress, and export — confirm **0 outbound requests** fire.
2. **Airplane / Offline reload check:** Enable **Offline** in DevTools → **Network**, reload the page, and verify the app shell boots and every bundled fixture opens and renders cleanly from the Service Worker cache.
3. **Cross-origin isolation check:** Run `window.crossOriginIsolated` in DevTools Console — returns `true` (`COOP: same-origin` + `COEP: require-corp`).
4. **Static source audit:** Run:
   ```bash
   grep -rnIE 'https?://' src/
   ```
   Confirms zero hard-coded external endpoints anywhere in application code.
5. **Reversible-until-export check:** Undo/redo reverts page rotations, deletions, reorders, annotations, and OCR text layers against the working copy in OPFS without modifying the user's source file until explicit export.

---

## How to Add OCR Languages

Folio never downloads Tesseract models from third-party CDNs. To enable another language (e.g., Spanish `spa`, French `fra`, German `deu`):

1. Install or obtain the matching Tesseract 4/5 LSTM traineddata file (for example `@tesseract.js-data/spa` which is Apache-2.0/MIT):
   ```bash
   npm install --save-exact @tesseract.js-data/spa
   ```
2. Copy `<lang>.traineddata.gz` into `public/tessdata/`:
   ```bash
   cp node_modules/@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz public/tessdata/
   ```
3. (Optional) Add the copy entry to `scripts/copy-assets.mjs` so `npm run sync:assets` keeps it in sync.
4. Rebuild (`npm run build`) so Workbox precaches the file for offline use. Missing packs fail loudly with `OcrLanguageMissingError` instead of contacting a CDN.

---

## Reproducible Build

```bash
# Exact clean reproducible production build & full verification suite
npm ci && npm run sync:assets && npm run check:licenses && npm run lint && npm test && npm run build
```

Verify binary integrity after `npm run sync:assets` via the generated checksums in `public/wasm/*.sha256`.

---

## Bundled Test Fixtures

| Fixture | Size | Purpose |
| :--- | :--- | :--- |
| `public/fixtures/fixture-100p.pdf` | ~298 KB | 100-page virtualization & memory benchmark |
| `public/fixtures/fixture-200p.pdf` | ~595 KB | 200-page 60fps smooth-scroll stress test |
| `public/fixtures/fixture-redact.pdf` | ~2.7 KB | Destructive redaction test (secrets, vector paths, Info + XMP metadata) |
| `public/fixtures/fixture-form-xobject.pdf` | ~1.4 KB | Loud Form XObject refusal safety test |
| `public/fixtures/fixture-scanned.pdf` | ~28 KB | Image-only scan (zero text operators) for offline OCR + `Tr 3` pixel-diff tests |

---

## Deployment

### Cloudflare Pages (Recommended)

`public/_headers` automatically sets `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Configure these GitHub secrets to deploy on pushes to `main` via `.github/workflows/ci.yml`:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_PROJECT_NAME`

---

## License

Folio is built by **[aeuvixlabs](https://aeuvix.xyz)** (`aeuvix.xyz`) and is released under **MIT + Commons Clause v1.0** — see [LICENSE](LICENSE) and [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

**Why Commons Clause?** We are being upfront about it: we added the Commons Clause to prevent people from slapping a different UI and logo on top of Folio and selling it as a "PDF-as-a-service" product. You are free to inspect, learn from, self-host, fork, and modify Folio for personal or internal use, and we continue to keep every third-party dependency strictly free of AGPL/GPL/SSPL/EUPL copyleft terms. Note that because of the Commons Clause restriction on selling the software as a product or service, Folio is **source-available** rather than OSI-approved open source.

## Community & Governance

- [ROADMAP.md](ROADMAP.md) — v0.5 & v1.0 feature milestones with acceptance criteria
- [CONTRIBUTING.md](CONTRIBUTING.md) — local setup & PR checklist
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — Contributor Covenant v2.1
- [SECURITY.md](SECURITY.md) — private vulnerability disclosure (redaction leaks = critical)
- [LICENSE](LICENSE) & [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) — MIT + Commons Clause license & dependency audit
