# expenses-control · Gastos Compartidos

Aplicación web para controlar gastos compartidos (pareja, piso, familia, viajes) con seguimiento mensual y recomendaciones para optimizar el gasto.

- **Gastos** con 4 modos de reparto: iguales, porcentaje, proporción e importe exacto.
- **Gastos fijos** mensuales que se copian al mes siguiente con un clic.
- **Resumen mensual**: total, proyección a fin de mes, comparación con el mes anterior y la media, desglose por categoría y persona, evolución de 6 meses.
- **Presupuestos** por categoría con avisos.
- **Saldos** y liquidación con el mínimo número de pagos.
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

En la primera pantalla puedes pulsar **"Probar con datos de ejemplo"** para cargar un piso compartido con 4 meses de historial.

## Estructura

```
src/
  domain/        lógica pura y testeada
    types.ts       modelo de datos
    split.ts       repartos (método del mayor resto)
    balances.ts    saldos y simplificación de deudas
    monthly.ts     resúmenes, proyección, tendencias
    insights.ts    motor de optimización
  store.tsx      estado global + persistencia + datos de ejemplo
  components/    vistas (Resumen, Gastos, Saldos, Optimizar, Ajustes)
docs/DISENO.md   documento de diseño
```
