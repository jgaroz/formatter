/** Casos de prueba de un formato aprendido. */
import type { Diagnostic } from '../model';
import { applySpec } from './apply';
import { normalizeText } from './infer';
import type { FormatSpec } from './spec';

export interface TestCase {
  id: string;
  name: string;
  input: string;
  /** Si se omite, basta con que la entrada sea válida para el formato. */
  expected?: string;
}

export interface TestResult {
  passed: boolean;
  output: string;
  diagnostics: Diagnostic[];
}

export function runTest(spec: FormatSpec, test: TestCase): TestResult {
  const result = applySpec(spec, test.input);
  const expected = test.expected === undefined ? '' : normalizeText(test.expected);
  const passed = result.ok && (expected === '' || normalizeText(result.output) === expected);
  return { passed, output: result.output, diagnostics: result.diagnostics };
}
