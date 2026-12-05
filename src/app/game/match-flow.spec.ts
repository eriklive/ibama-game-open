import { describe, expect, it } from 'vitest';
import { GameAction, GameState, applyAction, buildWorld, initialMatchState, moveReach, movePath } from './engine';
import type { ChaseSession } from './engine/chase';
import { findMap } from './maps';
import { Batch, LocalDriver, MatchDriver } from './match-driver';
import type { GameIntent } from './engine/intent';
import { MatchFlow, MatchStage, offerKicker, watchedDoing } from './match-flow';

const map = findMap('aeroporto')!;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const settle = async () => {
  for (let i = 0; i < 20; i++) await tick();
};

/** Um palco de mentira: aplica cada ação no próprio estado e anota o que a tela faria. */
function fakeStage(start: GameState, overrides: Partial<MatchStage> = {}) {
  let state = start;
  const log: string[] = [];
  const hooks: { applied?: (a: GameAction) => void } = {};
  const note =
    (what: string, ret: unknown = undefined) =>
    (...args: unknown[]) => {
      log.push(what);
      return ret;
    };
  const stage: MatchStage = {
    epoch: () => 0,
    alive: () => true,
    state: () => state,
    dispatch: (a: GameAction) => {
      state = applyAction(state, a);
      hooks.applied?.(a);
      log.push(`dispatch:${a.type}`);
      return true;
    },
    canAct: () => true,
    say: (t) => log.push(`say:${t}`),
    watchTalk: (a) => log.push(`watchTalk:${a.enemy}`),
    doing: (t) => log.push(`doing:${t}`),
    showRoll: (a) => stage.dispatch(a),
    walk: async (b) => {
      log.push('walk');
      return true;
    },
    afterMove: note('afterMove'),
    door: async () => void log.push('door'),
    approach: async () => void log.push('approach'),
    burn: async () => void log.push('burn'),
    ask: async () => void log.push('ask'),
    endTalk: async () => void log.push('endTalk'),
    take: note('take'),
    ungrouped: note('ungrouped'),
    endOperation: note('endOperation'),
    chaseResult: async () => void log.push('chaseResult'),
    enemyTurnIntro: async (a) => (log.push('enemyTurnIntro'), stage.dispatch(a)),
    enemyStep: async (a) => (log.push(`enemyStep:${a.type}`), stage.dispatch(a)),
    reline: async (a) => (log.push('reline'), stage.dispatch(a)),
    ending: note('ending'),
    announceIfOver: (idle) => log.push(`announceIfOver:${idle}`),
    startTurn: note('startTurn'),
    chooseTarget: async () => null,
    offerChase: async () => (log.push('offerChase'), null),
    runChase: async () => (log.push('runChase'), true),
    watchChase: (agent, enemy) => log.push(`watchChase:${agent}:${enemy}`),
    rejected: (reason, mine) => log.push(`rejected:${mine}:${reason}`),
    snapshot: note('snapshot'),
    later: () => undefined,
    ...overrides,
  };
  return { stage, log, hooks, get state() { return state; } };
}

function solo() {
  const start = initialMatchState(map);
  const driver = new LocalDriver({ state: start, world: buildWorld(map), rolled: false }, () => 0.5);
  const s = fakeStage(start);
  const flow = new MatchFlow(driver, s.stage);
  s.hooks.applied = (a) => flow.applied(a);
  return { driver, flow, log: s.log, get state() { return s.state; } };
}

describe('MatchFlow', () => {
  it('a rolagem anima os dados e a leva vira estado; pedir duas vezes manda uma só', async () => {
    const t = solo();
    t.flow.requestRoll();
    t.flow.requestRoll();
    await settle();
    expect(t.log.filter((l) => l === 'dispatch:roll')).toHaveLength(1);
    expect(t.state.dice).toEqual(t.driver.state.dice);
  });

  it('o que a animação não aplicou entra no fim da leva', async () => {
    const t = solo();
    await t.flow.act({ type: 'roll' });
    const world = buildWorld(map);
    const to = [...moveReach(t.driver.state, world).values()].map((r) => r.coord).find((c) => movePath(t.driver.state, world, c))!;
    const ok = await t.flow.act({ type: 'move', to });
    expect(ok).toBe(true);
    // o palco falso só anota o `walk`: o `move` vira estado pelo fim da leva
    expect(t.log).toContain('walk');
    expect(t.log).toContain('afterMove');
    expect(t.log).toContain('dispatch:move');
    expect(t.state.positions).toEqual(t.driver.state.positions);
  });

  it('passar a vez: a fase de fim e, com a vez passando, a próxima vez começa', async () => {
    const t = solo();
    await t.flow.act({ type: 'roll' });
    await t.flow.act({ type: 'endTurn' });
    expect(t.log).toContain('ending');
    expect(t.log).toContain('dispatch:nextAgent');
    expect(t.log.at(-1)).toBe('startTurn');
  });

  it('o turno inimigo anima passo a passo e termina com o aviso de fim', async () => {
    const t = solo();
    t.driver.beginEnemyTurn();
    await settle();
    expect(t.log[0]).toBe('enemyTurnIntro');
    expect(t.log.some((l) => l.startsWith('enemyStep:enemyPatrol'))).toBe(true);
    expect(t.log).toContain('dispatch:endEnemyTurn');
    expect(t.log).toContain('announceIfOver:false');
    expect(t.state).toEqual(t.driver.state);
  });

  it('a intenção recusada avisa o palco', async () => {
    const t = solo();
    expect(await t.flow.act({ type: 'endTurn' })).toBe(false);
    expect(t.log).toContain('rejected:true:role o movimento primeiro');
  });
});

describe('MatchFlow: esperas do motor', () => {
  const chaseState = (stage: ChaseSession['stage'], agent: string): GameState => {
    const s = initialMatchState(map);
    const chase = {
      enemy: s.enemies[0].id,
      cause: 'turno',
      stage,
      agent,
      offers: [{ agent, path: [] }],
    } as unknown as ChaseSession;
    return { ...s, chase };
  };
  const driver = (mine: boolean): MatchDriver => ({
    online: true,
    send: () => -1,
    onBatch: () => () => undefined,
    onRejected: () => () => undefined,
    onSnapshot: () => () => undefined,
    controls: () => mine,
    dispose: () => undefined,
  });

  it('o "Perseguir?" é meu: abre o carimbo', async () => {
    const s = fakeStage(chaseState('oferta', 'helena'));
    const flow = new MatchFlow(driver(true), s.stage);
    flow.checkWait();
    flow.checkWait();
    await settle();
    expect(s.log.filter((l) => l === 'offerChase')).toHaveLength(1);
  });

  it('a corrida é de outro: só o aviso, uma vez', async () => {
    const st = chaseState('corrida', 'davi');
    const s = fakeStage(st);
    const flow = new MatchFlow(driver(false), s.stage);
    flow.checkWait();
    flow.checkWait();
    await settle();
    expect(s.log).toEqual([`watchChase:davi:${st.chase!.enemy}`]);
  });

  it('a corrida é minha: corre', async () => {
    const s = fakeStage(chaseState('corrida', 'helena'));
    new MatchFlow(driver(true), s.stage).checkWait();
    await settle();
    expect(s.log).toContain('runChase');
  });

  it('quem assiste recebe a leva da porta e da rolagem com os mesmos dados de quem agiu', async () => {
    const start = initialMatchState(map);
    let emit: (b: Batch) => void = () => undefined;
    const net: MatchDriver = { ...driver(false), onBatch: (fn) => ((emit = fn), () => undefined) };
    const seen: string[] = [];
    const s = fakeStage(start, {
      canAct: () => false,
      showRoll: (a) => void seen.push(`roll:${a.type === 'roll' ? a.dice.join('+') : ''}`),
      door: async (b, mine) => {
        const d = b.actions.find((a) => a.type === 'door');
        seen.push(`door:${mine}:${d?.type === 'door' ? d.roll : ''}`);
      },
    });
    new MatchFlow(net, s.stage);
    const cause = (intent: GameIntent) => ({ kind: 'intent' as const, intent, mine: false, id: null });
    const roll = { type: 'roll', agent: 'helena', dice: [4, 2] } as unknown as GameAction;
    emit({ actions: [roll], before: start, cause: cause({ type: 'roll' }), rolled: true });
    const door = { type: 'door', agent: 'helena', door: 0, action: 'pick', roll: 17 } as unknown as GameAction;
    emit({ actions: [door], before: start, cause: cause({ type: 'door', door: 0, action: 'pick' } as unknown as GameIntent), rolled: true });
    await settle();
    expect(seen).toEqual(['roll:4+2', 'door:false:17']);
  });

  it('o título do carimbo depende de onde veio a perseguição', () => {
    const st = chaseState('oferta', 'helena');
    expect(offerKicker(st)).toBe('Ele vai correr');
    const prisao = { ...st, chase: { ...st.chase!, cause: 'prisao' }, arrest: { leader: 'helena' } } as unknown as GameState;
    expect(offerKicker(prisao)).toBe('Voz de prisão');
    const reforco = { ...prisao, arrest: { leader: 'davi' } } as unknown as GameState;
    expect(offerKicker(reforco)).toBe('Reforço');
  });
});

describe('watchedDoing', () => {
  const before = initialMatchState(map);
  const batch = (intent: GameIntent, actions: GameAction[] = []): Batch => ({
    actions,
    before,
    cause: { kind: 'intent', intent, mine: false, id: null },
    rolled: true,
  });
  it('o que quem assiste vê no aviso de cima', () => {
    expect(watchedDoing(batch({ type: 'enterPlane' }))).toBe('dentro do avião');
    const e = before.enemies[0];
    expect(watchedDoing(batch({ type: 'startTalk', enemy: e.id }, [{ type: 'startTalk', agent: 'helena', enemy: e.id }]))).toBe(
      `conversando com ${e.name}`,
    );
    expect(watchedDoing(batch({ type: 'take', item: 'x' }))).toBeUndefined();
    expect(watchedDoing(batch({ type: 'move', to: { col: 0, row: 0 } }))).toBeNull();
    expect(watchedDoing({ ...batch({ type: 'roll' }), cause: { kind: 'enemyTurn' } })).toBeUndefined();
  });
});
