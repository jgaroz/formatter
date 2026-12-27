import { useState } from 'react';
import { FORMATS, getFormat } from '../../core/formats';
import { generateFromSpec } from '../../core/generate/fromSpec';
import { generateFromSchema, inferSchema, validateWithSchema } from '../../core/generate/jsonSchema';
import { detectFormat } from '../../core/formats/detect';
import { inputFormatOf, outputFormatOf } from '../../core/pipeline';
import { toDiagnostic, type Diagnostic, type Value } from '../../core/model';
import { Button, Diagnostics, Pane } from '../components';
import { useApp } from '../context';

const SAMPLE_SCHEMA = `{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "required": ["id", "nombre", "email", "alta", "rol"],
  "properties": {
    "id": { "type": "integer", "minimum": 1 },
    "nombre": { "type": "string" },
    "email": { "type": "string", "format": "email" },
    "alta": { "type": "string", "format": "date" },
    "rol": { "enum": ["admin", "editor", "lector"] },
    "codigo": { "type": "string", "pattern": "^[A-Z]{3}-\\\\d{4}$" }
  }
}`;

const DATA_TARGETS = FORMATS.filter((f) => f.id !== 'text');

function Numbers({ count, seed, setCount, setSeed }: { count: number; seed: number; setCount(n: number): void; setSeed(n: number): void }) {
  return (
    <>
      <label className="field narrow">
        <span>Registros</span>
        <input type="number" min={1} max={10000} value={count} onChange={(e) => setCount(Number(e.target.value))} />
      </label>
      <label className="field narrow">
        <span>Semilla</span>
        <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value))} />
      </label>
    </>
  );
}

function FromFormat() {
  const { formats, go } = useApp();
  const [id, setId] = useState('');
  const [count, setCount] = useState(5);
  const [seed, setSeed] = useState(1);
  const [result, setResult] = useState({ input: '', output: '' });
  const [problems, setProblems] = useState<Diagnostic[]>([]);
  const current = formats.find((f) => f.id === id) ?? formats[0];

  if (!current) {
    return (
      <div className="empty">
        <p>Primero necesitas un formato: su especificación dice cómo deben ser los ficheros.</p>
        <Button variant="primary" icon="plus" onClick={() => go({ view: 'learn' })}>
          Crear formato
        </Button>
      </div>
    );
  }

  const generate = () => {
    try {
      const generated = generateFromSpec(current.spec, { count, seed, examples: current.examples.map((e) => e.input) });
      setResult(generated);
      setProblems(generated.diagnostics);
    } catch (error) {
      setResult({ input: '', output: '' });
      setProblems([toDiagnostic(error)]);
    }
  };

  return (
    <>
      <div className="bar">
        <label className="field">
          <span>Formato</span>
          <select aria-label="Formato a generar" value={current.id} onChange={(e) => setId(e.target.value)}>
            {formats.map((f) => (
              <option key={f.id} value={f.id}>
                {f.spec.name}
              </option>
            ))}
          </select>
        </label>
        <Numbers count={count} seed={seed} setCount={setCount} setSeed={setSeed} />
        <Button variant="primary" icon="generate" onClick={generate}>
          Generar ficheros
        </Button>
      </div>
      <div className="split">
        <Pane compact title="Fichero de origen" value={result.input} language={inputFormatOf(current.spec)} />
        <Pane compact title="Fichero de destino" value={result.output} language={outputFormatOf(current.spec)} />
      </div>
      <Diagnostics items={problems} />
    </>
  );
}

function FromSchema() {
  const { notify } = useApp();
  const [schema, setSchema] = useState(SAMPLE_SCHEMA);
  const [target, setTarget] = useState('json');
  const [count, setCount] = useState(3);
  const [seed, setSeed] = useState(1);
  const [output, setOutput] = useState('');
  const [problems, setProblems] = useState<Diagnostic[]>([]);
  const [data, setData] = useState('');
  const [check, setCheck] = useState<Diagnostic[] | null>(null);

  const readSchema = () => getFormat(detectFormat(schema) === 'yaml' ? 'yaml' : 'json').parse(schema);

  const generate = () => {
    try {
      const parsed = readSchema();
      const isList = (parsed as { type?: unknown }).type === 'array';
      const total = isList ? 1 : Math.max(1, Math.min(1000, count || 1));
      const values: Value[] = Array.from({ length: total }, (_, i) => generateFromSchema(parsed, seed + i));
      const value = total === 1 ? values[0] : values;
      setOutput(getFormat(target).serialize(value));
      setProblems(values.flatMap((v) => validateWithSchema(v, parsed)));
    } catch (error) {
      setOutput('');
      setProblems([toDiagnostic(error)]);
    }
  };

  const validate = () => {
    try {
      const parsed = readSchema();
      const value = getFormat(detectFormat(data) === 'text' ? 'json' : detectFormat(data)).parse(data);
      // Si el esquema describe un objeto y llega una lista, se valida cada elemento.
      const each = Array.isArray(value) && (parsed as { type?: unknown }).type === 'object';
      setCheck(
        each
          ? value.flatMap((v, i) => validateWithSchema(v, parsed).map((d) => ({ ...d, message: `Elemento ${i + 1}: ${d.message}` })))
          : validateWithSchema(value, parsed),
      );
    } catch (error) {
      setCheck([toDiagnostic(error)]);
    }
  };

  return (
    <>
      <div className="bar">
        <label className="field">
          <span>Formato de salida</span>
          <select aria-label="Formato de salida" value={target} onChange={(e) => setTarget(e.target.value)}>
            {DATA_TARGETS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <Numbers count={count} seed={seed} setCount={setCount} setSeed={setSeed} />
        <Button variant="primary" icon="generate" onClick={generate}>
          Generar fichero
        </Button>
      </div>
      <div className="split">
        <Pane compact title="JSON Schema" value={schema} onChange={setSchema} onOpen={(f) => setSchema(f.text)} language={detectFormat(schema)} />
        <Pane compact title="Fichero generado" value={output} language={target} />
      </div>
      <Diagnostics items={problems} />

      <h3 className="step">Validar un fichero contra el esquema</h3>
      <div className="row">
        <Button icon="play" onClick={validate} disabled={!data.trim()}>
          Validar
        </Button>
        <Button
          icon="wand"
          disabled={!data.trim()}
          onClick={() => {
            try {
              const format = detectFormat(data) === 'text' ? 'json' : detectFormat(data);
              setSchema(getFormat('json').serialize(inferSchema(getFormat(format).parse(data))));
              setCheck(null);
              notify('Esquema inferido del fichero');
            } catch (error) {
              notify(toDiagnostic(error).message, 'error');
            }
          }}
        >
          Inferir esquema de este fichero
        </Button>
        {check && <span className={`badge ${check.length ? 'bad' : 'good'}`}>{check.length ? `${check.length} error(es)` : 'Cumple el esquema'}</span>}
      </div>
      <Pane
        compact
        title="Fichero a validar"
        value={data}
        language={detectFormat(data)}
        onChange={(v) => {
          setData(v);
          setCheck(null);
        }}
        onOpen={(f) => {
          setData(f.text);
          setCheck(null);
        }}
      />
      {check && <Diagnostics items={check} />}
    </>
  );
}

export function Generate() {
  const [tab, setTab] = useState<'format' | 'schema'>('format');
  return (
    <div className="view scroll">
      <header className="view-head">
        <div>
          <h2>Generar desde una especificación</h2>
          <p>Crea ficheros de ejemplo que cumplen uno de tus formatos o un JSON Schema.</p>
        </div>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'format'} onClick={() => setTab('format')}>
            Desde un formato
          </button>
          <button type="button" role="tab" aria-selected={tab === 'schema'} onClick={() => setTab('schema')}>
            Desde JSON Schema
          </button>
        </div>
      </header>
      <div hidden={tab !== 'format'}>
        <FromFormat />
      </div>
      <div hidden={tab !== 'schema'}>
        <FromSchema />
      </div>
    </div>
  );
}
