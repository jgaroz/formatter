/** Biblioteca de formatos aprendidos, guardada en el navegador. */
import type { Example } from '../core/learn/infer';
import { validateSpec, type FormatSpec } from '../core/learn/spec';
import type { TestCase } from '../core/learn/tests';
import { isObject } from '../core/model';

export interface SavedFormat {
  id: string;
  spec: FormatSpec;
  examples: Example[];
  tests: TestCase[];
  updatedAt: number;
}

const KEY = 'formatter.library.v1';

export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** Valida datos leídos del almacenamiento o de un fichero importado. */
export function toSavedFormat(raw: unknown): SavedFormat {
  if (!isObject(raw)) throw new Error('El fichero no contiene un formato válido');
  const item = raw as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObject) : []) as Record<string, unknown>[];
  return {
    id: text(item.id) || newId(),
    spec: validateSpec(item.spec),
    examples: list(item.examples).map((e) => ({ input: text(e.input), output: text(e.output) })),
    tests: list(item.tests).map((t) => ({
      id: text(t.id) || newId(),
      name: text(t.name) || 'Caso',
      input: text(t.input),
      ...(typeof t.expected === 'string' ? { expected: t.expected } : {}),
    })),
    updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
  };
}

export function parseImport(content: string): SavedFormat[] {
  const data = JSON.parse(content) as unknown;
  const list = isObject(data) && Array.isArray((data as { formats?: unknown }).formats) ? (data as { formats: unknown[] }).formats : [data];
  return list.map(toSavedFormat);
}

export const exportFormats = (formats: SavedFormat[]) => JSON.stringify({ app: 'formatter', version: 1, formats }, null, 2);

export function loadLibrary(storage: Pick<Storage, 'getItem'> = localStorage): SavedFormat[] {
  try {
    const stored = JSON.parse(storage.getItem(KEY) ?? '[]') as unknown[];
    return stored.flatMap((item) => {
      try {
        return [toSavedFormat(item)];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

export function storeLibrary(formats: SavedFormat[], storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(KEY, JSON.stringify(formats));
}
