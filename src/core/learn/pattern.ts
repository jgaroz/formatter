/**
 * Lenguaje de patrones: texto literal con huecos `{campo}`, `{campo:tipo}` o
 * `{campo|transformación}`. `{{campo}}` es un literal `{campo}` y `{_}` se ignora.
 */
import { coerceScalar, FormatError, type Value } from '../model';
import { TRANSFORMS } from './transforms';

export interface FieldSegment {
  field: string;
  type?: string;
  transform?: string;
}
export type Segment = string | FieldSegment;

export const isField = (segment: Segment): segment is FieldSegment => typeof segment !== 'string';

// Admite espacios interiores (claves como «Nombre completo») y atributos XML (`@id`).
const NAME = String.raw`[\p{L}\p{N}_@#](?:[\p{L}\p{N}_.@# \-]*[\p{L}\p{N}_.@#\-])?`;
const BODY = String.raw`(${NAME})(?:\|([a-z0-9_]+))?(?::(enum\([^(){}]*\)|[a-z]+))?`;
const PLACEHOLDER = new RegExp(String.raw`\{\{(${NAME}(?:[|:][^{}]*)?)\}\}|\{${BODY}\}`, 'gu');

const TYPE_PATTERNS: Record<string, RegExp> = {
  text: /^[\s\S]*$/,
  word: /^\S+$/,
  int: /^-?\d+$/,
  number: /^-?\d+([.,]\d+)?([eE][+-]?\d+)?$/,
  date: /^(\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})$/,
  time: /^\d{1,2}:\d{2}(:\d{2}([.,]\d+)?)?$/,
  datetime: /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}([.,]\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@.]+$/,
  url: /^[a-z][a-z0-9+.-]*:\/\/\S+$/i,
  ip: /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/,
  bool: /^(true|false|yes|no|si|sí|0|1)$/i,
};

export const TYPE_LABELS: Record<string, string> = {
  text: 'texto',
  word: 'una palabra',
  int: 'un entero',
  number: 'un número',
  date: 'una fecha',
  time: 'una hora',
  datetime: 'fecha y hora',
  email: 'un email',
  url: 'una URL',
  ip: 'una IP',
  bool: 'un booleano',
};

export function enumValues(type: string): string[] | undefined {
  const match = /^enum\((.*)\)$/.exec(type);
  return match ? match[1].split('|').map((v) => v.trim()) : undefined;
}

export const isFieldType = (type: string) => Object.hasOwn(TYPE_PATTERNS, type) || enumValues(type) !== undefined;

export function matchesType(value: string, type = 'text'): boolean {
  const options = enumValues(type);
  if (options) return options.includes(value);
  return TYPE_PATTERNS[type]?.test(value) ?? true;
}

export function typedValue(value: string, type?: string): Value {
  return type === 'int' || type === 'number' || type === 'bool' ? coerceScalar(value) : value;
}

export function parsePattern(pattern: string): Segment[] {
  const segments: Segment[] = [];
  let literal = '';
  let last = 0;
  for (const match of pattern.matchAll(PLACEHOLDER)) {
    literal += pattern.slice(last, match.index);
    last = match.index + match[0].length;
    const [, escaped, field, transform, type] = match;
    if (escaped !== undefined) {
      literal += `{${escaped}}`;
      continue;
    }
    if (type && !isFieldType(type)) throw new FormatError(`Tipo desconocido «${type}» en {${field}}`);
    if (transform && !Object.hasOwn(TRANSFORMS, transform)) {
      throw new FormatError(`Transformación desconocida «${transform}» en {${field}}`);
    }
    if (literal) segments.push(literal);
    literal = '';
    segments.push({ field, ...(type ? { type } : {}), ...(transform ? { transform } : {}) });
  }
  literal += pattern.slice(last);
  if (literal) segments.push(literal);
  return segments;
}

export const escapeLiteral = (text: string) => text.replace(new RegExp(String.raw`\{(${NAME}(?:[|:][^{}]*)?)\}`, 'gu'), '{{$1}}');

export function segmentsToPattern(segments: Segment[]): string {
  return segments
    .map((s) => {
      if (!isField(s)) return escapeLiteral(s);
      return `{${s.field}${s.transform ? `|${s.transform}` : ''}${s.type && s.type !== 'text' ? `:${s.type}` : ''}}`;
    })
    .join('');
}

export type MatchResult =
  | { ok: true; values: Record<string, string> }
  | { ok: false; message: string; position: number };

/** Un espacio del patrón admite uno o varios espacios. Devuelve el final de la coincidencia o -1. */
function literalAt(text: string, position: number, literal: string): number {
  let p = position;
  for (let i = 0; i < literal.length; i++) {
    if (literal[i] === ' ') {
      if (text[p] !== ' ') return -1;
      while (text[p] === ' ' && literal[i + 1] !== ' ') p++;
      if (literal[i + 1] === ' ') p++;
    } else if (text[p++] !== literal[i]) {
      return -1;
    }
  }
  return p;
}

const show = (literal: string) => literal.replace(/\n/g, '⏎').replace(/\t/g, '⇥');

/** Coincidencia con vuelta atrás y memoria de fallos: coste polinómico, sin expresiones regulares. */
export function matchPattern(segments: Segment[], text: string): MatchResult {
  const failed = new Set<string>();
  const values: Record<string, string> = {};
  let best = { position: -1, message: 'La línea no encaja con el patrón' };

  const report = (position: number, message: string) => {
    if (position > best.position) best = { position, message };
  };

  const walk = (index: number, position: number): boolean => {
    if (index === segments.length) {
      if (position === text.length) return true;
      report(position, `Sobra texto al final: «${text.slice(position, position + 30)}»`);
      return false;
    }
    const segment = segments[index];
    if (!isField(segment)) {
      const end = literalAt(text, position, segment);
      if (end < 0) {
        report(position, `Se esperaba «${show(segment)}»`);
        return false;
      }
      return walk(index + 1, end);
    }
    const key = `${index}:${position}`;
    if (failed.has(key)) return false;
    const next = segments[index + 1];
    const isLast = index === segments.length - 1;
    for (let end = isLast ? text.length : position; end <= text.length; end++) {
      if (typeof next === 'string' && literalAt(text, end, next) < 0) continue;
      const value = text.slice(position, end);
      if (!matchesType(value, segment.type)) {
        const expected = enumValues(segment.type!) ? `uno de ${enumValues(segment.type!)!.join(', ')}` : TYPE_LABELS[segment.type!];
        report(position, `{${segment.field}} debe ser ${expected}; se encontró «${value.slice(0, 30)}»`);
        continue;
      }
      if (walk(index + 1, end)) {
        if (segment.field !== '_') values[segment.field] = value;
        return true;
      }
    }
    if (typeof next === 'string') report(position, `Se esperaba «${show(next)}» después de {${segment.field}}`);
    failed.add(key);
    return false;
  };

  if (!walk(0, 0)) return { ok: false, ...best };
  // La vuelta atrás asigna los campos del último al primero: se restaura el orden del patrón.
  const ordered = segments.filter(isField).flatMap((s) => (s.field === '_' ? [] : [[s.field, values[s.field]]]));
  return { ok: true, values: Object.fromEntries(ordered) };
}
