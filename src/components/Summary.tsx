import { formatMoney } from '../domain/money';
import { monthLabel, monthOf, monthlyTrend, summarizeMonth, todayISO } from '../domain/monthly';
import { isPersonal, type Group } from '../domain/types';

export function Summary({ group, month }: { group: Group; month: string }) {
  const s = summarizeMonth(group, month);
  const fmt = (c: number) => formatMoney(c, group.currency);
  const isCurrent = monthOf(todayISO()) === month;
  const trend = monthlyTrend(group, month, 6);
  const maxTrend = Math.max(1, ...trend.map((t) => t.total));
  const cats = s.byCategory.filter((c) => c.total > 0 || c.budget);
  const delta = s.prevTotal > 0 ? (s.total - s.prevTotal) / s.prevTotal : null;

  return (
    <section className="stack">
      <div className="kpis">
        <Kpi label="Gastado" value={fmt(s.total)} sub={`${s.count} gastos`} />
        {isCurrent && <Kpi label="Proyección fin de mes" value={fmt(s.projection)} sub={`día ${s.daysElapsed}`} />}
        <Kpi
          label="Mes anterior"
          value={fmt(s.prevTotal)}
          sub={delta === null ? '—' : `${delta >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(delta * 100))}%`}
          tone={delta === null ? undefined : delta > 0.05 ? 'bad' : delta < -0.05 ? 'good' : undefined}
        />
        <Kpi label="Gastos fijos" value={fmt(s.recurringTotal)} sub={s.total ? `${Math.round((s.recurringTotal / s.total) * 100)}% del total` : '—'} />
        {(s.incomeTotal > 0 || group.rentals.length > 0) && (
          <>
            <Kpi label="Ingresos (alquiler y cobros)" value={fmt(s.incomeTotal)} sub={s.rentIncome ? `alquiler: ${fmt(s.rentIncome)}` : 'sin cobros aún'} tone="good" />
            <Kpi label="Balance neto" value={fmt(s.net)} sub="ingresos − gastos" tone={s.net >= 0 ? 'good' : 'bad'} />
          </>
        )}
        {s.debtPayments > 0 && <Kpi label="Cuotas de deudas pagadas" value={fmt(s.debtPayments)} sub={s.total ? `${Math.round((s.debtPayments / s.total) * 100)}% del gasto` : ''} />}
      </div>

      <div className="card">
        <h3>Por categoría</h3>
        {cats.length === 0 && <p className="empty">Sin datos este mes.</p>}
        {cats.map((c) => {
          const cat = group.categories.find((x) => x.id === c.categoryId);
          const ref = c.budget ?? Math.max(...cats.map((x) => x.total), 1);
          const ratio = c.total / ref;
          const tone = c.budget ? (ratio > 1 ? 'bad' : ratio > 0.85 ? 'warn' : 'good') : 'neutral';
          return (
            <div className="bar-row" key={c.categoryId}>
              <div className="bar-label">
                <span>{cat?.icon} {cat?.name ?? 'Sin categoría'}</span>
                <span className="muted">
                  {fmt(c.total)}
                  {c.budget ? ` / ${fmt(c.budget)}` : ''}
                </span>
              </div>
              <div className="bar"><div className={`fill ${tone}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} /></div>
            </div>
          );
        })}
      </div>

      {!isPersonal(group) && (
      <div className="card">
        <h3>Por persona</h3>
        <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Persona</th><th>Pagó</th><th>Le corresponde</th><th>Diferencia</th></tr>
          </thead>
          <tbody>
            {s.byMember.filter((m) => m.paid || m.share || !group.members.find((x) => x.id === m.memberId)?.archived).map((m) => {
              const diff = m.paid - m.share;
              return (
                <tr key={m.memberId}>
                  <td>{group.members.find((x) => x.id === m.memberId)?.name ?? '(eliminado)'}</td>
                  <td>{fmt(m.paid)}</td>
                  <td>{fmt(m.share)}</td>
                  <td className={diff > 0 ? 'good' : diff < 0 ? 'bad' : ''}>{diff > 0 ? '+' : ''}{fmt(diff)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        <p className="muted small-text">"Le corresponde" es su parte real del gasto del mes según los repartos.</p>
      </div>
      )}

      <div className="card">
        <h3>Evolución (6 meses)</h3>
        <div className="trend">
          {trend.map((t) => (
            <div key={t.month} className={`trend-col ${t.month === month ? 'current' : ''}`} title={`${monthLabel(t.month)}: ${fmt(t.total)}`}>
              <span className="trend-val">{t.total ? compact(t.total, group.currency) : ''}</span>
              <div className="trend-bar" style={{ height: `${(t.total / maxTrend) * 100}%` }} />
              <span className="trend-lbl">{monthLabel(t.month).slice(0, 3)}</span>
            </div>
          ))}
        </div>
        {s.avgPrev3 > 0 && <p className="muted small-text">Media de los 3 meses anteriores: {fmt(s.avgPrev3)}</p>}
      </div>
    </section>
  );
}

/** Importe abreviado para gráficos: 12,3 M / 850 k. */
function compact(cents: number, _currency: string): string {
  return new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1 }).format(cents / 100);
}

export function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="kpi card">
      <div className="muted small-text">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className={`small-text ${tone ?? 'muted'}`}>{sub}</div>}
    </div>
  );
}
