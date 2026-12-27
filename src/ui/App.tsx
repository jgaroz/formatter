import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readFile } from '../files/fileAccess';
import { loadLibrary, storeLibrary, type SavedFormat } from '../storage/library';
import { loadSettings, storeSettings, type Settings } from '../storage/settings';
import { AppContext, errorMessage, type AppState, type Intent, type ViewId } from './context';
import { Icon } from './icons';
import { Generate } from './views/Generate';
import { Learn } from './views/Learn';
import { Library } from './views/Library';
import { SettingsView } from './views/SettingsView';
import { Workspace } from './views/Workspace';

const NAV: { id: ViewId; label: string; icon: string }[] = [
  { id: 'editor', label: 'Editor', icon: 'editor' },
  { id: 'learn', label: 'Aprender', icon: 'learn' },
  { id: 'library', label: 'Mis formatos', icon: 'library' },
  { id: 'generate', label: 'Generar', icon: 'generate' },
  { id: 'settings', label: 'Ajustes', icon: 'settings' },
];

interface LaunchParams {
  files?: FileSystemFileHandle[];
}

export function App() {
  const [view, setView] = useState<ViewId>('editor');
  const [intent, setIntent] = useState<AppState['intent']>(null);
  const [formats, setFormats] = useState<SavedFormat[]>(() => loadLibrary());
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [toast, setToast] = useState<{ message: string; kind: 'ok' | 'error' } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const nonce = useRef(0);

  const notify = useCallback((message: string, kind: 'ok' | 'error' = 'ok') => {
    clearTimeout(timer.current);
    setToast({ message, kind });
    timer.current = setTimeout(() => setToast(null), kind === 'error' ? 6000 : 2500);
  }, []);

  const go = useCallback((next: Intent) => {
    setView(next.view);
    setIntent({ ...next, nonce: ++nonce.current });
  }, []);

  const initial = useRef(formats);
  useEffect(() => {
    // No se reescribe al arrancar: las entradas que no se han podido leer se conservan.
    if (formats === initial.current) return;
    try {
      storeLibrary(formats);
    } catch {
      notify('No se ha podido guardar: el almacenamiento del navegador está lleno o bloqueado', 'error');
    }
  }, [formats, notify]);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = settings.theme;
  }, [settings.theme]);

  // Ficheros abiertos con la app instalada («Abrir con»).
  useEffect(() => {
    const queue = (window as unknown as { launchQueue?: { setConsumer(fn: (params: LaunchParams) => void): void } }).launchQueue;
    queue?.setConsumer(async ({ files }) => {
      const handle = files?.[0];
      if (!handle) return;
      try {
        const opened = await readFile(await handle.getFile(), handle);
        go({ view: 'editor', text: opened.text, fileName: opened.name, source: 'auto' });
      } catch (error) {
        notify(errorMessage(error), 'error');
      }
    });
  }, [go, notify]);

  const state = useMemo<AppState>(
    () => ({
      formats,
      settings,
      view,
      intent,
      go,
      notify,
      saveFormat: (format) =>
        setFormats((list) => (list.some((f) => f.id === format.id) ? list.map((f) => (f.id === format.id ? format : f)) : [...list, format])),
      removeFormat: (id) => setFormats((list) => list.filter((f) => f.id !== id)),
      updateSettings: (patch) =>
        setSettings((current) => {
          const next = { ...current, ...patch };
          storeSettings(next);
          return next;
        }),
    }),
    [formats, settings, view, intent, go, notify],
  );

  return (
    <AppContext.Provider value={state}>
      <div
        className="app"
        // Soltar un fichero fuera de un editor no debe hacer que el navegador abandone la aplicación.
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => e.preventDefault()}
      >
        <nav className="sidebar" aria-label="Secciones">
          <div className="brand">
            <span className="logo">{'{ }'}</span>
            <strong>Formatter</strong>
          </div>
          {NAV.map((item) => (
            <button key={item.id} type="button" aria-current={view === item.id ? 'page' : undefined} onClick={() => setView(item.id)}>
              <Icon name={item.icon} />
              <span>{item.label}</span>
              {item.id === 'library' && formats.length > 0 && <em>{formats.length}</em>}
            </button>
          ))}
          <p className="privacy">Tus ficheros no salen de este equipo salvo que uses la IA.</p>
        </nav>
        <main>
          {/* Las vistas permanecen montadas para no perder el trabajo al cambiar de sección. */}
          <div className="page" hidden={view !== 'editor'}>
            <Workspace />
          </div>
          <div className="page" hidden={view !== 'learn'}>
            <Learn />
          </div>
          <div className="page" hidden={view !== 'library'}>
            <Library />
          </div>
          <div className="page" hidden={view !== 'generate'}>
            <Generate />
          </div>
          <div className="page" hidden={view !== 'settings'}>
            <SettingsView />
          </div>
        </main>
        {toast && (
          <div className={`toast ${toast.kind}`} role="alert">
            {toast.message}
          </div>
        )}
      </div>
    </AppContext.Provider>
  );
}
