import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { uid } from './domain/money';
import { monthOf, shiftMonth, todayISO } from './domain/monthly';
import { debtTotal, installmentAmount } from './domain/finance';
import type { SyncEngine } from './sync/engine';
import { currencyUnit } from './domain/money';
import { memberHasActivity, type AppState, type Category, type Debt, type Expense, type Group, type GroupKind, type ID, type Income, type Member, type Rental, type Settlement } from './domain/types';

export const STORAGE_KEY = 'gastos-compartidos:v1';

export const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  { name: 'Vivienda', icon: '🏠', essential: true },
  { name: 'Suministros', icon: '💡', essential: true },
  { name: 'Supermercado', icon: '🛒', essential: true },
  { name: 'Transporte', icon: '🚗', essential: true },
  { name: 'Restaurantes', icon: '🍽️' },
  { name: 'Ocio', icon: '🎉' },
  { name: 'Suscripciones', icon: '📺' },
  { name: 'Salud', icon: '💊', essential: true },
  { name: 'Deudas y préstamos', icon: '💳', essential: true, kind: 'debt' },
  { name: 'Otros', icon: '📦' },
];

export type Action =
  | { type: 'createGroup'; name: string; currency: string; members: string[]; kind: GroupKind }
  | { type: 'selectGroup'; id: ID }
  | { type: 'deleteGroup'; id: ID }
  | { type: 'updateGroup'; patch: Partial<Pick<Group, 'name' | 'currency'>> }
  | { type: 'addMember'; name: string; id?: ID }
  | { type: 'renameMember'; id: ID; name: string }
  | { type: 'removeMember'; id: ID }
  | { type: 'restoreMember'; id: ID }
  | { type: 'upsertCategory'; category: Category }
  | { type: 'removeCategory'; id: ID }
  | { type: 'upsertExpense'; expense: Expense }
  | { type: 'addExpenseTo'; groupId: ID; expense: Expense }
  | { type: 'removeExpense'; id: ID }
  | { type: 'copyRecurring'; fromMonth: string; toMonth: string }
  | { type: 'addSettlement'; settlement: Settlement }
  | { type: 'removeSettlement'; id: ID }
  | { type: 'upsertDebt'; debt: Debt }
  | { type: 'removeDebt'; id: ID }
  | { type: 'recordDebtMovement'; debtId: ID; kind: 'cuota' | 'cobro' | 'desembolso'; amountCents: number; date: string; memberId: ID }
  | { type: 'upsertRental'; rental: Rental }
  | { type: 'removeRental'; id: ID }
  | { type: 'upsertIncome'; income: Income }
  | { type: 'removeIncome'; id: ID }
  | { type: 'importGroups'; groups: Group[] }
  | { type: 'replaceState'; state: AppState };

const empty: AppState = { version: 1, groups: [], activeGroupId: null };

function updateActive(state: AppState, fn: (g: Group) => Group): AppState {
  return { ...state, groups: state.groups.map((g) => (g.id === state.activeGroupId ? fn(g) : g)) };
}

export function reducer(state: AppState, a: Action): AppState {
  switch (a.type) {
    case 'createGroup': {
      const g: Group = {
        id: uid(),
        name: a.name,
        kind: a.kind,
        currency: a.currency,
        members: a.members.map((name) => ({ id: uid(), name })),
        categories: DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() })),
        expenses: [],
        settlements: [],
        debts: [],
        rentals: [],
        incomes: [],
      };
      return { ...state, groups: [...state.groups, g], activeGroupId: g.id };
    }
    case 'selectGroup':
      return { ...state, activeGroupId: a.id };
    case 'deleteGroup': {
      const groups = state.groups.filter((g) => g.id !== a.id);
      return { ...state, groups, activeGroupId: groups[0]?.id ?? null };
    }
    case 'updateGroup':
      return updateActive(state, (g) => ({ ...g, ...a.patch }));
    case 'addMember':
      return updateActive(state, (g) => ({ ...g, members: [...g.members, { id: a.id ?? uid(), name: a.name }] }));
    case 'renameMember':
      return updateActive(state, (g) => ({ ...g, members: g.members.map((m) => (m.id === a.id ? { ...m, name: a.name } : m)) }));
    case 'removeMember':
      // Con historial se archiva (los saldos y gastos pasados siguen cuadrando); sin historial se elimina.
      return updateActive(state, (g) =>
        memberHasActivity(g, a.id)
          ? { ...g, members: g.members.map((m) => (m.id === a.id ? { ...m, archived: true } : m)) }
          : { ...g, members: g.members.filter((m) => m.id !== a.id) },
      );
    case 'restoreMember':
      return updateActive(state, (g) => ({ ...g, members: g.members.map((m) => (m.id === a.id ? { ...m, archived: false } : m)) }));
    case 'upsertCategory':
      return updateActive(state, (g) => ({ ...g, categories: upsert(g.categories, a.category) }));
    case 'removeCategory':
      return updateActive(state, (g) => ({ ...g, categories: g.categories.filter((c) => c.id !== a.id) }));
    case 'upsertExpense':
      return updateActive(state, (g) => ({ ...g, expenses: upsert(g.expenses, a.expense) }));
    case 'addExpenseTo':
      return { ...state, groups: state.groups.map((g) => (g.id === a.groupId ? { ...g, expenses: upsert(g.expenses, a.expense) } : g)) };
    case 'removeExpense':
      return updateActive(state, (g) => ({ ...g, expenses: g.expenses.filter((e) => e.id !== a.id) }));
    case 'copyRecurring':
      return updateActive(state, (g) => {
        const existing = new Set(g.expenses.filter((e) => monthOf(e.date) === a.toMonth && e.recurring).map((e) => e.description.toLowerCase()));
        const copies = g.expenses
          .filter((e) => monthOf(e.date) === a.fromMonth && e.recurring && !existing.has(e.description.toLowerCase()))
          .map((e) => ({ ...e, id: uid(), date: moveDate(e.date, a.toMonth) }));
        return { ...g, expenses: [...g.expenses, ...copies] };
      });
    case 'addSettlement':
      return updateActive(state, (g) => ({ ...g, settlements: [...g.settlements, a.settlement] }));
    case 'removeSettlement':
      return updateActive(state, (g) => ({ ...g, settlements: g.settlements.filter((s) => s.id !== a.id) }));
    case 'upsertDebt':
      return updateActive(state, (g) => ({ ...g, debts: upsert(g.debts, a.debt) }));
    case 'removeDebt':
      return updateActive(state, (g) => ({
        ...g,
        debts: g.debts.filter((d) => d.id !== a.id),
        expenses: g.expenses.filter((e) => e.debtId !== a.id),
        incomes: g.incomes.filter((i) => i.debtId !== a.id),
      }));
    case 'recordDebtMovement':
      return updateActive(state, (g0) => {
        const debt = g0.debts.find((d) => d.id === a.debtId);
        if (!debt) return g0;
        const { group: g, categoryId } = ensureDebtCategory(g0);
        if (a.kind === 'cobro') {
          const income: Income = {
            id: uid(),
            description: `Devolución · ${debt.name}`,
            amountCents: a.amountCents,
            date: a.date,
            receivedBy: a.memberId,
            splitMode: debt.splitMode,
            splits: debt.splits,
            debtId: debt.id,
          };
          return { ...g, incomes: [...g.incomes, income] };
        }
        const paidCount = g.expenses.filter((e) => e.debtId === debt.id).length;
        const expense: Expense = {
          id: uid(),
          description: a.kind === 'cuota' ? `Cuota ${paidCount + 1}/${debt.installments} · ${debt.name}` : `Préstamo a ${debt.counterparty || debt.name}`,
          amountCents: a.amountCents,
          categoryId,
          paidBy: a.memberId,
          date: a.date,
          splitMode: debt.splitMode,
          splits: debt.splits,
          debtId: debt.id,
        };
        return { ...g, expenses: [...g.expenses, expense] };
      });
    case 'upsertRental':
      return updateActive(state, (g) => ({ ...g, rentals: upsert(g.rentals, a.rental) }));
    case 'removeRental':
      return updateActive(state, (g) => ({
        ...g,
        rentals: g.rentals.filter((r) => r.id !== a.id),
        incomes: g.incomes.filter((i) => i.rentalId !== a.id),
      }));
    case 'upsertIncome':
      return updateActive(state, (g) => ({ ...g, incomes: upsert(g.incomes, a.income) }));
    case 'removeIncome':
      return updateActive(state, (g) => ({ ...g, incomes: g.incomes.filter((i) => i.id !== a.id) }));
    case 'importGroups': {
      // Añade (o reemplaza por id) sin borrar los demás espacios.
      const incoming = normalizeState({ version: 1, groups: a.groups, activeGroupId: null }).groups;
      const ids = new Set(incoming.map((g) => g.id));
      return { ...state, groups: [...state.groups.filter((g) => !ids.has(g.id)), ...incoming], activeGroupId: incoming[0]?.id ?? state.activeGroupId };
    }
    case 'replaceState':
      return normalizeState(a.state);
  }
}

/** Devuelve el grupo con la categoría de deudas garantizada y su id. */
function ensureDebtCategory(g: Group): { group: Group; categoryId: ID } {
  const existing = g.categories.find((c) => c.kind === 'debt');
  if (existing) return { group: g, categoryId: existing.id };
  const cat: Category = { id: uid(), name: 'Deudas y préstamos', icon: '💳', essential: true, kind: 'debt' };
  return { group: { ...g, categories: [...g.categories, cat] }, categoryId: cat.id };
}

/** Completa datos guardados con versiones anteriores de la app. */
export function normalizeState(s: AppState): AppState {
  return {
    ...s,
    groups: s.groups.map((g) => ({ ...g, debts: g.debts ?? [], rentals: g.rentals ?? [], incomes: g.incomes ?? [] })),
  };
}

function upsert<T extends { id: ID }>(list: T[], item: T): T[] {
  return list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];
}

/** Mueve una fecha al mes destino conservando el día (acotado al último día del mes). */
function moveDate(date: string, toMonth: string): string {
  const [y, m] = toMonth.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const day = Math.min(Number(date.slice(8, 10)), last);
  return `${toMonth}-${String(day).padStart(2, '0')}`;
}

export function isValidState(x: unknown): x is AppState {
  const s = x as AppState;
  return !!s && s.version === 1 && Array.isArray(s.groups);
}

function load(key: string): AppState {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isValidState(parsed)) return normalizeState(parsed);
    }
  } catch {
    /* almacenamiento no disponible */
  }
  return empty;
}

/** Grupo de ejemplo en guaraníes con historial, un alquiler y deudas para explorar la app. */
export function demoState(today = todayISO()): AppState {
  const members: Member[] = [
    { id: uid(), name: 'Ana' },
    { id: uid(), name: 'Bruno' },
    { id: uid(), name: 'Carla' },
  ];
  const categories: Category[] = DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() }));
  const cat = (name: string) => categories.find((c) => c.name === name)!.id;
  const gs = (n: number) => n * 100; // guaraníes → céntimos internos
  categories.find((c) => c.name === 'Supermercado')!.budgetCents = gs(2_400_000);
  categories.find((c) => c.name === 'Restaurantes')!.budgetCents = gs(700_000);
  categories.find((c) => c.name === 'Ocio')!.budgetCents = gs(400_000);

  const [ana, bruno, carla] = members;
  const all = members.map((m) => ({ memberId: m.id, value: 0 }));
  const expenses: Expense[] = [];
  const incomes: Income[] = [];
  const cur = monthOf(today);
  const curDay = Number(today.slice(8, 10));
  const day = (month: string, d: number) => `${month}-${String(d).padStart(2, '0')}`;
  let seed = 7;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const round = (n: number) => Math.round(n / 1000) * 1000;

  for (let k = 3; k >= 0; k--) {
    const month = shiftMonth(cur, -k);
    const maxDay = k === 0 ? curDay : 28;
    const add = (d: number, description: string, amount: number, category: string, paidBy: Member, extra: Partial<Expense> = {}) => {
      if (d > maxDay) return;
      expenses.push({
        id: uid(),
        description,
        amountCents: gs(round(amount)),
        categoryId: cat(category),
        paidBy: paidBy.id,
        date: day(month, d),
        splitMode: 'equal',
        splits: all,
        ...extra,
      });
    };
    add(1, 'Alquiler de la casa', 3_800_000, 'Vivienda', ana, { recurring: true });
    add(3, 'Internet hogar', 230_000, 'Suministros', bruno, { recurring: true });
    add(5, 'Plataforma de streaming', 65_000, 'Suscripciones', carla, { recurring: true });
    add(5, 'Música en streaming', 45_000, 'Suscripciones', carla, { recurring: true });
    add(8, 'Gimnasio (Ana y Bruno)', 400_000, 'Salud', ana, {
      recurring: true,
      splits: [{ memberId: ana.id, value: 0 }, { memberId: bruno.id, value: 0 }],
    });
    add(12, 'Luz (ANDE)', 380_000 + rnd() * 200_000, 'Suministros', bruno);
    add(14, 'Agua', 90_000 + rnd() * 30_000, 'Suministros', carla);
    for (let w = 0; w < 4; w++)
      add(2 + w * 7, 'Compra semanal', 480_000 + rnd() * 120_000 + (k === 0 ? 130_000 : 0), 'Supermercado', [ana, bruno, carla][w % 3]);
    add(14, 'Cena fuera', 350_000 + rnd() * 150_000 + (k === 0 ? 250_000 : 0), 'Restaurantes', bruno);
    add(21, 'Pizza a domicilio', 160_000, 'Restaurantes', carla);
    add(18, 'Cine', 150_000, 'Ocio', ana);
    const snacks = k === 0 ? 9 : 4;
    for (let i = 0; i < snacks; i++) add(1 + i * 3, 'Chipa y café', 25_000 + rnd() * 20_000, 'Restaurantes', [ana, bruno, carla][i % 3]);
    add(25, 'Combustible viaje', 350_000, 'Transporte', carla, {
      splitMode: 'percent',
      splits: [{ memberId: ana.id, value: 50 }, { memberId: carla.id, value: 50 }],
    });
  }

  // Alquiler que cobramos: departamento de los tres, cobrado hasta el mes pasado.
  const rental: Rental = {
    id: uid(),
    name: 'Departamento Centro',
    tenant: 'Sr. Gómez',
    rentCents: gs(2_800_000),
    dueDay: 5,
    startMonth: shiftMonth(cur, -6),
    splitMode: 'equal',
    splits: all,
  };
  for (let k = 3; k >= 1; k--) {
    const month = shiftMonth(cur, -k);
    incomes.push({
      id: uid(),
      description: `Alquiler ${rental.name}`,
      amountCents: rental.rentCents,
      date: day(month, 5 + (k % 2)),
      receivedBy: [ana, bruno, carla][k % 3].id,
      splitMode: rental.splitMode,
      splits: rental.splits,
      rentalId: rental.id,
      period: month,
    });
  }
  // Meses anteriores del contrato (cobrados) para que no aparezcan como atrasados.
  for (let k = 6; k >= 4; k--) {
    const month = shiftMonth(cur, -k);
    incomes.push({ id: uid(), description: `Alquiler ${rental.name}`, amountCents: rental.rentCents, date: day(month, 5), receivedBy: ana.id, splitMode: 'equal', splits: all, rentalId: rental.id, period: month });
  }

  // Deuda: préstamo bancario del auto, sistema francés al 18% anual en 24 cuotas, entre los tres.
  const unit = currencyUnit('PYG');
  const carLoanBase = {
    system: 'frances' as const,
    principalCents: gs(30_000_000),
    annualRatePct: 18,
    installments: 24,
    firstDueDate: day(shiftMonth(cur, -6), 10),
    totalCents: 0,
  };
  const carLoan: Debt = {
    id: uid(),
    name: 'Préstamo del auto',
    direction: 'owe',
    counterparty: 'Banco',
    lenderType: 'banco',
    ...carLoanBase,
    totalCents: debtTotal(carLoanBase, unit),
    splitMode: 'equal',
    splits: all,
  };
  const debtCat = cat('Deudas y préstamos');
  for (let k = 6; k >= 0; k--) {
    if (k === 0 && curDay < 10) continue;
    expenses.push({
      id: uid(),
      description: `Cuota ${7 - k}/24 · ${carLoan.name}`,
      amountCents: installmentAmount(carLoan, unit),
      categoryId: debtCat,
      paidBy: [ana, bruno, carla][k % 3].id,
      date: day(shiftMonth(cur, -k), 10),
      splitMode: 'equal',
      splits: all,
      debtId: carLoan.id,
    });
  }

  // Préstamo que Ana y Bruno le hicieron a un familiar, a devolver en 5 cuotas.
  const pair = [{ memberId: ana.id, value: 50 }, { memberId: bruno.id, value: 50 }];
  const familyLoan: Debt = {
    id: uid(),
    name: 'Préstamo a Luis',
    direction: 'lent',
    counterparty: 'Luis (primo)',
    totalCents: gs(5_000_000),
    installments: 5,
    firstDueDate: day(shiftMonth(cur, -2), 15),
    splitMode: 'percent',
    splits: pair,
  };
  expenses.push({ id: uid(), description: 'Préstamo a Luis (primo)', amountCents: familyLoan.totalCents, categoryId: debtCat, paidBy: ana.id, date: day(shiftMonth(cur, -3), 1), splitMode: 'percent', splits: pair, debtId: familyLoan.id });
  incomes.push({ id: uid(), description: `Devolución · ${familyLoan.name}`, amountCents: gs(1_000_000), date: day(shiftMonth(cur, -2), 16), receivedBy: bruno.id, splitMode: 'percent', splits: pair, debtId: familyLoan.id });

  const g: Group = {
    id: uid(),
    name: 'Casa compartida (ejemplo)',
    kind: 'shared',
    currency: 'PYG',
    members,
    categories,
    expenses,
    settlements: [{ id: uid(), from: carla.id, to: ana.id, amountCents: gs(1_500_000), date: day(shiftMonth(cur, -1), 28) }],
    debts: [carLoan, familyLoan],
    rentals: [rental],
    incomes,
  };
  return { version: 1, groups: [g], activeGroupId: g.id };
}

interface Ctx {
  state: AppState;
  group: Group | null;
  dispatch: (a: Action) => void;
}
const StoreContext = createContext<Ctx | null>(null);

/**
 * Estado de la app. Con `engine` (modo servidor) cada cambio local se encola para
 * sincronizar y los cambios remotos entran sin volver a encolarse.
 */
export function StoreProvider({ children, storageKey = STORAGE_KEY, engine }: { children: ReactNode; storageKey?: string; engine?: SyncEngine }) {
  const [state, setState] = useState<AppState>(() => load(storageKey));
  const ref = useRef(state);

  const commit = useCallback((next: AppState) => {
    ref.current = next;
    setState(next);
  }, []);

  const dispatch = useCallback(
    (a: Action) => {
      const prev = ref.current;
      const next = reducer(prev, a);
      if (next === prev) return;
      commit(next);
      engine?.onLocalChange(prev, next);
    },
    [engine, commit],
  );

  useEffect(() => {
    if (!engine) return;
    return engine.attach({ get: () => ref.current, commitRemote: (fn) => commit(fn(ref.current)) });
  }, [engine, commit]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      /* ignorar */
    }
  }, [state, storageKey]);

  const group = state.groups.find((g) => g.id === state.activeGroupId) ?? state.groups[0] ?? null;
  return <StoreContext.Provider value={{ state, group, dispatch }}>{children}</StoreContext.Provider>;
}

export function useStore(): Ctx {
  const c = useContext(StoreContext);
  if (!c) throw new Error('useStore fuera de StoreProvider');
  return c;
}
