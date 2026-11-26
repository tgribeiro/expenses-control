import { createContext, useContext, useEffect, useReducer, type ReactNode } from 'react';
import { uid } from './domain/money';
import { monthOf, shiftMonth, todayISO } from './domain/monthly';
import type { AppState, Category, Expense, Group, ID, Member, Settlement } from './domain/types';

const STORAGE_KEY = 'gastos-compartidos:v1';

export const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  { name: 'Vivienda', icon: '🏠', essential: true },
  { name: 'Suministros', icon: '💡', essential: true },
  { name: 'Supermercado', icon: '🛒', essential: true },
  { name: 'Transporte', icon: '🚗', essential: true },
  { name: 'Restaurantes', icon: '🍽️' },
  { name: 'Ocio', icon: '🎉' },
  { name: 'Suscripciones', icon: '📺' },
  { name: 'Salud', icon: '💊', essential: true },
  { name: 'Otros', icon: '📦' },
];

export type Action =
  | { type: 'createGroup'; name: string; currency: string; members: string[] }
  | { type: 'selectGroup'; id: ID }
  | { type: 'deleteGroup'; id: ID }
  | { type: 'updateGroup'; patch: Partial<Pick<Group, 'name' | 'currency'>> }
  | { type: 'addMember'; name: string }
  | { type: 'renameMember'; id: ID; name: string }
  | { type: 'removeMember'; id: ID }
  | { type: 'upsertCategory'; category: Category }
  | { type: 'removeCategory'; id: ID }
  | { type: 'upsertExpense'; expense: Expense }
  | { type: 'removeExpense'; id: ID }
  | { type: 'copyRecurring'; fromMonth: string; toMonth: string }
  | { type: 'addSettlement'; settlement: Settlement }
  | { type: 'removeSettlement'; id: ID }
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
        currency: a.currency,
        members: a.members.map((name) => ({ id: uid(), name })),
        categories: DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() })),
        expenses: [],
        settlements: [],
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
      return updateActive(state, (g) => ({ ...g, members: [...g.members, { id: uid(), name: a.name }] }));
    case 'renameMember':
      return updateActive(state, (g) => ({ ...g, members: g.members.map((m) => (m.id === a.id ? { ...m, name: a.name } : m)) }));
    case 'removeMember':
      return updateActive(state, (g) => ({ ...g, members: g.members.filter((m) => m.id !== a.id) }));
    case 'upsertCategory':
      return updateActive(state, (g) => ({ ...g, categories: upsert(g.categories, a.category) }));
    case 'removeCategory':
      return updateActive(state, (g) => ({ ...g, categories: g.categories.filter((c) => c.id !== a.id) }));
    case 'upsertExpense':
      return updateActive(state, (g) => ({ ...g, expenses: upsert(g.expenses, a.expense) }));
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
    case 'replaceState':
      return a.state;
  }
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

function load(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isValidState(parsed)) return parsed;
    }
  } catch {
    /* almacenamiento no disponible */
  }
  return empty;
}

/** Grupo de ejemplo con 4 meses de historial para explorar la app. */
export function demoState(today = todayISO()): AppState {
  const members: Member[] = [
    { id: uid(), name: 'Ana' },
    { id: uid(), name: 'Bruno' },
    { id: uid(), name: 'Carla' },
  ];
  const categories: Category[] = DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() }));
  const cat = (name: string) => categories.find((c) => c.name === name)!.id;
  categories.find((c) => c.name === 'Supermercado')!.budgetCents = 45000;
  categories.find((c) => c.name === 'Restaurantes')!.budgetCents = 15000;
  categories.find((c) => c.name === 'Ocio')!.budgetCents = 10000;

  const [ana, bruno, carla] = members;
  const all = members.map((m) => ({ memberId: m.id, value: 0 }));
  const expenses: Expense[] = [];
  const cur = monthOf(today);
  const curDay = Number(today.slice(8, 10));
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);

  for (let k = 3; k >= 0; k--) {
    const month = shiftMonth(cur, -k);
    const maxDay = k === 0 ? curDay : 28;
    const add = (day: number, description: string, amount: number, category: string, paidBy: Member, extra: Partial<Expense> = {}) => {
      if (day > maxDay) return;
      expenses.push({
        id: uid(),
        description,
        amountCents: Math.round(amount * 100),
        categoryId: cat(category),
        paidBy: paidBy.id,
        date: `${month}-${String(day).padStart(2, '0')}`,
        splitMode: 'equal',
        splits: all,
        ...extra,
      });
    };
    add(1, 'Alquiler', 1200, 'Vivienda', ana, { recurring: true });
    add(3, 'Internet + móvil', 55, 'Suministros', bruno, { recurring: true });
    add(5, 'Plataforma de streaming', 15.99, 'Suscripciones', carla, { recurring: true });
    add(5, 'Música en streaming', 10.99, 'Suscripciones', carla, { recurring: true });
    add(8, 'Gimnasio (Ana y Bruno)', 60, 'Salud', ana, {
      recurring: true,
      splits: [{ memberId: ana.id, value: 0 }, { memberId: bruno.id, value: 0 }],
    });
    add(12, 'Luz', 70 + Math.round(rnd() * 40), 'Suministros', bruno);
    for (let w = 0; w < 4; w++) add(2 + w * 7, 'Compra semanal', 85 + Math.round(rnd() * 30) + (k === 0 ? 25 : 0), 'Supermercado', [ana, bruno, carla][w % 3]);
    add(14, 'Cena fuera', 60 + Math.round(rnd() * 30) + (k === 0 ? 45 : 0), 'Restaurantes', bruno);
    add(21, 'Pizza a domicilio', 32, 'Restaurantes', carla);
    add(18, 'Cine', 27, 'Ocio', ana);
    const coffees = k === 0 ? 9 : 4;
    for (let i = 0; i < coffees; i++) add(1 + i * 3, 'Café y bollería', 4.5 + Math.round(rnd() * 3), 'Restaurantes', [ana, bruno, carla][i % 3]);
    add(25, 'Gasolina viaje', 50, 'Transporte', carla, {
      splitMode: 'percent',
      splits: [{ memberId: ana.id, value: 50 }, { memberId: carla.id, value: 50 }],
    });
  }

  const g: Group = {
    id: uid(),
    name: 'Piso compartido (ejemplo)',
    currency: 'EUR',
    members,
    categories,
    expenses,
    settlements: [{ id: uid(), from: carla.id, to: ana.id, amountCents: 40000, date: `${shiftMonth(cur, -1)}-28` }],
  };
  return { version: 1, groups: [g], activeGroupId: g.id };
}

interface Ctx {
  state: AppState;
  group: Group | null;
  dispatch: (a: Action) => void;
}
const StoreContext = createContext<Ctx | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, load);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* ignorar */
    }
  }, [state]);
  const group = state.groups.find((g) => g.id === state.activeGroupId) ?? null;
  return <StoreContext.Provider value={{ state, group, dispatch }}>{children}</StoreContext.Provider>;
}

export function useStore(): Ctx {
  const c = useContext(StoreContext);
  if (!c) throw new Error('useStore fuera de StoreProvider');
  return c;
}
