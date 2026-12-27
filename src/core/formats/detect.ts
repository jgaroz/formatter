import { isObject, normalizeNewlines } from '../model';
import { getFormat } from './index';

const parses = (id: string, input: string) => {
  try {
    return { value: getFormat(id).parse(input) };
  } catch {
    return null;
  }
};

/** Formatos compatibles con el texto, del más al menos probable. Siempre acaba en `text`. */
export function detectFormats(input: string): string[] {
  const source = normalizeNewlines(input).trim();
  const found: string[] = [];
  if (source === '') return ['text'];
  const lines = source.split('\n').filter((l) => l.trim() !== '');
  const meaningful = lines.filter((l) => !/^\s*[#;]/.test(l));

  if (source.startsWith('<')) {
    if (/^<!doctype html|<html[\s>]/i.test(source)) found.push('html');
    else if (parses('xml', source)) found.push('xml');
    else if (/<(p|div|h[1-6]|ul|ol|table|span|br|img)[\s/>]|<a\s+href/i.test(source)) found.push('html');
    else found.push('xml');
  }
  if (/^[[{"]/.test(source)) {
    if (parses('json', source)) found.push('json');
    else if (lines.length > 1 && lines.every((l) => /^\s*[[{]/.test(l)) && parses('jsonl', source)) found.push('jsonl');
    else if (source.startsWith('{') || /^\[\s*[[{"\d]/.test(source)) found.push('json');
  }
  if (found.length === 0 && meaningful.length > 0) {
    if (meaningful.every((l) => /^\s*(export\s+)?[A-Z_][A-Z0-9_]*=/.test(l))) found.push('env');
    if (/^\s*[\w."'-]+\s*=\s*\S|^\s*\[[\w. "'-]+\]\s*$/m.test(source) && parses('toml', source)) found.push('toml');
    if (/^\s*\[[^\]\n]+\]\s*$/m.test(source) && parses('ini', source)) found.push('ini');
    if (/^#{1,6} \S|^\s*\|.*\|\s*\n\s*\|[\s:|-]+\||```|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*/m.test(source)) found.push('markdown');
    if (/^\s*(---|[\p{L}\p{N}_"' .-]+:(\s|$)|- )/mu.test(source)) {
      const result = parses('yaml', source);
      if (result && (isObject(result.value) || Array.isArray(result.value))) found.push('yaml');
    }
    if (lines.length >= 2) {
      for (const [id, delimiter] of [['tsv', '\t'], ['csv', ','], ['csv', ';']] as const) {
        const counts = lines.map((l) => l.replace(/"[^"]*"/g, '""').split(delimiter).length);
        if (counts[0] > 1 && counts.every((c) => c === counts[0]) && !found.includes(id) && parses(id, source)) found.push(id);
      }
    }
    if (/^\s*([-*+] |\d+\. )\S/m.test(source) && !found.includes('markdown')) found.push('markdown');
  }
  found.push('text');
  return found;
}

export const detectFormat = (input: string): string => detectFormats(input)[0];
