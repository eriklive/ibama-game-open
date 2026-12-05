import { describe, expect, it } from 'vitest';
import { Door, DoorSpec, spawnDoors } from '../door';
import { EnemySpawn, spawnEnemy } from '../enemies';
import { HexCoord, hexKey, rectArea } from '../hex';
import { findMap } from '../maps';
import { KEY_PANEL_ID } from '../plane';
import type { HiddenItem } from '../search';
import {
  GameAction,
  GameIntent,
  GameState,
  MatchWorld,
  applyAction,
  buildWorld,
  findEnemy,
  initialGameState,
  initialMatchState,
  intentAgent,
  intentTurnProblem,
  movePath,
  resolveIntent,
  validateAction,
} from '.';

const DOOR = { col: 4, row: 5 };
const DOOR_KEY = hexKey(DOOR);
/** Parede na fileira 5 com uma porta em (4,5); o cômodo é a parte de cima. */
const WALL = Array.from({ length: 12 }, (_, c) => hexKey({ col: c, row: 5 })).filter(
  (k) => k !== DOOR_KEY,
);

const ARMA: HiddenItem = {
  id: 'arma',
  name: 'arma',
  furniture: 'armário',
  title: 'Armário',
  at: 'no armário',
  clutter: 'Potes.',
  glimpse: 'Uma coronha.',
  spot: { col: 10, row: 10 },
  seized: 'Arma apreendida!',
  room: { cols: [9, 11], rows: [9, 11] },
};

const world = (extra: Partial<MatchWorld> = {}): MatchWorld => ({
  mapId: 'teste',
  area: rectArea(12, 12),
  blocked: new Set(WALL),
  lowCover: new Set(),
  roomWalls: new Set(WALL),
  structures: [{ cols: [0, 11], rows: [0, 11] }],
  mapDoors: [],
  chase: false,
  burnables: [{ id: 'pilha', name: 'a pilha', short: 'pilha', hexes: [{ col: 1, row: 10 }] }],
  hidden: [ARMA],
  keyPanel: null,
  objectives: [
    { id: 'queimar', text: 'Queimar a pilha', burn: 'pilha', primary: true, unlocksEnd: true },
  ],
  ...extra,
});

const guard = (id: string, hex: HexCoord, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({
  id,
  name: id,
  patrol: [hex],
  ...extra,
});

/** Helena e Davi embaixo da parede, separados (sem grupo); Helena na vez, com 6 de movimento. */
const scene = (enemies: EnemySpawn[] = [], door: DoorSpec = { state: 'encostada' }): GameState => ({
  ...initialGameState({
    order: ['helena', 'davi'],
    positions: { helena: { col: 4, row: 6 }, davi: { col: 7, row: 9 } },
    captain: 'helena',
    doors: Object.fromEntries(spawnDoors([DOOR], { [DOOR_KEY]: door })) as Record<string, Door>,
    enemies: enemies.map(spawnEnemy),
  }),
  group: [],
  groupLine: [],
  movesLeft: 6,
});

/** Sorteio fixo: sempre `face` num d20 (e o equivalente nos outros dados). */
const always = (face: number) => () => (face - 1) / 20;

const ok = (r: ReturnType<typeof resolveIntent>) => {
  if ('error' in r) throw new Error(r.error);
  return r;
};

const types = (r: ReturnType<typeof resolveIntent>) => ok(r).actions.map((a) => a.type);

const apply = (state: GameState, actions: readonly GameAction[]): GameState =>
  actions.reduce((s, a) => {
    expect(validateAction(s, a)).toBeNull();
    return applyAction(s, a);
  }, state);

describe('intenções: dono e fase da vez', () => {
  it('toda intenção exige o agente da vez', () => {
    const s = scene();
    expect(intentAgent(s, { type: 'roll' })).toBe('helena');
    expect(intentAgent({ ...s, activeIndex: 1 }, { type: 'endTurn' })).toBe('davi');
  });

  it('a vez começa pela rolagem, uma só', () => {
    expect(intentTurnProblem({ type: 'endTurn' }, false)).toBe('role o movimento primeiro');
    expect(intentTurnProblem({ type: 'roll' }, false)).toBeNull();
    expect(intentTurnProblem({ type: 'roll' }, true)).toBe('já rolou nesta vez');
    expect(intentTurnProblem({ type: 'move', to: { col: 1, row: 1 } }, true)).toBeNull();
  });

  it('com a operação encerrada ou uma conversa aberta, quase nada vale', () => {
    const s = scene();
    expect(resolveIntent({ ...s, over: true }, world(), { type: 'roll' }, always(1))).toEqual({
      error: 'a operação já foi encerrada',
    });
    const talking = { ...s, talk: { enemy: 'x', asked: 0, reveal: null } };
    expect(resolveIntent(talking, world(), { type: 'endTurn' }, always(1))).toEqual({
      error: 'encerre a conversa primeiro',
    });
  });

  it('a perseguição ainda não roda no motor (ponto de extensão)', () => {
    expect(resolveIntent(scene(), world(), { type: 'chase' }, always(1))).toEqual({
      error: 'a perseguição ainda não roda no motor',
    });
  });
});

describe('intenções: rolar, andar, agrupar', () => {
  it('rolar sorteia 2d4 no servidor; o motor soma o resto', () => {
    const r = ok(resolveIntent(scene(), world(), { type: 'roll' }, always(20)));
    expect(r.actions).toEqual([{ type: 'roll', dice: [4, 4] }]);
    expect(r.enemyTurn).toBe(false);
  });

  it('agrupado, quem vai jogar passa para a frente da fila antes de rolar', () => {
    const map = findMap('teste-12x12')!;
    const s0 = initialMatchState(map, {}, 'helena');
    const s = { ...s0, activeIndex: 1 };
    expect(types(resolveIntent(s, buildWorld(map), { type: 'roll' }, always(1)))).toEqual([
      'reline',
      'roll',
    ]);
  });

  it('andar: o motor acha o caminho até o destino e recusa o que está fora do alcance ou ocupado', () => {
    const s = scene();
    const r = ok(resolveIntent(s, world(), { type: 'move', to: { col: 4, row: 8 } }, always(1)));
    expect(r.actions).toEqual([
      {
        type: 'move',
        paths: {
          helena: [
            { col: 4, row: 7 },
            { col: 4, row: 8 },
          ],
        },
        cost: 2,
      },
    ]);
    expect(resolveIntent(s, world(), { type: 'move', to: { col: 11, row: 0 } }, always(1))).toEqual(
      {
        error: 'destino fora do alcance',
      },
    );
    expect(resolveIntent(s, world(), { type: 'move', to: { col: 7, row: 9 } }, always(1))).toEqual({
      error: 'destino fora do alcance',
    });
    // atrás da parede (a porta está fechada) não dá
    expect(movePath(s, world(), { col: 4, row: 4 })).toBeNull();
  });

  it('andar para dentro do cone de um vigia: o avistamento vem antes do movimento', () => {
    // vigia em (4,11) olhando para cima: enxerga até 3 hexágonos à frente
    const s0 = scene([guard('vigia', { col: 4, row: 11 }, { facing: { col: 4, row: 0 } })]);
    const s = { ...s0, positions: { ...s0.positions, davi: { col: 11, row: 0 } } };
    expect(
      ok(resolveIntent(s, world(), { type: 'move', to: { col: 4, row: 7 } }, always(1))).actions,
    ).toHaveLength(1);
    const r = ok(resolveIntent(s, world(), { type: 'move', to: { col: 4, row: 9 } }, always(1)));
    expect(r.actions.map((a) => a.type)).toEqual(['spot', 'move']);
    const after = apply(s, r.actions);
    expect(findEnemy(after, 'vigia')!.status).toBe('alert');
    expect(after.spottedAgents).toEqual(['helena']);
  });

  it('entrar no cômodo de um esconderijo rola a percepção depois de andar', () => {
    const s = { ...scene(), positions: { helena: { col: 8, row: 8 }, davi: { col: 1, row: 1 } } };
    const r = ok(resolveIntent(s, world(), { type: 'move', to: { col: 9, row: 9 } }, always(20)));
    expect(r.actions.map((a) => a.type)).toEqual(['move', 'notice']);
    expect(r.actions[1]).toEqual({ type: 'notice', agent: 'helena', spot: 'arma', roll: 20 });
    expect(apply(s, r.actions).noticed).toEqual(['arma']);
  });

  it('agrupar num ponto de encontro e desagrupar', () => {
    const s = { ...scene(), positions: { helena: { col: 4, row: 8 }, davi: { col: 6, row: 8 } } };
    const r = ok(resolveIntent(s, world(), { type: 'rally', at: { col: 5, row: 8 } }, always(1)));
    expect(r.actions.map((a) => a.type)).toEqual(['rally']);
    const grouped = apply(s, r.actions);
    expect(grouped.group).toEqual(['helena', 'davi']);
    expect(resolveIntent(s, world(), { type: 'rally', at: { col: 0, row: 0 } }, always(1))).toEqual(
      {
        error: 'ponto de encontro inválido',
      },
    );
    expect(types(resolveIntent(grouped, world(), { type: 'ungroup' }, always(1)))).toEqual([
      'ungroup',
    ]);
    expect(resolveIntent(s, world(), { type: 'ungroup' }, always(1))).toEqual({
      error: 'a equipe não está agrupada',
    });
  });
});

describe('intenções: portas, abordagem, conversa', () => {
  it('abrir a porta encostada', () => {
    const r = ok(
      resolveIntent(scene(), world(), { type: 'door', door: DOOR_KEY, action: 'abrir' }, always(1)),
    );
    expect(r.actions).toEqual([
      { type: 'door', agent: 'helena', door: DOOR_KEY, action: 'abrir', roll: 1 },
    ]);
  });

  it('o chute que abre a porta traz a reação do cômodo; depois, quem passou a enxergar avista', () => {
    const s = scene(
      [
        guard('perto', { col: 4, row: 3 }),
        guard('vigia', { col: 6, row: 2 }, { facing: { col: 4, row: 6 } }),
      ],
      {
        state: 'trancada',
      },
    );
    const r = ok(
      resolveIntent(s, world(), { type: 'door', door: DOOR_KEY, action: 'arrombar' }, always(20)),
    );
    expect(r.actions.map((a) => a.type)).toEqual(['door', 'breakIn']);
    const after = apply(s, r.actions);
    expect(after.doors[DOOR_KEY].broken).toBe(true);
  });

  it('recusa porta desconhecida e porta longe', () => {
    expect(
      resolveIntent(scene(), world(), { type: 'door', door: '0,0', action: 'abrir' }, always(1)),
    ).toEqual({
      error: 'porta desconhecida: 0,0',
    });
    const far = { ...scene(), positions: { helena: { col: 1, row: 9 }, davi: { col: 7, row: 9 } } };
    expect(
      resolveIntent(far, world(), { type: 'door', door: DOOR_KEY, action: 'abrir' }, always(1)),
    ).toEqual({
      error: 'longe da porta',
    });
  });

  it('abordar: rende os de perto, quem corre foge na hora (sem perseguição) e a vez passa', () => {
    const s = scene([guard('perto', { col: 4, row: 8 }), guard('longe', { col: 4, row: 10 })]);
    const r = ok(resolveIntent(s, world(), { type: 'approach' }, always(20)));
    expect(r.actions.map((a) => a.type)).toEqual([
      'approach',
      'enemyRan',
      'enemyFlee',
      'nextAgent',
    ]);
    const after = apply(s, r.actions);
    expect(findEnemy(after, 'perto')!.status).toBe('surrendered');
    expect(after.ranThisRound).toEqual(['longe']);
    expect(after.activeIndex).toBe(1);
    expect(resolveIntent(scene(), world(), { type: 'approach' }, always(1))).toEqual({
      error: 'ninguém ao alcance da abordagem',
    });
  });

  it('conversar com um rendido: abrir, perguntar e encerrar', () => {
    const s0 = scene([guard('jo', { col: 4, row: 7 }, { npc: 'caseiro', name: 'Caseiro Jô' })]);
    const s = { ...s0, enemies: s0.enemies.map((e) => ({ ...e, status: 'surrendered' as const })) };
    const open = ok(resolveIntent(s, world(), { type: 'startTalk', enemy: 'jo' }, always(1)));
    const s1 = apply(s, open.actions);
    expect(s1.talk?.enemy).toBe('jo');
    const ask = ok(resolveIntent(s1, world(), { type: 'ask', key: '0' }, always(20)));
    expect(ask.actions[0]).toMatchObject({ type: 'ask', enemy: 'jo', key: '0', roll: 20 });
    const s2 = apply(s1, ask.actions);
    expect(s2.fieldNotes).toHaveLength(1);
    expect(resolveIntent(s2, world(), { type: 'ask', key: '0' }, always(20))).toMatchObject({
      error: expect.stringMatching(/já feita/),
    });
    const s3 = apply(s2, ok(resolveIntent(s2, world(), { type: 'endTalk' }, always(1))).actions);
    expect(s3.talk).toBeNull();
  });
});

describe('intenções: achados, avião, queima, fim', () => {
  it('pegar um achado: só depois de alguém reparar e colado no móvel', () => {
    const near = {
      ...scene(),
      positions: { helena: { col: 10, row: 9 }, davi: { col: 1, row: 1 } },
    };
    expect(resolveIntent(near, world(), { type: 'take', item: 'arma' }, always(1))).toEqual({
      error: 'ninguém reparou nisso ainda',
    });
    const seen = { ...near, noticed: ['arma'] };
    expect(types(resolveIntent(seen, world(), { type: 'take', item: 'arma' }, always(1)))).toEqual([
      'take',
    ]);
    const far = { ...seen, positions: { helena: { col: 1, row: 9 }, davi: { col: 1, row: 1 } } };
    expect(resolveIntent(far, world(), { type: 'take', item: 'arma' }, always(1))).toEqual({
      error: 'longe do esconderijo',
    });
    expect(resolveIntent(seen, world(), { type: 'take', item: 'nada' }, always(1))).toEqual({
      error: 'item desconhecido: nada',
    });
  });

  it('quadro de chaves: pegar ou deixar, só percebido e colado nele', () => {
    const w = world({
      keyPanel: { spot: { col: 10, row: 10 }, room: { cols: [9, 11], rows: [9, 11] } },
    });
    const s = { ...scene(), positions: { helena: { col: 10, row: 9 }, davi: { col: 1, row: 1 } } };
    expect(resolveIntent(s, w, { type: 'take', item: KEY_PANEL_ID }, always(1))).toEqual({
      error: 'longe do quadro de chaves',
    });
    const seen = { ...s, noticed: [KEY_PANEL_ID] };
    expect(types(resolveIntent(seen, w, { type: 'leaveKey' }, always(1)))).toEqual(['leaveKey']);
    const took = apply(
      seen,
      ok(resolveIntent(seen, w, { type: 'take', item: KEY_PANEL_ID }, always(1))).actions,
    );
    expect(took.hasKey).toBe(true);
  });

  it('avião: sem a chave, inspecionar anota que está trancado e não deixa entrar', () => {
    const map = findMap('aeroporto')!;
    const w = buildWorld(map);
    const plane = w.burnables.find((b) => b.inspect)!;
    const s0 = initialMatchState(map, {}, 'helena');
    // a Helena colada no avião, num hexágono livre
    const blocked = new Set([...w.blocked, ...w.lowCover]);
    const spot = plane.hexes
      .flatMap((h) =>
        [-1, 1].flatMap((d) => [
          { col: h.col + d, row: h.row },
          { col: h.col, row: h.row + d },
        ]),
      )
      .find((h) => !blocked.has(hexKey(h)) && !plane.hexes.some((p) => hexKey(p) === hexKey(h)))!;
    const s = { ...s0, positions: { ...s0.positions, helena: spot }, movesLeft: 4 };
    const inspect = ok(resolveIntent(s, w, { type: 'inspectPlane' }, always(1)));
    expect(inspect.actions).toEqual([{ type: 'noteClue', clue: 'aviao-trancado' }]);
    expect(
      ok(resolveIntent(apply(s, inspect.actions), w, { type: 'inspectPlane' }, always(1))).actions,
    ).toEqual([]);
    expect(resolveIntent(s, w, { type: 'enterPlane' }, always(1))).toEqual({
      error: 'o avião está trancado',
    });
    // com a chave: vai até a porta (sem gastar movimento) e rola a percepção da cabine
    const withKey = { ...s, hasKey: true };
    const enter = ok(resolveIntent(withKey, w, { type: 'enterPlane' }, always(20)));
    expect(enter.actions.at(-1)).toEqual({
      type: 'notice',
      agent: 'helena',
      spot: 'cabine-aviao',
      roll: 20,
    });
    const inside = apply(withKey, enter.actions);
    expect(inside.movesLeft).toBe(4);
    expect(types(resolveIntent(inside, w, { type: 'take', item: 'gps-aviao' }, always(1)))).toEqual(
      ['take'],
    );
  });

  it('queimar colado no alvo: quem vigia perto vê, e a vez passa', () => {
    const s = {
      ...scene([guard('vigia', { col: 3, row: 10 })]),
      positions: { helena: { col: 2, row: 10 }, davi: { col: 7, row: 9 } },
    };
    const r = ok(resolveIntent(s, world(), { type: 'burn', target: 'pilha' }, always(1)));
    expect(r.actions.map((a) => a.type)).toEqual(['burn', 'nextAgent']);
    expect(r.actions[0]).toMatchObject({ witnesses: ['vigia'] });
    expect(
      resolveIntent(scene(), world(), { type: 'burn', target: 'pilha' }, always(1)),
    ).toMatchObject({
      error: expect.stringMatching(/longe/),
    });
    expect(resolveIntent(s, world(), { type: 'burn', target: 'lua' }, always(1))).toEqual({
      error: 'alvo desconhecido: lua',
    });
  });

  it('passar a vez: no último da ordem, com inimigo agindo, começa o turno inimigo', () => {
    const s = scene([guard('vigia', { col: 10, row: 1 })]);
    expect(types(resolveIntent(s, world(), { type: 'endTurn' }, always(1)))).toEqual(['nextAgent']);
    const last = ok(
      resolveIntent({ ...s, activeIndex: 1 }, world(), { type: 'endTurn' }, always(1)),
    );
    expect(last).toEqual({ actions: [], enemyTurn: true });
    // sem inimigo agindo, a vez só passa
    const calm = ok(
      resolveIntent({ ...scene(), activeIndex: 1 }, world(), { type: 'endTurn' }, always(1)),
    );
    expect(calm.actions.map((a) => a.type)).toEqual(['nextAgent']);
  });

  it('encerrar a operação: só com os objetivos que liberam o fim', () => {
    const s = scene();
    expect(resolveIntent(s, world(), { type: 'endOperation' }, always(1))).toEqual({
      error: 'os objetivos ainda não liberam o fim',
    });
    expect(
      types(
        resolveIntent({ ...s, burned: ['pilha'] }, world(), { type: 'endOperation' }, always(1)),
      ),
    ).toEqual(['endOperation']);
  });

  it('as ações resolvidas viajam em JSON e dão o mesmo estado', () => {
    const s = scene([guard('perto', { col: 4, row: 8 })]);
    const intents: GameIntent[] = [{ type: 'move', to: { col: 5, row: 7 } }, { type: 'approach' }];
    let a = s;
    let b = s;
    for (const intent of intents) {
      const r = ok(resolveIntent(a, world(), intent, always(10)));
      a = apply(a, r.actions);
      b = apply(b, JSON.parse(JSON.stringify(r.actions)));
    }
    expect(b).toEqual(a);
  });
});
