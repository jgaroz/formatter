/** Genera ficheros de ejemplo que cumplen la especificación de un formato. */
import { getFormat } from '../formats';
import { coerceScalar, FormatError, isObject, type Diagnostic, type Value } from '../model';
import { applySpec, readInput } from '../learn/apply';
import { isField, matchPattern, parsePattern, segmentsToPattern, type FieldSegment, type Segment } from '../learn/pattern';
import { stringsOf, unflatten } from '../learn/records';
import type { FormatSpec } from '../learn/spec';
import { fakeByType, Random } from './random';

export interface GenerateOptions {
  count: number;
  seed: number;
  /** Entradas de ejemplo: sus valores se reutilizan para que el resultado sea realista. */
  examples?: string[];
}

export interface Generated {
  input: string;
  output: string;
  diagnostics: Diagnostic[];
}

/** Nombre interno de cada hueco `{_}`, para poder recoger sus valores de los ejemplos. */
const IGNORED = '_ignorado';

const nameIgnored = (segments: Segment[]) =>
  segments.map((s, i) => (isField(s) && s.field === '_' ? { ...s, field: `${IGNORED}${i}` } : s));

/** Valores observados por campo en las entradas de ejemplo. */
export function observedValues(spec: FormatSpec, examples: string[]): Map<string, string[]> {
  const out = new Map<string, Set<string>>();
  const { pattern } = spec.input;
  const input = pattern ? { ...spec.input, pattern: segmentsToPattern(nameIgnored(parsePattern(pattern))) } : spec.input;
  for (const example of examples) {
    readInput(input, example).records.forEach((rec, i) => {
      for (const [field, value] of Object.entries(stringsOf(rec, i))) {
        // Un hueco ignorado que viene vacío en los ejemplos puede generarse vacío.
        if (field === '_n' || (value === '' && !field.startsWith(IGNORED))) continue;
        if (!out.has(field)) out.set(field, new Set());
        out.get(field)!.add(value);
      }
    });
  }
  return new Map([...out].map(([k, v]) => [k, [...v]]));
}

export function generateFromSpec(spec: FormatSpec, options: GenerateOptions): Generated {
  const random = new Random(options.seed);
  const observed = observedValues(spec, options.examples ?? []);
  const count = Math.max(1, Math.min(10_000, Math.floor(options.count) || 1));

  const value = (name: string, type: string | undefined) => {
    const seen = observed.get(name);
    const kind = type ?? 'text';
    // Identificadores, fechas y números se inventan; los textos se toman de los ejemplos.
    if (seen && seen.length && (kind === 'text' || kind === 'word')) return random.pick(seen);
    return fakeByType(kind, name, random);
  };

  const { input } = spec;
  let text: string;
  if (input.type === 'data' || input.type === 'keyvalue') {
    const fields: Record<string, string> = { ...input.fields };
    for (const name of observed.keys()) fields[name] ??= observed.get(name)!.every((v) => /^-?\d+$/.test(v)) ? 'int' : 'text';
    const names = Object.keys(fields).filter((n) => !Object.keys(fields).some((other) => other.startsWith(`${n}.`)));
    if (names.length === 0) {
      throw new FormatError('La especificación no declara campos: añade `input.fields` o un ejemplo.');
    }
    const records = Array.from({ length: count }, () =>
      unflatten(
        names.map((n): [string, Value] => {
          const raw = value(n, fields[n]);
          return [n, ['int', 'number', 'bool'].includes(fields[n]) ? coerceScalar(raw) : raw];
        }),
      ),
    );
    if (input.type === 'keyvalue') {
      const separator = input.separator ?? ':';
      text = records
        .map((r) => names.map((n) => `${n}${separator} ${String(isObject(r) ? (lookup(r, n) ?? '') : '')}`).join('\n'))
        .join('\n\n');
    } else {
      const single = count === 1 && spec.output.type === 'data' && spec.output.shape === '$source';
      text = getFormat(input.format!).serialize(single ? records[0] : records);
    }
  } else {
    const segments = nameIgnored(parsePattern(input.pattern!));
    // Los huecos ignorados repiten un valor de los ejemplos, así conservan su forma.
    const ignored = (s: FieldSegment) => {
      const seen = observed.get(s.field);
      return seen ? random.pick(seen) : fakeByType(s.type ?? 'word', '', random);
    };
    const row = () => {
      for (let attempt = 0; attempt < 20; attempt++) {
        const values = new Map<FieldSegment, string>();
        const line = segments
          .map((s) => {
            if (!isField(s)) return s;
            const v = s.field.startsWith(IGNORED) ? ignored(s) : value(s.field, s.type);
            values.set(s, v);
            return v;
          })
          .join('');
        // Se comprueba que la línea se lee con los mismos valores que se escribieron.
        const match = matchPattern(segments, line);
        if (match.ok && [...values].every(([s, v]) => s.field.startsWith(IGNORED) || match.values[s.field] === v)) return line;
      }
      throw new FormatError('No se pueden generar datos que encajen sin ambigüedad con el patrón.');
    };
    const rows = Array.from({ length: input.type === 'document' ? 1 : count }, row);
    const skipped = Array.from({ length: input.skip ?? 0 }, () => `${input.comment ?? '#'} cabecera`);
    text = [...skipped, rows.join(input.type === 'blocks' ? '\n\n' : '\n')].join('\n');
  }

  const applied = spec.output.type === 'ai' ? { output: '', diagnostics: [] } : applySpec(spec, text);
  return { input: text, output: applied.output, diagnostics: applied.diagnostics };
}

function lookup(record: Value, path: string): Value | undefined {
  return path.split('.').reduce<Value | undefined>((v, key) => (isObject(v) ? v[key] : undefined), record);
}
