import { useRef, useState } from 'react';
import { amountToInput, CURRENCIES, currencyUnit, formatMoney, parseAmount, uid } from '../domain/money';
import { computeShares } from '../domain/split';
import type { Group } from '../domain/types';
import { isValidState, useStore } from '../store';
import type { AppState } from '../domain/types';
import { ConfirmButton } from './common';

export function Settings({ group }: { group: Group }) {
  const { state, dispatch } = useStore();
  const [newMember, setNewMember] = useState('');
  const [newCat, setNewCat] = useState({ name: '', icon: '🏷️' });
  const fileRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<AppState | null>(null);
  const [message, setMessage] = useState('');

  const usedMembers = new Set(group.expenses.flatMap((e) => [e.paidBy, ...e.splits.map((s) => s.memberId)]).concat(group.settlements.flatMap((s) => [s.from, s.to])));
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
      <div className="card">
        <h3>Grupo</h3>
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

      <div className="card">
        <h3>Miembros</h3>
        {group.members.map((m) => (
          <div className="row" key={m.id}>
            <input className="grow" value={m.name} onChange={(e) => dispatch({ type: 'renameMember', id: m.id, name: e.target.value })} />
            <button
              className="link-btn"
              disabled={usedMembers.has(m.id)}
              title={usedMembers.has(m.id) ? 'Tiene gastos asociados' : ''}
              onClick={() => dispatch({ type: 'removeMember', id: m.id })}
            >
              Quitar
            </button>
          </div>
        ))}
        <div className="row">
          <input className="grow" placeholder="Nueva persona" value={newMember} onChange={(e) => setNewMember(e.target.value)} />
          <button disabled={!newMember.trim()} onClick={() => { dispatch({ type: 'addMember', name: newMember.trim() }); setNewMember(''); }}>Añadir</button>
        </div>
      </div>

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
        <p className="muted small-text">Los datos se guardan en este navegador. Exporta una copia de seguridad o compártela con el grupo.</p>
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
        {pendingImport && (
          <div className="row">
            <span className="error grow">Importar reemplazará todos los datos actuales.</span>
            <button onClick={() => setPendingImport(null)}>Cancelar</button>
            <button className="danger" onClick={() => { dispatch({ type: 'replaceState', state: pendingImport }); setPendingImport(null); setMessage('Datos importados.'); }}>Reemplazar</button>
          </div>
        )}
        {message && <p className="muted small-text">{message}</p>}
        <div className="row">
          <ConfirmButton confirmText={`¿Borrar "${group.name}" y todo su contenido?`} onConfirm={() => dispatch({ type: 'deleteGroup', id: group.id })}>
            Eliminar grupo
          </ConfirmButton>
        </div>
      </div>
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
