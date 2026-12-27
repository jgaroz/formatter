/** La estructura de salida es un documento con huecos: `{campo}`, `$each`, `$records`, `$source`. */
import { isObject, scalarToString, type Value, type ValueObject } from '../model';
import { isField, parsePattern, type FieldSegment } from './pattern';
import { unflatten, type Parsed, type Rec } from './records';
import { applyTransform } from './transforms';

export interface RenderContext {
  parsed: Parsed;
  missing: Set<string>;
}

function lookup(segment: FieldSegment, rec: Rec | undefined, index: number, context: RenderContext): Value {
  if (segment.field === '_n') return index + 1;
  if (segment.field === '_count') return context.parsed.records.length;
  if (!rec?.has(segment.field)) {
    context.missing.add(segment.field);
    return null;
  }
  return rec.get(segment.field)!;
}

function cast(value: Value, type?: string): Value {
  if (type === 'number' || type === 'int') {
    const text = scalarToString(value).trim().replace(',', '.');
    if (!/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(text)) return value;
    if (/^-?\d+$/.test(text) && !Number.isSafeInteger(Number(text))) return BigInt(text);
    return Number(text);
  }
  if (type === 'bool') {
    const s = scalarToString(value).toLowerCase();
    if (['true', 'yes', 'si', 'sí', '1'].includes(s)) return true;
    if (['false', 'no', '0'].includes(s)) return false;
    return value;
  }
  if (type === 'word' || type === 'text') return scalarToString(value);
  return value;
}

function fill(text: string, rec: Rec | undefined, index: number, context: RenderContext): Value {
  const segments = parsePattern(text);
  // Un único hueco conserva el tipo del valor; mezclado con texto se interpola.
  if (segments.length === 1 && isField(segments[0])) {
    const segment = segments[0];
    const value = lookup(segment, rec, index, context);
    if (segment.transform) return cast(applyTransform(scalarToString(value), segment.transform), segment.type);
    return cast(value, segment.type);
  }
  return segments
    .map((s) => (isField(s) ? applyTransform(scalarToString(lookup(s, rec, index, context)), s.transform) : s))
    .join('');
}

export function renderShape(shape: Value, context: RenderContext, rec = context.parsed.records[0], index = 0): Value {
  if (typeof shape === 'string') {
    if (shape === '$source') return context.parsed.source;
    if (shape === '$records') return context.parsed.records.map((r) => recordValue(r));
    return fill(shape, rec, index, context);
  }
  if (Array.isArray(shape)) return shape.map((item) => renderShape(item, context, rec, index));
  if (isObject(shape)) {
    const keys = Object.keys(shape);
    if (keys.length === 1 && keys[0] === '$each') {
      return context.parsed.records.map((r, i) => renderShape(shape.$each, context, r, i));
    }
    return Object.fromEntries(keys.map((k) => [k, renderShape(shape[k], context, rec, index)])) as ValueObject;
  }
  return shape;
}

/** Reconstruye el objeto de un registro a partir de sus rutas de primer nivel. */
export function recordValue(rec: Rec): Value {
  const top = [...rec].filter(([path]) => !path.includes('.') || !rec.has(path.slice(0, path.lastIndexOf('.'))));
  return unflatten(top);
}
