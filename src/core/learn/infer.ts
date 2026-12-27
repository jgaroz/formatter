/**
 * Aprende un formato a partir de ejemplos entrada → salida. Toda regla candidata se
 * ejecuta sobre los ejemplos y solo se acepta si reproduce la salida.
 */
import { detectFormats } from '../formats/detect';
import { getFormat } from '../formats';
import { deepEqual, isObject, normalizeNewlines, scalarToString, type Diagnostic, type Value } from '../model';
import { applySpec, readInput, type ReadResult } from './apply';
import { isField, parsePattern, type Segment } from './pattern';
import { stringsOf } from './records';
import { dataReaders, DATA_FORMATS, guidedReaders, keyValueReader, lineReaders } from './readers';
import type { FormatSpec, InputSpec, OutputSpec } from './spec';
import { onBoundary } from './align';
import { dataOutput, hasPlausibleHeader, inferShape, NotDerivable, styleOptions, templateCandidates } from './writers';
import { renameFields } from './rename';

export interface Example {
  input: string;
  output: string;
}

export type MatchStatus = 'exact' | 'semantic' | 'fail';

export interface ExampleResult {
  status: MatchStatus;
  produced: string;
  diagnostics: Diagnostic[];
}

export interface Inference {
  spec?: FormatSpec;
  status: MatchStatus;
  results: ExampleResult[];
  notes: string[];
}

export const normalizeText = (text: string) =>
  normalizeNewlines(text)
    .replace(/[ \t]+$/gm, '')
    .replace(/\n+$/, '');

function sameData(format: string, a: string, b: string): boolean {
  try {
    const f = getFormat(format);
    return deepEqual(f.parse(a), f.parse(b));
  } catch {
    return false;
  }
}

export function verifyExample(spec: FormatSpec, example: Example): ExampleResult {
  const result = applySpec(spec, example.input);
  const produced = result.output;
  let status: MatchStatus = 'fail';
  if (result.ok) {
    if (normalizeText(produced) === normalizeText(example.output)) status = 'exact';
    else if (spec.output.type === 'data' && sameData(spec.output.format, produced, normalizeText(example.output))) {
      status = 'semantic';
    }
  }
  return { status, produced, diagnostics: result.diagnostics };
}

const worst = (results: ExampleResult[]): MatchStatus =>
  results.some((r) => r.status === 'fail') ? 'fail' : results.some((r) => r.status === 'semantic') ? 'semantic' : 'exact';

function parseAll(format: string, texts: string[]): Value[] | null {
  try {
    return texts.map((t) => getFormat(format).parse(t));
  } catch {
    return null;
  }
}

/** Campos que la salida necesita: con ellos se valida la entrada de casos nuevos. */
function referencedFields(output: OutputSpec): Set<string> {
  const names = new Set<string>();
  const addText = (text: string) =>
    parsePattern(text)
      .filter(isField)
      .forEach((s: Exclude<Segment, string>) => names.add(s.field));
  const walk = (value: Value) => {
    if (typeof value === 'string') addText(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (isObject(value)) Object.values(value).forEach(walk);
  };
  if (output.type === 'data') walk(output.shape ?? null);
  else if (output.type === 'template') [output.header, output.row, output.footer].forEach((t) => addText(t ?? ''));
  return names;
}

function withFieldTypes(spec: FormatSpec, parsed: ReadResult[]): FormatSpec {
  if (spec.input.type !== 'data' && spec.input.type !== 'keyvalue') return spec;
  const records = parsed.flatMap((p) => p.records);
  const fields: Record<string, string> = {};
  for (const name of referencedFields(spec.output)) {
    if (name.startsWith('_') || !records.every((r) => r.has(name))) continue;
    const values = records.map((r) => r.get(name)!);
    if (values.every((v) => typeof v === 'number' && Number.isInteger(v))) fields[name] = 'int';
    else if (values.every((v) => typeof v === 'number')) fields[name] = 'number';
    else fields[name] = 'text';
  }
  return Object.keys(fields).length ? { ...spec, input: { ...spec.input, fields } } : spec;
}

/**
 * Una regla puede reproducir los ejemplos copiando datos como texto fijo; esas reglas
 * fallarían con casos nuevos y solo se usan si no hay nada mejor.
 */
function overfitRisk(spec: FormatSpec, parsed: ReadResult[], inputs: string[]): 'none' | 'some' | 'certain' {
  const values = new Set(
    parsed
      .flatMap((p) => p.records.flatMap((r, i) => Object.entries(stringsOf(r, i)).flatMap(([k, v]) => (k === '_n' ? [] : [v]))))
      .map((v) => v.toLocaleLowerCase('es')),
  );
  // Las cifras de la entrada son datos aunque el patrón las haya tratado como texto fijo.
  for (const input of inputs) for (const [n] of input.matchAll(/\d+([.,]\d+)?/g)) values.add(n.replace(',', '.'));
  const contains = (text: string, value: string) => {
    for (let at = text.indexOf(value); at >= 0; at = text.indexOf(value, at + 1)) {
      if (onBoundary(text, at, at + value.length)) return true;
    }
    return false;
  };
  const leaks = (text: string) => {
    const lower = text.toLocaleLowerCase('es');
    const dotted = lower.replace(/(\d),(\d)/g, '$1.$2');
    return [...values].some((v) => (v.length >= 3 || /^\d{2}$/.test(v)) && (contains(lower, v) || contains(dotted, v)));
  };
  const output = spec.output;
  if (output.type === 'template') {
    // La fila puede tener texto fijo legítimo, pero no cifras que vengan de la entrada.
    const rowNumbers = parsePattern(output.row)
      .filter((s): s is string => !isField(s))
      .flatMap((s) => s.match(/\d+([.,]\d+)?/g) ?? [])
      .map((n) => n.replace(',', '.'));
    // Un separador con datos dentro nunca es una regla válida.
    if (parsed.some((p) => p.records.length > 1) && leaks(output.separator ?? '')) return 'certain';
    return rowNumbers.some((n) => n.length >= 2 && values.has(n)) || [output.header, output.footer].some((t) => leaks(t ?? '')) ? 'some' : 'none';
  }
  if (output.type !== 'data') return 'none';
  const fixed: string[] = [];
  constants(output.shape ?? null, fixed);
  return fixed.some((f) => !f.startsWith('$') && leaks(f)) ? 'some' : 'none';
}

interface Reader {
  input: InputSpec;
  parsed: ReadResult[];
}

function usableReaders(inputs: InputSpec[], texts: string[]): Reader[] {
  const out: Reader[] = [];
  for (const input of inputs) {
    const parsed = texts.map((t) => readInput(input, t));
    if (parsed.every((p) => p.diagnostics.length === 0 && p.records.length > 0)) out.push({ input, parsed });
  }
  return out;
}

export function inferFormat(name: string, rawExamples: Example[]): Inference {
  const examples = rawExamples
    .map((e) => ({ input: normalizeText(e.input), output: normalizeText(e.output) }))
    .filter((e) => e.input !== '' && e.output !== '');
  if (examples.length === 0) {
    return { status: 'fail', results: [], notes: ['Añade al menos un ejemplo con entrada y salida.'] };
  }
  const inputs = examples.map((e) => e.input);
  const outputs = examples.map((e) => e.output);

  const outFormats = detectFormats(outputs[0])
    .filter((id) => DATA_FORMATS.includes(id))
    .map((format) => ({ format, values: parseAll(format, outputs) }))
    .filter((o): o is { format: string; values: Value[] } => o.values !== null)
    .filter(
      (o) =>
        (o.format !== 'csv' && o.format !== 'tsv') ||
        o.values.every((v, i) => Array.isArray(v) && v.length > 0 && hasPlausibleHeader(Object.keys(v[0] as object), inputs[i])),
    );

  const data = dataReaders(inputs, leafValues(outFormats));
  // Un JSON o XML válido se lee como tal: trocearlo como texto solo produce reglas sin sentido.
  const structured = data.some((r) => r.format === 'json' || r.format === 'jsonl' || r.format === 'xml');
  const keyValue = keyValueReader(inputs);
  const textReaders = structured
    ? []
    : [...(keyValue ? [keyValue] : []), ...outFormats.flatMap((o) => guidedReaders(inputs, o.values)), ...lineReaders(inputs, outputs)];
  const readers = usableReaders([...data, ...textReaders], inputs);

  const reasons = new Set<string>();
  type Found = { spec: FormatSpec; results: ExampleResult[] };
  let shaky: Found | undefined;
  let fallback: Found | undefined;

  const attempt = (input: InputSpec, parsed: ReadResult[], output: OutputSpec) => {
    const spec = withFieldTypes({ name, input, output }, parsed);
    const results = examples.map((e) => verifyExample(spec, e));
    const status = worst(results);
    if (status === 'exact') {
      const risk = overfitRisk(spec, parsed, inputs);
      if (risk === 'none') return { spec, results };
      if (risk === 'some') shaky ??= { spec, results };
    }
    if (status === 'semantic') fallback ??= { spec, results };
    return null;
  };

  const finish = (found: FormatSpec, results: ExampleResult[], parsed: ReadResult[]): Inference => {
    // Nombres de campo más legibles, si no cambian el resultado.
    const renamed = renameFields(found);
    const spec = examples.every((e, i) => verifyExample(renamed, e).status === results[i].status) ? renamed : found;
    return { spec, results, status: worst(results), notes: notesFor(spec, results, examples, parsed) };
  };

  // 1. Mismos datos, otra presentación (p. ej. un formateador de JSON).
  // 2. Misma información reorganizada (renombrar, filtrar, transformar).
  for (const passthrough of [true, false]) {
    for (const { input, parsed } of readers) {
      for (const { format, values } of outFormats) {
        let shape: Value;
        if (passthrough) {
          if (!values.every((v, i) => deepEqual(v, parsed[i].source))) continue;
          shape = input.type === 'data' || input.type === 'document' ? '$source' : '$records';
        } else {
          try {
            shape = inferShape(values, parsed);
          } catch (error) {
            if (!(error instanceof NotDerivable)) throw error;
            reasons.add(error.message);
            continue;
          }
        }
        for (const options of styleOptions(format)) {
          const found = attempt(input, parsed, dataOutput(format, shape, options));
          if (found) return finish(found.spec, found.results, parsed);
        }
      }
    }
  }

  // 3. Plantilla de texto: cabecera, fila por registro, separador y pie.
  for (const { input, parsed } of readers) {
    const samples = parsed.map((p, i) => ({
      output: outputs[i],
      records: p.records.map((r, j) => stringsOf(r, j)),
    }));
    let tries = 0;
    for (const template of templateCandidates(samples)) {
      const found = attempt(input, parsed, template);
      if (found) return finish(found.spec, found.results, parsed);
      if (++tries >= 40) break;
    }
  }

  const last = shaky ?? fallback;
  if (last) {
    const parsed = inputs.map((i) => readInput(last.spec.input, i));
    const inference = finish(last.spec, last.results, parsed);
    if (shaky) inference.notes.unshift('Atención: la regla copia datos como texto fijo. Añade otro ejemplo con valores distintos.');
    return inference;
  }

  return {
    status: 'fail',
    results: [],
    notes: [
      'No he podido deducir reglas que reproduzcan todos los ejemplos.',
      ...[...reasons].slice(0, 4),
      'Prueba a usar al menos dos registros por ejemplo con valores distintos, escribe la especificación a mano o usa la propuesta con IA.',
    ],
  };
}

/** Valores (no claves) presentes en una salida estructurada. */
function leafValues(outputs: { values: Value[] }[]): Set<string> {
  const out = new Set<string>();
  const walk = (value: Value) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (isObject(value)) Object.values(value).forEach(walk);
    else out.add(scalarToString(value).toLocaleLowerCase('es'));
  };
  outputs[0]?.values.forEach(walk);
  return out;
}

function constants(value: Value, out: string[]) {
  if (typeof value === 'string') {
    if (!value.startsWith('$') && !parsePattern(value).some(isField)) out.push(value);
  } else if (Array.isArray(value)) value.forEach((v) => constants(v, out));
  else if (isObject(value)) Object.values(value).forEach((v) => constants(v, out));
  else out.push(scalarToString(value));
}

function notesFor(spec: FormatSpec, results: ExampleResult[], examples: Example[], parsed: ReadResult[]): string[] {
  const notes: string[] = [];
  const restyle = spec.output.type === 'data' && ['$source', '$records'].includes(spec.output.shape as string);
  const total = parsed.reduce((n, p) => n + p.records.length, 0);
  if (examples.length === 1 && !restyle) {
    notes.push('Solo hay un ejemplo: prueba con casos nuevos o añade otro para afinar las reglas.');
  }
  if (total === 1 && !restyle && spec.output.type === 'template') {
    notes.push('Con un único registro no se puede saber cómo se repiten las filas; añade un ejemplo con varios.');
  }
  if (spec.output.type === 'data' && !restyle) {
    const fixed: string[] = [];
    constants(spec.output.shape ?? null, fixed);
    if (fixed.length) notes.push(`Valores fijos en la salida: ${fixed.slice(0, 5).map((f) => `«${f}»`).join(', ')}.`);
  }
  if (results.some((r) => r.status === 'semantic')) {
    notes.push('Los datos coinciden, pero los espacios o el estilo difieren ligeramente de tu ejemplo.');
  }
  return notes;
}
