# Instalar en tu propio servidor (Ubuntu)

Con el servidor, cada persona usa la app desde su celular con su propia cuenta, y todo se sincroniza.

- **Privado**: hay login y nadie puede registrarse por su cuenta. El primer usuario es el administrador; los demás entran solo con un **código de invitación** (válido 7 días, de un solo uso) que genera alguien del espacio.
- **Espacios personales**: solo los ve su dueño. **Espacios compartidos**: los ven quienes fueron invitados.
- **Sin conexión**: lo que cargues sin señal se guarda en el celular y se sube al volver la conexión.
- **Sin dependencias externas**: un programa en Node.js y un archivo SQLite (`data/gastos.db`).

Requisitos: Ubuntu 22.04 o 24.04 (o similar), con acceso a internet para la instalación.

---

## 1. Instalar con Docker (recomendado)

```bash
# Docker
sudo apt update
sudo apt install -y docker.io docker-compose-v2 git
sudo usermod -aG docker $USER   # luego cierra sesión y vuelve a entrar

# La app
git clone https://github.com/tgribeiro/expenses-control.git
cd expenses-control
docker compose up -d --build
```

La app queda escuchando **solo en el propio servidor** (`127.0.0.1:8080`). Si el puerto 8080 ya está ocupado por otro programa, copia `.env.example` como `.env`, cambia `GASTOS_PORT` (por ejemplo a `8090`) y vuelve a ejecutar `docker compose up -d`. Comprueba que responde:

```bash
curl http://127.0.0.1:8080/api/health
# {"ok":true,"needsSetup":true}
```

Para que los celulares lleguen a ella, sigue el paso 2.

## 2. Acceso privado desde los celulares

### Opción A: Tailscale (recomendada)

[Tailscale](https://tailscale.com) crea una red privada cifrada entre tus dispositivos. El servidor **no queda expuesto a internet** y no hace falta abrir puertos en el router. Funciona en casa y fuera de casa.

En el servidor:

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up                 # abre el enlace que muestra e inicia sesión
sudo tailscale serve --bg 8080    # publica la app con HTTPS solo dentro de tu red Tailscale
tailscale serve status            # muestra la dirección, p. ej. https://servidor.tu-red.ts.net
```

En cada celular:

1. Instala la app **Tailscale** (Android o iPhone) e inicia sesión.
   - Tú: con tu misma cuenta.
   - Otras personas: invítalas a tu red desde el panel de Tailscale (*Users → Invite*), o comparte solo el servidor con ellas (*Machines → servidor → Share*). Revisa en su web los límites actuales del plan gratuito.
2. Abre la dirección `https://servidor.tu-red.ts.net` en el navegador.
3. Menú del navegador → **"Agregar a pantalla de inicio"**: queda como una app.

### Opción B: solo dentro de tu Wi-Fi

Si te basta con usarla en casa, crea un archivo `.env` junto a `docker-compose.yml` con `GASTOS_BIND=0.0.0.0` (ver `.env.example`) y ejecuta `docker compose up -d`. Luego entra desde el celular a `http://IP-DEL-SERVIDOR:8080` (la IP la ves con `hostname -I`). Fuera de casa no funcionará, y la conexión no va cifrada.

> No recomendamos exponerla directamente a internet abriendo puertos en el router. Si algún día lo necesitas, ponla detrás de un proxy con HTTPS (por ejemplo Caddy) y usa contraseñas largas.

## 3. Primer uso

1. Abre la app: la primera vez pide crear la **cuenta de administrador** (tu usuario y contraseña).
2. Crea tus espacios: **👤 Personal** (solo tú) o **👥 Compartido**.
3. En un espacio compartido: **⚙️ Ajustes → Compartir → Invitar a alguien**. Copia el mensaje y envíaselo.
4. La otra persona abre la dirección, toca **"Tengo un código"** y crea su cuenta. Después indica **"¿Quién eres?"** para que sus gastos salgan a su nombre.
5. Si alguien ya tiene cuenta, se une a otro espacio desde el selector de espacios → **"Unirme con código"**.

### Pasar los datos de la versión de prueba

En la versión de prueba: **⚙️ Ajustes → Copiar copia al portapapeles**. En tu servidor: **⚙️ Ajustes → Pegar una copia** → pegar → **Revisar copia** → **Importar**. Los espacios se añaden y se sincronizan.

## 4. Carga automática de pagos con Google Wallet

Cada vez que pagas con Google Wallet, Android muestra una notificación. **MacroDroid** (app gratuita) la reenvía a tu servidor y aparece en la app en 📥 **Pagos por confirmar**. Desde ahí eliges a qué espacio va, si se reparte o es solo tuya, y la guardas.

1. En la app: **⚙️ Ajustes → Carga automática desde Google Wallet → Generar clave**. Cópiala: no se vuelve a mostrar.
2. En el celular, instala **MacroDroid** y dale permiso de *Acceso a notificaciones*.
3. Deja **Tailscale** como *VPN siempre activa* (Ajustes de Android → Red → VPN → Tailscale → Siempre activa), para que el aviso llegue aunque estés fuera de casa.
4. En MacroDroid crea una macro:
   - **Disparador**: *Notificación recibida* → aplicación **Google Wallet**.
   - **Acción**: *Petición HTTP* → `POST` a `https://servidor.tu-red.ts.net/api/inbox`.
     - Cabecera `Authorization` con el valor `Bearer TU_CLAVE`.
     - Cuerpo *Parámetros de formulario*: `title` = `{not_title}`, `text` = `{notification}`, `app` = `{not_app_name}`.
5. Toca **Enviar aviso de prueba** en Ajustes para comprobar la bandeja, y luego haz un pago real.

Detalles:
- La app reconoce el monto (Gs., ₲, PYG, US$…), el comercio y los últimos 4 dígitos de la tarjeta. Si algo no se reconoce, el aviso llega igual para completarlo a mano.
- La categoría se sugiere a partir de tus compras anteriores en el mismo comercio y, si no hay, por palabras clave (supermercado, farmacia, combustible…).
- Los avisos son **solo tuyos**: nadie del grupo ve tu bandeja.
- Si Android repite la notificación, el servidor ignora el duplicado durante 10 minutos.
- Si generas una clave nueva, la anterior deja de funcionar. *Desactivar* corta la carga automática.

## 5. Mantenimiento

| Tarea | Comando (desde la carpeta `expenses-control`) |
|---|---|
| Actualizar a la última versión | `git pull && docker compose up -d --build` |
| Ver el registro | `docker compose logs -f` |
| Copia de seguridad | `docker exec gastos-compartidos node --disable-warning=ExperimentalWarning dist-server/index.js backup` |
| Olvidé una contraseña | `docker exec gastos-compartidos node --disable-warning=ExperimentalWarning dist-server/index.js reset-password USUARIO NUEVA-CLAVE` |
| Detener | `docker compose down` |

Las copias quedan en `data/backup-AAAA-MM-DD.db` (la carpeta `data/` está junto a `docker-compose.yml`). Para una copia diaria automática, ejecuta `crontab -e` y añade esta línea (cambia la ruta):

```cron
30 3 * * * cd /home/USUARIO/expenses-control && docker exec gastos-compartidos node --disable-warning=ExperimentalWarning dist-server/index.js backup /data/backup-$(date +\%F).db && find data -name 'backup-*.db' -mtime +30 -delete
```

Guarda también alguna copia fuera del servidor (un disco USB o la nube).

Para **restaurar**: `docker compose down`, reemplaza `data/gastos.db` por la copia (y borra `data/gastos.db-wal` y `data/gastos.db-shm` si existen), y `docker compose up -d`.

---

## Alternativa sin Docker (systemd)

```bash
# Node.js 22
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs git

# Usuario y carpetas
sudo useradd --system --home /var/lib/gastos-compartidos --create-home gastos
sudo git clone https://github.com/tgribeiro/expenses-control.git /opt/gastos-compartidos
cd /opt/gastos-compartidos
sudo npm ci && sudo npm run build

# Servicio
sudo cp deploy/gastos-compartidos.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now gastos-compartidos
systemctl status gastos-compartidos
```

Escucha en `127.0.0.1:8080`; continúa con el paso 2 (Tailscale). Los comandos de mantenimiento son los mismos cambiando `docker exec gastos-compartidos node …` por `sudo -u gastos env DATA_DIR=/var/lib/gastos-compartidos node … ` desde `/opt/gastos-compartidos`.

## Configuración

Variables de entorno del servidor:

| Variable | Por defecto | Uso |
|---|---|---|
| `PORT` | `8080` | Puerto |
| `HOST` | `0.0.0.0` | Interfaz (en systemd se usa `127.0.0.1`) |
| `DATA_DIR` | `./data` | Carpeta de la base de datos |
| `STATIC_DIR` | `./dist` | Carpeta de la app compilada |
| `TRUST_PROXY` | — | `1` si está detrás de un proxy propio (para el límite de intentos de login) |

## Seguridad

- Contraseñas guardadas con *scrypt* y sal aleatoria; sesiones con token aleatorio (se guarda solo su hash), válidas 180 días desde el último uso. Cambiar la contraseña cierra las demás sesiones.
- Máximo 10 intentos de login por IP cada 15 minutos.
- Cada petición comprueba que el usuario pertenece al espacio.
- La app se sirve con cabeceras de seguridad (CSP, sin incrustar en otras webs).
