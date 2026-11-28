import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { currencyUnit, formatMoney, parseAmount } from '../domain/money';
import { computeShares, validateSplit } from '../domain/split';
import { activeMembers, type Group, type Split, type SplitMode } from '../domain/types';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Campo de importe que acepta "1.500.000" y muestra cómo se interpretó. */
export function MoneyField({ label, value, onChange, currency, autoFocus }: { label: string; value: string; onChange: (v: string) => void; currency: string; autoFocus?: boolean }) {
  const cents = parseAmount(value || '', currency);
  return (
    <label>
      {label}
      <input autoFocus={autoFocus} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} placeholder="0" />
      <span className="hint">{value && Number.isFinite(cents) ? formatMoney(cents, currency) : ' '}</span>
    </label>
  );
}

/** Qué persona del grupo es el usuario actual (lo aporta la sincronización con el servidor). */
export const MeContext = createContext<(groupId: string) => string | undefined>(() => undefined);

/** Persona por defecto en formularios: yo si lo sé, si no la primera activa. */
export function useDefaultMember(group: Group): string {
  const memberIdFor = useContext(MeContext);
  const mine = memberIdFor(group.id);
  const active = activeMembers(group);
  return active.find((m) => m.id === mine)?.id ?? active[0]?.id ?? group.members[0]?.id ?? '';
}

export function MemberSelect({ label, group, value, onChange }: { label: string; group: Group; value: string; onChange: (v: string) => void }) {
  const members = activeMembers(group);
  if (members.length <= 1) return null;
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
    </label>
  );
}

const MODES: { id: Exclude<SplitMode, 'exact'>; label: string }[] = [
  { id: 'equal', label: 'Iguales' },
  { id: 'percent', label: '%' },
  { id: 'shares', label: 'Proporción' },
];

export interface SplitValue {
  splitMode: SplitMode;
  splits: Split[];
}

export const equalSplit = (group: Group): SplitValue => ({ splitMode: 'equal', splits: activeMembers(group).map((m) => ({ memberId: m.id, value: 0 })) });

/** Selector de reparto para deudas y alquileres (sin importes exactos: el total cambia por cuota). */
export function SplitPicker({ group, value, onChange, legend, exampleCents }: { group: Group; value: SplitValue; onChange: (v: SplitValue) => void; legend: string; exampleCents?: number }) {
  const included = (id: string) => value.splits.some((s) => s.memberId === id);
  const valueOf = (id: string) => value.splits.find((s) => s.memberId === id)?.value ?? 0;
  const setMode = (mode: SplitMode) => {
    const ids = value.splits.map((s) => s.memberId);
    const each = Math.floor(10000 / Math.max(1, ids.length)) / 100;
    onChange({
      splitMode: mode,
      splits: ids.map((memberId, i) => ({
        memberId,
        value: mode === 'percent' ? (i === 0 ? Math.round((100 - each * (ids.length - 1)) * 100) / 100 : each) : mode === 'shares' ? 1 : 0,
      })),
    });
  };
  const toggle = (id: string, on: boolean) =>
    onChange({
      ...value,
      splits: on ? [...value.splits, { memberId: id, value: value.splitMode === 'shares' ? 1 : 0 }] : value.splits.filter((s) => s.memberId !== id),
    });
  const setVal = (id: string, v: string) =>
    onChange({ ...value, splits: value.splits.map((s) => (s.memberId === id ? { ...s, value: Number(v.replace(',', '.')) || 0 } : s)) });
  const err = exampleCents ? validateSplit({ amountCents: exampleCents, ...value }) : null;
  const preview = exampleCents && !err ? computeShares({ amountCents: exampleCents, ...value }, currencyUnit(group.currency)) : {};
  const shown = group.members.filter((m) => !m.archived || included(m.id));
  if (activeMembers(group).length <= 1) return null;

  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="segmented">
        {MODES.map((m) => (
          <button type="button" key={m.id} className={value.splitMode === m.id ? 'active' : ''} onClick={() => setMode(m.id)}>{m.label}</button>
        ))}
      </div>
      {shown.map((m) => (
        <div className="split-row" key={m.id}>
          <label className="check">
            <input type="checkbox" checked={included(m.id)} onChange={(e) => toggle(m.id, e.target.checked)} />
            {m.name}
          </label>
          {included(m.id) && value.splitMode !== 'equal' && (
            <input className="small" inputMode="decimal" defaultValue={valueOf(m.id)} key={value.splitMode} onChange={(e) => setVal(m.id, e.target.value)} />
          )}
          <span className="muted amount">{preview[m.id] !== undefined ? formatMoney(preview[m.id], group.currency) : ''}</span>
        </div>
      ))}
      {err && <p className="error">{err}</p>}
    </fieldset>
  );
}

export function ProgressBar({ ratio, tone = 'neutral' }: { ratio: number; tone?: 'good' | 'warn' | 'bad' | 'neutral' }) {
  return (
    <div className="bar">
      <div className={`fill ${tone}`} style={{ width: `${Math.max(0, Math.min(100, ratio * 100))}%` }} />
    </div>
  );
}

export const shortDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/**
 * Botón que pide confirmación tocándolo dos veces (sin ventanas del navegador,
 * que no funcionan en todos los entornos y son incómodas en el celular).
 */
export function ConfirmButton({ onConfirm, children, confirmText = '¿Seguro? Toca otra vez', className = 'danger' }: { onConfirm: () => void; children: ReactNode; confirmText?: string; className?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" className={`${className} ${armed ? 'armed' : ''}`} onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}>
      {armed ? confirmText : children}
    </button>
  );
}
