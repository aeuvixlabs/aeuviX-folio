# Security Policy

Folio is a **zero-backend, local-first** PDF studio. Because users trust Folio with confidential contracts, medical records, and tax filings, we treat **recoverable redacted content** and **unexpected outbound network requests** as **critical security vulnerabilities**.

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `main` / latest release | Yes |
| Older pre-release snapshots | No |

## Critical Vulnerability Classes

Please report any of the following privately before opening a public issue:

1. **Redaction leaks:** Any PDF where redacted text, vector paths, form XObject contents, image pixels, thumbnails, or metadata remain recoverable in raw bytes, FlateDecode streams, or `pdftotext` / PDFium output.
2. **Silent network egress:** Any runtime call to an external origin after the initial asset load (CDNs, analytics, font hosts, or remote OCR language downloads).
3. **XSS / code execution via malformed PDFs:** Crafted PDF metadata, annotation strings, or filenames executing script in the viewer context.
4. **License contamination:** Any dependency introducing AGPL, GPL, SSPL, or EUPL obligations.

## Reporting a Vulnerability

- Use **GitHub Private Vulnerability Reporting** (`Security` tab → `Report a vulnerability`) when available.
- **Do not attach sensitive real-world PDFs** to public issues. If a minimal synthetic fixture reproduces the bug, generate one without personal data.

## Response Targets

- **Acknowledgement:** within 48 hours
- **Triage & severity confirmation:** within 5 business days
- **Fix & regression fixture test:** prioritized immediately for any confirmed redaction leak (shipped with a failing-then-passing Vitest fixture so it cannot regress)
