import { describe, expect, it } from 'vitest';
import { demoState } from '../store';
import { parseNotification, suggestCategory } from './notification';

describe('lectura de notificaciones de pago', () => {
  it('Google Wallet: comercio en el título, monto y tarjeta en el texto', () => {
    expect(parseNotification('SUPERMERCADO STOCK', 'Gs. 150.000 con Visa •••• 1234')).toEqual({
      amountCents: 15_000_000, currency: 'PYG', merchant: 'SUPERMERCADO STOCK', last4: '1234',
    });
    expect(parseNotification('Shell Mcal. López', '₲250.000,00 con Mastercard ••5678')).toMatchObject({ amountCents: 25_000_000, last4: '5678', merchant: 'Shell Mcal. López' });
  });
  it('comercio dentro del texto cuando el título es genérico', () => {
    expect(parseNotification('Google Wallet', 'Pagaste PYG 45.500 en Farmacia Catedral con Visa ••4321')).toMatchObject({
      amountCents: 4_550_000, merchant: 'Farmacia Catedral', last4: '4321',
    });
  });
  it('otras monedas y monto después del número', () => {
    expect(parseNotification('Netflix', 'US$ 12.99 con Visa •••• 1111')).toMatchObject({ amountCents: 1299, currency: 'USD' });
    expect(parseNotification('Kiosco', 'Compra de 35.000 Gs aprobada')).toMatchObject({ amountCents: 3_500_000, currency: 'PYG' });
  });
  it('notificaciones que no son pagos no tienen monto', () => {
    expect(parseNotification('Google Wallet', 'Tu tarjeta está lista para usar').amountCents).toBeUndefined();
  });
});

describe('sugerencia de categoría', () => {
  const g = demoState('2026-11-20').groups[0];
  const name = (id: string) => g.categories.find((c) => c.id === id)?.name;
  it('aprende de compras anteriores con la misma descripción', () => {
    expect(name(suggestCategory(g, 'Chipa y café'))).toBe('Restaurantes');
  });
  it('usa palabras clave y cae en "Otros" si no sabe', () => {
    expect(name(suggestCategory(g, 'SUPERMERCADO STOCK'))).toBe('Supermercado');
    expect(name(suggestCategory(g, 'COPETROL AVDA ESPAÑA'))).toBe('Transporte');
    expect(name(suggestCategory(g, 'Comercio XYZ'))).toBe('Otros');
  });
});
