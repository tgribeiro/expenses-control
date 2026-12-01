import { createContext, useContext } from 'react';
import type { AuthedApi, SessionUser } from './api';
import type { SyncEngine, SyncStatus } from './engine';

export interface SyncCtx {
  engine: SyncEngine;
  api: AuthedApi;
  user: SessionUser;
  status: SyncStatus;
  logout: () => Promise<void>;
  /** Tras cambiar la contraseña el servidor emite un token nuevo. */
  replaceToken: (token: string) => void;
}

export const SyncContext = createContext<SyncCtx | null>(null);

/** null en modo local (sin servidor). */
export const useSync = () => useContext(SyncContext);
