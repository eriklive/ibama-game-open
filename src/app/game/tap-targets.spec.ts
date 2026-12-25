import { describe, expect, it } from 'vitest';
import type { Door } from './door';
import type { EnemyState } from './enemies';
import { hexKey, rectArea } from './hex';
import { INTERROGATION_RULES } from './interrogation';
import { findMap } from './maps';
import {
  DOOR_TARGET,
  KEY_TARGET,
  NPC_TARGET,
  TapContext,
  farRoute,
  nearestStop,
  tapTargetList,
  tapTargetOf,
} from './tap-targets';

const map = findMap('aeroporto')!;
const door = (state: Door['state']): Door => ({ hex: { col: 5, row: 5 }, state, lock: 12, broken: false });
const ctx = (over: Partial<TapContext> = {}): TapContext => ({
  map,
  doors: new Map([[hexKey({ col: 5, row: 5 }), door('trancada')]]),
  enemies: [],
  burned: new Set(),
  found: new Set(),
  panelNoticed: false,
  spots: [],
  ...over,
});

describe('tapTargetOf', () => {
  it('porta fechada: colado nela, sem movimento a sobrar', () => {
    const t = tapTargetOf(DOOR_TARGET + '5,5', ctx())!;
    expect(t.what).toEqual({ kind: 'door', key: '5,5' });
    expect(t.spare).toBe(0);
    expect(t.near({ col: 5, row: 6 })).toBe(true);
    expect(t.near({ col: 9, row: 9 })).toBe(false);
  });

  it('porta aberta, quadro não percebido, queimado: não é alvo', () => {
    expect(tapTargetOf(DOOR_TARGET + '5,5', ctx({ doors: new Map([['5,5', door('aberta')]]) }))).toBeNull();
    expect(tapTargetOf(KEY_TARGET, ctx())).toBeNull();
    expect(tapTargetOf(KEY_TARGET, ctx({ panelNoticed: true }))?.what).toEqual({ kind: 'keys' });
    const plane = map.burnables![0];
    expect(tapTargetOf(plane.id, ctx())?.what).toEqual({ kind: 'burn', target: plane });
    expect(tapTargetOf(plane.id, ctx({ burned: new Set([plane.id]) }))).toBeNull();
  });

  it('rendido com conversa: sobra o movimento da conversa', () => {
    const garimpeiro = { ...map.enemies.find((e) => e.id === 'garimpeiro')!, status: 'surrendered' } as unknown as EnemyState;
    const t = tapTargetOf(NPC_TARGET + 'garimpeiro', ctx({ enemies: [garimpeiro] }))!;
    expect(t.what.kind).toBe('npc');
    expect(t.spare).toBe(INTERROGATION_RULES.moveCost);
    expect(tapTargetOf(NPC_TARGET + 'garimpeiro', ctx({ enemies: [{ ...garimpeiro, status: 'patrol' }] }))).toBeNull();
  });
});

describe('tapTargetList', () => {
  it('os queimáveis inteiros e as portas fechadas', () => {
    const ids = tapTargetList(ctx()).map((t) => t.id);
    expect(ids).toContain(DOOR_TARGET + '5,5');
    expect(ids).toContain(map.burnables![0].id);
    expect(ids).not.toContain(KEY_TARGET);
  });
});

describe('nearestStop e farRoute', () => {
  const near = (h: { col: number; row: number }) => h.col === 3;
  it('o destino mais barato dentro do movimento', () => {
    const reach = new Map([
      ['3,1', { cost: 4 }],
      ['3,2', { cost: 2 }],
      ['1,1', { cost: 1 }],
    ]);
    expect(nearestStop(reach.keys(), reach, 5, near)).toEqual({ col: 3, row: 2 });
    expect(nearestStop(reach.keys(), reach, 1, near)).toBeNull();
  });

  it('sem limite de movimento, o caminho até ficar colado', () => {
    const route = farRoute({ col: 0, row: 0 }, near, new Set(), rectArea(6, 6), new Set())!;
    expect(route.hex.col).toBe(3);
    expect(route.path.length).toBe(3);
    expect(farRoute({ col: 0, row: 0 }, () => false, new Set(), rectArea(6, 6), new Set())).toBeNull();
  });
});

describe('alvo escondido (a máquina sob a folhagem)', () => {
  const hexes = [{ col: 5, row: 5 }, { col: 5, row: 6 }];
  const map = { burnables: [{ id: 'maq', name: 'a máquina', short: 'máquina', hexes, hiddenBy: 'folhas' }] } as unknown as TapContext['map'];

  it('só vira alvo de queima depois de achado', () => {
    expect(tapTargetOf('maq', ctx({ map }))).toBeNull();
    expect(tapTargetList(ctx({ map })).map((t) => t.id)).not.toContain('maq');
    expect(tapTargetOf('maq', ctx({ map, found: new Set(['folhas']) }))?.what.kind).toBe('burn');
  });
});
