/** Modelo de datos común: todos los formatos se convierten a través de él. */
export type Value =
  | null
  | boolean
  | number
  | bigint
  | string
  | Value[]
  | { [key: string]: Value };

export type ValueObject = { [key: string]: Value };

export function isObject(value: unknown): value is ValueObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface Diagnostic {
  severity: 'error' | 'warning';
  message: string;
  line?: number;
  column?: number;
}

export class FormatError extends Error {
  line?: number;
  column?: number;
  constructor(message: string, line?: number, column?: number) {
    super(message);
    this.name = 'FormatError';
    this.line = line;
    this.column = column;
  }
  toDiagnostic(): Diagnostic {
    return { severity: 'error', message: this.message, line: this.line, column: this.column };
  }
}

export function toDiagnostic(error: unknown): Diagnostic {
  if (error instanceof FormatError) return error.toDiagnostic();
  return { severity: 'error', message: error instanceof Error ? error.message : String(error) };
}

export function offsetToPosition(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  const end = Math.min(offset, text.length);
  for (let i = 0; i < end; i++) {
    if (text[i] === '\n') {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: end - lineStart + 1 };
}

/** Igualdad estructural. El orden de las claves no importa salvo que `ordered` sea true. */
export function deepEqual(a: unknown, b: unknown, ordered = false): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === 'bigint' || typeof b === 'bigint') return String(a) === String(b) && typeof a === typeof b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i], ordered));
  }
  if (isObject(a) && isObject(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    if (ordered && ka.some((k, i) => k !== kb[i])) return false;
    return ka.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k], ordered));
  }
  return false;
}

/** Representación en texto de un valor escalar (o JSON compacto si es compuesto). */
export function scalarToString(value: Value | undefined): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') return stringifyJson(value, 0);
  return String(value);
}

/**
 * Serializa JSON admitiendo bigint. `indent` 0 = compacto; 'spaced' = una línea con espacios.
 */
export function stringifyJson(value: Value, indent: number | 'tab' | 'spaced' = 2, sortKeys = false): string {
  const unit = indent === 'tab' ? '\t' : typeof indent === 'number' ? ' '.repeat(indent) : '';
  const multiline = unit !== '';
  const comma = indent === 'spaced' ? ', ' : ',';
  const colon = indent === 0 ? ':' : ': ';

  const write = (v: Value, depth: number): string => {
    if (typeof v === 'bigint') return v.toString();
    if (typeof v === 'number') return Number.isFinite(v) ? JSON.stringify(v) : 'null';
    if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
    const isArray = Array.isArray(v);
    const keys = isArray ? [] : Object.keys(v);
    if (sortKeys) keys.sort();
    const items = isArray
      ? v.map((item) => write(item, depth + 1))
      : keys.map((k) => `${JSON.stringify(k)}${colon}${write(v[k], depth + 1)}`);
    const [open, close] = isArray ? ['[', ']'] : ['{', '}'];
    if (items.length === 0) return open + close;
    if (!multiline) return open + items.join(comma) + close;
    const pad = unit.repeat(depth + 1);
    return `${open}\n${pad}${items.join(`,\n${pad}`)}\n${unit.repeat(depth)}${close}`;
  };
  return write(value, 0);
}

export function normalizeNewlines(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/** Convierte texto sin tipo (CSV, INI...) a número o booleano solo si es reversible sin pérdida. */
export function coerceScalar(text: string): Value {
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(text)) {
    const n = Number(text);
    if (String(n) === text) return n;
  }
  return text;
}
