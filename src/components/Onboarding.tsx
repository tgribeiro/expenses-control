import { useState } from 'react';
import { CURRENCIES } from '../domain/money';
import type { GroupKind } from '../domain/types';
import { demoState, useStore } from '../store';

export function Onboarding({ onDone, canCancel, defaultName = '', onJoin }: { onDone: () => void; canCancel: boolean; defaultName?: string; onJoin?: () => void }) {
  const { state, dispatch } = useStore();
  const [kind, setKind] = useState<GroupKind>('shared');
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState('PYG');
  const [members, setMembers] = useState([defaultName, '']);
  const [me, setMe] = useState(defaultName);
  const people = kind === 'personal' ? [me.trim()].filter(Boolean) : members.map((m) => m.trim()).filter(Boolean);
  const valid = name.trim() && people.length >= 1;

  const create = () => {
    dispatch({ type: 'createGroup', name: name.trim(), currency, members: people, kind });
    onDone();
  };
  const loadDemo = () => {
    const demo = demoState();
    dispatch({ type: 'replaceState', state: { ...state, groups: [...state.groups, ...demo.groups], activeGroupId: demo.activeGroupId } });
    onDone();
  };

  return (
    <div className="onboarding">
      <div className="card">
        <h1>💸 Gastos Compartidos</h1>
        <p className="muted">Registra gastos, deudas y cobros de alquiler; reparte, salda cuentas y optimiza cada mes.</p>

        <div className="kind-picker" role="radiogroup" aria-label="Tipo de espacio">
          <button type="button" role="radio" aria-checked={kind === 'personal'} className={kind === 'personal' ? 'active' : ''} onClick={() => setKind('personal')}>
            <strong>👤 Personal</strong>
            <span>Solo tus gastos, sin repartos</span>
          </button>
          <button type="button" role="radio" aria-checked={kind === 'shared'} className={kind === 'shared' ? 'active' : ''} onClick={() => setKind('shared')}>
            <strong>👥 Compartido</strong>
            <span>Con pareja, familia o casa</span>
          </button>
        </div>

        <label>Nombre
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'personal' ? 'Ej. Mis gastos' : 'Ej. Casa'} />
        </label>
        <label>Moneda
          <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c === 'PYG' ? 'PYG (guaraníes)' : c}</option>)}
          </select>
        </label>

        {kind === 'personal' ? (
          <label>Tu nombre
            <input value={me} onChange={(e) => setMe(e.target.value)} placeholder="Ej. Tobías" />
          </label>
        ) : (
          <fieldset>
            <legend>Personas</legend>
            {members.map((m, i) => (
              <div className="row tight" key={i}>
                <input
                  className="grow"
                  value={m}
                  placeholder={`Persona ${i + 1}`}
                  onChange={(e) => setMembers(members.map((x, j) => (j === i ? e.target.value : x)))}
                />
                {members.length > 1 && (
                  <button type="button" className="icon-btn" aria-label={`Quitar persona ${i + 1}`} onClick={() => setMembers(members.filter((_, j) => j !== i))}>✕</button>
                )}
              </div>
            ))}
            <button type="button" className="link-btn" onClick={() => setMembers([...members, ''])}>+ Añadir persona</button>
          </fieldset>
        )}

        <div className="row">
          <button className="primary" disabled={!valid} onClick={create}>Crear</button>
          <button onClick={loadDemo}>Probar con datos de ejemplo</button>
          {onJoin && <button onClick={onJoin}>Unirme con código</button>}
          {canCancel && <button className="link-btn" onClick={onDone}>Cancelar</button>}
        </div>
      </div>
    </div>
  );
}
