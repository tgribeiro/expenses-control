import { useEffect, useState } from 'react';
import { activeMembers, type Group } from '../domain/types';
import type { Person } from '../sync/api';
import { useSync } from '../sync/SyncContext';

/** Invitar personas y ver quién tiene acceso a un espacio compartido. */
export function SharePanel({ group }: { group: Group }) {
  const sync = useSync()!;
  const [people, setPeople] = useState<Person[]>([]);
  const [invite, setInvite] = useState<{ code: string; expiresAt: string } | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const myMember = sync.engine.memberIdFor(group.id) ?? '';
  const memberName = (id: string | null) => group.members.find((m) => m.id === id)?.name;

  useEffect(() => {
    sync.api.people(group.id).then((r) => setPeople(r.people)).catch(() => undefined);
  }, [group.id, sync.api, sync.status.lastSync]);

  const createInvite = async () => {
    setError('');
    try {
      await sync.engine.syncNow(); // por si el espacio se acaba de crear y aún no está en el servidor
      setInvite(await sync.api.invite(group.id));
      setCopied(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const appUrl = location.origin + location.pathname;
  const inviteText = invite ? `Te invito a "${group.name}" en Gastos Compartidos.\n1. Abre ${appUrl}\n2. Toca "Tengo un código" y usa: ${invite.code}` : '';

  return (
    <div className="card">
      <h3>Compartir</h3>
      <label>Yo soy
        <select
          id="who-am-i"
          value={myMember}
          onChange={(e) => {
            sync.engine.setMemberIdLocally(group.id, e.target.value || null);
            void sync.api.setMe(group.id, e.target.value || null).catch(() => undefined);
          }}
        >
          <option value="">Sin indicar</option>
          {activeMembers(group).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </label>

      <div className="muted small-text">Personas con acceso:</div>
      <ul className="transfer-list">
        {people.map((p) => (
          <li key={p.userId}>
            <span className="grow">{p.displayName} <span className="muted small-text">@{p.username}</span></span>
            <span className="muted small-text">{memberName(p.memberId) ? `es “${memberName(p.memberId)}”` : 'sin indicar'}{p.role === 'owner' ? ' · creador' : ''}</span>
          </li>
        ))}
      </ul>

      <button className="primary" onClick={createInvite}>Invitar a alguien</button>
      {error && <p className="error">{error}</p>}
      {invite && (
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="code-box" aria-label="Código de invitación">{invite.code}</div>
          <p className="muted small-text">
            Válido 7 días y para una sola persona. Que abra <strong>{appUrl}</strong>, toque <strong>“Tengo un código”</strong> y cree su cuenta. Si ya tiene cuenta, usa “Unirme con código” en el selector de espacios.
          </p>
          <button
            onClick={() =>
              navigator.clipboard
                ?.writeText(inviteText)
                .then(() => setCopied(true))
                .catch(() => setError('No se pudo copiar; anota el código.'))
            }
          >
            {copied ? '✓ Mensaje copiado' : 'Copiar mensaje para enviar'}
          </button>
        </div>
      )}
    </div>
  );
}

/** Cuenta: usuario, contraseña y cerrar sesión. */
export function AccountPanel() {
  const sync = useSync()!;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  const pending = sync.status.pending;

  const change = async () => {
    setMsg('');
    try {
      const { token } = await sync.api.changePassword(current, next);
      setMsg('Contraseña cambiada.');
      setCurrent('');
      setNext('');
      sync.replaceToken(token);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="card">
      <h3>Tu cuenta</h3>
      <p>
        {sync.user.displayName} <span className="muted">@{sync.user.username}</span>
      </p>
      <p className="muted small-text">
        {sync.status.state === 'offline' ? 'Sin conexión con el servidor. ' : ''}
        {pending ? `${pending} cambio(s) pendientes de subir.` : 'Todo sincronizado.'}
      </p>
      <div className="row">
        <button onClick={() => setOpen(!open)}>Cambiar contraseña</button>
        <button className="danger" disabled={pending > 0} title={pending ? 'Espera a que se suban los cambios' : ''} onClick={() => void sync.logout()}>
          Cerrar sesión
        </button>
      </div>
      {pending > 0 && <p className="muted small-text">Para no perder datos, cerrar sesión se habilita cuando no queden cambios por subir.</p>}
      {open && (
        <div className="stack">
          <label>Contraseña actual
            <input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </label>
          <label>Nueva contraseña (mín. 8)
            <input id="pw-next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          </label>
          <button className="primary" disabled={!current || next.length < 8} onClick={change}>Guardar contraseña</button>
        </div>
      )}
      {msg && <p className="small-text">{msg}</p>}
    </div>
  );
}
