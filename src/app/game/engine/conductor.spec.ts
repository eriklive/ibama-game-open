import { describe, expect, it } from 'vitest';
import { findMap } from '../maps';
import { ConductedMatch, commitActions, conductIntent, driveSteps } from './conductor';
import { buildWorld, initialMatchState } from './setup';
import { canAct } from '../enemies';

const map = findMap('aeroporto')!;
const fresh = (): ConductedMatch => ({
  state: initialMatchState(map),
  world: buildWorld(map),
  rolled: false,
});
const fixed = () => 0.5;

describe('conductIntent', () => {
  it('rola uma vez por vez: a leva da intenção marca o rolled', () => {
    const m = fresh();
    const res = conductIntent(m, { type: 'roll' }, fixed);
    if ('error' in res) throw new Error(res.error);
    expect(res.batches).toHaveLength(1);
    expect(res.batches[0].cause).toBe('intent');
    expect(res.batches[0].rolled).toBe(true);
    expect(res.batches[0].actions.at(-1)?.type).toBe('roll');
    expect(m.rolled).toBe(true);
    expect(conductIntent(m, { type: 'roll' }, fixed)).toEqual({ error: 'já rolou nesta vez' });
  });

  it('antes de rolar, só vale rolar', () => {
    expect(conductIntent(fresh(), { type: 'endTurn' }, fixed)).toEqual({
      error: 'role o movimento primeiro',
    });
  });

  it('passar a vez desmarca o rolled; o último da ordem abre o turno inimigo em levas próprias', () => {
    const m = fresh();
    for (let i = 0; i < m.state.order.length; i++) {
      const roll = conductIntent(m, { type: 'roll' }, fixed);
      expect('error' in roll).toBe(false);
      const end = conductIntent(m, { type: 'endTurn' }, fixed);
      if ('error' in end) throw new Error(end.error);
      expect(m.rolled).toBe(false);
      if (i < m.state.order.length - 1) {
        expect(end.batches).toHaveLength(1);
        expect(end.batches[0].actions.at(-1)?.type).toBe('nextAgent');
        continue;
      }
      // o último: a leva da intenção não passa a vez; vem o turno inimigo, uma leva por passo
      expect(end.batches[0].actions.some((a) => a.type === 'nextAgent')).toBe(false);
      expect(end.batches[1].actions).toEqual([{ type: 'startEnemyTurn' }]);
      expect(end.batches.slice(1).every((b) => b.cause === 'enemyTurn')).toBe(true);
      const last = end.batches.at(-1)!.actions.map((a) => a.type);
      expect(last).toEqual(['endEnemyTurn', 'nextAgent']);
      expect(m.state.activeIndex).toBe(0);
      expect(m.state.enemyTurn).toBeNull();
    }
  });
});

describe('driveSteps', () => {
  it('sem sessão aberta, não há passo', () => {
    expect(driveSteps(fresh(), false, fixed)).toEqual([]);
  });

  it('abre e conduz o turno inimigo inteiro', () => {
    const m = fresh();
    expect(m.state.enemies.some(canAct)).toBe(true);
    const batches = driveSteps(m, true, fixed);
    expect(batches[0].actions).toEqual([{ type: 'startEnemyTurn' }]);
    expect(batches.at(-1)!.actions.map((a) => a.type)).toEqual(['endEnemyTurn', 'nextAgent']);
  });
});

describe('commitActions', () => {
  it('para na primeira ação que não vale', () => {
    const m = fresh();
    const applied = commitActions(
      m,
      [
        { type: 'roll', dice: [1, 1] },
        { type: 'spot', enemy: 'ninguem', agent: 'helena', at: { col: 0, row: 0 } },
        { type: 'ungroup' },
      ],
      true,
    );
    expect(applied).toHaveLength(1);
    expect(m.rolled).toBe(true);
  });
});
