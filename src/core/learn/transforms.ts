/** Transformaciones de un valor. Devuelven `undefined` si no son aplicables. */
export type Transform = (value: string) => string | undefined;

const isoDate = /^(\d{4})-(\d{2})-(\d{2})/;
const dmyDate = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

function dateParts(value: string): [year: string, month: string, day: string] | undefined {
  const iso = isoDate.exec(value);
  if (iso) return [iso[1], iso[2], iso[3]];
  const dmy = dmyDate.exec(value);
  if (dmy) return [dmy[3], dmy[2].padStart(2, '0'), dmy[1].padStart(2, '0')];
  return undefined;
}

const fromParts = (pick: (p: [string, string, string]) => string): Transform => (value) => {
  const parts = dateParts(value);
  return parts && pick(parts);
};

export const TRANSFORMS: Record<string, Transform> = {
  upper: (v) => v.toLocaleUpperCase('es'),
  lower: (v) => v.toLocaleLowerCase('es'),
  capitalize: (v) => v.charAt(0).toLocaleUpperCase('es') + v.slice(1).toLocaleLowerCase('es'),
  title: (v) => v.replace(/\p{L}+/gu, (w) => w.charAt(0).toLocaleUpperCase('es') + w.slice(1).toLocaleLowerCase('es')),
  trim: (v) => v.trim(),
  dmy: fromParts(([y, m, d]) => `${d}/${m}/${y}`),
  iso: fromParts(([y, m, d]) => `${y}-${m}-${d}`),
  year: fromParts(([y]) => y),
  month: fromParts(([, m]) => m),
  day: fromParts(([, , d]) => d),
  first: (v) => (/\s/.test(v) ? v.split(/\s+/)[0] : undefined),
  rest: (v) => (/\s/.test(v) ? v.replace(/^\S+\s+/, '') : undefined),
  user: (v) => (v.includes('@') ? v.slice(0, v.indexOf('@')) : undefined),
  domain: (v) => (v.includes('@') ? v.slice(v.indexOf('@') + 1) : undefined),
  fixed2: (v) => (/^-?\d+(\.\d+)?$/.test(v) ? Number(v).toFixed(2) : undefined),
  comma: (v) => (/^-?\d+\.\d+$/.test(v) ? v.replace('.', ',') : undefined),
  dot: (v) => (/^-?\d+,\d+$/.test(v) ? v.replace(',', '.') : undefined),
};

export function applyTransform(value: string, name?: string): string {
  if (!name) return value;
  const transform = Object.hasOwn(TRANSFORMS, name) ? TRANSFORMS[name] : undefined;
  return transform?.(value) ?? value;
}
