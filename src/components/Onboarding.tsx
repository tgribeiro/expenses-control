import { useState } from 'react';
import { CURRENCIES } from '../domain/money';
import { demoState, useStore } from '../store';

export function Onboarding({ onDone, canCancel }: { onDone: () => void; canCancel: boolean }) {
  const { state, dispatch } = useStore();
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState('PYG');
  const [members, setMembers] = useState(['', '']);
  const valid = name.trim() && members.filter((m) => m.trim()).length >= 1;

  const create = () => {
    dispatch({ type: 'createGroup', name: name.trim(), currency, members: members.map((m) => m.trim()).filter(Boolean) });
    onDone();
  };
  const loadDemo = () => {
    const demo = demoState();
    dispatch({ type: 'replaceState', state: { ...demo, groups: [...state.groups, ...demo.groups] } });
    onDone();
  };

  return (
    <div className="onboarding">
      <div className="card">
        <h1>💸 Gastos Compartidos</h1>
        <p className="muted">Registra gastos del hogar, deudas en conjunto y cobros de alquiler; reparte, salda cuentas y optimiza cada mes.</p>

        <label>Nombre del grupo
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Piso Calle Mayor" />
        </label>
        <label>Moneda
          <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c === 'PYG' ? 'PYG (guaraníes)' : c}</option>)}
          </select>
        </label>
        <fieldset>
          <legend>Miembros</legend>
          {members.map((m, i) => (
            <input
              key={i}
              value={m}
              placeholder={`Persona ${i + 1}`}
              onChange={(e) => setMembers(members.map((x, j) => (j === i ? e.target.value : x)))}
            />
          ))}
          <button className="link-btn" onClick={() => setMembers([...members, ''])}>+ Añadir persona</button>
        </fieldset>

        <div className="row">
          <button className="primary" disabled={!valid} onClick={create}>Crear grupo</button>
          <button onClick={loadDemo}>Probar con datos de ejemplo</button>
          {canCancel && <button className="link-btn" onClick={onDone}>Cancelar</button>}
        </div>
      </div>
    </div>
  );
}
