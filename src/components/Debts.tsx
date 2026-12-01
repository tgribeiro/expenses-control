import { useState } from 'react';
import {
  debtDueInMonth,
  debtPayments,
  debtSchedule,
  debtStatus,
  debtSystem,
  hasInterest,
  LENDER_LABELS,
  scheduleTotals,
  SYSTEM_LABELS,
  type ScheduleRow,
} from '../domain/finance';
import { amountToInput, currencyUnit, formatMoney, parseAmount, sum, uid } from '../domain/money';
import { monthLabel, todayISO } from '../domain/monthly';
import { validateSplit } from '../domain/split';
import { isPersonal, type AmortizationSystem, type Debt, type Group, type LenderType } from '../domain/types';
import { useStore } from '../store';
import { ConfirmButton, useDefaultMember, equalSplit, MemberSelect, Modal, MoneyField, ProgressBar, shortDate, SplitPicker, type SplitValue } from './common';

const SYSTEMS = Object.keys(SYSTEM_LABELS) as AmortizationSystem[];
const LENDERS = Object.keys(LENDER_LABELS) as LenderType[];
const fmtRate = (r: number) => `${String(Math.round(r * 100) / 100).replace('.', ',')}%`;

export function Debts({ group, month }: { group: Group; month: string }) {
  const [editing, setEditing] = useState<Debt | 'owe' | 'lent' | null>(null);
  const [paying, setPaying] = useState<Debt | null>(null);
  const today = todayISO();
  const unit = currencyUnit(group.currency);
  const personal = isPersonal(group);
  const fmt = (c: number) => formatMoney(c, group.currency);
  const owe = group.debts.filter((d) => d.direction === 'owe');
  const lent = group.debts.filter((d) => d.direction === 'lent');
  const remaining = (list: Debt[]) => sum(list.map((d) => debtStatus(group, d, today, unit).remainingCents));

  return (
    <section className="stack">
      <p className="muted small-text">
        {personal
          ? '👤 Deudas personales: solo las ves tú. Las deudas compartidas se cargan en el espacio compartido y aparecen a todos sus miembros (y en "Mi parte" de cada uno).'
          : '👥 Deudas del grupo: las ven todas las personas de este espacio. Para una deuda solo tuya, cárgala en tu espacio personal.'}
      </p>
      <div className="kpis">
        <div className="kpi card">
          <div className="muted small-text">{personal ? 'Debo' : 'Debemos'} (pendiente)</div>
          <div className="kpi-value bad">{fmt(remaining(owe))}</div>
          <div className="muted small-text">Cuotas en {monthLabel(month).toLowerCase()}: {fmt(debtDueInMonth(group, month, unit))}</div>
        </div>
        <div className="kpi card">
          <div className="muted small-text">{personal ? 'Me deben' : 'Nos deben'} (pendiente)</div>
          <div className="kpi-value good">{fmt(remaining(lent))}</div>
          <div className="muted small-text">{lent.length} préstamo(s) dado(s)</div>
        </div>
      </div>

      <div className="row">
        <button className="primary" onClick={() => setEditing('owe')}>{personal ? '+ Deuda' : '+ Deuda del grupo'}</button>
        <button onClick={() => setEditing('lent')}>{personal ? '+ Préstamo que di' : '+ Préstamo que dimos'}</button>
      </div>

      <h3 className="section-title">💳 {personal ? 'Lo que debo' : 'Lo que debemos'}</h3>
      {owe.length === 0 && <p className="empty">Sin deudas registradas. Ej.: préstamo bancario, compra en cuotas, tarjeta.</p>}
      {owe.map((d) => <DebtCard key={d.id} group={group} debt={d} onPay={() => setPaying(d)} onEdit={() => setEditing(d)} />)}

      <h3 className="section-title">🤝 {personal ? 'Lo que me deben' : 'Lo que nos deben'}</h3>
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
  const [showSchedule, setShowSchedule] = useState(false);
  const unit = currencyUnit(group.currency);
  const today = todayISO();
  const st = debtStatus(group, debt, today, unit);
  const fmt = (c: number) => formatMoney(c, group.currency);
  const name = (id: string) => group.members.find((m) => m.id === id)?.name ?? '¿?';
  const owe = debt.direction === 'owe';
  const moves = debtPayments(group, debt);
  const people = debt.splits.map((s) => name(s.memberId)).join(', ');
  const interest = hasInterest(debt);
  const lender = debt.lenderType ? LENDER_LABELS[debt.lenderType] : null;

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
        {owe ? 'Con' : 'A'} {lender && `${lender} · `}{debt.counterparty || '—'}
        {!isPersonal(group) && ` · entre ${people}`}
      </div>
      <div className="muted small-text">
        {interest
          ? `Sistema ${SYSTEM_LABELS[debtSystem(debt)].split(' (')[0].toLowerCase()} · TNA ${fmtRate(debt.annualRatePct ?? 0)} · capital ${fmt(debt.principalCents ?? 0)}`
          : 'Total fijo en cuotas iguales'}
      </div>
      <div className="bar-label" style={{ marginTop: 10 }}>
        <span>{owe ? 'Pagado' : 'Cobrado'} {fmt(st.doneCents)}</span>
        <span className="muted">de {fmt(st.totalCents)}</span>
      </div>
      <ProgressBar ratio={st.progress} tone={st.overdueInstallments ? 'bad' : 'good'} />
      <div className="debt-facts">
        <div><span className="muted small-text">Cuotas</span>{st.installmentsDone}/{debt.installments}{!st.finished && ` · próx. ${fmt(st.installmentCents)}`}</div>
        <div><span className="muted small-text">Falta</span>{fmt(st.remainingCents)}</div>
        <div><span className="muted small-text">Próximo venc.</span>{st.nextDueDate ? shortDate(st.nextDueDate) : '—'}</div>
        {interest && (
          <>
            <div><span className="muted small-text">Capital pendiente</span>{fmt(st.remainingPrincipalCents)}</div>
            <div><span className="muted small-text">Intereses totales</span>{fmt(st.interestCents)}</div>
          </>
        )}
      </div>
      {st.overdueCents > 0 && <p className="error">Atrasado: {fmt(st.overdueCents)}</p>}
      <div className="row" style={{ marginTop: 8, marginBottom: 0 }}>
        {!st.finished && <button className="primary" onClick={onPay}>{owe ? 'Registrar pago de cuota' : 'Registrar cobro'}</button>}
        <button onClick={() => setShowSchedule(!showSchedule)}>{showSchedule ? 'Ocultar cronograma' : 'Cronograma'}</button>
        <button onClick={() => setOpen(!open)}>{open ? 'Ocultar' : 'Movimientos'} ({moves.length})</button>
        <button className="link-btn" onClick={onEdit}>Editar</button>
      </div>
      {showSchedule && <ScheduleTable rows={debtSchedule(debt, unit)} currency={group.currency} done={st.installmentsDone} today={today} />}
      {open && (
        <ul className="transfer-list">
          {moves.length === 0 && <li className="muted">Sin movimientos.</li>}
          {moves.map((m) => (
            <li key={m.id}>
              <span className="muted small-text">{shortDate(m.date)}</span>
              <span className="grow">{m.kind === 'cuota' ? 'Cuota pagada' : m.kind === 'cobro' ? 'Cobro recibido' : 'Dinero prestado'} · {name(m.memberId)}</span>
              <span>{fmt(m.amountCents)}</span>
              <ConfirmButton className="link-btn" confirmText="¿Borrar?" onConfirm={() => dispatch({ type: m.kind === 'cobro' ? 'removeIncome' : 'removeExpense', id: m.id })}>
                ✕
              </ConfirmButton>
            </li>
          ))}
        </ul>
      )}
      {debt.notes && <p className="muted small-text">{debt.notes}</p>}
    </article>
  );
}

function ScheduleTable({ rows, currency, done, today }: { rows: ScheduleRow[]; currency: string; done?: number; today?: string }) {
  const fmt = (c: number) => formatMoney(c, currency);
  const withInterest = rows.some((r) => r.interestCents > 0);
  return (
    <div className="table-wrap schedule-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Nº</th><th>Vence</th><th>Cuota</th>
            {withInterest && <><th>Interés</th><th>Capital</th></>}
            <th>Saldo</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const paid = done !== undefined && r.n <= done;
            const late = !paid && today !== undefined && done !== undefined && r.date < today;
            return (
              <tr key={r.n} className={paid ? 'muted' : late ? 'bad' : undefined}>
                <td>{paid ? '✓' : late ? '⚠' : r.n}</td>
                <td>{shortDate(r.date)}</td>
                <td>{fmt(r.paymentCents)}</td>
                {withInterest && <><td>{fmt(r.interestCents)}</td><td>{fmt(r.principalCents)}</td></>}
                <td>{fmt(r.balanceCents)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function DebtForm({ group, initial, direction, onClose }: { group: Group; initial?: Debt; direction: 'owe' | 'lent'; onClose: () => void }) {
  const { dispatch } = useStore();
  const owe = direction === 'owe';
  const personal = isPersonal(group);
  const cur = group.currency;
  const [name, setName] = useState(initial?.name ?? '');
  const [counterparty, setCounterparty] = useState(initial?.counterparty ?? '');
  const [lenderType, setLenderType] = useState<LenderType | ''>(initial?.lenderType ?? (owe ? 'banco' : 'persona'));
  const [system, setSystem] = useState<AmortizationSystem>(initial ? debtSystem(initial) : owe ? 'frances' : 'manual');
  const [principal, setPrincipal] = useState(initial?.principalCents ? amountToInput(initial.principalCents, cur) : '');
  const [rate, setRate] = useState(initial?.annualRatePct !== undefined ? String(initial.annualRatePct).replace('.', ',') : '');
  const [total, setTotal] = useState(initial && debtSystem(initial) === 'manual' ? amountToInput(initial.totalCents, cur) : '');
  const [installments, setInstallments] = useState(String(initial?.installments ?? 12));
  const [firstDueDate, setFirstDueDate] = useState(initial?.firstDueDate ?? todayISO());
  const [split, setSplit] = useState<SplitValue>(initial ? { splitMode: initial.splitMode, splits: initial.splits } : equalSplit(group));
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [registerOutflow, setRegisterOutflow] = useState(!initial && !owe);
  const [lender, setLender] = useState(useDefaultMember(group));
  const [showSchedule, setShowSchedule] = useState(false);

  const unit = currencyUnit(cur);
  const manual = system === 'manual';
  const n = Math.max(1, Math.floor(Number(installments) || 0));
  const totalInput = parseAmount(total || '', cur);
  const principalCents = parseAmount(principal || '', cur);
  const ratePct = rate.trim() === '' ? 0 : Number(rate.replace(',', '.'));
  const amountsOk = manual
    ? Number.isFinite(totalInput) && totalInput > 0
    : Number.isFinite(principalCents) && principalCents > 0 && Number.isFinite(ratePct) && ratePct >= 0 && ratePct <= 1000;

  const draft = {
    system,
    installments: n,
    firstDueDate,
    totalCents: manual ? totalInput : 0,
    principalCents: manual ? undefined : principalCents,
    annualRatePct: manual ? undefined : ratePct,
  };
  const rows = amountsOk ? debtSchedule(draft, unit) : [];
  const totals = scheduleTotals(rows);
  const finalTotal = manual ? totalInput : totals.totalCents;

  const error = !name.trim()
    ? 'Ponle un nombre.'
    : !amountsOk
      ? manual
        ? 'Indica el importe total.'
        : !Number.isFinite(principalCents) || principalCents <= 0
          ? 'Indica el capital prestado.'
          : 'La tasa no es válida.'
      : validateSplit({ amountCents: finalTotal, ...split });

  const save = () => {
    if (error) return;
    const debt: Debt = {
      id: initial?.id ?? uid(),
      name: name.trim(),
      direction,
      counterparty: counterparty.trim(),
      lenderType: lenderType || undefined,
      system,
      principalCents: manual ? undefined : principalCents,
      annualRatePct: manual ? undefined : ratePct,
      totalCents: finalTotal,
      installments: n,
      firstDueDate,
      splitMode: split.splitMode,
      splits: split.splits,
      notes: notes.trim() || undefined,
    };
    dispatch({ type: 'upsertDebt', debt });
    if (registerOutflow)
      dispatch({ type: 'recordDebtMovement', debtId: debt.id, kind: 'desembolso', amountCents: manual ? finalTotal : principalCents, date: todayISO(), memberId: lender });
    onClose();
  };

  const fmt = (c: number) => formatMoney(c, cur);
  const first = rows[0]?.paymentCents ?? 0;
  const last = rows[rows.length - 1]?.paymentCents ?? 0;
  const cuotaText =
    rows.length === 0
      ? ''
      : system === 'frances' || manual
        ? `${fmt(first)} por cuota`
        : system === 'aleman'
          ? `De ${fmt(first)} (1ª) a ${fmt(last)} (última)`
          : `${fmt(first)} de interés por mes · última ${fmt(last)}`;

  return (
    <Modal title={initial ? 'Editar' : owe ? (personal ? 'Nueva deuda personal' : 'Nueva deuda del grupo') : personal ? 'Nuevo préstamo que di' : 'Nuevo préstamo que dimos'} onClose={onClose}>
      <label>Nombre
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={owe ? 'Ej. Préstamo del auto' : 'Ej. Préstamo a Luis'} />
      </label>
      <div className="grid2">
        <label>{owe ? 'Entidad (acreedor)' : 'A quién se le prestó'}
          <input value={counterparty} onChange={(e) => setCounterparty(e.target.value)} placeholder={owe ? 'Ej. Banco Itaú, Visión, Coop. Universitaria' : 'Ej. Luis'} />
        </label>
        <label>Tipo de entidad
          <select value={lenderType} onChange={(e) => setLenderType(e.target.value as LenderType | '')}>
            <option value="">—</option>
            {LENDERS.map((l) => <option key={l} value={l}>{LENDER_LABELS[l]}</option>)}
          </select>
        </label>
      </div>
      <label>Sistema de amortización
        <select value={system} onChange={(e) => setSystem(e.target.value as AmortizationSystem)}>
          {SYSTEMS.map((s) => <option key={s} value={s}>{SYSTEM_LABELS[s]}</option>)}
        </select>
      </label>
      {manual ? (
        <div className="grid2">
          <MoneyField label={`Total ${owe ? 'a pagar' : 'a cobrar'} (con intereses)`} value={total} onChange={setTotal} currency={cur} />
          <label>Nº de cuotas
            <input inputMode="numeric" value={installments} onChange={(e) => setInstallments(e.target.value.replace(/\D/g, ''))} />
          </label>
        </div>
      ) : (
        <>
          <div className="grid2">
            <MoneyField label="Capital prestado" value={principal} onChange={setPrincipal} currency={cur} />
            <label>Tasa anual (TNA %)
              <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="Ej. 18,5" />
            </label>
          </div>
          <label>Nº de cuotas (meses)
            <input inputMode="numeric" value={installments} onChange={(e) => setInstallments(e.target.value.replace(/\D/g, ''))} />
          </label>
        </>
      )}
      <label>Vencimiento de la primera cuota
        <input type="date" value={firstDueDate} onChange={(e) => setFirstDueDate(e.target.value || todayISO())} />
      </label>

      {rows.length > 0 && (
        <div className="card debt-preview">
          <div className="debt-facts">
            <div><span className="muted small-text">Cuota</span>{cuotaText}</div>
            {!manual && <div><span className="muted small-text">Intereses</span>{fmt(totals.interestCents)}</div>}
            <div><span className="muted small-text">Total {owe ? 'a pagar' : 'a cobrar'}</span>{fmt(finalTotal)}</div>
          </div>
          <button type="button" className="link-btn" onClick={() => setShowSchedule(!showSchedule)}>
            {showSchedule ? 'Ocultar cronograma' : 'Ver cronograma'}
          </button>
          {showSchedule && <ScheduleTable rows={rows} currency={cur} />}
          {!manual && <p className="muted small-text">Cálculo con tasa mensual = TNA / 12. No incluye IVA, seguros ni gastos administrativos; si tu entidad los cobra, anótalo en Notas.</p>}
        </div>
      )}

      <SplitPicker group={group} value={split} onChange={setSplit} legend={owe ? '¿Entre quiénes se paga?' : '¿De quiénes era el dinero?'} exampleCents={first > 0 ? first : undefined} />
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
        <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Nº de operación, seguro, IVA…" />
      </label>
      {error && (total || principal) && <p className="error">{error}</p>}
      <div className="row end">
        {initial && (
          <ConfirmButton confirmText="¿Borrar con sus pagos?" onConfirm={() => { dispatch({ type: 'removeDebt', id: initial.id }); onClose(); }}>
            Eliminar
          </ConfirmButton>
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
  const [member, setMember] = useState(useDefaultMember(group));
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
