import { useContext } from 'react';
import { myMonth } from '../domain/mine';
import { formatMoney } from '../domain/money';
import { isPersonal } from '../domain/types';
import { useStore } from '../store';
import { useSync } from '../sync/SyncContext';
import { MeContext } from './common';
import { Kpi } from './Summary';

/** "Mi parte": lo mío en todos los espacios, personales y compartidos. */
export function MyPart({ month, onOpenGroup }: { month: string; onOpenGroup: (groupId: string) => void }) {
  const { state } = useStore();
  const memberIdFor = useContext(MeContext);
  const sync = useSync();
  const { parts, totals, unknown } = myMonth(state.groups, memberIdFor, month);

  return (
    <section className="stack">
      <p className="muted small-text">
        Tu parte real del gasto en todos tus espacios: en los compartidos cuenta solo lo que te toca según cada reparto, no el total.
      </p>

      {totals.length === 0 && <p className="empty">Todavía no hay espacios donde sepamos qué persona eres.</p>}

      {totals.map((t) => {
        const fmt = (c: number) => formatMoney(c, t.currency);
        const delta = t.prevSpent > 0 ? (t.spent - t.prevSpent) / t.prevSpent : null;
        const maxCat = Math.max(1, ...t.byCategory.map((c) => c.total));
        const rows = parts.filter((p) => p.currency === t.currency);
        const hasShared = rows.some((p) => !p.personal);
        return (
          <div className="stack" key={t.currency}>
            {totals.length > 1 && <h3 className="section-title">En {t.currency}</h3>}
            <div className="kpis">
              <Kpi label="Mi gasto del mes" value={fmt(t.spent)} sub={`${rows.length} espacio${rows.length === 1 ? '' : 's'}`} />
              <Kpi
                label="Mes anterior"
                value={fmt(t.prevSpent)}
                sub={delta === null ? '—' : `${delta >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(delta * 100))}%`}
                tone={delta === null ? undefined : delta > 0.05 ? 'bad' : delta < -0.05 ? 'good' : undefined}
              />
              <Kpi label="Pagué de mi bolsillo" value={fmt(t.paid)} sub="este mes, en todos los espacios" />
              {t.income > 0 && <Kpi label="Mis ingresos" value={fmt(t.income)} sub="mi parte de alquileres y cobros" tone="good" />}
              {hasShared && (
                <Kpi
                  label={t.balance >= 0 ? 'Me deben (total)' : 'Debo (total)'}
                  value={fmt(Math.abs(t.balance))}
                  sub="saldo acumulado en compartidos"
                  tone={t.balance > 0 ? 'good' : t.balance < 0 ? 'bad' : undefined}
                />
              )}
            </div>

            <div className="card">
              <h3>Por espacio</h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Espacio</th><th>Mi parte</th><th>Pagué</th>{hasShared && <th>Saldo</th>}</tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr key={p.groupId} className="clickable" onClick={() => onOpenGroup(p.groupId)} title="Abrir este espacio">
                        <td>{p.personal ? '👤' : '👥'} {p.groupName}</td>
                        <td>{fmt(p.spent)}</td>
                        <td>{fmt(p.paid)}</td>
                        {hasShared && (
                          <td className={p.balance > 0 ? 'good' : p.balance < 0 ? 'bad' : 'muted'}>
                            {p.personal ? '—' : `${p.balance > 0 ? '+' : ''}${fmt(p.balance)}`}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {hasShared && <p className="muted small-text">Saldo positivo: te deben · negativo: debes. Toca un espacio para abrirlo.</p>}
            </div>

            <div className="card">
              <h3>Por categoría</h3>
              {t.byCategory.length === 0 && <p className="empty">Sin gastos tuyos este mes.</p>}
              {t.byCategory.map((c) => (
                <div className="bar-row" key={c.name}>
                  <div className="bar-label">
                    <span>{c.icon} {c.name}</span>
                    <span className="muted">{fmt(c.total)}</span>
                  </div>
                  <div className="bar"><div className="fill neutral" style={{ width: `${(c.total / maxCat) * 100}%` }} /></div>
                </div>
              ))}
              {totals.length === 1 || <p className="muted small-text">Las categorías con el mismo nombre en distintos espacios se suman juntas.</p>}
            </div>
          </div>
        );
      })}

      {unknown.length > 0 && (
        <div className="card">
          <h3>No incluidos</h3>
          <p className="muted small-text">
            {sync
              ? 'En estos espacios aún no indicaste qué persona eres. Ábrelo y elige "Soy yo" en el aviso de arriba.'
              : 'En modo local la app no sabe qué persona eres en los espacios compartidos, así que no se pueden sumar.'}
          </p>
          <ul className="plain-list">
            {unknown.map((g) => (
              <li key={g.id}>
                {sync ? <button className="link-btn" onClick={() => onOpenGroup(g.id)}>{isPersonal(g) ? '👤' : '👥'} {g.name}</button> : g.name}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
