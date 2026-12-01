import { sum } from './money';
import { monthOf, shiftMonth, type MonthKey } from './monthly';
import type { Debt, Group, Rental } from './types';

/** Suma `n` meses a una fecha conservando el día (acotado al último día del mes). */
export function addMonths(date: string, n: number): string {
  const month = shiftMonth(monthOf(date), n);
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(Number(date.slice(8, 10)), last)).padStart(2, '0')}`;
}

/** Importe de cada cuota; la última absorbe el redondeo. */
export function installmentAmount(debt: Pick<Debt, 'totalCents' | 'installments'>, unit = 1): number {
  const n = Math.max(1, debt.installments);
  return Math.ceil(debt.totalCents / n / unit) * unit;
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
  /** Pagado (owe) o cobrado (lent) hasta ahora. */
  doneCents: number;
  remainingCents: number;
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
  const movements = debtPayments(group, debt).filter((p) => p.kind !== 'desembolso');
  const doneCents = Math.min(debt.totalCents, sum(movements.map((p) => p.amountCents)));
  const inst = installmentAmount(debt, unit);
  const installmentsDone = Math.min(debt.installments, Math.floor(doneCents / inst + 1e-9));
  const finished = doneCents >= debt.totalCents;
  let dueSoFar = 0;
  for (let k = 0; k < debt.installments; k++) if (addMonths(debt.firstDueDate, k) < today) dueSoFar++; // vence hoy ≠ vencida
  const expectedCents = Math.min(debt.totalCents, dueSoFar * inst);
  const overdueCents = finished ? 0 : Math.max(0, expectedCents - doneCents);
  return {
    doneCents,
    remainingCents: debt.totalCents - doneCents,
    installmentCents: inst,
    installmentsDone,
    overdueInstallments: finished ? 0 : Math.max(0, dueSoFar - installmentsDone),
    overdueCents,
    nextDueDate: finished ? null : addMonths(debt.firstDueDate, installmentsDone),
    finished,
    progress: debt.totalCents > 0 ? doneCents / debt.totalCents : 0,
  };
}

/** Cuotas de deudas (owe) que vencen en un mes. */
export function debtDueInMonth(group: Group, month: MonthKey, unit = 1): number {
  let total = 0;
  for (const d of group.debts) {
    if (d.direction !== 'owe') continue;
    for (let k = 0; k < d.installments; k++) if (monthOf(addMonths(d.firstDueDate, k)) === month) total += installmentAmount(d, unit);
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
