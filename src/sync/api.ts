import type { Change } from './entities';

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  isAdmin: boolean;
}

export interface ServerGroup {
  id: string;
  kind: 'personal' | 'shared';
  role: 'owner' | 'member';
  memberId: string | null;
}

export interface Person {
  userId: string;
  username: string;
  displayName: string;
  role: 'owner' | 'member';
  memberId: string | null;
}

export interface InboxItem {
  id: string;
  receivedAt: string;
  source: string;
  title: string;
  text: string;
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Rutas relativas: funciona tanto en la raíz como detrás de un proxy en una subcarpeta. */
async function request<T>(method: string, path: string, token?: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`api/${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Sin conexión con el servidor.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? `Error ${res.status}`);
  return data as T;
}

/** ¿La app se está sirviendo desde nuestro servidor? Si no (p. ej. página estática), modo local. */
export async function detectServer(timeoutMs = 3000): Promise<{ needsSetup: boolean } | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch('api/health', { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) return null;
    const data = (await res.json()) as { ok?: boolean; needsSetup?: boolean };
    return data.ok ? { needsSetup: !!data.needsSetup } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

type Auth = { token: string; user: SessionUser };

export const publicApi = {
  setup: (b: { username: string; password: string; displayName: string }) => request<Auth>('POST', 'setup', undefined, b),
  login: (b: { username: string; password: string }) => request<Auth>('POST', 'login', undefined, b),
  previewInvite: (code: string) => request<{ groupName: string }>('POST', 'invites/preview', undefined, { code }),
  register: (b: { code: string; username: string; password: string; displayName: string }) => request<Auth>('POST', 'register', undefined, b),
};

export function authedApi(token: string) {
  return {
    me: () => request<{ user: SessionUser; groups: ServerGroup[] }>('GET', 'me', token),
    logout: () => request<{ ok: true }>('POST', 'logout', token),
    changePassword: (current: string, next: string) => request<{ token: string }>('POST', 'password', token, { current, next }),
    join: (code: string) => request<{ groupId: string }>('POST', 'join', token, { code }),
    createGroup: (id: string, kind: string, memberId: string | null) => request<{ ok: true }>('POST', 'groups', token, { id, kind, memberId }),
    deleteGroup: (id: string) => request<{ ok: true }>('DELETE', `groups/${id}`, token),
    leaveGroup: (id: string) => request<{ ok: true }>('POST', `groups/${id}/leave`, token),
    invite: (id: string) => request<{ code: string; expiresAt: string }>('POST', `groups/${id}/invites`, token),
    people: (id: string) => request<{ people: Person[] }>('GET', `groups/${id}/people`, token),
    setMe: (id: string, memberId: string | null) => request<{ ok: true }>('POST', `groups/${id}/me`, token, { memberId }),
    inbox: () => request<{ items: InboxItem[]; hasToken: boolean }>('GET', 'inbox', token),
    rotateInboxToken: () => request<{ token: string }>('POST', 'inbox/token', token),
    revokeInboxToken: () => request<{ ok: true }>('DELETE', 'inbox/token', token),
    testInbox: () => request<{ id: string }>('POST', 'inbox/test', token),
    resolveInbox: (id: string, status: 'done' | 'dismissed', groupId?: string, expenseId?: string) =>
      request<{ ok: true }>('POST', `inbox/${id}/resolve`, token, { status, groupId, expenseId }),
    sync: (id: string, since: number, changes: Change[]) =>
      request<{ cursor: number; more: boolean; changes: Change[] }>('POST', `groups/${id}/sync`, token, { since, changes }),
  };
}
export type AuthedApi = ReturnType<typeof authedApi>;
