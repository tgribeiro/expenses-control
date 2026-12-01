import { currencyUnit, sum } from './money';
import { computeShares } from './split';
import type { Expense, Group, ID, Income } from './types';

/** 'YYYY-MM' */
export type MonthKey = string;

export const monthOf = (date: string): MonthKey => date.slice(0, 7);

export function todayISO(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function shiftMonth(month: MonthKey, delta: number): MonthKey {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function daysInMonth(month: MonthKey): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthLabel(month: MonthKey): string {
  const [y, m] = month.split('-').map(Number);
  const s = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('es', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const expensesInMonth = (group: Group, month: MonthKey): Expense[] =>
  group.expenses.filter((e) => monthOf(e.date) === month);

/**
 * Gasto real del mes: excluye el dinero prestado a terceros (no es consumo, se recupera).
 * Sigue contando para los saldos entre miembros.
 */
export function spendingInMonth(group: Group, month: MonthKey): Expense[] {
  const lent = new Set(group.debts.filter((d) => d.direction === 'lent').map((d) => d.id));
  return expensesInMonth(group, month).filter((e) => !(e.debtId && lent.has(e.debtId)));
}

export const incomesInMonth = (group: Group, month: MonthKey): Income[] =>
  group.incomes.filter((i) => monthOf(i.date) === month);

export const monthTotal = (group: Group, month: MonthKey): number =>
  sum(spendingInMonth(group, month).map((e) => e.amountCents));

export interface CategorySummary {
  categoryId: ID;
  total: number;
  count: number;
  budget?: number;
}

export interface MemberSummary {
  memberId: ID;
  /** Lo que ha pagado de su bolsillo. */
  paid: number;
  /** Lo que realmente le corresponde (su consumo). */
  share: number;
}

export interface MonthSummary {
  month: MonthKey;
  total: number;
  count: number;
  recurringTotal: number;
  byCategory: CategorySummary[];
  byMember: MemberSummary[];
  dailyAvg: number;
  /** Proyección a fin de mes (solo si es el mes en curso). */
  projection: number;
  daysElapsed: number;
  prevTotal: number;
  /** Media de los 3 meses anteriores con gasto. */
  avgPrev3: number;
  /** Ingresos del mes (alquileres cobrados, devoluciones de préstamos). */
  incomeTotal: number;
  rentIncome: number;
  /** Cuotas de deudas pagadas en el mes. */
  debtPayments: number;
  /** Ingresos − gastos. */
  net: number;
}

/** Días transcurridos del mes respecto a `today` (mes pasado = completo, futuro = 0). */
export function elapsedDays(month: MonthKey, today: string): number {
  const cur = monthOf(today);
  if (month < cur) return daysInMonth(month);
  if (month > cur) return 0;
  return Number(today.slice(8, 10));
}

export function averageOfPrevious(group: Group, month: MonthKey, n: number, pick: (m: MonthKey) => number): number {
  const vals: number[] = [];
  for (let k = 1; k <= n; k++) {
    const m = shiftMonth(month, -k);
    if (spendingInMonth(group, m).length > 0) vals.push(pick(m));
  }
  return vals.length ? Math.round(sum(vals) / vals.length) : 0;
}

export function categoryTotal(group: Group, month: MonthKey, categoryId: ID): number {
  return sum(spendingInMonth(group, month).filter((e) => e.categoryId === categoryId).map((e) => e.amountCents));
}

export function summarizeMonth(group: Group, month: MonthKey, today: string = todayISO()): MonthSummary {
  const exps = spendingInMonth(group, month);
  const total = sum(exps.map((e) => e.amountCents));

  const catMap = new Map<ID, CategorySummary>();
  for (const c of group.categories) catMap.set(c.id, { categoryId: c.id, total: 0, count: 0, budget: c.budgetCents });
  for (const e of exps) {
    const c = catMap.get(e.categoryId) ?? { categoryId: e.categoryId, total: 0, count: 0 };
    c.total += e.amountCents;
    c.count++;
    catMap.set(e.categoryId, c);
  }

  const memMap = new Map<ID, MemberSummary>();
  for (const m of group.members) memMap.set(m.id, { memberId: m.id, paid: 0, share: 0 });
  const mem = (id: ID) => {
    if (!memMap.has(id)) memMap.set(id, { memberId: id, paid: 0, share: 0 });
    return memMap.get(id)!;
  };
  const unit = currencyUnit(group.currency);
  for (const e of exps) {
    mem(e.paidBy).paid += e.amountCents;
    for (const [id, s] of Object.entries(computeShares(e, unit))) mem(id).share += s;
  }
  const incs = incomesInMonth(group, month);
  const incomeTotal = sum(incs.map((i) => i.amountCents));
  const rentIncome = sum(incs.filter((i) => i.rentalId).map((i) => i.amountCents));
  const debtIds = new Set(group.debts.filter((d) => d.direction === 'owe').map((d) => d.id));
  const debtPayments = sum(exps.filter((e) => e.debtId && debtIds.has(e.debtId)).map((e) => e.amountCents));

  const days = elapsedDays(month, today);
  const dim = daysInMonth(month);
  const isCurrent = monthOf(today) === month;
  const recurringTotal = sum(exps.filter((e) => e.recurring).map((e) => e.amountCents));
  // Proyección: lo fijo ya está, lo variable se extrapola al ritmo actual.
  const variable = total - recurringTotal;
  const projection =
    isCurrent && days > 0 ? recurringTotal + Math.round((variable / days) * dim) : total;

  return {
    month,
    total,
    count: exps.length,
    recurringTotal,
    byCategory: [...catMap.values()].sort((a, b) => b.total - a.total),
    byMember: [...memMap.values()],
    dailyAvg: days > 0 ? Math.round(total / days) : 0,
    projection,
    daysElapsed: days,
    prevTotal: monthTotal(group, shiftMonth(month, -1)),
    avgPrev3: averageOfPrevious(group, month, 3, (m) => monthTotal(group, m)),
    incomeTotal,
    rentIncome,
    debtPayments,
    net: incomeTotal - total,
  };
}

export function monthlyTrend(group: Group, endMonth: MonthKey, n: number): { month: MonthKey; total: number }[] {
  const out = [];
  for (let k = n - 1; k >= 0; k--) {
    const m = shiftMonth(endMonth, -k);
    out.push({ month: m, total: monthTotal(group, m) });
  }
  return out;
}
