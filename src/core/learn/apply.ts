import { getFormat } from '../formats';
import { escapeXml } from '../formats/xml';
import { normalizeNewlines, scalarToString, toDiagnostic, type Diagnostic, type Value } from '../model';
import { isField, matchesType, matchPattern, parsePattern, TYPE_LABELS, typedValue, type Segment } from './pattern';
import { parsedFromData, recordOf, unflatten, type Parsed, type Rec } from './records';
import { recordValue, renderShape, type RenderContext } from './shape';
import type { FormatSpec, InputSpec, OutputSpec, TemplateOutput } from './spec';
import { applyTransform } from './transforms';

export interface ReadResult extends Parsed {
  diagnostics: Diagnostic[];
}

export interface Chunk {
  text: string;
  line: number;
}

/** Trocea la entrada en registros según el tipo de lector. */
export function chunks(input: InputSpec, text: string): Chunk[] {
  const lines = normalizeNewlines(text).replace(/\n+$/, '').split('\n');
  const all = lines.map((t, i) => ({ text: t, line: i + 1 })).slice(input.skip ?? 0);
  const useful = input.comment ? all.filter((c) => !c.text.startsWith(input.comment!)) : all;
  if (input.type === 'lines') return useful.filter((c) => c.text.trim() !== '');
  if (input.type === 'document') {
    const body = useful.map((c) => c.text).join('\n');
    return body.trim() === '' ? [] : [{ text: body, line: useful[0].line }];
  }
  const blocks: Chunk[] = [];
  let current: Chunk | null = null;
  for (const c of useful) {
    if (c.text.trim() === '') current = null;
    else if (current) current.text += `\n${c.text}`;
    else blocks.push((current = { ...c }));
  }
  return blocks;
}

function checkFields(fields: Record<string, string>, rec: Rec, label: string, line?: number): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const [field, type] of Object.entries(fields)) {
    if (!rec.has(field)) {
      out.push({ severity: 'error', message: `${label}: falta el campo «${field}»`, line });
      continue;
    }
    const value = scalarToString(rec.get(field));
    if (value !== '' && !matchesType(value, type)) {
      out.push({ severity: 'error', message: `${label}: «${field}» debe ser ${TYPE_LABELS[type] ?? type} y vale «${value}»`, line });
    }
  }
  return out;
}

const MAX_ERRORS = 50;

export function readInput(input: InputSpec, text: string): ReadResult {
  const source = normalizeNewlines(text).replace(/\n+$/, '');
  const diagnostics: Diagnostic[] = [];

  if (input.type === 'data') {
    try {
      const parsed = parsedFromData(getFormat(input.format!).parse(source));
      if (input.fields) {
        parsed.records.forEach((rec, i) => diagnostics.push(...checkFields(input.fields!, rec, `Registro ${i + 1}`)));
      }
      return { ...parsed, diagnostics: diagnostics.slice(0, MAX_ERRORS) };
    } catch (error) {
      return { source: null, records: [], isList: false, diagnostics: [toDiagnostic(error)] };
    }
  }

  const records: Rec[] = [];
  const parts = chunks(input, source);
  if (input.type === 'keyvalue') {
    const separator = input.separator ?? ':';
    for (const chunk of parts) {
      const entries: [string, Value][] = [];
      chunk.text.split('\n').forEach((line, i) => {
        const at = line.indexOf(separator);
        if (at < 1) {
          diagnostics.push({ severity: 'error', message: `Se esperaba «clave${separator} valor»`, line: chunk.line + i });
          return;
        }
        const key = line.slice(0, at).trim();
        entries.push([key, typedValue(line.slice(at + separator.length).trim(), input.fields?.[key])]);
      });
      const rec = recordOf(unflatten(entries));
      if (input.fields) diagnostics.push(...checkFields(input.fields, rec, `Registro ${records.length + 1}`, chunk.line));
      records.push(rec);
    }
  } else {
    const segments = parsePattern(input.pattern!);
    const types = new Map(segments.filter(isField).map((s) => [s.field, s.type]));
    for (const chunk of parts) {
      const match = matchPattern(segments, chunk.text);
      if (!match.ok) {
        const before = chunk.text.slice(0, Math.max(0, match.position)).split('\n');
        diagnostics.push({
          severity: 'error',
          message: match.message,
          line: chunk.line + before.length - 1,
          column: before[before.length - 1].length + 1,
        });
        continue;
      }
      records.push(recordOf(unflatten(Object.entries(match.values).map(([k, v]) => [k, typedValue(v, types.get(k))]))));
    }
  }
  if (parts.length === 0) diagnostics.push({ severity: 'error', message: 'La entrada no contiene ningún registro' });

  const values = records.map(recordValue);
  const isList = input.type !== 'document';
  return {
    source: isList ? values : (values[0] ?? null),
    records,
    isList,
    diagnostics: diagnostics.slice(0, MAX_ERRORS),
  };
}

export function renderTemplate(output: TemplateOutput, parsed: Parsed, missing: Set<string>): string {
  const escape = (value: string) =>
    output.escape === 'json' ? JSON.stringify(value).slice(1, -1) : output.escape === 'xml' ? escapeXml(value) : value;
  const render = (segments: Segment[], rec: Rec | undefined, index: number) =>
    segments
      .map((s) => {
        if (!isField(s)) return s;
        if (s.field === '_n') return String(index + 1);
        if (s.field === '_count') return String(parsed.records.length);
        if (!rec?.has(s.field)) {
          missing.add(s.field);
          return '';
        }
        return escape(applyTransform(scalarToString(rec.get(s.field)), s.transform));
      })
      .join('');
  const row = parsePattern(output.row);
  const body = parsed.records.map((rec, i) => render(row, rec, i)).join(output.separator ?? '\n');
  const header = render(parsePattern(output.header ?? ''), parsed.records[0], 0);
  const footer = render(parsePattern(output.footer ?? ''), parsed.records[0], 0);
  return header + body + footer;
}

export function writeOutput(output: OutputSpec, parsed: Parsed): { text: string; diagnostics: Diagnostic[] } {
  if (output.type === 'ai') {
    return { text: '', diagnostics: [{ severity: 'error', message: 'Este formato usa IA para generar la salida' }] };
  }
  const missing = new Set<string>();
  let text: string;
  if (output.type === 'template') {
    text = renderTemplate(output, parsed, missing);
  } else {
    const context: RenderContext = { parsed, missing };
    const shape = output.shape ?? (parsed.isList ? '$records' : '$source');
    const format = getFormat(output.format);
    text = format.serialize(renderShape(shape, context), {
      indent: output.indent,
      sortKeys: output.sortKeys,
      delimiter: output.delimiter,
    });
  }
  const diagnostics: Diagnostic[] = missing.size
    ? [{ severity: 'error', message: `Faltan campos en los datos: ${[...missing].join(', ')}` }]
    : [];
  return { text, diagnostics };
}

export interface ApplyResult {
  ok: boolean;
  output: string;
  records: number;
  diagnostics: Diagnostic[];
}

/** `true` si la salida solo cambia el estilo: se puede reescribir conservando los literales originales. */
export const isRestyle = (spec: FormatSpec) =>
  spec.input.type === 'data' &&
  spec.output.type === 'data' &&
  spec.input.format === spec.output.format &&
  spec.output.shape === '$source';

export function applySpec(spec: FormatSpec, text: string): ApplyResult {
  const read = readInput(spec.input, text);
  const errors = read.diagnostics;
  if (read.records.length === 0 && errors.length) return { ok: false, output: '', records: 0, diagnostics: errors };
  try {
    let written: { text: string; diagnostics: Diagnostic[] };
    const output = spec.output;
    // JSON, XML y YAML se reescriben sobre el original para no alterar números ni comentarios.
    if (isRestyle(spec) && output.type === 'data' && ['json', 'xml', 'yaml'].includes(output.format)) {
      const format = getFormat(output.format);
      const source = normalizeNewlines(text);
      const styled =
        output.indent === 0 && format.minify
          ? format.minify(source)
          : (format.format(source, { indent: output.indent, sortKeys: output.sortKeys }) as string);
      written = { text: styled, diagnostics: [] };
    } else {
      written = writeOutput(output, read);
    }
    const diagnostics = [...errors, ...written.diagnostics];
    return { ok: diagnostics.every((d) => d.severity !== 'error'), output: written.text, records: read.records.length, diagnostics };
  } catch (error) {
    return { ok: false, output: '', records: read.records.length, diagnostics: [...errors, toDiagnostic(error)] };
  }
}

/** Escribe datos con la sintaxis de entrada del formato (operación inversa a la lectura). */
export function renderInput(input: InputSpec, data: Value): string {
  const parsed = parsedFromData(data);
  if (input.type === 'data') return getFormat(input.format!).serialize(data);
  if (input.type === 'keyvalue') {
    const separator = input.separator ?? ':';
    return parsed.records
      .map((rec) =>
        [...rec]
          .filter(([, v]) => v === null || typeof v !== 'object')
          .map(([k, v]) => `${k}${separator} ${scalarToString(v)}`)
          .join('\n'),
      )
      .join('\n\n');
  }
  const segments = parsePattern(input.pattern!);
  const missing = new Set<string>();
  const rows = parsed.records.map((rec) =>
    segments
      .map((s) => {
        if (!isField(s)) return s;
        if (s.field === '_') return '';
        if (!rec.has(s.field)) {
          missing.add(s.field);
          return '';
        }
        return applyTransform(scalarToString(rec.get(s.field)), s.transform);
      })
      .join(''),
  );
  if (missing.size) throw new Error(`Faltan campos en los datos: ${[...missing].join(', ')}`);
  return rows.join(input.type === 'blocks' ? '\n\n' : '\n');
}

