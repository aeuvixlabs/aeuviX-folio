import type { Annotation } from '@/src/annotations/types';
import type { PageRotation } from '@/src/coords';

/**
 * Logical page entry referencing an index in the original loaded PDF bytes.
 * Applying rotate, delete, and reorder commands mutates this array reversibly;
 * exporting materializes the exact sequence & rotation deltas into real PDF bytes.
 */
export interface SessionPageEntry {
  /** Stable unique ID for React keys & annotation binding across reorders/deletes. */
  uid: string;
  /** Zero-based index inside the base working-copy PDF file. */
  sourceIndex: number;
  /** Intrinsic unrotated-adjusted display width returned by PDFium at load time (pt). */
  baseWidthPt: number;
  /** Intrinsic unrotated-adjusted display height returned by PDFium at load time (pt). */
  baseHeightPt: number;
  /** User-applied clockwise rotation delta (0, 90, 180, 270). */
  rotationDelta: PageRotation;
}

export interface DocumentSessionSnapshot {
  pages: SessionPageEntry[];
  annotations: Annotation[];
}

export interface Command {
  readonly label: string;
  execute(snapshot: DocumentSessionSnapshot): DocumentSessionSnapshot;
  undo(snapshot: DocumentSessionSnapshot): DocumentSessionSnapshot;
}

export interface CommandHistoryState {
  past: Command[];
  future: Command[];
}

export const EMPTY_HISTORY: CommandHistoryState = {
  past: [],
  future: [],
};

const MAX_HISTORY_DEPTH = 100;

export function addRotation(current: PageRotation, delta: 90 | -90 | 180 | 270): PageRotation {
  const sum = ((current + delta) % 360 + 360) % 360;
  if (sum === 90 || sum === 180 || sum === 270) return sum;
  return 0;
}

export function executeCommand(
  snapshot: DocumentSessionSnapshot,
  history: CommandHistoryState,
  command: Command
): { snapshot: DocumentSessionSnapshot; history: CommandHistoryState } {
  const nextSnapshot = command.execute(snapshot);
  const past = [...history.past, command];
  if (past.length > MAX_HISTORY_DEPTH) {
    past.shift();
  }
  return {
    snapshot: nextSnapshot,
    history: { past, future: [] },
  };
}

export function undoCommand(
  snapshot: DocumentSessionSnapshot,
  history: CommandHistoryState
): { snapshot: DocumentSessionSnapshot; history: CommandHistoryState } {
  if (history.past.length === 0) return { snapshot, history };
  const command = history.past[history.past.length - 1];
  return {
    snapshot: command.undo(snapshot),
    history: {
      past: history.past.slice(0, -1),
      future: [command, ...history.future],
    },
  };
}

export function redoCommand(
  snapshot: DocumentSessionSnapshot,
  history: CommandHistoryState
): { snapshot: DocumentSessionSnapshot; history: CommandHistoryState } {
  if (history.future.length === 0) return { snapshot, history };
  const command = history.future[0];
  return {
    snapshot: command.execute(snapshot),
    history: {
      past: [...history.past, command],
      future: history.future.slice(1),
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Concrete Reversible Commands                                               */
/* -------------------------------------------------------------------------- */

export function createRotatePageCommand(pageIndex: number, delta: 90 | -90 = 90): Command {
  const inverseDelta: 90 | -90 = delta === 90 ? -90 : 90;
  return {
    label: `Rotate page ${pageIndex + 1} ${delta === 90 ? 'CW' : 'CCW'}`,
    execute(snapshot) {
      if (pageIndex < 0 || pageIndex >= snapshot.pages.length) return snapshot;
      const pages = snapshot.pages.slice();
      pages[pageIndex] = {
        ...pages[pageIndex],
        rotationDelta: addRotation(pages[pageIndex].rotationDelta, delta),
      };
      return { ...snapshot, pages };
    },
    undo(snapshot) {
      if (pageIndex < 0 || pageIndex >= snapshot.pages.length) return snapshot;
      const pages = snapshot.pages.slice();
      pages[pageIndex] = {
        ...pages[pageIndex],
        rotationDelta: addRotation(pages[pageIndex].rotationDelta, inverseDelta),
      };
      return { ...snapshot, pages };
    },
  };
}

export function createDeletePageCommand(pageIndex: number): Command {
  let removedPage: SessionPageEntry | null = null;
  let removedAnnotations: Annotation[] = [];

  return {
    label: `Delete page ${pageIndex + 1}`,
    execute(snapshot) {
      if (snapshot.pages.length <= 1 || pageIndex < 0 || pageIndex >= snapshot.pages.length) {
        return snapshot;
      }
      removedPage = snapshot.pages[pageIndex];
      const pages = snapshot.pages.slice();
      pages.splice(pageIndex, 1);

      removedAnnotations = snapshot.annotations.filter((a) => a.pageIndex === pageIndex);
      const annotations = snapshot.annotations
        .filter((a) => a.pageIndex !== pageIndex)
        .map((a) => (a.pageIndex > pageIndex ? { ...a, pageIndex: a.pageIndex - 1 } : a));

      return { pages, annotations };
    },
    undo(snapshot) {
      if (!removedPage) return snapshot;
      const pages = snapshot.pages.slice();
      pages.splice(pageIndex, 0, removedPage);

      const shifted = snapshot.annotations.map((a) =>
        a.pageIndex >= pageIndex ? { ...a, pageIndex: a.pageIndex + 1 } : a
      );
      return {
        pages,
        annotations: [...shifted, ...removedAnnotations],
      };
    },
  };
}

function remapPageIndexAfterMove(idx: number, from: number, to: number): number {
  if (idx === from) return to;
  if (from < to) {
    if (idx > from && idx <= to) return idx - 1;
  } else if (to < from) {
    if (idx >= to && idx < from) return idx + 1;
  }
  return idx;
}

export function createReorderPageCommand(fromIndex: number, toIndex: number): Command {
  return {
    label: `Move page ${fromIndex + 1} to ${toIndex + 1}`,
    execute(snapshot) {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= snapshot.pages.length ||
        toIndex >= snapshot.pages.length
      ) {
        return snapshot;
      }
      const pages = snapshot.pages.slice();
      const [moved] = pages.splice(fromIndex, 1);
      pages.splice(toIndex, 0, moved);
      const annotations = snapshot.annotations.map((a) => ({
        ...a,
        pageIndex: remapPageIndexAfterMove(a.pageIndex, fromIndex, toIndex),
      }));
      return { pages, annotations };
    },
    undo(snapshot) {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= snapshot.pages.length ||
        toIndex >= snapshot.pages.length
      ) {
        return snapshot;
      }
      const pages = snapshot.pages.slice();
      const [moved] = pages.splice(toIndex, 1);
      pages.splice(fromIndex, 0, moved);
      const annotations = snapshot.annotations.map((a) => ({
        ...a,
        pageIndex: remapPageIndexAfterMove(a.pageIndex, toIndex, fromIndex),
      }));
      return { pages, annotations };
    },
  };
}

export function createAddAnnotationCommand(annotation: Annotation): Command {
  return {
    label: `Add ${annotation.kind}`,
    execute(snapshot) {
      return {
        ...snapshot,
        annotations: [...snapshot.annotations, annotation],
      };
    },
    undo(snapshot) {
      return {
        ...snapshot,
        annotations: snapshot.annotations.filter((a) => a.id !== annotation.id),
      };
    },
  };
}

export function createDeleteAnnotationCommand(annotation: Annotation): Command {
  return {
    label: `Delete ${annotation.kind}`,
    execute(snapshot) {
      return {
        ...snapshot,
        annotations: snapshot.annotations.filter((a) => a.id !== annotation.id),
      };
    },
    undo(snapshot) {
      return {
        ...snapshot,
        annotations: [...snapshot.annotations, annotation],
      };
    },
  };
}

export function createClearPageAnnotationsCommand(pageIndex: number, removed: Annotation[]): Command {
  const removedIds = new Set(removed.map((a) => a.id));
  return {
    label: `Clear page ${pageIndex + 1} annotations`,
    execute(snapshot) {
      return {
        ...snapshot,
        annotations: snapshot.annotations.filter((a) => !removedIds.has(a.id)),
      };
    },
    undo(snapshot) {
      return {
        ...snapshot,
        annotations: [...snapshot.annotations, ...removed],
      };
    },
  };
}
