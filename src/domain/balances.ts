import { currencyUnit } from './money';
import { computeShares } from './split';
import type { Group, ID } from './types';

export interface Transfer {
  from: ID;
  to: ID;
  amountCents: number;
}

/**
 * Saldo neto por miembro: positivo = le deben dinero; negativo = debe dinero.
 * `dateFilter` permite limitar a un periodo (p.ej. un mes).
 */
export function computeBalances(group: Group, dateFilter: (date: string) => boolean = () => true): Record<ID, number> {
  const bal: Record<ID, number> = {};
  const unit = currencyUnit(group.currency);
  for (const m of group.members) bal[m.id] = 0;
  for (const e of group.expenses) {
    if (!dateFilter(e.date)) continue;
    bal[e.paidBy] = (bal[e.paidBy] ?? 0) + e.amountCents;
    for (const [id, share] of Object.entries(computeShares(e, unit))) bal[id] = (bal[id] ?? 0) - share;
  }
  // Un cobro es lo inverso de un gasto: quien lo recibe tiene dinero que es de todos.
  for (const i of group.incomes) {
    if (!dateFilter(i.date)) continue;
    bal[i.receivedBy] = (bal[i.receivedBy] ?? 0) - i.amountCents;
    for (const [id, share] of Object.entries(computeShares(i, unit))) bal[id] = (bal[id] ?? 0) + share;
  }
  for (const s of group.settlements) {
    if (!dateFilter(s.date)) continue;
    bal[s.from] = (bal[s.from] ?? 0) + s.amountCents;
    bal[s.to] = (bal[s.to] ?? 0) - s.amountCents;
  }
  return bal;
}

/**
 * Simplifica deudas: empareja al mayor acreedor con el mayor deudor.
 * Produce como máximo n-1 transferencias.
 */
export function settleUp(balances: Record<ID, number>): Transfer[] {
  const creditors = Object.entries(balances)
    .filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, v }))
    .sort((a, b) => b.v - a.v);
  const debtors = Object.entries(balances)
    .filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, v: -v }))
    .sort((a, b) => b.v - a.v);
  const out: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < creditors.length && j < debtors.length) {
    const amount = Math.min(creditors[i].v, debtors[j].v);
    if (amount > 0) out.push({ from: debtors[j].id, to: creditors[i].id, amountCents: amount });
    creditors[i].v -= amount;
    debtors[j].v -= amount;
    if (creditors[i].v === 0) i++;
    if (debtors[j].v === 0) j++;
  }
  return out;
}
