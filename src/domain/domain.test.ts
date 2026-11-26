import { describe, expect, it } from 'vitest';
import { computeBalances, settleUp } from './balances';
import { generateInsights, potentialSavings } from './insights';
import { parseAmount } from './money';
import { shiftMonth, summarizeMonth } from './monthly';
import { computeShares, distribute, validateSplit } from './split';
import type { Expense, Group } from './types';

const members = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Bruno' },
  { id: 'c', name: 'Carla' },
];
const eq = (ids = ['a', 'b', 'c']) => ids.map((memberId) => ({ memberId, value: 0 }));

let n = 0;
const exp = (p: Partial<Expense>): Expense => ({
  id: `e${n++}`,
  description: 'x',
  amountCents: 1000,
  categoryId: 'food',
  paidBy: 'a',
  date: '2026-11-10',
  splitMode: 'equal',
  splits: eq(),
  ...p,
});

const group = (expenses: Expense[], extra: Partial<Group> = {}): Group => ({
  id: 'g',
  name: 'Piso',
  currency: 'EUR',
  members,
  categories: [
    { id: 'food', name: 'Comida', icon: '🛒', budgetCents: 30000 },
    { id: 'fun', name: 'Ocio', icon: '🎉' },
    { id: 'home', name: 'Vivienda', icon: '🏠', essential: true },
  ],
  expenses,
  settlements: [],
  ...extra,
});

describe('money', () => {
  it('parsea comas y puntos', () => {
    expect(parseAmount('12,34')).toBe(1234);
    expect(parseAmount('0.1')).toBe(10);
    expect(Number.isNaN(parseAmount('abc'))).toBe(true);
  });
});

describe('split', () => {
  it('reparte sin perder céntimos', () => {
    const r = distribute(1000, ['a', 'b', 'c'], [1, 1, 1]);
    expect(r.a + r.b + r.c).toBe(1000);
    expect(Math.max(r.a, r.b, r.c) - Math.min(r.a, r.b, r.c)).toBe(1);
  });
  it('porcentajes y proporciones', () => {
    expect(computeShares({ amountCents: 10000, splitMode: 'percent', splits: [{ memberId: 'a', value: 70 }, { memberId: 'b', value: 30 }] })).toEqual({ a: 7000, b: 3000 });
    expect(computeShares({ amountCents: 900, splitMode: 'shares', splits: [{ memberId: 'a', value: 2 }, { memberId: 'b', value: 1 }] })).toEqual({ a: 600, b: 300 });
  });
  it('valida repartos', () => {
    expect(validateSplit({ amountCents: 1000, splitMode: 'percent', splits: [{ memberId: 'a', value: 50 }] })).toMatch(/100/);
    expect(validateSplit({ amountCents: 1000, splitMode: 'exact', splits: [{ memberId: 'a', value: 600 }, { memberId: 'b', value: 400 }] })).toBeNull();
    expect(validateSplit({ amountCents: 0, splitMode: 'equal', splits: eq() })).not.toBeNull();
  });
});

describe('balances', () => {
  it('calcula saldos y suma cero', () => {
    const g = group([exp({ amountCents: 3000, paidBy: 'a' }), exp({ amountCents: 600, paidBy: 'b' })]);
    const b = computeBalances(g);
    expect(b).toEqual({ a: 3000 - 1200, b: 600 - 1200, c: -1200 });
    expect(b.a + b.b + b.c).toBe(0);
  });
  it('los pagos saldan deudas', () => {
    const g = group([exp({ amountCents: 3000, paidBy: 'a' })], {
      settlements: [{ id: 's', from: 'b', to: 'a', amountCents: 1000, date: '2026-11-11' }],
    });
    expect(computeBalances(g)).toEqual({ a: 1000, b: 0, c: -1000 });
  });
  it('simplifica deudas con n-1 transferencias como máximo', () => {
    const t = settleUp({ a: 5000, b: -2000, c: -3000, d: 0 });
    expect(t.length).toBeLessThanOrEqual(2);
    const net: Record<string, number> = { a: 5000, b: -2000, c: -3000 };
    for (const x of t) {
      net[x.from] += x.amountCents;
      net[x.to] -= x.amountCents;
    }
    expect(Object.values(net).every((v) => v === 0)).toBe(true);
  });
});

describe('monthly', () => {
  it('desplaza meses cruzando años', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
  it('resume el mes y proyecta solo la parte variable', () => {
    const g = group([
      exp({ amountCents: 60000, categoryId: 'home', recurring: true, date: '2026-11-01' }),
      exp({ amountCents: 3000, date: '2026-11-05' }),
      exp({ amountCents: 2000, date: '2026-10-05' }),
    ]);
    const s = summarizeMonth(g, '2026-11', '2026-11-10');
    expect(s.total).toBe(63000);
    expect(s.recurringTotal).toBe(60000);
    expect(s.projection).toBe(60000 + 9000); // 3000/10 días * 30
    expect(s.prevTotal).toBe(2000);
    const ana = s.byMember.find((m) => m.memberId === 'a')!;
    expect(ana.paid).toBe(63000);
    expect(ana.share).toBe(21000);
  });
});

describe('insights', () => {
  it('detecta presupuesto superado, crecimiento y gastos hormiga', () => {
    const past = ['2026-08', '2026-09', '2026-10'].map((m) => exp({ amountCents: 20000, date: `${m}-15` }));
    const small = Array.from({ length: 8 }, (_, i) => exp({ amountCents: 450, categoryId: 'fun', date: `2026-11-0${(i % 9) + 1}` }));
    const g = group([...past, exp({ amountCents: 35000, date: '2026-11-20' }), ...small]);
    const ins = generateInsights(g, '2026-11', '2026-12-01');
    const ids = ins.map((i) => i.id);
    expect(ids).toContain('budget-over-food');
    expect(ids).toContain('growth-food');
    expect(ids).toContain('small-expenses');
    expect(ins[0].severity).toBe('alta');
    // No cuenta dos veces la misma categoría
    expect(potentialSavings(ins)).toBe(15000 + 1800);
  });
  it('avisa del riesgo de presupuesto a mitad de mes', () => {
    const g = group([exp({ amountCents: 20000, date: '2026-11-05' })]);
    const ins = generateInsights(g, '2026-11', '2026-11-10');
    expect(ins.map((i) => i.id)).toContain('budget-risk-food');
  });
});
