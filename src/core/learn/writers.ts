/** Deduce cómo escribir la salida: estructura de datos o plantilla de texto. */
import { getFormat } from '../formats';
import type { SerializeOptions } from '../formats/types';
import { deepEqual, isObject, scalarToString, type Value, type ValueObject } from '../model';
import { alignAll, candidates, commonPrefix, commonSuffix, mergeLiterals, onBoundary, type Step, type Strings } from './align';
import { escapeLiteral, isField, segmentsToPattern, type Segment } from './pattern';
import { stringsOf, type Parsed, type Rec } from './records';
import type { DataOutput, TemplateOutput } from './spec';
import { applyTransform, TRANSFORMS } from './transforms';

export class NotDerivable extends Error {}

const show = (value: Value) => {
  const text = scalarToString(value);
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
};

const literalString = (value: Value): Value => (typeof value === 'string' ? escapeLiteral(value) : value);

/** Regla común a `outs[i]` en función del registro `recs[i]`. */
function inferNode(outs: Value[], recs: Rec[], path: string): Value {
  const fields = [...recs[0].keys()].filter((f) => recs.every((r) => r.has(f)));

  // 1. Copia directa (valor o subárbol completo). Se prefiere el campo con el mismo nombre.
  const sorted = [...fields].sort((a, b) => Number(!path.endsWith(a)) - Number(!path.endsWith(b)));
  const direct = sorted.find((f) => outs.every((o, i) => deepEqual(o, recs[i].get(f), true)));
  if (direct !== undefined && !(direct === 'valor' && recs[0].size > 1)) return `{${direct}}`;

  if (outs.every(isObject)) {
    const keys = Object.keys(outs[0] as ValueObject);
    if (outs.some((o) => Object.keys(o as ValueObject).join(' ') !== keys.join(' '))) {
      throw new NotDerivable(`Los registros de salida tienen claves distintas en «${path || 'raíz'}»`);
    }
    return Object.fromEntries(
      keys.map((k) => [k, inferNode(outs.map((o) => (o as ValueObject)[k]), recs, path ? `${path}.${k}` : k)]),
    );
  }
  if (outs.every(Array.isArray)) {
    const arrays = outs as Value[][];
    if (arrays.every((a) => a.length === arrays[0].length)) {
      return arrays[0].map((_, j) => inferNode(arrays.map((a) => a[j]), recs, `${path}.${j}`));
    }
    throw new NotDerivable(`La lista «${path}» tiene distinta longitud según el registro`);
  }

  const scalar = outs.every((o) => o === null || typeof o !== 'object');
  if (scalar) {
    const kind = typeof outs[0];
    const cast = kind === 'number' ? ':number' : kind === 'boolean' ? ':bool' : ':text';
    const matches = (f: string, transform?: string) =>
      outs.every((o, i) => {
        const value = recs[i].get(f);
        if (value === null || typeof value === 'object' || typeof o !== kind) return false;
        let text = applyTransform(scalarToString(value), transform);
        if (kind === 'boolean') text = /^(true|yes|si|sí|1)$/i.test(text) ? 'true' : /^(false|no|0)$/i.test(text) ? 'false' : text;
        if (kind === 'number') text = String(Number(text.trim().replace(',', '.')));
        return text === scalarToString(o);
      });
    // 2. Mismo valor con otro tipo.
    const converted = sorted.find((f) => matches(f));
    if (converted) return `{${converted}${cast}}`;
    // 3. Con una transformación.
    for (const transform of Object.keys(TRANSFORMS)) {
      const found = sorted.find((f) => recs.every((r) => TRANSFORMS[transform](scalarToString(r.get(f))) !== undefined) && matches(f, transform));
      if (found) return `{${found}|${transform}${kind === 'string' ? '' : cast}}`;
    }
    // 4. Constante.
    if (outs.every((o) => deepEqual(o, outs[0]))) return literalString(outs[0]);
    // 5. Texto compuesto por varios campos.
    if (kind === 'string') {
      const strings = recs.map((r, i) => stringsOf(r, i));
      const segments = alignAll(outs as string[], strings);
      if (segments?.some(isField)) return segmentsToPattern(segments);
    }
  }
  const example = outs.find((o) => !deepEqual(o, outs[0])) ?? outs[0];
  throw new NotDerivable(`No sé de dónde sale «${show(example)}» en «${path || 'raíz'}»`);
}

/** Estructura de salida a partir de todos los ejemplos a la vez. */
export function inferShape(outs: Value[], parsed: Parsed[], path = ''): Value {
  const everyList = parsed.every((p) => p.isList);
  if (everyList && outs.every((o, i) => Array.isArray(o) && o.length === parsed[i].records.length)) {
    const items = (outs as Value[][]).flat();
    const recs = parsed.flatMap((p) => p.records);
    if (items.length === 0) throw new NotDerivable('Los ejemplos no contienen registros');
    return { $each: inferNode(items, recs, path) };
  }
  if (!everyList) return inferNode(outs, parsed.map((p) => p.records[0]), path);
  if (outs.every(isObject)) {
    const keys = Object.keys(outs[0] as ValueObject);
    if (outs.every((o) => Object.keys(o as ValueObject).join(' ') === keys.join(' '))) {
      return Object.fromEntries(
        keys.map((k) => [k, inferShape(outs.map((o) => (o as ValueObject)[k]), parsed, path ? `${path}.${k}` : k)]),
      );
    }
  }
  if (parsed.every((p) => p.records.length === 1)) return inferNode(outs, parsed.map((p) => p.records[0]), path);
  if (outs.every((o) => deepEqual(o, outs[0]))) return literalString(outs[0]);
  throw new NotDerivable(`La salida no sigue la lista de registros de la entrada en «${path || 'raíz'}»`);
}

/**
 * ¿La primera fila de un CSV de salida es una cabecera? No lo es si contiene números o
 * valores de la entrada que allí no hacían de nombre de campo.
 */
export function hasPlausibleHeader(header: string[], input: string): boolean {
  const lower = input.toLocaleLowerCase('es');
  const firstLine = lower.split('\n', 1)[0].split(/[,;\t|]/).map((c) => c.trim().replace(/^"|"$/g, ''));
  return header.every((raw) => {
    const cell = raw.toLocaleLowerCase('es');
    if (/^-?\d+([.,]\d+)?$/.test(cell)) return false;
    if (firstLine.includes(cell)) return true;
    const at = lower.indexOf(cell);
    if (at < 0) return true;
    const quoted = cell.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(${quoted}["']?\\s*[:=])|(<${quoted}[\\s>/])`).test(lower);
  });
}

/** Combinaciones de estilo que se prueban para reproducir la salida exacta. */
export function styleOptions(format: string): SerializeOptions[] {
  const sorted = (list: SerializeOptions[]) => [...list, ...list.map((o) => ({ ...o, sortKeys: true }))];
  if (format === 'json') return sorted([{ indent: 2 }, { indent: 4 }, { indent: 'tab' }, { indent: 0 }, { indent: 'spaced' }]);
  if (format === 'xml') return [{ indent: 2 }, { indent: 4 }, { indent: 'tab' }, { indent: 0 }];
  if (format === 'yaml') return sorted([{ indent: 2 }, { indent: 4 }]);
  if (format === 'csv') return [{ delimiter: ',' }, { delimiter: ';' }, { delimiter: '|' }];
  return [{}];
}

export function dataOutput(format: string, shape: Value, options: SerializeOptions): DataOutput {
  getFormat(format);
  return { type: 'data', format, ...options, shape };
}

// --- Plantillas de texto: cabecera + fila repetida + separador + pie ---

export interface TemplateSample {
  output: string;
  records: Strings[];
}

const sum = (steps: Step[], i: number) => steps.reduce((total, s) => total + s.lengths[i], 0);

/** Recorta pasos hasta que quepan en el hueco disponible de cada registro. */
function fit(steps: Step[], limits: number[]): Step[] {
  const used = limits.map(() => 0);
  const out: Step[] = [];
  for (const step of steps) {
    if (step.lengths.some((n, i) => used[i] + n > limits[i])) break;
    step.lengths.forEach((n, i) => (used[i] += n));
    out.push(step);
  }
  return out;
}

function occurrences(text: string, value: string, from: number): number[] {
  const out: number[] = [];
  for (let at = text.indexOf(value, from); at >= 0 && out.length < 4; at = text.indexOf(value, at + 1)) {
    if (onBoundary(text, at, at + value.length)) out.push(at);
  }
  return out;
}

function buildTemplate(header: string, row: Segment[], separator: string, footer: string, output: string): TemplateOutput {
  // Los saltos de línea iniciales de la fila pasan a cabecera y separador (equivalente y más legible).
  const first = row[0];
  if (typeof first === 'string' && first.includes('\n')) {
    const cut = first.lastIndexOf('\n') + 1;
    header += first.slice(0, cut);
    separator += first.slice(0, cut);
    row = [first.slice(cut), ...row.slice(1)];
  }
  const last = row[row.length - 1];
  if (separator === '' && typeof last === 'string' && last.includes('\n')) {
    const cut = last.indexOf('\n');
    separator = last.slice(cut);
    footer = last.slice(cut) + footer;
    row = [...row.slice(0, -1), last.slice(0, cut)];
  }
  const trimmed = output.trimStart();
  return {
    type: 'template',
    header: escapeLiteral(header),
    row: segmentsToPattern(mergeLiterals(row)),
    separator: escapeLiteral(separator),
    footer: escapeLiteral(footer),
    ...(/^[[{]/.test(trimmed) ? { escape: 'json' as const } : trimmed.startsWith('<') ? { escape: 'xml' as const } : {}),
  };
}

/** Plantillas candidatas para una salida con varios registros. */
export function* templateCandidates(samples: TemplateSample[]): Generator<TemplateOutput> {
  if (samples.every((s) => s.records.length === 1)) {
    const segments = alignAll(
      samples.map((s) => s.output),
      samples.map((s) => s.records[0]),
    );
    if (segments?.some(isField)) {
      yield buildTemplate('', segments, '\n', '', samples[0].output);
    }
    return;
  }

  const base = [...samples].sort((a, b) => b.records.length - a.records.length)[0];
  const { output, records } = base;
  const distinct = (values: string[]) => new Set(values).size * values.join('').length;
  const anchors = candidates(records)
    .filter((c) => c.values.every((v) => v !== ''))
    .sort((a, b) => distinct(b.values) - distinct(a.values))
    .slice(0, 16);

  for (const anchor of anchors) {
    for (const start of occurrences(output, anchor.values[0], 0)) {
      const at = [start];
      for (let i = 1; i < records.length; i++) {
        const next = occurrences(output, anchor.values[i], at[i - 1] + anchor.values[i - 1].length)[0];
        if (next === undefined) break;
        at.push(next);
      }
      if (at.length !== records.length) continue;
      const ends = at.map((p, i) => p + anchor.values[i].length);
      const after = ends.map((e, i) => output.slice(e, at[i + 1] ?? output.length));
      const before = at.map((p, i) => output.slice(i === 0 ? 0 : ends[i - 1], p));

      const suffix = fit(commonPrefix(after, records), after.map((s) => s.length));
      const room = before.map((s, i) => s.length - (i === 0 ? 0 : sum(suffix, i - 1)));
      const prefix = fit(commonSuffix(before, records), room);

      const separators = records
        .slice(1)
        .map((_, i) => output.slice(ends[i] + sum(suffix, i), at[i + 1] - sum(prefix, i + 1)));
      if (separators.some((s) => s !== separators[0])) continue;

      const slot: Segment = { field: anchor.field, ...(anchor.transform ? { transform: anchor.transform } : {}) };
      const row = mergeLiterals([...prefix.map((s) => s.segment).reverse(), slot, ...suffix.map((s) => s.segment)]);
      const last = records.length - 1;
      yield buildTemplate(
        output.slice(0, at[0] - sum(prefix, 0)),
        row,
        separators[0] ?? '\n',
        output.slice(ends[last] + sum(suffix, last)),
        output,
      );
    }
  }
}
