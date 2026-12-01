export type ID = string;

export interface Member {
  id: ID;
  name: string;
  /** Ya no participa en gastos nuevos, pero se conserva su historial. */
  archived?: boolean;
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
 * Cómo se calculan las cuotas:
 * - frances: cuota constante; al principio se pagan más intereses que capital.
 * - aleman: capital constante en cada cuota; la cuota baja con el tiempo.
 * - americano: cada mes solo intereses; el capital se devuelve en la última cuota.
 * - manual: se indica el total a pagar (intereses incluidos) y se divide en cuotas iguales.
 */
export type AmortizationSystem = 'frances' | 'aleman' | 'americano' | 'manual';

export type LenderType = 'banco' | 'financiera' | 'cooperativa' | 'tarjeta' | 'comercio' | 'persona' | 'otro';

/**
 * Deuda o préstamo. Si está en un espacio personal es solo mía; en uno compartido, del grupo.
 * - owe: se debe dinero (préstamo bancario, compra financiada...). Las cuotas pagadas son gastos.
 * - lent: se prestó dinero a un tercero. Lo que devuelve son ingresos.
 */
export interface Debt {
  id: ID;
  name: string;
  direction: 'owe' | 'lent';
  /** Entidad: banco, financiera, persona o comercio. */
  counterparty: string;
  lenderType?: LenderType;
  /** Ausente en datos antiguos = 'manual'. */
  system?: AmortizationSystem;
  /** Capital prestado (sistemas con interés). */
  principalCents?: number;
  /** Tasa nominal anual en % (TNA), p. ej. 18.5. */
  annualRatePct?: number;
  /** Total a pagar/cobrar, intereses incluidos. En los sistemas con interés se calcula a partir del cronograma. */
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

/** personal: solo yo, sin repartos · shared: varias personas. */
export type GroupKind = 'personal' | 'shared';

export interface Group {
  id: ID;
  name: string;
  /** Ausente en datos antiguos = 'shared'. */
  kind?: GroupKind;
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

export const isPersonal = (g: Group): boolean => g.kind === 'personal';
export const activeMembers = (g: Group): Member[] => g.members.filter((m) => !m.archived);

/** ¿Tiene la persona algún movimiento asociado? */
export function memberHasActivity(g: Group, id: ID): boolean {
  const inSplits = (splits: Split[]) => splits.some((s) => s.memberId === id);
  return (
    g.expenses.some((e) => e.paidBy === id || inSplits(e.splits)) ||
    g.incomes.some((i) => i.receivedBy === id || inSplits(i.splits)) ||
    g.settlements.some((s) => s.from === id || s.to === id) ||
    g.debts.some((d) => inSplits(d.splits)) ||
    g.rentals.some((r) => inSplits(r.splits))
  );
}
