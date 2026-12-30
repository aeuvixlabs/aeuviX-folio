import React, { useState } from 'react';
import { FileText, FileUp, Loader2 } from 'lucide-react';
import { useViewer } from '@/src/state/viewerStore';

interface EmptyDropzoneProps {
  onRequestOpenFile: () => void;
}

export function EmptyDropzone({ onRequestOpenFile }: EmptyDropzoneProps) {
  const { openFile, openFixture, isLoading, loadingLabel } = useViewer();
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDragging(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void openFile(file);
    }
  };

  return (
    <main
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex-1 flex flex-col items-center justify-center px-6 py-12 bg-[#EDF0F3] dark:bg-[#11151B]"
    >
      <div
        className={`w-full max-w-xl rounded-xl bg-white dark:bg-[#171B22] p-8 sm:p-10 text-center transition-all duration-150 border ${
          isDragging
            ? 'border-blue-600 ring-4 ring-blue-600/15 scale-[1.01]'
            : 'border-slate-200 dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.05),0_12px_32px_-16px_rgba(15,23,42,0.12)]'
        }`}
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
          {isLoading ? (
            <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
          ) : (
            <FileUp className="w-5 h-5" />
          )}
        </div>

        <h1 className="mt-5 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
          {isLoading ? loadingLabel || 'Opening document…' : 'Open a PDF locally'}
        </h1>

        <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400 max-w-md mx-auto">
          Drop any PDF here or select a file from your device. Pages rasterize inside a Web Worker with PDFium WebAssembly — zero uploads, zero network requests after initial load.
        </p>

        <div className="mt-7 flex items-center justify-center">
          <button
            type="button"
            disabled={isLoading}
            onClick={onRequestOpenFile}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-md bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-sm font-medium disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            <FileUp className="w-4 h-4" />
            Select PDF file
          </button>
        </div>

        <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800/80">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Test viewport virtualization with a bundled offline fixture
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void openFixture('/fixtures/fixture-100p.pdf', 'fixture-100p.pdf')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <FileText className="w-3.5 h-3.5 text-slate-400" />
              <span>100-page fixture</span>
              <span className="font-mono tabular-nums text-slate-400">298 KB</span>
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => void openFixture('/fixtures/fixture-200p.pdf', 'fixture-200p.pdf')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <FileText className="w-3.5 h-3.5 text-slate-400" />
              <span>200-page fixture</span>
              <span className="font-mono tabular-nums text-slate-400">595 KB</span>
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => void openFixture('/fixtures/fixture-redact.pdf', 'fixture-redact.pdf')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <FileText className="w-3.5 h-3.5 text-slate-400" />
              <span>Redaction fixture</span>
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() =>
                void openFixture('/fixtures/fixture-form-xobject.pdf', 'fixture-form-xobject.pdf')
              }
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <FileText className="w-3.5 h-3.5 text-slate-400" />
              <span>Form XObject guard</span>
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() =>
                void openFixture('/fixtures/fixture-scanned.pdf', 'fixture-scanned.pdf')
              }
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <FileText className="w-3.5 h-3.5 text-slate-400" />
              <span>Scanned OCR fixture</span>
            </button>
          </div>
        </div>
      </div>

      <p className="mt-6 text-xs text-slate-500 dark:text-slate-400 text-center max-w-lg">
        Designed for PDFs up to ~150 MB / 300 pages; larger files may hit browser memory limits.
      </p>
    </main>
  );
}
