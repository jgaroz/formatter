/** Deduce cómo leer la entrada de los ejemplos (patrones de línea, bloques, clave-valor). */
import { detectFormats } from '../formats/detect';
import { getFormat } from '../formats';
import { findRecords } from '../formats/tabular';
import type { Value } from '../model';
import { onBoundary, type Strings } from './align';
import { chunks } from './apply';
import { isField, matchesType, parsePattern, segmentsToPattern, type Segment } from './pattern';
import { recordOf, stringsOf } from './records';
import type { InputSpec } from './spec';
import { TRANSFORMS } from './transforms';

export const DATA_FORMATS = ['json', 'jsonl', 'xml', 'yaml', 'toml', 'csv', 'tsv', 'ini', 'env'];

/** Un CSV sin cabecera se delata porque su «cabecera» son datos: números o valores que salen en la salida. */
function plausibleHeader(id: string, input: string, outputValues: Set<string>): boolean {
  if (id !== 'csv' && id !== 'tsv') return true;
  const records = findRecords(getFormat(id).parse(input));
  const header = records.length ? Object.keys(records[0] as object) : [];
  return header.every((cell) => !/^-?\d+([.,]\d+)?$/.test(cell) && !outputValues.has(cell.toLocaleLowerCase('es')));
}

export function dataReaders(inputs: string[], outputValues: Set<string>): InputSpec[] {
  return detectFormats(inputs[0])
    .filter((id) => DATA_FORMATS.includes(id))
    .filter((id) =>
      inputs.every((input) => {
        try {
          getFormat(id).parse(input);
          return plausibleHeader(id, input, outputValues);
        } catch {
          return false;
        }
      }),
    )
    .map((format) => ({ type: 'data', format }));
}

export function keyValueReader(inputs: string[]): InputSpec | null {
  for (const separator of [':', '=']) {
    const line = new RegExp(`^\\s*[\\p{L}_][\\p{L}\\p{N}_ .\\-]{0,40}${separator}(\\s|${separator === '=' ? '|' : '$'})`, 'u');
    const lines = inputs.flatMap((i) => i.split('\n')).filter((l) => l.trim() !== '');
    if (lines.length >= 2 && lines.every((l) => line.test(l))) return { type: 'keyvalue', separator };
  }
  return null;
}

interface Token {
  text: string;
  kind: 'space' | 'punct' | 'word' | 'value';
}

const ENTITIES = [
  /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/y,
  /\d{4}-\d{2}-\d{2}/y,
  /\d{1,2}\/\d{1,2}\/\d{2,4}/y,
  /\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?/y,
  /[a-z][a-z0-9+.-]*:\/\/[^\s"'<>,;]+/iy,
  /[\p{L}\p{N}._+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/uy,
  /(?:\d{1,3}\.){3}\d{1,3}/y,
  /-?\d+[.,]\d+(?![.,]?\d)/y,
];
const WORD = /[\p{L}\p{N}_]+(?:[-.'][\p{L}\p{N}_]+)*/uy;
const QUOTED = /"((?:[^"\\\n]|\\.)*)"/y;

const stickyAt = (regex: RegExp, text: string, at: number) => {
  regex.lastIndex = at;
  return regex.exec(text);
};

export function tokenize(line: string, quotedAsValue = true): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  outer: while (at < line.length) {
    const quoted = quotedAsValue ? stickyAt(QUOTED, line, at) : null;
    if (quoted) {
      tokens.push({ text: '"', kind: 'punct' });
      if (quoted[1]) tokens.push({ text: quoted[1], kind: 'value' });
      tokens.push({ text: '"', kind: 'punct' });
      at += quoted[0].length;
      continue;
    }
    const previous = line[at - 1];
    if (previous === undefined || !/[\p{L}\p{N}]/u.test(previous)) {
      for (const entity of ENTITIES) {
        const found = stickyAt(entity, line, at);
        if (found) {
          tokens.push({ text: found[0], kind: 'value' });
          at += found[0].length;
          continue outer;
        }
      }
    }
    const word = stickyAt(WORD, line, at);
    if (word) {
      tokens.push({ text: word[0], kind: 'word' });
      at += word[0].length;
    } else if (line[at] === ' ') {
      while (line[at] === ' ') at++;
      tokens.push({ text: ' ', kind: 'space' });
    } else {
      tokens.push({ text: line[at++], kind: 'punct' });
    }
  }
  return tokens;
}

function lcs(a: string[], b: string[]): string[] {
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const out: string[] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      out.push(a[i]);
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  return out;
}

const isKey = (tokens: Token[], i: number) =>
  tokens[i].kind === 'word' && /\p{L}/u.test(tokens[i].text) && (tokens[i + 1]?.text === '=' || tokens[i + 1]?.text === ':');

/** Palabra suelta y sin cifras («Pedido», «para»), no parte de una estructura como `05/Jan/2024`. */
const isFiller = (tokens: Token[], i: number) =>
  tokens[i].kind === 'word' &&
  !/\p{N}/u.test(tokens[i].text) &&
  [tokens[i - 1], tokens[i + 1]].every((t) => !t || t.kind === 'space' || t.text === ':' || t.text === '=');

const LEVELS = /^(TRACE|DEBUG|INFO|NOTICE|WARN|WARNING|ERROR|FATAL|CRITICAL)$/i;

const KIND_NAMES: [type: string, name: string][] = [
  ['int', 'numero'],
  ['number', 'numero'],
  ['datetime', 'fecha_hora'],
  ['date', 'fecha'],
  ['time', 'hora'],
  ['email', 'email'],
  ['url', 'url'],
  ['ip', 'ip'],
];

function guessName(before: string, values: string[]): string {
  const key = /([\p{L}_][\p{L}\p{N}_-]*)["']?\s*[=:]\s*["'[(]?$/u.exec(before)?.[1];
  if (key) return key;
  const filled = values.filter((v) => v !== '');
  if (filled.length && filled.every((v) => LEVELS.test(v))) return 'nivel';
  for (const [type, name] of KIND_NAMES) {
    if (filled.length && filled.every((v) => matchesType(v, type))) return name;
  }
  return filled.some((v) => /\s/.test(v)) ? 'texto' : 'campo';
}

/** Añade a cada campo el tipo más específico que cumplen todos sus valores. */
function fieldType(values: string[]): string | undefined {
  const filled = values.filter((v) => v !== '');
  if (filled.length === 0 || filled.length !== values.length) return undefined;
  if (filled.some((v) => /^-?0\d/.test(v)) && filled.every((v) => /^\d+$/.test(v))) return undefined;
  return ['int', 'number', 'datetime', 'date', 'time', 'email', 'url', 'ip'].find((type) => filled.every((v) => matchesType(v, type)));
}

/** Indica si el texto (o una forma equivalente) aparece en la salida. */
function appearsIn(output: string, value: string): boolean {
  const lower = output.toLocaleLowerCase('es');
  return [...variants(value), TRANSFORMS.year(value)].some((variant) => {
    if (!variant) return false;
    const needle = variant.toLocaleLowerCase('es');
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + 1)) {
      if (onBoundary(output, at, at + needle.length)) return true;
    }
    return false;
  });
}

/** Lo que la salida usa es un campo; las palabras que ignora son texto fijo. */
function markUsed(tokens: Token[], output: string): Token[] {
  const marked: Token[] = tokens.map((t) =>
    (t.kind === 'word' || t.kind === 'value') && appearsIn(output, t.text) ? { text: t.text, kind: 'value' } : t,
  );
  // Une tramos contiguos que la salida usa juntos («Ana López», «api/login»).
  for (let i = 0; i + 2 < marked.length; ) {
    const [a, gap, b] = marked.slice(i, i + 3);
    const joined = a.text + gap.text + b.text;
    if (a.kind === 'value' && b.kind === 'value' && (gap.kind === 'space' || gap.kind === 'punct') && appearsIn(output, joined)) {
      marked.splice(i, 3, { text: joined, kind: 'value' });
    } else i++;
  }
  return marked;
}

/**
 * Patrón común a un conjunto de líneas. `smart` evita trocear texto libre por sus espacios.
 * Con `output`, las palabras que la salida no usa se consideran texto fijo.
 */
export function inferLinePattern(lines: string[], smart: boolean, output?: string): string {
  const tokenized = lines
    .slice(0, 200)
    .map((line) => (output === undefined ? tokenize(line) : markUsed(tokenize(line, false), output)));
  // Palabras seguidas de `=` o `:` presentes en todas las líneas: son claves literales.
  const keySets = tokenized.map((t) => new Set(t.flatMap((token, i) => (isKey(t, i) ? [token.text + t[i + 1].text] : []))));
  const keys = new Set([...keySets[0]].filter((k) => keySets.every((set) => set.has(k))));
  const delimiters = tokenized.map((t) =>
    t.flatMap((token, i) =>
      token.kind === 'space' ||
      token.kind === 'punct' ||
      (output !== undefined && isFiller(t, i)) ||
      (isKey(t, i) && keys.has(token.text + t[i + 1].text))
        ? [{ text: token.text, at: i }]
        : [],
    ),
  );

  let common = delimiters[0].map((d) => d.text).slice(0, 80);
  for (const line of delimiters.slice(1)) common = lcs(common, line.map((d) => d.text));

  // Posición de cada delimitador común en cada línea (la primera posible).
  const positions = delimiters.map((line) => {
    let cursor = 0;
    return common.map((text) => {
      while (line[cursor].text !== text) cursor++;
      return line[cursor++].at;
    });
  });

  let keep = common.map((_, i) => i);
  const spacesVary = output === undefined && delimiters.some((line) => line.filter((d) => d.text === ' ').length !== common.filter((c) => c === ' ').length);
  if (smart && spacesVary) {
    const touchesPunct = (k: number) =>
      positions.every((p, line) => {
        const tokens = tokenized[line];
        return tokens[p[k] - 1]?.kind === 'punct' || tokens[p[k] + 1]?.kind === 'punct';
      });
    const structural = (k: number) =>
      positions.every((p, line) => {
        const gap = tokenized[line].slice(k === 0 ? 0 : p[k - 1] + 1, p[k]);
        return gap.length === 0 || (gap.length === 1 && (gap[0].kind === 'value' || /^(\d+|[\p{Lu}_]{2,})$/u.test(gap[0].text) || LEVELS.test(gap[0].text)));
      });
    const spaces = keep.filter((k) => common[k] === ' ');
    const firstFree = spaces.find((k) => !touchesPunct(k) && !structural(k));
    if (firstFree !== undefined) keep = keep.filter((k) => common[k] !== ' ' || k < firstFree || touchesPunct(k));
  }

  const parts: (string | { values: string[] })[] = [];
  const gap = (line: number, from: number, to: number) =>
    tokenized[line]
      .slice(from, to)
      .map((t) => t.text)
      .join('');
  // Los huecos vacíos en todas las líneas no son campos.
  const addGap = (from: (p: number[]) => number, to: (p: number[], line: number) => number) => {
    const values = positions.map((p, line) => gap(line, from(p), to(p, line)));
    if (values.some((v) => v !== '')) parts.push({ values });
  };
  keep.forEach((k, index) => {
    addGap(
      (p) => (index === 0 ? 0 : p[keep[index - 1]] + 1),
      (p) => p[k],
    );
    const last = parts[parts.length - 1];
    if (typeof last === 'string') parts[parts.length - 1] = last + common[k];
    else parts.push(common[k]);
  });
  addGap(
    (p) => (keep.length === 0 ? 0 : p[keep[keep.length - 1]] + 1),
    (_, line) => tokenized[line].length,
  );

  const used = new Map<string, number>();
  const segments: Segment[] = parts.map((part, i) => {
    if (typeof part === 'string') return part;
    const before = i > 0 ? (parts[i - 1] as string) : '';
    const base = guessName(before, part.values);
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    const type = fieldType(part.values);
    return { field: count === 1 ? base : `${base}_${count}`, ...(type ? { type } : {}) };
  });
  return segmentsToPattern(segments);
}

export function lineReaders(inputs: string[], outputs: string[]): InputSpec[] {
  const out: InputSpec[] = [];
  const split = (input: InputSpec) => inputs.map((i) => chunks(input, i).map((c) => c.text));

  // Bloques de varias líneas separados por líneas en blanco, con la misma estructura.
  const blocks = split({ type: 'blocks', pattern: '-' }).flat().map((b) => b.split('\n'));
  const height = blocks[0]?.length ?? 0;
  const hasBlocks = inputs.some((i) => i.trim().includes('\n\n'));
  if (hasBlocks && height > 1 && blocks.every((b) => b.length === height)) {
    const pattern = Array.from({ length: height }, (_, row) => inferLinePattern(blocks.map((b) => b[row]), true));
    out.push({ type: 'blocks', pattern: uniqueFields(pattern.join('\n')) });
  }

  const lines = split({ type: 'lines', pattern: '-' }).flat();
  if (lines.length === 0) return out;
  const output = outputs.join('\n');
  for (const [smart, context] of [[false, output], [true, undefined], [false, undefined]] as const) {
    const pattern = inferLinePattern(lines, smart, context);
    if (!out.some((o) => o.pattern === pattern)) out.push({ type: 'lines', pattern });
  }
  return out;
}

function uniqueFields(pattern: string): string {
  const used = new Map<string, number>();
  return segmentsToPattern(
    parsePattern(pattern).map((s) => {
      if (!isField(s)) return s;
      const base = s.field.replace(/_\d+$/, '');
      const count = (used.get(base) ?? 0) + 1;
      used.set(base, count);
      return { ...s, field: count === 1 ? base : `${base}_${count}` };
    }),
  );
}

// --- Lector guiado por la salida: los nombres de campo salen de los datos de salida. ---

/** Formas en que un valor de salida puede aparecer escrito en la entrada. */
function variants(value: string): string[] {
  const list = [value, ...['iso', 'dmy', 'comma', 'dot'].map((t) => TRANSFORMS[t](value))];
  return [...new Set(list.filter((v): v is string => !!v))];
}

interface Span {
  name: string;
  start: number;
  end: number;
}

function locate(text: string, values: Strings, names: string[]): Span[] {
  const spans: Span[] = [];
  const lower = text.toLocaleLowerCase('es');
  const order = [...names].sort((a, b) => values[b].length - values[a].length);
  for (const name of order) {
    let found: Span | undefined;
    for (const variant of variants(values[name])) {
      for (const [haystack, needle] of [[text, variant], [lower, variant.toLocaleLowerCase('es')]]) {
        for (let at = haystack.indexOf(needle); at >= 0 && !found; at = haystack.indexOf(needle, at + 1)) {
          const end = at + needle.length;
          if (onBoundary(text, at, end) && !spans.some((s) => at < s.end && end > s.start)) found = { name, start: at, end };
        }
        if (found) break;
      }
      if (found) break;
    }
    // Mismo número escrito de otra forma («1.20» y «1.2»).
    if (!found && /^-?\d+([.,]\d+)?$/.test(values[name])) {
      const wanted = Number(values[name].replace(',', '.'));
      for (const m of text.matchAll(/-?\d+([.,]\d+)?/g)) {
        const at = m.index;
        const end = at + m[0].length;
        if (Number(m[0].replace(',', '.')) === wanted && onBoundary(text, at, end) && !spans.some((s) => at < s.end && end > s.start)) {
          found = { name, start: at, end };
          break;
        }
      }
    }
    if (found) spans.push(found);
  }
  return spans.sort((a, b) => a.start - b.start);
}

/** Une literales distintos conservando su principio y final comunes. */
function unify(literals: string[]): Segment[] {
  if (literals.every((l) => l === literals[0])) return literals[0] ? [literals[0]] : [];
  const min = Math.min(...literals.map((l) => l.length));
  let head = 0;
  while (head < min && literals.every((l) => l[head] === literals[0][head])) head++;
  while (head > 0 && /[\p{L}\p{N}]/u.test(literals[0][head - 1])) head--;
  let tail = 0;
  while (tail < min - head && literals.every((l) => l.at(-1 - tail) === literals[0].at(-1 - tail))) tail++;
  while (tail > 0 && /[\p{L}\p{N}]/u.test(literals[0].at(-tail)!)) tail--;
  const out: Segment[] = [literals[0].slice(0, head), { field: '_' }, tail ? literals[0].slice(-tail) : ''];
  return out.filter((s) => s !== '');
}

export function guidedReaders(inputs: string[], outputs: Value[]): InputSpec[] {
  const records = outputs.map((out) => findRecords(out).map((item, i) => stringsOf(recordOf(item), i)));
  const flat = records.flat();
  if (flat.length === 0) return [];
  const results: InputSpec[] = [];

  for (const type of ['lines', 'blocks', 'document'] as const) {
    {
      const reader: InputSpec = { type, pattern: '-' };
      const parts = inputs.map((i) => chunks(reader, i).map((c) => c.text));
      if (parts.some((p, i) => p.length !== records[i].length)) continue;
      const texts = parts.flat();

      let names = Object.keys(flat[0]).filter((n) => n !== '_n' && flat.every((r) => (r[n] ?? '') !== ''));
      const located = texts.map((t, i) => new Set(locate(t, flat[i], names).map((s) => s.name)));
      names = names.filter((n) => located.every((set) => set.has(n)));
      if (names.length === 0) continue;

      const spans = texts.map((t, i) => locate(t, flat[i], names));
      const sequence = spans[0].map((s) => s.name).join(' ');
      if (spans.some((s) => s.map((x) => x.name).join(' ') !== sequence)) continue;

      const segments: Segment[] = [];
      for (let k = 0; k <= spans[0].length; k++) {
        const literals = texts.map((t, i) => t.slice(k === 0 ? 0 : spans[i][k - 1].end, spans[i][k]?.start ?? t.length));
        segments.push(...unify(literals));
        const name = spans[0][k]?.name;
        if (name) {
          const fieldValues = texts.map((t, i) => t.slice(spans[i][k].start, spans[i][k].end));
          const found = fieldType(fieldValues);
          segments.push({ field: name, ...(found ? { type: found } : {}) });
        }
      }
      results.push({ type, pattern: segmentsToPattern(segments) });
    }
    if (results.length) break;
  }
  return results;
}
