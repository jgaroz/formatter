import { parse as parseToml, stringify as stringifyToml, TomlError } from 'smol-toml';
import { coerceScalar, deepEqual, FormatError, isObject, scalarToString, type Value, type ValueObject } from '../model';
import { flatten } from './tabular';
import type { FormatDef } from './types';

function tomlParse(text: string): Value {
  try {
    const value = parseToml(text, { integersAsBigInt: 'asNeeded' });
    return normalizeToml(value);
  } catch (error) {
    if (error instanceof TomlError) {
      throw new FormatError(error.message.split('\n')[0], error.line, error.column);
    }
    throw error;
  }
}

function normalizeToml(value: unknown): Value {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(normalizeToml);
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalizeToml(v)]));
  return value as Value;
}

/** TOML no tiene `null`: se omiten las claves con ese valor. */
function withoutNulls(value: Value): Value {
  if (Array.isArray(value)) return value.filter((v) => v !== null).map(withoutNulls);
  if (isObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => [k, withoutNulls(v)]),
    );
  }
  return value;
}

/** Normaliza espaciado línea a línea sin tocar comentarios ni cadenas multilínea. */
function tidyToml(text: string): string {
  let open: string | null = null;
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (open) {
      out.push(line);
      if (line.includes(open)) open = null;
      continue;
    }
    let next = line.trim();
    const assignment = /^([A-Za-z0-9_\-. "']+?)\s*=\s*(.*)$/.exec(next);
    if (assignment && !next.startsWith('#')) next = `${assignment[1]} = ${assignment[2]}`;
    const quote = /("""|''')/.exec(next)?.[1];
    if (quote && next.split(quote).length === 2) open = quote;
    if (next.startsWith('[') && out.length > 0 && out[out.length - 1] !== '' && !out[out.length - 1].startsWith('#')) {
      out.push('');
    }
    if (next === '' && (out.length === 0 || out[out.length - 1] === '')) continue;
    out.push(next);
  }
  return out.join('\n').replace(/\n+$/, '');
}

export const toml: FormatDef = {
  id: 'toml',
  name: 'TOML',
  extensions: ['toml'],
  mime: 'application/toml',
  parse(text) {
    if (text.trim() === '') throw new FormatError('El documento está vacío', 1, 1);
    return tomlParse(text);
  },
  serialize(value) {
    const root = isObject(value) ? value : { items: value };
    return stringifyToml(withoutNulls(root) as ValueObject).replace(/\n+$/, '');
  },
  format(text) {
    const before = tomlParse(text);
    const tidy = tidyToml(text);
    // Red de seguridad: si el retoque cambiara los datos, se devuelve el original.
    try {
      return deepEqual(before, tomlParse(tidy)) ? tidy : text;
    } catch {
      return text;
    }
  },
};

const unquote = (s: string) => {
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1).replace(/\\(["\\nrt])/g, (_, c) => ({ n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' })[c as string]!);
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1);
  return null;
};

const readValue = (s: string): Value => unquote(s) ?? coerceScalar(s);

const writeValue = (v: Value): string => {
  const s = scalarToString(v);
  const needsQuotes = /^\s|\s$|[\n\r"'#;]/.test(s) || (typeof v === 'string' && typeof coerceScalar(s) !== 'string');
  return needsQuotes ? `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"` : s;
};

interface KvLine {
  kind: 'blank' | 'comment' | 'section' | 'pair';
  key?: string;
  value?: string;
  text: string;
}

function kvLines(text: string, ini: boolean): KvLine[] {
  return text.split('\n').map((line, i): KvLine => {
    const t = line.trim();
    if (t === '') return { kind: 'blank', text: '' };
    if (t.startsWith('#') || (ini && t.startsWith(';'))) return { kind: 'comment', text: t };
    if (ini && /^\[[^\]]+\]$/.test(t)) return { kind: 'section', key: t.slice(1, -1).trim(), text: t };
    const pair = ini ? /^([^=:]+?)\s*[=:]\s*(.*)$/.exec(t) : /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.]*)\s*=\s*(.*)$/.exec(t);
    if (!pair) throw new FormatError(`Línea no válida: se esperaba clave${ini ? ' = valor' : '=valor'}`, i + 1, 1);
    return { kind: 'pair', key: pair[1].trim(), value: pair[2], text: t };
  });
}

export const ini: FormatDef = {
  id: 'ini',
  name: 'INI',
  extensions: ['ini', 'cfg', 'conf', 'properties', 'editorconfig'],
  mime: 'text/plain',
  parse(text) {
    const root: ValueObject = Object.create(null) as ValueObject;
    let target = root;
    for (const line of kvLines(text, true)) {
      if (line.kind === 'section') {
        const existing = root[line.key!];
        target = isObject(existing) ? existing : (root[line.key!] = Object.create(null) as ValueObject);
      } else if (line.kind === 'pair') {
        target[line.key!] = readValue(line.value!);
      }
    }
    return JSON.parse(JSON.stringify(root)) as Value;
  },
  serialize(value) {
    const root = isObject(value) ? value : { valor: value };
    const out: string[] = [];
    for (const [k, v] of Object.entries(root)) if (!isObject(v)) out.push(`${k} = ${writeValue(v)}`);
    for (const [name, section] of Object.entries(root)) {
      if (!isObject(section)) continue;
      if (out.length) out.push('');
      out.push(`[${name}]`);
      for (const [k, v] of Object.entries(flatten(section))) out.push(`${k} = ${writeValue(v)}`);
    }
    return out.join('\n');
  },
  format(text) {
    const out: string[] = [];
    for (const line of kvLines(text, true)) {
      if (line.kind === 'blank' && (out.length === 0 || out[out.length - 1] === '')) continue;
      if (line.kind === 'section' && out.length && out[out.length - 1] !== '') out.push('');
      out.push(line.kind === 'pair' ? `${line.key} = ${line.value}` : line.text);
    }
    return out.join('\n').replace(/\n+$/, '');
  },
};

export const env: FormatDef = {
  id: 'env',
  name: '.env',
  extensions: ['env'],
  mime: 'text/plain',
  parse(text) {
    return Object.fromEntries(
      kvLines(text, false)
        .filter((l) => l.kind === 'pair')
        .map((l) => [l.key!, readValue(l.value!)]),
    );
  },
  serialize(value) {
    return Object.entries(flatten(value))
      .map(([k, v]) => `${k.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}=${writeValue(v)}`)
      .join('\n');
  },
  format(text) {
    return kvLines(text, false)
      .map((l) => (l.kind === 'pair' ? `${l.key}=${l.value}` : l.text))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/\n+$/, '');
  },
};
