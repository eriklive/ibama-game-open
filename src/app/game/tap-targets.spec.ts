import { describe, expect, it } from 'vitest';
import type { Door } from './door';
import type { EnemyState } from './enemies';
import { hexKey, rectArea } from './hex';
import { INTERROGATION_RULES } from './interrogation';
import { findMap } from './maps';
import { MapMachine, machineBurnables, machinePointIds } from './machine';
import {
  DOOR_TARGET,
  KEY_TARGET,
  MACHINE_TARGET,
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

describe('máquinas (retroescavadeira)', () => {
  const retro: MapMachine = { id: 'retro', kind: 'retroescavadeira', col: 20, row: 20 };
  const withRetro = { ...map, machines: [retro], burnables: [...(map.burnables ?? []), ...machineBurnables(retro)] };

  it('um alvo só por máquina (a ficha dela traz os pontos); os pontos não se tocam soltos', () => {
    const ids = tapTargetList(ctx({ map: withRetro })).map((t) => t.id);
    expect(ids).toContain(MACHINE_TARGET + 'retro');
    expect(ids.some((id) => id.startsWith('retro:'))).toBe(false);
    expect(tapTargetOf('retro:motor', ctx({ map: withRetro }))).toBeNull();
    const t = tapTargetOf(MACHINE_TARGET + 'retro', ctx({ map: withRetro }))!;
    expect(t.what).toEqual({ kind: 'machine', machine: retro });
    expect(t.near({ col: 20, row: 21 })).toBe(true);
  });

  it('inutilizada (todos os pontos queimados), deixa de ser alvo', () => {
    const burned = new Set(machinePointIds(retro));
    expect(tapTargetOf(MACHINE_TARGET + 'retro', ctx({ map: withRetro, burned }))).toBeNull();
    expect(tapTargetList(ctx({ map: withRetro, burned })).map((t) => t.id)).not.toContain(MACHINE_TARGET + 'retro');
    // com um ponto ainda inteiro, continua
    burned.delete('retro:cabine');
    expect(tapTargetOf(MACHINE_TARGET + 'retro', ctx({ map: withRetro, burned }))).not.toBeNull();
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
