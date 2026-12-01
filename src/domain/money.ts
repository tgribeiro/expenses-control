/**
 * Todos los importes se guardan como enteros en céntimos (centésimas de la unidad)
 * para evitar errores de coma flotante. En monedas sin decimales (p. ej. guaraníes)
 * los importes son siempre múltiplos de 100.
 */

export const CURRENCIES = ['PYG', 'USD', 'BRL', 'ARS', 'EUR', 'UYU', 'CLP', 'MXN', 'COP', 'PEN', 'BOB', 'GBP'];

/** Nº de decimales que usa la moneda (PYG = 0, USD = 2). */
export function fractionDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('es', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** Unidad mínima de la moneda expresada en céntimos (PYG = 100, USD = 1). */
export function currencyUnit(currency: string): number {
  return 10 ** (2 - Math.min(2, fractionDigits(currency)));
}

/**
 * Convierte texto introducido por el usuario a céntimos.
 * - Monedas sin decimales: se ignoran puntos/comas como separadores de miles ("1.500.000").
 * - Con decimales: acepta "12,34", "12.34", "1.234,56" y "1,234.56".
 */
export function parseAmount(input: string | number, currency = 'EUR'): number {
  if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input * 100) : NaN;
  const s = input.trim().replace(/\s/g, '').replace(/[^\d.,-]/g, '');
  if (!s || !/\d/.test(s)) return NaN;
  if (fractionDigits(currency) === 0) {
    const digits = s.replace(/[.,]/g, '');
    return /^-?\d+$/.test(digits) ? Number(digits) * 100 : NaN;
  }
  const lastSep = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  let normalized = s;
  if (lastSep >= 0) {
    const decimals = s.length - lastSep - 1;
    const intPart = s.slice(0, lastSep).replace(/[.,]/g, '');
    const multipleSeps = (s.match(/[.,]/g) ?? []).length > 1;
    // "1.500" con un solo separador y 3 dígitos detrás se interpreta como miles.
    normalized = decimals === 3 && !multipleSeps ? intPart + s.slice(lastSep + 1) : `${intPart}.${s.slice(lastSep + 1)}`;
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

/** Texto para precargar un campo de importe. */
export function amountToInput(cents: number, currency = 'EUR'): string {
  const fd = fractionDigits(currency);
  return new Intl.NumberFormat('es', { minimumFractionDigits: fd, maximumFractionDigits: fd, useGrouping: fd === 0 }).format(cents / 100);
}

export function formatMoney(cents: number, currency = 'EUR'): string {
  try {
    return new Intl.NumberFormat(currency === 'PYG' ? 'es-PY' : 'es', { style: 'currency', currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

export const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
