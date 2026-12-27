/** Genera una cadena que cumple una expresión regular sencilla (para `pattern` de JSON Schema). */
import type { Random } from './random';

const PRINTABLE = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
const DIGITS = '0123456789'.split('');
const WORD = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', ...DIGITS, '_'];

type Node = () => string;

class Unsupported extends Error {}

export function sampleRegex(pattern: string, random: Random): string | null {
  let at = 0;
  const source = pattern.replace(/^\^/, '').replace(/\$$/, '');

  const escape = (c: string): string[] => {
    if (c === 'd') return DIGITS;
    if (c === 'w') return WORD;
    if (c === 's') return [' '];
    if (/[a-zA-Z0-9]/.test(c)) throw new Unsupported();
    return [c];
  };

  const charClass = (): string[] => {
    const negated = source[at] === '^';
    if (negated) at++;
    const chars: string[] = [];
    while (at < source.length && source[at] !== ']') {
      if (source[at] === '\\') {
        chars.push(...escape(source[at + 1]));
        at += 2;
      } else if (source[at + 1] === '-' && source[at + 2] && source[at + 2] !== ']') {
        for (let c = source.charCodeAt(at); c <= source.charCodeAt(at + 2); c++) chars.push(String.fromCharCode(c));
        at += 3;
      } else {
        chars.push(source[at++]);
      }
    }
    at++;
    return negated ? PRINTABLE.filter((c) => !chars.includes(c)) : chars;
  };

  const alternation = (): Node => {
    const options: Node[][] = [[]];
    while (at < source.length && source[at] !== ')') {
      if (source[at] === '|') {
        at++;
        options.push([]);
        continue;
      }
      options[options.length - 1].push(quantified());
    }
    return () =>
      random
        .pick(options)
        .map((node) => node())
        .join('');
  };

  const atom = (): Node => {
    const c = source[at++];
    if (c === '(') {
      if (source[at] === '?') {
        if (source[at + 1] !== ':') throw new Unsupported();
        at += 2;
      }
      const inner = alternation();
      at++;
      return inner;
    }
    let chars: string[];
    if (c === '[') chars = charClass();
    else if (c === '.') chars = WORD;
    else if (c === '\\') chars = escape(source[at++]);
    else if ('*+?{^$'.includes(c)) throw new Unsupported();
    else chars = [c];
    if (chars.length === 0) throw new Unsupported();
    return () => random.pick(chars);
  };

  const quantified = (): Node => {
    const node = atom();
    let min = 1;
    let max = 1;
    const braces = /^\{(\d+)(,(\d*))?\}/.exec(source.slice(at));
    if (source[at] === '?') [min, max] = [0, 1];
    else if (source[at] === '*') [min, max] = [0, 4];
    else if (source[at] === '+') [min, max] = [1, 5];
    else if (braces) {
      min = Number(braces[1]);
      max = braces[2] ? (braces[3] ? Number(braces[3]) : min + 4) : min;
    } else return node;
    at += braces ? braces[0].length : 1;
    if (source[at] === '?') at++;
    if (min > 1000) throw new Unsupported();
    return () => Array.from({ length: random.int(min, Math.min(max, 1000)) }, node).join('');
  };

  try {
    const node = alternation();
    if (at < source.length) return null;
    const result = node();
    return new RegExp(pattern, 'u').test(result) ? result : null;
  } catch {
    return null;
  }
}
