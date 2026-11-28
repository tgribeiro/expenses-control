import { useState } from 'react';
import { debtDueInMonth, debtPayments, debtStatus, installmentAmount } from '../domain/finance';
import { amountToInput, currencyUnit, formatMoney, parseAmount, sum, uid } from '../domain/money';
import { monthLabel, todayISO } from '../domain/monthly';
import { validateSplit } from '../domain/split';
import type { Debt, Group } from '../domain/types';
import { useStore } from '../store';
import { equalSplit, MemberSelect, Modal, MoneyField, ProgressBar, shortDate, SplitPicker, type SplitValue } from './common';

export function Debts({ group, month }: { group: Group; month: string }) {
  const [editing, setEditing] = useState<Debt | 'owe' | 'lent' | null>(null);
  const [paying, setPaying] = useState<Debt | null>(null);
  const today = todayISO();
  const unit = currencyUnit(group.currency);
  const fmt = (c: number) => formatMoney(c, group.currency);
  const owe = group.debts.filter((d) => d.direction === 'owe');
  const lent = group.debts.filter((d) => d.direction === 'lent');
  const remaining = (list: Debt[]) => sum(list.map((d) => debtStatus(group, d, today, unit).remainingCents));

  return (
    <section className="stack">
      <div className="kpis">
        <div className="kpi card">
          <div className="muted small-text">Debemos (pendiente)</div>
          <div className="kpi-value bad">{fmt(remaining(owe))}</div>
          <div className="muted small-text">Cuotas en {monthLabel(month).toLowerCase()}: {fmt(debtDueInMonth(group, month, unit))}</div>
        </div>
        <div className="kpi card">
          <div className="muted small-text">Nos deben (pendiente)</div>
          <div className="kpi-value good">{fmt(remaining(lent))}</div>
          <div className="muted small-text">{lent.length} préstamo(s) dado(s)</div>
        </div>
      </div>

      <div className="row">
        <button className="primary" onClick={() => setEditing('owe')}>+ Deuda del grupo</button>
        <button onClick={() => setEditing('lent')}>+ Préstamo que dimos</button>
      </div>

      <h3 className="section-title">💳 Lo que debemos</h3>
      {owe.length === 0 && <p className="empty">Sin deudas registradas. Ej.: préstamo bancario, compra en cuotas, tarjeta.</p>}
      {owe.map((d) => <DebtCard key={d.id} group={group} debt={d} onPay={() => setPaying(d)} onEdit={() => setEditing(d)} />)}

      <h3 className="section-title">🤝 Lo que nos deben</h3>
      {lent.length === 0 && <p className="empty">Sin préstamos dados. Ej.: dinero prestado a un familiar o amigo.</p>}
      {lent.map((d) => <DebtCard key={d.id} group={group} debt={d} onPay={() => setPaying(d)} onEdit={() => setEditing(d)} />)}

      {editing && (
        <DebtForm
          group={group}
          initial={typeof editing === 'string' ? undefined : editing}
          direction={typeof editing === 'string' ? editing : editing.direction}
          onClose={() => setEditing(null)}
        />
      )}
      {paying && <PaymentForm group={group} debt={paying} onClose={() => setPaying(null)} />}
    </section>
  );
}

function DebtCard({ group, debt, onPay, onEdit }: { group: Group; debt: Debt; onPay: () => void; onEdit: () => void }) {
  const { dispatch } = useStore();
  const [open, setOpen] = useState(false);
  const unit = currencyUnit(group.currency);
  const st = debtStatus(group, debt, todayISO(), unit);
  const fmt = (c: number) => formatMoney(c, group.currency);
  const name = (id: string) => group.members.find((m) => m.id === id)?.name ?? '¿?';
  const owe = debt.direction === 'owe';
  const moves = debtPayments(group, debt);
  const people = debt.splits.map((s) => name(s.memberId)).join(', ');

  return (
    <article className={`card debt ${st.overdueInstallments ? 'overdue' : ''}`}>
      <div className="insight-head">
        <strong className="grow">{debt.name}</strong>
        {st.finished ? (
          <span className="badge good">✓ {owe ? 'Pagada' : 'Cobrado'}</span>
        ) : st.overdueInstallments > 0 ? (
          <span className="badge bad">{st.overdueInstallments} vencida(s)</span>
        ) : null}
      </div>
      <div className="muted small-text">
        {owe ? 'Con' : 'A'} {debt.counterparty || '—'} · entre {people}
      </div>
      <div className="bar-label" style={{ marginTop: 10 }}>
        <span>{owe ? 'Pagado' : 'Cobrado'} {fmt(st.doneCents)}</span>
        <span className="muted">de {fmt(debt.totalCents)}</span>
      </div>
      <ProgressBar ratio={st.progress} tone={st.overdueInstallments ? 'bad' : 'good'} />
      <div className="debt-facts">
        <div><span className="muted small-text">Cuotas</span>{st.installmentsDone}/{debt.installments} de {fmt(st.installmentCents)}</div>
        <div><span className="muted small-text">Falta</span>{fmt(st.remainingCents)}</div>
        <div><span className="muted small-text">Próximo venc.</span>{st.nextDueDate ? shortDate(st.nextDueDate) : '—'}</div>
      </div>
      {st.overdueCents > 0 && <p className="error">Atrasado: {fmt(st.overdueCents)}</p>}
      <div className="row" style={{ marginTop: 8, marginBottom: 0 }}>
        {!st.finished && <button className="primary" onClick={onPay}>{owe ? 'Registrar pago de cuota' : 'Registrar cobro'}</button>}
        <button onClick={() => setOpen(!open)}>{open ? 'Ocultar' : 'Movimientos'} ({moves.length})</button>
        <button className="link-btn" onClick={onEdit}>Editar</button>
      </div>
      {open && (
        <ul className="transfer-list">
          {moves.length === 0 && <li className="muted">Sin movimientos.</li>}
          {moves.map((m) => (
            <li key={m.id}>
              <span className="muted small-text">{shortDate(m.date)}</span>
              <span className="grow">{m.kind === 'cuota' ? 'Cuota pagada' : m.kind === 'cobro' ? 'Cobro recibido' : 'Dinero prestado'} · {name(m.memberId)}</span>
              <span>{fmt(m.amountCents)}</span>
              <button
                className="link-btn"
                onClick={() => confirm('¿Eliminar este movimiento?') && dispatch({ type: m.kind === 'cobro' ? 'removeIncome' : 'removeExpense', id: m.id })}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      {debt.notes && <p className="muted small-text">{debt.notes}</p>}
      {installmentAmount(debt, unit) * debt.installments !== debt.totalCents && debt.installments > 1 && (
        <p className="muted small-text">La última cuota se ajusta para cuadrar el total.</p>
      )}
    </article>
  );
}

function DebtForm({ group, initial, direction, onClose }: { group: Group; initial?: Debt; direction: 'owe' | 'lent'; onClose: () => void }) {
  const { dispatch } = useStore();
  const owe = direction === 'owe';
  const [name, setName] = useState(initial?.name ?? '');
  const [counterparty, setCounterparty] = useState(initial?.counterparty ?? '');
  const [total, setTotal] = useState(initial ? amountToInput(initial.totalCents, group.currency) : '');
  const [installments, setInstallments] = useState(String(initial?.installments ?? 12));
  const [firstDueDate, setFirstDueDate] = useState(initial?.firstDueDate ?? todayISO());
  const [split, setSplit] = useState<SplitValue>(initial ? { splitMode: initial.splitMode, splits: initial.splits } : equalSplit(group));
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [registerOutflow, setRegisterOutflow] = useState(!initial && !owe);
  const [lender, setLender] = useState(group.members[0]?.id ?? '');

  const totalCents = parseAmount(total || '', group.currency);
  const n = Math.max(1, Math.floor(Number(installments) || 0));
  const unit = currencyUnit(group.currency);
  const error = !name.trim()
    ? 'Ponle un nombre.'
    : !Number.isFinite(totalCents) || totalCents <= 0
      ? 'Indica el importe total.'
      : validateSplit({ amountCents: totalCents, ...split });

  const save = () => {
    if (error) return;
    const debt: Debt = {
      id: initial?.id ?? uid(),
      name: name.trim(),
      direction,
      counterparty: counterparty.trim(),
      totalCents,
      installments: n,
      firstDueDate,
      splitMode: split.splitMode,
      splits: split.splits,
      notes: notes.trim() || undefined,
    };
    dispatch({ type: 'upsertDebt', debt });
    if (registerOutflow) dispatch({ type: 'recordDebtMovement', debtId: debt.id, kind: 'desembolso', amountCents: totalCents, date: todayISO(), memberId: lender });
    onClose();
  };

  return (
    <Modal title={initial ? 'Editar' : owe ? 'Nueva deuda del grupo' : 'Nuevo préstamo que dimos'} onClose={onClose}>
      <label>Nombre
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={owe ? 'Ej. Préstamo del auto' : 'Ej. Préstamo a Luis'} />
      </label>
      <label>{owe ? 'Acreedor (banco, persona, comercio)' : 'A quién se le prestó'}
        <input value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
      </label>
      <div className="grid2">
        <MoneyField label={`Total ${owe ? 'a pagar' : 'a cobrar'} (con intereses)`} value={total} onChange={setTotal} currency={group.currency} />
        <label>Nº de cuotas
          <input inputMode="numeric" value={installments} onChange={(e) => setInstallments(e.target.value.replace(/\D/g, ''))} />
          <span className="hint">{Number.isFinite(totalCents) && totalCents > 0 ? `${formatMoney(installmentAmount({ totalCents, installments: n }, unit), group.currency)} por cuota` : ' '}</span>
        </label>
      </div>
      <label>Vencimiento de la primera cuota
        <input type="date" value={firstDueDate} onChange={(e) => setFirstDueDate(e.target.value || todayISO())} />
      </label>
      <SplitPicker group={group} value={split} onChange={setSplit} legend={owe ? '¿Entre quiénes se paga?' : '¿De quiénes era el dinero?'} exampleCents={Number.isFinite(totalCents) && totalCents > 0 ? installmentAmount({ totalCents, installments: n }, unit) : undefined} />
      {!initial && !owe && (
        <>
          <label className="check">
            <input type="checkbox" checked={registerOutflow} onChange={(e) => setRegisterOutflow(e.target.checked)} />
            Registrar la salida del dinero (para que cuadren los saldos)
          </label>
          {registerOutflow && <MemberSelect label="¿Quién entregó el dinero?" group={group} value={lender} onChange={setLender} />}
        </>
      )}
      <label>Notas
        <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Tasa de interés, nº de operación…" />
      </label>
      {error && total && <p className="error">{error}</p>}
      <div className="row end">
        {initial && (
          <button className="danger" onClick={() => { if (confirm('¿Eliminar y borrar también sus pagos/cobros?')) { dispatch({ type: 'removeDebt', id: initial.id }); onClose(); } }}>
            Eliminar
          </button>
        )}
        <button onClick={onClose}>Cancelar</button>
        <button className="primary" disabled={!!error} onClick={save}>Guardar</button>
      </div>
    </Modal>
  );
}

function PaymentForm({ group, debt, onClose }: { group: Group; debt: Debt; onClose: () => void }) {
  const { dispatch } = useStore();
  const unit = currencyUnit(group.currency);
  const st = debtStatus(group, debt, todayISO(), unit);
  const owe = debt.direction === 'owe';
  const [amount, setAmount] = useState(amountToInput(Math.min(st.installmentCents, st.remainingCents), group.currency));
  const [date, setDate] = useState(todayISO());
  const [member, setMember] = useState(group.members[0]?.id ?? '');
  const cents = parseAmount(amount || '', group.currency);
  const valid = Number.isFinite(cents) && cents > 0;

  return (
    <Modal title={owe ? `Pago de cuota · ${debt.name}` : `Cobro · ${debt.name}`} onClose={onClose}>
      <MoneyField label="Importe" value={amount} onChange={setAmount} currency={group.currency} autoFocus />
      <label>Fecha
        <input type="date" value={date} onChange={(e) => setDate(e.target.value || todayISO())} />
      </label>
      <MemberSelect label={owe ? '¿Quién pagó la cuota?' : '¿Quién recibió el dinero?'} group={group} value={member} onChange={setMember} />
      <p className="muted small-text">
        {owe
          ? 'Se registra como gasto en "Deudas y préstamos" y se reparte según lo acordado para esta deuda.'
          : 'Se registra como ingreso y se reparte entre quienes pusieron el dinero.'}
      </p>
      <div className="row end">
        <button onClick={onClose}>Cancelar</button>
        <button
          className="primary"
          disabled={!valid}
          onClick={() => {
            dispatch({ type: 'recordDebtMovement', debtId: debt.id, kind: owe ? 'cuota' : 'cobro', amountCents: cents, date, memberId: member });
            onClose();
          }}
        >
          Guardar
        </button>
      </div>
    </Modal>
  );
}
