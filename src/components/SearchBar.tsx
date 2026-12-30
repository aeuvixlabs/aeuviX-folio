import { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { useViewer } from '@/src/state/viewerStore';

export function SearchBar() {
  const {
    document: doc,
    searchOpen,
    searchQuery,
    searchMatches,
    activeMatchIndex,
    setSearchOpen,
    runSearch,
    stepSearchMatch,
    clearSearch,
  } = useViewer();
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (searchOpen) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [searchOpen]);

  if (!doc || !searchOpen) return null;

  const hasMatches = searchMatches.length > 0;

  return (
    <div
      role="search"
      aria-label="Find text in PDF"
      className="fixed top-[68px] right-4 z-40 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#171B22] border border-slate-200 dark:border-slate-700 shadow-[0_8px_28px_-8px_rgba(15,23,42,0.18)]"
    >
      <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      <input
        ref={inputRef}
        type="text"
        value={searchQuery}
        onChange={(e) => void runSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            stepSearchMatch(e.shiftKey ? -1 : 1);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setSearchOpen(false);
          }
        }}
        placeholder="Find in document…"
        aria-label="Search text"
        className="w-44 sm:w-56 h-7 px-1 text-xs bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
      />

      {searchQuery.trim() && (
        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap px-1">
          {hasMatches ? `${activeMatchIndex + 1} / ${searchMatches.length}` : '0 results'}
        </span>
      )}

      <div className="flex items-center gap-0.5 border-l border-slate-200 dark:border-slate-700 pl-1">
        <button
          type="button"
          disabled={!hasMatches}
          onClick={() => stepSearchMatch(-1)}
          aria-label="Previous match"
          title="Previous match (Shift+Enter)"
          className="inline-flex items-center justify-center h-6 w-6 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={!hasMatches}
          onClick={() => stepSearchMatch(1)}
          aria-label="Next match"
          title="Next match (Enter)"
          className="inline-flex items-center justify-center h-6 w-6 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            clearSearch();
            setSearchOpen(false);
          }}
          aria-label="Close search"
          title="Close (Escape)"
          className="inline-flex items-center justify-center h-6 w-6 rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
