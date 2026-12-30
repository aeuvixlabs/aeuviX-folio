import { PDFDocument, PDFName, PDFRawStream, PDFStream } from 'pdf-lib';

export interface MergePdfInput {
  name: string;
  bytes: Uint8Array;
}

export interface CompressOptions {
  /** Target max width/height in pixels when downsampling embedded images. */
  maxImageDimension?: number;
  /** JPEG re-encoding quality in range [0.35, 0.92]. */
  jpegQuality?: number;
  /** Whether to run self-hosted qpdf.wasm stream & object optimization. */
  useQpdf?: boolean;
}

export interface CompressReport {
  bytes: Uint8Array;
  originalBytes: number;
  compressedBytes: number;
  savedBytes: number;
  savedPercent: number;
  downsampledImages: number;
  qpdfApplied: boolean;
  note: string;
}

/**
 * Merges multiple PDF files in order into a single PDF document using `pdf-lib`.
 */
export async function mergePdfDocuments(inputs: MergePdfInput[]): Promise<{
  bytes: Uint8Array;
  pageCount: number;
}> {
  if (inputs.length === 0) {
    throw new Error('Select at least one PDF to merge.');
  }
  const merged = await PDFDocument.create({ updateMetadata: false });
  let totalPages = 0;

  for (const item of inputs) {
    const src = await PDFDocument.load(item.bytes, { updateMetadata: false });
    const indices = src.getPageIndices();
    const pages = await merged.copyPages(src, indices);
    for (const page of pages) {
      merged.addPage(page);
      totalPages += 1;
    }
  }

  const bytes = await merged.save({ useObjectStreams: true });
  return { bytes, pageCount: totalPages };
}

/**
 * Parses a human-friendly 1-based page range string like `"1-3, 5, 7-9"` into
 * sorted, unique 0-based page indices clamped to `[0, pageCount - 1]`.
 */
export function parsePageRanges(spec: string, pageCount: number): number[] {
  const cleaned = spec.trim();
  if (!cleaned) {
    throw new Error('Enter at least one page or range (for example: 1-3, 5).');
  }
  const result = new Set<number>();
  const parts = cleaned.split(',');

  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) continue;
    const match = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) {
      throw new Error(`Invalid page range "${part}". Use numbers and hyphens like "1-3, 5".`);
    }
    const start = Number.parseInt(match[1], 10);
    const end = match[2] ? Number.parseInt(match[2], 10) : start;
    if (start < 1 || end < 1 || start > pageCount || end > pageCount) {
      throw new Error(
        `Page range "${part}" is out of bounds for a ${pageCount}-page document.`
      );
    }
    const lo = Math.min(start, end);
    const hi = Math.max(start, end);
    for (let p = lo; p <= hi; p++) {
      result.add(p - 1);
    }
  }

  if (result.size === 0) {
    throw new Error('No pages matched the specified range.');
  }
  return Array.from(result).sort((a, b) => a - b);
}

/**
 * Extracts the selected 0-based page indices into a new PDF document via `pdf-lib`.
 */
export async function splitPdfByIndices(
  sourceBytes: Uint8Array,
  pageIndices: number[]
): Promise<Uint8Array> {
  if (pageIndices.length === 0) {
    throw new Error('Select at least one page to extract.');
  }
  const src = await PDFDocument.load(sourceBytes, { updateMetadata: false });
  const out = await PDFDocument.create({ updateMetadata: false });
  const copied = await out.copyPages(src, pageIndices);
  for (const page of copied) {
    out.addPage(page);
  }
  return await out.save({ useObjectStreams: true });
}

/**
 * Attempts to downsample oversized embedded JPEG Image XObjects using browser canvas.
 * Only replaces an image stream when the re-encoded JPEG is strictly smaller.
 */
async function downsampleEmbeddedJpegs(
  inputBytes: Uint8Array,
  maxDimension: number,
  jpegQuality: number
): Promise<{ bytes: Uint8Array; downsampledCount: number }> {
  if (typeof createImageBitmap !== 'function') {
    return { bytes: inputBytes, downsampledCount: 0 };
  }

  const pdfDoc = await PDFDocument.load(inputBytes, { updateMetadata: false });
  let downsampledCount = 0;

  const objects = pdfDoc.context.enumerateIndirectObjects();
  for (const [ref, obj] of objects) {
    if (!(obj instanceof PDFRawStream) && !(obj instanceof PDFStream)) continue;
    const dict = obj.dict;
    const subtype = dict.get(PDFName.of('Subtype'));
    if (!subtype || subtype.toString() !== '/Image') continue;

    const filter = dict.get(PDFName.of('Filter'));
    const isJpeg =
      filter?.toString() === '/DCTDecode' ||
      (filter?.toString() === '[/DCTDecode]');
    if (!isJpeg) continue;

    const rawBytes = obj instanceof PDFRawStream ? obj.contents : undefined;
    if (!rawBytes || rawBytes.byteLength < 8192) continue;

    try {
      const blob = new Blob([rawBytes as unknown as BlobPart], { type: 'image/jpeg' });
      const bitmap = await createImageBitmap(blob);
      const longest = Math.max(bitmap.width, bitmap.height);
      const scale = longest > maxDimension ? maxDimension / longest : 1;
      const targetW = Math.max(1, Math.round(bitmap.width * scale));
      const targetH = Math.max(1, Math.round(bitmap.height * scale));

      const canvas =
        typeof OffscreenCanvas !== 'undefined'
          ? new OffscreenCanvas(targetW, targetH)
          : (() => {
              const c = document.createElement('canvas');
              c.width = targetW;
              c.height = targetH;
              return c;
            })();

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        bitmap.close();
        continue;
      }
      ctx.drawImage(bitmap as unknown as CanvasImageSource, 0, 0, targetW, targetH);
      bitmap.close();

      let encodedBlob: Blob;
      if ('convertToBlob' in canvas && typeof canvas.convertToBlob === 'function') {
        encodedBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: jpegQuality });
      } else {
        encodedBlob = await new Promise<Blob>((resolve, reject) => {
          (canvas as HTMLCanvasElement).toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Canvas JPEG encode failed'))),
            'image/jpeg',
            jpegQuality
          );
        });
      }

      const nextBytes = new Uint8Array(await encodedBlob.arrayBuffer());
      // Only swap if strictly smaller (never bloat an already-optimized image)
      if (nextBytes.byteLength < rawBytes.byteLength * 0.96) {
        const newStream = pdfDoc.context.stream(nextBytes, {
          Type: 'XObject',
          Subtype: 'Image',
          Width: targetW,
          Height: targetH,
          ColorSpace: 'DeviceRGB',
          BitsPerComponent: 8,
          Filter: 'DCTDecode',
        });
        pdfDoc.context.assign(ref, newStream);
        downsampledCount += 1;
      }
    } catch {
      // Skip exotic JPEG color spaces (e.g. CMYK/YCCK) without corrupting the image
    }
  }

  const out = await pdfDoc.save({ useObjectStreams: true });
  return { bytes: out, downsampledCount };
}

interface QpdfRuntime {
  callMain: (args: string[]) => number;
  FS: {
    writeFile?: (path: string, data: Uint8Array) => void;
    readFile: (path: string) => Uint8Array;
    unlink?: (path: string) => void;
  };
}

let qpdfLoaderPromise: Promise<((opts: { locateFile: () => string }) => Promise<QpdfRuntime>) | null> | null = null;

async function loadSelfHostedQpdfFactory() {
  if (!qpdfLoaderPromise) {
    qpdfLoaderPromise = (async () => {
      try {
        // Load self-hosted qpdf.js from /wasm/qpdf.js (never from CDN)
        const mod = await import('@neslinesli93/qpdf-wasm');
        return mod.default as unknown as (opts: { locateFile: () => string }) => Promise<QpdfRuntime>;
      } catch {
        return null;
      }
    })();
  }
  return qpdfLoaderPromise;
}

/**
 * Optimizes PDF structure and Flate streams using self-hosted `qpdf.wasm`.
 */
export async function optimizeWithQpdfWasm(inputBytes: Uint8Array): Promise<Uint8Array | null> {
  const factory = await loadSelfHostedQpdfFactory();
  if (!factory) return null;

  try {
    const qpdf = await factory({
      locateFile: () => '/wasm/qpdf.wasm',
    });
    const inPath = '/input.pdf';
    const outPath = '/output.pdf';
    if (typeof qpdf.FS.writeFile === 'function') {
      qpdf.FS.writeFile(inPath, inputBytes);
    } else {
      return null;
    }

    const exitCode = qpdf.callMain([
      '--stream-data=compress',
      '--recompress-flate',
      '--compression-level=9',
      '--object-streams=generate',
      inPath,
      outPath,
    ]);

    // Exit code 0 = success, 3 = succeeded with minor PDF syntax warnings
    if (exitCode !== 0 && exitCode !== 3) {
      return null;
    }

    const output = qpdf.FS.readFile(outPath);
    try {
      qpdf.FS.unlink?.(inPath);
      qpdf.FS.unlink?.(outPath);
    } catch {
      // Ignore temp file cleanup errors
    }
    return new Uint8Array(output);
  } catch {
    return null;
  }
}

/**
 * Compresses a PDF using browser JPEG image downsampling followed by
 * self-hosted `qpdf.wasm` Flate stream and object-stream optimization.
 */
export async function compressPdf(
  sourceBytes: Uint8Array,
  options: CompressOptions = {}
): Promise<CompressReport> {
  const originalBytes = sourceBytes.byteLength;
  const maxDim = options.maxImageDimension ?? 1400;
  const quality = Math.max(0.35, Math.min(0.92, options.jpegQuality ?? 0.72));
  const useQpdf = options.useQpdf !== false;

  const { bytes: downsampledBytes, downsampledCount } = await downsampleEmbeddedJpegs(
    sourceBytes,
    maxDim,
    quality
  );

  let bestBytes = downsampledBytes;
  let qpdfApplied = false;

  if (useQpdf) {
    const qpdfBytes = await optimizeWithQpdfWasm(downsampledBytes);
    if (qpdfBytes && qpdfBytes.byteLength > 0) {
      qpdfApplied = true;
      if (qpdfBytes.byteLength < bestBytes.byteLength) {
        bestBytes = qpdfBytes;
      }
    }
  }

  // Never ship a compressed output larger than the input
  if (bestBytes.byteLength > originalBytes) {
    bestBytes = sourceBytes;
  }

  const savedBytes = Math.max(0, originalBytes - bestBytes.byteLength);
  const savedPercent = originalBytes > 0 ? Math.round((savedBytes / originalBytes) * 100) : 0;

  const note =
    savedBytes === 0
      ? 'This PDF is already tightly compressed — original bytes retained.'
      : `Reduced by ${savedPercent}%${
          downsampledCount > 0 ? ` (${downsampledCount} embedded image${downsampledCount === 1 ? '' : 's'} downsampled)` : ''
        }${qpdfApplied ? ' with qpdf.wasm stream optimization' : ''}.`;

  return {
    bytes: bestBytes,
    originalBytes,
    compressedBytes: bestBytes.byteLength,
    savedBytes,
    savedPercent,
    downsampledImages: downsampledCount,
    qpdfApplied,
    note,
  };
}

/**
 * Saves arbitrary binary output (PNG, JPEG, or split/merged PDF) using the
 * File System Access API when available, falling back to browser download.
 */
export async function saveExportedBlob(
  blob: Blob,
  suggestedName: string,
  description: string,
  mimeType: string,
  extension: string
): Promise<'fsa' | 'download' | 'cancelled'> {
  const safeName = suggestedName.toLowerCase().endsWith(extension)
    ? suggestedName
    : `${suggestedName}${extension}`;

  const w = window as unknown as {
    showSaveFilePicker?: (options?: {
      suggestedName?: string;
      types?: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<FileSystemFileHandle>;
  };

  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName: safeName,
        types: [{ description, accept: { [mimeType]: [extension] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return 'fsa';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => {
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, 1500);
  return 'download';
}
