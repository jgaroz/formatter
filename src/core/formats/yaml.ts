import { parseAllDocuments, stringify, type Document } from 'yaml';
import { FormatError, isObject, type Value, type ValueObject } from '../model';
import type { FormatDef, SerializeOptions } from './types';

function documents(text: string): Document[] {
  const docs = parseAllDocuments(text, { intAsBigInt: true, prettyErrors: true });
  const list = Array.isArray(docs) ? docs : [];
  for (const doc of list) {
    const error = doc.errors[0];
    if (error) {
      const position = error.linePos?.[0];
      throw new FormatError(error.message.split('\n')[0].replace(/ at line \d+.*$/, ''), position?.line, position?.col);
    }
  }
  return list as Document[];
}

/** Devuelve a `number` los enteros que caben sin pérdida y descarta tipos no representables. */
function plain(value: unknown): Value {
  if (typeof value === 'bigint') {
    return value >= Number.MIN_SAFE_INTEGER && value <= Number.MAX_SAFE_INTEGER ? Number(value) : value;
  }
  if (Array.isArray(value)) return value.map(plain);
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Map) return plain(Object.fromEntries(value));
  if (value instanceof Set) return [...value].map(plain);
  if (isObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)])) as ValueObject;
  }
  return (value ?? null) as Value;
}

const indentOf = (options: SerializeOptions) => (typeof options.indent === 'number' && options.indent > 0 ? options.indent : 2);

export const yaml: FormatDef = {
  id: 'yaml',
  name: 'YAML',
  extensions: ['yaml', 'yml'],
  mime: 'application/yaml',
  parse(text) {
    const docs = documents(text);
    if (docs.length === 0) throw new FormatError('El documento está vacío', 1, 1);
    let values: Value[];
    try {
      values = docs.map((doc) => plain(doc.toJS()));
    } catch (error) {
      throw new FormatError((error as Error).message);
    }
    return values.length === 1 ? values[0] : values;
  },
  serialize(value, options = {}) {
    return stringify(value, {
      indent: indentOf(options),
      sortMapEntries: options.sortKeys ?? false,
      lineWidth: 0,
    }).replace(/\n$/, '');
  },
  format(text, options = {}) {
    if (options.sortKeys) return this.serialize(this.parse(text), options);
    // Conserva comentarios y anclas.
    return documents(text)
      .map((doc) => doc.toString({ indent: indentOf(options), lineWidth: 0 }))
      .join('')
      .replace(/\n$/, '');
  },
};
