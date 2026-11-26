export type ID = string;

export interface Member {
  id: ID;
  name: string;
}

export interface Category {
  id: ID;
  name: string;
  icon: string;
  /** Presupuesto mensual en céntimos (opcional). */
  budgetCents?: number;
  /** Gasto esencial (vivienda, suministros...) frente a discrecional (ocio...). */
  essential?: boolean;
}

/**
 * - equal: a partes iguales entre los participantes (value se ignora)
 * - percent: value = porcentaje (debe sumar 100)
 * - shares: value = peso/proporción (p.ej. 2 y 1)
 * - exact: value = importe en céntimos (debe sumar el total)
 */
export type SplitMode = 'equal' | 'percent' | 'shares' | 'exact';

export interface Split {
  memberId: ID;
  value: number;
}

export interface Expense {
  id: ID;
  description: string;
  amountCents: number;
  categoryId: ID;
  paidBy: ID;
  /** YYYY-MM-DD */
  date: string;
  splitMode: SplitMode;
  splits: Split[];
  /** Gasto fijo que se repite cada mes (alquiler, suscripciones...). */
  recurring?: boolean;
  notes?: string;
}

/** Pago directo entre miembros para saldar deudas. */
export interface Settlement {
  id: ID;
  from: ID;
  to: ID;
  amountCents: number;
  date: string;
}

export interface Group {
  id: ID;
  name: string;
  currency: string;
  members: Member[];
  categories: Category[];
  expenses: Expense[];
  settlements: Settlement[];
}

export interface AppState {
  version: 1;
  groups: Group[];
  activeGroupId: ID | null;
}
