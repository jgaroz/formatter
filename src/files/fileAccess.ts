/** Abrir y guardar ficheros: File System Access API si existe; si no, descarga. */

export interface OpenedFile {
  name: string;
  text: string;
  handle?: FileSystemFileHandle;
}

interface PickerWindow {
  showOpenFilePicker?: () => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
}

export const MAX_FILE_BYTES = 20 * 1024 * 1024;

const picker = () => window as unknown as PickerWindow;
const aborted = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

export async function readFile(file: File, handle?: FileSystemFileHandle): Promise<OpenedFile> {
  if (file.size > MAX_FILE_BYTES) throw new Error('El fichero supera los 20 MB');
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.subarray(0, 8000).includes(0) && !(bytes[0] === 0xff && bytes[1] === 0xfe)) {
    throw new Error('Parece un fichero binario; Formatter solo trabaja con texto');
  }
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8';
  let text: string;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(buffer);
  } catch {
    // Ficheros antiguos de Windows.
    text = new TextDecoder('windows-1252').decode(buffer);
  }
  return { name: file.name, text, handle };
}

export async function openFile(): Promise<OpenedFile | null> {
  const { showOpenFilePicker } = picker();
  if (showOpenFilePicker) {
    try {
      const [handle] = await showOpenFilePicker.call(window);
      return await readFile(await handle.getFile(), handle);
    } catch (error) {
      if (aborted(error)) return null;
      throw error;
    }
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) readFile(file).then(resolve, reject);
      else resolve(null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export interface SavedFile {
  name: string;
  handle?: FileSystemFileHandle;
}

async function write(handle: FileSystemFileHandle, content: string) {
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

/** Guarda sobre `handle` si se indica; si no, pregunta dónde (o descarga). */
export async function saveFile(
  content: string,
  suggestedName: string,
  mime = 'text/plain',
  handle?: FileSystemFileHandle,
): Promise<SavedFile | null> {
  if (handle) {
    await write(handle, content);
    return { name: handle.name, handle };
  }
  const { showSaveFilePicker } = picker();
  if (showSaveFilePicker) {
    try {
      const chosen = await showSaveFilePicker.call(window, { suggestedName });
      await write(chosen, content);
      return { name: chosen.name, handle: chosen };
    } catch (error) {
      if (aborted(error)) return null;
      // Algunos navegadores lo bloquean dentro de marcos: se recurre a la descarga.
      if (!(error instanceof DOMException && error.name === 'SecurityError')) throw error;
    }
  }
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = suggestedName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { name: suggestedName };
}

export function withExtension(name: string, extension: string): string {
  return `${name.replace(/\.[^./\\]+$/, '') || 'documento'}.${extension}`;
}
