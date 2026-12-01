import { useState } from 'react';
import { formatMoney } from '../domain/money';
import { expensesInMonth, monthOf, shiftMonth, todayISO } from '../domain/monthly';
import type { Expense, Group } from '../domain/types';
import { useStore } from '../store';
import { ExpenseForm } from './ExpenseForm';

export function Expenses({ group, month }: { group: Group; month: string }) {
  const { dispatch } = useStore();
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const [filter, setFilter] = useState('');
  const [cat, setCat] = useState('');

  const list = expensesInMonth(group, month)
    .filter((e) => (!cat || e.categoryId === cat) && e.description.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date));
  const prev = shiftMonth(month, -1);
  const prevRecurring = expensesInMonth(group, prev).filter((e) => e.recurring);
  const thisRecurring = new Set(expensesInMonth(group, month).filter((e) => e.recurring).map((e) => e.description.toLowerCase()));
  const missingRecurring = prevRecurring.filter((e) => !thisRecurring.has(e.description.toLowerCase()));

  const name = (id: string) => group.members.find((m) => m.id === id)?.name ?? '¿?';
  const category = (id: string) => group.categories.find((c) => c.id === id);
  const today = todayISO();
  const defaultDate = monthOf(today) === month ? today : `${month}-01`;

  return (
    <section>
      <div className="row">
        <button className="primary" onClick={() => setEditing('new')}>+ Añadir gasto</button>
        {missingRecurring.length > 0 && (
          <button onClick={() => dispatch({ type: 'copyRecurring', fromMonth: prev, toMonth: month })}>
            ↻ Copiar {missingRecurring.length} gasto(s) fijo(s) del mes anterior
          </button>
        )}
      </div>
      <div className="row filters">
        <input placeholder="Buscar…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Todas las categorías</option>
          {group.categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
        </select>
      </div>

      {list.length === 0 ? (
        <p className="empty">No hay gastos este mes.</p>
      ) : (
        <ul className="expense-list">
          {list.map((e) => {
            const c = category(e.categoryId);
            return (
              <li key={e.id} onClick={() => setEditing(e)}>
                <span className="cat-icon">{c?.icon ?? '❓'}</span>
                <div className="grow">
                  <div className="title">
                    {e.description} {e.recurring && <span className="badge">fijo</span>} {e.debtId && <span className="badge">deuda</span>}
                  </div>
                  <div className="muted small-text">
                    {e.date.slice(8, 10)}/{e.date.slice(5, 7)} · pagó {name(e.paidBy)} · {e.splitMode === 'equal' ? `entre ${e.splits.length}` : 'reparto personalizado'}
                  </div>
                </div>
                <strong>{formatMoney(e.amountCents, group.currency)}</strong>
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <ExpenseForm
          group={group}
          initial={editing === 'new' ? undefined : editing}
          defaultDate={defaultDate}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}
