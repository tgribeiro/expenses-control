import { useCallback, useContext, useEffect, useState } from 'react';
import { amountToInput, formatMoney, parseAmount, uid } from '../domain/money';
import { todayISO } from '../domain/monthly';
import { parseNotification, suggestCategory } from '../domain/notification';
import { activeMembers, isPersonal, type Expense, type Group } from '../domain/types';
import { useStore } from '../store';
import type { InboxItem } from '../sync/api';
import { useSync } from '../sync/SyncContext';
import { MeContext, Modal, MoneyField } from './common';

const LAST_GROUP_KEY = 'gastos-compartidos:inbox-last-group';
const readLast = () => {
  try {
    return localStorage.getItem(LAST_GROUP_KEY) ?? '';
  } catch {
    return '';
  }
};

/** Avisos de pago pendientes del usuario; se refresca con cada sincronización. */
export function useInbox() {
  const sync = useSync();
  const [items, setItems] = useState<InboxItem[]>([]);
  const [hasToken, setHasToken] = useState(false);
  const refresh = useCallback(() => {
    if (!sync) return;
    sync.api
      .inbox()
      .then((r) => {
        setItems(r.items);
        setHasToken(r.hasToken);
      })
      .catch(() => undefined);
  }, [sync?.api]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(refresh, [refresh, sync?.status.lastSync]);
  return { items, hasToken, refresh, remove: (id: string) => setItems((xs) => xs.filter((x) => x.id !== id)) };
}

export function InboxButton({ count, onClick }: { count: number; onClick: () => void }) {
  if (count === 0) return null;
  return (
    <button className="icon-btn inbox-btn" aria-label={`${count} pago(s) por confirmar`} onClick={onClick}>
      📥<span className="count">{count}</span>
    </button>
  );
}

export function InboxModal({ items, onClose, onResolved }: { items: InboxItem[]; onClose: () => void; onResolved: (id: string) => void }) {
  return (
    <Modal title={`Pagos por confirmar (${items.length})`} onClose={onClose}>
      <p className="muted small-text">Llegan desde las notificaciones de Google Wallet. Elige a qué espacio va cada uno y guárdalo, o descártalo si no corresponde.</p>
      {items.length === 0 && <p className="empty">No hay pagos pendientes.</p>}
      <div className="stack">
        {items.map((it) => <InboxCard key={it.id} item={it} onResolved={() => onResolved(it.id)} />)}
      </div>
      <div className="row end" style={{ marginTop: 12 }}>
        <button onClick={onClose}>Cerrar</button>
      </div>
    </Modal>
  );
}

function InboxCard({ item, onResolved }: { item: InboxItem; onResolved: () => void }) {
  const sync = useSync()!;
  const { state, dispatch } = useStore();
  const memberIdFor = useContext(MeContext);
  const parsed = parseNotification(item.title, item.text);
  const groups = state.groups;
  const defaultGroup = groups.find((g) => g.id === readLast()) ?? groups.find(isPersonal) ?? groups[0];
  const [groupId, setGroupId] = useState(defaultGroup?.id ?? '');
  const group = groups.find((g) => g.id === groupId) as Group | undefined;
  const sameCurrency = !parsed.currency || parsed.currency === group?.currency;
  const [description, setDescription] = useState(parsed.merchant ?? '');
  const [amount, setAmount] = useState(parsed.amountCents && sameCurrency && group ? amountToInput(parsed.amountCents, group.currency) : '');
  const [date, setDate] = useState(todayISO(new Date(item.receivedAt)));
  const [categoryId, setCategoryId] = useState(group ? suggestCategory(group, parsed.merchant) : '');
  const [onlyMine, setOnlyMine] = useState(false);
  const [paidBy, setPaidBy] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const me = group ? memberIdFor(group.id) : undefined;
  const members = group ? activeMembers(group) : [];
  const payer = paidBy || me || (members.length === 1 ? members[0].id : '');
  const cents = group ? parseAmount(amount || '', group.currency) : NaN;
  const valid = !!group && Number.isFinite(cents) && cents > 0 && description.trim() && payer && categoryId;

  const changeGroup = (id: string) => {
    setGroupId(id);
    const g = groups.find((x) => x.id === id);
    if (!g) return;
    setCategoryId(suggestCategory(g, parsed.merchant));
    setPaidBy('');
    if (parsed.amountCents && (!parsed.currency || parsed.currency === g.currency)) setAmount(amountToInput(parsed.amountCents, g.currency));
  };

  const resolve = async (status: 'done' | 'dismissed', expenseId?: string) => {
    setBusy(true);
    setError('');
    try {
      await sync.api.resolveInbox(item.id, status, status === 'done' ? groupId : undefined, expenseId);
      onResolved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!valid || !group) return;
    const participants = onlyMine || members.length <= 1 ? [payer] : members.map((m) => m.id);
    const expense: Expense = {
      id: uid(),
      description: description.trim(),
      amountCents: cents,
      categoryId,
      paidBy: payer,
      date,
      splitMode: 'equal',
      splits: participants.map((memberId) => ({ memberId, value: 0 })),
      notes: parsed.last4 ? `Tarjeta ••${parsed.last4}` : undefined,
    };
    dispatch({ type: 'addExpenseTo', groupId: group.id, expense });
    try {
      localStorage.setItem(LAST_GROUP_KEY, group.id);
    } catch {
      /* ignorar */
    }
    void resolve('done', expense.id);
  };

  return (
    <article className="card inbox-card">
      <div className="insight-head">
        <strong className="grow">{parsed.merchant ?? item.title ?? 'Pago'}</strong>
        {parsed.amountCents && parsed.currency && <span className="badge">{formatMoney(parsed.amountCents, parsed.currency)}</span>}
      </div>
      <div className="muted small-text raw">
        {new Date(item.receivedAt).toLocaleString('es')} · {item.title} — {item.text}
      </div>

      <label>Espacio
        <select value={groupId} onChange={(e) => changeGroup(e.target.value)}>
          {groups.map((g) => <option key={g.id} value={g.id}>{isPersonal(g) ? '👤' : '👥'} {g.name}</option>)}
        </select>
      </label>
      <div className="grid2">
        <label>Descripción
          <input value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        {group && <MoneyField label={`Monto (${group.currency})`} value={amount} onChange={setAmount} currency={group.currency} />}
        <label>Categoría
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {group?.categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
          </select>
        </label>
        <label>Fecha
          <input type="date" value={date} onChange={(e) => setDate(e.target.value || todayISO())} />
        </label>
      </div>
      {!sameCurrency && group && (
        <p className="error">El pago fue en {parsed.currency}. Escribe el monto equivalente en {group.currency}.</p>
      )}
      {group && members.length > 1 && (
        <>
          {!me && (
            <label>¿Quién pagó?
              <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
                <option value="">Elegir…</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
          )}
          <div className="segmented">
            <button type="button" className={!onlyMine ? 'active' : ''} onClick={() => setOnlyMine(false)}>Entre todos</button>
            <button type="button" className={onlyMine ? 'active' : ''} onClick={() => setOnlyMine(true)}>Solo mío</button>
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}
      <div className="row end" style={{ marginTop: 8, marginBottom: 0 }}>
        <button className="link-btn" disabled={busy} onClick={() => void resolve('dismissed')}>Descartar</button>
        <button className="primary" disabled={busy || !valid} onClick={save}>Guardar gasto</button>
      </div>
    </article>
  );
}

/** Ajustes: clave para MacroDroid e instrucciones paso a paso. */
export function AutoImportPanel({ hasToken, onChanged }: { hasToken: boolean; onChanged: () => void }) {
  const sync = useSync()!;
  const [token, setToken] = useState('');
  const [msg, setMsg] = useState('');
  const endpoint = new URL('api/inbox', location.href).href;

  const copy = (text: string, what: string) =>
    navigator.clipboard
      ?.writeText(text)
      .then(() => setMsg(`${what} copiado.`))
      .catch(() => setMsg('No se pudo copiar; selecciónalo y cópialo a mano.'));

  return (
    <div className="card">
      <h3>Carga automática desde Google Wallet</h3>
      <p className="muted small-text">
        Cada pago con Google Wallet llega a 📥 <strong>Pagos por confirmar</strong> para que elijas a qué espacio va. Solo tú ves tus avisos.
      </p>
      <div className="row">
        <button className="primary" onClick={async () => { setToken((await sync.api.rotateInboxToken()).token); setMsg(''); onChanged(); }}>
          {hasToken ? 'Generar clave nueva' : 'Generar clave'}
        </button>
        <button onClick={async () => { await sync.api.testInbox(); onChanged(); setMsg('Aviso de prueba enviado: mira el botón 📥 arriba.'); }}>Enviar aviso de prueba</button>
        {hasToken && <button className="link-btn" onClick={async () => { await sync.api.revokeInboxToken(); setToken(''); onChanged(); setMsg('Clave desactivada.'); }}>Desactivar</button>}
      </div>
      {token && (
        <div className="stack">
          <p className="small-text"><strong>Guárdala ahora:</strong> no se vuelve a mostrar. Si generas otra, la anterior deja de funcionar.</p>
          <div className="code-box small" aria-label="Clave de automatización">{token}</div>
          <button onClick={() => copy(token, 'Clave')}>Copiar clave</button>
        </div>
      )}
      {msg && <p className="small-text">{msg}</p>}

      <details>
        <summary className="link-btn">Cómo configurarlo en Android (MacroDroid)</summary>
        <ol className="steps small-text">
          <li>Instala <strong>MacroDroid</strong> desde Play Store y dale permiso de <em>Acceso a notificaciones</em>.</li>
          <li>Instala <strong>Tailscale</strong> y actívalo como VPN siempre activa, para que el celular llegue a tu servidor desde cualquier lugar.</li>
          <li>En MacroDroid: <em>Añadir macro</em> → Disparador <strong>Notificación recibida</strong> → Aplicación: <strong>Google Wallet</strong>.</li>
          <li>
            Acción <strong>Petición HTTP</strong>: método <strong>POST</strong>, URL:
            <div className="code-box small">{endpoint}</div>
            <button onClick={() => copy(endpoint, 'Dirección')}>Copiar dirección</button>
          </li>
          <li>En <em>Cabeceras</em> añade <code>Authorization</code> con el valor <code>Bearer TU_CLAVE</code> (la clave de arriba, con la palabra Bearer y un espacio delante).</li>
          <li>
            En <em>Cuerpo</em> elige <strong>Parámetros de formulario</strong> (o <em>x-www-form-urlencoded</em>) y añade:
            <br /><code>title</code> = <code>{'{not_title}'}</code> · <code>text</code> = <code>{'{notification}'}</code> · <code>app</code> = <code>{'{not_app_name}'}</code>
            <br /><span className="muted">Son variables de MacroDroid: elígelas con el botón de “…” o “Texto mágico”.</span>
          </li>
          <li>Guarda la macro y paga algo con Google Wallet: el aviso aparece en 📥 en unos segundos.</li>
        </ol>
        <p className="muted small-text">Si tu MacroDroid no permite cabeceras, añade <code>?token=TU_CLAVE</code> al final de la dirección.</p>
      </details>
    </div>
  );
}
