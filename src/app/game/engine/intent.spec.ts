import { describe, expect, it } from 'vitest';
import { Door, DoorSpec, spawnDoors } from '../door';
import { EnemySpawn, spawnEnemy } from '../enemies';
import { HexCoord, hexKey, rectArea } from '../hex';
import { findMap } from '../maps';
import { KEY_PANEL_ID } from '../plane';
import { MapMachine, machineBurnables, machineHexes } from '../machine';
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
  intentWaitProblem,
  resolveEnemyStep,
  resolveIntent,
  validateAction,
  waitingAgent,
  waitingFor,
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
  machines: [],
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

/**
 * Conduz os passos do motor como o servidor: `resolveEnemyStep` em laço (com `startEnemyTurn`
 * quando pedem o turno inimigo), até ele parar. Devolve os tipos de cada leva, o estado e a espera.
 */
function drive(start: GameState, w: MatchWorld, rng: () => number, startTurn = false) {
  let state = start;
  const steps: string[][] = [];
  let open = startTurn;
  for (let i = 0; i < 100; i++) {
    if (open) {
      state = apply(state, [{ type: 'startEnemyTurn' }]);
      steps.push(['startEnemyTurn']);
      open = false;
    }
    const step = resolveEnemyStep(state, w, rng);
    if (!step) break;
    const r = ok(step);
    state = apply(state, r.actions);
    steps.push(r.actions.map((a) => a.type));
    open = r.enemyTurn;
  }
  return { state, steps, wait: waitingFor(state) };
}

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

  it('sem espera do motor, as intenções de perseguição não valem', () => {
    const s = scene();
    for (const intent of [
      { type: 'pickChaser', agent: 'helena' },
      { type: 'pickTarget', enemy: null },
      { type: 'chaseResult', result: 'agarrou', agentAt: 0, enemyAt: 1 },
    ] as GameIntent[]) {
      expect(intentWaitProblem(s, intent)).toBe('ninguém está esperando resposta da perseguição');
      expect(resolveIntent(s, world(), intent, always(1))).toEqual({
        error: 'ninguém está esperando resposta da perseguição',
      });
      // a resposta não depende da vez (nem da rolagem)
      expect(intentTurnProblem(intent, false)).toBeNull();
    }
    expect(waitingAgent(s)).toBeNull();
    expect(intentWaitProblem(s, { type: 'endTurn' })).toBeNull();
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

  it('abordar sem Modo Corrida: rende os de perto, a voz de prisão faz quem corre fugir e a vez passa', () => {
    const s = scene([guard('perto', { col: 4, row: 8 }), guard('longe', { col: 4, row: 10 })]);
    const r = ok(resolveIntent(s, world(), { type: 'approach' }, always(20)));
    // a abordagem só abre a voz de prisão; os passos dela vêm do motor, uma leva por passo
    expect(r).toMatchObject({ enemyTurn: false });
    expect(r.actions.map((a) => a.type)).toEqual(['approach']);
    const opened = apply(s, r.actions);
    expect(findEnemy(opened, 'perto')!.status).toBe('surrendered');
    expect(opened.arrest?.queue).toEqual(['longe']);
    // enquanto a voz de prisão roda, as outras intenções esperam
    expect(resolveIntent(opened, world(), { type: 'endTurn' }, always(1))).toEqual({
      error: 'a voz de prisão ainda não acabou',
    });
    const run = drive(opened, world(), always(20));
    expect(run.steps).toEqual([['enemyRan'], ['enemyFlee'], ['endArrest', 'nextAgent']]);
    expect(run.wait).toBeNull();
    const after = run.state;
    expect(after.arrest).toBeNull();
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

describe('intenções: perseguição (voz de prisão e turno inimigo)', () => {
  const runway = () => world({ chase: true });
  const fleeing = () =>
    scene([guard('perto', { col: 4, row: 8 }), guard('longe', { col: 4, row: 10 })]);

  /** A abordagem com Modo Corrida, até o "Perseguir?" da voz de prisão. */
  const offered = () => {
    const s = fleeing();
    const r = ok(resolveIntent(s, runway(), { type: 'approach' }, always(20)));
    expect(r.actions.map((a) => a.type)).toEqual(['approach']);
    return drive(apply(s, r.actions), runway(), always(20));
  };

  it('abordar com Modo Corrida: a voz de prisão oferece a perseguição a quem abordou e espera', () => {
    const run = offered();
    expect(run.steps).toEqual([['enemyRan'], ['chaseOffer']]);
    expect(run.wait).toBe('oferta');
    const s = run.state;
    expect(s.chase).toMatchObject({ enemy: 'longe', cause: 'prisao', stage: 'oferta' });
    expect(waitingAgent(s)).toBe('helena');
    expect(intentAgent(s, { type: 'pickChaser', agent: null })).toBe('helena');
    // só a resposta esperada vale
    expect(intentWaitProblem(s, { type: 'endTurn' })).toBe('esperando o "Perseguir?" de helena');
    expect(resolveIntent(s, runway(), { type: 'pickTarget', enemy: null }, always(1))).toEqual({
      error: 'esperando o "Perseguir?" de helena',
    });
    expect(resolveIntent(s, runway(), { type: 'pickChaser', agent: 'iara' }, always(1))).toEqual({
      error: 'iara não pode ir',
    });
  });

  it('perseguir: quem vai rola a iniciativa (passo do motor), corre e manda o resultado', () => {
    const offer = offered().state;
    const go = ok(
      resolveIntent(offer, runway(), { type: 'pickChaser', agent: 'helena' }, always(1)),
    );
    expect(go.actions).toEqual([{ type: 'pickChaser', agent: 'helena' }]);
    const run = drive(apply(offer, go.actions), runway(), always(20));
    expect(run.steps).toEqual([['chaseInitiative']]);
    expect(run.wait).toBe('corrida');
    const s = run.state;
    expect(waitingAgent(s)).toBe('helena');
    expect(intentAgent(s, { type: 'chaseResult', result: 'agarrou', agentAt: 0, enemyAt: 1 })).toBe(
      'helena',
    );
    const chase = s.chase!;
    const n = chase.path.length;
    const last = chase.track.length - 1;
    // o motor confere o resultado: posições na pista, quem fugiu chega ao fim dela
    expect(n).toBeLessThan(last);
    expect(
      resolveIntent(
        s,
        runway(),
        { type: 'chaseResult', result: 'fugiu', agentAt: 0, enemyAt: n },
        always(1),
      ),
    ).toEqual({ error: 'quem fugiu chega ao fim da pista' });
    expect(
      resolveIntent(
        s,
        runway(),
        { type: 'chaseResult', result: 'agarrou', agentAt: 3, enemyAt: 2 },
        always(1),
      ),
    ).toEqual({ error: 'posições fora da pista' });
    const caught = ok(
      resolveIntent(
        s,
        runway(),
        { type: 'chaseResult', result: 'agarrou', agentAt: n - 1, enemyAt: n },
        always(1),
      ),
    );
    expect(caught.actions.map((a) => a.type)).toEqual(['chaseResult']);
    const end = drive(apply(s, caught.actions), runway(), always(20));
    // acabou a fila: a voz de prisão fecha e a vez de quem abordou acaba
    expect(end.steps).toEqual([['endArrest', 'nextAgent']]);
    expect(end.wait).toBeNull();
    expect(findEnemy(end.state, 'longe')).toMatchObject({ status: 'surrendered', shaken: true });
    expect(end.state.positions['helena']).toEqual(chase.track[n - 1]);
    expect(end.state.activeIndex).toBe(1);
  });

  it('deixar ir: ele foge como nos mapas sem Modo Corrida e a vez passa', () => {
    const offer = offered().state;
    const let_ = ok(resolveIntent(offer, runway(), { type: 'pickChaser', agent: null }, always(1)));
    const run = drive(apply(offer, let_.actions), runway(), always(20));
    expect(run.steps).toEqual([['enemyFlee'], ['endArrest', 'nextAgent']]);
    expect(run.state.chase).toBeNull();
    expect(run.state.activeIndex).toBe(1);
  });

  it('turno inimigo: a escolha de alvo e a corrida esperam quem joga com o agente, fora da vez', () => {
    const alert = (e: GameState['enemies'][number]) => ({ ...e, status: 'alert' as const });
    const s0 = scene([guard('a', { col: 9, row: 9 }), guard('b', { col: 7, row: 11 })]);
    const s = { ...s0, activeIndex: 1, enemies: s0.enemies.map(alert) };
    const w = world({ chase: true, structures: [] });
    const end = ok(resolveIntent(s, w, { type: 'endTurn' }, always(1)));
    expect(end.enemyTurn).toBe(true);
    let run = drive(apply(s, end.actions), w, always(20), true);
    expect(run.steps).toEqual([['startEnemyTurn'], ['chaseTargets']]);
    expect(run.wait).toBe('alvo');
    const target = run.state.enemyTurn!.target!;
    expect(waitingAgent(run.state)).toBe(target.agent);
    expect(intentAgent(run.state, { type: 'pickTarget', enemy: null })).toBe(target.agent);
    expect(
      resolveIntent(run.state, w, { type: 'pickTarget', enemy: 'ninguem' }, always(1)),
    ).toEqual({ error: 'alvo fora da escolha' });
    const pick = ok(
      resolveIntent(
        run.state,
        w,
        { type: 'pickTarget', enemy: target.options[0].enemy },
        always(1),
      ),
    );
    expect(pick.actions).toEqual([
      { type: 'pickTarget', agent: target.agent, enemy: target.options[0].enemy },
    ]);
    run = drive(apply(run.state, pick.actions), w, always(20));
    expect(run.steps).toEqual([['chaseInitiative']]);
    expect(waitingAgent(run.state)).toBe(target.agent);
    // responde cada espera até a vez voltar aos agentes
    const steps: string[][] = [];
    for (let i = 0; run.wait && i < 10; i++) {
      const c = run.state.chase!;
      const intent: GameIntent =
        run.wait === 'corrida'
          ? {
              type: 'chaseResult',
              result: 'agarrou',
              agentAt: c.path.length - 1,
              enemyAt: c.path.length,
            }
          : run.wait === 'oferta'
            ? { type: 'pickChaser', agent: null }
            : { type: 'pickTarget', enemy: null };
      expect(intentAgent(run.state, intent)).toBe(waitingAgent(run.state));
      const r = ok(resolveIntent(run.state, w, intent, always(1)));
      run = drive(apply(run.state, r.actions), w, always(20));
      steps.push(...run.steps);
    }
    expect(run.wait).toBeNull();
    expect(steps.at(-1)).toEqual(['endEnemyTurn', 'nextAgent']);
    expect(run.state.enemyTurn).toBeNull();
    expect(run.state.activeIndex).toBe(0);
    expect(findEnemy(run.state, target.options[0].enemy)!.status).toBe('surrendered');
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

  it('retroescavadeira: sobe na cabine sem gastar movimento; cada ponto queima e passa a vez', () => {
    const retro: MapMachine = { id: 'retro', kind: 'retroescavadeira', col: 6, row: 8 };
    const hexes = machineHexes(retro);
    const w = world({
      machines: [retro],
      burnables: machineBurnables(retro),
      blocked: new Set([...WALL, ...hexes.map(hexKey)]),
    });
    const s = { ...scene(), positions: { helena: { col: 6, row: 9 }, davi: { col: 1, row: 1 } } };
    const enter = ok(resolveIntent(s, w, { type: 'enterMachine', machine: 'retro' }, always(1)));
    const inside = apply(s, enter.actions);
    expect(inside.movesLeft).toBe(s.movesLeft);
    const at = inside.positions['helena'];
    expect(hexes.some((h) => hexKey(h) === hexKey(at))).toBe(false);
    expect(hexes.some((h) => Math.abs(h.col - at.col) <= 1 && Math.abs(h.row - at.row) <= 1)).toBe(true);
    // a cabine queima de lá; o motor também (colado)
    expect(types(resolveIntent(inside, w, { type: 'burn', target: 'retro:cabine' }, always(1)))).toEqual(['burn', 'nextAgent']);
    const burned = { ...inside, burned: ['retro:cabine'] };
    expect(resolveIntent(burned, w, { type: 'enterMachine', machine: 'retro' }, always(1))).toEqual({ error: 'a cabine já queimou' });
    // longe da máquina, não sobe
    const far = { ...s, positions: { ...s.positions, helena: { col: 1, row: 10 } } };
    expect(resolveIntent(far, w, { type: 'enterMachine', machine: 'retro' }, always(1))).toEqual({ error: 'longe da máquina' });
    expect(resolveIntent(s, w, { type: 'enterMachine', machine: 'outra' }, always(1))).toEqual({ error: 'máquina desconhecida: outra' });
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
