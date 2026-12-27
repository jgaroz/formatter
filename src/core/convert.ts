import { getFormat } from './formats';
import { htmlDocument, htmlToMarkdown, markdownToHtml } from './formats/markup';
import type { SerializeOptions } from './formats/types';
import { normalizeNewlines } from './model';

/** Convierte entre formatos integrados. Mismo origen y destino equivale a embellecer. */
export async function convert(input: string, from: string, to: string, options: SerializeOptions = {}): Promise<string> {
  const source = normalizeNewlines(input);
  const origin = getFormat(from);
  const target = getFormat(to);
  if (from === to) return origin.format(source, options);
  // Entre documentos se convierte directamente, sin perder estructura en el modelo de datos.
  if (from === 'markdown' && to === 'html') return htmlDocument(markdownToHtml(source));
  if (from === 'html' && to === 'markdown') return htmlToMarkdown(source);
  if (to === 'text' && (from === 'markdown' || from === 'html')) return source;
  return target.serialize(origin.parse(source), options);
}
