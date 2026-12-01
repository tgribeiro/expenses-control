import { describe, expect, it } from 'vitest';
import { debtSchedule, debtStatus, scheduleTotals } from './finance';
import { myDebts } from './mine';
import type { Debt, Expense, Group } from './types';

const loan = (p: Partial<Debt>): Debt => ({
  id: 'd', name: 'Préstamo', direction: 'owe', counterparty: 'Banco', totalCents: 0, installments: 12,
  firstDueDate: '2026-01-10', splitMode: 'equal', splits: [{ memberId: 'a', value: 0 }, { memberId: 'b', value: 0 }], ...p,
});

const group = (p: Partial<Group>): Group => ({
  id: 'g', name: 'Casa', kind: 'shared', currency: 'EUR',
  members: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Bruno' }],
  categories: [], expenses: [], settlements: [], debts: [], rentals: [], incomes: [], ...p,
});

describe('sistemas de amortización', () => {
  it('francés: cuota constante y devuelve todo el capital', () => {
    // 10.000,00 al 12% anual (1% mensual) en 12 cuotas → 888,49 por cuota.
    const rows = debtSchedule(loan({ system: 'frances', principalCents: 1_000_000, annualRatePct: 12 }));
    expect(rows).toHaveLength(12);
    expect(rows[0].paymentCents).toBe(88_849);
    expect(rows[0].interestCents).toBe(10_000);
    expect(new Set(rows.slice(0, 11).map((r) => r.paymentCents)).size).toBe(1);
    expect(Math.abs(rows[11].paymentCents - 88_849)).toBeLessThan(10);
    expect(rows[11].balanceCents).toBe(0);
    const t = scheduleTotals(rows);
    expect(t.principalCents).toBe(1_000_000);
    expect(t.totalCents).toBe(t.principalCents + t.interestCents);
  });
  it('alemán: capital fijo y cuota decreciente', () => {
    const rows = debtSchedule(loan({ system: 'aleman', principalCents: 1_200_000, annualRatePct: 12 }));
    expect(rows.every((r) => r.principalCents === 100_000)).toBe(true);
    expect(rows[0].paymentCents).toBe(112_000);
    expect(rows[11].paymentCents).toBe(101_000);
    expect(scheduleTotals(rows).interestCents).toBe(78_000);
  });
  it('americano: solo intereses y el capital al final', () => {
    const rows = debtSchedule(loan({ system: 'americano', principalCents: 1_000_000, annualRatePct: 12, installments: 3 }));
    expect(rows.map((r) => r.paymentCents)).toEqual([10_000, 10_000, 1_010_000]);
  });
  it('tasa 0 reparte el capital en cuotas iguales', () => {
    const rows = debtSchedule(loan({ system: 'frances', principalCents: 1_200_000, annualRatePct: 0 }));
    expect(rows.every((r) => r.paymentCents === 100_000)).toBe(true);
  });
  it('en guaraníes no genera fracciones', () => {
    const rows = debtSchedule(loan({ system: 'frances', principalCents: 30_000_000 * 100, annualRatePct: 18, installments: 24 }), 100);
    expect(rows.every((r) => r.paymentCents % 100 === 0 && r.interestCents % 100 === 0)).toBe(true);
    expect(rows[23].balanceCents).toBe(0);
  });
  it('el estado usa el cronograma (cuotas distintas en alemán)', () => {
    const d = loan({ system: 'aleman', principalCents: 1_200_000, annualRatePct: 12 });
    const pay = (date: string, amountCents: number): Expense => ({ id: date, description: 'c', amountCents, categoryId: 'x', paidBy: 'a', date, splitMode: 'equal', splits: d.splits, debtId: 'd' });
    const g = group({ debts: [d], expenses: [pay('2026-01-10', 112_000), pay('2026-02-10', 111_000)] });
    const st = debtStatus(g, d, '2026-04-01');
    expect(st.installmentsDone).toBe(2);
    expect(st.overdueInstallments).toBe(1); // venció la del 10/03
    expect(st.overdueCents).toBe(110_000);
    expect(st.installmentCents).toBe(110_000);
    expect(st.remainingPrincipalCents).toBe(1_000_000);
    expect(st.nextDueDate).toBe('2026-03-10');
  });
});

describe('mis deudas', () => {
  const shared = group({ id: 'casa', debts: [loan({ id: 'auto', totalCents: 120_000 })] });
  const mine = group({ id: 'yo', kind: 'personal', members: [{ id: 'p', name: 'Yo' }], debts: [loan({ id: 'tarjeta', totalCents: 50_000, splits: [{ memberId: 'p', value: 0 }] })] });
  const brunoPrivate = group({ id: 'bruno', kind: 'personal', members: [{ id: 'q', name: 'Bruno' }], debts: [loan({ id: 'secreta', totalCents: 999_000, splits: [{ memberId: 'q', value: 0 }] })] });

  it('suma las personales enteras y solo mi parte de las grupales', () => {
    // Ana ve su espacio personal y el compartido; el personal de Bruno no le llega.
    const list = myDebts([shared, mine], (id) => (id === 'casa' ? 'a' : undefined), '2026-01-01');
    expect(list.map((d) => [d.debt.id, d.personal, d.myRemaining])).toEqual(
      expect.arrayContaining([['auto', false, 60_000], ['tarjeta', true, 50_000]]),
    );
    expect(list).toHaveLength(2);
  });
  it('la deuda grupal aparece para cada miembro con su parte', () => {
    const forBruno = myDebts([shared, brunoPrivate], (id) => (id === 'casa' ? 'b' : undefined), '2026-01-01');
    expect(forBruno.find((d) => d.debt.id === 'auto')?.myRemaining).toBe(60_000);
    expect(forBruno.find((d) => d.debt.id === 'secreta')?.personal).toBe(true);
  });
});
