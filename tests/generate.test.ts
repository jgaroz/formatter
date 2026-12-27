import { describe, expect, it } from 'vitest';
import { generateFromSpec } from '../src/core/generate/fromSpec';
import { generateFromSchema, inferSchema, validateWithSchema } from '../src/core/generate/jsonSchema';
import { Random } from '../src/core/generate/random';
import { sampleRegex } from '../src/core/generate/regex';
import { applySpec } from '../src/core/learn/apply';
import { validateSpec, type FormatSpec } from '../src/core/learn/spec';
import type { Value } from '../src/core/model';
import { SAMPLES } from '../src/storage/samples';

describe('generar desde un formato', () => {
  const spec: FormatSpec = {
    name: 'x',
    input: {
      type: 'lines',
      pattern: '{fecha:date} {hora:time} {nivel:enum(A|B)} {ip:ip} {url:url} {email:email} {n:int} {d:number} {ok:bool} {cuando:datetime} {nombre:word} {mensaje}',
      skip: 1,
      comment: '#',
    },
    output: { type: 'data', format: 'json', shape: '$records' },
  };

  it('produce entradas válidas y reproducibles', () => {
    const a = generateFromSpec(spec, { count: 30, seed: 7 });
    expect(a.diagnostics).toEqual([]);
    expect(applySpec(spec, a.input)).toMatchObject({ ok: true, records: 30 });
    expect(generateFromSpec(spec, { count: 30, seed: 7 })).toEqual(a);
    expect(generateFromSpec(spec, { count: 30, seed: 8 }).input).not.toBe(a.input);
  });

  it.each(SAMPLES)('genera datos válidos para el ejemplo «$spec.name»', ({ spec: sample, examples }) => {
    const out = generateFromSpec(sample, { count: 5, seed: 3, examples: examples.map((e) => e.input) });
    expect(out.diagnostics).toEqual([]);
    expect(out.output).not.toBe('');
  });

  it('formatos de datos y clave-valor', () => {
    const data: FormatSpec = {
      name: 'd',
      input: { type: 'data', format: 'json', fields: { 'a.b': 'int', c: 'email' } },
      output: { type: 'data', format: 'json', shape: '$source' },
    };
    expect(generateFromSpec(data, { count: 1, seed: 1 }).diagnostics).toEqual([]);
    const blocks: FormatSpec = { ...data, input: { type: 'blocks', pattern: '# {t}\n{n:int}' }, output: { type: 'ai', instructions: '' } };
    expect(generateFromSpec(blocks, { count: 2, seed: 1 }).input.split('\n\n')).toHaveLength(2);
  });

  it('explica qué falta si no hay campos', () => {
    const empty: FormatSpec = { name: 'e', input: { type: 'data', format: 'json' }, output: { type: 'data', format: 'json' } };
    expect(() => generateFromSpec(empty, { count: 1, seed: 1 })).toThrow(/input.fields/);
  });
});

describe('JSON Schema', () => {
  const schema: Value = {
    type: 'object',
    required: ['id', 'tags', 'kind', 'extra'],
    properties: {
      id: { type: 'string', format: 'uuid' },
      tags: { type: 'array', items: { type: 'string', minLength: 3, maxLength: 8 }, minItems: 2, maxItems: 4, uniqueItems: true },
      kind: { oneOf: [{ const: 'a' }, { const: 'b' }] },
      pair: { type: 'array', items: [{ type: 'boolean' }, { type: 'null' }] },
      step: { type: 'number', minimum: 1, maximum: 2, multipleOf: 0.25 },
      edad: { type: 'integer', exclusiveMinimum: 17, exclusiveMaximum: 20 },
      when: { type: 'string', format: 'date-time' },
      net: { allOf: [{ $ref: '#/definitions/host' }, { type: 'object', required: ['port'] }] },
      any: { type: ['string', 'null'] },
    },
    additionalProperties: true,
    definitions: {
      host: {
        type: 'object',
        required: ['name', 'ip', 'url', 'mail', 'at', 'day'],
        properties: {
          name: { type: 'string', format: 'hostname' },
          ip: { type: 'string', format: 'ipv4' },
          url: { type: 'string', format: 'uri' },
          mail: { type: 'string', format: 'email' },
          at: { type: 'string', format: 'time' },
          day: { type: 'string', format: 'date' },
          port: { type: 'integer', minimum: 1, maximum: 65535 },
        },
      },
    },
  };

  it('genera datos que cumplen el esquema', () => {
    for (let seed = 1; seed <= 40; seed++) {
      expect(validateWithSchema(generateFromSchema(schema, seed), schema)).toEqual([]);
    }
  });

  it('informa de los incumplimientos', () => {
    const errors = validateWithSchema({ a: 'x', b: 1 }, { type: 'object', properties: { a: { type: 'integer' } }, additionalProperties: false });
    expect(errors.map((e) => e.message).join(' ')).toContain('/a: debe ser un número entero');
    expect(errors.map((e) => e.message).join(' ')).toContain('no se admite la propiedad «b»');
  });

  it('admite borradores 2019-09 y 2020-12 y rechaza esquemas rotos', () => {
    for (const draft of ['2019-09', '2020-12']) {
      expect(validateWithSchema(1, { $schema: `https://json-schema.org/draft/${draft}/schema`, type: 'integer' })).toEqual([]);
    }
    expect(() => validateWithSchema(1, { type: 'nope' })).toThrow(/Esquema/);
    expect(() => generateFromSchema(1, 1)).toThrow();
    expect(() => generateFromSchema({ $ref: 'http://x' }, 1)).toThrow(/internas/);
    expect(() => generateFromSchema({ $ref: '#/no' }, 1)).toThrow(/no encontrada/);
  });

  it('infiere un esquema que valida sus propios datos', () => {
    const data: Value = [
      { id: 1, fecha: '2024-01-01', m: 'a@b.co', n: null, l: [1.5, 2], at: '2024-01-01T10:00:00Z', big: 10n ** 20n, v: 1 },
      { id: 2, fecha: '2024-02-01', m: 'c@d.es', l: [], at: '2024-01-01T10:00:00Z', big: 1n, v: 'x', extra: { ok: true } },
    ];
    const inferred = inferSchema(data);
    expect(validateWithSchema(data, inferred)).toEqual([]);
    expect((inferred.items as { required: string[] }).required).not.toContain('extra');
  });

  it('genera cadenas para expresiones regulares sencillas', () => {
    for (const pattern of ['^[A-Z]{3}-\\d{4}$', '^(ab|cd)+x?\\.\\w*$', '[^a-z]{2,}', '^(?:\\s|.)$']) {
      for (let seed = 1; seed < 20; seed++) {
        expect(sampleRegex(pattern, new Random(seed))).toMatch(new RegExp(pattern));
      }
    }
    expect(sampleRegex('(?=a)b', new Random(1))).toBeNull();
    expect(sampleRegex('\\bfoo', new Random(1))).toBeNull();
  });
});

describe('huecos ignorados', () => {
  const spec = validateSpec({
    name: 'fruta',
    input: { type: 'lines', pattern: '{producto};{_};{stock:int}' },
    output: { type: 'data', format: 'json', shape: { $each: { producto: '{producto}', stock: '{stock}' } } },
  });
  const middle = (text: string) => text.split('\n').map((line) => line.split(';')[1]);

  it('toman sus valores de los ejemplos', () => {
    const out = generateFromSpec(spec, { count: 20, seed: 2, examples: ['manzana;1.20;10\npera;0.95;3'] });
    expect(out.diagnostics).toEqual([]);
    expect(new Set(middle(out.input))).toEqual(new Set(['1.20', '0.95']));
  });

  it('se quedan vacíos si en los ejemplos lo estaban', () => {
    const out = generateFromSpec(spec, { count: 3, seed: 1, examples: ['manzana;;10'] });
    expect(middle(out.input)).toEqual(['', '', '']);
  });

  it('sin ejemplos se inventan, sin guiones de relleno', () => {
    const out = generateFromSpec(spec, { count: 5, seed: 1 });
    expect(out.diagnostics).toEqual([]);
    for (const value of middle(out.input)) expect(value).toMatch(/^\p{L}+$/u);
  });
});

describe('mensajes de validación en español', () => {
  const messages = (data: Value, schema: Value) => validateWithSchema(data, schema).map((d) => d.message);
  const draft2020 = 'https://json-schema.org/draft/2020-12/schema';

  it.each<[string, Value, Value, string]>([
    ['required', {}, { required: ['alta'] }, '(raíz): falta la propiedad obligatoria «alta»'],
    ['type múltiple', 1, { type: ['string', 'null'] }, '(raíz): debe ser un texto o null'],
    ['enum', 'jefa', { enum: ['admin', 'editor'] }, '(raíz): debe ser uno de estos valores: «admin», «editor»'],
    ['const', 2, { const: 1 }, '(raíz): debe ser exactamente 1'],
    ['format', 'x', { format: 'email' }, '(raíz): no tiene el formato «email»'],
    ['pattern', 'x', { pattern: '^\\d+$' }, '(raíz): no cumple el patrón «^\\d+$»'],
    ['minimum', 0, { minimum: 1 }, '(raíz): debe ser >= 1'],
    ['multipleOf', 3, { multipleOf: 2 }, '(raíz): debe ser múltiplo de 2'],
    ['minLength', 'a', { minLength: 2 }, '(raíz): es demasiado corto (mínimo de caracteres: 2)'],
    ['maxLength', 'abc', { maxLength: 2 }, '(raíz): es demasiado largo (máximo de caracteres: 2)'],
    ['minItems', [], { minItems: 1 }, '(raíz): tiene pocos elementos (mínimo: 1)'],
    ['maxItems', [1, 2], { maxItems: 1 }, '(raíz): tiene demasiados elementos (máximo: 1)'],
    ['uniqueItems', [1, 1], { uniqueItems: true }, '(raíz): tiene elementos repetidos (posiciones 1 y 2)'],
    ['minProperties', {}, { minProperties: 1 }, '(raíz): tiene pocas propiedades (mínimo: 1)'],
    ['maxProperties', { a: 1 }, { maxProperties: 0 }, '(raíz): tiene demasiadas propiedades (máximo: 0)'],
    ['additionalProperties', { b: 1 }, { additionalProperties: false }, '(raíz): no se admite la propiedad «b»'],
    ['dependencies', { a: 1 }, { dependencies: { a: ['b'] } }, '(raíz): si está «a», falta también «b»'],
    ['contains', [1], { contains: { type: 'string' } }, '(raíz): no contiene suficientes elementos del tipo pedido (mínimo: 1)'],
    ['not', 1, { not: { type: 'integer' } }, '(raíz): cumple una condición que está prohibida'],
    ['if', 1, { if: { type: 'integer' }, then: { minimum: 5 } }, '(raíz): no cumple la condición «then»'],
    ['false', 1, { properties: {}, allOf: [false] }, '(raíz): no se admite ningún valor aquí'],
    ['prefixItems', [1, 2], { $schema: draft2020, prefixItems: [{}], items: false }, '(raíz): tiene demasiados elementos (máximo: 1)'],
    ['unevaluatedProperties', { z: 1 }, { $schema: draft2020, unevaluatedProperties: false }, '(raíz): no se admite la propiedad «z»'],
  ])('%s', (_, data, schema, expected) => {
    expect(messages(data, schema)).toContain(expected);
  });

  it('anyOf y oneOf', () => {
    expect(messages(1, { anyOf: [{ type: 'string' }] })).toContain('(raíz): no cumple ninguna de las opciones permitidas');
    expect(messages(1, { oneOf: [{}, {}] })).toContain('(raíz): debe cumplir exactamente una de las opciones permitidas');
  });

  it('un esquema mal escrito también se explica en español', () => {
    expect(() => validateWithSchema(1, { type: 'nope' })).toThrow(/Esquema no válido: \/type: debe ser uno de estos valores/);
    expect(() => validateWithSchema(1, { $ref: '#/no' })).toThrow(/no se encuentra la referencia #\/no/);
    expect(() => validateWithSchema(1, { $schema: 'https://example.com/otra' })).toThrow(/versión de JSON Schema no admitida/);
  });
});
