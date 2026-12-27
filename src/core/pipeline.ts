/**
 * Lo que hace el editor: toma un texto en un formato (integrado o aprendido) y
 * produce otro. Los identificadores aprendidos son `learned:<id>` (entrada/salida
 * del formato) y, como destino, `syntax:<id>` (escribir con su sintaxis de entrada).
 */
import { convert } from './convert';
import { detectFormats } from './formats/detect';
import { findFormat, getFormat } from './formats';
import type { SerializeOptions } from './formats/types';
import { applySpec, readInput, renderInput, writeOutput } from './learn/apply';
import { parsedFromData } from './learn/records';
import type { FormatSpec } from './learn/spec';
import { normalizeNewlines, toDiagnostic, type Diagnostic } from './model';

export interface LearnedFormat {
  id: string;
  spec: FormatSpec;
}

export interface PipelineResult {
  output: string;
  diagnostics: Diagnostic[];
  /** Formato con el que se ha interpretado el origen. */
  from: string;
  /** Formato integrado de la salida, para resaltar sintaxis y elegir extensión. */
  outputFormat: string;
  /** Los diagnósticos se refieren al texto de origen leído con un formato aprendido. */
  checksInput?: boolean;
  /** La salida de este formato solo puede generarse con IA. */
  needsAi?: LearnedFormat;
}

export const LEARNED = 'learned:';
export const SYNTAX = 'syntax:';

const byId = (formats: LearnedFormat[], id: string) => {
  const found = formats.find((f) => f.id === id);
  if (!found) throw new Error('El formato aprendido ya no existe');
  return found;
};

/** Formato integrado con el que se corresponde la sintaxis de entrada de un formato aprendido. */
export const inputFormatOf = (spec: FormatSpec) => (spec.input.type === 'data' ? spec.input.format! : 'text');

export function outputFormatOf(spec: FormatSpec): string {
  if (spec.output.type === 'data') return spec.output.format;
  if (spec.output.type === 'template') {
    if (spec.output.escape === 'xml') return 'xml';
    if (spec.output.escape === 'json') return 'json';
  }
  return 'text';
}

/** Formatos aprendidos cuyo lector acepta el texto sin errores. */
export function matchingLearned(input: string, formats: LearnedFormat[]): LearnedFormat[] {
  if (input.trim() === '' || input.length > 200_000) return [];
  return formats.filter((f) => {
    // Un formato de datos sin campos obligatorios aceptaría cualquier documento: no es una pista.
    if (f.spec.input.type === 'data' && !f.spec.input.fields) return false;
    const read = readInput(f.spec.input, input);
    return read.records.length > 0 && read.diagnostics.length === 0;
  });
}

export function detectSource(input: string, fileName?: string): string {
  const candidates = detectFormats(input);
  const extension = fileName?.toLowerCase().split('.').pop();
  const byName = candidates.find((id) => extension && findFormat(id)?.extensions.includes(extension));
  return byName ?? candidates[0];
}

export async function runPipeline(
  input: string,
  from: string,
  to: string,
  options: SerializeOptions,
  formats: LearnedFormat[],
  fileName?: string,
): Promise<PipelineResult> {
  const text = normalizeNewlines(input);
  const source = from === 'auto' ? detectSource(text, fileName) : from;
  const result = (output: string, outputFormat: string, diagnostics: Diagnostic[] = []): PipelineResult => ({
    output,
    outputFormat,
    diagnostics,
    from: source,
  });
  if (text.trim() === '') return result('', 'text');

  try {
    const learnedSource = source.startsWith(LEARNED) ? byId(formats, source.slice(LEARNED.length)) : undefined;

    if (to.startsWith(LEARNED)) {
      const target = byId(formats, to.slice(LEARNED.length));
      const outputFormat = outputFormatOf(target.spec);
      if (target.spec.output.type === 'ai') return { ...result('', outputFormat), needsAi: target };
      // El origen ya está escrito en la sintaxis que el formato sabe leer.
      const native =
        learnedSource?.id === target.id ||
        source === inputFormatOf(target.spec) ||
        (!learnedSource && from === 'auto' && matchingLearned(text, [target]).length > 0);
      if (native) {
        const applied = applySpec(target.spec, text);
        return { ...result(applied.output, outputFormat, applied.diagnostics), checksInput: true };
      }
      const read = learnedSource ? readInput(learnedSource.spec.input, text) : undefined;
      const parsed = read ?? parsedFromData(getFormat(source).parse(text));
      const written = writeOutput(target.spec.output, parsed);
      return { ...result(written.text, outputFormat, [...(read?.diagnostics ?? []), ...written.diagnostics]), checksInput: !!read };
    }

    const read = learnedSource ? readInput(learnedSource.spec.input, text) : undefined;
    if (read && read.records.length === 0 && read.diagnostics.length) return { ...result('', 'text', read.diagnostics), checksInput: true };

    if (to.startsWith(SYNTAX)) {
      const target = byId(formats, to.slice(SYNTAX.length));
      const data = read ? read.source : getFormat(source).parse(text);
      return result(renderInput(target.spec.input, data), inputFormatOf(target.spec), read?.diagnostics);
    }

    // «Mismo formato» con un origen aprendido: se reescribe con su sintaxis normalizada.
    if (to === 'same' && learnedSource && read) {
      const { input } = learnedSource.spec;
      return { ...result(renderInput(input, read.source), inputFormatOf(learnedSource.spec), read.diagnostics), checksInput: true };
    }
    const target = to === 'same' ? source : to;
    if (read) {
      return { ...result(getFormat(target).serialize(read.source, options), target, read.diagnostics), checksInput: true };
    }
    return result(await convert(text, source, target, options), target);
  } catch (error) {
    return result('', 'text', [toDiagnostic(error)]);
  }
}
