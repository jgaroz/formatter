import { describe, expect, it } from 'vitest';
import { convert } from '../src/core/convert';
import { FORMATS, formatForFile, getFormat } from '../src/core/formats';
import { detectFormat } from '../src/core/formats/detect';
import { FormatError } from '../src/core/model';

const errorOf = (fn: () => unknown): FormatError => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(FormatError);
    return error as FormatError;
  }
  throw new Error('no lanzó ningún error');
};

describe('JSON', () => {
  const json = getFormat('json');

  it('embellece sin alterar literales: enteros enormes, decimales y escapes', () => {
    const source = '{"id":12345678901234567890,"precio":1.50,"e":1e3,"u":"\\u00e9"}';
    expect(json.format(source)).toBe('{\n  "id": 12345678901234567890,\n  "precio": 1.50,\n  "e": 1e3,\n  "u": "\\u00e9"\n}');
  });

  it('minifica, ordena claves y admite tabuladores', () => {
    expect(json.minify!('{ "b": [ 1, 2 ], "a": {} }')).toBe('{"b":[1,2],"a":{}}');
    expect(json.format('{"b":1,"a":2}', { sortKeys: true, indent: 'tab' })).toBe('{\n\t"a": 2,\n\t"b": 1\n}');
  });

  it('indica línea y columna del error', () => {
    const error = errorOf(() => json.parse('{\n  "a": 1,\n  "b": \n}'));
    expect(error.line).toBe(4);
    expect(error.message).toBe('Se esperaba un valor');
    expect(errorOf(() => json.parse('  ')).message).toMatch(/vacío/);
    expect(errorOf(() => json.parse('[1,]')).line).toBe(1);
  });

  it('conserva la precisión y no contamina prototipos', () => {
    const value = json.parse('{"id":12345678901234567890,"__proto__":{"x":1}}') as Record<string, unknown>;
    expect(value.id).toBe(12345678901234567890n);
    expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
    expect(json.serialize({ id: 12345678901234567890n }, { indent: 0 })).toBe('{"id":12345678901234567890}');
  });
});

describe('XML', () => {
  const xml = getFormat('xml');

  it('indenta conservando declaración, comentarios, CDATA y contenido mixto', () => {
    const source = '<?xml version="1.0"?><a x="1&amp;2"><!--c--><b>hola <i>tú</i></b><c><![CDATA[<x>]]></c><d/></a>';
    expect(xml.format(source)).toBe(
      '<?xml version="1.0"?>\n<a x="1&amp;2">\n  <!--c-->\n  <b>hola <i>tú</i></b>\n  <c><![CDATA[<x>]]></c>\n  <d/>\n</a>',
    );
    expect(xml.minify!('<a>\n  <b>1</b>\n</a>')).toBe('<a><b>1</b></a>');
  });

  it('respeta xml:space="preserve"', () => {
    const source = '<a xml:space="preserve">  <b/>  </a>';
    expect(xml.format(source)).toBe(source);
  });

  it('informa de XML mal formado', () => {
    const error = errorOf(() => xml.parse('<a>\n<b></a>'));
    expect(error.line).toBe(2);
    expect(errorOf(() => xml.parse('<a>&nbsp;</a>')).message).toMatch(/entity/i);
  });

  it('convierte a datos y de vuelta', () => {
    const data = xml.parse('<libros><libro id="1"><t>Uno</t></libro><libro id="2"><t>Dos</t></libro></libros>');
    expect(data).toEqual({ libros: { libro: [{ '@id': '1', t: 'Uno' }, { '@id': '2', t: 'Dos' }] } });
    expect(xml.parse(xml.serialize(data))).toEqual(data);
  });

  it('genera nombres válidos y envuelve listas', () => {
    const out = xml.serialize([{ '1 dato': '<', nulo: null }]);
    expect(out).toContain('<root>\n  <item>\n    <_1_dato>&lt;</_1_dato>\n    <nulo/>');
  });
});

describe('YAML', () => {
  const yaml = getFormat('yaml');

  it('conserva comentarios al embellecer', () => {
    expect(yaml.format('a:    1 # uno\nb:\n      - x')).toBe('a: 1 # uno\nb:\n  - x');
  });

  it('admite varios documentos y enteros grandes', () => {
    expect(yaml.parse('a: 1\n---\na: 12345678901234567890')).toEqual([{ a: 1 }, { a: 12345678901234567890n }]);
    expect(yaml.format('b: 2\na: 1', { sortKeys: true })).toBe('a: 1\nb: 2');
  });

  it('informa de errores y limita la expansión de alias', () => {
    expect(errorOf(() => yaml.parse('a: [1,\nb: 2')).line).toBeGreaterThan(0);
    const bomb = ['a: &a [x,x,x,x,x,x,x,x,x]', ...'bcdefg'.split('').map((k, i) => `${k}: &${k} [${Array(9).fill(`*${'abcdefg'[i]}`)}]`)].join('\n');
    expect(() => yaml.parse(bomb)).toThrow(FormatError);
  });
});

describe('TOML, INI y .env', () => {
  it('TOML: normaliza sin perder comentarios ni cadenas multilínea', () => {
    const toml = getFormat('toml');
    const source = '# título\na=1\n[s]\ntexto="""\n  x=1\n"""\n';
    expect(toml.format(source)).toBe('# título\na = 1\n\n[s]\ntexto = """\n  x=1\n"""');
    expect(toml.serialize({ a: null, b: [1], c: { d: 'x' } })).toContain('[c]\nd = "x"');
    expect(toml.serialize([1, 2])).toBe('items = [ 1, 2 ]');
    expect(errorOf(() => toml.parse('a = ')).line).toBe(1);
  });

  it('INI: secciones, comillas y escritura', () => {
    const ini = getFormat('ini');
    const data = { nombre: 'app', servidor: { puerto: 80, activo: true, saludo: ' hola ', cod: '007', n: '7' } };
    expect(ini.parse(ini.serialize(data))).toEqual(data);
    expect(ini.format('; c\n[a]\nx  :  1\n\n\n[b]')).toBe('; c\n\n[a]\nx = 1\n\n[b]');
    expect(errorOf(() => ini.parse('[a]\nsin valor')).line).toBe(2);
  });

  it('.env: export, comillas y claves aplanadas', () => {
    const env = getFormat('env');
    expect(env.parse('# c\nexport A="x\\ny"\nB=\'lit\'')).toEqual({ A: 'x\ny', B: 'lit' });
    expect(env.serialize({ db: { host: 'h' } })).toBe('DB_HOST=h');
    expect(env.format('export A = 1')).toBe('A=1');
  });
});

describe('CSV, TSV y JSON Lines', () => {
  it('tipa solo lo reversible y detecta el delimitador', () => {
    expect(getFormat('csv').parse('cod;n;ok\n007;1.5;true')).toEqual([{ cod: '007', n: 1.5, ok: true }]);
    expect(getFormat('csv').format('a;b\n"x;y";2')).toBe('a;b\n"x;y";2');
  });

  it('aplana objetos y une columnas', () => {
    expect(getFormat('csv').serialize({ filas: [{ a: { b: 1 } }, { c: [1] }] })).toBe('a.b,c\n1,\n,[1]');
    expect(getFormat('tsv').serialize([1, 2])).toBe('valor\n1\n2');
  });

  it('valida el número de columnas', () => {
    expect(errorOf(() => getFormat('csv').parse('a,b\n1')).line).toBe(2);
    expect(getFormat('csv').parse('a,a,\n1,2,3')).toEqual([{ a: 1, a_2: 2, columna3: 3 }]);
  });

  it('JSON Lines indica la línea errónea', () => {
    const jsonl = getFormat('jsonl');
    expect(jsonl.format('{ "a": 1 }\n\n[ 2 ]')).toBe('{"a":1}\n[2]');
    expect(errorOf(() => jsonl.parse('{}\n{x')).line).toBe(2);
  });
});

describe('Markdown y HTML', () => {
  it('interpreta una tabla como datos y los escribe como tabla', () => {
    const table = '| a | b |\n| --- | --- |\n| 1 | x\\|y |';
    const data = getFormat('markdown').parse(table);
    expect(data).toEqual([{ a: 1, b: 'x|y' }]);
    expect(getFormat('markdown').serialize(data)).toBe(table);
  });

  it('descompone un documento en bloques y lo reconstruye', () => {
    const doc = '# T\n\nHola\n\n- a\n- b\n\n```js\nx\n```\n\n> cita\n\n---';
    const md = getFormat('markdown');
    expect(md.serialize(md.parse(doc))).toBe(doc);
  });

  it('embellece Markdown y HTML', async () => {
    await expect(getFormat('markdown').format('#  T\n\n\n*  uno')).resolves.toBe('# T\n\n- uno');
    await expect(getFormat('html').format('<div><p>a</p><p>b</p></div>')).resolves.toBe('<div>\n  <p>a</p>\n  <p>b</p>\n</div>');
  });

  it('convierte HTML con tablas a datos', () => {
    const data = getFormat('html').parse('<table><tr><th>n</th></tr><tr><td>1</td></tr></table>');
    expect(data).toEqual([{ n: 1 }]);
  });
});

describe('conversión', () => {
  const source = '[{"id":1,"nombre":"Ana","activo":true},{"id":2,"nombre":"Bo","activo":false}]';

  it.each(['yaml', 'xml', 'toml', 'csv', 'tsv', 'ini', 'markdown', 'html', 'jsonl', 'text'])('de JSON a %s', async (to) => {
    const out = await convert(source, 'json', to);
    expect(out).toContain('Ana');
  });

  it('ida y vuelta sin pérdida entre JSON, YAML y CSV', async () => {
    const yaml = await convert(source, 'json', 'yaml');
    const csv = await convert(yaml, 'yaml', 'csv');
    expect(JSON.parse(await convert(csv, 'csv', 'json'))).toEqual(JSON.parse(source));
  });

  it('Markdown y HTML se convierten como documentos', async () => {
    const html = await convert('# Hola\n\n**mundo**', 'markdown', 'html');
    expect(html).toContain('<h1>Hola</h1>');
    await expect(convert(html, 'html', 'markdown')).resolves.toBe('# Hola\n\n**mundo**');
    await expect(convert('# a', 'markdown', 'text')).resolves.toBe('# a');
  });

  it('texto plano: limpia espacios', async () => {
    await expect(convert('a  \n\n\n\nb\n', 'text', 'text')).resolves.toBe('a\n\nb');
  });
});

describe('detección', () => {
  it.each([
    ['json', '{"a":1}'],
    ['json', '[1, 2,'],
    ['jsonl', '{"a":1}\n{"a":2}'],
    ['xml', '<a><b/></a>'],
    ['xml', '<a><b></a>'],
    ['html', '<!DOCTYPE html><html></html>'],
    ['html', '<p>hola<br></p>'],
    ['yaml', 'a: 1\nb:\n  - 2'],
    ['toml', '[s]\na = "x"'],
    ['env', 'API_URL=http://x\nDEBUG=1'],
    ['ini', '[s]\na = texto sin comillas'],
    ['csv', 'a,b\n1,2\n3,4'],
    ['tsv', 'a\tb\n1\t2'],
    ['markdown', '# Título\n\ntexto'],
    ['text', 'solo una frase'],
    ['text', ''],
  ])('%s', (expected, input) => {
    expect(detectFormat(input)).toBe(expected);
  });

  it('reconoce ficheros por extensión', () => {
    expect(formatForFile('x.yml')?.id).toBe('yaml');
    expect(formatForFile('x.bin')).toBeUndefined();
    expect(new Set(FORMATS.map((f) => f.id)).size).toBe(FORMATS.length);
  });
});
