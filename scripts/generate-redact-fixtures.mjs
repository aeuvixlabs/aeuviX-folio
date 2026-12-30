/**
 * Generates dedicated redaction verification fixtures (< 1 MB each):
 *   1. public/fixtures/fixture-redact.pdf
 *      - Populated Info metadata + XMP metadata packet
 *      - Secret text & vector shapes inside a clearly labeled redaction box
 *      - Safe non-secret text outside the redaction box that must survive redaction
 *   2. public/fixtures/fixture-form-xobject.pdf
 *      - Secret text wrapped inside a PDF Form XObject (/Subtype /Form)
 *      - Used to verify that redaction FAILS LOUDLY instead of silently leaking
 */
import fs from 'node:fs';
import path from 'node:path';

function escapePdf(str) {
  return str.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
}

function assemblePdf(objects, catalogId, infoId) {
  const chunks = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary')];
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

function buildRedactFixture() {
  const objects = [];
  const add = (body) => {
    objects.push(body);
    return objects.length;
  };

  const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Confidential Audit Memo</rdf:li></rdf:Alt></dc:title>
<dc:creator><rdf:Seq><rdf:li>Jane Doe (Internal)</rdf:li></rdf:Seq></dc:creator>
</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

  const xmpId = add(`<< /Type /Metadata /Subtype /XML /Length ${Buffer.byteLength(xmp, 'utf8')} >>\nstream\n${xmp}\nendstream`);
  const pagesId = add('');
  const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R /Metadata ${xmpId} 0 R >>`);
  const fontRegId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const infoId = add(
    '<< /Title (Confidential Audit Memo) /Author (Jane Doe) /Subject (Internal Review) ' +
      '/Keywords (secret,ssn,omega) /Creator (Folio Test Suite) /Producer (Folio Generator) ' +
      '/CreationDate (D:20261230090000Z) /ModDate (D:20261230090000Z) >>'
  );

  // Page 1 content: safe text outside [60, 490, 480, 120] and secret text + vector path INSIDE [60, 490, 480, 120]
  const page1Stream = [
    'q',
    '0.07 0.09 0.15 rg',
    'BT /F2 20 Tf 60 720 Td (' + escapePdf('Redaction Verification Fixture') + ') Tj ET',
    '0.35 0.40 0.47 rg',
    'BT /F1 11 Tf 60 695 Td (' + escapePdf('PUBLIC HEADER: This sentence sits outside the redaction zone and must survive.') + ') Tj ET',

    // Vector path strictly INSIDE target redaction zone [60, 490, 480, 120]
    '0.98 0.92 0.92 rg',
    '72 502 456 96 re f',
    '0.75 0.12 0.22 RG 1.2 w',
    '80 510 18 18 re S',
    '80 510 m 98 528 l S',

    // Secret text objects strictly inside target redaction zone
    '0.07 0.09 0.15 rg',
    'BT /F2 13 Tf 112 560 Td (' + escapePdf('CONFIDENTIAL-SSN-999-88-7777') + ') Tj ET',
    'BT /F1 11 Tf 112 534 Td (' + escapePdf('PROJECT-OMEGA-KEY: ALPHA-7429-DELTA') + ') Tj ET',

    // Safe footer well below redaction zone
    '0.20 0.25 0.33 rg',
    'BT /F1 11 Tf 60 320 Td (' + escapePdf('PUBLIC FOOTER: Keep this readable text intact after export.') + ') Tj ET',
    'BT /F1 10 Tf 60 296 Td (' + escapePdf('Suggested redaction box: x=60..540 pt, y=490..610 pt (PDF user space).') + ') Tj ET',
    'Q',
  ].join('\n');

  const c1Id = add(`<< /Length ${Buffer.byteLength(page1Stream, 'utf8')} >>\nstream\n${page1Stream}\nendstream`);
  const p1Id = add(
    `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] ` +
      `/Resources << /Font << /F1 ${fontRegId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${c1Id} 0 R >>`
  );

  // Page 2 for multi-page undo/redo/rotate/delete integration tests
  const page2Stream = [
    'q',
    '0.07 0.09 0.15 rg',
    'BT /F2 18 Tf 60 720 Td (' + escapePdf('Sheet 2 — Rotation & Page Stack Target') + ') Tj ET',
    '0.35 0.40 0.47 rg',
    'BT /F1 11 Tf 60 692 Td (' + escapePdf('Used by the integration test: open, rotate, delete, undo x2, export, reopen.') + ') Tj ET',
    '0.11 0.31 0.85 rg',
    '60 640 492 4 re f',
    'Q',
  ].join('\n');
  const c2Id = add(`<< /Length ${Buffer.byteLength(page2Stream, 'utf8')} >>\nstream\n${page2Stream}\nendstream`);
  const p2Id = add(
    `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] ` +
      `/Resources << /Font << /F1 ${fontRegId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${c2Id} 0 R >>`
  );

  objects[pagesId - 1] = `<< /Type /Pages /Count 2 /Kids [${p1Id} 0 R ${p2Id} 0 R] >>`;
  return assemblePdf(objects, catalogId, infoId);
}

function buildFormXObjectFixture() {
  const objects = [];
  const add = (body) => {
    objects.push(body);
    return objects.length;
  };

  const pagesId = add('');
  const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  const fontRegId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const infoId = add('<< /Title (Form XObject Redaction Guard Test) >>');

  // Form XObject holding sensitive text inside [0 0 360 120]
  const formStream = [
    'q',
    '0.95 0.92 0.85 rg 0 0 360 100 re f',
    '0.07 0.09 0.15 rg',
    'BT /F2 12 Tf 18 62 Td (' + escapePdf('FORM-XOBJECT-SECRET-DO-NOT-LEAK') + ') Tj ET',
    'BT /F1 10 Tf 18 38 Td (' + escapePdf('Nested inside PDF Form XObject (/Subtype /Form).') + ') Tj ET',
    'Q',
  ].join('\n');

  const formObjId = add(
    `<< /Type /XObject /Subtype /Form /BBox [0 0 360 100] ` +
      `/Resources << /Font << /F1 ${fontRegId} 0 R /F2 ${fontBoldId} 0 R >> >> ` +
      `/Length ${Buffer.byteLength(formStream, 'utf8')} >>\nstream\n${formStream}\nendstream`
  );

  const pageStream = [
    'q',
    '0.07 0.09 0.15 rg',
    'BT /F2 18 Tf 60 720 Td (' + escapePdf('Form XObject Safety Test') + ') Tj ET',
    'BT /F1 11 Tf 60 692 Td (' + escapePdf('Drawing a redaction box over the box below MUST fail loudly.') + ') Tj ET',
    'q 1 0 0 1 60 510 cm /Fm1 Do Q',
    'Q',
  ].join('\n');

  const contentId = add(`<< /Length ${Buffer.byteLength(pageStream, 'utf8')} >>\nstream\n${pageStream}\nendstream`);
  const pageId = add(
    `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] ` +
      `/Resources << /Font << /F1 ${fontRegId} 0 R /F2 ${fontBoldId} 0 R >> /XObject << /Fm1 ${formObjId} 0 R >> >> ` +
      `/Contents ${contentId} 0 R >>`
  );

  objects[pagesId - 1] = `<< /Type /Pages /Count 1 /Kids [${pageId} 0 R] >>`;
  return assemblePdf(objects, catalogId, infoId);
}

const outDir = path.resolve(process.cwd(), 'public/fixtures');
fs.mkdirSync(outDir, { recursive: true });

for (const [name, buf] of [
  ['fixture-redact.pdf', buildRedactFixture()],
  ['fixture-form-xobject.pdf', buildFormXObjectFixture()],
]) {
  fs.writeFileSync(path.join(outDir, name), buf);
  console.log(`Generated ${name} (${(buf.length / 1024).toFixed(1)} KB)`);
}
