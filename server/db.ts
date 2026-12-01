import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Role = 'owner' | 'member';
export interface User {
  id: string;
  username: string;
  display_name: string;
  is_admin: number;
}

const SESSION_DAYS = 180;
const INVITE_DAYS = 7;
export const COLLECTIONS = new Set(['meta', 'members', 'categories', 'expenses', 'incomes', 'debts', 'rentals', 'settlements']);

export function openDb(dataDir: string): DatabaseSync {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'gastos.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      pass_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS memberships (
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      member_id TEXT,
      PRIMARY KEY (group_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS invites (
      code TEXT PRIMARY KEY,
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      created_by TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_by TEXT,
      used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS entities (
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      col TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT,
      seq INTEGER NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (group_id, col, id)
    );
    CREATE INDEX IF NOT EXISTS entities_seq ON entities (group_id, seq);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    -- Clave para que una automatización del celular (MacroDroid) envíe notificaciones.
    CREATE TABLE IF NOT EXISTS inbox_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );
    -- Notificaciones de pago recibidas, pendientes de confirmar por su dueño.
    CREATE TABLE IF NOT EXISTS inbox (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      received_at TEXT NOT NULL,
      source TEXT NOT NULL,
      title TEXT NOT NULL,
      text TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      group_id TEXT,
      expense_id TEXT,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS inbox_user ON inbox (user_id, status, received_at);
  `);
  return db;
}

const now = () => new Date().toISOString();
const addDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const newId = () => randomBytes(16).toString('hex');

/** Hash de contraseña con scrypt y sal aleatoria. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = scryptSync(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(expected, actual);
}

export class Store {
  constructor(readonly db: DatabaseSync) {}

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  userCount(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  }

  createUser(username: string, displayName: string, password: string, isAdmin = false): User {
    const id = newId();
    this.db
      .prepare('INSERT INTO users (id, username, display_name, pass_hash, is_admin, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, username, displayName, hashPassword(password), isAdmin ? 1 : 0, now());
    return { id, username, display_name: displayName, is_admin: isAdmin ? 1 : 0 };
  }

  userByUsername(username: string): (User & { pass_hash: string }) | undefined {
    return this.db.prepare('SELECT * FROM users WHERE username = ?').get(username) as (User & { pass_hash: string }) | undefined;
  }

  userById(id: string): (User & { pass_hash: string }) | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as (User & { pass_hash: string }) | undefined;
  }

  setPassword(userId: string, password: string): void {
    this.db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(password), userId);
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  createSession(userId: string): string {
    const token = randomBytes(32).toString('base64url');
    this.db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, addDays(SESSION_DAYS));
    return token;
  }

  /** Valida el token y renueva su caducidad (sesión deslizante). */
  userForToken(token: string): User | undefined {
    const h = sha256(token);
    const row = this.db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').get(h) as { user_id: string; expires_at: string } | undefined;
    if (!row) return undefined;
    if (row.expires_at < now()) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(h);
      return undefined;
    }
    this.db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(addDays(SESSION_DAYS), h);
    const u = this.userById(row.user_id);
    return u && { id: u.id, username: u.username, display_name: u.display_name, is_admin: u.is_admin };
  }

  deleteSession(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }

  groupsFor(userId: string) {
    return this.db
      .prepare('SELECT g.id, g.kind, m.role, m.member_id AS memberId FROM memberships m JOIN groups g ON g.id = m.group_id WHERE m.user_id = ? ORDER BY g.created_at')
      .all(userId) as { id: string; kind: string; role: Role; memberId: string | null }[];
  }

  membership(groupId: string, userId: string): { role: Role; member_id: string | null } | undefined {
    return this.db.prepare('SELECT role, member_id FROM memberships WHERE group_id = ? AND user_id = ?').get(groupId, userId) as
      | { role: Role; member_id: string | null }
      | undefined;
  }

  groupById(id: string): { id: string; kind: string; owner_id: string } | undefined {
    return this.db.prepare('SELECT id, kind, owner_id FROM groups WHERE id = ?').get(id) as { id: string; kind: string; owner_id: string } | undefined;
  }

  createGroup(id: string, kind: string, ownerId: string, memberId: string | null): void {
    this.tx(() => {
      this.db.prepare('INSERT INTO groups (id, kind, owner_id, created_at) VALUES (?, ?, ?, ?)').run(id, kind, ownerId, now());
      this.db.prepare('INSERT INTO memberships (group_id, user_id, role, member_id) VALUES (?, ?, ?, ?)').run(id, ownerId, 'owner', memberId);
    });
  }

  deleteGroup(id: string): void {
    this.db.prepare('DELETE FROM groups WHERE id = ?').run(id);
  }

  leaveGroup(groupId: string, userId: string): void {
    this.db.prepare('DELETE FROM memberships WHERE group_id = ? AND user_id = ?').run(groupId, userId);
  }

  setMemberId(groupId: string, userId: string, memberId: string | null): void {
    this.db.prepare('UPDATE memberships SET member_id = ? WHERE group_id = ? AND user_id = ?').run(memberId, groupId, userId);
  }

  people(groupId: string) {
    return this.db
      .prepare('SELECT u.id AS userId, u.username, u.display_name AS displayName, m.role, m.member_id AS memberId FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY u.display_name')
      .all(groupId);
  }

  createInvite(groupId: string, userId: string): { code: string; expiresAt: string } {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = randomBytes(8);
    const raw = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    const expiresAt = addDays(INVITE_DAYS);
    this.db.prepare('INSERT INTO invites (code, group_id, created_by, expires_at) VALUES (?, ?, ?, ?)').run(code, groupId, userId, expiresAt);
    return { code, expiresAt };
  }

  /** Invitación vigente y sin usar. */
  validInvite(code: string): { group_id: string } | undefined {
    const c = code.trim().toUpperCase();
    return this.db.prepare('SELECT group_id FROM invites WHERE code = ? AND used_by IS NULL AND expires_at > ?').get(c, now()) as { group_id: string } | undefined;
  }

  useInvite(code: string, userId: string): string | undefined {
    const inv = this.validInvite(code);
    if (!inv) return undefined;
    this.db.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE code = ?').run(userId, now(), code.trim().toUpperCase());
    this.db.prepare('INSERT OR IGNORE INTO memberships (group_id, user_id, role, member_id) VALUES (?, ?, ?, NULL)').run(inv.group_id, userId, 'member');
    return inv.group_id;
  }

  groupName(groupId: string): string | undefined {
    const row = this.db.prepare("SELECT data FROM entities WHERE group_id = ? AND col = 'meta' AND id = 'group'").get(groupId) as { data: string | null } | undefined;
    try {
      return row?.data ? (JSON.parse(row.data) as { name?: string }).name : undefined;
    } catch {
      return undefined;
    }
  }

  private nextSeq(): number {
    this.db.prepare("INSERT INTO meta (key, value) VALUES ('seq', '0') ON CONFLICT(key) DO NOTHING").run();
    this.db.prepare("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'seq'").run();
    return Number((this.db.prepare("SELECT value FROM meta WHERE key = 'seq'").get() as { value: string }).value);
  }

  /**
   * Aplica los cambios del cliente (gana el último en llegar, por elemento) y devuelve
   * todo lo que cambió en el grupo después de `since`.
   */
  sync(groupId: string, userId: string, since: number, changes: { col: string; id: string; data: unknown }[], limit = 2000) {
    return this.tx(() => {
      const upsert = this.db.prepare(
        `INSERT INTO entities (group_id, col, id, data, seq, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (group_id, col, id) DO UPDATE SET data = excluded.data, seq = excluded.seq, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      );
      for (const c of changes) upsert.run(groupId, c.col, c.id, c.data === null ? null : JSON.stringify(c.data), this.nextSeq(), userId, now());
      const rows = this.db
        .prepare('SELECT col, id, data, seq FROM entities WHERE group_id = ? AND seq > ? ORDER BY seq LIMIT ?')
        .all(groupId, since, limit + 1) as { col: string; id: string; data: string | null; seq: number }[];
      const more = rows.length > limit;
      const page = rows.slice(0, limit);
      return {
        cursor: page.length ? page[page.length - 1].seq : since,
        more,
        changes: page.map((r) => ({ col: r.col, id: r.id, data: r.data === null ? null : JSON.parse(r.data) })),
      };
    });
  }

  // ---------- bandeja de notificaciones ----------

  /** Crea (o reemplaza) la clave de la automatización. Solo se muestra una vez. */
  rotateInboxToken(userId: string): string {
    const token = 'gw_' + randomBytes(24).toString('base64url');
    this.db.prepare('DELETE FROM inbox_tokens WHERE user_id = ?').run(userId);
    this.db.prepare('INSERT INTO inbox_tokens (token_hash, user_id, created_at) VALUES (?, ?, ?)').run(sha256(token), userId, now());
    return token;
  }

  revokeInboxToken(userId: string): void {
    this.db.prepare('DELETE FROM inbox_tokens WHERE user_id = ?').run(userId);
  }

  hasInboxToken(userId: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM inbox_tokens WHERE user_id = ?').get(userId);
  }

  userForInboxToken(token: string): string | undefined {
    return (this.db.prepare('SELECT user_id FROM inbox_tokens WHERE token_hash = ?').get(sha256(token)) as { user_id: string } | undefined)?.user_id;
  }

  /**
   * Guarda una notificación. Ignora la misma notificación repetida en 10 minutos
   * (Android a veces la reenvía al actualizarse).
   */
  addInbox(userId: string, source: string, title: string, text: string): { id: string; duplicate: boolean } {
    const fingerprint = sha256(`${title}\n${text}`);
    const since = new Date(Date.now() - 10 * 60_000).toISOString();
    const dup = this.db
      .prepare('SELECT id FROM inbox WHERE user_id = ? AND fingerprint = ? AND received_at > ?')
      .get(userId, fingerprint, since) as { id: string } | undefined;
    if (dup) return { id: dup.id, duplicate: true };
    const id = newId();
    this.db
      .prepare('INSERT INTO inbox (id, user_id, received_at, source, title, text, fingerprint) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, userId, now(), source, title, text, fingerprint);
    return { id, duplicate: false };
  }

  pendingInbox(userId: string) {
    return this.db
      .prepare("SELECT id, received_at AS receivedAt, source, title, text FROM inbox WHERE user_id = ? AND status = 'pending' ORDER BY received_at DESC LIMIT 200")
      .all(userId);
  }

  resolveInbox(userId: string, id: string, status: 'done' | 'dismissed', groupId: string | null, expenseId: string | null): boolean {
    const r = this.db
      .prepare('UPDATE inbox SET status = ?, group_id = ?, expense_id = ?, resolved_at = ? WHERE id = ? AND user_id = ?')
      .run(status, groupId, expenseId, now(), id, userId);
    return Number(r.changes) > 0;
  }

  backup(file: string): void {
    this.db.prepare('VACUUM INTO ?').run(file);
  }
}
