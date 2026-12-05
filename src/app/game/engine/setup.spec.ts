import { classBaseStats } from '../agent-class';
import { spawnDoors } from '../door';
import { spawnEnemy } from '../enemies';
import { hexKey } from '../hex';
import { CHARACTERS, blockedHexes, findMap, lowCoverHexes } from '../maps';
import { ZERO_STATS } from '../stats';
import {
  TEAM,
  buildWorld,
  initialMatchState,
  loadoutFromPoints,
  pointsProblem,
  setupMatch,
} from './setup';

describe('montagem da partida (setup)', () => {
  const map = findMap('aeroporto')!;

  it('monta o estado inicial como a tela: equipe na ordem, largadas, inimigos e portas do mapa', () => {
    const state = initialMatchState(map, {}, 'helena');
    expect(TEAM).toEqual(CHARACTERS.map((c) => c.id));
    expect(state.order).toEqual(TEAM);
    expect(state.activeIndex).toBe(0);
    expect(state.turn).toBe(1);
    TEAM.forEach((id, i) => expect(state.positions[id]).toEqual(map.starts[i]));
    expect(state.enemies).toEqual(map.enemies.map(spawnEnemy));
    expect(state.doors).toEqual(Object.fromEntries(spawnDoors(map.doors ?? [], map.doorStates)));
    expect(state.captain).toBe('helena');
    // a equipe chega agrupada
    expect(state.group).toEqual(TEAM);
    // é JSON puro: vai e volta pela rede igual
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  });

  it('a escalação soma a base da classe aos pontos da ficha', () => {
    const state = initialMatchState(map, { davi: { ...ZERO_STATS, vigor: 1 } }, 'helena');
    expect(state.loadouts['helena']).toEqual({ attributes: classBaseStats('capitao') });
    expect(state.loadouts['davi'].attributes.vigor).toBe(classBaseStats('agente').vigor + 1);
    expect(loadoutFromPoints('iara', undefined, null)).toEqual({
      attributes: classBaseStats('agente'),
    });
  });

  it('o mundo tem só o fixo do mapa, mais o que as intenções conferem', () => {
    const world = buildWorld(map);
    expect(world.mapId).toBe('aeroporto');
    expect(world.blocked).toEqual(blockedHexes(map));
    expect(world.lowCover).toEqual(lowCoverHexes(map));
    expect(world.roomWalls).toEqual(new Set(map.walls.map(hexKey)));
    expect(world.structures).toEqual((map.structures ?? []).map((s) => s.rect));
    expect(world.burnables.map((b) => b.id)).toEqual(['aviao', 'suprimentos']);
    expect(world.hidden.map((h) => h.id)).toEqual(['arma']);
    expect(world.keyPanel).toEqual(map.keyPanel);
    expect(world.objectives.length).toBeGreaterThan(0);
  });

  it('setupMatch confere mapa, Capitão e fichas', () => {
    const ok = setupMatch({
      mapId: 'aeroporto',
      captain: 'davi',
      points: { iara: { ...ZERO_STATS, intimidacao: 1 } },
    });
    expect('error' in ok).toBe(false);
    if (!('error' in ok)) {
      expect(ok.state.captain).toBe('davi');
      expect(ok.world.mapId).toBe('aeroporto');
    }
    expect(setupMatch({ mapId: 'lua' })).toEqual({ error: 'mapa desconhecido: lua' });
    expect(setupMatch({ mapId: 'aeroporto', captain: 'jo' })).toEqual({
      error: 'capitão desconhecido: jo',
    });
    expect(setupMatch({ mapId: 'aeroporto', points: { jo: ZERO_STATS } })).toEqual({
      error: 'agente desconhecido: jo',
    });
    expect(
      setupMatch({
        mapId: 'aeroporto',
        points: { davi: { ...ZERO_STATS, vigor: 1, intimidacao: 1 } },
      }),
    ).toEqual({
      error: 'davi: pontos demais na ficha',
    });
  });

  it('pointsProblem: só inteiros, nada negativo, sem atributo estranho nem acima do máximo', () => {
    expect(pointsProblem({ vigor: 1 })).toBeNull();
    expect(pointsProblem({ vigor: -1, intimidacao: 2 })).toBe('pontos inválidos em vigor');
    expect(pointsProblem({ vigor: 0.5 })).toBe('pontos inválidos em vigor');
    expect(pointsProblem({ voar: 1 })).toBe('atributo desconhecido: voar');
    expect(pointsProblem({ vigor: 1 }, { ...ZERO_STATS, vigor: 5 })).toBe('vigor passa do máximo');
    expect(pointsProblem(null)).toBe('ficha inválida');
  });
});
