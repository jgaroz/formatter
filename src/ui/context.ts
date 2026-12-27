import { createContext, useContext } from 'react';
import type { SavedFormat } from '../storage/library';
import type { Settings } from '../storage/settings';

export type ViewId = 'editor' | 'learn' | 'library' | 'generate' | 'settings';

/** Petición de navegación con datos para la vista de destino. */
export type Intent =
  | { view: 'editor'; source?: string; target?: string; text?: string; fileName?: string }
  | { view: 'learn'; format?: SavedFormat; relearn?: boolean }
  | { view: 'library'; formatId?: string }
  | { view: 'generate' }
  | { view: 'settings' };

export interface AppState {
  formats: SavedFormat[];
  saveFormat(format: SavedFormat): void;
  removeFormat(id: string): void;
  settings: Settings;
  updateSettings(patch: Partial<Settings>): void;
  notify(message: string, kind?: 'ok' | 'error'): void;
  go(intent: Intent): void;
  view: ViewId;
  intent: (Intent & { nonce: number }) | null;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const context = useContext(AppContext);
  if (!context) throw new Error('Falta AppContext');
  return context;
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
