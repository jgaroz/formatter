import { findRecords } from '../formats/tabular';
import { isObject, scalarToString, type Value, type ValueObject } from '../model';
import type { Strings } from './align';

/** Valores accesibles por ruta (`a.b`, `tags.0`) de un registro. */
export type Rec = Map<string, Value>;

export function recordOf(value: Value): Rec {
  const rec: Rec = new Map();
  const walk = (v: Value, path: string) => {
    if (path) rec.set(path, v);
    if (isObject(v)) for (const [k, child] of Object.entries(v)) walk(child, path ? `${path}.${k}` : k);
    else if (Array.isArray(v)) v.forEach((child, i) => walk(child, path ? `${path}.${i}` : String(i)));
    else if (!path) rec.set('valor', v);
  };
  walk(value, '');
  return rec;
}

/** Solo las hojas, en texto. Incluye `_n` (número de registro). */
export function stringsOf(rec: Rec, index: number): Strings {
  const out: Strings = {};
  for (const [path, value] of rec) {
    if (value === null || typeof value !== 'object') out[path] = scalarToString(value);
  }
  out._n = String(index + 1);
  return out;
}

export interface Parsed {
  /** Documento completo. */
  source: Value;
  records: Rec[];
  /** `true` si la fuente es una lista de registros. */
  isList: boolean;
}

export function parsedFromData(source: Value): Parsed {
  const list = findRecords(source);
  const isList = list !== source ? !(list.length === 1 && list[0] === source) : true;
  return { source, records: list.map(recordOf), isList };
}

/** Convierte `{'a.b': 1}` en `{a: {b: 1}}`. */
export function unflatten(entries: Iterable<[string, Value]>): ValueObject {
  const out: ValueObject = {};
  for (const [path, value] of entries) {
    const keys = path.split('.');
    if (keys.some((k) => k === '__proto__')) continue;
    let target = out;
    for (const key of keys.slice(0, -1)) {
      if (!Object.hasOwn(target, key) || !isObject(target[key])) target[key] = {};
      target = target[key] as ValueObject;
    }
    target[keys[keys.length - 1]] = value;
  }
  return out;
}
