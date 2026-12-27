import { marked, type Token, type Tokens } from 'marked';
import TurndownService from 'turndown';
import { coerceScalar, FormatError, isObject, scalarToString, type Value, type ValueObject } from '../model';
import { findRecords, flatten } from './tabular';
import type { FormatDef, SerializeOptions } from './types';

const cell = (v: Value | undefined) => scalarToString(v).replace(/\|/g, '\\|').replace(/\n/g, '<br>');

function markdownTable(records: Value[]): string {
  const flat = records.map((r) => flatten(r));
  const columns = [...new Set(flat.flatMap((r) => Object.keys(r)))];
  return [
    `| ${columns.map(cell).join(' | ')} |`,
    `| ${columns.map(() => '---').join(' | ')} |`,
    ...flat.map((r) => `| ${columns.map((c) => cell(r[c])).join(' | ')} |`),
  ].join('\n');
}

const BLOCK_TYPES = new Set(['heading', 'paragraph', 'list', 'code', 'blockquote', 'table', 'hr']);
const isBlocks = (value: Value): value is ValueObject[] =>
  Array.isArray(value) && value.length > 0 && value.every((b) => isObject(b) && BLOCK_TYPES.has(b.type as string));

function renderBlock(block: ValueObject): string {
  const text = scalarToString(block.text);
  switch (block.type) {
    case 'heading':
      return `${'#'.repeat(Math.min(6, Math.max(1, Number(block.depth) || 1)))} ${text}`;
    case 'list':
      return (Array.isArray(block.items) ? block.items : [])
        .map((item, i) => `${block.ordered ? `${i + 1}.` : '-'} ${scalarToString(item).replace(/\n/g, '\n  ')}`)
        .join('\n');
    case 'code':
      return `\`\`\`${scalarToString(block.lang)}\n${text}\n\`\`\``;
    case 'blockquote':
      return text.split('\n').map((l) => `> ${l}`).join('\n');
    case 'table':
      return markdownTable(Array.isArray(block.rows) ? block.rows : []);
    case 'hr':
      return '---';
    default:
      return text;
  }
}

function renderData(value: Value, depth: number): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return '_(vacío)_';
    if (value.every(isObject)) return markdownTable(value);
    return value.map((v) => `- ${scalarToString(v)}`).join('\n');
  }
  if (isObject(value)) {
    const entries = Object.entries(value);
    const scalars = entries.filter(([, v]) => v === null || typeof v !== 'object');
    const nested = entries.filter(([, v]) => v !== null && typeof v === 'object');
    const parts: string[] = [];
    if (scalars.length) parts.push(scalars.map(([k, v]) => `- **${k}:** ${scalarToString(v)}`).join('\n'));
    for (const [k, v] of nested) parts.push(`${'#'.repeat(Math.min(6, depth))} ${k}\n\n${renderData(v, depth + 1)}`);
    return parts.join('\n\n');
  }
  return scalarToString(value);
}

export function valueToMarkdown(value: Value): string {
  if (isBlocks(value)) return value.map(renderBlock).join('\n\n');
  const records = findRecords(value);
  if (Array.isArray(value) && records.every(isObject) && records.length) return markdownTable(records);
  return renderData(value, 2);
}

function tableRows(token: Tokens.Table): ValueObject[] {
  const header = token.header.map((h, i) => h.text || `columna${i + 1}`);
  return token.rows.map((row) =>
    Object.fromEntries(header.map((h, i) => [h, coerceScalar((row[i]?.text ?? '').replace(/\\\|/g, '|'))])),
  );
}

function blockOf(token: Token): ValueObject | null {
  switch (token.type) {
    case 'heading':
      return { type: 'heading', depth: (token as Tokens.Heading).depth, text: (token as Tokens.Heading).text };
    case 'paragraph':
      return { type: 'paragraph', text: (token as Tokens.Paragraph).text };
    case 'list': {
      const list = token as Tokens.List;
      return { type: 'list', ordered: list.ordered, items: list.items.map((i) => i.text) };
    }
    case 'code':
      return { type: 'code', lang: (token as Tokens.Code).lang ?? '', text: (token as Tokens.Code).text };
    case 'blockquote':
      return { type: 'blockquote', text: (token as Tokens.Blockquote).text.trim() };
    case 'table':
      return { type: 'table', rows: tableRows(token as Tokens.Table) };
    case 'hr':
      return { type: 'hr' };
    case 'space':
      return null;
    default:
      return { type: 'paragraph', text: token.raw.trim() };
  }
}

export function parseMarkdown(text: string): Value {
  if (text.trim() === '') throw new FormatError('El documento está vacío', 1, 1);
  const tokens = marked.lexer(text).filter((t) => t.type !== 'space');
  // Un documento que es solo una tabla se interpreta como datos.
  if (tokens.length === 1 && tokens[0].type === 'table') return tableRows(tokens[0] as Tokens.Table);
  return tokens.map(blockOf).filter((b): b is ValueObject => b !== null);
}

export const markdownToHtml = (text: string): string => (marked.parse(text, { async: false }) as string).trim();

export function htmlDocument(body: string, title = 'Documento'): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <title>${title}</title>
  <style>
    body { font-family: system-ui, sans-serif; line-height: 1.5; max-width: 60rem; margin: 2rem auto; padding: 0 1rem; }
    table { border-collapse: collapse; }
    th, td { border: 1px solid #ccc; padding: 4px 10px; text-align: left; }
    pre { background: #f4f4f4; padding: 1rem; overflow: auto; }
  </style>
</head>
<body>
${body}
</body>
</html>`;
}

function turndown(): TurndownService {
  const service = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', hr: '---' });
  service.remove(['style', 'script', 'title']);
  service.addRule('table', {
    filter: 'table',
    replacement: (_content, node) => {
      const rows = Array.from((node as HTMLElement).getElementsByTagName('tr')).map((tr) =>
        Array.from(tr.childNodes as unknown as ArrayLike<Node>)
          .filter((c) => c.nodeName === 'TD' || c.nodeName === 'TH')
          .map((c) => (c.textContent ?? '').trim().replace(/\s+/g, ' ').replace(/\|/g, '\\|')),
      );
      if (!rows.length) return '';
      const width = Math.max(...rows.map((r) => r.length));
      const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
      return `\n\n${[line(rows[0]), line(Array(width).fill('---')), ...rows.slice(1).map(line)].join('\n')}\n\n`;
    },
  });
  return service;
}

export function htmlToMarkdown(text: string): string {
  return turndown()
    .turndown(text)
    .replace(/^(\s*)([-*]|\d+\.) {2,}/gm, '$1$2 ')
    .trim();
}

async function prettierFormat(text: string, parser: 'markdown' | 'html', options: SerializeOptions): Promise<string> {
  const [prettier, plugin] = await Promise.all([
    import('prettier/standalone'),
    parser === 'markdown' ? import('prettier/plugins/markdown') : import('prettier/plugins/html'),
  ]);
  try {
    const out = await prettier.format(text, {
      parser,
      plugins: [plugin],
      tabWidth: typeof options.indent === 'number' && options.indent > 0 ? options.indent : 2,
      useTabs: options.indent === 'tab',
    });
    return out.replace(/\n$/, '');
  } catch (error) {
    const loc = (error as { loc?: { start?: { line?: number; column?: number } } }).loc?.start;
    throw new FormatError((error as Error).message.split('\n')[0], loc?.line, loc?.column);
  }
}

export const markdown: FormatDef = {
  id: 'markdown',
  name: 'Markdown',
  extensions: ['md', 'markdown'],
  mime: 'text/markdown',
  parse: parseMarkdown,
  serialize: valueToMarkdown,
  format: (text, options = {}) => prettierFormat(text, 'markdown', options),
};

export const html: FormatDef = {
  id: 'html',
  name: 'HTML',
  extensions: ['html', 'htm'],
  mime: 'text/html',
  parse: (text) => parseMarkdown(htmlToMarkdown(text)),
  serialize: (value) => htmlDocument(markdownToHtml(valueToMarkdown(value))),
  format: (text, options = {}) => prettierFormat(text, 'html', options),
};
