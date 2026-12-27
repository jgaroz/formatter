import { AI_MODELS } from '../../ai/claude';
import { Button } from '../components';
import { useApp } from '../context';

export function SettingsView() {
  const { settings, updateSettings, notify } = useApp();
  return (
    <div className="view scroll">
      <header className="view-head">
        <div>
          <h2>Ajustes</h2>
          <p>Todo se guarda en este navegador. Formatter no tiene servidor.</p>
        </div>
      </header>

      <div className="card settings">
        <h3>Apariencia y formato</h3>
        <label className="field">
          <span>Tema</span>
          <select value={settings.theme} onChange={(e) => updateSettings({ theme: e.target.value as typeof settings.theme })}>
            <option value="system">Según el sistema</option>
            <option value="dark">Oscuro</option>
            <option value="light">Claro</option>
          </select>
        </label>
        <label className="field">
          <span>Sangría por defecto</span>
          <select value={settings.indent} onChange={(e) => updateSettings({ indent: e.target.value === 'tab' ? 'tab' : (Number(e.target.value) as 2 | 4) })}>
            <option value={2}>2 espacios</option>
            <option value={4}>4 espacios</option>
            <option value="tab">Tabulador</option>
          </select>
        </label>
      </div>

      <div className="card settings">
        <h3>Asistente de IA (opcional)</h3>
        <p className="hint">
          El aprendizaje normal funciona sin conexión y sin IA. Si añades tu clave de la API de Claude, los botones «con IA» envían a Anthropic los
          ejemplos o el texto que estés formateando, con coste en tu cuenta. Claude Opus 5.6 requiere que tu organización conserve los datos 30 días.
        </p>
        <label className="field">
          <span>Clave de API</span>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={settings.apiKey}
            placeholder="Pega aquí tu clave"
            onChange={(e) => updateSettings({ apiKey: e.target.value.trim() })}
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={settings.rememberKey} onChange={(e) => updateSettings({ rememberKey: e.target.checked })} />
          Recordar la clave en este equipo (sin cifrar). Si no, se olvida al cerrar la pestaña.
        </label>
        <label className="field">
          <span>Modelo</span>
          <select value={settings.model} onChange={(e) => updateSettings({ model: e.target.value })}>
            {AI_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        {settings.apiKey && (
          <Button
            variant="danger"
            icon="trash"
            onClick={() => {
              updateSettings({ apiKey: '' });
              notify('Clave borrada');
            }}
          >
            Borrar la clave
          </Button>
        )}
      </div>

      <div className="card settings">
        <h3>Atajos</h3>
        <p className="hint">
          <kbd>Ctrl/⌘</kbd>+<kbd>Mayús</kbd>+<kbd>F</kbd> embellece el origen · <kbd>Ctrl/⌘</kbd>+<kbd>F</kbd> busca dentro del editor · arrastra un
          fichero sobre cualquier editor para abrirlo.
        </p>
      </div>
    </div>
  );
}
