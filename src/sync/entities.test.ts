import { describe, expect, it } from 'vitest';
import { demoState, reducer } from '../store';
import { applyChanges, diffGroups, emptyGroup, groupToChanges } from './entities';

describe('sincronización por entidades', () => {
  const state = demoState('2026-11-20');
  const g = state.groups[0];

  it('reconstruye un grupo completo a partir de sus entidades', () => {
    const rebuilt = applyChanges(emptyGroup(g.id), groupToChanges(g));
    expect(rebuilt).toEqual({ ...g });
  });

  it('detecta solo lo que cambió', () => {
    const next = reducer(state, { type: 'addMember', name: 'Diego' });
    const changes = diffGroups(g, next.groups[0]);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ col: 'members', data: { name: 'Diego' } });
  });

  it('detecta borrados y cambios de nombre del grupo', () => {
    const exp = g.expenses[0];
    let s = reducer(state, { type: 'removeExpense', id: exp.id });
    s = reducer(s, { type: 'updateGroup', patch: { name: 'Casa' } });
    const changes = diffGroups(g, s.groups[0]);
    expect(changes).toContainEqual({ col: 'expenses', id: exp.id, data: null });
    expect(changes).toContainEqual({ col: 'meta', id: 'group', data: { name: 'Casa', currency: 'PYG', kind: 'shared' } });
  });

  it('dos personas que agregan gastos a la vez no se pisan', () => {
    const a = reducer(state, { type: 'addMember', name: 'A' }).groups[0];
    const b = reducer(state, { type: 'addMember', name: 'B' }).groups[0];
    const merged = applyChanges(applyChanges(g, diffGroups(g, a)), diffGroups(g, b));
    expect(merged.members.map((m) => m.name)).toEqual([...g.members.map((m) => m.name), 'A', 'B']);
  });
});
