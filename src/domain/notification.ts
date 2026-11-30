import { parseAmount } from './money';
import type { Group, ID } from './types';

/** Datos de un pago extraídos de una notificación (Google Wallet, SMS del banco...). */
export interface ParsedPayment {
  amountCents?: number;
  currency?: string;
  merchant?: string;
  last4?: string;
}

const CURRENCY_TOKENS: [RegExp, string][] = [
  [/^(gs\.?|₲|pyg)$/i, 'PYG'],
  [/^(us\$|u\$s|usd|u\$d)$/i, 'USD'],
  [/^(r\$|brl)$/i, 'BRL'],
  [/^(€|eur)$/i, 'EUR'],
  [/^(ars)$/i, 'ARS'],
  [/^\$$/, 'USD'],
];
const CUR = String.raw`Gs\.?|₲|PYG|US\$|U\$S|U\$D|USD|R\$|BRL|€|EUR|ARS|\$`;
const NUM = String.raw`\d[\d.,]*\d|\d`;
const BEFORE = new RegExp(String.raw`(${CUR})\s?(${NUM})`, 'i');
const AFTER = new RegExp(String.raw`(${NUM})\s?(Gs\.?|₲|PYG|USD|BRL|EUR|ARS)(?![a-z])`, 'i');
const GENERIC_TITLES = /^(google\s*(wallet|pay)|wallet|pago|compra|pago realizado|compra realizada|transacci[oó]n|notificaci[oó]n)$/i;

const currencyOf = (token: string) => CURRENCY_TOKENS.find(([re]) => re.test(token.trim()))?.[1];

/** "150.000,00" en guaraníes → 150000 (los decimales no existen en PYG). */
function amountFrom(raw: string, currency: string): number | undefined {
  let s = raw;
  if (currency === 'PYG') s = s.replace(/[.,]\d{1,2}$/, '');
  const cents = parseAmount(s, currency);
  return Number.isFinite(cents) && cents > 0 ? cents : undefined;
}

export function parseNotification(title: string, text: string): ParsedPayment {
  const out: ParsedPayment = {};
  const all = `${title}\n${text}`;

  const before = all.match(BEFORE);
  const after = all.match(AFTER);
  if (before) {
    out.currency = currencyOf(before[1]);
    if (out.currency) out.amountCents = amountFrom(before[2], out.currency);
  } else if (after) {
    out.currency = currencyOf(after[2]);
    if (out.currency) out.amountCents = amountFrom(after[1], out.currency);
  }

  const card = all.match(/(?:•+|\*{2,}|x{2,}|terminad[ao] en|finalizad[ao] en|ending in)\s*(\d{4})/i);
  if (card) out.last4 = card[1];

  const t = title.trim();
  if (t && !GENERIC_TITLES.test(t) && !BEFORE.test(t)) out.merchant = t;
  else {
    const m = text.match(/\b(?:en|at|a)\s+(.+?)(?:\s+con\s|\s+with\s|\s+(?:•|\*)|[.;]\s|$)/i);
    if (m) out.merchant = m[1].replace(BEFORE, '').trim();
  }
  if (out.merchant) out.merchant = out.merchant.replace(/\s+/g, ' ').slice(0, 80);
  return out;
}

export const normalizeText = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Palabras clave → nombre de categoría por defecto. */
const KEYWORDS: [RegExp, string][] = [
  [/super|hiper|market|mercado|despensa|almacen|stock|biggie|real|salemma|kingo|carrefour/, 'Supermercado'],
  [/farmacia|farma|punto farma|catedral|clinica|sanatorio|hospital|laboratorio|optica/, 'Salud'],
  [/petro|shell|copetrol|puma|enex|esso|combustible|estacion|servicentro|uber|bolt|muv|peaje|taxi|parking|estacionamiento/, 'Transporte'],
  [/resto|restaurant|pizza|burger|mc ?donald|bk|kfc|cafe|coffee|bar|lomit|empanad|sushi|heladeria|panaderia|confiteria|pedidosya|monchis|chipa/, 'Restaurantes'],
  [/netflix|spotify|disney|hbo|max|prime|youtube|apple|google one|icloud|chatgpt|openai|anthropic|claude|steam|playstation|xbox/, 'Suscripciones'],
  [/ande|essap|tigo|personal|claro|copaco|vox|internet|telefonia/, 'Suministros'],
  [/cine|cinemark|teatro|entradas|ticket|boliche|club|gimnasio|gym/, 'Ocio'],
];

/**
 * Sugiere categoría: primero por compras anteriores en el mismo comercio,
 * luego por palabras clave del nombre, y si no, "Otros".
 */
export function suggestCategory(group: Group, merchant?: string): ID {
  const fallback = group.categories.find((c) => normalizeText(c.name) === 'otros')?.id ?? group.categories[0]?.id ?? '';
  if (!merchant) return fallback;
  const key = normalizeText(merchant);
  if (!key) return fallback;
  const counts = new Map<ID, number>();
  for (const e of group.expenses) {
    const d = normalizeText(e.description);
    if (d && (d === key || d.includes(key) || key.includes(d))) counts.set(e.categoryId, (counts.get(e.categoryId) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (best && group.categories.some((c) => c.id === best[0])) return best[0];
  for (const [re, name] of KEYWORDS) {
    if (re.test(key)) {
      const cat = group.categories.find((c) => normalizeText(c.name) === normalizeText(name));
      if (cat) return cat.id;
    }
  }
  return fallback;
}
