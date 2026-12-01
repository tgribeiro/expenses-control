# Diseño: aplicación de control de gastos compartidos

## 1. Objetivo

Que un grupo de personas que comparten gastos (pareja, piso compartido, familia, viaje) pueda:

1. **Registrar** gastos en segundos, indicando quién pagó y cómo se reparte.
2. **Saber en todo momento quién debe a quién** y saldar cuentas con el mínimo número de pagos.
3. **Hacer seguimiento mensual**: cuánto se gasta, en qué, y cómo evoluciona respecto a meses anteriores.
4. **Optimizar**: recibir recomendaciones concretas, explicables y cuantificadas para gastar menos.
5. **Gestionar deudas y préstamos asumidos en conjunto** (lo que debemos y lo que nos deben), con sus cuotas.
6. **Controlar el cobro de alquileres** de propiedades compartidas y repartir lo cobrado entre los propietarios.

## 2. Usuarios y casos de uso

| Perfil | Necesidad principal |
|---|---|
| Pareja / familia | Repartir gastos del hogar de forma proporcional a ingresos (p. ej. 60/40) y controlar el presupuesto mensual. |
| Piso compartido | Gastos fijos (alquiler, luz, internet) a partes iguales + compras comunes; saldar a final de mes. |
| Viaje / evento | Muchos gastos puntuales, repartos variados, liquidación final. |

Casos de uso clave:
- Añadir un gasto (descripción, importe, fecha, categoría, pagador, reparto).
- Marcar un gasto como **fijo mensual** y copiarlo automáticamente al mes siguiente.
- Ver el **resumen del mes** y la **proyección a fin de mes**.
- Definir **presupuestos por categoría** y recibir avisos.
- Ver **saldos** y registrar **pagos de liquidación**.
- Exportar datos (CSV para hojas de cálculo, JSON como copia de seguridad).

## 3. Funcionalidades

### 3.1 Gastos y repartos
Cuatro modos de reparto, que cubren prácticamente todos los casos reales:

| Modo | Ejemplo | Regla |
|---|---|---|
| A partes iguales | Alquiler entre 3 | Total / nº participantes |
| Porcentaje | Pareja 60/40 | Deben sumar 100 % |
| Proporción | Habitación grande = 2, pequeña = 1 | Pesos relativos |
| Importe exacto | Cada uno pidió un plato | Deben sumar el total |

Los importes se guardan como **enteros en céntimos**. El reparto usa el **método del mayor resto**, de modo que la suma de las partes es siempre exactamente el total (10,00 € entre 3 → 3,34 + 3,33 + 3,33).

### 3.2 Saldos y liquidación
- **Saldo neto** de cada miembro = lo que pagó − lo que le corresponde ± pagos de liquidación. La suma de todos los saldos es siempre 0.
- **Simplificación de deudas**: algoritmo voraz que empareja al mayor acreedor con el mayor deudor. Garantiza como máximo *n − 1* transferencias para *n* personas.
- Cada transferencia sugerida se puede **marcar como pagada** (queda en el historial y se puede deshacer).

### 3.3 Seguimiento mensual
Para el mes seleccionado:
- Total gastado, nº de gastos, gasto fijo vs. variable.
- **Proyección a fin de mes**: `gastos fijos + (gasto variable / días transcurridos) × días del mes`. Separar los fijos evita que el alquiler del día 1 dispare la proyección.
- Comparativa con el **mes anterior** y con la **media de los 3 meses anteriores**.
- Desglose **por categoría** con barra de progreso frente al presupuesto (verde < 85 %, ámbar < 100 %, rojo ≥ 100 %).
- Desglose **por persona**: cuánto pagó vs. cuánto le correspondía.
- **Evolución de 6 meses**.

### 3.4 Deudas y préstamos en conjunto
Dos sentidos:

| Tipo | Ejemplos | Cada movimiento se registra como… |
|---|---|---|
| **Debemos** (`owe`) | préstamo bancario, compra en cuotas, tarjeta | **gasto** en la categoría "Deudas y préstamos", repartido según lo acordado |
| **Nos deben** (`lent`) | dinero prestado a un familiar | la entrega es un gasto (opcional) y cada devolución un **ingreso** |

Datos: total con intereses, nº de cuotas, fecha de la primera cuota (las siguientes, mensuales), reparto entre miembros (iguales, % o proporción).

Estado calculado: pagado/cobrado, pendiente, cuotas cubiertas, **cuotas vencidas** (una cuota que vence hoy aún no cuenta como vencida), importe atrasado y próximo vencimiento. La cuota se redondea hacia arriba a la unidad de la moneda y la última se ajusta.

El dinero **prestado** a terceros no cuenta como gasto en las estadísticas mensuales (no es consumo y se recupera), pero sí en los saldos entre miembros: si Ana puso el dinero que prestaron Ana y Bruno, Bruno le debe su mitad.

### 3.5 Cobro de alquileres
Por propiedad: inquilino, monto mensual, día de vencimiento, inicio y fin del contrato y reparto entre propietarios.

- Cada cobro es un **ingreso** asociado a un **mes** (`period`), lo que permite pagos parciales y cobrar meses atrasados.
- Estado mensual: **cobrado**, **parcial**, **pendiente** (aún no vence) o **atrasado** (venció sin cobro completo); historial de 6 meses con indicadores de color.
- Quien recibe el dinero queda debiendo la parte de los demás en "Saldos" (el ingreso es el inverso de un gasto).
- El resumen mensual muestra ingresos, **balance neto** (ingresos − gastos) y cuánto cubre el alquiler de los gastos.

### 3.6 Moneda: guaraníes
- Moneda por defecto **PYG**. Los guaraníes no tienen decimales y usan el punto como separador de miles: `1.500.000` se interpreta como un millón quinientos mil.
- Los repartos se hacen en la **unidad mínima de la moneda**: 100.000 Gs. entre 3 → 33.334 + 33.333 + 33.333 (nunca fracciones de guaraní).
- Los umbrales del optimizador se escalan por moneda (un "gasto hormiga" son ≤ 100.000 Gs., no ≤ 10).

### 3.7 Motor de optimización
Reglas independientes y **explicables** (cada recomendación dice el porqué y, cuando es posible, el ahorro estimado):

| # | Regla | Disparador | Ahorro estimado |
|---|---|---|---|
| 1 | Presupuesto superado | gasto categoría > presupuesto | exceso |
| 1b | Presupuesto en riesgo | proyección categoría > presupuesto | proyección − presupuesto |
| 2 | Categoría en crecimiento | ≥ +20 % sobre media de 3 meses y ≥ 20 € | diferencia con la media |
| 3 | Gastos hormiga | ≥ 6 gastos ≤ 10 € no fijos | 50 % de su suma |
| 4 | Gastos fijos no esenciales | fijos en categorías no marcadas como esenciales | el fijo más barato (cancelar uno) |
| 5 | Tendencia total | total/proyección vs. media de 3 meses | — |
| 6 | Deudas acumuladas | saldo pendiente alto | — |
| 7 | Gasto puntual dominante | un gasto ≥ 25 % del mes | — |
| 8 | Categoría relevante sin presupuesto | ≥ 15 % del mes sin límite | sugiere límite = 90 % del gasto actual |
| 9 | Alquiler atrasado | meses vencidos sin cobro completo | — |
| 10 | Cuotas vencidas / préstamo atrasado | cuotas con vencimiento pasado sin cubrir | — |
| 11 | Peso de las deudas | cuotas del mes vs. ingresos (aviso si > 40 %) | — |
| 12 | Cobertura del alquiler | % de los gastos cubierto por lo cobrado | — |

Las cuotas de deudas se excluyen de las reglas de consumo (crecimiento, gastos hormiga, gasto dominante), ya que tienen sus propias reglas.

Las recomendaciones se ordenan por gravedad (alta / media / info) y ahorro. El **ahorro potencial total** suma las recomendaciones cuantificables sin contar dos veces la misma categoría (si una categoría supera presupuesto *y* crece, se toma el mayor de ambos).

Los umbrales están centralizados en `DEFAULT_INSIGHT_OPTIONS` y se escalan por moneda con `defaultInsightOptions(currency)`.

## 4. Modelo de datos

```
Group ─┬─ Member[]        { id, name }
       ├─ Category[]      { id, name, icon, budgetCents?, essential? }
       ├─ Expense[]       { id, description, amountCents, categoryId, paidBy,
       │                    date (YYYY-MM-DD), splitMode, splits[{memberId, value}],
       │                    recurring?, notes?, debtId? }
       ├─ Income[]        { id, description, amountCents, date, receivedBy,
       │                    splitMode, splits, rentalId?, period?, debtId? }
       ├─ Debt[]          { id, name, direction (owe|lent), counterparty, totalCents,
       │                    installments, firstDueDate, splitMode, splits, notes? }
       ├─ Rental[]        { id, name, tenant, rentCents, dueDay, startMonth,
       │                    endMonth?, splitMode, splits, notes? }
       └─ Settlement[]    { id, from, to, amountCents, date }
```

Decisiones:
- **Los saldos no se almacenan**, se derivan siempre de gastos + liquidaciones → no hay inconsistencias.
- `splits[].value` se interpreta según `splitMode` (ignorado / % / peso / céntimos).
- El mes se deriva de `date` (`YYYY-MM`), no hay entidad "mes": cualquier periodo se puede calcular a posteriori.
- **Pagos de cuotas y cobros son gastos e ingresos normales** enlazados por `debtId`/`rentalId`: los saldos, resúmenes y exportaciones los incluyen sin lógica especial. El estado de una deuda o alquiler se deriva de esos movimientos.
- Los datos guardados con versiones anteriores se migran al cargar (`normalizeState`).

## 5. Arquitectura

### 5.1 MVP (implementado en este repositorio)
- **React 19 + TypeScript + Vite**, sin dependencias adicionales.
- **Local-first**: estado en `localStorage`, exportable/importable en JSON.
- Capas:
  - `src/domain/` — lógica pura y testeada (repartos, saldos, resumen mensual, optimización). Sin dependencias de UI.
  - `src/store.tsx` — estado global (`useReducer`) y persistencia.
  - `src/components/` — vistas: Resumen, Gastos, Deudas, Alquiler, Saldos, Optimizar, Ajustes.

### 5.2 Multiusuario con servidor propio ✅
La misma app funciona en dos modos, que se detectan solos al abrirla:
- **Local**: sin servidor (p. ej. página estática). Los datos viven en el navegador.
- **Servidor**: si responde `api/health`, pide login y sincroniza.

```
[Celular: app React] ⇄ caché local + cola de cambios pendientes
        │  HTTPS (Tailscale)
        ▼
[Servidor Node: HTTP + API] ──> [SQLite: users, sessions, groups, memberships, invites, entities]
```

- **Sin dependencias**: `node:http` + `node:sqlite` (Node ≥ 22.13). Despliegue con Docker o systemd (ver `docs/SERVIDOR.md`).
- **Cuentas**: el primer usuario es administrador; el resto solo con **código de invitación** a un espacio compartido (7 días, un uso). Contraseñas con *scrypt*; sesiones con token (se guarda su hash). Límite de intentos de login.
- **Espacios**: `personal` (solo su dueño; no se puede invitar) o `shared`. Cada usuario indica qué *persona* del espacio es (`memberships.member_id`), lo que define el "pagado por" por defecto.

**Sincronización por entidades** (`src/sync/`):
- Un espacio se descompone en entidades (`meta`, cada persona, categoría, gasto, ingreso, deuda, alquiler, pago). Como el estado es inmutable, el diff entre dos versiones se hace comparando referencias.
- Cada cambio local se guarda en una **cola persistente**. Cada 20 s, al volver la conexión o al abrir la app, se suben los pendientes y se bajan los cambios con `seq` mayor que el último recibido.
- **Conflictos**: gana el último cambio que llega al servidor, **por elemento**. Dos personas cargando gastos a la vez nunca se pisan; solo chocan si editan el mismo gasto. Un cambio remoto no sobrescribe un cambio local todavía sin subir.
- Borrados como "lápidas" (`data = NULL`) para que lleguen a todos los dispositivos.
- Las personas con historial no se borran: se **archivan**, para que los saldos sigan cuadrando.

## 6. Hoja de ruta

| Fase | Contenido |
|---|---|
| **1 – MVP** ✅ | Grupos, miembros, categorías, 4 modos de reparto, gastos fijos, resumen mensual, proyección, presupuestos, saldos y liquidación, reglas de optimización, export CSV/JSON. |
| **1.1** ✅ | Deudas y préstamos en conjunto, cobro de alquileres, ingresos y balance neto, guaraníes. |
| **2 – Colaboración** ✅ | Servidor propio, cuentas, invitaciones, espacios personales y compartidos, sincronización con soporte sin conexión, personas archivables. |
| **2.1** ✅ | Carga automática de pagos desde notificaciones de Google Wallet: bandeja personal por confirmar, lectura de monto/comercio/tarjeta, categoría sugerida por historial y palabras clave, antiduplicados. |
| 2.2 | Vista "Mi parte" que suma lo mío de todos los espacios ✅. Pendiente: historial de cambios ("quién editó qué"), notificaciones. |
| 3 – Automatización | Importar extractos bancarios (CSV/Open Banking), categorización automática por reglas/comercio, OCR de tickets. |
| 4 – Optimización avanzada | Metas de ahorro, detección de suscripciones duplicadas, comparador de tarifas, informe mensual automático, multi-moneda con tipos de cambio. |

## 7. Métricas de éxito
- Tiempo para registrar un gasto < 10 s.
- % de meses cerrados con todos los saldos liquidados.
- Variación del gasto discrecional mes a mes tras activar presupuestos.
- % de recomendaciones marcadas como útiles (fase 2).
