import { computeBalances, settleUp } from '../domain/balances';
import { formatMoney, uid } from '../domain/money';
import { monthOf, todayISO } from '../domain/monthly';
import type { Group } from '../domain/types';
import { useStore } from '../store';

export function Balances({ group, month }: { group: Group; month: string }) {
  const { dispatch } = useStore();
  const fmt = (c: number) => formatMoney(c, group.currency);
  const name = (id: string) => group.members.find((m) => m.id === id)?.name ?? '(eliminado)';
  const total = computeBalances(group);
  const monthly = computeBalances(group, (d) => monthOf(d) === month);
  const transfers = settleUp(total);
  const settlements = [...group.settlements].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <section className="stack">
      <div className="card">
        <h3>Saldo acumulado</h3>
        <p className="muted small-text">Positivo: le deben dinero · Negativo: debe dinero. Incluye todos los meses y pagos registrados.</p>
        <ul className="balance-list">
          {Object.entries(total).filter(([id, v]) => v !== 0 || !group.members.find((m) => m.id === id)?.archived).map(([id, v]) => (
            <li key={id}>
              <span>{name(id)}</span>
              <span className={v > 0 ? 'good' : v < 0 ? 'bad' : 'muted'}>{v > 0 ? '+' : ''}{fmt(v)}</span>
              <span className="muted small-text">este mes: {fmt(monthly[id] ?? 0)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="card">
        <h3>Cómo saldar cuentas</h3>
        {transfers.length === 0 ? (
          <p className="empty">✅ Todo saldado.</p>
        ) : (
          <>
            <p className="muted small-text">Mínimo número de pagos para quedar a cero ({transfers.length}).</p>
            <ul className="transfer-list">
              {transfers.map((t, i) => (
                <li key={i}>
                  <span><strong>{name(t.from)}</strong> → <strong>{name(t.to)}</strong></span>
                  <span>{fmt(t.amountCents)}</span>
                  <button
                    onClick={() =>
                      dispatch({ type: 'addSettlement', settlement: { id: uid(), from: t.from, to: t.to, amountCents: t.amountCents, date: todayISO() } })
                    }
                  >
                    Marcar pagado
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="card">
        <h3>Historial de pagos</h3>
        {settlements.length === 0 && <p className="empty">Aún no hay pagos registrados.</p>}
        <ul className="transfer-list">
          {settlements.map((s) => (
            <li key={s.id}>
              <span className="muted small-text">{s.date}</span>
              <span>{name(s.from)} → {name(s.to)}</span>
              <span>{fmt(s.amountCents)}</span>
              <button className="link-btn" onClick={() => dispatch({ type: 'removeSettlement', id: s.id })}>Deshacer</button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
