import { useViewer } from '@/src/state/viewerStore';

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function StatusBar() {
  const { document: doc, activePageIndex, cursorCoords } = useViewer();

  if (!doc) return null;

  const activePage = doc.pages[activePageIndex];
  const widthPt = activePage ? Math.round(activePage.widthPt) : 0;
  const heightPt = activePage ? Math.round(activePage.heightPt) : 0;

  return (
    <footer className="h-7 shrink-0 px-4 flex items-center justify-between gap-4 bg-white dark:bg-[#171B22] border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
      <div className="flex items-center gap-2 min-w-0 truncate">
        <span className="truncate">{formatFileSize(doc.byteLength)}</span>
        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
          ·
        </span>
        <span className="whitespace-nowrap">
          {widthPt} × {heightPt} pt
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
        {cursorCoords ? (
          <>
            <span>
              Pt {cursorCoords.pdfX.toFixed(1)}, {cursorCoords.pdfY.toFixed(1)}
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <span>
              Px {Math.round(cursorCoords.cssX)}, {Math.round(cursorCoords.cssY)}
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <span>Page {cursorCoords.pageIndex + 1}</span>
          </>
        ) : (
          <span className="font-sans text-slate-400 dark:text-slate-500">
            Hover page for 72 DPI coordinates
          </span>
        )}
      </div>
    </footer>
  );
}
