import { sum } from './money';
import type { Expense, ID } from './types';

type SplitInput = Pick<Expense, 'amountCents' | 'splitMode' | 'splits'>;

/**
 * Reparte `total` céntimos según pesos usando el método del mayor resto,
 * de modo que la suma de las partes sea exactamente el total.
 */
export function distribute(total: number, ids: ID[], weights: number[]): Record<ID, number> {
  const sumW = sum(weights);
  if (ids.length === 0 || sumW <= 0) return {};
  const raw = weights.map((w) => (total * w) / sumW);
  const parts = raw.map(Math.floor);
  const remainder = total - sum(parts);
  const order = raw
    .map((r, i) => ({ i, frac: r - parts[i] }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; k < remainder; k++) parts[order[k % order.length].i]++;
  const out: Record<ID, number> = {};
  ids.forEach((id, i) => (out[id] = (out[id] ?? 0) + parts[i]));
  return out;
}

/** Cuánto le corresponde pagar a cada participante de un gasto. */
export function computeShares(e: SplitInput): Record<ID, number> {
  if (e.splitMode === 'exact') {
    const out: Record<ID, number> = {};
    for (const s of e.splits) if (s.value > 0) out[s.memberId] = (out[s.memberId] ?? 0) + Math.round(s.value);
    return out;
  }
  const parts = e.splitMode === 'equal' ? e.splits : e.splits.filter((s) => s.value > 0);
  const weights = e.splitMode === 'equal' ? parts.map(() => 1) : parts.map((s) => s.value);
  return distribute(e.amountCents, parts.map((p) => p.memberId), weights);
}

/** Devuelve un mensaje de error o null si el reparto es válido. */
export function validateSplit(e: SplitInput): string | null {
  if (!Number.isInteger(e.amountCents) || e.amountCents <= 0) return 'El importe debe ser mayor que 0.';
  if (e.splits.length === 0) return 'Selecciona al menos un participante.';
  switch (e.splitMode) {
    case 'equal':
      return null;
    case 'percent': {
      const total = sum(e.splits.map((s) => s.value));
      return Math.abs(total - 100) < 0.01 ? null : `Los porcentajes suman ${total}%, deben sumar 100%.`;
    }
    case 'shares':
      return sum(e.splits.map((s) => s.value)) > 0 ? null : 'Las proporciones deben ser mayores que 0.';
    case 'exact': {
      const total = sum(e.splits.map((s) => Math.round(s.value)));
      return total === e.amountCents
        ? null
        : `Los importes suman ${(total / 100).toFixed(2)}, deben sumar ${(e.amountCents / 100).toFixed(2)}.`;
    }
  }
}
