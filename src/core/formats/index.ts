import { FormatError, normalizeNewlines, type Value } from '../model';
import { env, ini, toml } from './config';
import { json, jsonl } from './json';
import { html, markdown } from './markup';
import { csv, tsv } from './tabular';
import type { FormatDef } from './types';
import { xml } from './xml';
import { yaml } from './yaml';

export type { FormatDef, Indent, SerializeOptions } from './types';

export const text: FormatDef = {
  id: 'text',
  name: 'Texto plano',
  extensions: ['txt', 'log'],
  mime: 'text/plain',
  parse: (input) => input,
  serialize: (value: Value) =>
    Array.isArray(value)
      ? value.map((v) => (typeof v === 'string' ? v : json.serialize(v, { indent: 'spaced' }))).join('\n')
      : typeof value === 'string'
        ? value
        : yaml.serialize(value),
  format: (input) =>
    normalizeNewlines(input)
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/\n+$/, ''),
};

export const FORMATS: FormatDef[] = [json, jsonl, xml, yaml, toml, csv, tsv, ini, env, markdown, html, text];

export function findFormat(id: string): FormatDef | undefined {
  return FORMATS.find((f) => f.id === id);
}

export function getFormat(id: string): FormatDef {
  const format = findFormat(id);
  if (!format) throw new FormatError(`Formato desconocido: ${id}`);
  return format;
}

export function formatForFile(name: string): FormatDef | undefined {
  const extension = name.toLowerCase().split('.').pop() ?? '';
  return FORMATS.find((f) => f.extensions.includes(extension));
}
