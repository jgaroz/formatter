import { useEffect, useState, type ReactNode, type DragEvent } from 'react';
import { FORMATS, formatForFile } from '../core/formats';
import type { Diagnostic } from '../core/model';
import { openFile, readFile, saveFile, withExtension, type OpenedFile } from '../files/fileAccess';
import { CodeEditor } from './CodeEditor';
import { errorMessage, useApp } from './context';
import { Icon } from './icons';

export function Button({
  icon,
  children,
  onClick,
  variant = '',
  title,
  disabled,
}: {
  icon?: string;
  children?: ReactNode;
  onClick?: () => void;
  variant?: '' | 'primary' | 'danger' | 'ghost';
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button type="button" className={`btn ${variant}`} onClick={onClick} title={title} aria-label={children ? undefined : title} disabled={disabled}>
      {icon && <Icon name={icon} />}
      {children && <span>{children}</span>}
    </button>
  );
}

export function Diagnostics({ items }: { items: Diagnostic[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="diagnostics" role="status">
      {items.slice(0, 20).map((d, i) => (
        <li key={i} className={d.severity}>
          {d.line !== undefined && (
            <strong>
              Línea {d.line}
              {d.column !== undefined ? `:${d.column}` : ''}
            </strong>
          )}
          {d.message}
        </li>
      ))}
      {items.length > 20 && <li className="warning">…y {items.length - 20} más</li>}
    </ul>
  );
}

interface PaneProps {
  title: string;
  value: string;
  onChange?: (value: string) => void;
  language?: string;
  placeholder?: string;
  diagnostics?: Diagnostic[];
  /** Si se indica, aparece el botón de abrir y se admite arrastrar ficheros. */
  onOpen?: (file: OpenedFile) => void;
  file?: OpenedFile | null;
  /** Identifica el documento cargado. Solo con él se ofrece sobrescribir un fichero. */
  docKey?: number;
  saveName?: string;
  actions?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  compact?: boolean;
}

/** Editor con barra de fichero: abrir, guardar, guardar como y copiar. */
export function Pane(props: PaneProps) {
  const { notify } = useApp();
  const [dragging, setDragging] = useState(false);
  const [saved, setSaved] = useState<{ name: string; handle?: FileSystemFileHandle } | null>(null);
  const { title, value, onOpen, file, docKey, language = 'text' } = props;
  // Otro documento u otro formato: se olvida el destino anterior para no sobrescribirlo.
  useEffect(() => setSaved(null), [docKey, props.saveName]);
  const handle = docKey === undefined ? undefined : (saved?.handle ?? file?.handle);
  const name = saved?.name ?? file?.name;

  const attempt = async (action: () => Promise<void>) => {
    try {
      await action();
    } catch (error) {
      notify(errorMessage(error), 'error');
    }
  };

  const accept = (opened: OpenedFile) => {
    setSaved(null);
    onOpen?.(opened);
  };

  const save = (inPlace: boolean) =>
    attempt(async () => {
      const format = FORMATS.find((f) => f.id === language) ?? (file ? formatForFile(file.name) : undefined);
      const suggested = props.saveName ?? name ?? withExtension('documento', format?.extensions[0] ?? 'txt');
      const result = await saveFile(value.endsWith('\n') || value === '' ? value : `${value}\n`, suggested, format?.mime, inPlace ? handle : undefined);
      if (result) {
        setSaved(result);
        notify(`Guardado: ${result.name}`);
      }
    });

  const drop = (event: DragEvent) => {
    setDragging(false);
    const dropped = event.dataTransfer.files[0];
    if (!dropped || !onOpen) return;
    event.preventDefault();
    event.stopPropagation();
    void attempt(async () => accept(await readFile(dropped)));
  };

  return (
    <section
      className={`pane ${dragging ? 'dragging' : ''} ${props.compact ? 'compact' : ''}`}
      aria-label={title}
      onDragOver={(e) => {
        if (onOpen && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDropCapture={drop}
    >
      <header className="pane-head">
        <h3>
          {title}
          {name && <small title={name}>{name}</small>}
        </h3>
        <div className="toolbar">
          {props.actions}
          {onOpen && (
            <Button
              variant="ghost"
              icon="open"
              title={`Abrir fichero en ${title}`}
              onClick={() =>
                void attempt(async () => {
                  const opened = await openFile();
                  if (opened) accept(opened);
                })
              }
            />
          )}
          {handle && <Button variant="ghost" icon="save" title={`Guardar en ${handle.name}`} onClick={() => void save(true)} />}
          <Button variant="ghost" icon="download" title={`Guardar ${title} como…`} disabled={!value} onClick={() => void save(false)} />
          <Button
            variant="ghost"
            icon="copy"
            title={`Copiar ${title}`}
            disabled={!value}
            onClick={() =>
              void attempt(async () => {
                await navigator.clipboard.writeText(value);
                notify('Copiado al portapapeles');
              })
            }
          />
        </div>
      </header>
      {props.children ?? (
        <CodeEditor
          label={title}
          value={value}
          onChange={props.onChange}
          readOnly={!props.onChange}
          language={language}
          placeholder={props.placeholder}
          diagnostics={props.diagnostics}
        />
      )}
      {props.footer && <footer className="pane-foot">{props.footer}</footer>}
    </section>
  );
}

interface DiffLine {
  kind: 'same' | 'expected' | 'got';
  text: string;
}

function diffLines(expected: string, got: string): DiffLine[] {
  const a = expected.split('\n').slice(0, 400);
  const b = got.split('\n').slice(0, 400);
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i] });
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && table[i + 1][j] >= table[i][j + 1])) out.push({ kind: 'expected', text: a[i++] });
    else out.push({ kind: 'got', text: b[j++] });
  }
  return out;
}

export function Diff({ expected, got }: { expected: string; got: string }) {
  return (
    <div className="diff">
      <p className="hint">
        <span className="legend expected">− esperado</span> <span className="legend got">+ obtenido</span>
      </p>
      <pre>
        {diffLines(expected, got).map((line, i) => (
          <div key={i} className={line.kind}>
            {line.kind === 'expected' ? '− ' : line.kind === 'got' ? '+ ' : '  '}
            {line.text}
          </div>
        ))}
      </pre>
    </div>
  );
}
