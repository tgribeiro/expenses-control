import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import App from './App';
import { AuthScreen } from './components/Auth';
import { MeContext } from './components/common';
import { StoreProvider } from './store';
import { authedApi, detectServer, type SessionUser } from './sync/api';
import { SyncEngine } from './sync/engine';
import { SyncContext } from './sync/SyncContext';

const SESSION_KEY = 'gastos-compartidos:session';
type Session = { token: string; user: SessionUser };

const readSession = (): Session | null => {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
};
const writeSession = (s: Session | null) => {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignorar */
  }
};

/**
 * Si la app se sirve desde nuestro servidor → login y sincronización.
 * Si no (página estática, vista previa) → modo local en el navegador, como antes.
 */
export function Root() {
  const [server, setServer] = useState<{ needsSetup: boolean } | null | undefined>(undefined);
  useEffect(() => {
    detectServer().then(setServer);
  }, []);

  if (server === undefined) return <div className="splash">Cargando…</div>;
  if (server === null)
    return (
      <StoreProvider>
        <App />
      </StoreProvider>
    );
  return <ServerRoot needsSetup={server.needsSetup} />;
}

function ServerRoot({ needsSetup }: { needsSetup: boolean }) {
  const [session, setSession] = useState<Session | null>(readSession);
  const save = (s: Session | null) => {
    writeSession(s);
    setSession(s);
  };
  if (!session) return <AuthScreen needsSetup={needsSetup} onAuth={(token, user) => save({ token, user })} />;
  return <ServerSession key={session.user.id + session.token} session={session} onLogout={() => save(null)} onToken={(token) => save({ ...session, token })} />;
}

function ServerSession({ session, onLogout, onToken }: { session: Session; onLogout: () => void; onToken: (t: string) => void }) {
  const api = useMemo(() => authedApi(session.token), [session.token]);
  const cacheKey = `gastos-compartidos:cache:${session.user.id}`;
  const engine = useMemo(() => new SyncEngine(api, `gastos-compartidos:sync:${session.user.id}`, onLogout), [api]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = useSyncExternalStore(
    useCallback((fn) => engine.subscribe(fn), [engine]),
    () => engine.status,
  );
  // Se recrea cuando cambia el estado de sync, para que los formularios vean "quién soy" actualizado.
  const memberIdFor = useCallback((groupId: string) => engine.memberIdFor(groupId), [engine, status]); // eslint-disable-line react-hooks/exhaustive-deps

  const logout = async () => {
    await api.logout().catch(() => undefined);
    engine.clear();
    try {
      localStorage.removeItem(cacheKey);
    } catch {
      /* ignorar */
    }
    onLogout();
  };

  return (
    <SyncContext.Provider value={{ engine, api, user: session.user, status, logout, replaceToken: onToken }}>
      <MeContext.Provider value={memberIdFor}>
        <StoreProvider storageKey={cacheKey} engine={engine}>
          <App />
        </StoreProvider>
      </MeContext.Provider>
    </SyncContext.Provider>
  );
}
