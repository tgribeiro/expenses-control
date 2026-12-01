# expenses-control · Gastos Compartidos

Aplicación web para controlar gastos compartidos (pareja, casa, familia, viajes) con seguimiento mensual y recomendaciones para optimizar el gasto. Pensada para guaraníes (PYG) y para usarse desde el celular.

- **Gastos** con 4 modos de reparto: iguales, porcentaje, proporción e importe exacto.
- **Gastos fijos** mensuales que se copian al mes siguiente con un clic.
- **Resumen mensual**: total, proyección a fin de mes, comparación con el mes anterior y la media, desglose por categoría y persona, evolución de 6 meses.
- **Presupuestos** por categoría con avisos.
- **Deudas y préstamos** personales (solo las ves tú) o grupales (las ve todo el espacio): sistema francés, alemán o americano con tasa anual (TNA), entidad, cronograma de cuotas, vencimientos y atrasos. "Mi parte" junta tus deudas personales y tu parte de las grupales.
- **Alquiler**: cobro mensual de propiedades compartidas, meses atrasados y reparto entre propietarios.
- **Saldos** y liquidación con el mínimo número de pagos (incluye cuotas y cobros).
- **Optimizar**: recomendaciones explicables con ahorro estimado (presupuestos, categorías que crecen, gastos hormiga, suscripciones…).
- **Espacios personales y compartidos**: los personales no tienen repartos ni saldos.
- **Mi parte**: lo que te corresponde a ti sumando todos tus espacios (por espacio, por categoría y saldo total), separado por moneda.
- **Servidor propio con sincronización**: cada persona entra con su cuenta desde su celular y registra sus gastos; acceso solo con código de invitación; funciona sin conexión y sincroniza al volver.
- **Carga automática de pagos** con Google Wallet (Android + MacroDroid): cada pago llega a una bandeja para confirmarlo con categoría sugerida.
- Exportación CSV / copia de seguridad JSON. Sin servidor, funciona igual guardando los datos en el navegador.

**Para instalarlo en tu servidor Ubuntu, sigue [`docs/SERVIDOR.md`](docs/SERVIDOR.md).**

El diseño completo (modelo de datos, algoritmos, arquitectura y hoja de ruta) está en [`docs/DISENO.md`](docs/DISENO.md).

## Uso

```bash
npm install
npm run dev      # app en modo local (sin servidor): http://localhost:5173
npm test         # tests
npm run build    # compila la app (dist/) y el servidor (dist-server/)
npm start        # servidor + app con sincronización: http://localhost:8080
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
  sync/          sincronización: entidades, motor, API del cliente
  store.tsx      estado global + persistencia + datos de ejemplo
  components/    vistas (Resumen, Gastos, Deudas, Alquiler, Saldos, Optimizar, Ajustes)
server/          servidor Node (HTTP + SQLite, sin dependencias)
deploy/          servicio systemd
docs/DISENO.md   documento de diseño
docs/SERVIDOR.md instalación en Ubuntu
```
