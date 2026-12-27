import { useEffect, useMemo, useRef, useState } from 'react';
import { formatWithAi, describeAiError } from '../../ai/claude';
import { FORMATS, findFormat, getFormat } from '../../core/formats';
import { markdownToHtml } from '../../core/formats/markup';
import { detectSource, inputFormatOf, LEARNED, matchingLearned, runPipeline, SYNTAX, type PipelineResult } from '../../core/pipeline';
import { toDiagnostic, type Diagnostic } from '../../core/model';
import { withExtension, type OpenedFile } from '../../files/fileAccess';
import { Button, Diagnostics, Pane } from '../components';
import { useApp } from '../context';

const EXAMPLE = `{"proyecto":"Formatter","activo":true,"formatos":["json","xml","yaml","markdown"],"autor":{"nombre":"Ana","id":12345678901234567890}}`;

const EMPTY: PipelineResult = { output: '', diagnostics: [], from: 'text', outputFormat: 'text' };

/** Vista previa aislada: sin scripts ni recursos externos. */
function Preview({ source, format }: { source: string; format: string }) {
  const body = useMemo(() => (format === 'markdown' ? markdownToHtml(source) : source), [source, format]);
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`;
  const style = '<style>body{font-family:system-ui,sans-serif;padding:0 1rem;line-height:1.5}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:3px 8px}pre{background:#f3f3f3;padding:.8rem;overflow:auto}</style>';
  return <iframe className="preview" title="Vista previa" sandbox="" srcDoc={`<!DOCTYPE html>${csp}<meta charset="utf-8">${style}${body}`} />;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Tamaño de un texto para el pie de los editores. */
const size = (text: string) =>
  `${count(text ? text.split('\n').length : 0, 'línea', 'líneas')} · ${count(text.length, 'carácter', 'caracteres')}`;

export function Workspace() {
  const { formats, settings, notify, go, intent, view } = useApp();
  const [text, setText] = useState('');
  const [file, setFile] = useState<OpenedFile | null>(null);
  const [docKey, setDocKey] = useState(0);
  const [from, setFrom] = useState('auto');
  const [to, setTo] = useState('same');
  const [indent, setIndent] = useState(settings.indent);
  const [sortKeys, setSortKeys] = useState(false);
  const [result, setResult] = useState<PipelineResult>(EMPTY);
  const [edited, setEdited] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [sourceDiagnostics, setSourceDiagnostics] = useState<Diagnostic[]>([]);
  const sequence = useRef(0);

  useEffect(() => setIndent(settings.indent), [settings.indent]);

  const load = (next: string, opened: OpenedFile | null = null) => {
    setText(next);
    setFile(opened);
    setDocKey((k) => k + 1);
  };

  useEffect(() => {
    if (intent?.view !== 'editor') return;
    if (intent.text !== undefined) load(intent.text, intent.fileName ? { name: intent.fileName, text: intent.text } : null);
    if (intent.source) setFrom(intent.source);
    if (intent.target) setTo(intent.target);
  }, [intent]);

  const learned = useMemo(() => formats.map((f) => ({ id: f.id, spec: f.spec })), [formats]);
  const exists = (id: string) => !/^(learned|syntax):/.test(id) || learned.some((f) => id.endsWith(`:${f.id}`));
  const source = exists(from) ? from : 'auto';
  const target = exists(to) ? to : 'same';

  useEffect(() => {
    const run = ++sequence.current;
    const timer = setTimeout(async () => {
      const options = { indent, sortKeys };
      const next = await runPipeline(text, source, target, options, learned, file?.name);
      if (run !== sequence.current) return;
      setResult(next);
      setEdited(null);
      // Errores del origen: se marcan en su editor.
      if (next.checksInput || text.trim() === '') setSourceDiagnostics(next.diagnostics);
      else {
        try {
          getFormat(next.from).parse(text);
          setSourceDiagnostics([]);
        } catch (error) {
          setSourceDiagnostics([toDiagnostic(error)]);
        }
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [text, source, target, indent, sortKeys, learned, file]);

  const detected = useMemo(() => (source === 'auto' ? detectSource(text, file?.name) : source), [source, text, file]);
  const suggestion = useMemo(
    () => (source === 'auto' && ['text', 'yaml', 'csv', 'env', 'ini'].includes(detected) ? matchingLearned(text, learned)[0] : undefined),
    [text, source, detected, learned],
  );
  const sourceFormat = detected.startsWith(LEARNED)
    ? inputFormatOf(learned.find((f) => LEARNED + f.id === detected)?.spec ?? learned[0].spec)
    : detected;
  const sourceDef = findFormat(sourceFormat);
  const output = edited ?? result.output;
  const outputDef = findFormat(result.outputFormat);
  const previewable = result.outputFormat === 'markdown' || result.outputFormat === 'html';

  const rewrite = async (minify: boolean) => {
    try {
      const format = getFormat(sourceFormat);
      const next = minify ? format.minify!(text) : await format.format(text, { indent, sortKeys });
      setText(next);
    } catch (error) {
      setSourceDiagnostics([toDiagnostic(error)]);
      notify(toDiagnostic(error).message, 'error');
    }
  };

  const runAi = async () => {
    const saved = formats.find((f) => f.id === result.needsAi?.id);
    if (!saved || saved.spec.output.type !== 'ai') return;
    setAiBusy(true);
    try {
      setEdited(await formatWithAi(settings, saved.spec.output.instructions, saved.examples, text));
    } catch (error) {
      notify(await describeAiError(error), 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const swap = () => {
    if (!output) return;
    load(output);
    setFrom(findFormat(result.outputFormat) && result.outputFormat !== 'text' ? result.outputFormat : 'auto');
    setTo(target !== 'same' && findFormat(sourceFormat) ? sourceFormat : 'same');
  };

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (view !== 'editor' || !(event.ctrlKey || event.metaKey)) return;
      if (event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        void rewrite(false);
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });

  const errors = sourceDiagnostics.filter((d) => d.severity === 'error').length;

  return (
    <div className="view workspace">
      <div className="bar">
        <label className="field">
          <span>Origen</span>
          <select aria-label="Formato de origen" value={source} onChange={(e) => setFrom(e.target.value)}>
            <option value="auto">Detectar automáticamente</option>
            <optgroup label="Formatos">
              {FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </optgroup>
            {formats.length > 0 && (
              <optgroup label="Mis formatos">
                {formats.map((f) => (
                  <option key={f.id} value={LEARNED + f.id}>
                    {f.spec.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        <Button variant="ghost" icon="swap" title="Usar el resultado como origen" onClick={swap} disabled={!output} />
        <label className="field">
          <span>Destino</span>
          <select aria-label="Formato de destino" value={target} onChange={(e) => setTo(e.target.value)}>
            <option value="same">Mismo formato (embellecer)</option>
            <optgroup label="Convertir a">
              {FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </optgroup>
            {formats.length > 0 && (
              <optgroup label="Mis formatos">
                {formats.map((f) => (
                  <option key={f.id} value={LEARNED + f.id}>
                    {f.spec.name} (salida)
                  </option>
                ))}
                {formats
                  .filter((f) => f.spec.input.type !== 'data')
                  .map((f) => (
                    <option key={`s${f.id}`} value={SYNTAX + f.id}>
                      {f.spec.name} (sintaxis de origen)
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
        </label>
        <label className="field">
          <span>Sangría</span>
          <select aria-label="Sangría" value={indent} onChange={(e) => setIndent(e.target.value === 'tab' ? 'tab' : (Number(e.target.value) as 2 | 4))}>
            <option value={2}>2 espacios</option>
            <option value={4}>4 espacios</option>
            <option value="tab">Tabulador</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={sortKeys} onChange={(e) => setSortKeys(e.target.checked)} /> Ordenar claves
        </label>
      </div>

      {suggestion && (
        <div className="banner">
          El texto encaja con tu formato <strong>{suggestion.spec.name}</strong>.
          <Button
            variant="primary"
            icon="play"
            onClick={() => {
              setFrom(LEARNED + suggestion.id);
              setTo(LEARNED + suggestion.id);
            }}
          >
            Aplicarlo
          </Button>
        </div>
      )}

      <div className="split">
        <Pane
          title="Origen"
          value={text}
          onChange={setText}
          language={sourceFormat}
          placeholder="Pega, escribe o arrastra aquí un fichero…"
          diagnostics={sourceDiagnostics}
          file={file}
          docKey={docKey}
          onOpen={(opened) => {
            load(opened.text, opened);
            setFrom('auto');
          }}
          actions={
            <>
              {!text && (
                <Button onClick={() => load(EXAMPLE)}>
                  Ejemplo
                </Button>
              )}
              <Button icon="wand" title="Embellecer el origen (Ctrl+Mayús+F)" onClick={() => void rewrite(false)} disabled={!text}>
                Embellecer
              </Button>
              <Button icon="compress" title="Minificar el origen" onClick={() => void rewrite(true)} disabled={!text || !sourceDef?.minify}>
                Minificar
              </Button>
              <Button
                variant="ghost"
                icon="trash"
                title="Vaciar el origen"
                disabled={!text}
                onClick={() => load('')}
              />
            </>
          }
          footer={
            <>
              {text.trim() !== '' && (
                <span className={`badge ${errors ? 'bad' : 'good'}`}>
                  {errors ? `${errors} error${errors > 1 ? 'es' : ''}` : 'Válido'}
                </span>
              )}
              <span>{sourceDef?.name ?? 'Texto'}{source === 'auto' && text ? ' (detectado)' : ''}</span>
              <span>
                {size(text)}
              </span>
            </>
          }
        />
        <Pane
          title="Resultado"
          value={output}
          onChange={setEdited}
          language={result.outputFormat}
          docKey={docKey}
          saveName={output ? withExtension(file?.name ?? 'resultado', outputDef?.extensions[0] ?? 'txt') : undefined}
          actions={
            <>
              {result.needsAi && (
                <Button variant="primary" icon="wand" onClick={() => void runAi()} disabled={aiBusy || !text}>
                  {aiBusy ? 'Generando…' : 'Generar con IA'}
                </Button>
              )}
              {previewable && (
                <Button icon="eye" onClick={() => setPreview((p) => !p)}>
                  {preview ? 'Código' : 'Vista previa'}
                </Button>
              )}
              <Button
                icon="learn"
                title="Crear un formato con estos dos textos como ejemplo"
                disabled={!text || !output}
                onClick={() =>
                  go({
                    view: 'learn',
                    format: {
                      id: '',
                      updatedAt: 0,
                      tests: [],
                      examples: [{ input: text, output }],
                      spec: { name: '', input: { type: 'lines', pattern: '{texto}' }, output: { type: 'template', row: '{texto}' } },
                    },
                    relearn: true,
                  })
                }
              >
                Aprender
              </Button>
            </>
          }
          footer={
            <>
              <span>{outputDef?.name ?? 'Texto'}</span>
              <span>
                {size(output)}
              </span>
              {edited !== null && <span className="badge">Editado a mano</span>}
            </>
          }
        >
          {preview && previewable ? <Preview source={output} format={result.outputFormat} /> : undefined}
        </Pane>
      </div>
      <Diagnostics items={result.diagnostics.length ? result.diagnostics : sourceDiagnostics} />
    </div>
  );
}

