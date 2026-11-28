import { useState } from 'react';
import { Balances } from './components/Balances';
import { Debts } from './components/Debts';
import { Rentals } from './components/Rentals';
import { Expenses } from './components/Expenses';
import { Insights } from './components/Insights';
import { Onboarding } from './components/Onboarding';
import { Settings } from './components/Settings';
import { Summary } from './components/Summary';
import { monthLabel, monthOf, shiftMonth, todayISO } from './domain/monthly';
import { useStore } from './store';

const TABS = [
  { id: 'summary', label: 'Resumen', icon: '📊' },
  { id: 'expenses', label: 'Gastos', icon: '🧾' },
  { id: 'debts', label: 'Deudas', icon: '💳' },
  { id: 'rentals', label: 'Alquiler', icon: '🏘️' },
  { id: 'balances', label: 'Saldos', icon: '⚖️' },
  { id: 'insights', label: 'Optimizar', icon: '💡' },
] as const;
type Tab = (typeof TABS)[number]['id'] | 'settings';

export default function App() {
  const { state, group, dispatch } = useStore();
  const [tab, setTab] = useState<Tab>('summary');
  const [month, setMonth] = useState(monthOf(todayISO()));
  const [creating, setCreating] = useState(false);

  if (!group || creating) return <Onboarding onDone={() => setCreating(false)} canCancel={!!group} />;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">💸 <span className="brand-text">Gastos Compartidos</span></div>
        <select
          className="group-select"
          value={group.id}
          onChange={(e) => (e.target.value === '__new' ? setCreating(true) : dispatch({ type: 'selectGroup', id: e.target.value }))}
        >
          {state.groups.map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
          <option value="__new">+ Nuevo grupo…</option>
        </select>
        <button className={`icon-btn ${tab === 'settings' ? 'active' : ''}`} aria-label="Ajustes" onClick={() => setTab(tab === 'settings' ? 'summary' : 'settings')}>⚙️</button>
      </header>

      {tab !== 'settings' && (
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
        {tab === 'summary' && <Summary group={group} month={month} />}
        {tab === 'expenses' && <Expenses group={group} month={month} />}
        {tab === 'debts' && <Debts group={group} month={month} />}
        {tab === 'rentals' && <Rentals group={group} month={month} />}
        {tab === 'balances' && <Balances group={group} month={month} />}
        {tab === 'insights' && <Insights group={group} month={month} />}
        {tab === 'settings' && <Settings group={group} />}
      </main>

      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            <span>{t.icon}</span>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
