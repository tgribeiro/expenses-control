import { useState } from 'react';
import { Balances } from './components/Balances';
import { Modal } from './components/common';
import { Debts } from './components/Debts';
import { Expenses } from './components/Expenses';
import { InboxButton, InboxModal, useInbox } from './components/Inbox';
import { Insights } from './components/Insights';
import { MyPart } from './components/MyPart';
import { Onboarding } from './components/Onboarding';
import { Rentals } from './components/Rentals';
import { Settings } from './components/Settings';
import { Summary } from './components/Summary';
import { SyncBadge, WhoAmIBanner } from './components/SyncWidgets';
import { monthLabel, monthOf, shiftMonth, todayISO } from './domain/monthly';
import { isPersonal } from './domain/types';
import { useStore } from './store';
import { useSync } from './sync/SyncContext';

const TABS = [
  { id: 'summary', label: 'Resumen', icon: '📊' },
  { id: 'mine', label: 'Mi parte', icon: '🙋' },
  { id: 'expenses', label: 'Gastos', icon: '🧾' },
  { id: 'debts', label: 'Deudas', icon: '💳' },
  { id: 'rentals', label: 'Alquiler', icon: '🏘️' },
  { id: 'balances', label: 'Saldos', icon: '⚖️' },
  { id: 'insights', label: 'Optimizar', icon: '💡' },
] as const;
type Tab = (typeof TABS)[number]['id'] | 'settings';

export default function App() {
  const { state, group, dispatch } = useStore();
  const sync = useSync();
  const [tab, setTab] = useState<Tab>('summary');
  const [month, setMonth] = useState(monthOf(todayISO()));
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const inbox = useInbox();

  // En modo servidor, esperar la primera sincronización antes de ofrecer crear un espacio.
  if (!group && sync && !sync.status.lastSync && sync.status.state !== 'offline' && sync.status.state !== 'error')
    return <div className="splash">Sincronizando…</div>;
  if (!group || creating)
    return (
      <>
        <Onboarding onDone={() => setCreating(false)} canCancel={!!group} defaultName={sync?.user.displayName} onJoin={sync ? () => setJoining(true) : undefined} />
        {joining && <JoinModal onClose={() => setJoining(false)} onJoined={() => { setJoining(false); setCreating(false); }} />}
      </>
    );

  const personal = state.groups.filter((g) => isPersonal(g));
  const shared = state.groups.filter((g) => !isPersonal(g));
  // "Mi parte" solo tiene sentido con más de un espacio.
  const hasMine = state.groups.length > 1;
  const hidden = (t: Tab) => (t === 'balances' && isPersonal(group)) || (t === 'mine' && !hasMine);
  const visibleTab = hidden(tab) ? 'summary' : tab;
  const openGroup = (id: string) => {
    dispatch({ type: 'selectGroup', id });
    setTab('summary');
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">💸 <span className="brand-text">Gastos Compartidos</span></div>
        <select
          className="group-select"
          aria-label="Espacio"
          value={group.id}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '__new') setCreating(true);
            else if (v === '__join') setJoining(true);
            else dispatch({ type: 'selectGroup', id: v });
          }}
        >
          {personal.length > 0 && (
            <optgroup label="👤 Personales">
              {personal.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </optgroup>
          )}
          {shared.length > 0 && (
            <optgroup label="👥 Compartidos">
              {shared.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </optgroup>
          )}
          <optgroup label="Más">
            <option value="__new">+ Nuevo espacio…</option>
            {sync && <option value="__join">+ Unirme con código…</option>}
          </optgroup>
        </select>
        {sync && <InboxButton count={inbox.items.length} onClick={() => setInboxOpen(true)} />}
        {sync && <SyncBadge />}
        <button className={`icon-btn ${tab === 'settings' ? 'active' : ''}`} aria-label="Ajustes" onClick={() => setTab(tab === 'settings' ? 'summary' : 'settings')}>⚙️</button>
      </header>

      {sync && !isPersonal(group) && visibleTab !== 'mine' && <WhoAmIBanner group={group} />}

      {visibleTab !== 'settings' && (
        <div className="month-nav">
          <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mes anterior">‹</button>
          <strong>{monthLabel(month)}</strong>
          <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Mes siguiente">›</button>
          {month !== monthOf(todayISO()) && (
            <button className="link-btn" onClick={() => setMonth(monthOf(todayISO()))}>Hoy</button>
          )}
        </div>
      )}

      <main className="content">
        {visibleTab === 'summary' && <Summary group={group} month={month} />}
        {visibleTab === 'mine' && <MyPart month={month} onOpenGroup={openGroup} />}
        {visibleTab === 'expenses' && <Expenses group={group} month={month} />}
        {visibleTab === 'debts' && <Debts group={group} month={month} />}
        {visibleTab === 'rentals' && <Rentals group={group} month={month} />}
        {visibleTab === 'balances' && <Balances group={group} month={month} />}
        {visibleTab === 'insights' && <Insights group={group} month={month} />}
        {visibleTab === 'settings' && <Settings group={group} inboxHasToken={inbox.hasToken} onInboxChanged={inbox.refresh} />}
      </main>

      <nav className="tabs">
        {TABS.filter((t) => !hidden(t.id)).map((t) => (
          <button key={t.id} className={visibleTab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            <span>{t.icon}</span>
            {t.label}
          </button>
        ))}
      </nav>

      {joining && <JoinModal onClose={() => setJoining(false)} onJoined={() => setJoining(false)} />}
      {inboxOpen && <InboxModal items={inbox.items} onClose={() => setInboxOpen(false)} onResolved={inbox.remove} />}
    </div>
  );
}

function JoinModal({ onClose, onJoined }: { onClose: () => void; onJoined: () => void }) {
  const sync = useSync()!;
  const { dispatch } = useStore();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const join = async () => {
    setBusy(true);
    setError('');
    try {
      const c = code.trim().toUpperCase();
      const { groupId } = await sync.api.join(c.includes('-') ? c : `${c.slice(0, 4)}-${c.slice(4)}`);
      await sync.engine.syncNow();
      dispatch({ type: 'selectGroup', id: groupId });
      onJoined();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Unirme a un espacio" onClose={onClose}>
      <label>Código de invitación
        <input id="join-code" autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX" autoCapitalize="characters" />
      </label>
      {error && <p className="error">{error}</p>}
      <div className="row end">
        <button onClick={onClose}>Cancelar</button>
        <button className="primary" disabled={busy || code.trim().length < 8} onClick={join}>{busy ? 'Uniendo…' : 'Unirme'}</button>
      </div>
    </Modal>
  );
}
