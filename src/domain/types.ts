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
  /** Categoría de sistema para cuotas de deudas y préstamos. */
  kind?: 'debt';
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
  /** Si es el pago de una cuota (deuda) o el dinero entregado en un préstamo. */
  debtId?: ID;
}

/**
 * Deuda o préstamo asumido en conjunto.
 * - owe: el grupo debe dinero (préstamo bancario, compra financiada...). Las cuotas pagadas son gastos.
 * - lent: el grupo prestó dinero a un tercero. Lo que devuelve son ingresos.
 */
export interface Debt {
  id: ID;
  name: string;
  direction: 'owe' | 'lent';
  /** Banco, persona o comercio. */
  counterparty: string;
  /** Total a pagar/cobrar, intereses incluidos. */
  totalCents: number;
  /** Nº de cuotas (1 = pago único). */
  installments: number;
  /** Fecha de la primera cuota (YYYY-MM-DD). Las siguientes, mensuales. */
  firstDueDate: string;
  /** Cómo se reparte la responsabilidad (owe) o lo que se cobra (lent). */
  splitMode: SplitMode;
  splits: Split[];
  notes?: string;
}

/** Propiedad alquilada a un inquilino; el cobro se reparte entre los propietarios. */
export interface Rental {
  id: ID;
  name: string;
  tenant: string;
  rentCents: number;
  /** Día del mes en que vence el alquiler. */
  dueDay: number;
  /** Primer mes de contrato (YYYY-MM). */
  startMonth: string;
  /** Último mes de contrato (YYYY-MM), si terminó. */
  endMonth?: string;
  splitMode: SplitMode;
  splits: Split[];
  notes?: string;
}

/** Dinero que entra al grupo (cobro de alquiler, devolución de un préstamo). */
export interface Income {
  id: ID;
  description: string;
  amountCents: number;
  /** YYYY-MM-DD */
  date: string;
  /** Quién recibió el dinero (lo tiene en su poder). */
  receivedBy: ID;
  splitMode: SplitMode;
  splits: Split[];
  rentalId?: ID;
  /** Mes al que corresponde el cobro del alquiler (YYYY-MM). */
  period?: string;
  debtId?: ID;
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
  debts: Debt[];
  rentals: Rental[];
  incomes: Income[];
}

export interface AppState {
  version: 1;
  groups: Group[];
  activeGroupId: ID | null;
}
