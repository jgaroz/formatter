import { SaxesParser } from 'saxes';
import { FormatError, isObject, scalarToString, type Value, type ValueObject } from '../model';
import type { FormatDef, SerializeOptions } from './types';

export type XmlNode =
  | { type: 'element'; name: string; attrs: [string, string][]; children: XmlNode[] }
  | { type: 'text' | 'comment' | 'cdata' | 'doctype'; value: string }
  | { type: 'pi'; target: string; value: string };

type XmlElement = Extract<XmlNode, { type: 'element' }>;

export function parseXmlTree(text: string): { declaration?: string; nodes: XmlNode[] } {
  const parser = new SaxesParser({ position: true });
  const root: XmlElement = { type: 'element', name: '', attrs: [], children: [] };
  const stack: XmlElement[] = [root];
  const top = () => stack[stack.length - 1];
  let failure: FormatError | undefined;

  parser.on('error', (error) => {
    failure ??= new FormatError(error.message.replace(/^\d+:\d+:\s*/, ''), parser.line, parser.column + 1);
  });
  parser.on('opentag', (tag) => {
    const element: XmlElement = {
      type: 'element',
      name: tag.name,
      attrs: Object.entries(tag.attributes as Record<string, string>),
      children: [],
    };
    top().children.push(element);
    stack.push(element);
  });
  parser.on('closetag', () => void stack.pop());
  parser.on('text', (value) => void top().children.push({ type: 'text', value }));
  parser.on('cdata', (value) => void top().children.push({ type: 'cdata', value }));
  parser.on('comment', (value) => void top().children.push({ type: 'comment', value }));
  parser.on('doctype', (value) => void top().children.push({ type: 'doctype', value }));
  parser.on('processinginstruction', (pi) => void top().children.push({ type: 'pi', target: pi.target, value: pi.body }));

  parser.write(text.trim()).close();
  if (failure) throw failure;

  const declaration = /^\s*(<\?xml\s[^?]*\?>)/.exec(text)?.[1];
  return { declaration, nodes: root.children.filter((n) => !(n.type === 'text' && n.value.trim() === '')) };
}

const escapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const escapeXml = (s: string) => escapeText(s).replace(/"/g, '&quot;');
const escapeAttr = (s: string) => escapeXml(s).replace(/\n/g, '&#10;').replace(/\t/g, '&#9;').replace(/\r/g, '&#13;');

function printNode(node: XmlNode, unit: string, depth: number, preserve: boolean): string {
  switch (node.type) {
    case 'text':
      return escapeText(node.value);
    case 'comment':
      return `<!--${node.value}-->`;
    case 'cdata':
      return `<![CDATA[${node.value}]]>`;
    case 'doctype':
      return `<!DOCTYPE${node.value}>`;
    case 'pi':
      return `<?${node.target}${node.value ? ` ${node.value}` : ''}?>`;
    case 'element': {
      const attrs = node.attrs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
      const keep = preserve || node.attrs.some(([k, v]) => k === 'xml:space' && v === 'preserve');
      const significant = node.children.filter((c) => keep || !(c.type === 'text' && c.value.trim() === ''));
      if (significant.length === 0) return `<${node.name}${attrs}/>`;
      const mixed = keep || significant.some((c) => c.type === 'text' || c.type === 'cdata');
      // El contenido mixto se deja en línea: añadir espacios cambiaría su significado.
      if (mixed || !unit) {
        const inner = (mixed ? node.children : significant).map((c) => printNode(c, mixed ? '' : unit, depth + 1, keep)).join('');
        return `<${node.name}${attrs}>${inner}</${node.name}>`;
      }
      const pad = unit.repeat(depth + 1);
      const inner = significant.map((c) => pad + printNode(c, unit, depth + 1, keep)).join('\n');
      return `<${node.name}${attrs}>\n${inner}\n${unit.repeat(depth)}</${node.name}>`;
    }
  }
}

export function formatXml(text: string, options: SerializeOptions = {}): string {
  const { declaration, nodes } = parseXmlTree(text);
  const indent = options.indent ?? 2;
  const unit = indent === 'tab' ? '\t' : typeof indent === 'number' ? ' '.repeat(indent) : '';
  const parts = nodes.filter((n) => n.type !== 'text').map((n) => printNode(n, unit, 0, false));
  if (declaration) parts.unshift(declaration);
  return parts.join(unit ? '\n' : '');
}

function elementToValue(element: XmlElement): Value {
  const out: ValueObject = {};
  for (const [k, v] of element.attrs) out[`@${k}`] = v;
  const children = element.children.filter((c): c is XmlElement => c.type === 'element');
  const textContent = element.children
    .filter((c) => c.type === 'text' || c.type === 'cdata')
    .map((c) => (c as { value: string }).value)
    .join('');

  if (children.length === 0) {
    if (element.attrs.length === 0) return textContent;
    if (textContent !== '') out['#text'] = textContent;
    return out;
  }
  if (textContent.trim() !== '') out['#text'] = textContent.trim();
  for (const child of children) {
    const value = elementToValue(child);
    if (!Object.hasOwn(out, child.name)) out[child.name] = value;
    else if (Array.isArray(out[child.name])) (out[child.name] as Value[]).push(value);
    else out[child.name] = [out[child.name], value];
  }
  return out;
}

export function xmlName(name: string): string {
  const clean = name.replace(/[^\p{L}\p{N}_.:-]/gu, '_');
  return /^[\p{L}_:]/u.test(clean) ? clean : `_${clean}`;
}

function valueToNode(name: string, value: Value): XmlElement[] {
  if (Array.isArray(value)) {
    // Una matriz anidada se envuelve en <item>.
    return value.flatMap((item) => valueToNode(name, Array.isArray(item) ? { item } : item));
  }
  const element: XmlElement = { type: 'element', name: xmlName(name), attrs: [], children: [] };
  if (isObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (key.startsWith('@')) element.attrs.push([xmlName(key.slice(1)), scalarToString(child)]);
      else if (key === '#text') element.children.push({ type: 'text', value: scalarToString(child) });
      else element.children.push(...valueToNode(key, child));
    }
  } else if (value !== null && value !== '') {
    element.children.push({ type: 'text', value: String(value) });
  }
  return [element];
}

export function valueToXml(value: Value, options: SerializeOptions = {}): string {
  let rootName = 'root';
  let rootValue: Value = value;
  if (isObject(value)) {
    const keys = Object.keys(value);
    if (keys.length === 1 && !Array.isArray(value[keys[0]]) && !keys[0].startsWith('@') && keys[0] !== '#text') {
      rootName = keys[0];
      rootValue = value[keys[0]];
    }
  }
  if (Array.isArray(rootValue)) rootValue = { item: rootValue };
  const [root] = valueToNode(rootName, rootValue);
  const indent = options.indent ?? 2;
  const unit = indent === 'tab' ? '\t' : typeof indent === 'number' ? ' '.repeat(indent) : '';
  return `<?xml version="1.0" encoding="UTF-8"?>${unit ? '\n' : ''}${printNode(root, unit, 0, false)}`;
}

export const xml: FormatDef = {
  id: 'xml',
  name: 'XML',
  extensions: ['xml', 'svg', 'xsd', 'xsl', 'xslt', 'rss', 'atom', 'plist', 'csproj'],
  mime: 'application/xml',
  parse(text) {
    const root = parseXmlTree(text).nodes.find((n): n is XmlElement => n.type === 'element');
    if (!root) throw new FormatError('El documento XML no tiene elemento raíz', 1, 1);
    return { [root.name]: elementToValue(root) };
  },
  serialize: valueToXml,
  format: formatXml,
  minify: (text) => formatXml(text, { indent: 0 }),
};
