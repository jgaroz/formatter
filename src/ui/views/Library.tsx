import { useEffect, useState } from 'react';
import { formatWithAi, describeAiError } from '../../ai/claude';
import { applySpec } from '../../core/learn/apply';
import { runTest, type TestCase, type TestResult } from '../../core/learn/tests';
import { LEARNED } from '../../core/pipeline';
import { openFile, saveFile, withExtension } from '../../files/fileAccess';
import { exportFormats, newId, parseImport, type SavedFormat } from '../../storage/library';
import { SAMPLES } from '../../storage/samples';
import { Button, Diagnostics, Diff, Pane } from '../components';
import { errorMessage, useApp } from '../context';

const describeInput = (f: SavedFormat) => (f.spec.input.type === 'data' ? f.spec.input.format!.toUpperCase() : f.spec.input.type);
const describeOutput = (f: SavedFormat) =>
  f.spec.output.type === 'data' ? f.spec.output.format.toUpperCase() : f.spec.output.type === 'ai' ? 'IA' : 'plantilla';

const slug = (name: string) => name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'formato';

function Tests({ format }: { format: SavedFormat }) {
  const { saveFormat, settings, go } = useApp();
  const [results, setResults] = useState<Record<string, TestResult>>({});

  const update = (tests: TestCase[]) => saveFormat({ ...format, tests, updatedAt: Date.now() });
  const patch = (id: string, change: Partial<TestCase>) => {
    update(format.tests.map((t) => (t.id === id ? { ...t, ...change } : t)));
    setResults(({ [id]: _, ...rest }) => rest);
  };

  const run = async (test: TestCase): Promise<TestResult> => {
    const { output } = format.spec;
    if (output.type !== 'ai') return runTest(format.spec, test);
    try {
      const produced = await formatWithAi(settings, output.instructions, format.examples, test.input);
      const passed = !test.expected?.trim() || produced.trim() === test.expected.trim();
      return { passed, output: produced, diagnostics: [] };
    } catch (error) {
      return { passed: false, output: '', diagnostics: [{ severity: 'error', message: await describeAiError(error) }] };
    }
  };

  const runAll = async (list: TestCase[]) => {
    for (const test of list) {
      const result = await run(test);
      setResults((r) => ({ ...r, [test.id]: result }));
    }
  };

  const done = format.tests.filter((t) => results[t.id]);
  const passed = done.filter((t) => results[t.id].passed).length;

  return (
    <div>
      <div className="card-head">
        <h3 className="step">Casos de prueba</h3>
        {done.length > 0 && (
          <span className={`badge ${passed === done.length ? 'good' : 'bad'}`}>
            {passed}/{done.length} superados
          </span>
        )}
        <Button icon="plus" onClick={() => update([...format.tests, { id: newId(), name: `Caso ${format.tests.length + 1}`, input: '' }])}>
          Añadir caso
        </Button>
        <Button variant="primary" icon="play" onClick={() => void runAll(format.tests)} disabled={!format.tests.length}>
          Ejecutar todos
        </Button>
      </div>
      {format.tests.length === 0 && <p className="hint">Añade entradas nuevas para comprobar que el formato las acepta y produce lo que esperas.</p>}
      {format.tests.map((test) => {
        const result = results[test.id];
        return (
          <div className="card" key={test.id}>
            <div className="card-head">
              <input className="title-input" aria-label="Nombre del caso" value={test.name} onChange={(e) => patch(test.id, { name: e.target.value })} />
              {result && <span className={`badge ${result.passed ? 'good' : 'bad'}`}>{result.passed ? 'Superado' : 'Falla'}</span>}
              <Button variant="ghost" icon="play" title={`Ejecutar ${test.name}`} onClick={() => void runAll([test])} />
              <Button variant="ghost" icon="trash" title={`Borrar ${test.name}`} onClick={() => update(format.tests.filter((t) => t.id !== test.id))} />
            </div>
            <div className="split">
              <Pane compact title="Entrada del caso" value={test.input} onChange={(input) => patch(test.id, { input })} onOpen={(f) => patch(test.id, { input: f.text })} />
              <Pane
                compact
                title="Salida esperada"
                value={test.expected ?? ''}
                onChange={(expected) => patch(test.id, { expected: expected === '' ? undefined : expected })}
                onOpen={(f) => patch(test.id, { expected: f.text })}
                placeholder="Opcional: si se deja vacía, solo se valida la entrada"
              />
            </div>
            {result && (
              <>
                <Diagnostics items={result.diagnostics} />
                {!result.passed && test.expected !== undefined && result.output && <Diff expected={test.expected} got={result.output} />}
                <details>
                  <summary>Salida obtenida</summary>
                  <pre className="output">{result.output || '(vacía)'}</pre>
                </details>
                <div className="row">
                  {!result.passed && test.expected !== undefined && (
                    <Button
                      icon="learn"
                      onClick={() =>
                        go({
                          view: 'learn',
                          format: { ...format, examples: [...format.examples, { input: test.input, output: test.expected! }] },
                          relearn: true,
                        })
                      }
                    >
                      Añadir como ejemplo y reaprender
                    </Button>
                  )}
                  {result.output && test.expected === undefined && (
                    <Button onClick={() => patch(test.id, { expected: result.output })}>Fijar como salida esperada</Button>
                  )}
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Try({ format }: { format: SavedFormat }) {
  const [text, setText] = useState(format.examples[0]?.input ?? '');
  const result = text.trim() && format.spec.output.type !== 'ai' ? applySpec(format.spec, text) : null;
  return (
    <>
      <div className="split">
        <Pane compact title="Probar entrada" value={text} onChange={setText} onOpen={(f) => setText(f.text)} diagnostics={result?.diagnostics} />
        <Pane compact title="Probar salida" value={result?.output ?? ''} />
      </div>
      {result && <Diagnostics items={result.diagnostics} />}
    </>
  );
}

export function Library() {
  const { formats, saveFormat, removeFormat, notify, go, intent } = useApp();
  const [selected, setSelected] = useState('');
  const [confirming, setConfirming] = useState('');
  const current = formats.find((f) => f.id === selected) ?? formats[0];

  useEffect(() => {
    if (intent?.view === 'library' && intent.formatId) setSelected(intent.formatId);
  }, [intent]);

  const attempt = async (action: () => Promise<void>) => {
    try {
      await action();
    } catch (error) {
      notify(errorMessage(error), 'error');
    }
  };

  const uniqueName = (name: string, taken: SavedFormat[]) => {
    let candidate = name;
    for (let n = 2; taken.some((f) => f.spec.name === candidate); n++) candidate = `${name} (${n})`;
    return candidate;
  };

  const add = (incoming: SavedFormat[]) => {
    const all = [...formats];
    for (const item of incoming) {
      const format = { ...item, id: newId(), spec: { ...item.spec, name: uniqueName(item.spec.name, all) } };
      all.push(format);
      saveFormat(format);
      setSelected(format.id);
    }
  };

  const importFile = () =>
    attempt(async () => {
      const file = await openFile();
      if (!file) return;
      const incoming = parseImport(file.text);
      add(incoming);
      notify(`${incoming.length} formato(s) importado(s)`);
    });

  const exportList = (list: SavedFormat[], name: string) =>
    attempt(async () => {
      const saved = await saveFile(exportFormats(list), withExtension(name, 'json'), 'application/json');
      if (saved) notify(`Exportado: ${saved.name}`);
    });

  return (
    <div className="view scroll">
      <header className="view-head">
        <div>
          <h2>Mis formatos</h2>
          <p>Los formatos que has enseñado. Se guardan en este navegador; expórtalos para compartirlos o hacer copia.</p>
        </div>
        <div className="toolbar">
          <Button icon="upload" onClick={() => void importFile()}>
            Importar
          </Button>
          <Button icon="download" onClick={() => void exportList(formats, 'mis-formatos')} disabled={!formats.length}>
            Exportar todo
          </Button>
          <Button variant="primary" icon="plus" onClick={() => go({ view: 'learn' })}>
            Nuevo formato
          </Button>
        </div>
      </header>

      {formats.length === 0 ? (
        <div className="empty">
          <p>Todavía no has enseñado ningún formato.</p>
          <Button
            icon="library"
            onClick={() => {
              add(SAMPLES.map((s) => ({ ...s, id: '', updatedAt: Date.now() })));
              notify('Ejemplos añadidos');
            }}
          >
            Cargar formatos de ejemplo
          </Button>
        </div>
      ) : (
        <>
          <div className="cards">
            {formats.map((f) => (
              <button key={f.id} type="button" className={`format-card ${f.id === current?.id ? 'active' : ''}`} onClick={() => setSelected(f.id)}>
                <strong>{f.spec.name}</strong>
                <span>{f.spec.description ?? 'Sin descripción'}</span>
                <small>
                  {describeInput(f)} → {describeOutput(f)} · {f.tests.length} caso(s)
                </small>
              </button>
            ))}
          </div>
          {current && (
            <div key={current.id}>
              <div className="card-head">
                <h2>{current.spec.name}</h2>
                <Button variant="primary" icon="play" onClick={() => go({ view: 'editor', source: LEARNED + current.id, target: LEARNED + current.id })}>
                  Usar en el editor
                </Button>
                <Button icon="edit" onClick={() => go({ view: 'learn', format: current })}>
                  Editar
                </Button>
                <Button icon="copy" onClick={() => add([current])}>
                  Duplicar
                </Button>
                <Button icon="download" onClick={() => void exportList([current], slug(current.spec.name))}>
                  Exportar
                </Button>
                {confirming === current.id ? (
                  <Button
                    variant="danger"
                    icon="trash"
                    onClick={() => {
                      removeFormat(current.id);
                      setConfirming('');
                      notify('Formato eliminado');
                    }}
                  >
                    Confirmar borrado
                  </Button>
                ) : (
                  <Button variant="ghost" icon="trash" title="Eliminar formato" onClick={() => setConfirming(current.id)} />
                )}
              </div>
              <Try format={current} />
              <Tests format={current} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
