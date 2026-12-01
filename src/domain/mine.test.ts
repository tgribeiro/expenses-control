import { describe, expect, it } from 'vitest';
import { myMonth, resolveMe } from './mine';
import type { Expense, Group } from './types';

let n = 0;
const exp = (p: Partial<Expense>): Expense => ({
  id: `e${n++}`,
  description: 'x',
  amountCents: 3000,
  categoryId: 'food',
  paidBy: 'a',
  date: '2026-11-10',
  splitMode: 'equal',
  splits: [{ memberId: 'a', value: 0 }, { memberId: 'b', value: 0 }, { memberId: 'c', value: 0 }],
  ...p,
});

const base = (p: Partial<Group>): Group => ({
  id: 'g',
  name: 'Casa',
  kind: 'shared',
  currency: 'EUR',
  members: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Bruno' }, { id: 'c', name: 'Carla' }],
  categories: [{ id: 'food', name: 'Comida', icon: '🛒' }, { id: 'fun', name: 'Ocio', icon: '🎉' }],
  expenses: [],
  settlements: [],
  debts: [],
  rentals: [],
  incomes: [],
  ...p,
});

describe('resolveMe', () => {
  it('usa la persona conocida, o el único miembro en espacios personales', () => {
    const shared = base({});
    expect(resolveMe(shared, 'b')).toBe('b');
    expect(resolveMe(shared, undefined)).toBeUndefined();
    expect(resolveMe(shared, 'zzz')).toBeUndefined();
    const personal = base({ kind: 'personal', members: [{ id: 'p', name: 'Yo' }] });
    expect(resolveMe(personal, undefined)).toBe('p');
  });
});

describe('myMonth', () => {
  const casa = base({
    id: 'casa',
    expenses: [
      exp({ amountCents: 3000, paidBy: 'a' }), // mi parte 1000, pagué 3000
      exp({ amountCents: 900, paidBy: 'b', categoryId: 'fun' }), // mi parte 300
      exp({ amountCents: 600, paidBy: 'b', date: '2026-10-05' }), // mes anterior: 200
      exp({ amountCents: 500, paidBy: 'b', splits: [{ memberId: 'b', value: 0 }, { memberId: 'c', value: 0 }] }), // no participo
    ],
    incomes: [
      { id: 'i1', description: 'Alquiler', amountCents: 1200, date: '2026-11-03', receivedBy: 'b', splitMode: 'equal', splits: [{ memberId: 'a', value: 0 }, { memberId: 'b', value: 0 }] },
    ],
  });
  const personal = base({
    id: 'yo',
    name: 'Personal',
    kind: 'personal',
    members: [{ id: 'p', name: 'Yo' }],
    categories: [{ id: 'f2', name: 'comida ', icon: '🍔' }],
    expenses: [exp({ amountCents: 2000, paidBy: 'p', categoryId: 'f2', splits: [{ memberId: 'p', value: 0 }] })],
  });
  const viaje = base({ id: 'viaje', currency: 'USD', expenses: [exp({ amountCents: 900, paidBy: 'c' })] });
  const sinIdentificar = base({ id: 'otro' });

  const me = { casa: 'a', viaje: 'a' } as Record<string, string>;
  const r = myMonth([casa, personal, viaje, sinIdentificar], (id) => me[id], '2026-11');

  it('calcula mi parte en cada espacio', () => {
    const c = r.parts.find((p) => p.groupId === 'casa')!;
    expect(c.spent).toBe(1300);
    expect(c.paid).toBe(3000);
    expect(c.prevSpent).toBe(200);
    expect(c.income).toBe(600);
    // Saldo acumulado: pagué 3000, me corresponden 1000+300+200; recibió B 1200 de los que 600 son míos.
    expect(c.balance).toBe(3000 - 1500 + 600);
  });

  it('separa por moneda y une categorías con el mismo nombre', () => {
    expect(r.totals.map((t) => t.currency).sort()).toEqual(['EUR', 'USD']);
    const eur = r.totals.find((t) => t.currency === 'EUR')!;
    expect(eur.spent).toBe(1300 + 2000);
    expect(eur.balance).toBe(2100);
    expect(eur.byCategory[0]).toMatchObject({ name: 'Comida', total: 3000 });
    expect(r.totals.find((t) => t.currency === 'USD')!.spent).toBe(300);
  });

  it('lista los espacios donde no sé quién soy', () => {
    expect(r.unknown.map((g) => g.id)).toEqual(['otro']);
  });
});
