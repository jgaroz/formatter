import { parseTree, type Node, type ParseError, printParseErrorCode } from 'jsonc-parser';
import { FormatError, offsetToPosition, stringifyJson, type Value, type ValueObject } from '../model';
import type { FormatDef, Indent, SerializeOptions } from './types';

const ERROR_MESSAGES: Record<string, string> = {
  InvalidSymbol: 'Símbolo no válido',
  InvalidNumberFormat: 'Número mal formado',
  PropertyNameExpected: 'Se esperaba el nombre de una propiedad entre comillas',
  ValueExpected: 'Se esperaba un valor',
  ColonExpected: "Se esperaba ':'",
  CommaExpected: "Se esperaba ','",
  CloseBraceExpected: "Falta '}'",
  CloseBracketExpected: "Falta ']'",
  EndOfFileExpected: 'Sobra contenido después del final del JSON',
  InvalidCommentToken: 'JSON no admite comentarios',
  UnexpectedEndOfComment: 'Comentario sin cerrar',
  UnexpectedEndOfString: 'Cadena sin cerrar',
  UnexpectedEndOfNumber: 'Número incompleto',
  InvalidUnicode: 'Secuencia unicode no válida',
  InvalidEscapeCharacter: 'Carácter de escape no válido',
  InvalidCharacter: 'Carácter no válido',
};

function tree(text: string): Node {
  if (text.trim() === '') throw new FormatError('El documento está vacío', 1, 1);
  try {
    JSON.parse(text);
  } catch (error) {
    const errors: ParseError[] = [];
    parseTree(text, errors, { disallowComments: true, allowTrailingComma: false });
    const first = errors[0];
    if (first) {
      const code = printParseErrorCode(first.error);
      const { line, column } = offsetToPosition(text, first.offset);
      throw new FormatError(ERROR_MESSAGES[code] ?? code, line, column);
    }
    throw new FormatError(error instanceof Error ? error.message : 'JSON no válido');
  }
  const root = parseTree(text);
  if (!root) throw new FormatError('JSON no válido', 1, 1);
  return root;
}

const raw = (text: string, node: Node) => text.slice(node.offset, node.offset + node.length);

/** Los enteros fuera del rango seguro se conservan como bigint para no perder precisión. */
function toValue(text: string, node: Node): Value {
  switch (node.type) {
    case 'object': {
      const out: ValueObject = {};
      for (const property of node.children ?? []) {
        const [key, value] = property.children!;
        Object.defineProperty(out, key.value as string, {
          value: toValue(text, value),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return out;
    }
    case 'array':
      return (node.children ?? []).map((child) => toValue(text, child));
    case 'number': {
      const literal = raw(text, node);
      if (/^-?\d+$/.test(literal) && !Number.isSafeInteger(Number(literal))) return BigInt(literal);
      return Number(literal);
    }
    case 'null':
      return null;
    default:
      return node.value as Value;
  }
}

export function parseJson(text: string): Value {
  return toValue(text, tree(text));
}

/** Reimprime el árbol usando los literales originales (no altera números ni escapes). */
function print(text: string, node: Node, indent: Indent, sortKeys: boolean, depth: number): string {
  if (node.type !== 'object' && node.type !== 'array') return raw(text, node);
  const unit = indent === 'tab' ? '\t' : typeof indent === 'number' ? ' '.repeat(indent) : '';
  const isArray = node.type === 'array';
  let children = node.children ?? [];
  if (!isArray && sortKeys) {
    children = [...children].sort((a, b) => {
      const ka = a.children![0].value as string;
      const kb = b.children![0].value as string;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  }
  const colon = indent === 0 ? ':' : ': ';
  const items = children.map((child) => {
    if (isArray) return print(text, child, indent, sortKeys, depth + 1);
    const [key, value] = child.children!;
    return raw(text, key) + colon + print(text, value, indent, sortKeys, depth + 1);
  });
  const [open, close] = isArray ? ['[', ']'] : ['{', '}'];
  if (items.length === 0) return open + close;
  if (!unit) return open + items.join(indent === 'spaced' ? ', ' : ',') + close;
  const pad = unit.repeat(depth + 1);
  return `${open}\n${pad}${items.join(`,\n${pad}`)}\n${unit.repeat(depth)}${close}`;
}

export function formatJson(text: string, options: SerializeOptions = {}): string {
  return print(text, tree(text), options.indent ?? 2, options.sortKeys ?? false, 0);
}

export const json: FormatDef = {
  id: 'json',
  name: 'JSON',
  extensions: ['json', 'webmanifest'],
  mime: 'application/json',
  parse: parseJson,
  serialize: (value, options = {}) => stringifyJson(value, options.indent ?? 2, options.sortKeys),
  format: formatJson,
  minify: (text) => formatJson(text, { indent: 0 }),
};

export const jsonl: FormatDef = {
  id: 'jsonl',
  name: 'JSON Lines',
  extensions: ['jsonl', 'ndjson'],
  mime: 'application/x-ndjson',
  parse(text) {
    const out: Value[] = [];
    text.split('\n').forEach((line, i) => {
      if (line.trim() === '') return;
      try {
        out.push(parseJson(line));
      } catch (error) {
        const e = error as FormatError;
        throw new FormatError(e.message, i + 1, e.column);
      }
    });
    return out;
  },
  serialize(value, options = {}) {
    const items = Array.isArray(value) ? value : [value];
    return items.map((item) => stringifyJson(item, 0, options.sortKeys)).join('\n');
  },
  format(text, options = {}) {
    return this.serialize(this.parse(text), options);
  },
};
