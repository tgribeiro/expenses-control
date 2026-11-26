/** Todos los importes se guardan como enteros en céntimos para evitar errores de coma flotante. */
export function parseAmount(input: string | number): number {
  const n = typeof input === 'number' ? input : Number(input.trim().replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}

export function formatMoney(cents: number, currency = 'EUR'): string {
  try {
    return new Intl.NumberFormat('es', { style: 'currency', currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

export const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
