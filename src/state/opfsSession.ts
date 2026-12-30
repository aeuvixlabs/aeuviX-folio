/**
 * Origin Private File System (OPFS) working-copy manager.
 * Stores the active PDF working copy locally inside browser OPFS when supported,
 * and falls back gracefully to an in-memory Uint8Array (e.g. non-secure contexts
 * or automated Node tests). Clears the working copy cleanly after export/close.
 */

const OPFS_DIR_NAME = 'folio-working-session';
const WORKING_FILE_NAME = 'active-document.pdf';

export interface SessionWriteResult {
  backend: 'opfs' | 'memory';
  byteLength: number;
}

class OpfsSessionManager {
  private memoryFallback: Uint8Array | null = null;
  private activeBackend: 'opfs' | 'memory' = 'memory';

  private async getOpfsFileHandle(create: boolean): Promise<FileSystemFileHandle | null> {
    if (
      typeof navigator === 'undefined' ||
      !navigator.storage ||
      typeof navigator.storage.getDirectory !== 'function'
    ) {
      return null;
    }
    try {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(OPFS_DIR_NAME, { create });
      return await dir.getFileHandle(WORKING_FILE_NAME, { create });
    } catch {
      return null;
    }
  }

  async writeWorkingCopy(bytes: Uint8Array): Promise<SessionWriteResult> {
    // Keep a defensive copy so caller transferring the ArrayBuffer to a Worker never empties it
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);

    const handle = await this.getOpfsFileHandle(true);
    if (handle) {
      try {
        const writable = await handle.createWritable();
        await writable.write(copy as unknown as BufferSource);
        await writable.close();
        this.memoryFallback = null;
        this.activeBackend = 'opfs';
        return { backend: 'opfs', byteLength: copy.byteLength };
      } catch {
        // Fall through cleanly if OPFS quota/write fails inside sandboxed iframe
      }
    }

    this.memoryFallback = copy;
    this.activeBackend = 'memory';
    return { backend: 'memory', byteLength: copy.byteLength };
  }

  async readWorkingCopy(): Promise<Uint8Array | null> {
    const handle = await this.getOpfsFileHandle(false);
    if (handle) {
      try {
        const file = await handle.getFile();
        const buffer = await file.arrayBuffer();
        return new Uint8Array(buffer);
      } catch {
        // Fall back to in-memory copy if available
      }
    }
    if (!this.memoryFallback) return null;
    const copy = new Uint8Array(this.memoryFallback.byteLength);
    copy.set(this.memoryFallback);
    return copy;
  }

  async clearWorkingCopy(): Promise<void> {
    this.memoryFallback = null;
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.getDirectory === 'function'
    ) {
      try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(OPFS_DIR_NAME, { create: false });
        await dir.removeEntry(WORKING_FILE_NAME);
      } catch {
        // Already absent or unavailable
      }
    }
  }

  get backend(): 'opfs' | 'memory' {
    return this.activeBackend;
  }
}

export const opfsSession = new OpfsSessionManager();
