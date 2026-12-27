/** Ficheros desde JSON Schema: generar datos, validarlos e inferir un esquema. */
import Ajv, { type ErrorObject } from 'ajv';
import Ajv2019 from 'ajv/dist/2019';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { FormatError, isObject, type Diagnostic, type Value, type ValueObject } from '../model';
import { fakeDate, fakeEmail, fakeText, fakeTime, fakeWord, Random } from './random';
import { sampleRegex } from './regex';

type Schema = ValueObject;

const MAX_DEPTH = 8;

function resolve(root: Value, ref: string): Value {
  if (!ref.startsWith('#')) throw new FormatError(`Solo se admiten referencias internas: ${ref}`);
  let node: Value | undefined = root;
  for (const part of ref.slice(1).split('/').filter(Boolean)) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    node = isObject(node) && Object.hasOwn(node, key) ? node[key] : Array.isArray(node) ? node[Number(key)] : undefined;
  }
  if (node === undefined) throw new FormatError(`Referencia no encontrada: ${ref}`);
  return node;
}

function merge(a: Schema, b: Schema): Schema {
  const out: Schema = { ...a, ...b };
  if (isObject(a.properties) || isObject(b.properties)) {
    out.properties = { ...(a.properties as Schema), ...(b.properties as Schema) };
  }
  if (Array.isArray(a.required) || Array.isArray(b.required)) {
    out.required = [...new Set([...((a.required as Value[]) ?? []), ...((b.required as Value[]) ?? [])])];
  }
  return out;
}

class Generator {
  constructor(
    private root: Value,
    private random: Random,
  ) {}

  private expand(schema: Value, depth: number): Schema {
    if (!isObject(schema)) return {};
    let out: Schema = schema;
    if (typeof out.$ref === 'string') {
      const { $ref, ...rest } = out;
      if (depth > MAX_DEPTH * 2) return rest;
      out = merge(this.expand(resolve(this.root, $ref as string), depth + 1), rest);
    }
    if (Array.isArray(out.allOf)) {
      const { allOf, ...rest } = out;
      out = (allOf as Value[]).reduce<Schema>((acc, part) => merge(acc, this.expand(part, depth + 1)), rest);
    }
    const choices = (out.oneOf ?? out.anyOf) as Value[] | undefined;
    if (Array.isArray(choices)) {
      const { oneOf: _o, anyOf: _a, ...rest } = out;
      out = merge(rest, this.expand(this.random.pick(choices), depth + 1));
    }
    return out;
  }

  value(input: Value, name = 'valor', depth = 0): Value {
    const schema = this.expand(input, depth);
    if (Object.hasOwn(schema, 'const')) return schema.const;
    if (Array.isArray(schema.enum)) return this.random.pick(schema.enum);

    let type = Array.isArray(schema.type) ? this.random.pick((schema.type as string[]).filter((t) => t !== 'null')) : schema.type;
    type ??= isObject(schema.properties) ? 'object' : schema.items || schema.prefixItems ? 'array' : 'string';

    switch (type) {
      case 'object':
        return this.object(schema, depth);
      case 'array':
        return this.array(schema, name, depth);
      case 'integer':
      case 'number':
        return this.number(schema, type === 'integer', name);
      case 'boolean':
        return this.random.next() < 0.5;
      case 'null':
        return null;
      default:
        return this.string(schema, name);
    }
  }

  private object(schema: Schema, depth: number): Value {
    const properties = (isObject(schema.properties) ? schema.properties : {}) as Schema;
    const required = new Set((schema.required as string[] | undefined) ?? []);
    const out: ValueObject = {};
    for (const [key, child] of Object.entries(properties)) {
      if (required.has(key) || (depth < MAX_DEPTH && this.random.next() < 0.8)) out[key] = this.value(child, key, depth + 1);
    }
    for (const key of required) out[key] ??= this.value(schema.additionalProperties ?? {}, key, depth + 1);
    return out;
  }

  private array(schema: Schema, name: string, depth: number): Value {
    const tuple = (schema.prefixItems ?? (Array.isArray(schema.items) ? schema.items : undefined)) as Value[] | undefined;
    if (tuple) return tuple.map((item) => this.value(item, name, depth + 1));
    const min = Number(schema.minItems ?? (depth < MAX_DEPTH ? 1 : 0));
    const max = Number(schema.maxItems ?? Math.max(min, depth < MAX_DEPTH ? min + 2 : min));
    const length = this.random.int(min, max);
    const items: Value[] = [];
    for (let attempt = 0; items.length < length && attempt < length * 20; attempt++) {
      const item = this.value(schema.items ?? {}, name, depth + 1);
      if (!schema.uniqueItems || !items.some((i) => JSON.stringify(i) === JSON.stringify(item))) items.push(item);
    }
    return items;
  }

  private number(schema: Schema, integer: boolean, name: string): number {
    const step = schema.multipleOf === undefined ? (integer ? 1 : 0.01) : Number(schema.multipleOf);
    let min = schema.minimum === undefined ? (/(edad|age)/i.test(name) ? 18 : 0) : Number(schema.minimum);
    let max = schema.maximum === undefined ? min + 1000 : Number(schema.maximum);
    if (typeof schema.exclusiveMinimum === 'number') min = schema.exclusiveMinimum + step;
    if (typeof schema.exclusiveMaximum === 'number') max = schema.exclusiveMaximum - step;
    if (max < min) min = max - 1000 * step;
    const low = Math.ceil(min / step - 1e-9);
    const high = Math.floor(max / step + 1e-9);
    const decimals = (String(step).split('.')[1] ?? '').length;
    return Number((this.random.int(low, Math.max(low, high)) * step).toFixed(decimals));
  }

  private string(schema: Schema, name: string): string {
    const r = this.random;
    switch (schema.format) {
      case 'date':
        return fakeDate(r);
      case 'time':
        return `${fakeTime(r)}Z`;
      case 'date-time':
        return `${fakeDate(r)}T${fakeTime(r)}Z`;
      case 'email':
        return fakeEmail(r);
      case 'uri':
      case 'url':
        return `https://example.com/${fakeWord(r)}`;
      case 'hostname':
        return `${fakeWord(r)}.example.com`;
      case 'ipv4':
        return `10.${r.int(0, 255)}.${r.int(0, 255)}.${r.int(1, 254)}`;
      case 'uuid': {
        const hex = (n: number) => Array.from({ length: n }, () => r.int(0, 15).toString(16)).join('');
        return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
      }
    }
    if (typeof schema.pattern === 'string') {
      const sample = sampleRegex(schema.pattern, r);
      if (sample !== null) return sample;
    }
    let text = fakeText(name, r);
    const min = Number(schema.minLength ?? 0);
    const max = Number(schema.maxLength ?? Infinity);
    while (text.length < min) text += fakeWord(r);
    return text.slice(0, max);
  }
}

export function generateFromSchema(schema: Value, seed: number): Value {
  if (!isObject(schema)) throw new FormatError('El esquema debe ser un objeto JSON Schema');
  return new Generator(schema, new Random(seed)).value(schema);
}

const TYPE_NAMES: Record<string, string> = {
  string: 'un texto',
  number: 'un número',
  integer: 'un número entero',
  boolean: 'un booleano (true o false)',
  object: 'un objeto',
  array: 'una lista',
  null: 'null',
};

const show = (value: unknown) => (typeof value === 'string' ? `«${value}»` : JSON.stringify(value));

/** Mensaje en español para cada regla de JSON Schema que puede fallar. */
function describeError({ instancePath, keyword, params }: ErrorObject): string {
  const p = params as Record<string, unknown>;
  const reason = (): string => {
    switch (keyword) {
      case 'required':
        return `falta la propiedad obligatoria ${show(p.missingProperty)}`;
      case 'type':
        return `debe ser ${[p.type].flat().join(',').split(',').map((t) => TYPE_NAMES[t] ?? t).join(' o ')}`;
      case 'enum':
        return `debe ser uno de estos valores: ${(p.allowedValues as unknown[]).map(show).join(', ')}`;
      case 'const':
        return `debe ser exactamente ${show(p.allowedValue)}`;
      case 'format':
        return `no tiene el formato ${show(p.format)}`;
      case 'pattern':
        return `no cumple el patrón ${show(p.pattern)}`;
      case 'minimum':
      case 'maximum':
      case 'exclusiveMinimum':
      case 'exclusiveMaximum':
        return `debe ser ${String(p.comparison)} ${String(p.limit)}`;
      case 'multipleOf':
        return `debe ser múltiplo de ${String(p.multipleOf)}`;
      case 'minLength':
        return `es demasiado corto (mínimo de caracteres: ${String(p.limit)})`;
      case 'maxLength':
        return `es demasiado largo (máximo de caracteres: ${String(p.limit)})`;
      case 'minItems':
        return `tiene pocos elementos (mínimo: ${String(p.limit)})`;
      case 'maxItems':
      case 'items':
      case 'additionalItems':
      case 'unevaluatedItems':
        return `tiene demasiados elementos (máximo: ${String(p.limit ?? p.len)})`;
      case 'uniqueItems':
        return `tiene elementos repetidos (posiciones ${Number(p.j) + 1} y ${Number(p.i) + 1})`;
      case 'minProperties':
        return `tiene pocas propiedades (mínimo: ${String(p.limit)})`;
      case 'maxProperties':
        return `tiene demasiadas propiedades (máximo: ${String(p.limit)})`;
      case 'additionalProperties':
      case 'unevaluatedProperties':
        return `no se admite la propiedad ${show(p.additionalProperty ?? p.unevaluatedProperty)}`;
      case 'propertyNames':
        return `el nombre de propiedad ${show(p.propertyName)} no es válido`;
      case 'dependencies':
      case 'dependentRequired':
        return `si está ${show(p.property)}, falta también ${show(p.missingProperty)}`;
      case 'contains':
        return p.maxContains === undefined
          ? `no contiene suficientes elementos del tipo pedido (mínimo: ${String(p.minContains)})`
          : `debe contener entre ${String(p.minContains)} y ${String(p.maxContains)} elementos del tipo pedido`;
      case 'anyOf':
        return 'no cumple ninguna de las opciones permitidas';
      case 'oneOf':
        return 'debe cumplir exactamente una de las opciones permitidas';
      case 'not':
        return 'cumple una condición que está prohibida';
      case 'if':
        return `no cumple la condición ${show(p.failingKeyword)}`;
      case 'false schema':
        return 'no se admite ningún valor aquí';
      default:
        return `no cumple la regla ${show(keyword)}`;
    }
  };
  return `${instancePath || '(raíz)'}: ${reason()}`;
}

export function validateWithSchema(data: Value, schema: Value): Diagnostic[] {
  if (!isObject(schema)) throw new FormatError('El esquema debe ser un objeto JSON Schema');
  const dialect = String(schema.$schema ?? '');
  const Engine = dialect.includes('2020-12') ? Ajv2020 : dialect.includes('2019-09') ? Ajv2019 : Ajv;
  const ajv = new Engine({ allErrors: true, strict: false });
  addFormats(ajv);
  const validate = compile(ajv, schema);
  // Ajv no entiende bigint: se comparan como números.
  const plain = JSON.parse(JSON.stringify(data, (_, v: unknown) => (typeof v === 'bigint' ? Number(v) : v))) as unknown;
  if (validate(plain)) return [];
  return (validate.errors ?? []).slice(0, 50).map((e) => ({ severity: 'error' as const, message: describeError(e) }));
}

/** Compila el esquema; si no es válido, explica por qué en español. */
function compile(ajv: Ajv, schema: ValueObject) {
  try {
    if (ajv.validateSchema(schema)) return ajv.compile(schema);
  } catch (error) {
    const { message } = error as Error;
    const reference = /can't resolve reference (\S+)/.exec(message);
    if (reference) throw new FormatError(`Esquema no válido: no se encuentra la referencia ${reference[1]}`);
    const dialect = /no schema with key or ref "([^"]+)"/.exec(message);
    if (dialect) throw new FormatError(`Esquema no válido: versión de JSON Schema no admitida (${dialect[1]})`);
    throw new FormatError(`Esquema no válido: no se puede interpretar (${message})`);
  }
  const reasons = [...new Set((ajv.errors ?? []).map(describeError))].slice(0, 3);
  throw new FormatError(`Esquema no válido: ${reasons.join('; ')}`);
}

/** Esquema aproximado a partir de unos datos de ejemplo. */
export function inferSchema(value: Value): ValueObject {
  return { $schema: 'http://json-schema.org/draft-07/schema#', ...describe(value) };
}

function describe(value: Value): ValueObject {
  if (value === null) return { type: 'null' };
  if (typeof value === 'bigint') return { type: 'integer' };
  if (typeof value === 'number') return { type: Number.isInteger(value) ? 'integer' : 'number' };
  if (typeof value === 'boolean') return { type: 'boolean' };
  if (typeof value === 'string') {
    const format = /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? 'date'
      : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(value)
        ? 'date-time'
        : /^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(value)
          ? 'email'
          : undefined;
    return { type: 'string', ...(format ? { format } : {}) };
  }
  if (Array.isArray(value)) {
    return value.length ? { type: 'array', items: value.map(describe).reduce(combine) } : { type: 'array' };
  }
  return {
    type: 'object',
    properties: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, describe(v)])),
    required: Object.keys(value),
  };
}

/** Une los esquemas de varios elementos de una lista. */
function combine(a: ValueObject, b: ValueObject): ValueObject {
  if (JSON.stringify(a) === JSON.stringify(b)) return a;
  if (a.type === 'object' && b.type === 'object') {
    const pa = a.properties as ValueObject;
    const pb = b.properties as ValueObject;
    const keys = [...new Set([...Object.keys(pa), ...Object.keys(pb)])];
    return {
      type: 'object',
      properties: Object.fromEntries(
        keys.map((k) => [k, pa[k] && pb[k] ? combine(pa[k] as ValueObject, pb[k] as ValueObject) : (pa[k] ?? pb[k])]),
      ),
      required: (a.required as string[]).filter((k) => (b.required as string[]).includes(k)),
    };
  }
  if (a.type === 'array' && b.type === 'array') {
    const items = a.items && b.items ? combine(a.items as ValueObject, b.items as ValueObject) : (a.items ?? b.items);
    return { type: 'array', ...(items ? { items } : {}) };
  }
  const types = [...new Set([a.type, b.type].flat() as string[])];
  if (types.every((t) => t === 'integer' || t === 'number')) return { type: 'number' };
  if (types.length === 1) return { type: types[0] };
  return { type: types };
}
