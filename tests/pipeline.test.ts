import { describe, expect, it } from 'vitest';
import { applySpec } from '../src/core/learn/apply';
import { runTest } from '../src/core/learn/tests';
import { detectSource, matchingLearned, outputFormatOf, runPipeline, type LearnedFormat } from '../src/core/pipeline';
import { exportFormats, loadLibrary, parseImport, storeLibrary, toSavedFormat } from '../src/storage/library';
import { SAMPLES } from '../src/storage/samples';

const [log, sql, agenda] = SAMPLES.map((s, i) => ({ id: `f${i}`, spec: s.spec }));
const formats: LearnedFormat[] = [log, sql, agenda, { id: 'ai', spec: { ...log.spec, output: { type: 'ai', instructions: 'x' } } }];
const run = (input: string, from: string, to: string) => runPipeline(input, from, to, { indent: 2 }, formats);
const line = '2026-01-01 10:00:00 INFO web: hola';

describe('formatos de ejemplo', () => {
  it.each(SAMPLES)('«$spec.name» reproduce sus ejemplos y sus casos hacen lo que dicen', ({ spec, examples, tests }) => {
    for (const example of examples) expect(applySpec(spec, example.input)).toMatchObject({ ok: true, output: example.output });
    for (const test of tests) expect(runTest(spec, test).passed).toBe(!test.name.includes('debe fallar'));
  });
});

describe('editor: formatear, convertir y aplicar formatos aprendidos', () => {
  it('embellece y convierte detectando el origen', async () => {
    expect(await run('{"a":1}', 'auto', 'same')).toMatchObject({ output: '{\n  "a": 1\n}', from: 'json', outputFormat: 'json' });
    expect((await run('{"a":1}', 'auto', 'yaml')).output).toBe('a: 1');
    expect((await run('', 'auto', 'yaml')).output).toBe('');
    expect((await run('{', 'json', 'yaml')).diagnostics[0].line).toBe(1);
  });

  it('aplica un formato aprendido', async () => {
    expect((await run(line, 'learned:f0', 'learned:f0')).output).toContain('"momento": "2026-01-01T10:00:00"');
    expect((await run(line, 'auto', 'learned:f0')).output).toContain('"modulo": "web"');
    expect((await run('id,nombre,email\n1,A,a@b.co', 'auto', 'learned:f1')).output).toContain('INSERT INTO clientes');
  });

  it('convierte desde un formato aprendido a uno clásico y a su sintaxis', async () => {
    expect((await run(line, 'learned:f0', 'csv')).output).toBe('fecha,hora,nivel,modulo,mensaje\n2026-01-01,10:00:00,INFO,web,hola');
    expect((await run(line, 'learned:f0', 'same')).output).toBe(line);
    const csv = 'fecha,hora,nivel,modulo,mensaje\n2026-01-01,10:00:00,INFO,web,hola';
    expect((await run(csv, 'csv', 'syntax:f0')).output).toBe(line);
    expect((await run('basura', 'learned:f0', 'csv')).diagnostics.length).toBeGreaterThan(0);
    expect((await run(line, 'learned:f0', 'syntax:f2')).output).toContain('modulo: web');
  });

  it('encadena dos formatos aprendidos', async () => {
    const result = await run('Nombre: Ana\nTeléfono: 1', 'learned:f2', 'learned:f0');
    expect(result.diagnostics[0].message).toContain('Faltan campos');
  });

  it('convierte datos clásicos a la salida de un formato aprendido', async () => {
    const json = '[{"Nombre":"Ana","Teléfono":"600"}]';
    expect((await run(json, 'json', 'learned:f2')).output).toContain('<contacto telefono="600">Ana</contacto>');
  });

  it('indica cuándo hace falta IA y si un formato desaparece', async () => {
    expect((await run(line, 'auto', 'learned:ai')).needsAi?.id).toBe('ai');
    expect((await run(line, 'auto', 'learned:nope')).diagnostics[0].message).toContain('ya no existe');
  });

  it('sugiere formatos que encajan y detecta por extensión', () => {
    expect(matchingLearned(line, formats).map((f) => f.id)).toContain('f0');
    expect(matchingLearned('', formats)).toEqual([]);
    expect(detectSource('a: 1', 'x.yaml')).toBe('yaml');
    expect(outputFormatOf(agenda.spec)).toBe('xml');
    expect(outputFormatOf(sql.spec)).toBe('text');
    expect(outputFormatOf(log.spec)).toBe('json');
  });
});

describe('biblioteca', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  };
  const saved = SAMPLES.map((s, i) => ({ ...s, id: `i${i}`, updatedAt: 1 }));

  it('guarda, carga, exporta e importa', () => {
    const storage = memory();
    storeLibrary(saved, storage);
    expect(loadLibrary(storage)).toEqual(saved);
    expect(parseImport(exportFormats(saved))).toEqual(saved);
    expect(parseImport(JSON.stringify(saved[0]))).toHaveLength(1);
  });

  it('descarta datos corruptos sin romperse', () => {
    expect(loadLibrary({ getItem: () => '{' })).toEqual([]);
    expect(loadLibrary({ getItem: () => JSON.stringify([{ spec: 1 }, saved[0]]) })).toHaveLength(1);
    expect(loadLibrary({ getItem: () => null })).toEqual([]);
    expect(() => parseImport('{"spec":{}}')).toThrow(/Especificación/);
    expect(() => toSavedFormat(1)).toThrow();
    expect(toSavedFormat({ spec: saved[0].spec, tests: [{}] }).tests[0].name).toBe('Caso');
  });
});
