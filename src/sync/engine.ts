import type { AppState } from '../domain/types';
import { ApiError, type AuthedApi, type ServerGroup } from './api';
import { applyChanges, changeKey, diffGroups, emptyGroup, type Change } from './entities';

export type SyncStatus = { state: 'idle' | 'syncing' | 'offline' | 'error'; pending: number; message?: string; lastSync?: number };

interface Persisted {
  /** Cambios locales aún no confirmados por el servidor, por clave grupo|colección|id. */
  pending: Record<string, { groupId: string; change: Change }>;
  /** Último número de secuencia recibido por grupo. */
  cursors: Record<string, number>;
  /** Grupos que alguna vez existieron en el servidor (para detectar borrados remotos). */
  known: string[];
  /** Grupos borrados aquí que falta borrar/abandonar en el servidor. */
  deletions: string[];
}

export interface StoreBridge {
  get: () => AppState;
  /** Aplica una modificación que viene del servidor (no genera cambios pendientes). */
  commitRemote: (fn: (s: AppState) => AppState) => void;
}

/**
 * Sincroniza el estado local con el servidor:
 * 1. Cada cambio local se guarda como pendiente (persistido, sobrevive a cierres y falta de red).
 * 2. Periódicamente se suben los pendientes y se bajan los cambios de los demás.
 * 3. Un cambio remoto no pisa un cambio local que todavía no se subió.
 */
export class SyncEngine {
  private data: Persisted;
  private bridge?: StoreBridge;
  private timer?: ReturnType<typeof setTimeout>;
  private interval?: ReturnType<typeof setInterval>;
  private running: Promise<void> | null = null;
  private again = false;
  private timerDue = 0;
  private serverGroups: ServerGroup[] = [];
  private listeners = new Set<() => void>();
  status: SyncStatus = { state: 'idle', pending: 0 };

  constructor(
    private api: AuthedApi,
    private storageKey: string,
    private onUnauthorized: () => void,
  ) {
    this.data = this.load();
    this.status.pending = Object.keys(this.data.pending).length;
  }

  // ---------- ciclo de vida ----------

  attach(bridge: StoreBridge): () => void {
    this.bridge = bridge;
    const kick = () => this.syncSoon(0);
    const onVisible = () => document.visibilityState === 'visible' && kick();
    window.addEventListener('online', kick);
    document.addEventListener('visibilitychange', onVisible);
    this.interval = setInterval(() => this.syncSoon(0), 20_000);
    kick();
    return () => {
      window.removeEventListener('online', kick);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(this.interval);
      clearTimeout(this.timer);
      this.timerDue = 0;
      this.bridge = undefined;
    };
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  memberIdFor = (groupId: string): string | undefined => this.serverGroups.find((g) => g.id === groupId)?.memberId ?? undefined;
  roleFor = (groupId: string) => this.serverGroups.find((g) => g.id === groupId)?.role;

  setMemberIdLocally(groupId: string, memberId: string | null): void {
    this.serverGroups = this.serverGroups.map((g) => (g.id === groupId ? { ...g, memberId } : g));
    this.emit();
  }

  // ---------- cambios locales ----------

  /** Llamado por el store tras cada acción local. */
  onLocalChange(prev: AppState, next: AppState): void {
    const before = new Map(prev.groups.map((g) => [g.id, g]));
    for (const g of next.groups) {
      const old = before.get(g.id);
      before.delete(g.id);
      if (old === g) continue;
      for (const change of diffGroups(old, g)) this.data.pending[changeKey(g.id, change)] = { groupId: g.id, change };
    }
    // Grupos eliminados aquí
    for (const id of before.keys()) {
      this.dropPendingFor(id);
      if (this.data.known.includes(id) && !this.data.deletions.includes(id)) this.data.deletions.push(id);
    }
    this.save();
    this.syncSoon(400);
  }

  /** Programa una sincronización; varios cambios seguidos se agrupan sin posponerla indefinidamente. */
  syncSoon(delay = 400): void {
    const due = Date.now() + delay;
    if (this.timerDue && this.timerDue <= due) return;
    clearTimeout(this.timer);
    this.timerDue = due;
    this.timer = setTimeout(() => {
      this.timerDue = 0;
      void this.syncNow();
    }, delay);
  }

  /** Sincroniza ya. Si hay una en curso, devuelve esa (que repetirá el ciclo con lo nuevo). */
  syncNow(): Promise<void> {
    if (!this.bridge) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<void> {
    this.setStatus({ state: 'syncing' });
    try {
      do {
        this.again = false;
        await this.cycle();
      } while (this.again);
      this.setStatus({ state: 'idle', message: undefined, lastSync: Date.now() });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        this.onUnauthorized();
        return;
      }
      const offline = e instanceof ApiError && e.status === 0;
      this.setStatus({ state: offline ? 'offline' : 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }

  // ---------- un ciclo completo ----------

  private async cycle(): Promise<void> {
    const bridge = this.bridge!;

    // 1. Borrados/salidas pendientes
    for (const id of [...this.data.deletions]) {
      const role = this.roleFor(id);
      try {
        if (role === 'member') await this.api.leaveGroup(id);
        else await this.api.deleteGroup(id);
      } catch (e) {
        if (!(e instanceof ApiError) || (e.status !== 404 && e.status !== 403)) throw e;
      }
      this.data.deletions = this.data.deletions.filter((x) => x !== id);
      this.data.known = this.data.known.filter((x) => x !== id);
      delete this.data.cursors[id];
      this.save();
    }

    // 2. Qué grupos tengo en el servidor
    const me = await this.api.me();
    this.serverGroups = me.groups;
    const onServer = new Set(me.groups.map((g) => g.id));
    const local = bridge.get().groups;

    // Grupos creados aquí que el servidor aún no conoce → crearlos
    for (const g of local) {
      if (onServer.has(g.id)) continue;
      if (this.data.known.includes(g.id)) continue; // borrado o me quitaron: se elimina abajo
      const memberId = g.members.find((m) => !m.archived)?.id ?? null;
      await this.api.createGroup(g.id, g.kind ?? 'shared', memberId);
      onServer.add(g.id);
      this.serverGroups.push({ id: g.id, kind: g.kind ?? 'shared', role: 'owner', memberId });
      // Asegurar que se sube completo aunque se haya creado antes de iniciar sesión
      for (const change of diffGroups(undefined, g)) {
        const k = changeKey(g.id, change);
        if (!this.data.pending[k]) this.data.pending[k] = { groupId: g.id, change };
      }
    }

    // Grupos que desaparecieron del servidor (eliminados por su dueño o me quitaron) → quitar localmente
    const gone = local.filter((g) => !onServer.has(g.id) && this.data.known.includes(g.id)).map((g) => g.id);
    if (gone.length) {
      for (const id of gone) {
        this.dropPendingFor(id);
        delete this.data.cursors[id];
      }
      this.data.known = this.data.known.filter((id) => !gone.includes(id));
      bridge.commitRemote((s) => {
        const groups = s.groups.filter((g) => !gone.includes(g.id));
        return { ...s, groups, activeGroupId: groups.some((g) => g.id === s.activeGroupId) ? s.activeGroupId : groups[0]?.id ?? null };
      });
    }

    // Grupos del servidor que no tengo localmente (me invitaron, o es otro dispositivo) → crearlos vacíos
    const localIds = new Set(bridge.get().groups.map((g) => g.id));
    const missing = me.groups.filter((g) => !localIds.has(g.id));
    if (missing.length) {
      for (const g of missing) delete this.data.cursors[g.id];
      bridge.commitRemote((s) => ({
        ...s,
        groups: [...s.groups, ...missing.map((g) => ({ ...emptyGroup(g.id), kind: g.kind }))],
        activeGroupId: s.activeGroupId ?? missing[0].id,
      }));
    }

    for (const id of onServer) if (!this.data.known.includes(id)) this.data.known.push(id);
    this.save();

    // 3. Subir y bajar cambios de cada grupo
    for (const id of onServer) await this.syncGroup(id);
    this.emit();
  }

  private async syncGroup(groupId: string): Promise<void> {
    let more = true;
    while (more) {
      const entries = Object.entries(this.data.pending).filter(([, p]) => p.groupId === groupId).slice(0, 1000);
      const sent = new Map(entries);
      const res = await this.api.sync(groupId, this.data.cursors[groupId] ?? 0, entries.map(([, p]) => p.change));
      // Confirmados: se quitan de pendientes salvo que se hayan vuelto a modificar mientras tanto
      for (const [k, p] of sent) if (this.data.pending[k] === p) delete this.data.pending[k];
      const remote = res.changes.filter((c) => !this.data.pending[changeKey(groupId, c)]);
      if (remote.length) {
        this.bridge!.commitRemote((s) => ({ ...s, groups: s.groups.map((g) => (g.id === groupId ? applyChanges(g, remote) : g)) }));
      }
      this.data.cursors[groupId] = res.cursor;
      this.save();
      more = res.more || Object.values(this.data.pending).some((p) => p.groupId === groupId);
    }
  }

  // ---------- persistencia ----------

  private dropPendingFor(groupId: string): void {
    for (const [k, p] of Object.entries(this.data.pending)) if (p.groupId === groupId) delete this.data.pending[k];
  }

  private load(): Persisted {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (raw) return { pending: {}, cursors: {}, known: [], deletions: [], ...JSON.parse(raw) };
    } catch {
      /* ignorar */
    }
    return { pending: {}, cursors: {}, known: [], deletions: [] };
  }

  private save(): void {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.data));
    } catch {
      /* ignorar */
    }
    this.setStatus({});
  }

  private setStatus(patch: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...patch, pending: Object.keys(this.data.pending).length };
    this.emit();
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  /** Para cerrar sesión: borra la cola local de este usuario. */
  clear(): void {
    try {
      localStorage.removeItem(this.storageKey);
    } catch {
      /* ignorar */
    }
  }
}

