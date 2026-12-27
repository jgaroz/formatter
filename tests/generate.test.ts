import { describe, expect, it } from 'vitest';
import { generateFromSpec } from '../src/core/generate/fromSpec';
import { generateFromSchema, inferSchema, validateWithSchema } from '../src/core/generate/jsonSchema';
import { Random } from '../src/core/generate/random';
import { sampleRegex } from '../src/core/generate/regex';
import { applySpec } from '../src/core/learn/apply';
import type { FormatSpec } from '../src/core/learn/spec';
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
    expect(errors.map((e) => e.message).join(' ')).toContain('/a must be integer');
    expect(errors.map((e) => e.message).join(' ')).toContain(': b');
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
