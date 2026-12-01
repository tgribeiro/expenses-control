import { sum } from './money';
import { monthOf, shiftMonth, type MonthKey } from './monthly';
import type { AmortizationSystem, Debt, Group, LenderType, Rental } from './types';

/** Suma `n` meses a una fecha conservando el día (acotado al último día del mes). */
export function addMonths(date: string, n: number): string {
  const month = shiftMonth(monthOf(date), n);
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(Number(date.slice(8, 10)), last)).padStart(2, '0')}`;
}

export const SYSTEM_LABELS: Record<AmortizationSystem, string> = {
  frances: 'Francés (cuota fija)',
  aleman: 'Alemán (capital fijo, cuota decreciente)',
  americano: 'Americano (solo intereses, capital al final)',
  manual: 'Sin cálculo (total fijo en cuotas iguales)',
};

export const LENDER_LABELS: Record<LenderType, string> = {
  banco: '🏦 Banco',
  financiera: '🏢 Financiera',
  cooperativa: '🤝 Cooperativa',
  tarjeta: '💳 Tarjeta de crédito',
  comercio: '🛒 Comercio',
  persona: '🙋 Persona',
  otro: '📄 Otro',
};

export const debtSystem = (d: Pick<Debt, 'system'>): AmortizationSystem => d.system ?? 'manual';
export const hasInterest = (d: Pick<Debt, 'system'>) => debtSystem(d) !== 'manual';

type ScheduleInput = Pick<Debt, 'totalCents' | 'installments' | 'firstDueDate' | 'system' | 'principalCents' | 'annualRatePct'>;

export interface ScheduleRow {
  /** Nº de cuota, desde 1. */
  n: number;
  date: string;
  paymentCents: number;
  interestCents: number;
  principalCents: number;
  /** Capital pendiente después de esta cuota. */
  balanceCents: number;
}

const roundTo = (x: number, unit: number) => Math.round(x / unit) * unit;

/**
 * Cronograma de cuotas. Los importes se redondean a la unidad de la moneda
 * (en guaraníes, sin decimales) y la última cuota absorbe el redondeo.
 */
export function debtSchedule(debt: ScheduleInput, unit = 1): ScheduleRow[] {
  const n = Math.max(1, Math.floor(debt.installments) || 1);
  const date = (k: number) => addMonths(debt.firstDueDate, k);
  const system = debtSystem(debt);
  const rows: ScheduleRow[] = [];

  if (system === 'manual') {
    const total = Math.max(0, debt.totalCents);
    const inst = Math.ceil(total / n / unit) * unit;
    let left = total;
    for (let k = 0; k < n; k++) {
      const pay = k === n - 1 ? left : Math.min(inst, left);
      left -= pay;
      rows.push({ n: k + 1, date: date(k), paymentCents: pay, interestCents: 0, principalCents: pay, balanceCents: left });
    }
    return rows;
  }

  const P = Math.max(0, debt.principalCents ?? 0);
  const i = Math.max(0, debt.annualRatePct ?? 0) / 100 / 12;
  const french = i > 0 ? (P * i) / (1 - (1 + i) ** -n) : P / n;
  const germanPrincipal = roundTo(P / n, unit);
  let balance = P;
  for (let k = 0; k < n; k++) {
    const last = k === n - 1;
    const interest = roundTo(balance * i, unit);
    let principal: number;
    if (last) principal = balance;
    else if (system === 'frances') principal = Math.min(balance, Math.max(0, roundTo(french, unit) - interest));
    else if (system === 'aleman') principal = Math.min(balance, germanPrincipal);
    else principal = 0; // americano
    balance -= principal;
    rows.push({ n: k + 1, date: date(k), paymentCents: principal + interest, interestCents: interest, principalCents: principal, balanceCents: balance });
  }
  return rows;
}

export function scheduleTotals(rows: ScheduleRow[]) {
  return {
    totalCents: sum(rows.map((r) => r.paymentCents)),
    interestCents: sum(rows.map((r) => r.interestCents)),
    principalCents: sum(rows.map((r) => r.principalCents)),
  };
}

/** Total a pagar según el cronograma (intereses incluidos). */
export const debtTotal = (debt: ScheduleInput, unit = 1) => scheduleTotals(debtSchedule(debt, unit)).totalCents;

/** Importe de la primera cuota (en el sistema francés y en el manual, la de todas salvo la última). */
export function installmentAmount(debt: Pick<Debt, 'totalCents' | 'installments'> & Partial<ScheduleInput>, unit = 1): number {
  return debtSchedule({ firstDueDate: '2000-01-01', ...debt }, unit)[0]?.paymentCents ?? 0;
}

export interface DebtPayment {
  id: string;
  date: string;
  amountCents: number;
  memberId: string;
  kind: 'cuota' | 'cobro' | 'desembolso';
}

/** Movimientos asociados a una deuda/préstamo. */
export function debtPayments(group: Group, debt: Debt): DebtPayment[] {
  const out: DebtPayment[] = [];
  for (const e of group.expenses)
    if (e.debtId === debt.id)
      out.push({ id: e.id, date: e.date, amountCents: e.amountCents, memberId: e.paidBy, kind: debt.direction === 'owe' ? 'cuota' : 'desembolso' });
  for (const i of group.incomes)
    if (i.debtId === debt.id) out.push({ id: i.id, date: i.date, amountCents: i.amountCents, memberId: i.receivedBy, kind: 'cobro' });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export interface DebtStatus {
  /** Total según el cronograma (intereses incluidos). */
  totalCents: number;
  /** Intereses de todo el préstamo (0 si no se calculan). */
  interestCents: number;
  /** Pagado (owe) o cobrado (lent) hasta ahora. */
  doneCents: number;
  remainingCents: number;
  /** Capital que queda por devolver tras las cuotas cubiertas. */
  remainingPrincipalCents: number;
  /** Importe de la próxima cuota pendiente (o de la última, si está saldada). */
  installmentCents: number;
  /** Cuotas completas cubiertas. */
  installmentsDone: number;
  /** Cuotas cuyo vencimiento ya pasó y no están cubiertas. */
  overdueInstallments: number;
  overdueCents: number;
  /** Próximo vencimiento pendiente (null si está saldada). */
  nextDueDate: string | null;
  finished: boolean;
  progress: number;
}

export function debtStatus(group: Group, debt: Debt, today: string, unit = 1): DebtStatus {
  const rows = debtSchedule(debt, unit);
  const { totalCents, interestCents } = scheduleTotals(rows);
  const movements = debtPayments(group, debt).filter((p) => p.kind !== 'desembolso');
  const doneCents = Math.min(totalCents, sum(movements.map((p) => p.amountCents)));
  // Acumulado del cronograma: cuántas cuotas completas cubre lo pagado.
  const cumulative: number[] = [];
  let acc = 0;
  for (const r of rows) cumulative.push((acc += r.paymentCents));
  const installmentsDone = cumulative.filter((c) => c <= doneCents).length;
  const finished = doneCents >= totalCents;
  const dueSoFar = rows.filter((r) => r.date < today).length; // vence hoy ≠ vencida
  const expectedCents = dueSoFar > 0 ? cumulative[dueSoFar - 1] : 0;
  const overdueCents = finished ? 0 : Math.max(0, expectedCents - doneCents);
  const startBalance = rows.length ? rows[0].balanceCents + rows[0].principalCents : 0;
  return {
    totalCents,
    interestCents,
    doneCents,
    remainingCents: totalCents - doneCents,
    remainingPrincipalCents: installmentsDone > 0 ? rows[installmentsDone - 1].balanceCents : startBalance,
    installmentCents: rows[Math.min(installmentsDone, rows.length - 1)]?.paymentCents ?? 0,
    installmentsDone,
    overdueInstallments: finished ? 0 : Math.max(0, dueSoFar - installmentsDone),
    overdueCents,
    nextDueDate: finished ? null : (rows[installmentsDone]?.date ?? null),
    finished,
    progress: totalCents > 0 ? doneCents / totalCents : 0,
  };
}

/** Cuotas de deudas (owe) que vencen en un mes. */
export function debtDueInMonth(group: Group, month: MonthKey, unit = 1): number {
  let total = 0;
  for (const d of group.debts) {
    if (d.direction !== 'owe') continue;
    for (const r of debtSchedule(d, unit)) if (monthOf(r.date) === month) total += r.paymentCents;
  }
  return total;
}

export type RentState = 'cobrado' | 'parcial' | 'pendiente' | 'atrasado' | 'fuera de contrato';

export interface RentMonth {
  month: MonthKey;
  dueDate: string;
  expected: number;
  collected: number;
  state: RentState;
}

export const isRentalActive = (r: Rental, month: MonthKey) => month >= r.startMonth && (!r.endMonth || month <= r.endMonth);

export function rentDueDate(r: Rental, month: MonthKey): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(Math.max(1, r.dueDay), last)).padStart(2, '0')}`;
}

export function rentMonth(group: Group, r: Rental, month: MonthKey, today: string): RentMonth {
  const dueDate = rentDueDate(r, month);
  const collected = sum(group.incomes.filter((i) => i.rentalId === r.id && i.period === month).map((i) => i.amountCents));
  if (!isRentalActive(r, month)) return { month, dueDate, expected: 0, collected, state: 'fuera de contrato' };
  const state: RentState =
    collected >= r.rentCents ? 'cobrado' : today > dueDate ? 'atrasado' : collected > 0 ? 'parcial' : 'pendiente';
  return { month, dueDate, expected: r.rentCents, collected, state };
}

/** Meses vencidos sin cobrar del todo, desde el inicio del contrato hasta hoy. */
export function rentArrears(group: Group, r: Rental, today: string): RentMonth[] {
  const out: RentMonth[] = [];
  const last = monthOf(today);
  for (let m = r.startMonth; m <= last && (!r.endMonth || m <= r.endMonth); m = shiftMonth(m, 1)) {
    const rm = rentMonth(group, r, m, today);
    if (rm.state === 'atrasado') out.push(rm);
    if (out.length > 120) break;
  }
  return out;
}
