import { useEffect, useMemo, useState } from 'react';
import { describeAiError, formatWithAi, proposeSpec } from '../../ai/claude';
import { applySpec } from '../../core/learn/apply';
import { inferFormat, verifyExample, type Example } from '../../core/learn/infer';
import { specFromYaml, specToYaml, type FormatSpec } from '../../core/learn/spec';
import { detectFormat } from '../../core/formats/detect';
import { outputFormatOf } from '../../core/pipeline';
import { newId, type SavedFormat } from '../../storage/library';
import { CodeEditor } from '../CodeEditor';
import { Button, Diagnostics, Diff, Pane } from '../components';
import { errorMessage, useApp } from '../context';

const TEMPLATE = `name: Mi formato
description: Describe qué hace
input:
  type: lines            # lines | blocks | document | keyvalue | data
  pattern: "{fecha:date};{producto};{unidades:int}"
output:
  type: data             # data | template | ai
  format: json
  shape:
    $each:
      producto: "{producto|capitalize}"
      unidades: "{unidades}"
      fecha: "{fecha|dmy}"
`;

const EMPTY_EXAMPLE: Example = { input: '', output: '' };

const STATUS_LABEL = { exact: 'Coincide', semantic: 'Mismos datos, distinto estilo', fail: 'No coincide' };
const STATUS_CLASS = { exact: 'good', semantic: 'warn', fail: 'bad' };

export function Learn() {
  const { formats, settings, saveFormat, notify, go, intent } = useApp();
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [examples, setExamples] = useState<Example[]>([EMPTY_EXAMPLE]);
  const [tests, setTests] = useState<SavedFormat['tests']>([]);
  const [yaml, setYaml] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  const [trial, setTrial] = useState('');
  const [aiOutput, setAiOutput] = useState('');
  const [busy, setBusy] = useState(false);

  const learn = (from: Example[], title: string, text = description) => {
    const inference = inferFormat(title.trim() || 'Sin nombre', from);
    setNotes(inference.notes);
    if (inference.spec) {
      setYaml(specToYaml({ ...inference.spec, ...(text ? { description: text } : {}) }));
      notify('Reglas deducidas');
    } else {
      setYaml('');
      notify('No se han podido deducir las reglas', 'error');
    }
  };

  useEffect(() => {
    if (intent?.view !== 'learn') return;
    const format = intent.format;
    setId(format?.id ?? '');
    setName(format?.spec.name ?? '');
    setDescription(format?.spec.description ?? '');
    setExamples(format?.examples.length ? format.examples : [EMPTY_EXAMPLE]);
    setTests(format?.tests ?? []);
    setNotes([]);
    setTrial('');
    setAiOutput('');
    if (format && intent.relearn) {
      setYaml('');
      learn(format.examples, format.spec.name, format.spec.description ?? '');
    } else {
      setYaml(format ? specToYaml(format.spec) : '');
    }
  }, [intent]);

  const parsed = useMemo((): { spec?: FormatSpec; error?: string } => {
    if (!yaml.trim()) return {};
    try {
      const spec = specFromYaml(yaml);
      return { spec: { ...spec, name: name.trim() || spec.name, ...(description ? { description } : {}) } };
    } catch (error) {
      return { error: errorMessage(error) };
    }
  }, [yaml, name, description]);
  const { spec } = parsed;

  const filled = examples.filter((e) => e.input.trim() !== '');
  const checks = useMemo(() => {
    if (!spec || spec.output.type === 'ai') return [];
    return examples.map((e) => (e.input.trim() && e.output.trim() ? verifyExample(spec, e) : null));
  }, [spec, examples]);

  const trialResult = useMemo(() => (spec && trial.trim() ? applySpec(spec, trial) : null), [spec, trial]);

  const setExample = (index: number, patch: Partial<Example>) =>
    setExamples((list) => list.map((e, i) => (i === index ? { ...e, ...patch } : e)));

  const propose = async () => {
    setBusy(true);
    try {
      const result = await proposeSpec(settings, { name: name.trim() || 'Sin nombre', description, examples: filled });
      if (result.spec) {
        setYaml(specToYaml(result.spec));
        setNotes([result.explanation || 'Propuesta verificada con tus ejemplos.']);
      } else {
        setNotes(['La IA no ha encontrado reglas que reproduzcan los ejemplos.', ...result.notes]);
      }
    } catch (error) {
      notify(await describeAiError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!spec) return;
    if (!name.trim() && spec.name === 'Sin nombre') {
      notify('Ponle un nombre al formato antes de guardarlo', 'error');
      return;
    }
    const clash = formats.find((f) => f.id !== id && f.spec.name.toLowerCase() === spec.name.toLowerCase());
    if (clash) {
      notify(`Ya existe un formato llamado «${spec.name}»`, 'error');
      return;
    }
    const saved: SavedFormat = {
      id: id || newId(),
      spec,
      examples: examples.filter((e) => e.input.trim() || e.output.trim()),
      tests,
      updatedAt: Date.now(),
    };
    saveFormat(saved);
    setId(saved.id);
    setName(spec.name);
    notify(`Formato «${spec.name}» guardado`);
    go({ view: 'library', formatId: saved.id });
  };

  return (
    <div className="view scroll">
      <header className="view-head">
        <div>
          <h2>{id ? 'Editar formato' : 'Enseñar un formato nuevo'}</h2>
          <p>Da un ejemplo de entrada y de salida; Formatter deduce las reglas y las comprueba. También puedes escribirlas tú.</p>
        </div>
        <div className="toolbar">
          <Button icon="plus" onClick={() => go({ view: 'learn' })}>
            Nuevo
          </Button>
          <Button variant="primary" icon="save" onClick={save} disabled={!spec}>
            Guardar formato
          </Button>
        </div>
      </header>

      <div className="card">
        <div className="row">
          <label className="field grow">
            <span>Nombre del formato</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="p. ej. Log del servidor" />
          </label>
          <label className="field grow2">
            <span>Descripción (opcional; ayuda a la IA)</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Qué entra y qué debe salir" />
          </label>
        </div>
      </div>

      <h3 className="step">1. Ejemplos</h3>
      {examples.map((example, i) => (
        <div className="card" key={i}>
          <div className="card-head">
            <strong>Ejemplo {i + 1}</strong>
            {checks[i] && <span className={`badge ${STATUS_CLASS[checks[i].status]}`}>{STATUS_LABEL[checks[i].status]}</span>}
            {examples.length > 1 && (
              <Button variant="ghost" icon="trash" title={`Quitar ejemplo ${i + 1}`} onClick={() => setExamples((l) => l.filter((_, j) => j !== i))} />
            )}
          </div>
          <div className="split">
            <Pane
              compact
              title={`Entrada ${i + 1}`}
              value={example.input}
              language={detectFormat(example.input)}
              onChange={(input) => setExample(i, { input })}
              onOpen={(f) => setExample(i, { input: f.text })}
              placeholder="Cómo es el fichero de origen (mejor con 2 o más registros)"
            />
            <Pane
              compact
              title={`Salida ${i + 1}`}
              value={example.output}
              language={detectFormat(example.output)}
              onChange={(output) => setExample(i, { output })}
              onOpen={(f) => setExample(i, { output: f.text })}
              placeholder="Cómo quieres que quede"
            />
          </div>
          {checks[i] && checks[i].status !== 'exact' && (
            <>
              <Diagnostics items={checks[i].diagnostics} />
              <Diff expected={example.output} got={checks[i].produced} />
            </>
          )}
        </div>
      ))}
      <div className="row">
        <Button icon="plus" onClick={() => setExamples((l) => [...l, EMPTY_EXAMPLE])}>
          Añadir ejemplo
        </Button>
        <Button variant="primary" icon="learn" onClick={() => learn(filled, name)} disabled={!filled.length}>
          Aprender de los ejemplos
        </Button>
        <Button
          icon="wand"
          onClick={() => void propose()}
          disabled={busy || !settings.apiKey || (!filled.length && !description.trim())}
          title={settings.apiKey ? 'Envía los ejemplos a la API de Claude' : 'Configura tu clave de API en Ajustes'}
        >
          {busy ? 'Consultando…' : 'Proponer con IA'}
        </Button>
        <Button icon="edit" onClick={() => setYaml(TEMPLATE)}>
          Escribir la especificación
        </Button>
      </div>
      {notes.length > 0 && (
        <ul className="notes">
          {notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}

      {yaml && (
        <>
          <h3 className="step">2. Especificación deducida</h3>
          <div className="card">
            <p className="hint">
              Puedes editarla: <code>{'{campo}'}</code>, <code>{'{campo:tipo}'}</code>, <code>{'{campo|transformación}'}</code>. Los tipos se usan para
              validar casos nuevos.
            </p>
            <div className="spec-editor">
              <CodeEditor label="Especificación" value={yaml} onChange={setYaml} language="yaml" />
            </div>
            {parsed.error && <Diagnostics items={[{ severity: 'error', message: parsed.error }]} />}
          </div>
        </>
      )}

      {spec && (
        <>
          <h3 className="step">3. Pruébalo con un caso nuevo</h3>
          <div className="split">
            <Pane compact title="Caso nuevo" value={trial} onChange={setTrial} onOpen={(f) => setTrial(f.text)} placeholder="Una entrada distinta a los ejemplos" />
            <Pane
              compact
              title="Salida obtenida"
              value={spec.output.type === 'ai' ? aiOutput : (trialResult?.output ?? '')}
              language={outputFormatOf(spec)}
              actions={
                spec.output.type === 'ai' && (
                  <Button
                    icon="wand"
                    disabled={busy || !trial.trim()}
                    onClick={() => {
                      const { output } = spec;
                      if (output.type !== 'ai') return;
                      setBusy(true);
                      formatWithAi(settings, output.instructions, filled, trial)
                        .then(setAiOutput)
                        .catch(async (error) => notify(await describeAiError(error), 'error'))
                        .finally(() => setBusy(false));
                    }}
                  >
                    Generar con IA
                  </Button>
                )
              }
            />
          </div>
          {trialResult && spec.output.type !== 'ai' && (
            <>
              <p className={`badge ${trialResult.ok ? 'good' : 'bad'}`}>
                {trialResult.ok ? `Válido · ${trialResult.records} registro(s)` : 'No cumple el formato'}
              </p>
              <Diagnostics items={trialResult.diagnostics} />
            </>
          )}
        </>
      )}
    </div>
  );
}
