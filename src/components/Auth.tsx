import { useEffect, useState, type FormEvent } from 'react';
import { publicApi, type SessionUser } from '../sync/api';

type Mode = 'login' | 'invite' | 'setup';

export function AuthScreen({ needsSetup, onAuth }: { needsSetup: boolean; onAuth: (token: string, user: SessionUser) => void }) {
  const [mode, setMode] = useState<Mode>(needsSetup ? 'setup' : 'login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [code, setCode] = useState('');
  const [groupName, setGroupName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Mostrar a qué espacio invita el código en cuanto esté completo (XXXX-XXXX).
  useEffect(() => {
    setGroupName('');
    const c = code.trim().toUpperCase();
    if (mode !== 'invite' || !/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(c)) return;
    const normalized = c.includes('-') ? c : `${c.slice(0, 4)}-${c.slice(4)}`;
    publicApi.previewInvite(normalized).then((r) => setGroupName(r.groupName)).catch((e) => setError(e.message));
  }, [code, mode]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const c = code.trim().toUpperCase();
      const normalized = c.includes('-') ? c : `${c.slice(0, 4)}-${c.slice(4)}`;
      const r =
        mode === 'login'
          ? await publicApi.login({ username, password })
          : mode === 'setup'
            ? await publicApi.setup({ username, password, displayName })
            : await publicApi.register({ code: normalized, username, password, displayName });
      onAuth(r.token, r.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="onboarding">
      <form className="card" onSubmit={submit}>
        <h1>💸 Gastos Compartidos</h1>
        {mode === 'setup' ? (
          <p className="muted">Primera vez en este servidor: crea tu cuenta de administrador. Después podrás invitar a los demás con un código.</p>
        ) : (
          <div className="segmented" style={{ marginBottom: 12 }}>
            <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError(''); }}>Entrar</button>
            <button type="button" className={mode === 'invite' ? 'active' : ''} onClick={() => { setMode('invite'); setError(''); }}>Tengo un código</button>
          </div>
        )}

        {mode === 'invite' && (
          <label>Código de invitación
            <input id="invite-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX" autoCapitalize="characters" autoComplete="off" />
            <span className="hint">{groupName ? `Te invitan a: ${groupName}` : 'Pídeselo a alguien del grupo (Ajustes → Invitar).'}</span>
          </label>
        )}
        {mode !== 'login' && (
          <label>Tu nombre
            <input id="display-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Como te verán los demás" autoComplete="name" />
          </label>
        )}
        <label>Usuario
          <input id="username" value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="username" placeholder="ej. tobias" />
        </label>
        <label>Contraseña
          <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          {mode !== 'login' && <span className="hint">Mínimo 8 caracteres.</span>}
        </label>

        {error && <p className="error">{error}</p>}
        <button className="primary" type="submit" disabled={busy || !username || !password || (mode === 'invite' && !code)}>
          {busy ? 'Un momento…' : mode === 'login' ? 'Entrar' : 'Crear cuenta'}
        </button>
      </form>
    </div>
  );
}
