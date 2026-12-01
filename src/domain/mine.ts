import { computeBalances } from './balances';
import { debtStatus, type DebtStatus } from './finance';
import { currencyUnit } from './money';
import { incomesInMonth, shiftMonth, spendingInMonth, type MonthKey } from './monthly';
import { computeShares } from './split';
import { isPersonal, type Debt, type Group, type ID } from './types';

export interface MyDebt {
  groupId: ID;
  groupName: string;
  currency: string;
  personal: boolean;
  debt: Debt;
  status: DebtStatus;
  /** Parte que me toca (1 en personales). */
  share: number;
  myRemaining: number;
  myNext: number;
  myOverdue: number;
}

/**
 * Deudas y préstamos sin saldar de todos mis espacios. En los personales cuentan enteros;
 * en los compartidos, solo mi parte según el reparto de cada deuda.
 */
export function myDebts(groups: Group[], meFor: (groupId: ID) => ID | undefined, today: string): MyDebt[] {
  const out: MyDebt[] = [];
  for (const g of groups) {
    const me = resolveMe(g, meFor(g.id));
    if (!me) continue;
    const unit = currencyUnit(g.currency);
    const personal = isPersonal(g);
    for (const debt of g.debts) {
      const status = debtStatus(g, debt, today, unit);
      if (status.finished) continue;
      let share = 1;
      if (!personal) {
        const base = debt.totalCents > 0 ? debt.totalCents : status.totalCents;
        let mine = 0;
        try {
          mine = computeShares({ amountCents: base, splitMode: debt.splitMode, splits: debt.splits }, unit)[me] ?? 0;
        } catch {
          mine = 0;
        }
        share = base > 0 ? mine / base : 0;
        if (share === 0) continue;
      }
      const part = (c: number) => Math.round((c * share) / unit) * unit;
      out.push({
        groupId: g.id,
        groupName: g.name,
        currency: g.currency,
        personal,
        debt,
        status,
        share,
        myRemaining: part(status.remainingCents),
        myNext: part(status.installmentCents),
        myOverdue: part(status.overdueCents),
      });
    }
  }
  return out.sort((a, b) => (a.status.nextDueDate ?? '9999').localeCompare(b.status.nextDueDate ?? '9999'));
}

/**
 * "Mi parte": lo que me corresponde a mí sumando todos mis espacios.
 * Los importes se agrupan por moneda: no se mezclan guaraníes con dólares.
 */

export interface MyCategory {
  name: string;
  icon: string;
  total: number;
}

export interface MyGroupPart {
  groupId: ID;
  groupName: string;
  currency: string;
  personal: boolean;
  memberId: ID;
  /** Mi parte del gasto del mes (mi consumo real según los repartos). */
  spent: number;
  /** Lo que pagué de mi bolsillo en el mes. */
  paid: number;
  /** Mi parte de los ingresos del mes (alquileres, devoluciones). */
  income: number;
  /** Mi parte del gasto del mes anterior. */
  prevSpent: number;
  /** Saldo acumulado en el espacio: positivo = me deben, negativo = debo. 0 en personales. */
  balance: number;
  byCategory: MyCategory[];
}

export interface MyCurrencyTotal {
  currency: string;
  spent: number;
  paid: number;
  income: number;
  prevSpent: number;
  balance: number;
  byCategory: MyCategory[];
}

export interface MyMonth {
  parts: MyGroupPart[];
  totals: MyCurrencyTotal[];
  /** Espacios compartidos donde aún no sé qué persona soy. */
  unknown: Group[];
}

/** Persona que soy en el grupo: la indicada por el servidor o, en un espacio personal, su único miembro. */
export function resolveMe(group: Group, known: ID | undefined): ID | undefined {
  if (known && group.members.some((m) => m.id === known)) return known;
  if (isPersonal(group)) return group.members[0]?.id;
  return undefined;
}

function myShareOfSpending(group: Group, me: ID, month: MonthKey) {
  const unit = currencyUnit(group.currency);
  let spent = 0;
  let paid = 0;
  const cats = new Map<ID, number>();
  for (const e of spendingInMonth(group, month)) {
    if (e.paidBy === me) paid += e.amountCents;
    const share = computeShares(e, unit)[me] ?? 0;
    if (!share) continue;
    spent += share;
    cats.set(e.categoryId, (cats.get(e.categoryId) ?? 0) + share);
  }
  return { spent, paid, cats };
}

const catKey = (name: string) => name.trim().toLowerCase();

function mergeCategories(into: Map<string, MyCategory>, cats: MyCategory[]) {
  for (const c of cats) {
    const k = catKey(c.name);
    const cur = into.get(k);
    if (cur) cur.total += c.total;
    else into.set(k, { ...c });
  }
}

export function myMonth(groups: Group[], meFor: (groupId: ID) => ID | undefined, month: MonthKey): MyMonth {
  const parts: MyGroupPart[] = [];
  const unknown: Group[] = [];

  for (const g of groups) {
    const me = resolveMe(g, meFor(g.id));
    if (!me) {
      unknown.push(g);
      continue;
    }
    const unit = currencyUnit(g.currency);
    const cur = myShareOfSpending(g, me, month);
    const prev = myShareOfSpending(g, me, shiftMonth(month, -1));
    const income = incomesInMonth(g, month).reduce((acc, i) => acc + (computeShares(i, unit)[me] ?? 0), 0);
    const byCategory: MyCategory[] = [...cur.cats].map(([id, total]) => {
      const c = g.categories.find((x) => x.id === id);
      return { name: c?.name ?? 'Sin categoría', icon: c?.icon ?? '❔', total };
    });
    parts.push({
      groupId: g.id,
      groupName: g.name,
      currency: g.currency,
      personal: isPersonal(g),
      memberId: me,
      spent: cur.spent,
      paid: cur.paid,
      income,
      prevSpent: prev.spent,
      balance: isPersonal(g) ? 0 : (computeBalances(g)[me] ?? 0),
      byCategory: byCategory.sort((a, b) => b.total - a.total),
    });
  }

  const byCurrency = new Map<string, MyCurrencyTotal & { cats: Map<string, MyCategory> }>();
  for (const p of parts) {
    let t = byCurrency.get(p.currency);
    if (!t) {
      t = { currency: p.currency, spent: 0, paid: 0, income: 0, prevSpent: 0, balance: 0, byCategory: [], cats: new Map() };
      byCurrency.set(p.currency, t);
    }
    t.spent += p.spent;
    t.paid += p.paid;
    t.income += p.income;
    t.prevSpent += p.prevSpent;
    t.balance += p.balance;
    mergeCategories(t.cats, p.byCategory);
  }
  const totals = [...byCurrency.values()].map(({ cats, ...t }) => ({
    ...t,
    byCategory: [...cats.values()].sort((a, b) => b.total - a.total),
  }));

  return { parts, totals, unknown };
}
