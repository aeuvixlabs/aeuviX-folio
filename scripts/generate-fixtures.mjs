/**
 * Deterministically generates valid, lightweight multi-page PDF fixtures
 * (< 10 MB each) for viewport virtualization, thumbnail, and 60fps scroll tests.
 *
 * Zero external dependencies — writes raw PDF 1.4 objects with exact byte offsets.
 */
import fs from 'node:fs';
import path from 'node:path';

const PAGE_WIDTH = 612; // US Letter width in PDF points (72 DPI)
const PAGE_HEIGHT = 792; // US Letter height in PDF points (72 DPI)

const SECTIONS = [
  'Executive Summary',
  'System Architecture',
  'Coordinate Contract',
  'Rendering Pipeline',
  'Memory Management',
  'Offline Storage Model',
  'Accessibility Review',
  'Verification Notes',
];

function escapePdfText(value) {
  return value.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
}

function buildPageContent(pageNumber, totalPages, docLabel) {
  const sectionIdx = Math.floor((pageNumber - 1) / Math.max(1, Math.ceil(totalPages / SECTIONS.length)));
  const section = SECTIONS[Math.min(sectionIdx, SECTIONS.length - 1)];
  const progressRatio = pageNumber / totalPages;
  const barWidth = Math.round(484 * progressRatio);

  // Use a subtle architectural drafting accent and clean typography layout
  const lines = [
    // White page background frame & top hairline
    'q',
    '0.91 0.93 0.96 rg',
    '48 730 516 26 re f',
    '0.11 0.31 0.85 rg',
    '48 754 516 2 re f',

    // Header label
    '0.07 0.09 0.15 rg',
    'BT /F2 9 Tf 60 740 Td (' + escapePdfText(`${docLabel}  |  ${section}`) + ') Tj ET',
    'BT /F2 9 Tf 488 740 Td (' + escapePdfText(`Page ${pageNumber} of ${totalPages}`) + ') Tj ET',

    // Large page index title
    '0.07 0.09 0.15 rg',
    'BT /F2 26 Tf 48 684 Td (' + escapePdfText(`Sheet ${String(pageNumber).padStart(3, '0')}`) + ') Tj ET',
    '0.35 0.40 0.47 rg',
    'BT /F1 11 Tf 48 662 Td (' + escapePdfText(`${section} — Local PDFium Rendering Verification Fixture (612 x 792 pt)`) + ') Tj ET',

    // Progress rule across document
    '0.89 0.91 0.94 rg',
    '48 640 484 5 re f',
    '0.11 0.31 0.85 rg',
    `48 640 ${barWidth} 5 re f`,

    // Coordinate calibration grid (verifies exact 72 DPI bottom-left origin transforms)
    '0.85 0.88 0.92 RG',
    '0.5 w',
  ];

  // Draw clean geometric grid lines inside box [48, 380, 516, 224]
  for (let x = 48; x <= 564; x += 64.5) {
    lines.push(`${x.toFixed(1)} 380 m ${x.toFixed(1)} 604 l S`);
  }
  for (let y = 380; y <= 604; y += 56) {
    lines.push(`48 ${y.toFixed(1)} m 564 ${y.toFixed(1)} l S`);
  }

  // Outer border for grid
  lines.push('0.64 0.69 0.76 RG 0.9 w 48 380 516 224 re S');

  // Vector wave / schematic bars unique to each page so scrolling visibly differentiates pages
  lines.push('0.11 0.31 0.85 rg');
  const barCount = 12;
  const chartLeft = 72;
  const chartWidth = 468;
  const slotWidth = chartWidth / barCount;
  for (let i = 0; i < barCount; i++) {
    const phase = (pageNumber * 0.47 + i * 0.73);
    const height = Math.round(36 + (Math.sin(phase) * 0.5 + 0.5) * 124);
    const bx = (chartLeft + i * slotWidth + 6).toFixed(1);
    const bw = (slotWidth - 12).toFixed(1);
    lines.push(`${bx} 404 ${bw} ${height} re f`);
  }

  // Grid origin callout labels (72 DPI bottom-left reference)
  lines.push('0.35 0.40 0.47 rg');
  lines.push('BT /F1 8 Tf 52 388 Td (Origin reference: x=48pt, y=380pt) Tj ET');
  lines.push('BT /F1 8 Tf 440 590 Td (Upper-right: x=564pt, y=604pt) Tj ET');

  // Structured specification prose rows
  lines.push('0.15 0.20 0.28 rg');
  const paragraphs = [
    'Viewport Windowing: Only pages intersecting the scroll viewport plus one buffer page above',
    'and one buffer page below are rasterized by PDFium WebAssembly inside a dedicated worker.',
    '',
    'Coordinate Contract: All pointer hits, overlays, and selection rects transform between',
    'top-left canvas pixels and bottom-left 72 DPI PDF points through src/coords/index.ts.',
    '',
    `Deterministic Checksum Seed: page=${pageNumber}; total=${totalPages}; mediaBox=[0, 0, ${PAGE_WIDTH}, ${PAGE_HEIGHT}].`,
    'This document contains pure vector drawing operators and standard PDF Type1 fonts so it',
    'stays compact (< 10 MB) while exercising real PDFium path, text, and bitmap rasterization.',
  ];

  let cursorY = 342;
  for (const line of paragraphs) {
    if (line.length > 0) {
      lines.push(`BT /F1 10.5 Tf 48 ${cursorY} Td (${escapePdfText(line)}) Tj ET`);
    }
    cursorY -= 17;
  }

  // Three-column technical metadata table
  lines.push('0.95 0.96 0.98 rg 48 112 516 58 re f');
  lines.push('0.82 0.85 0.90 RG 0.75 w 48 112 516 58 re S');
  lines.push('220 112 m 220 170 l S');
  lines.push('392 112 m 392 170 l S');

  lines.push('0.35 0.40 0.47 rg');
  lines.push('BT /F2 8 Tf 62 152 Td (PAGE SIZE) Tj ET');
  lines.push('BT /F2 8 Tf 234 152 Td (SECTION INDEX) Tj ET');
  lines.push('BT /F2 8 Tf 406 152 Td (RENDER PROFILE) Tj ET');

  lines.push('0.07 0.09 0.15 rg');
  lines.push('BT /F2 12 Tf 62 128 Td (612 x 792 pt) Tj ET');
  lines.push(`BT /F2 12 Tf 234 128 Td (${escapePdfText(`0${sectionIdx + 1} / 0${SECTIONS.length}`)}) Tj ET`);
  lines.push('BT /F2 12 Tf 406 128 Td (72 DPI Base) Tj ET');

  // Footer rule
  lines.push('0.82 0.85 0.90 RG 0.75 w 48 56 m 564 56 l S');
  lines.push('0.42 0.47 0.54 rg');
  lines.push('BT /F1 8.5 Tf 48 40 Td (Folio Local PDF Studio — Bundled Offline Fixture) Tj ET');
  lines.push(`BT /F1 8.5 Tf 514 40 Td (${escapePdfText(`${pageNumber} / ${totalPages}`)}) Tj ET`);
  lines.push('Q');

  return lines.join('\n');
}

function generatePdf(totalPages, title, docLabel) {
  const objects = [];
  const addObject = (body) => {
    objects.push(body);
    return objects.length; // 1-based PDF object id
  };

  // Reserve catalog (1), pages (2), fonts (3, 4), info (5)
  const catalogId = addObject('');
  const pagesId = addObject('');
  const fontRegularId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const infoId = addObject(
    `<< /Title (${escapePdfText(title)}) /Producer (Folio Fixture Generator) /Creator (Folio Local PDF Studio) >>`
  );

  const pageIds = [];
  for (let i = 1; i <= totalPages; i++) {
    const stream = buildPageContent(i, totalPages, docLabel);
    const streamLength = Buffer.byteLength(stream, 'utf8');
    const contentId = addObject(`<< /Length ${streamLength} >>\nstream\n${stream}\nendstream`);
    const pageId = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> ` +
      `/Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Count ${totalPages} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`;

  // Assemble PDF with exact xref byte offsets
  const chunks = [];
  const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  chunks.push(Buffer.from(header, 'binary'));
  let offset = chunks[0].length;

  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(offset);
    const entry = Buffer.from(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`, 'utf8');
    chunks.push(entry);
    offset += entry.length;
  }

  const xrefStart = offset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\n`;
  xref += `startxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'utf8'));

  return Buffer.concat(chunks);
}

const outDir = path.resolve(process.cwd(), 'public/fixtures');
fs.mkdirSync(outDir, { recursive: true });

const fixtures = [
  { file: 'fixture-100p.pdf', pages: 100, title: 'Folio 100-Page Fixture', label: 'FIXTURE-100P' },
  { file: 'fixture-200p.pdf', pages: 200, title: 'Folio 200-Page Fixture', label: 'FIXTURE-200P' },
];

for (const fixture of fixtures) {
  const buf = generatePdf(fixture.pages, fixture.title, fixture.label);
  const outPath = path.join(outDir, fixture.file);
  fs.writeFileSync(outPath, buf);
  const kb = (buf.length / 1024).toFixed(1);
  if (buf.length >= 10 * 1024 * 1024) {
    throw new Error(`${fixture.file} exceeds 10 MB limit (${buf.length} bytes)`);
  }
  console.log(`Generated ${fixture.file} (${fixture.pages} pages, ${kb} KB)`);
}
