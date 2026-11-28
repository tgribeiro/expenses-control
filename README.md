# expenses-control · Gastos Compartidos

Aplicación web para controlar gastos compartidos (pareja, casa, familia, viajes) con seguimiento mensual y recomendaciones para optimizar el gasto. Pensada para guaraníes (PYG) y para usarse desde el celular.

- **Gastos** con 4 modos de reparto: iguales, porcentaje, proporción e importe exacto.
- **Gastos fijos** mensuales que se copian al mes siguiente con un clic.
- **Resumen mensual**: total, proyección a fin de mes, comparación con el mes anterior y la media, desglose por categoría y persona, evolución de 6 meses.
- **Presupuestos** por categoría con avisos.
- **Deudas y préstamos** en conjunto: lo que debemos (cuotas, vencimientos, atrasos) y lo que nos deben.
- **Alquiler**: cobro mensual de propiedades compartidas, meses atrasados y reparto entre propietarios.
- **Saldos** y liquidación con el mínimo número de pagos (incluye cuotas y cobros).
- **Optimizar**: recomendaciones explicables con ahorro estimado (presupuestos, categorías que crecen, gastos hormiga, suscripciones…).
- Exportación CSV / copia de seguridad JSON. Los datos se guardan en el navegador.

El diseño completo (modelo de datos, algoritmos, arquitectura y hoja de ruta) está en [`docs/DISENO.md`](docs/DISENO.md).

## Uso

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # tests de la lógica de dominio
npm run build    # typecheck + build de producción en dist/
```

En la primera pantalla puedes pulsar **"Probar con datos de ejemplo"** para cargar una casa compartida en guaraníes con 4 meses de historial, un alquiler y dos deudas.

## Estructura

```
src/
  domain/        lógica pura y testeada
    types.ts       modelo de datos
    split.ts       repartos (método del mayor resto)
    balances.ts    saldos y simplificación de deudas
    monthly.ts     resúmenes, proyección, tendencias
    finance.ts     deudas, préstamos y alquileres
    insights.ts    motor de optimización
  store.tsx      estado global + persistencia + datos de ejemplo
  components/    vistas (Resumen, Gastos, Deudas, Alquiler, Saldos, Optimizar, Ajustes)
docs/DISENO.md   documento de diseño
```
