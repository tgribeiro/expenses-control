import { useMemo, useState } from 'react';
import { amountToInput, currencyUnit, formatMoney, parseAmount, uid } from '../domain/money';
import { todayISO } from '../domain/monthly';
import { computeShares, validateSplit } from '../domain/split';
import type { Expense, Group, SplitMode } from '../domain/types';
import { useStore } from '../store';
import { ConfirmButton, useDefaultMember } from './common';

const MODES: { id: SplitMode; label: string }[] = [
  { id: 'equal', label: 'A partes iguales' },
  { id: 'percent', label: 'Porcentaje' },
  { id: 'shares', label: 'Proporción' },
  { id: 'exact', label: 'Importe exacto' },
];

export function ExpenseForm({ group, initial, defaultDate, onClose }: { group: Group; initial?: Expense; defaultDate: string; onClose: () => void }) {
  const { dispatch } = useStore();
  const [description, setDescription] = useState(initial?.description ?? '');
  const cur = group.currency;
  const unit = currencyUnit(cur);
  const [amount, setAmount] = useState(initial ? amountToInput(initial.amountCents, cur) : '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? group.categories[0]?.id ?? '');
  const defaultMember = useDefaultMember(group);
  // Personas que aparecen en el formulario: activas + las que ya estaban en este gasto.
  const formMembers = group.members.filter((m) => !m.archived || initial?.paidBy === m.id || initial?.splits.some((s) => s.memberId === m.id));
  const solo = formMembers.length <= 1;
  const [paidBy, setPaidBy] = useState(initial?.paidBy ?? defaultMember);
  const [date, setDate] = useState(initial?.date ?? defaultDate);
  const [mode, setMode] = useState<SplitMode>(initial?.splitMode ?? 'equal');
  const [recurring, setRecurring] = useState(initial?.recurring ?? false);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  // Valores de reparto por miembro (como texto para edición libre). null = no participa.
  const [values, setValues] = useState<Record<string, string | null>>(() => {
    const v: Record<string, string | null> = {};
    for (const m of formMembers) {
      const s = initial?.splits.find((x) => x.memberId === m.id);
      if (initial && !s) v[m.id] = null;
      else if (!s) v[m.id] = mode === 'percent' ? '' : '1';
      else v[m.id] = initial!.splitMode === 'exact' ? amountToInput(s.value, cur) : String(s.value);
    }
    return v;
  });

  const amountCents = parseAmount(amount || '0', cur);
  const splits = formMembers
    .filter((m) => values[m.id] !== null)
    .map((m) => {
      const raw = values[m.id] ?? '';
      const num = mode === 'exact' ? parseAmount(raw || '0', cur) : Number(raw.replace(',', '.') || 0);
      return { memberId: m.id, value: mode === 'equal' ? 0 : num };
    });
  const draft = { amountCents, splitMode: mode, splits };
  const error = !description.trim() ? 'Añade una descripción.' : validateSplit(draft);
  const preview = useMemo(() => (validateSplit(draft) ? {} : computeShares(draft, unit)), [JSON.stringify(draft)]);

  const changeMode = (m: SplitMode) => {
    setMode(m);
    const active = formMembers.filter((x) => values[x.id] !== null);
    const next: Record<string, string | null> = { ...values };
    active.forEach((x, i) => {
      if (m === 'percent') next[x.id] = String(Number((Math.round((100 / active.length) * 100) / 100 + (i === 0 ? fixPct(active.length) : 0)).toFixed(2)));
      else if (m === 'shares') next[x.id] = '1';
      else if (m === 'exact') next[x.id] = amountCents > 0 ? amountToInput(computeShares({ amountCents, splitMode: 'equal', splits: active.map((a) => ({ memberId: a.id, value: 0 })) }, unit)[x.id] ?? 0, cur) : '';
    });
    setValues(next);
  };

  const save = () => {
    if (error) return;
    const expense: Expense = {
      id: initial?.id ?? uid(),
      description: description.trim(),
      amountCents,
      categoryId,
      paidBy,
      date,
      splitMode: mode,
      splits,
      recurring,
      notes: notes.trim() || undefined,
    };
    dispatch({ type: 'upsertExpense', expense });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" role="dialog" onClick={(e) => e.stopPropagation()}>
        <h2>{initial ? 'Editar gasto' : 'Nuevo gasto'}</h2>
        <label>Descripción
          <input autoFocus value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ej. Compra semanal" />
        </label>
        <div className="grid2">
          <label>Importe ({group.currency})
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
            <span className="hint">{amount && Number.isFinite(amountCents) ? formatMoney(amountCents, cur) : '\u00a0'}</span>
          </label>
          <label>Fecha
            <input type="date" value={date} onChange={(e) => setDate(e.target.value || todayISO())} />
          </label>
          <label>Categoría
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              {group.categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
            </select>
          </label>
          {!solo && (
            <label>Pagado por
              <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
                {formMembers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
          )}
        </div>

        {!solo && (
        <fieldset>
          <legend>Reparto</legend>
          <div className="segmented">
            {MODES.map((m) => (
              <button key={m.id} className={mode === m.id ? 'active' : ''} onClick={() => changeMode(m.id)}>{m.label}</button>
            ))}
          </div>
          {formMembers.map((m) => {
            const on = values[m.id] !== null;
            return (
              <div className="split-row" key={m.id}>
                <label className="check">
                  <input type="checkbox" checked={on} onChange={(e) => setValues({ ...values, [m.id]: e.target.checked ? (mode === 'shares' ? '1' : '') : null })} />
                  {m.name}
                </label>
                {on && mode !== 'equal' && (
                  <input
                    className="small"
                    inputMode="decimal"
                    value={values[m.id] ?? ''}
                    onChange={(e) => setValues({ ...values, [m.id]: e.target.value })}
                    placeholder={mode === 'percent' ? '%' : mode === 'exact' ? '0' : 'peso'}
                  />
                )}
                <span className="muted amount">{on && preview[m.id] !== undefined ? formatMoney(preview[m.id], group.currency) : ''}</span>
              </div>
            );
          })}
        </fieldset>
        )}

        <label className="check">
          <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />
          Gasto fijo mensual (alquiler, suscripción…)
        </label>
        <label>Notas
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" />
        </label>

        {error && amount && <p className="error">{error}</p>}
        <div className="row end">
          {initial && (
            <ConfirmButton onConfirm={() => { dispatch({ type: 'removeExpense', id: initial.id }); onClose(); }}>Eliminar</ConfirmButton>
          )}
          <button onClick={onClose}>Cancelar</button>
          <button className="primary" disabled={!!error} onClick={save}>Guardar</button>
        </div>
      </div>
    </div>
  );
}

/** Ajuste para que los porcentajes por defecto sumen exactamente 100. */
function fixPct(n: number): number {
  const each = Math.round((100 / n) * 100) / 100;
  return Math.round((100 - each * n) * 100) / 100;
}
