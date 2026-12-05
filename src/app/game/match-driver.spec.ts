import { describe, expect, it } from 'vitest';
import { GameState, buildWorld, initialMatchState } from './engine';
import { findMap } from './maps';
import { Batch, BatchPlayer, LocalDriver, NetDriver, NetPort } from './match-driver';

const map = findMap('aeroporto')!;
const local = () =>
  new LocalDriver({ state: initialMatchState(map), world: buildWorld(map), rolled: false }, () => 0.5);
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe('LocalDriver', () => {
  it('resolve a intenção e entrega a leva depois do send, com o estado de antes', async () => {
    const d = local();
    const got: Batch[] = [];
    d.onBatch((b) => got.push(b));
    const before = d.state;
    const id = d.send({ type: 'roll' });
    expect(got).toEqual([]);
    await tick();
    expect(got).toHaveLength(1);
    expect(got[0].before).toBe(before);
    expect(got[0].cause).toEqual({ kind: 'intent', intent: { type: 'roll' }, mine: true, id });
    expect(d.rolled).toBe(true);
  });

  it('recusa com o motivo e o id', async () => {
    const d = local();
    const got: [number | null, string][] = [];
    d.onRejected((id, why) => got.push([id, why]));
    const id = d.send({ type: 'endTurn' });
    await tick();
    expect(got).toEqual([[id, 'role o movimento primeiro']]);
  });

  it('os passos do motor encadeiam o estado de antes de cada leva', async () => {
    const d = local();
    const got: Batch[] = [];
    d.onBatch((b) => got.push(b));
    d.beginEnemyTurn();
    await tick();
    expect(got[0].actions).toEqual([{ type: 'startEnemyTurn' }]);
    expect(got[1].before.enemyTurn).not.toBeNull();
    expect(got.every((b) => b.cause.kind === 'enemyTurn')).toBe(true);
  });
});

/** Um `NetService` de mentira: o teste dispara as mensagens. */
function fakeNet(me = 'p1') {
  const fns = { actions: [] as Function[], snapshot: [] as Function[], rejected: [] as Function[] };
  const sent: unknown[] = [];
  let agents: string[] = ['helena'];
  const port: NetPort = {
    sendIntent: (i) => (sent.push(i), sent.length),
    onActions: (fn) => (fns.actions.push(fn), () => undefined),
    onSnapshot: (fn) => (fns.snapshot.push(fn), () => undefined),
    onRejected: (fn) => (fns.rejected.push(fn), () => undefined),
    myAgents: () => agents,
    playerId: () => me,
  };
  return {
    port,
    sent,
    setAgents: (a: string[]) => (agents = a),
    fire: (kind: keyof typeof fns, ...args: unknown[]) => fns[kind].forEach((f) => f(...args)),
  };
}

describe('NetDriver', () => {
  it('marca as levas minhas e as dos outros', () => {
    const net = fakeNet();
    const d = new NetDriver(net.port);
    const got: Batch[] = [];
    d.onBatch((b) => got.push(b));
    const state = initialMatchState(map);
    net.fire('actions', { actions: [], cause: { kind: 'intent', player: 'p1', id: 3, intent: { type: 'roll' } }, rolled: true }, state);
    net.fire('actions', { actions: [], cause: { kind: 'intent', player: 'p2', id: 3, intent: { type: 'roll' } }, rolled: true }, state);
    net.fire('actions', { actions: [], cause: { kind: 'enemyTurn' }, rolled: false }, state);
    expect(got.map((b) => b.cause)).toEqual([
      { kind: 'intent', intent: { type: 'roll' }, mine: true, id: 3 },
      { kind: 'intent', intent: { type: 'roll' }, mine: false, id: null },
      { kind: 'enemyTurn' },
    ]);
  });

  it('controla só os agentes que o servidor deu', () => {
    const net = fakeNet();
    const d = new NetDriver(net.port);
    expect(d.controls('helena')).toBe(true);
    expect(d.controls('davi')).toBe(false);
    net.setAgents(['davi']);
    expect(d.controls('davi')).toBe(true);
  });
});

describe('BatchPlayer', () => {
  it('anima em ordem, uma de cada vez, e o act resolve depois da leva dele', async () => {
    const d = local();
    const log: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const p = new BatchPlayer(d, async (b) => {
      log.push(`começa ${b.actions.map((a) => a.type).join(',')}`);
      if (b.actions.some((a) => a.type === 'roll')) await gate;
      log.push('fim');
    });
    const done = p.act({ type: 'roll' }).then((ok) => log.push(`act ${ok}`));
    await tick();
    expect(p.busy).toBe(true);
    expect(log.at(-1)).toMatch(/^começa .*roll$/);
    release();
    await done;
    expect(log.slice(-2)).toEqual(['fim', 'act true']);
    expect(p.busy).toBe(false);
  });

  it('recusa resolve false e avisa', async () => {
    const d = local();
    const why: [string, boolean][] = [];
    const p = new BatchPlayer(d, async () => undefined, { rejected: (r, mine) => why.push([r, mine]) });
    expect(await p.act({ type: 'endTurn' })).toBe(false);
    expect(why).toEqual([['role o movimento primeiro', true]]);
  });

  it('o snapshot larga a fila e quem esperava recebe false', async () => {
    const net = fakeNet();
    const d = new NetDriver(net.port);
    const snaps: GameState[] = [];
    const p = new BatchPlayer(d, async () => undefined, { snapshot: (s) => snaps.push(s) });
    const waiting = p.act({ type: 'roll' });
    const state = initialMatchState(map);
    net.fire('snapshot', { state, rolled: false });
    expect(await waiting).toBe(false);
    expect(snaps).toEqual([state]);
  });
});
