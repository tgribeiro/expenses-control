import { useRef, useState } from 'react';
import { amountToInput, CURRENCIES, currencyUnit, formatMoney, parseAmount, uid } from '../domain/money';
import { computeShares } from '../domain/split';
import type { Group } from '../domain/types';
import { isValidState, useStore } from '../store';
import { activeMembers, isPersonal, memberHasActivity, type AppState } from '../domain/types';
import { ConfirmButton } from './common';
import { AccountPanel, SharePanel } from './SharePanel';
import { AutoImportPanel } from './Inbox';
import { useSync } from '../sync/SyncContext';

export function Settings({ group, inboxHasToken = false, onInboxChanged = () => undefined }: { group: Group; inboxHasToken?: boolean; onInboxChanged?: () => void }) {
  const { state, dispatch } = useStore();
  const [newMember, setNewMember] = useState('');
  const [newCat, setNewCat] = useState({ name: '', icon: '🏷️' });
  const fileRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<AppState | null>(null);
  const [message, setMessage] = useState('');
  const [pasted, setPasted] = useState('');
  const sync = useSync();

  const usedCats = new Set(group.expenses.map((e) => e.categoryId));

  const download = (filename: string, content: string, type: string) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportCsv = () => {
    const name = (id: string) => group.members.find((m) => m.id === id)?.name ?? '';
    const cat = (id: string) => group.categories.find((c) => c.id === id)?.name ?? '';
    const header = ['fecha', 'descripcion', 'categoria', 'importe', 'pagado_por', 'fijo', ...group.members.map((m) => `parte_${m.name}`)];
    const rows = [...group.expenses]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((e) => {
        const shares = computeShares(e, currencyUnit(group.currency));
        return [e.date, e.description, cat(e.categoryId), (e.amountCents / 100).toFixed(2), name(e.paidBy), e.recurring ? 'si' : 'no', ...group.members.map((m) => ((shares[m.id] ?? 0) / 100).toFixed(2))];
      });
    const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    download(`${group.name}-gastos.csv`, '﻿' + csv, 'text/csv');
  };

  const importJson = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      if (!isValidState(parsed)) throw new Error();
      setPendingImport(parsed);
      setMessage('');
    } catch {
      setMessage('Ese archivo no es una copia de seguridad de esta app.');
    }
  };

  return (
    <section className="stack">
      {sync && !isPersonal(group) && <SharePanel group={group} />}

      <div className="card">
        <h3>{isPersonal(group) ? 'Espacio personal' : 'Espacio compartido'}</h3>
        <div className="grid2">
          <label>Nombre
            <input value={group.name} onChange={(e) => dispatch({ type: 'updateGroup', patch: { name: e.target.value } })} />
          </label>
          <label>Moneda
            <select value={group.currency} onChange={(e) => dispatch({ type: 'updateGroup', patch: { currency: e.target.value } })}>
              {[...new Set([group.currency, ...CURRENCIES])].map((c) => <option key={c} value={c}>{c === 'PYG' ? 'PYG (guaraníes)' : c}</option>)}
            </select>
          </label>
        </div>
      </div>

      {!isPersonal(group) && (
        <div className="card">
          <h3>Personas</h3>
          {activeMembers(group).map((m) => (
            <div className="row tight" key={m.id}>
              <input className="grow" value={m.name} onChange={(e) => dispatch({ type: 'renameMember', id: m.id, name: e.target.value })} />
              <ConfirmButton
                className="link-btn"
                confirmText={memberHasActivity(group, m.id) ? '¿Archivar?' : '¿Quitar?'}
                onConfirm={() => dispatch({ type: 'removeMember', id: m.id })}
              >
                Quitar
              </ConfirmButton>
            </div>
          ))}
          <div className="row tight">
            <input className="grow" placeholder="Nueva persona" value={newMember} onChange={(e) => setNewMember(e.target.value)} />
            <button disabled={!newMember.trim()} onClick={() => { dispatch({ type: 'addMember', name: newMember.trim() }); setNewMember(''); }}>Añadir</button>
          </div>
          <p className="muted small-text">Si alguien ya tiene gastos, al quitarlo se archiva: deja de aparecer en los gastos nuevos pero su historial y sus saldos se conservan.</p>
          {group.members.some((m) => m.archived) && (
            <>
              <div className="muted small-text">Archivadas:</div>
              {group.members.filter((m) => m.archived).map((m) => (
                <div className="row tight" key={m.id}>
                  <span className="grow muted">{m.name}</span>
                  <button className="link-btn" onClick={() => dispatch({ type: 'restoreMember', id: m.id })}>Reactivar</button>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      <div className="card">
        <h3>Categorías y presupuestos mensuales</h3>
        <p className="muted small-text">Marca como "esencial" lo que no se puede recortar fácilmente; el optimizador se centra en lo discrecional.</p>
        <table className="table">
          <thead><tr><th></th><th>Categoría</th><th>Presupuesto</th><th>Esencial</th><th></th></tr></thead>
          <tbody>
            {group.categories.map((c) => (
              <tr key={c.id}>
                <td><input className="icon-input" value={c.icon} onChange={(e) => dispatch({ type: 'upsertCategory', category: { ...c, icon: e.target.value } })} /></td>
                <td><input value={c.name} onChange={(e) => dispatch({ type: 'upsertCategory', category: { ...c, name: e.target.value } })} /></td>
                <td>
                  <BudgetInput
                    currency={group.currency}
                    cents={c.budgetCents}
                    onChange={(v) => dispatch({ type: 'upsertCategory', category: { ...c, budgetCents: v } })}
                  />
                </td>
                <td><input type="checkbox" checked={!!c.essential} onChange={(e) => dispatch({ type: 'upsertCategory', category: { ...c, essential: e.target.checked } })} /></td>
                <td>
                  <button className="link-btn" disabled={usedCats.has(c.id)} onClick={() => dispatch({ type: 'removeCategory', id: c.id })}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row">
          <input className="icon-input" value={newCat.icon} onChange={(e) => setNewCat({ ...newCat, icon: e.target.value })} />
          <input className="grow" placeholder="Nueva categoría" value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} />
          <button
            disabled={!newCat.name.trim()}
            onClick={() => { dispatch({ type: 'upsertCategory', category: { id: uid(), name: newCat.name.trim(), icon: newCat.icon || '🏷️' } }); setNewCat({ name: '', icon: '🏷️' }); }}
          >
            Añadir
          </button>
        </div>
        <p className="muted small-text">
          Presupuesto total: {formatMoney(group.categories.reduce((a, c) => a + (c.budgetCents ?? 0), 0), group.currency)}
        </p>
      </div>

      <div className="card">
        <h3>Datos</h3>
        <p className="muted small-text">
          {sync
            ? 'Los datos se guardan en tu servidor y se sincronizan entre los celulares. Puedes exportar una copia o importar la de la versión de prueba.'
            : 'Los datos se guardan solo en este navegador. Exporta o copia una copia de seguridad de vez en cuando.'}
        </p>
        <div className="row">
          <button onClick={() => download('gastos-compartidos.json', JSON.stringify(state, null, 2), 'application/json')}>Exportar copia (JSON)</button>
          <button onClick={() => fileRef.current?.click()}>Importar copia</button>
          <button onClick={exportCsv}>Exportar gastos (CSV)</button>
          <button
            onClick={() =>
              navigator.clipboard
                ?.writeText(JSON.stringify(state))
                .then(() => setMessage('Copia copiada. Pégala en una nota o mensaje para guardarla.'))
                .catch(() => setMessage('No se pudo copiar en este navegador.'))
            }
          >
            Copiar copia al portapapeles
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
        </div>
        <details>
          <summary className="link-btn">Pegar una copia (desde otro celular o la versión de prueba)</summary>
          <textarea id="paste-backup" rows={4} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Pega aquí el texto copiado con “Copiar copia al portapapeles”" />
          <button
            disabled={!pasted.trim()}
            onClick={() => {
              try {
                const parsed = JSON.parse(pasted);
                if (!isValidState(parsed)) throw new Error();
                setPendingImport(parsed);
                setMessage('');
              } catch {
                setMessage('Ese texto no es una copia de esta app. Cópiala de nuevo completa.');
              }
            }}
          >
            Revisar copia
          </button>
        </details>
        {pendingImport && (
          <div className="row">
            <span className="grow small-text">
              Se añadirán {pendingImport.groups.length} espacio(s): {pendingImport.groups.map((g) => g.name).join(', ')}. Si alguno ya existe aquí, se reemplaza.
            </span>
            <button onClick={() => setPendingImport(null)}>Cancelar</button>
            <button className="primary" onClick={() => { dispatch({ type: 'importGroups', groups: pendingImport.groups }); setPendingImport(null); setPasted(''); setMessage('Datos importados.'); }}>Importar</button>
          </div>
        )}
        {message && <p className="muted small-text">{message}</p>}
        <div className="row">
          {sync && sync.engine.roleFor(group.id) === 'member' ? (
            <ConfirmButton confirmText="¿Salir? Dejarás de verlo" onConfirm={() => dispatch({ type: 'deleteGroup', id: group.id })}>
              Salir de este espacio
            </ConfirmButton>
          ) : (
            <ConfirmButton confirmText={`¿Borrar "${group.name}" para todos?`} onConfirm={() => dispatch({ type: 'deleteGroup', id: group.id })}>
              Eliminar espacio
            </ConfirmButton>
          )}
        </div>
      </div>
      {sync && <AutoImportPanel hasToken={inboxHasToken} onChanged={onInboxChanged} />}
      {sync && <AccountPanel />}
    </section>
  );
}

function BudgetInput({ cents, currency, onChange }: { cents?: number; currency: string; onChange: (v?: number) => void }) {
  const [text, setText] = useState(cents ? amountToInput(cents, currency) : '');
  return (
    <input
      className="small"
      inputMode="decimal"
      placeholder="—"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const v = parseAmount(text || '0', currency);
        onChange(Number.isFinite(v) && v > 0 ? v : undefined);
        if (Number.isFinite(v) && v > 0) setText(amountToInput(v, currency));
      }}
    />
  );
}
