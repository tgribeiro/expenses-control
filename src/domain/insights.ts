import { computeBalances } from './balances';
import { debtDueInMonth, debtStatus, rentArrears } from './finance';
import { currencyUnit, formatMoney, sum } from './money';
import {
  averageOfPrevious,
  categoryTotal,
  daysInMonth,
  spendingInMonth,
  monthOf,
  summarizeMonth,
  todayISO,
  type MonthKey,
} from './monthly';
import type { Group } from './types';

export type Severity = 'alta' | 'media' | 'info';

export interface Insight {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  /** Ahorro mensual estimado si se aplica la recomendación. */
  savingsCents?: number;
}

export interface InsightOptions {
  /** Umbral de crecimiento vs. media para avisar (0.2 = +20%). */
  growthThreshold: number;
  /** Importe máximo de un "gasto hormiga" en céntimos. */
  smallExpenseCents: number;
  /** Nº mínimo de gastos pequeños para avisar. */
  smallExpenseMinCount: number;
  /** Ignorar variaciones absolutas menores que esto. */
  minRelevantCents: number;
}

export const DEFAULT_INSIGHT_OPTIONS: InsightOptions = {
  growthThreshold: 0.2,
  smallExpenseCents: 1000,
  smallExpenseMinCount: 6,
  minRelevantCents: 2000,
};

/** Escala aproximada de cada moneda respecto al euro, solo para ajustar umbrales. */
const CURRENCY_SCALE: Record<string, number> = {
  PYG: 10000, ARS: 1000, CLP: 1000, COP: 5000, UYU: 50, MXN: 20, BRL: 5, PEN: 4, BOB: 8, USD: 1, EUR: 1, GBP: 1,
};

export function defaultInsightOptions(currency: string): InsightOptions {
  const k = CURRENCY_SCALE[currency] ?? 1;
  return {
    ...DEFAULT_INSIGHT_OPTIONS,
    smallExpenseCents: DEFAULT_INSIGHT_OPTIONS.smallExpenseCents * k,
    minRelevantCents: DEFAULT_INSIGHT_OPTIONS.minRelevantCents * k,
  };
}

const SEVERITY_ORDER: Record<Severity, number> = { alta: 0, media: 1, info: 2 };

/**
 * Reglas de optimización. Cada regla es independiente y explicable:
 * el usuario siempre ve el porqué de cada recomendación.
 */
export function generateInsights(
  group: Group,
  month: MonthKey,
  today: string = todayISO(),
  opts: InsightOptions = defaultInsightOptions(group.currency),
): Insight[] {
  const fmt = (c: number) => formatMoney(c, group.currency);
  const out: Insight[] = [];
  const summary = summarizeMonth(group, month, today);
  const isCurrent = monthOf(today) === month;
  const exps = spendingInMonth(group, month);
  const unit = currencyUnit(group.currency);
  const debtCats = new Set(group.categories.filter((c) => c.kind === 'debt').map((c) => c.id));
  // Las cuotas de deudas no son gasto "optimizable": se analizan en sus propias reglas.
  const consumption = exps.filter((e) => !e.debtId);
  const catName = (id: string) => {
    const c = group.categories.find((x) => x.id === id);
    return c ? `${c.icon} ${c.name}` : 'Sin categoría';
  };

  // 1. Presupuestos superados o en riesgo
  for (const c of summary.byCategory) {
    if (!c.budget) continue;
    const spent = c.total;
    if (spent > c.budget) {
      out.push({
        id: `budget-over-${c.categoryId}`,
        severity: 'alta',
        title: `${catName(c.categoryId)}: presupuesto superado`,
        detail: `Llevas ${fmt(spent)} de ${fmt(c.budget)} (${Math.round((spent / c.budget) * 100)}%). Exceso: ${fmt(spent - c.budget)}.`,
        savingsCents: spent - c.budget,
      });
    } else if (isCurrent && summary.daysElapsed > 0) {
      const projected = projectCategory(group, month, c.categoryId, today);
      if (projected > c.budget) {
        out.push({
          id: `budget-risk-${c.categoryId}`,
          severity: 'media',
          title: `${catName(c.categoryId)}: en riesgo de superar el presupuesto`,
          detail: `A este ritmo cerrarás el mes en ~${fmt(projected)} (presupuesto ${fmt(c.budget)}). Para cumplirlo, no gastes más de ${fmt(Math.max(0, c.budget - spent))} el resto del mes.`,
          savingsCents: projected - c.budget,
        });
      }
    }
  }

  // 2. Categorías que crecen respecto a la media de los 3 meses anteriores
  for (const c of summary.byCategory) {
    if (debtCats.has(c.categoryId)) continue;
    const avg = averageOfPrevious(group, month, 3, (m) => categoryTotal(group, m, c.categoryId));
    if (avg <= 0) continue;
    const ref = isCurrent ? projectCategory(group, month, c.categoryId, today) : c.total;
    const diff = ref - avg;
    if (diff >= opts.minRelevantCents && diff / avg >= opts.growthThreshold) {
      out.push({
        id: `growth-${c.categoryId}`,
        severity: diff / avg >= 0.5 ? 'alta' : 'media',
        title: `${catName(c.categoryId)}: +${Math.round((diff / avg) * 100)}% sobre tu media`,
        detail: `${isCurrent ? 'Proyección' : 'Gasto'} del mes: ${fmt(ref)} frente a una media de ${fmt(avg)} en los meses anteriores.`,
        savingsCents: diff,
      });
    }
  }

  // 3. Gastos hormiga: muchos gastos pequeños que suman bastante
  const small = consumption.filter((e) => e.amountCents <= opts.smallExpenseCents && !e.recurring);
  if (small.length >= opts.smallExpenseMinCount) {
    const total = sum(small.map((e) => e.amountCents));
    const byCat = new Map<string, number>();
    for (const e of small) byCat.set(e.categoryId, (byCat.get(e.categoryId) ?? 0) + e.amountCents);
    const top = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
    out.push({
      id: 'small-expenses',
      severity: total >= summary.total * 0.1 ? 'media' : 'info',
      title: `Gastos hormiga: ${small.length} compras pequeñas suman ${fmt(total)}`,
      detail: `Son el ${pct(total, summary.total)} del gasto del mes; la mayoría en ${catName(top[0])}. Reducirlas a la mitad ahorraría ~${fmt(Math.round(total / 2))}/mes.`,
      savingsCents: Math.round(total / 2),
    });
  }

  // 4. Gastos fijos / suscripciones
  const recurring = exps.filter((e) => e.recurring);
  if (recurring.length > 0 && summary.total > 0) {
    const share = summary.recurringTotal / summary.total;
    const discretionary = recurring.filter((e) => !group.categories.find((c) => c.id === e.categoryId)?.essential);
    const discTotal = sum(discretionary.map((e) => e.amountCents));
    out.push({
      id: 'recurring',
      severity: share > 0.6 && discTotal > 0 ? 'media' : 'info',
      title: `Gastos fijos: ${fmt(summary.recurringTotal)} (${pct(summary.recurringTotal, summary.total)} del mes)`,
      detail:
        discretionary.length > 0
          ? `Revisa los fijos no esenciales: ${discretionary.map((e) => `${e.description} (${fmt(e.amountCents)})`).join(', ')}. Cancelar o compartir uno de ellos es ahorro garantizado cada mes.`
          : 'Todos tus gastos fijos son esenciales. Compara tarifas (luz, internet, seguros) una vez al año.',
      savingsCents: discTotal > 0 ? Math.min(...discretionary.map((e) => e.amountCents)) : undefined,
    });
  }

  // 5. Gasto total vs. media histórica
  if (summary.avgPrev3 > 0) {
    const ref = isCurrent ? summary.projection : summary.total;
    const diff = ref - summary.avgPrev3;
    if (Math.abs(diff) >= opts.minRelevantCents) {
      out.push({
        id: 'total-trend',
        severity: diff > 0 && diff / summary.avgPrev3 >= opts.growthThreshold ? 'media' : 'info',
        title: diff > 0 ? `El mes va ${pct(diff, summary.avgPrev3)} por encima de tu media` : `¡Bien! Vas ${pct(-diff, summary.avgPrev3)} por debajo de tu media`,
        detail: `${isCurrent ? 'Proyección' : 'Total'}: ${fmt(ref)} · Media de los meses anteriores: ${fmt(summary.avgPrev3)}.`,
      });
    }
  }

  // 6. Desequilibrio de pagos dentro del grupo
  const balances = computeBalances(group);
  const maxAbs = Math.max(0, ...Object.values(balances).map(Math.abs));
  if (maxAbs >= opts.minRelevantCents * 5) {
    out.push({
      id: 'imbalance',
      severity: 'info',
      title: 'Hay deudas pendientes en el grupo',
      detail: `El saldo más alto pendiente es de ${fmt(maxAbs)}. Saldad cuentas en la pestaña "Saldos" para evitar que se acumule.`,
    });
  }

  // 7. Gasto más grande del mes
  if (exps.length >= 3) {
    const top = [...consumption].filter((e) => !e.recurring).sort((a, b) => b.amountCents - a.amountCents)[0];
    if (top && top.amountCents >= summary.total * 0.25) {
      out.push({
        id: 'top-expense',
        severity: 'info',
        title: `Un solo gasto supone el ${pct(top.amountCents, summary.total)} del mes`,
        detail: `"${top.description}" (${fmt(top.amountCents)}). Si es puntual, considera prorratearlo o planificarlo con un presupuesto específico.`,
      });
    }
  }

  // 8. Categorías sin presupuesto con gasto relevante
  const noBudget = summary.byCategory.filter((c) => !debtCats.has(c.categoryId) && !c.budget && c.total >= summary.total * 0.15 && c.total > 0);
  for (const c of noBudget) {
    out.push({
      id: `no-budget-${c.categoryId}`,
      severity: 'info',
      title: `${catName(c.categoryId)} no tiene presupuesto`,
      detail: `Representa el ${pct(c.total, summary.total)} del mes. Fijar un límite (p. ej. ${fmt(roundTo(c.total * 0.9, opts.minRelevantCents / 4))}) ayuda a controlarla.`,
    });
  }

  // 9. Alquileres atrasados
  for (const r of group.rentals) {
    const arrears = rentArrears(group, r, today);
    if (arrears.length === 0) continue;
    const owed = sum(arrears.map((a) => a.expected - a.collected));
    out.push({
      id: `rent-arrears-${r.id}`,
      severity: 'alta',
      title: `🏘️ ${r.name}: ${arrears.length} ${arrears.length === 1 ? 'mes' : 'meses'} de alquiler sin cobrar`,
      detail: `${r.tenant || 'El inquilino'} debe ${fmt(owed)} (${arrears.map((a) => a.month).join(', ')}). Reclamad el pago y registradlo en la pestaña "Alquiler".`,
    });
  }

  // 10. Deudas con cuotas vencidas / préstamos que no nos devuelven
  for (const d of group.debts) {
    const st = debtStatus(group, d, today, unit);
    if (st.overdueInstallments === 0) continue;
    out.push({
      id: `debt-overdue-${d.id}`,
      severity: d.direction === 'owe' ? 'alta' : 'media',
      title:
        d.direction === 'owe'
          ? `💳 ${d.name}: ${st.overdueInstallments} cuota(s) vencida(s)`
          : `🤝 ${d.name}: ${d.counterparty || 'el deudor'} va atrasado`,
      detail:
        d.direction === 'owe'
          ? `Hay ${fmt(st.overdueCents)} vencidos con ${d.counterparty || 'el acreedor'}. Pagarlo cuanto antes evita intereses por mora.`
          : `Debería haber devuelto ${fmt(st.overdueCents)} más a esta fecha. Quedan ${fmt(st.remainingCents)} por cobrar.`,
    });
  }

  // 11. Peso de las deudas sobre los ingresos/gastos del mes
  const due = debtDueInMonth(group, month, unit);
  if (due > 0) {
    const base = summary.incomeTotal > 0 ? summary.incomeTotal : 0;
    const ratio = base > 0 ? due / base : 0;
    out.push({
      id: 'debt-burden',
      severity: ratio > 0.4 ? 'media' : 'info',
      title: `Cuotas de deudas del mes: ${fmt(due)}`,
      detail:
        base > 0
          ? `Equivalen al ${pct(due, base)} de lo cobrado este mes. ${ratio > 0.4 ? 'Es un peso alto: si podéis, adelantad pagos a la deuda con mayor interés o renegociad el plazo.' : 'Es un nivel manejable.'}`
          : 'Planificad este importe a principio de mes para no tener que tirar de otros fondos.',
    });
  }

  // 12. Cuánto cubre el alquiler de los gastos
  if (summary.rentIncome > 0 && summary.total > 0) {
    out.push({
      id: 'rent-coverage',
      severity: 'info',
      title: `El alquiler cobrado cubre el ${pct(summary.rentIncome, summary.total)} de los gastos del mes`,
      detail: `Cobrado: ${fmt(summary.rentIncome)} · Gastos: ${fmt(summary.total)} · Balance neto: ${fmt(summary.net)}.`,
    });
  }

  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || (b.savingsCents ?? 0) - (a.savingsCents ?? 0));
}

export function potentialSavings(insights: Insight[]): number {
  // Evita contar dos veces la misma categoría (presupuesto + crecimiento).
  const byKey = new Map<string, number>();
  for (const i of insights) {
    if (!i.savingsCents) continue;
    const key = i.id.replace(/^(budget-over|budget-risk|growth)-/, 'cat-');
    byKey.set(key, Math.max(byKey.get(key) ?? 0, i.savingsCents));
  }
  return sum([...byKey.values()]);
}

function projectCategory(group: Group, month: MonthKey, categoryId: string, today: string): number {
  const exps = spendingInMonth(group, month).filter((e) => e.categoryId === categoryId);
  const fixed = sum(exps.filter((e) => e.recurring).map((e) => e.amountCents));
  const variable = sum(exps.filter((e) => !e.recurring).map((e) => e.amountCents));
  const days = Number(today.slice(8, 10));
  return fixed + Math.round((variable / Math.max(1, days)) * daysInMonth(month));
}

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '0%');
const roundTo = (v: number, step: number) => Math.max(step, Math.round(v / step) * step);
