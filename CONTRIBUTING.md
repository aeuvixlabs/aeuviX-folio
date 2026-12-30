# Contributing to Folio

Thanks for contributing to Folio — a local-first, zero-backend PDF studio scaffold.

## Architectural Rules

1. **Zero network calls after load.** Do not add external CDNs, remote fonts, analytics, telemetry, or cloud OCR endpoints. Every runtime asset must be served from this repository and precached by the service worker.
2. **Single coordinate contract.** All conversions between canvas pixels (top-left origin, CSS or backing-store DPR) and PDF user-space points (72 DPI, bottom-left origin) must go through `src/coords/index.ts`. Do not duplicate DPI, zoom, or Y-flip arithmetic in components or workers.
3. **Permissive licenses only.** Every dependency must pass `npm run check:licenses`. AGPL, GPL, SSPL, and EUPL packages are rejected in CI.
4. **Stay within the editing scope.** Keep viewer primitives clean and well-tested before introducing annotation or text editing layers.

## Local Development

```bash
npm install
npm run sync:assets       # Copies pdfium.wasm and eng.traineddata.gz into public/
npm run generate:fixtures # Regenerates 100-page & 200-page test PDFs (< 10 MB each)
npm run dev               # Starts Vite dev server with COOP/COEP headers on :3000
```

## Verification Before Opening a PR

```bash
npm run check:licenses
npm run lint
npm test
npm run build
```

## Offline & Network Verification

1. Run `npm run build && npm run preview`.
2. Open DevTools → **Network** and load the app once (the service worker precaches the shell, fonts, `pdfium.wasm`, `eng.traineddata.gz`, and both sample fixtures).
3. Clear the Network log, open a PDF or click the 200-page fixture, scroll, zoom, and switch thumbnails — confirm **zero** network requests occur during use.
4. Toggle **Offline** in DevTools → **Network** and reload the page — confirm the app boots and renders PDFs completely offline.
