/** Sustituye nombres genéricos (campo_2, numero) por la etiqueta que los precede en la salida. */
import { isField, parsePattern, segmentsToPattern, type Segment } from './pattern';
import type { FormatSpec } from './spec';

const GENERIC = /^(campo|texto|numero)(_\d+)?$/;
const LABEL = /([\p{L}_][\p{L}\p{N}_]*)["'º]?\s*[:=]\s*["'[(]?$/u;

export function renameFields(spec: FormatSpec): FormatSpec {
  const { input, output } = spec;
  if (output.type !== 'template' || !input.pattern) return spec;
  const reader = parsePattern(input.pattern);
  const taken = new Set(reader.filter(isField).map((s) => s.field));
  const names = new Map<string, string>();

  const parts = [output.header ?? '', output.row, output.footer ?? ''].map(parsePattern);
  for (const segments of parts) {
    segments.forEach((segment, i) => {
      const before = segments[i - 1];
      if (!isField(segment) || typeof before !== 'string' || !GENERIC.test(segment.field) || names.has(segment.field)) return;
      const label = LABEL.exec(before)?.[1]?.toLocaleLowerCase('es');
      if (label && !taken.has(label)) {
        taken.add(label);
        names.set(segment.field, label);
      }
    });
  }
  if (names.size === 0) return spec;

  const rename = (segments: Segment[]) =>
    segmentsToPattern(segments.map((s) => (isField(s) ? { ...s, field: names.get(s.field) ?? s.field } : s)));
  const [header, row, footer] = parts.map(rename);
  return {
    ...spec,
    input: { ...input, pattern: rename(reader) },
    output: { ...output, header, row, footer },
  };
}
