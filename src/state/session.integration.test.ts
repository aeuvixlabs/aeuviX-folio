import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { materializeSessionPdf } from '@/src/pdf/documentExporter';
import {
  createAddAnnotationCommand,
  createDeletePageCommand,
  createReorderPageCommand,
  createRotatePageCommand,
  EMPTY_HISTORY,
  executeCommand,
  redoCommand,
  undoCommand,
  type DocumentSessionSnapshot,
} from './commandStack';
import { opfsSession } from './opfsSession';

describe('Document session & Command Pattern stack integration', () => {
  it('open → rotate → delete → undo×2 → export → reopen preserves page count & rotation', async () => {
    const fixturePath = path.resolve(process.cwd(), 'public/fixtures/fixture-redact.pdf');
    const sourceBytes = new Uint8Array(fs.readFileSync(fixturePath));

    // Store working copy in session storage (OPFS in browser, memory fallback in Node)
    await opfsSession.writeWorkingCopy(sourceBytes);
    const working = await opfsSession.readWorkingCopy();
    expect(working).not.toBeNull();
    expect(working!.byteLength).toBe(sourceBytes.byteLength);

    // Open with PDF-lib to verify initial state
    const opened = await PDFDocument.load(working!, { updateMetadata: false });
    expect(opened.getPageCount()).toBe(2);
    expect(opened.getPage(0).getRotation().angle).toBe(0);

    let snapshot: DocumentSessionSnapshot = {
      pages: opened.getPages().map((p, i) => ({
        uid: `p-${i}`,
        sourceIndex: i,
        baseWidthPt: p.getMediaBox().width,
        baseHeightPt: p.getMediaBox().height,
        rotationDelta: 0,
      })),
      annotations: [],
    };
    let history = EMPTY_HISTORY;

    // 1. Rotate page 1 clockwise by 90°
    ({ snapshot, history } = executeCommand(snapshot, history, createRotatePageCommand(0, 90)));
    expect(snapshot.pages[0].rotationDelta).toBe(90);

    // 2. Delete page 2
    ({ snapshot, history } = executeCommand(snapshot, history, createDeletePageCommand(1)));
    expect(snapshot.pages).toHaveLength(1);

    // 3. Undo × 2 → restores page 2 AND reverts page 1 rotation to 0°
    ({ snapshot, history } = undoCommand(snapshot, history));
    expect(snapshot.pages).toHaveLength(2);
    expect(snapshot.pages[0].rotationDelta).toBe(90);

    ({ snapshot, history } = undoCommand(snapshot, history));
    expect(snapshot.pages).toHaveLength(2);
    expect(snapshot.pages[0].rotationDelta).toBe(0);

    // 4. Export materialized PDF & reopen
    const exportedBytes = await materializeSessionPdf(working!, snapshot.pages);
    await opfsSession.clearWorkingCopy();
    expect(await opfsSession.readWorkingCopy()).toBeNull();

    const reopened = await PDFDocument.load(exportedBytes, { updateMetadata: false });
    expect(reopened.getPageCount()).toBe(2);
    expect(reopened.getPage(0).getRotation().angle).toBe(0);
    expect(reopened.getPage(1).getRotation().angle).toBe(0);
  });

  it('persists non-undone rotation & deletion across export and reopen', async () => {
    const fixturePath = path.resolve(process.cwd(), 'public/fixtures/fixture-redact.pdf');
    const sourceBytes = new Uint8Array(fs.readFileSync(fixturePath));
    const opened = await PDFDocument.load(sourceBytes, { updateMetadata: false });

    let snapshot: DocumentSessionSnapshot = {
      pages: opened.getPages().map((p, i) => ({
        uid: `p-${i}`,
        sourceIndex: i,
        baseWidthPt: p.getMediaBox().width,
        baseHeightPt: p.getMediaBox().height,
        rotationDelta: 0,
      })),
      annotations: [],
    };
    let history = EMPTY_HISTORY;

    ({ snapshot, history } = executeCommand(snapshot, history, createRotatePageCommand(0, 90)));
    ({ snapshot, history } = executeCommand(snapshot, history, createDeletePageCommand(1)));
    // Undo delete, keep rotation, then redo delete, then undo delete once more
    ({ snapshot, history } = undoCommand(snapshot, history));
    ({ snapshot, history } = redoCommand(snapshot, history));
    ({ snapshot, history } = undoCommand(snapshot, history));

    const exported = await materializeSessionPdf(sourceBytes, snapshot.pages);
    const reopened = await PDFDocument.load(exported, { updateMetadata: false });
    expect(reopened.getPageCount()).toBe(2);
    expect(reopened.getPage(0).getRotation().angle).toBe(90);
    expect(reopened.getPage(1).getRotation().angle).toBe(0);
  });

  it('remaps annotation page indices reversibly across reorder, delete, and undo/redo', () => {
    let snapshot: DocumentSessionSnapshot = {
      pages: [
        { uid: 'a', sourceIndex: 0, baseWidthPt: 612, baseHeightPt: 792, rotationDelta: 0 },
        { uid: 'b', sourceIndex: 1, baseWidthPt: 612, baseHeightPt: 792, rotationDelta: 0 },
        { uid: 'c', sourceIndex: 2, baseWidthPt: 612, baseHeightPt: 792, rotationDelta: 0 },
      ],
      annotations: [],
    };
    let history = EMPTY_HISTORY;

    ({ snapshot, history } = executeCommand(
      snapshot,
      history,
      createAddAnnotationCommand({
        id: 'note-on-c',
        kind: 'note',
        pageIndex: 2,
        point: { x: 100, y: 200 },
        text: 'Tracks page C',
        color: 'sky',
        createdAt: 1,
        updatedAt: 1,
      })
    ));
    expect(snapshot.annotations[0].pageIndex).toBe(2);

    // Move page C (index 2) to index 0 → annotation moves to index 0
    ({ snapshot, history } = executeCommand(snapshot, history, createReorderPageCommand(2, 0)));
    expect(snapshot.pages.map((p) => p.uid)).toEqual(['c', 'a', 'b']);
    expect(snapshot.annotations[0].pageIndex).toBe(0);

    // Undo move → annotation returns to index 2
    ({ snapshot, history } = undoCommand(snapshot, history));
    expect(snapshot.pages.map((p) => p.uid)).toEqual(['a', 'b', 'c']);
    expect(snapshot.annotations[0].pageIndex).toBe(2);

    // Undo add → annotation removed cleanly
    ({ snapshot, history } = undoCommand(snapshot, history));
    expect(snapshot.annotations).toHaveLength(0);

    // Redo add → annotation restored cleanly
    ({ snapshot, history } = redoCommand(snapshot, history));
    expect(snapshot.annotations).toHaveLength(1);
    expect(snapshot.annotations[0].id).toBe('note-on-c');
  });
});
