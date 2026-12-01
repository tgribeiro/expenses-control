import type { Group, ID } from '../domain/types';

/**
 * Modelo de sincronización: un grupo se descompone en "entidades" independientes
 * (cada gasto, persona, deuda...) identificadas por colección + id. Así dos personas
 * pueden registrar gastos a la vez sin pisarse: solo chocan si editan el mismo elemento,
 * y en ese caso gana el último cambio que llega al servidor.
 */
export const COLLECTIONS = ['members', 'categories', 'expenses', 'incomes', 'debts', 'rentals', 'settlements'] as const;
export type Collection = (typeof COLLECTIONS)[number] | 'meta';

export interface Change {
  col: Collection;
  id: ID;
  /** null = eliminado. */
  data: unknown | null;
}

type Meta = Pick<Group, 'name' | 'currency' | 'kind'>;
const metaOf = (g: Group): Meta => ({ name: g.name, currency: g.currency, kind: g.kind ?? 'shared' });

export const changeKey = (groupId: ID, c: Pick<Change, 'col' | 'id'>) => `${groupId}|${c.col}|${c.id}`;

/** Todas las entidades de un grupo (para subir un grupo nuevo o importado). */
export function groupToChanges(g: Group): Change[] {
  const out: Change[] = [{ col: 'meta', id: 'group', data: metaOf(g) }];
  for (const col of COLLECTIONS) for (const item of g[col] as { id: ID }[]) out.push({ col, id: item.id, data: item });
  return out;
}

/**
 * Cambios entre dos versiones de un grupo. El reducer es inmutable, así que basta
 * comparar referencias: un elemento que no cambió conserva el mismo objeto.
 */
export function diffGroups(prev: Group | undefined, next: Group): Change[] {
  if (!prev) return groupToChanges(next);
  const out: Change[] = [];
  const pm = metaOf(prev);
  const nm = metaOf(next);
  if (pm.name !== nm.name || pm.currency !== nm.currency || pm.kind !== nm.kind) out.push({ col: 'meta', id: 'group', data: nm });
  for (const col of COLLECTIONS) {
    const a = prev[col] as { id: ID }[];
    const b = next[col] as { id: ID }[];
    if (a === b) continue;
    const before = new Map(a.map((x) => [x.id, x]));
    for (const item of b) {
      if (before.get(item.id) !== item) out.push({ col, id: item.id, data: item });
      before.delete(item.id);
    }
    for (const id of before.keys()) out.push({ col, id, data: null });
  }
  return out;
}

export function emptyGroup(id: ID): Group {
  return { id, name: 'Sin nombre', kind: 'shared', currency: 'PYG', members: [], categories: [], expenses: [], settlements: [], debts: [], rentals: [], incomes: [] };
}

/** Aplica cambios recibidos del servidor. Devuelve el mismo objeto si no cambia nada. */
export function applyChanges(g: Group, changes: Change[]): Group {
  if (changes.length === 0) return g;
  let next: Group = { ...g };
  for (const c of changes) {
    if (c.col === 'meta') {
      if (c.data) next = { ...next, ...(c.data as Meta) };
      continue;
    }
    if (!(COLLECTIONS as readonly string[]).includes(c.col)) continue;
    const list = next[c.col] as { id: ID }[];
    const i = list.findIndex((x) => x.id === c.id);
    let updated: { id: ID }[];
    if (c.data === null) updated = i >= 0 ? list.filter((x) => x.id !== c.id) : list;
    else if (i >= 0) updated = list.map((x) => (x.id === c.id ? (c.data as { id: ID }) : x));
    else updated = [...list, c.data as { id: ID }];
    next = { ...next, [c.col]: updated };
  }
  return next;
}
