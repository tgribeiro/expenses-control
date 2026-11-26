import { generateInsights, potentialSavings } from '../domain/insights';
import { formatMoney } from '../domain/money';
import type { Group } from '../domain/types';

const ICON = { alta: '🔴', media: '🟠', info: '🔵' } as const;

export function Insights({ group, month }: { group: Group; month: string }) {
  const insights = generateInsights(group, month);
  const savings = potentialSavings(insights);
  const fmt = (c: number) => formatMoney(c, group.currency);

  return (
    <section className="stack">
      <div className="card highlight">
        <div className="muted small-text">Ahorro potencial estimado este mes</div>
        <div className="kpi-value">{fmt(savings)}</div>
        <div className="muted small-text">Suma de las recomendaciones con ahorro cuantificable (sin contar dos veces la misma categoría).</div>
      </div>
      {insights.length === 0 && <p className="empty">Sin recomendaciones por ahora. Registra más gastos y define presupuestos en Ajustes.</p>}
      {insights.map((i) => (
        <article key={i.id} className={`card insight ${i.severity}`}>
          <div className="insight-head">
            <span>{ICON[i.severity]}</span>
            <strong className="grow">{i.title}</strong>
            {i.savingsCents ? <span className="badge good">−{fmt(i.savingsCents)}</span> : null}
          </div>
          <p>{i.detail}</p>
        </article>
      ))}
    </section>
  );
}
