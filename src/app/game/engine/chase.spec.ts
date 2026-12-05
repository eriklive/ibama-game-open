import { describe, expect, it } from 'vitest';
import { CHASE_RULES } from '../chase';
import { EnemySpawn, EnemyState, spawnEnemy } from '../enemies';
import { HexCoord, hexDistance, rectArea } from '../hex';
import { Stats, ZERO_STATS } from '../stats';
import {
  GameAction,
  GameState,
  World,
  applyAction,
  chaseRoute,
  chaseTrack,
  findEnemy,
  initialGameState,
  planEnemyStep,
  runningChase,
  underRoof,
  validateAction,
  waitingFor,
} from '.';

const AREA = rectArea(14, 14);
const world = (patch: Partial<World> = {}): World => ({
  area: AREA,
  blocked: new Set(),
  lowCover: new Set(),
  roomWalls: new Set(),
  structures: [],
  mapDoors: [],
  chase: true,
  ...patch,
});

const stats = (s: Partial<Stats> = {}) => ({ attributes: { ...ZERO_STATS, ...s } });

const game = (agents: Record<string, HexCoord>, ...spawns: EnemySpawn[]): GameState =>
  initialGameState({
    order: Object.keys(agents),
    positions: agents,
    enemies: spawns.map(spawnEnemy),
    loadouts: Object.fromEntries(Object.keys(agents).map((id) => [id, stats()])),
  });

/** Monta o estado com um inimigo já mexido (em alerta, por exemplo). */
const tweak = (state: GameState, id: string, patch: Partial<EnemyState>): GameState => ({
  ...state,
  enemies: state.enemies.map((e) => (e.id === id ? { ...e, ...patch } : e)),
});

const run = (state: GameState, ...actions: GameAction[]): GameState =>
  actions.reduce((s, a) => {
    expect(validateAction(s, a)).toBeNull();
    return applyAction(s, a);
  }, state);

/** Planeja e aplica o próximo passo do motor (e devolve a ação, para conferir). */
const step = (s: GameState, rng: () => number, w = world()): [GameState, GameAction] => {
  const act = planEnemyStep(s, w, rng);
  expect(act).not.toBeNull();
  return [run(s, act!), act!];
};

/** d20 → o `rng` que tira esse valor. */
const d20 = (v: number) => () => (v - 0.5) / CHASE_RULES.die;

const runner = (id: string, hex: HexCoord): EnemySpawn => ({ id, name: id, patrol: [hex] });

describe('motor: perseguição no turno inimigo', () => {
  const start = () =>
    run(
      tweak(game({ helena: { col: 7, row: 9 } }, runner('r', { col: 7, row: 7 })), 'r', {
        status: 'alert',
      }),
      { type: 'startEnemyTurn' },
    );

  it('oferta, iniciativa, corrida e agarrou: rendido, abalado e marcado na rodada', () => {
    let s = start();
    let act: GameAction;
    [s, act] = step(s, d20(15));
    expect(act).toMatchObject({ type: 'chaseOffer', enemy: 'r', cause: 'turno' });
    expect(waitingFor(s)).toBe('oferta');
    expect(planEnemyStep(s, world(), d20(15))).toBeNull();
    s = run(s, { type: 'pickChaser', agent: 'helena' });
    expect(s.enemyTurn!.chasers).toEqual(['helena']);
    [s, act] = step(s, d20(15));
    expect(act).toMatchObject({ type: 'chaseInitiative', agent: 'helena', roll: 15 });
    expect(waitingFor(s)).toBe('corrida');
    const { track, n } = chaseTrack(s.chase!);
    expect(track[0]).toEqual({ col: 7, row: 9 });
    expect(track[n]).toEqual({ col: 7, row: 7 });
    expect(s.chase!.escapes).toBe(true);
    // o reflexo da corrida manda onde cada um parou
    s = run(s, { type: 'chaseResult', result: 'agarrou', agentAt: n + 1, enemyAt: n + 2 });
    const r = findEnemy(s, 'r')!;
    expect(r).toMatchObject({ status: 'surrendered', shaken: true, hex: track[n + 2] });
    expect(s.positions['helena']).toEqual(track[n + 1]);
    expect(s.caughtThisRound).toEqual(['r']);
    expect(s.chase).toBeNull();
    expect(s.enemyTurn!.acted).toEqual(['r']);
    [s, act] = step(s, d20(15));
    expect(act).toEqual({ type: 'endEnemyTurn' });
    expect(s.enemyTurn).toBeNull();
    expect(planEnemyStep(s, world(), d20(15))).toBeNull();
  });

  it('fugiu no fim da rota que chega à borda: sai do mapa', () => {
    let s = run(start(), planEnemyStep(start(), world(), d20(15))!, {
      type: 'pickChaser',
      agent: 'helena',
    });
    [s] = step(s, d20(15));
    const last = s.chase!.track.length - 1;
    expect(
      validateAction(s, { type: 'chaseResult', result: 'fugiu', agentAt: 0, enemyAt: last - 1 }),
    ).toMatch(/fim/);
    s = run(s, { type: 'chaseResult', result: 'fugiu', agentAt: 1, enemyAt: last });
    expect(findEnemy(s, 'r')!.status).toBe('fled');
  });

  it('hesitou: ele foge como sempre', () => {
    let s = run(start(), planEnemyStep(start(), world(), d20(1))!, {
      type: 'pickChaser',
      agent: 'helena',
    });
    let act: GameAction;
    [s, act] = step(s, d20(1));
    expect(act).toEqual({ type: 'chaseInitiative', agent: 'helena', roll: 1 });
    expect(s.chase!.stage).toBe('solto');
    [s, act] = step(s, d20(1));
    expect(act.type).toBe('enemyFlee');
    expect(s.chase).toBeNull();
    expect(s.enemyTurn!.acted).toEqual(['r']);
  });

  it('deixar fugir: ele foge, e quem não foi pode ir atrás do próximo', () => {
    let s = run(start(), planEnemyStep(start(), world(), d20(15))!, {
      type: 'pickChaser',
      agent: null,
    });
    expect(s.enemyTurn!.chasers).toEqual([]);
    const [, act] = step(s, d20(15));
    expect(act.type).toBe('enemyFlee');
  });

  it('sem Modo Corrida no mapa, ou debaixo de um telhado que ninguém vê, ninguém vai atrás', () => {
    expect(planEnemyStep(start(), world({ chase: false }), d20(15))!.type).toBe('enemyFlee');
    const roofed = world({ structures: [{ cols: [5, 9], rows: [5, 8] }] });
    // a Helena está fora e longe das portas: o telhado esconde o suspeito
    const s = run(
      tweak(game({ helena: { col: 7, row: 11 } }, runner('r', { col: 7, row: 6 })), 'r', {
        status: 'alert',
      }),
      { type: 'startEnemyTurn' },
    );
    expect(underRoof(s, roofed, { col: 7, row: 6 })).toBe(true);
    expect(planEnemyStep(s, roofed, d20(15))!.type).toBe('enemyFlee');
    // com uma porta aberta perto dela, o telhado some
    const door = world({ ...roofed, mapDoors: [{ col: 7, row: 8 }] });
    expect(underRoof(s, door, { col: 7, row: 6 })).toBe(true);
    expect(
      underRoof({ ...s, positions: { helena: { col: 7, row: 10 } } }, door, { col: 7, row: 6 }),
    ).toBe(false);
  });

  it('o parado sem celular não age; quem patrulha anda; a ordem é a do estado', () => {
    const walker: EnemySpawn = {
      id: 'w',
      name: 'w',
      patrol: [
        { col: 1, row: 1 },
        { col: 1, row: 8 },
      ],
    };
    let s = run(game({ helena: { col: 12, row: 12 } }, runner('p', { col: 4, row: 4 }), walker), {
      type: 'startEnemyTurn',
    });
    let act: GameAction;
    [s, act] = step(s, () => 0);
    expect(act).toMatchObject({ type: 'enemyPatrol', enemy: 'w' });
    [s, act] = step(s, () => 0);
    expect(act).toEqual({ type: 'endEnemyTurn' });
  });

  it('quem já correu na rodada (na abordagem) não age de novo', () => {
    const s = run(start(), { type: 'enemyRan', enemy: 'r' });
    expect(planEnemyStep(s, world(), d20(15))).toEqual({ type: 'endEnemyTurn' });
  });
});

describe('motor: escolha de alvo', () => {
  const start = () => {
    const base = game(
      { helena: { col: 7, row: 9 } },
      runner('a', { col: 5, row: 8 }),
      runner('b', { col: 9, row: 8 }),
    );
    return run(tweak(tweak(base, 'a', { status: 'alert' }), 'b', { status: 'alert' }), {
      type: 'startEnemyTurn',
    });
  };

  it('no raio de dois: escolhe um; o outro segue a fila sem ele', () => {
    let s = start();
    let act: GameAction;
    [s, act] = step(s, d20(15));
    expect(act).toMatchObject({ type: 'chaseTargets', agent: 'helena' });
    expect(waitingFor(s)).toBe('alvo');
    s = run(s, { type: 'pickTarget', agent: 'helena', enemy: 'b' });
    expect(s.chase).toMatchObject({ enemy: 'b', cause: 'alvo', stage: 'iniciativa' });
    [s] = step(s, d20(15));
    const { n } = chaseTrack(s.chase!);
    s = run(s, { type: 'chaseResult', result: 'agarrou', agentAt: n, enemyAt: n + 1 });
    // a escolha continua aberta até o primeiro inimigo agir, mas a Helena já foi
    expect(s.enemyTurn).toMatchObject({ targeting: true, acted: ['b'], chasers: ['helena'] });
    [s, act] = step(s, d20(15));
    expect(act).toMatchObject({ type: 'enemyFlee', enemy: 'a' });
    expect(s.enemyTurn!.targeting).toBe(false);
  });

  it('deixar os dois: ele não vai atrás de ninguém nesta vez', () => {
    let s = run(start(), planEnemyStep(start(), world(), d20(15))!, {
      type: 'pickTarget',
      agent: 'helena',
      enemy: null,
    });
    expect(s.chase).toBeNull();
    let act: GameAction;
    [s, act] = step(s, d20(15));
    expect(act).toMatchObject({ type: 'enemyFlee', enemy: 'a' });
    [s, act] = step(s, d20(15));
    expect(act).toMatchObject({ type: 'enemyFlee', enemy: 'b' });
  });

  it('hesitou na escolha: o suspeito segue a fila normal do turno', () => {
    let s = run(start(), planEnemyStep(start(), world(), d20(1))!, {
      type: 'pickTarget',
      agent: 'helena',
      enemy: 'a',
    });
    [s] = step(s, d20(1));
    expect(s.chase).toBeNull();
    expect(s.enemyTurn!.acted).toEqual([]);
    const [, act] = step(s, d20(1));
    expect(act).toMatchObject({ type: 'enemyFlee', enemy: 'a' });
  });
});

describe('motor: voz de prisão', () => {
  const start = () => {
    const base = {
      ...game(
        { helena: { col: 7, row: 10 }, davi: { col: 8, row: 10 } },
        runner('a', { col: 7, row: 8 }),
        runner('b', { col: 7, row: 5 }),
      ),
    };
    return run(base, {
      type: 'approach',
      agent: 'helena',
      surrender: [],
      flee: ['b', 'a'],
      rolls: [],
    });
  };

  it('a abordagem abre a fila: o mais perto de quem abordou primeiro', () => {
    const s = start();
    expect(s.arrest).toMatchObject({
      leader: 'helena',
      from: { col: 7, row: 10 },
      queue: ['a', 'b'],
    });
    expect(s.arrest!.range).toBeGreaterThan(0);
    // enquanto a voz de prisão não acaba, o resto da partida espera
    expect(validateAction(s, { type: 'nextAgent' })).toMatch(/voz de prisão/);
  });

  it('primeiro quem abordou; hesitou, vai o reforço; deixou fugir, ele foge', () => {
    let s = start();
    let act: GameAction;
    [s, act] = step(s, d20(1));
    expect(act).toEqual({ type: 'enemyRan', enemy: 'a' });
    [s, act] = step(s, d20(1));
    expect(act).toMatchObject({
      type: 'chaseOffer',
      cause: 'prisao',
      offers: [{ agent: 'helena' }],
      backup: true,
    });
    s = run(s, { type: 'pickChaser', agent: 'helena' });
    [s] = step(s, d20(1));
    expect(s.chase).toBeNull();
    expect(s.arrest!.tried).toEqual(['helena']);
    [s, act] = step(s, d20(1));
    expect(act).toMatchObject({ type: 'chaseOffer', offers: [{ agent: 'davi' }], backup: false });
    s = run(s, { type: 'pickChaser', agent: null });
    [s, act] = step(s, d20(1));
    expect(act).toMatchObject({ type: 'enemyFlee', enemy: 'a' });
    // o próximo começa com a fila inteira de novo
    expect(s.arrest).toMatchObject({ queue: ['b'], tried: [] });
    [s, act] = step(s, d20(1));
    expect(act).toEqual({ type: 'enemyRan', enemy: 'b' });
  });

  it('quem arrancou atrás de um não vai atrás do próximo; no fim, a voz de prisão fecha', () => {
    let s = start();
    [s] = step(s, d20(15)); // enemyRan
    [s] = step(s, d20(15)); // oferta
    s = run(s, { type: 'pickChaser', agent: 'helena' });
    [s] = step(s, d20(15)); // iniciativa
    const { n } = chaseTrack(s.chase!);
    s = run(s, { type: 'chaseResult', result: 'agarrou', agentAt: n, enemyAt: n + 1 });
    expect(s.arrest).toMatchObject({ queue: ['b'], ran: ['helena'], tried: ['helena'] });
    [s] = step(s, d20(15)); // enemyRan b
    let act: GameAction;
    [s, act] = step(s, d20(15));
    expect(act).toMatchObject({ type: 'chaseOffer', enemy: 'b', offers: [{ agent: 'davi' }] });
    s = run(s, { type: 'pickChaser', agent: null });
    [s] = step(s, d20(15)); // foge
    [s, act] = step(s, d20(15));
    expect(act).toEqual({ type: 'endArrest' });
    expect(s.arrest).toBeNull();
    expect(planEnemyStep(s, world(), d20(15))).toBeNull();
  });
});

describe('motor: regras da perseguição', () => {
  const corrida = () => {
    const s = run(
      tweak(game({ helena: { col: 7, row: 9 } }, runner('r', { col: 7, row: 7 })), 'r', {
        status: 'alert',
      }),
      { type: 'startEnemyTurn' },
    );
    const offered = run(s, planEnemyStep(s, world(), d20(15))!, {
      type: 'pickChaser',
      agent: 'helena',
    });
    return { offered, running: run(offered, planEnemyStep(offered, world(), d20(15))!) };
  };

  it('recusa d20 fora do dado, rota que não bate com o d20 e quem não foi escolhido', () => {
    const { offered } = corrida();
    expect(validateAction(offered, { type: 'chaseInitiative', agent: 'helena', roll: 21 })).toMatch(
      /d20/,
    );
    expect(validateAction(offered, { type: 'chaseInitiative', agent: 'helena', roll: 15 })).toMatch(
      /rota/,
    );
    expect(
      validateAction(offered, {
        type: 'chaseInitiative',
        agent: 'helena',
        roll: 2,
        route: { flee: [], escapes: false },
      }),
    ).toMatch(/hesitou/);
    expect(validateAction(offered, { type: 'chaseInitiative', agent: 'davi', roll: 15 })).toMatch(
      /vez/,
    );
    expect(validateAction(offered, { type: 'pickChaser', agent: 'helena' })).toMatch(/Perseguir/);
  });

  it('a iniciativa soma o atributo e os críticos mudam a velocidade da corrida', () => {
    const { offered } = corrida();
    const quick = { ...offered, loadouts: { helena: stats({ iniciativa: 3 }) } };
    // 5 + 3 = 8: arranca
    expect(planEnemyStep(quick, world(), d20(5))).toMatchObject({
      roll: 5,
      route: { escapes: true },
    });
    const crit = run(offered, planEnemyStep(offered, world(), d20(20))!);
    expect(crit.chase!.boost).toBe(CHASE_RULES.initiativeCritPercent);
  });

  it('o resultado da corrida tem de caber na pista', () => {
    const { running } = corrida();
    const last = running.chase!.track.length - 1;
    const bad = (agentAt: number, enemyAt: number) =>
      validateAction(running, { type: 'chaseResult', result: 'agarrou', agentAt, enemyAt });
    expect(bad(2, 2)).toMatch(/pista/);
    expect(bad(-1, 2)).toMatch(/pista/);
    expect(bad(0, last + 1)).toMatch(/pista/);
    expect(bad(0.5, 2)).toMatch(/pista/);
    expect(bad(0, 1)).toBeNull();
  });

  it('durante a perseguição, só valem as ações dela', () => {
    const { running } = corrida();
    expect(validateAction(running, { type: 'nextAgent' })).toMatch(/perseguição/);
    expect(validateAction(running, { type: 'endEnemyTurn' })).toMatch(/perseguição/);
    expect(validateAction(running, { type: 'startEnemyTurn' })).toMatch(/turno inimigo/);
  });

  it('a perseguição já correndo (casos de teste) começa na corrida', () => {
    const s = tweak(game({ helena: { col: 7, row: 9 } }, runner('r', { col: 7, row: 7 })), 'r', {
      status: 'alert',
    });
    const path = [
      { col: 7, row: 8 },
      { col: 7, row: 7 },
    ];
    const chase = runningChase(s, world(), 'r', 'helena', path)!;
    expect(chase).toMatchObject({ stage: 'corrida', cause: 'prisao', agent: 'helena', boost: 0 });
    expect(chaseTrack(chase).track.slice(0, 3)).toEqual([{ col: 7, row: 9 }, ...path]);
    const end = run(
      { ...s, chase },
      { type: 'chaseResult', result: 'agarrou', agentAt: 1, enemyAt: 2 },
    );
    expect(findEnemy(end, 'r')!.status).toBe('surrendered');
  });

  it('a rota vai até a borda e desvia dos outros agentes', () => {
    const { running } = corrida();
    const { flee } = chaseTrack(running.chase!);
    expect(flee.length).toBeGreaterThan(0);
    expect(AREA.isEdge(flee.at(-1)!)).toBe(true);
    // com o Davi no caminho, a rota passa longe dele
    const davi = { col: 7, row: 6 };
    const s = { ...running, positions: { ...running.positions, davi } };
    const route = chaseRoute(s, world(), 'r', 'helena');
    for (const h of route.flee) expect(hexDistance(h, davi)).toBeGreaterThan(0);
  });

  it('as sessões sobrevivem a JSON (quem assiste e o save veem o mesmo)', () => {
    const { offered, running } = corrida();
    for (const s of [offered, running]) expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});
