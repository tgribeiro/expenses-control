import { useState } from 'react';
import { uid } from '../domain/money';
import { activeMembers, type Group } from '../domain/types';
import { useStore } from '../store';
import { useSync } from '../sync/SyncContext';

/** Estado de la sincronización en la cabecera; tocarlo fuerza una sincronización. */
export function SyncBadge() {
  const sync = useSync();
  if (!sync) return null;
  const { state, pending, message } = sync.status;
  const icon = state === 'syncing' ? '⟳' : state === 'offline' ? '⚠' : state === 'error' ? '⚠' : pending ? '↑' : '✓';
  const label =
    state === 'syncing'
      ? 'Sincronizando'
      : state === 'offline'
        ? `Sin conexión${pending ? `: ${pending} cambio(s) por subir` : ''}`
        : state === 'error'
          ? `Error al sincronizar: ${message ?? ''}`
          : pending
            ? `${pending} cambio(s) por subir`
            : 'Todo sincronizado';
  return (
    <button className={`icon-btn sync-badge ${state} ${pending ? 'has-pending' : ''}`} aria-label={label} title={label} onClick={() => void sync.engine.syncNow()}>
      {icon}
    </button>
  );
}

/** En un espacio compartido, pide al usuario que indique qué persona es (para "pagado por" por defecto). */
export function WhoAmIBanner({ group }: { group: Group }) {
  const sync = useSync();
  const { dispatch } = useStore();
  const [choice, setChoice] = useState('');
  if (!sync || sync.engine.memberIdFor(group.id) || !sync.status.lastSync || group.members.length === 0 && group.name === 'Sin nombre') return null;

  const link = async (memberId: string) => {
    sync.engine.setMemberIdLocally(group.id, memberId);
    await sync.api.setMe(group.id, memberId).catch(() => undefined);
  };
  const addMe = () => {
    const id = uid();
    dispatch({ type: 'addMember', name: sync.user.displayName, id });
    void link(id);
  };
  const members = activeMembers(group);

  return (
    <div className="card banner">
      <strong>¿Quién eres en “{group.name}”?</strong>
      <p className="muted small-text">Así tus gastos se registran a tu nombre por defecto.</p>
      <div className="row tight">
        <select className="grow" aria-label="Elige tu persona" value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="">Elegir…</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <button className="primary" disabled={!choice} onClick={() => void link(choice)}>Soy yo</button>
      </div>
      <button className="link-btn" onClick={addMe}>No estoy en la lista: añadirme como “{sync.user.displayName}”</button>
    </div>
  );
}
