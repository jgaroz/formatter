import type { Value } from '../model';

export type Indent = 0 | 2 | 4 | 'tab' | 'spaced';

export interface SerializeOptions {
  indent?: Indent;
  sortKeys?: boolean;
  /** Delimitador para CSV. */
  delimiter?: string;
}

export interface FormatDef {
  id: string;
  name: string;
  extensions: string[];
  mime: string;
  parse(text: string): Value;
  serialize(value: Value, options?: SerializeOptions): string;
  /** Embellece conservando lo máximo posible del original (comentarios, literales). */
  format(text: string, options?: SerializeOptions): string | Promise<string>;
  minify?(text: string): string;
}
