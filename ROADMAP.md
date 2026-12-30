# Folio Roadmap

Folio ships incrementally with strict local-first guarantees: **zero backend, zero telemetry, zero AGPL/GPL dependencies, and reversible-until-export edits**.

Items intentionally excluded from v0.1–v0.4 (signing, encryption, AcroForms, Markdown→PDF) live here with measurable acceptance criteria.

---

## v0.5 — Everyday Power Workflows (6 features)

### 1. Burned-in Annotation Flattening on Export
- **Why:** Currently Konva annotations persist locally in `localStorage` and display in Folio; users sharing PDFs with Preview or Acrobat often want markups baked directly into the exported PDF.
- **Acceptance criteria:**
  - Export modal offers "Keep editable (local only)" vs. "Flatten annotations into PDF".
  - Highlights, underlines, strikethroughs, ink strokes, notes, and callouts serialize into native PDF annotation objects or vector graphics via `pdf-lib` using `/src/coords`.
  - Round-trip test opens exported PDF in `pdfium.wasm` and confirms non-zero pixel delta inside annotated regions and zero pixel delta outside.

### 2. AcroForm Field Viewing & Filling
- **Why:** Filling tax, HR, and intake forms locally is one of the highest-frequency privacy-sensitive PDF workflows.
- **Acceptance criteria:**
  - Detect and render text inputs, checkboxes, radio groups, and dropdowns (`FPDFDOC_InitFormFillEnvironment` or `pdf-lib` `getForm()`).
  - User values persist in the Command Pattern undo/redo stack and write cleanly back on export.
  - Fixture test fills all 4 field types, exports, reopens, and asserts identical values.

### 3. Batch Multi-Language OCR & Deskew Preprocessing
- **Why:** Skewed mobile scans and bilingual invoices lose recognition accuracy with raw unrotated pixels.
- **Acceptance criteria:**
  - Automatic grayscale + adaptive threshold + minor-angle deskew toggle inside the OCR worker pipeline.
  - Support combined packs (`eng+spa`, `eng+fra`) loaded strictly from self-hosted `/tessdata/`.
  - Word accuracy on a 3°-skewed synthetic fixture improves over baseline with zero visual change (`3 Tr`) to the page pixels.

### 4. Visual Thumbnail Drag-and-Drop Reordering & Multi-Select
- **Why:** Reordering a 30-page packet is faster with pointer drag-and-drop and shift-click bulk delete/rotate than single-page arrows.
- **Acceptance criteria:**
  - Smooth pointer/keyboard drag-and-drop reordering in `ThumbnailSidebar` with live drop indicator.
  - Multi-page selection supports batch Rotate 90° and batch Delete as a single atomic Undo/Redo command.
  - Integration test verifies single `Ctrl+Z` restores an entire multi-page batch delete.

### 5. Page Numbering, Headers/Footers & Watermarks
- **Why:** Legal packets, engineering drafts, and board decks regularly need Bates numbers or diagonal `DRAFT` watermarks.
- **Acceptance criteria:**
  - Configurable header/footer templates (`Page {n} of {total}`, date, custom label) and diagonal opacity-controlled watermark applied via `pdf-lib` on export.
  - Preview renders directly on the Konva `<canvas>` overlay before committing.
  - Fixture test checks exported text extraction contains expected page numbering on every page.

### 6. Native Text Selection Layer (Highlight-to-Copy & Smart Annotate)
- **Why:** Right now users copy full-page text via the Tools dialog; dragging to select a single sentence makes highlighting and copying effortless.
- **Acceptance criteria:**
  - Character bounding boxes fetched lazily on pointer hover/drag from `FPDFText_GetCharBox` and mapped via `/src/coords`.
  - Dragging in Select mode highlights words cleanly on the Konva `<canvas>` with `Ctrl+C` copy and one-click "Highlight selection" / "Redact selection".
  - Works identically on born-digital PDFs and post-OCR scanned PDFs.

---

## v1.0 — Trust, Security & Publishing Suite (6 features)

### 7. Cryptographic Digital Signatures (PAdES / PKCS#12 Local Signing)
- **Why:** Sign contracts locally without uploading private keys or documents to a SaaS signing vendor.
- **Acceptance criteria:**
  - Accepts user-provided `.p12`/`.pfx` certificate (in-memory only, never persisted to disk/OPFS/localStorage) + password, plus drawn/typed visual signature stamp.
  - Computes real CMS/PKCS#7 detached signature over `/ByteRange` via WebCrypto/ASN.1.
  - Verified valid by external OpenSSL / `pdfsig` check in CI against a test certificate.

### 8. Password Encryption & Decryption (AES-256 via `qpdf.wasm`)
- **Why:** Opening password-protected bank/medical PDFs and locking exported files before emailing them.
- **Acceptance criteria:**
  - Prompt for user password when `FPDF_LoadMemDocument` returns error code 4; decrypt in-memory via `qpdf.wasm`.
  - Export dialog offers optional AES-256 password encryption via `qpdf.wasm --encrypt`.
  - CI test encrypts a fixture, confirms `FPDF_LoadMemDocument` rejects empty password, and succeeds with the right password.

### 9. Rasterized Fallback Redaction for Form XObjects & Image XObjects
- **Why:** Today Folio intentionally fails loudly on Form XObjects and Image XObjects to prevent silent leaks.
- **Acceptance criteria:**
  - Offer an explicit opt-in "Flatten & pixel-excise region" mode that rasterizes the affected page region at 300 DPI, overwrites the exact bounding box pixels with solid black, strips the underlying Form/Image XObject, and re-runs the post-redaction leak audit.
  - Default redaction continues to abort loudly unless the user confirms rasterization (clearly warning that text on that page becomes unselectable).
  - `fixture-form-xobject.pdf` test verifies zero recoverable bytes after opt-in rasterized redaction.

### 10. Markdown → PDF Studio
- **Why:** Let engineers and writers draft clean, paginated memos/specs offline and export directly into the PDF editor.
- **Acceptance criteria:**
  - Split-pane Markdown editor (GFM tables, headings, code blocks, lists) rendered locally to vector PDF pages with selectable fonts and printable margins via zero-server layout engine.
  - Opening the generated PDF loads straight into Folio's normal OPFS editing session.
  - Fixture test validates page count, margins, and extractable heading text.

### 11. Side-by-Side PDF Comparison (Visual + Text Diff)
- **Why:** Reviewing revised contracts or specs requires instantly spotting added/removed words and layout shifts.
- **Acceptance criteria:**
  - Open two local PDFs side by side with synchronized scroll and zoom.
  - Highlight changed pixels per page via Web Worker bitmap diff and summarize inserted/deleted text tokens using `FPDFText_GetUnicode`.
  - Zero main-thread stalls on two 50-page comparison fixtures.

### 12. Split-by-Bookmark & Automated Bookmark / TOC Editor
- **Why:** Long reports and manuals need navigable outlines and one-click chapter splitting.
- **Acceptance criteria:**
  - Read existing PDF Outline (`FPDFBookmark_GetFirstChild` / `GetNextSibling`) into a sidebar tree; add, rename, reorder, and delete outline entries.
  - One-click "Split by top-level bookmarks" exports one PDF per chapter into a local folder (File System Access API) or zip download.
  - Round-trip test verifies outline entries survive export and reopen identically.
