import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { COLLECTIONS, openDb, Store, verifyPassword, type User } from './db.js';

const PORT = Number(process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? '0.0.0.0';
const DATA_DIR = resolve(process.env.DATA_DIR ?? 'data');
const STATIC_DIR = resolve(process.env.STATIC_DIR ?? 'dist');
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const MAX_BODY = 8 * 1024 * 1024;

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

// ---------- utilidades HTTP ----------

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

function send(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
  res.end(json);
}

async function readRaw(req: IncomingMessage): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'Demasiados datos en una sola petición.');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Para automatizaciones del celular: acepta JSON, formulario (x-www-form-urlencoded)
 * o parámetros en la URL, lo que sea más fácil de configurar en la app.
 */
async function readLoose(req: IncomingMessage, url: URL): Promise<Record<string, string>> {
  const out: Record<string, string> = Object.fromEntries(url.searchParams);
  const raw = (await readRaw(req)).trim();
  if (!raw) return out;
  const type = String(req.headers['content-type'] ?? '');
  if (type.includes('json') || raw.startsWith('{')) {
    try {
      for (const [k, v] of Object.entries(JSON.parse(raw) as Record<string, unknown>)) if (v != null) out[k] = String(v);
      return out;
    } catch {
      // MacroDroid arma el JSON pegando texto: si la notificación trae comillas queda inválido.
      // Se rescatan los campos de forma tolerante; si no, se guarda el texto completo.
      const field = (name: string, next: string) =>
        raw.match(new RegExp(`"${name}"\\s*:\\s*"([\\s\\S]*?)"\\s*(?:,\\s*"${next}"|\\s*})`))?.[1];
      const title = field('title', 'text');
      const text = field('text', 'app') ?? field('text', 'title');
      if (title !== undefined || text !== undefined) return { ...out, title: title ?? '', text: text ?? '' };
      return { ...out, text: out.text ?? raw };
    }
  }
  if (type.includes('x-www-form-urlencoded')) return { ...out, ...Object.fromEntries(new URLSearchParams(raw)) };
  return { ...out, text: out.text ?? raw };
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readRaw(req);
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
    return v;
  } catch {
    throw new HttpError(400, 'JSON no válido.');
  }
}

const str = (v: unknown, field: string, max = 200): string => {
  if (typeof v !== 'string' || !v.trim()) throw new HttpError(400, `Falta ${field}.`);
  if (v.length > max) throw new HttpError(400, `${field} es demasiado largo.`);
  return v.trim();
};

function validateCredentials(body: Record<string, unknown>) {
  const username = str(body.username, 'el usuario', 40).toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new HttpError(400, 'El usuario debe tener 3 a 40 caracteres: letras, números, punto, guion o guion bajo.');
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres.');
  if (password.length > 200) throw new HttpError(400, 'La contraseña es demasiado larga.');
  const displayName = typeof body.displayName === 'string' && body.displayName.trim() ? body.displayName.trim().slice(0, 60) : username;
  return { username, password, displayName };
}

// Límite de intentos de login por IP: 10 cada 15 minutos.
const attempts = new Map<string, { n: number; reset: number }>();
// Limpia periódicamente las IPs cuyo plazo ya venció para que el mapa no crezca sin límite.
setInterval(() => {
  const t = Date.now();
  for (const [ip, a] of attempts) if (a.reset < t) attempts.delete(ip);
}, 15 * 60_000).unref();
function checkRate(ip: string): void {
  const t = Date.now();
  const a = attempts.get(ip);
  if (!a || a.reset < t) {
    attempts.set(ip, { n: 1, reset: t + 15 * 60_000 });
    return;
  }
  if (++a.n > 10) throw new HttpError(429, 'Demasiados intentos. Espera unos minutos.');
}
const clientIp = (req: IncomingMessage) =>
  (TRUST_PROXY && String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim()) || req.socket.remoteAddress || '?';

// ---------- archivos estáticos (la app) ----------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function serveStatic(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? '/', 'http://x');
  let file = normalize(join(STATIC_DIR, decodeURIComponent(url.pathname)));
  if (!file.startsWith(STATIC_DIR + sep) && file !== STATIC_DIR) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(STATIC_DIR, 'index.html'); // SPA
  if (!existsSync(file)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Falta compilar la app: ejecuta "npm run build".');
    return;
  }
  const immutable = file.includes(`${sep}assets${sep}`);
  res.writeHead(200, {
    'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...SECURITY_HEADERS,
  });
  createReadStream(file).pipe(res);
}

// ---------- API ----------

const store = new Store(openDb(DATA_DIR));

function auth(req: IncomingMessage): { user: User; token: string } {
  const h = req.headers.authorization ?? '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const user = token && store.userForToken(token);
  if (!user) throw new HttpError(401, 'Sesión no válida. Vuelve a entrar.');
  return { user, token };
}

const publicUser = (u: User) => ({ id: u.id, username: u.username, displayName: u.display_name, isAdmin: !!u.is_admin });

function requireMember(groupId: string, userId: string) {
  const m = store.membership(groupId, userId);
  if (!m) throw new HttpError(404, 'Ese espacio no existe o no tienes acceso.');
  return m;
}

async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  const method = req.method ?? 'GET';
  const route = (m: string, pattern: RegExp) => (method === m ? path.match(pattern) : null);
  let p: RegExpMatchArray | null;

  if ((p = route('GET', /^\/api\/health$/))) return send(res, 200, { ok: true, needsSetup: store.userCount() === 0 });

  if ((p = route('POST', /^\/api\/setup$/))) {
    if (store.userCount() > 0) throw new HttpError(409, 'El servidor ya está configurado.');
    const { username, password, displayName } = validateCredentials(await readJson(req));
    const user = store.createUser(username, displayName, password, true);
    return send(res, 200, { token: store.createSession(user.id), user: publicUser(user) });
  }

  if ((p = route('POST', /^\/api\/login$/))) {
    checkRate(clientIp(req));
    const body = await readJson(req);
    const u = store.userByUsername(String(body.username ?? '').trim().toLowerCase());
    if (!u || !verifyPassword(String(body.password ?? ''), u.pass_hash)) throw new HttpError(401, 'Usuario o contraseña incorrectos.');
    return send(res, 200, { token: store.createSession(u.id), user: publicUser(u) });
  }

  if ((p = route('POST', /^\/api\/invites\/preview$/))) {
    checkRate(clientIp(req));
    const inv = store.validInvite(String((await readJson(req)).code ?? ''));
    if (!inv) throw new HttpError(404, 'El código no existe, ya se usó o caducó.');
    return send(res, 200, { groupName: store.groupName(inv.group_id) ?? 'Espacio compartido' });
  }

  if ((p = route('POST', /^\/api\/register$/))) {
    checkRate(clientIp(req));
    const body = await readJson(req);
    const code = str(body.code, 'el código de invitación', 20);
    if (!store.validInvite(code)) throw new HttpError(404, 'El código no existe, ya se usó o caducó.');
    const { username, password, displayName } = validateCredentials(body);
    if (store.userByUsername(username)) throw new HttpError(409, 'Ese usuario ya existe. Si eres tú, entra y usa "Unirme con código".');
    const user = store.tx(() => {
      const u = store.createUser(username, displayName, password);
      store.useInvite(code, u.id);
      return u;
    });
    return send(res, 200, { token: store.createSession(user.id), user: publicUser(user) });
  }

  // Notificación de pago enviada por la automatización del celular (clave propia, no la sesión).
  if ((p = route('POST', /^\/api\/inbox$/))) {
    const url = new URL(req.url ?? '/', 'http://x');
    const h = req.headers.authorization ?? '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : String(req.headers['x-token'] ?? url.searchParams.get('token') ?? '');
    const userId = token ? store.userForInboxToken(token) : undefined;
    if (!userId) {
      checkRate(clientIp(req));
      throw new HttpError(401, 'Clave de automatización no válida.');
    }
    const body = await readLoose(req, url);
    const title = String(body.title ?? '').slice(0, 300).trim();
    const text = String(body.text ?? '').slice(0, 2000).trim();
    if (!title && !text) throw new HttpError(400, 'La notificación llegó vacía: revisa los campos title y text.');
    const source = String(body.app ?? body.source ?? 'android').slice(0, 80);
    return send(res, 200, { ok: true, ...store.addInbox(userId, source, title, text) });
  }

  // --- a partir de aquí, todo requiere sesión ---
  const { user, token } = auth(req);

  if ((p = route('POST', /^\/api\/logout$/))) {
    store.deleteSession(token);
    return send(res, 200, { ok: true });
  }

  if ((p = route('GET', /^\/api\/me$/))) return send(res, 200, { user: publicUser(user), groups: store.groupsFor(user.id) });

  if ((p = route('POST', /^\/api\/password$/))) {
    const body = await readJson(req);
    const u = store.userById(user.id)!;
    if (!verifyPassword(String(body.current ?? ''), u.pass_hash)) throw new HttpError(400, 'La contraseña actual no es correcta.');
    const { password } = validateCredentials({ username: u.username, password: body.next });
    store.setPassword(user.id, password);
    return send(res, 200, { token: store.createSession(user.id) });
  }

  if ((p = route('GET', /^\/api\/inbox$/))) return send(res, 200, { items: store.pendingInbox(user.id), hasToken: store.hasInboxToken(user.id) });

  if ((p = route('POST', /^\/api\/inbox\/token$/))) return send(res, 200, { token: store.rotateInboxToken(user.id) });

  if ((p = route('DELETE', /^\/api\/inbox\/token$/))) {
    store.revokeInboxToken(user.id);
    return send(res, 200, { ok: true });
  }

  if ((p = route('POST', /^\/api\/inbox\/test$/))) {
    const sample = store.addInbox(user.id, 'prueba', 'Supermercado de prueba', `Gs. ${(Math.floor(Math.random() * 90) + 10) * 1000} con Visa •••• 1234`);
    return send(res, 200, sample);
  }

  if ((p = route('POST', /^\/api\/inbox\/([\w-]+)\/resolve$/))) {
    const body = await readJson(req);
    const status = body.status === 'dismissed' ? 'dismissed' : 'done';
    const ok = store.resolveInbox(user.id, p[1], status, typeof body.groupId === 'string' ? body.groupId : null, typeof body.expenseId === 'string' ? body.expenseId : null);
    if (!ok) throw new HttpError(404, 'Ese aviso ya no existe.');
    return send(res, 200, { ok: true });
  }

  if ((p = route('POST', /^\/api\/join$/))) {
    const groupId = store.useInvite(str((await readJson(req)).code, 'el código', 20), user.id);
    if (!groupId) throw new HttpError(404, 'El código no existe, ya se usó o caducó.');
    return send(res, 200, { groupId });
  }

  if ((p = route('POST', /^\/api\/groups$/))) {
    const body = await readJson(req);
    const id = str(body.id, 'el id', 100);
    const kind = body.kind === 'personal' ? 'personal' : 'shared';
    const existing = store.groupById(id);
    if (existing) {
      if (store.membership(id, user.id)) return send(res, 200, { ok: true });
      throw new HttpError(409, 'Ya existe un espacio con ese identificador.');
    }
    store.createGroup(id, kind, user.id, typeof body.memberId === 'string' ? body.memberId : null);
    return send(res, 200, { ok: true });
  }

  if ((p = route('DELETE', /^\/api\/groups\/([\w-]+)$/))) {
    const m = requireMember(p[1], user.id);
    if (m.role !== 'owner') throw new HttpError(403, 'Solo quien creó el espacio puede eliminarlo. Puedes salir de él.');
    store.deleteGroup(p[1]);
    return send(res, 200, { ok: true });
  }

  if ((p = route('POST', /^\/api\/groups\/([\w-]+)\/leave$/))) {
    const m = requireMember(p[1], user.id);
    if (m.role === 'owner') throw new HttpError(400, 'Quien creó el espacio no puede salir; puede eliminarlo.');
    store.leaveGroup(p[1], user.id);
    return send(res, 200, { ok: true });
  }

  if ((p = route('POST', /^\/api\/groups\/([\w-]+)\/invites$/))) {
    requireMember(p[1], user.id);
    if (store.groupById(p[1])?.kind === 'personal') throw new HttpError(400, 'Los espacios personales no se comparten.');
    return send(res, 200, store.createInvite(p[1], user.id));
  }

  if ((p = route('GET', /^\/api\/groups\/([\w-]+)\/people$/))) {
    requireMember(p[1], user.id);
    return send(res, 200, { people: store.people(p[1]) });
  }

  if ((p = route('POST', /^\/api\/groups\/([\w-]+)\/me$/))) {
    requireMember(p[1], user.id);
    const body = await readJson(req);
    store.setMemberId(p[1], user.id, typeof body.memberId === 'string' ? body.memberId.slice(0, 100) : null);
    return send(res, 200, { ok: true });
  }

  if ((p = route('POST', /^\/api\/groups\/([\w-]+)\/sync$/))) {
    requireMember(p[1], user.id);
    const body = await readJson(req);
    const since = Number.isFinite(Number(body.since)) ? Math.max(0, Number(body.since)) : 0;
    const raw = Array.isArray(body.changes) ? body.changes : [];
    if (raw.length > 5000) throw new HttpError(413, 'Demasiados cambios en una sola petición.');
    const changes = raw.map((c) => {
      const ch = c as { col?: unknown; id?: unknown; data?: unknown };
      if (typeof ch.col !== 'string' || !COLLECTIONS.has(ch.col)) throw new HttpError(400, 'Colección no válida.');
      if (typeof ch.id !== 'string' || !ch.id || ch.id.length > 100) throw new HttpError(400, 'Identificador no válido.');
      if (ch.data !== null && (typeof ch.data !== 'object' || Array.isArray(ch.data))) throw new HttpError(400, 'Datos no válidos.');
      return { col: ch.col, id: ch.id, data: ch.data ?? null };
    });
    return send(res, 200, store.sync(p[1], user.id, since, changes));
  }

  throw new HttpError(404, 'Ruta no encontrada.');
}

// ---------- arranque / comandos ----------

const [, , command, ...args] = process.argv;
if (command === 'reset-password') {
  const [username, password] = args;
  const u = username && store.userByUsername(username.toLowerCase());
  if (!u || !password || password.length < 8) {
    console.error('Uso: reset-password <usuario> <nueva-contraseña (mín. 8)>');
    process.exit(1);
  }
  store.setPassword(u.id, password);
  console.log(`Contraseña de "${u.username}" cambiada.`);
  process.exit(0);
} else if (command === 'backup') {
  const file = resolve(args[0] ?? join(DATA_DIR, `backup-${new Date().toISOString().slice(0, 10)}.db`));
  if (existsSync(file)) {
    console.error(`Ya existe ${file}`);
    process.exit(1);
  }
  store.backup(file);
  console.log(`Copia guardada en ${file}`);
  process.exit(0);
} else if (command) {
  console.error('Comandos: (sin argumentos) iniciar servidor · reset-password <usuario> <clave> · backup [archivo]');
  process.exit(1);
}

createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  try {
    if (path.startsWith('/api/')) await api(req, res, path);
    else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res);
    else send(res, 405, { error: 'Método no permitido.' });
  } catch (e) {
    if (e instanceof HttpError) send(res, e.status, { error: e.message });
    else {
      console.error(e);
      send(res, 500, { error: 'Error interno del servidor.' });
    }
  }
}).listen(PORT, HOST, () => {
  console.log(`Gastos Compartidos escuchando en http://${HOST}:${PORT} (datos en ${DATA_DIR})`);
});
