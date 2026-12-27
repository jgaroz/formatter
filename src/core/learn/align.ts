/**
 * Alineación simultánea de varios textos: busca una plantilla común en la que cada
 * tramo es un literal idéntico en todos o el valor de un mismo campo en cada registro.
 */
import type { Segment } from './pattern';
import { TRANSFORMS } from './transforms';

export type Strings = Record<string, string>;

interface Candidate {
  field: string;
  transform?: string;
  values: string[];
}

const kind = (c: string | undefined) => (c === undefined ? 0 : /\p{L}/u.test(c) ? 1 : /\p{N}/u.test(c) ? 2 : 0);

/** Evita coincidencias a mitad de palabra o de número («1» dentro de «10»). */
export function onBoundary(text: string, start: number, end: number): boolean {
  const before = kind(text[start - 1]);
  const after = kind(text[end]);
  if (before && before === kind(text[start])) return false;
  if (after && after === kind(text[end - 1])) return false;
  return true;
}

export function candidates(records: Strings[]): Candidate[] {
  const fields = [...new Set(records.flatMap((r) => Object.keys(r)))].sort(
    (a, b) => Number(a.startsWith('_')) - Number(b.startsWith('_')),
  );
  const list: Candidate[] = [];
  const seen = new Set<string>();
  for (const transform of [undefined, ...Object.keys(TRANSFORMS)]) {
    for (const field of fields) {
      const values: string[] = [];
      for (const record of records) {
        const raw = record[field] ?? '';
        const value = transform ? TRANSFORMS[transform](raw) : raw;
        if (value === undefined) break;
        values.push(value);
      }
      if (values.length !== records.length || values.every((v) => v === '')) continue;
      const key = `${field} ${values.join(' ')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ field, transform, values });
    }
  }
  return list;
}

export interface Step {
  segment: Segment;
  /** Caracteres consumidos en cada texto. */
  lengths: number[];
}

function slotsAt(strings: string[], positions: number[], list: Candidate[]): Step[] {
  const found: (Step & { total: number; order: number })[] = [];
  list.forEach((candidate, order) => {
    let total = 0;
    for (let i = 0; i < strings.length; i++) {
      const value = candidate.values[i];
      if (!value) continue;
      const p = positions[i];
      if (!strings[i].startsWith(value, p) || !onBoundary(strings[i], p, p + value.length)) return;
      total += value.length;
    }
    if (total === 0) return;
    found.push({
      segment: { field: candidate.field, ...(candidate.transform ? { transform: candidate.transform } : {}) },
      lengths: candidate.values.map((v) => v.length),
      total,
      order,
    });
  });
  // Coincidencia más larga primero; a igualdad, sin transformación y en orden de campo.
  return found.sort((a, b) => b.total - a.total || a.order - b.order);
}

function literalAt(strings: string[], positions: number[]): string | null {
  const c = strings[0][positions[0]];
  if (c === undefined) return null;
  return strings.every((s, i) => s[positions[i]] === c) ? c : null;
}

/** Plantilla que reproduce por completo todos los textos, o `null`. */
export function alignAll(strings: string[], records: Strings[]): Segment[] | null {
  const list = candidates(records);
  const failed = new Set<string>();
  let budget = 50_000;

  const walk = (positions: number[]): Segment[] | null => {
    if (strings.every((s, i) => positions[i] === s.length)) return [];
    const key = positions.join(',');
    if (failed.has(key) || --budget < 0) return null;
    for (const step of slotsAt(strings, positions, list).slice(0, 3)) {
      const rest = walk(positions.map((p, i) => p + step.lengths[i]));
      if (rest) return [step.segment, ...rest];
    }
    const literal = literalAt(strings, positions);
    if (literal !== null) {
      const rest = walk(positions.map((p) => p + 1));
      if (rest) return [literal, ...rest];
    }
    failed.add(key);
    return null;
  };

  // La recursión avanza carácter a carácter: se limita el tamaño para no agotar la pila.
  if (strings.some((s) => s.length > 4000)) return null;
  const result = walk(strings.map(() => 0));
  return result && mergeLiterals(result);
}

/** Avanza mientras todos los textos coincidan (sin vuelta atrás). */
function commonSteps(strings: string[], list: Candidate[]): Step[] {
  const steps: Step[] = [];
  const positions = strings.map(() => 0);
  for (;;) {
    let step = slotsAt(strings, positions, list)[0];
    if (!step) {
      const literal = literalAt(strings, positions);
      if (literal === null) return steps;
      step = { segment: literal, lengths: strings.map(() => 1) };
    }
    steps.push(step);
    step.lengths.forEach((n, i) => (positions[i] += n));
  }
}

export const commonPrefix = (strings: string[], records: Strings[]): Step[] => commonSteps(strings, candidates(records));

const reverse = (s: string) => [...s].reverse().join('');

/** Pasos comunes leídos desde el final; el primero es el más cercano al final. */
export function commonSuffix(strings: string[], records: Strings[]): Step[] {
  const reversed = candidates(records).map((c) => ({ ...c, values: c.values.map(reverse) }));
  return commonSteps(strings.map(reverse), reversed);
}

export function mergeLiterals(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const segment of segments) {
    const last = out[out.length - 1];
    if (typeof segment === 'string' && typeof last === 'string') out[out.length - 1] = last + segment;
    else if (segment !== '') out.push(segment);
  }
  return out;
}
