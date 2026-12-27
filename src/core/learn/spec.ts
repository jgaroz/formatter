import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { findFormat } from '../formats';
import { FormatError, isObject, type Value } from '../model';
import { isFieldType, parsePattern } from './pattern';

export type InputType = 'lines' | 'blocks' | 'document' | 'keyvalue' | 'data';

export interface InputSpec {
  type: InputType;
  /** Formato integrado cuando `type` es `data`. */
  format?: string;
  /** Patrón `{campo:tipo}` para `lines`, `blocks` y `document`. */
  pattern?: string;
  /** Separador clave/valor para `keyvalue`. */
  separator?: string;
  /** Las líneas que empiezan así se ignoran. */
  comment?: string;
  /** Líneas de cabecera a saltar. */
  skip?: number;
  /** Campos obligatorios y su tipo para `data` y `keyvalue`. */
  fields?: Record<string, string>;
}

export interface DataOutput {
  type: 'data';
  format: string;
  indent?: 0 | 2 | 4 | 'tab' | 'spaced';
  sortKeys?: boolean;
  delimiter?: string;
  /** Estructura de salida con `{campo}`, `$each`, `$records` o `$source`. */
  shape?: Value;
}

export interface TemplateOutput {
  type: 'template';
  header?: string;
  row: string;
  separator?: string;
  footer?: string;
  escape?: 'json' | 'xml' | 'none';
}

export interface AiOutput {
  type: 'ai';
  instructions: string;
}

export type OutputSpec = DataOutput | TemplateOutput | AiOutput;

export interface FormatSpec {
  name: string;
  description?: string;
  input: InputSpec;
  output: OutputSpec;
}

const INPUT_TYPES: InputType[] = ['lines', 'blocks', 'document', 'keyvalue', 'data'];

function fail(message: string): never {
  throw new FormatError(`Especificación no válida: ${message}`);
}

/** Comprueba una especificación escrita a mano, importada o propuesta por la IA. */
export function validateSpec(raw: unknown): FormatSpec {
  if (!isObject(raw)) fail('debe ser un objeto con name, input y output');
  const { name, description, input, output } = raw as Record<string, unknown>;
  if (typeof name !== 'string' || name.trim() === '') fail('falta `name`');
  if (!isObject(input)) fail('falta `input`');
  if (!isObject(output)) fail('falta `output`');

  const inputSpec = input as unknown as InputSpec;
  if (!INPUT_TYPES.includes(inputSpec.type)) fail(`input.type debe ser uno de ${INPUT_TYPES.join(', ')}`);
  if (inputSpec.type === 'data') {
    if (!inputSpec.format || !findFormat(inputSpec.format)) fail('input.format debe ser un formato conocido (json, xml, yaml, csv...)');
  } else if (inputSpec.type !== 'keyvalue') {
    if (typeof inputSpec.pattern !== 'string' || inputSpec.pattern === '') fail('falta input.pattern');
    parsePattern(inputSpec.pattern);
  }
  for (const [field, type] of Object.entries(inputSpec.fields ?? {})) {
    if (!isFieldType(String(type))) fail(`tipo desconocido en el campo ${field}: ${String(type)}`);
  }

  const out = output as unknown as OutputSpec;
  if (out.type === 'data') {
    if (!findFormat(out.format)) fail('output.format debe ser un formato conocido');
  } else if (out.type === 'template') {
    for (const key of ['row', 'header', 'separator', 'footer'] as const) {
      const part = out[key];
      if (part !== undefined && typeof part !== 'string') fail(`output.${key} debe ser texto`);
    }
    if (typeof out.row !== 'string') fail('falta output.row');
  } else if (out.type === 'ai') {
    if (typeof out.instructions !== 'string') fail('falta output.instructions');
  } else {
    fail('output.type debe ser data, template o ai');
  }

  return {
    name: (name as string).trim(),
    ...(typeof description === 'string' && description ? { description } : {}),
    input: inputSpec,
    output: out,
  };
}

export function specToYaml(spec: FormatSpec): string {
  return stringifyYaml(spec, { lineWidth: 0 });
}

export function specFromYaml(text: string): FormatSpec {
  let raw: unknown;
  try {
    raw = parseYaml(text);
  } catch (error) {
    throw new FormatError(`YAML no válido: ${(error as Error).message.split('\n')[0]}`);
  }
  return validateSpec(raw);
}
