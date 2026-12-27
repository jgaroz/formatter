export interface Settings {
  theme: 'dark' | 'light' | 'system';
  indent: 2 | 4 | 'tab';
  model: string;
  apiKey: string;
  /** Si es false, la clave se olvida al cerrar la pestaña. */
  rememberKey: boolean;
}

const KEY = 'formatter.settings.v1';
const SECRET = 'formatter.apikey';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  indent: 2,
  model: 'claude-opus-5-6',
  apiKey: '',
  rememberKey: false,
};

export function loadSettings(): Settings {
  let stored: Partial<Settings> = {};
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
  } catch {
    // Ajustes corruptos: se usan los valores por defecto.
  }
  const apiKey = sessionStorage.getItem(SECRET) ?? localStorage.getItem(SECRET) ?? '';
  return { ...DEFAULT_SETTINGS, ...stored, apiKey };
}

export function storeSettings(settings: Settings): void {
  const { apiKey, ...rest } = settings;
  localStorage.setItem(KEY, JSON.stringify(rest));
  localStorage.removeItem(SECRET);
  sessionStorage.removeItem(SECRET);
  if (apiKey) (settings.rememberKey ? localStorage : sessionStorage).setItem(SECRET, apiKey);
}
