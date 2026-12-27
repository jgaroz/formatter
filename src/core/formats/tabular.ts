import Papa from 'papaparse';
import { coerceScalar, FormatError, isObject, scalarToString, type Value, type ValueObject } from '../model';
import type { FormatDef, SerializeOptions } from './types';

function rows(text: string, delimiter?: string): { data: string[][]; delimiter: string } {
  const result = Papa.parse<string[]>(text.replace(/\n+$/, ''), {
    delimiter: delimiter ?? '',
    skipEmptyLines: false,
    delimitersToGuess: [',', ';', '\t', '|'],
  });
  const error = result.errors.find((e) => e.code !== 'UndetectableDelimiter');
  if (error) throw new FormatError(`CSV no válido: ${error.message}`, (error.row ?? 0) + 1);
  return { data: result.data, delimiter: result.meta.delimiter };
}

function parseTable(text: string, delimiter?: string): Value {
  if (text.trim() === '') throw new FormatError('El documento está vacío', 1, 1);
  const { data } = rows(text, delimiter);
  const [header, ...body] = data;
  const seen = new Map<string, number>();
  const keys = header.map((name, i) => {
    const base = name.trim() || `columna${i + 1}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}_${count}`;
  });
  return body.map((row, i) => {
    if (row.length !== keys.length) {
      throw new FormatError(`La fila tiene ${row.length} columnas y la cabecera ${keys.length}`, i + 2, 1);
    }
    return Object.fromEntries(keys.map((key, j) => [key, coerceScalar(row[j])])) as ValueObject;
  });
}

/** Aplana objetos anidados en columnas `a.b`; las matrices se guardan como JSON. */
export function flatten(value: Value, prefix = '', out: ValueObject = {}): ValueObject {
  if (isObject(value) && Object.keys(value).length > 0) {
    for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else {
    out[prefix || 'valor'] = value;
  }
  return out;
}

/** Busca la lista de registros dentro de un documento (p. ej. `{usuarios: [...]}`). */
export function findRecords(value: Value): Value[] {
  if (Array.isArray(value)) return value;
  if (isObject(value)) {
    const entries = Object.values(value);
    if (entries.length === 1) {
      const only = entries[0];
      if (Array.isArray(only)) return only;
      if (isObject(only)) return findRecords(only);
    }
  }
  return [value];
}

function serializeTable(value: Value, delimiter: string): string {
  const records = findRecords(value).map((record) => flatten(record));
  const columns = [...new Set(records.flatMap((r) => Object.keys(r)))];
  const data = records.map((r) => columns.map((c) => scalarToString(r[c])));
  return Papa.unparse({ fields: columns, data }, { delimiter, newline: '\n' });
}

function formatTable(text: string, delimiter?: string): string {
  parseTable(text, delimiter);
  const parsed = rows(text, delimiter);
  return Papa.unparse(parsed.data, { delimiter: parsed.delimiter, newline: '\n' });
}

export const csv: FormatDef = {
  id: 'csv',
  name: 'CSV',
  extensions: ['csv'],
  mime: 'text/csv',
  parse: (text) => parseTable(text),
  serialize: (value, options: SerializeOptions = {}) => serializeTable(value, options.delimiter ?? ','),
  format: (text) => formatTable(text),
};

export const tsv: FormatDef = {
  id: 'tsv',
  name: 'TSV',
  extensions: ['tsv', 'tab'],
  mime: 'text/tab-separated-values',
  parse: (text) => parseTable(text, '\t'),
  serialize: (value) => serializeTable(value, '\t'),
  format: (text) => formatTable(text, '\t'),
};
