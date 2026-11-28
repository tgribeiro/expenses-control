import { useState } from 'react';
import { rentArrears, rentMonth, type RentState } from '../domain/finance';
import { amountToInput, currencyUnit, formatMoney, parseAmount, sum, uid } from '../domain/money';
import { monthLabel, monthOf, shiftMonth, todayISO } from '../domain/monthly';
import { computeShares, validateSplit } from '../domain/split';
import type { Group, Income, Rental } from '../domain/types';
import { useStore } from '../store';
import { ConfirmButton, useDefaultMember, equalSplit, MemberSelect, Modal, MoneyField, shortDate, SplitPicker, type SplitValue } from './common';

const STATE_LABEL: Record<RentState, { text: string; tone: string }> = {
  cobrado: { text: '✓ Cobrado', tone: 'good' },
  parcial: { text: 'Cobro parcial', tone: 'warn' },
  pendiente: { text: 'Pendiente', tone: 'muted' },
  atrasado: { text: '⚠ Atrasado', tone: 'bad' },
  'fuera de contrato': { text: 'Sin contrato', tone: 'muted' },
};

export function Rentals({ group, month }: { group: Group; month: string }) {
  const [editing, setEditing] = useState<Rental | 'new' | null>(null);
  const [collecting, setCollecting] = useState<Rental | null>(null);
  const today = todayISO();
  const fmt = (c: number) => formatMoney(c, group.currency);
  const monthIncome = sum(group.incomes.filter((i) => i.rentalId && i.period === month).map((i) => i.amountCents));
  const expected = sum(group.rentals.map((r) => rentMonth(group, r, month, today).expected));
  const arrears = sum(group.rentals.flatMap((r) => rentArrears(group, r, today).map((a) => a.expected - a.collected)));

  return (
    <section className="stack">
      <div className="kpis">
        <div className="kpi card">
          <div className="muted small-text">Cobrado ({monthLabel(month).toLowerCase()})</div>
          <div className="kpi-value good">{fmt(monthIncome)}</div>
          <div className="muted small-text">de {fmt(expected)} esperado</div>
        </div>
        <div className="kpi card">
          <div className="muted small-text">Atrasos acumulados</div>
          <div className={`kpi-value ${arrears ? 'bad' : ''}`}>{fmt(arrears)}</div>
          <div className="muted small-text">{group.rentals.length} propiedad(es)</div>
        </div>
      </div>

      <div className="row">
        <button className="primary" onClick={() => setEditing('new')}>+ Propiedad en alquiler</button>
      </div>

      {group.rentals.length === 0 && (
        <p className="empty">Registra la propiedad que alquiláis, el inquilino y el monto. Cada mes podrás marcar el cobro y ver cuánto le toca a cada uno.</p>
      )}
      {group.rentals.map((r) => (
        <RentalCard key={r.id} group={group} rental={r} month={month} onCollect={() => setCollecting(r)} onEdit={() => setEditing(r)} />
      ))}

      {editing && <RentalForm group={group} initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {collecting && <CollectForm group={group} rental={collecting} month={month} onClose={() => setCollecting(null)} />}
    </section>
  );
}

function RentalCard({ group, rental, month, onCollect, onEdit }: { group: Group; rental: Rental; month: string; onCollect: () => void; onEdit: () => void }) {
  const { dispatch } = useStore();
  const today = todayISO();
  const fmt = (c: number) => formatMoney(c, group.currency);
  const name = (id: string) => group.members.find((m) => m.id === id)?.name ?? '¿?';
  const rm = rentMonth(group, rental, month, today);
  const label = STATE_LABEL[rm.state];
  const arrears = rentArrears(group, rental, today);
  const history = Array.from({ length: 6 }, (_, k) => shiftMonth(month, k - 5)).map((m) => rentMonth(group, rental, m, today));
  const payments = group.incomes.filter((i) => i.rentalId === rental.id && i.period === month);
  const unit = currencyUnit(group.currency);
  const shares = rm.collected > 0 ? computeShares({ amountCents: rm.collected, splitMode: rental.splitMode, splits: rental.splits }, unit) : {};

  return (
    <article className={`card debt ${rm.state === 'atrasado' ? 'overdue' : ''}`}>
      <div className="insight-head">
        <strong className="grow">🏘️ {rental.name}</strong>
        <span className={`badge ${label.tone}`}>{label.text}</span>
      </div>
      <div className="muted small-text">
        Inquilino: {rental.tenant || '—'} · {fmt(rental.rentCents)}/mes · vence el día {rental.dueDay}
      </div>

      <div className="rent-history">
        {history.map((h) => (
          <div key={h.month} className={`rent-chip ${h.state.replace(/ /g, '-')} ${h.month === month ? 'current' : ''}`} title={`${monthLabel(h.month)}: ${STATE_LABEL[h.state].text}`}>
            <span>{monthLabel(h.month).slice(0, 3)}</span>
            <span className="dot" />
          </div>
        ))}
      </div>

      {rm.state !== 'fuera de contrato' && (
        <div className="bar-label">
          <span>{monthLabel(month)}: {fmt(rm.collected)} de {fmt(rm.expected)}</span>
          <span className="muted">vence {shortDate(rm.dueDate)}</span>
        </div>
      )}

      {payments.length > 0 && (
        <div className="owner-split">
          <div className="muted small-text">Le corresponde a cada uno:</div>
          {Object.entries(shares).map(([id, v]) => (
            <div key={id} className="bar-label"><span>{name(id)}</span><span>{fmt(v)}</span></div>
          ))}
          <ul className="transfer-list">
            {payments.map((p) => (
              <li key={p.id}>
                <span className="muted small-text">{shortDate(p.date)}</span>
                <span className="grow">Cobró {name(p.receivedBy)}</span>
                <span>{fmt(p.amountCents)}</span>
                <ConfirmButton className="link-btn" confirmText="¿Borrar?" onConfirm={() => dispatch({ type: 'removeIncome', id: p.id })}>✕</ConfirmButton>
              </li>
            ))}
          </ul>
          <p className="muted small-text">Quien recibió el dinero aparece en "Saldos" debiendo la parte de los demás.</p>
        </div>
      )}

      {arrears.length > 0 && (
        <p className="error">
          Meses sin cobrar: {arrears.map((a) => monthLabel(a.month)).join(', ')} · total {fmt(sum(arrears.map((a) => a.expected - a.collected)))}
        </p>
      )}

      <div className="row" style={{ marginTop: 8, marginBottom: 0 }}>
        {rm.state !== 'cobrado' && rm.state !== 'fuera de contrato' && <button className="primary" onClick={onCollect}>Registrar cobro</button>}
        <button className="link-btn" onClick={onEdit}>Editar</button>
      </div>
    </article>
  );
}

function RentalForm({ group, initial, onClose }: { group: Group; initial?: Rental; onClose: () => void }) {
  const { dispatch } = useStore();
  const [name, setName] = useState(initial?.name ?? '');
  const [tenant, setTenant] = useState(initial?.tenant ?? '');
  const [rent, setRent] = useState(initial ? amountToInput(initial.rentCents, group.currency) : '');
  const [dueDay, setDueDay] = useState(String(initial?.dueDay ?? 5));
  const [startMonth, setStartMonth] = useState(initial?.startMonth ?? monthOf(todayISO()));
  const [endMonth, setEndMonth] = useState(initial?.endMonth ?? '');
  const [split, setSplit] = useState<SplitValue>(initial ? { splitMode: initial.splitMode, splits: initial.splits } : equalSplit(group));
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const rentCents = parseAmount(rent || '', group.currency);
  const day = Math.min(31, Math.max(1, Number(dueDay) || 1));
  const error = !name.trim()
    ? 'Ponle un nombre a la propiedad.'
    : !Number.isFinite(rentCents) || rentCents <= 0
      ? 'Indica el monto del alquiler.'
      : validateSplit({ amountCents: rentCents, ...split });

  const save = () => {
    if (error) return;
    dispatch({
      type: 'upsertRental',
      rental: {
        id: initial?.id ?? uid(),
        name: name.trim(),
        tenant: tenant.trim(),
        rentCents,
        dueDay: day,
        startMonth,
        endMonth: endMonth || undefined,
        splitMode: split.splitMode,
        splits: split.splits,
        notes: notes.trim() || undefined,
      },
    });
    onClose();
  };

  return (
    <Modal title={initial ? 'Editar propiedad' : 'Nueva propiedad en alquiler'} onClose={onClose}>
      <label>Propiedad
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Departamento Centro" />
      </label>
      <label>Inquilino
        <input value={tenant} onChange={(e) => setTenant(e.target.value)} />
      </label>
      <div className="grid2">
        <MoneyField label="Alquiler mensual" value={rent} onChange={setRent} currency={group.currency} />
        <label>Día de vencimiento
          <input inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value.replace(/\D/g, ''))} />
        </label>
        <label>Inicio del contrato
          <input type="month" value={startMonth} onChange={(e) => setStartMonth(e.target.value || monthOf(todayISO()))} />
        </label>
        <label>Fin (opcional)
          <input type="month" value={endMonth} onChange={(e) => setEndMonth(e.target.value)} />
        </label>
      </div>
      <SplitPicker group={group} value={split} onChange={setSplit} legend="¿Cómo se reparte lo cobrado?" exampleCents={Number.isFinite(rentCents) && rentCents > 0 ? rentCents : undefined} />
      <label>Notas
        <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Garantía, reajuste anual…" />
      </label>
      {error && rent && <p className="error">{error}</p>}
      <div className="row end">
        {initial && (
          <ConfirmButton confirmText="¿Borrar con sus cobros?" onConfirm={() => { dispatch({ type: 'removeRental', id: initial.id }); onClose(); }}>
            Eliminar
          </ConfirmButton>
        )}
        <button onClick={onClose}>Cancelar</button>
        <button className="primary" disabled={!!error} onClick={save}>Guardar</button>
      </div>
    </Modal>
  );
}

function CollectForm({ group, rental, month, onClose }: { group: Group; rental: Rental; month: string; onClose: () => void }) {
  const { dispatch } = useStore();
  const today = todayISO();
  const pendingMonths = [...rentArrears(group, rental, today).map((a) => a.month)];
  const rm = rentMonth(group, rental, month, today);
  if (rm.state !== 'cobrado' && !pendingMonths.includes(month)) pendingMonths.push(month);
  const [period, setPeriod] = useState(pendingMonths.includes(month) ? month : pendingMonths[0] ?? month);
  const pending = (p: string) => {
    const x = rentMonth(group, rental, p, today);
    return Math.max(0, x.expected - x.collected);
  };
  const [amount, setAmount] = useState(amountToInput(pending(period), group.currency));
  const [date, setDate] = useState(today);
  const [member, setMember] = useState(useDefaultMember(group));
  const cents = parseAmount(amount || '', group.currency);
  const valid = Number.isFinite(cents) && cents > 0;

  const save = () => {
    const income: Income = {
      id: uid(),
      description: `Alquiler ${rental.name}`,
      amountCents: cents,
      date,
      receivedBy: member,
      splitMode: rental.splitMode,
      splits: rental.splits,
      rentalId: rental.id,
      period,
    };
    dispatch({ type: 'upsertIncome', income });
    onClose();
  };

  return (
    <Modal title={`Cobro · ${rental.name}`} onClose={onClose}>
      <label>Mes que se cobra
        <select value={period} onChange={(e) => { setPeriod(e.target.value); setAmount(amountToInput(pending(e.target.value), group.currency)); }}>
          {pendingMonths.map((m) => <option key={m} value={m}>{monthLabel(m)} — falta {formatMoney(pending(m), group.currency)}</option>)}
        </select>
      </label>
      <MoneyField label="Importe recibido" value={amount} onChange={setAmount} currency={group.currency} autoFocus />
      <label>Fecha
        <input type="date" value={date} onChange={(e) => setDate(e.target.value || today)} />
      </label>
      <MemberSelect label="¿Quién recibió el dinero?" group={group} value={member} onChange={setMember} />
      <div className="row end">
        <button onClick={onClose}>Cancelar</button>
        <button className="primary" disabled={!valid} onClick={save}>Guardar</button>
      </div>
    </Modal>
  );
}
