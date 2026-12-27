import { describe, expect, it } from 'vitest';
import { applySpec, renderInput } from '../src/core/learn/apply';
import { inferFormat, type Example } from '../src/core/learn/infer';
import { matchPattern, parsePattern, segmentsToPattern } from '../src/core/learn/pattern';
import { specFromYaml, specToYaml, type FormatSpec } from '../src/core/learn/spec';
import { runTest } from '../src/core/learn/tests';

describe('lenguaje de patrones', () => {
  it('lee huecos con tipo y transformación, y escapa llaves literales', () => {
    expect(parsePattern('a {x:int} {{y}} {z|upper} { "k": 1 }')).toEqual([
      'a ',
      { field: 'x', type: 'int' },
      ' {y} ',
      { field: 'z', transform: 'upper' },
      ' { "k": 1 }',
    ]);
    const pattern = '{{literal}} {Nombre completo} {n:enum(a|b)}';
    expect(segmentsToPattern(parsePattern(pattern))).toBe(pattern);
    expect(() => parsePattern('{x:nada}')).toThrow(/Tipo desconocido/);
    expect(() => parsePattern('{x|nada}')).toThrow(/Transformación/);
  });

  it('explica por qué una línea no encaja', () => {
    const segments = parsePattern('{fecha:date} [{nivel:enum(INFO|ERROR)}] {msg}');
    expect(matchPattern(segments, '2024-01-01   [INFO] a b')).toMatchObject({ ok: true, values: { msg: 'a b' } });
    expect(matchPattern(segments, '2024-01-01 [TRACE] x')).toMatchObject({ ok: false, message: expect.stringContaining('uno de INFO, ERROR') });
    expect(matchPattern(segments, '2024-01-01 INFO x')).toMatchObject({ ok: false });
  });

  it('no se dispara con entradas adversas', () => {
    const segments = parsePattern('{a} {b} {c} {d} {e} {f};');
    const start = performance.now();
    expect(matchPattern(segments, 'x '.repeat(400)).ok).toBe(false);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

interface Scenario {
  name: string;
  examples: Example[];
  input: string;
  expected: string;
}

const SCENARIOS: Scenario[] = [
  {
    name: 'formateador de JSON',
    examples: [{ input: '{"a":1,"b":[1,2]}', output: '{\n    "a": 1,\n    "b": [\n        1,\n        2\n    ]\n}' }],
    input: '{"z":{"y":1.50},"n":12345678901234567890}',
    expected: '{\n    "z": {\n        "y": 1.50\n    },\n    "n": 12345678901234567890\n}',
  },
  {
    name: 'log a JSON',
    examples: [
      {
        input: '2024-01-05 10:22:01 ERROR db: Connection lost to server\n2024-01-06 11:00:12 INFO auth: User ok',
        output:
          '[\n  {\n    "fecha": "2024-01-05",\n    "nivel": "ERROR",\n    "modulo": "db",\n    "mensaje": "Connection lost to server"\n  },\n  {\n    "fecha": "2024-01-06",\n    "nivel": "INFO",\n    "modulo": "auth",\n    "mensaje": "User ok"\n  }\n]',
      },
    ],
    input: '2025-02-01 09:00:00 WARN net: Slow response from gateway',
    expected: '[\n  {\n    "fecha": "2025-02-01",\n    "nivel": "WARN",\n    "modulo": "net",\n    "mensaje": "Slow response from gateway"\n  }\n]',
  },
  {
    name: 'CSV a SQL',
    examples: [
      {
        input: 'id,name\n1,Ana\n2,Luis\n3,Eva Maria',
        output: "INSERT INTO u VALUES (1, 'Ana');\nINSERT INTO u VALUES (2, 'Luis');\nINSERT INTO u VALUES (3, 'Eva Maria');",
      },
    ],
    input: 'id,name\n9,Zoe',
    expected: "INSERT INTO u VALUES (9, 'Zoe');",
  },
  {
    name: 'texto a lista con cabecera y pie',
    examples: [{ input: 'Ana Pérez 30\nLuis Gómez 25', output: 'Clientes:\n* Pérez, Ana (30 años)\n* Gómez, Luis (25 años)\nFin' }],
    input: 'Eva Ruiz 41\nJon Sanz 7\nAl Bo 1',
    expected: 'Clientes:\n* Ruiz, Eva (41 años)\n* Sanz, Jon (7 años)\n* Bo, Al (1 años)\nFin',
  },
  {
    name: 'claves de log a CSV sin cabecera',
    examples: [{ input: '[INFO] user=ana action=login ip=10.0.0.1\n[WARN] user=bob action=delete ip=10.0.0.22', output: 'ana;login;INFO\nbob;delete;WARN' }],
    input: '[ERROR] user=zed action=drop ip=1.2.3.4',
    expected: 'zed;drop;ERROR',
  },
  {
    name: 'fichas clave-valor a XML',
    examples: [
      {
        input: 'Nombre: Ana\nEmail: ana@x.com\n\nNombre: Luis\nEmail: luis@y.org',
        output: '<contactos>\n  <contacto email="ana@x.com">ANA</contacto>\n  <contacto email="luis@y.org">LUIS</contacto>\n</contactos>',
      },
    ],
    input: 'Nombre: Eva & Co\nEmail: eva@z.es',
    expected: '<contactos>\n  <contacto email="eva@z.es">EVA &amp; CO</contacto>\n</contactos>',
  },
  {
    name: 'un documento con fechas y decimales reformateados',
    examples: [{ input: 'Pedido 1234 para Ana López el 2024-03-05 por 45.50 EUR', output: 'Cliente: Ana López\nNº: 1234\nFecha: 05/03/2024\nImporte: 45,50 €' }],
    input: 'Pedido 99 para Juan Gil el 2025-12-31 por 7.00 EUR',
    expected: 'Cliente: Juan Gil\nNº: 99\nFecha: 31/12/2025\nImporte: 7,00 €',
  },
  {
    name: 'líneas a JSON con envoltorio',
    examples: [
      {
        input: 'manzana;1.20;10\npera;0.95;3',
        output: '{"items":[{"producto":"Manzana","precio":1.2,"stock":10},{"producto":"Pera","precio":0.95,"stock":3}]}',
      },
    ],
    input: 'kiwi;2.5;8',
    expected: '{"items":[{"producto":"Kiwi","precio":2.5,"stock":8}]}',
  },
  {
    name: 'log de acceso web',
    examples: [
      {
        input:
          '10.0.0.1 - - [05/Jan/2024:10:00:00 +0000] "GET /index.html HTTP/1.1" 200 512\n192.168.1.9 - - [06/Jan/2024:11:30:10 +0000] "POST /api/login HTTP/1.1" 401 0',
        output: 'GET /index.html -> 200\nPOST /api/login -> 401',
      },
    ],
    input: '8.8.8.8 - - [07/Feb/2024:01:00:00 +0000] "DELETE /x/1 HTTP/2" 204 7',
    expected: 'DELETE /x/1 -> 204',
  },
  {
    name: 'reorganizar un JSON',
    examples: [
      {
        input: '[{"first":"Ana","last":"Ruiz","age":"30","x":1},{"first":"Bo","last":"Li","age":"41","x":2}]',
        output: '{"people":[{"full":"Ana Ruiz","age":30},{"full":"Bo Li","age":41}]}',
      },
    ],
    input: '[{"first":"Eva","last":"Sol","age":"5","x":9}]',
    expected: '{"people":[{"full":"Eva Sol","age":5}]}',
  },
  {
    name: 'varios ejemplos de un solo registro',
    examples: [
      { input: 'temp=21;hum=40', output: 'T:21 H:40' },
      { input: 'temp=18;hum=55', output: 'T:18 H:55' },
    ],
    input: 'temp=30;hum=10',
    expected: 'T:30 H:10',
  },
  {
    name: 'bloques de varias líneas',
    examples: [
      { input: '== Ana ==\n30 años\n\n== Luis ==\n25 años', output: 'Ana|30\nLuis|25' },
    ],
    input: '== Eva ==\n7 años',
    expected: 'Eva|7',
  },
];

describe('aprendizaje a partir de ejemplos', () => {
  it.each(SCENARIOS)('$name', ({ examples, input, expected }) => {
    const inference = inferFormat('prueba', examples);
    expect(inference.status).toBe('exact');
    // La especificación sobrevive a guardarse como YAML.
    const spec = specFromYaml(specToYaml(inference.spec!));
    expect(applySpec(spec, input)).toMatchObject({ ok: true, output: expected });
  });

  it('avisa cuando no puede deducir la regla', () => {
    const inference = inferFormat('suma', [{ input: '[{"a":2,"b":3},{"a":5,"b":1}]', output: '[{"s":5},{"s":6}]' }]);
    expect(inference.status).toBe('fail');
    expect(inference.spec).toBeUndefined();
    expect(inference.notes.join(' ')).toContain('No he podido');
  });

  it('pide ejemplos si no hay', () => {
    expect(inferFormat('x', [{ input: ' ', output: '' }]).notes[0]).toMatch(/ejemplo/);
  });

  it('advierte de valores fijos', () => {
    const inference = inferFormat('x', [{ input: '[{"a":"uno"},{"a":"dos"}]', output: '[{"a":"uno","v":"fijo"},{"a":"dos","v":"fijo"}]' }]);
    expect(inference.status).toBe('exact');
    expect(inference.notes.join(' ')).toContain('«fijo»');
  });
});

const LOG: FormatSpec = {
  name: 'log',
  input: { type: 'lines', pattern: '{fecha:date} {nivel:enum(INFO|ERROR)} {msg}', comment: '#' },
  output: { type: 'data', format: 'json', indent: 0, shape: '$records' },
};

describe('validación y casos de prueba', () => {
  it('señala la línea que no cumple y conserva las válidas', () => {
    const result = applySpec(LOG, '# cabecera\n2024-01-01 INFO ok\nmal\n2024-01-02 ERROR no');
    expect(result.ok).toBe(false);
    expect(result.records).toBe(2);
    expect(result.diagnostics[0].line).toBe(3);
  });

  it('valida campos obligatorios y tipos en formatos de datos', () => {
    const spec: FormatSpec = {
      name: 'x',
      input: { type: 'data', format: 'json', fields: { id: 'int', email: 'email' } },
      output: { type: 'data', format: 'json', shape: '$source' },
    };
    const result = applySpec(spec, '[{"id":"uno"}]');
    expect(result.diagnostics.map((d) => d.message)).toEqual([
      'Registro 1: «id» debe ser un entero y vale «uno»',
      'Registro 1: falta el campo «email»',
    ]);
    expect(applySpec(spec, '{').diagnostics[0].severity).toBe('error');
  });

  it('ejecuta casos con y sin salida esperada', () => {
    const base = { id: '1', name: 'n', input: '2024-01-01 INFO ok' };
    expect(runTest(LOG, base).passed).toBe(true);
    expect(runTest(LOG, { ...base, expected: '[{"fecha":"2024-01-01","nivel":"INFO","msg":"ok"}]' }).passed).toBe(true);
    expect(runTest(LOG, { ...base, expected: '[]' }).passed).toBe(false);
    expect(runTest(LOG, { ...base, input: '' }).passed).toBe(false);
  });

  it('escribe datos con la sintaxis de entrada', () => {
    expect(renderInput(LOG.input, [{ fecha: '2024-01-01', nivel: 'INFO', msg: 'a' }])).toBe('2024-01-01 INFO a');
    expect(() => renderInput(LOG.input, [{}])).toThrow(/Faltan campos/);
    expect(renderInput({ type: 'keyvalue' }, [{ a: 1 }, { a: 2 }])).toBe('a: 1\n\na: 2');
    expect(renderInput({ type: 'data', format: 'csv' }, [{ a: 1 }])).toBe('a\n1');
  });

  it('plantillas con contador, total y conversiones', () => {
    const spec: FormatSpec = {
      name: 't',
      input: { type: 'lines', pattern: '{n}' },
      output: { type: 'template', header: 'total {_count}\n', row: '{_n}. {n|upper}' },
    };
    expect(applySpec(spec, 'a\nb').output).toBe('total 2\n1. A\n2. B');
    expect(applySpec({ ...spec, output: { type: 'template', row: '{otro}' } }, 'a').ok).toBe(false);
    const casts: FormatSpec = {
      ...spec,
      output: { type: 'data', format: 'json', indent: 0, shape: { $each: { n: '{n:number}', b: '{n:bool}', t: '{n} u.', f: true } } },
    };
    expect(applySpec(casts, '1\nsi').output).toBe('[{"n":1,"b":true,"t":"1 u.","f":true},{"n":"si","b":true,"t":"si u.","f":true}]');
    expect(applySpec({ ...spec, output: { type: 'ai', instructions: 'x' } }, 'a').diagnostics[0].message).toContain('IA');
  });

  it('rechaza especificaciones mal escritas', () => {
    expect(() => specFromYaml('[')).toThrow(/YAML/);
    expect(() => specFromYaml('name: x')).toThrow(/input/);
    expect(() => specFromYaml('name: x\ninput: {type: nada}\noutput: {type: ai}')).toThrow(/input.type/);
    expect(() => specFromYaml('name: x\ninput: {type: data, format: doc}\noutput: {}')).toThrow(/input.format/);
    expect(() => specFromYaml('name: x\ninput: {type: lines}\noutput: {}')).toThrow(/pattern/);
    expect(() => specFromYaml('name: x\ninput: {type: keyvalue, fields: {a: raro}}\noutput: {}')).toThrow(/tipo desconocido/);
    expect(() => specFromYaml('name: x\ninput: {type: keyvalue}\noutput: {type: template, row: 3}')).toThrow(/row/);
    expect(() => specFromYaml('name: x\ninput: {type: keyvalue}\noutput: {type: data, format: z}')).toThrow(/output.format/);
    expect(() => specFromYaml('name: x\ninput: {type: keyvalue}\noutput: {type: z}')).toThrow(/output.type/);
  });
});
