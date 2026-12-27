/** Generador pseudoaleatorio con semilla: los mismos parámetros producen el mismo fichero. */
export class Random {
  private state: number;
  constructor(seed = 1) {
    this.state = seed >>> 0;
  }
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }
  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }
}

const NAMES = ['Ana', 'Luis', 'Eva', 'Marcos', 'Lucía', 'Pablo', 'Nora', 'Hugo', 'Irene', 'Diego'];
const SURNAMES = ['García', 'López', 'Pérez', 'Sanz', 'Ruiz', 'Gómez', 'Vidal', 'Castro', 'Molina', 'Ortega'];
const CITIES = ['Madrid', 'Sevilla', 'Valencia', 'Bilbao', 'Zaragoza', 'Málaga', 'Vigo', 'Granada'];
const WORDS = ['alfa', 'brisa', 'cobre', 'delta', 'enebro', 'faro', 'grano', 'huerto', 'iris', 'junco', 'lago', 'marea'];
const LEVELS = ['DEBUG', 'INFO', 'WARN', 'ERROR'];

const pad = (n: number, width = 2) => String(n).padStart(width, '0');
const ascii = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export const fakeDate = (r: Random) => `${r.int(2023, 2026)}-${pad(r.int(1, 12))}-${pad(r.int(1, 28))}`;
export const fakeTime = (r: Random) => `${pad(r.int(0, 23))}:${pad(r.int(0, 59))}:${pad(r.int(0, 59))}`;
export const fakeEmail = (r: Random) => `${ascii(r.pick(NAMES))}.${ascii(r.pick(SURNAMES))}@example.com`;
export const fakeWord = (r: Random) => r.pick(WORDS);

/** Texto verosímil según el nombre del campo. */
export function fakeText(name: string, r: Random): string {
  const key = ascii(name);
  if (/(nivel|level|severity)/.test(key)) return r.pick(LEVELS);
  if (/(apellido|surname|last)/.test(key)) return r.pick(SURNAMES);
  if (/(nombre.?completo|full.?name|cliente|persona|autor)/.test(key)) return `${r.pick(NAMES)} ${r.pick(SURNAMES)}`;
  if (/(nombre|name|user|usuario|first)/.test(key)) return r.pick(NAMES);
  if (/(ciudad|city|poblacion|localidad)/.test(key)) return r.pick(CITIES);
  if (/(email|correo|mail)/.test(key)) return fakeEmail(r);
  if (/(telefono|phone|movil)/.test(key)) return `6${r.int(10_000_000, 99_999_999)}`;
  if (/(mensaje|message|descripcion|description|texto|comentario|detalle)/.test(key)) {
    return Array.from({ length: r.int(2, 6) }, () => fakeWord(r)).join(' ');
  }
  return fakeWord(r);
}

export function fakeByType(type: string, name: string, r: Random): string {
  const options = /^enum\((.*)\)$/.exec(type);
  if (options) return r.pick(options[1].split('|').map((v) => v.trim()));
  switch (type) {
    case 'int':
      return String(/(edad|age)/i.test(name) ? r.int(18, 80) : r.int(1, 1000));
    case 'number':
      return `${r.int(1, 999)}.${pad(r.int(1, 99))}`;
    case 'date':
      return fakeDate(r);
    case 'time':
      return fakeTime(r);
    case 'datetime':
      return `${fakeDate(r)}T${fakeTime(r)}Z`;
    case 'email':
      return fakeEmail(r);
    case 'url':
      return `https://example.com/${fakeWord(r)}/${r.int(1, 999)}`;
    case 'ip':
      return `192.168.${r.int(0, 255)}.${r.int(1, 254)}`;
    case 'bool':
      return r.pick(['true', 'false']);
    case 'word':
      return fakeText(name, r).replace(/\s+/g, '_');
    default:
      return fakeText(name, r);
  }
}
