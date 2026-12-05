import { describe, expect, it } from 'vitest';
import {
  GameState,
  applyAction,
  buildWorld,
  findEnemy,
  movePath,
  moveReach,
  waitingAgent,
  waitingFor,
} from '../src/app/game/engine';
import { findMap } from '../src/app/game/maps';
import {
  ClientMessage,
  LobbyView,
  PROTOCOL_VERSION,
  ServerMessage,
  encode,
} from '../src/app/game/net/protocol';
import { Hub } from './hub';
import { ConnId, Out, RoomOptions } from './room';
import { SUSPECT, chaseSetup, maxRng } from './testing';
import { seededRng as seeded } from './seeded';

/** Um hub de teste e o que cada conexão recebeu. */
function setup(
  opts: {
    maxRooms?: number;
    idleMs?: number;
    lobbyIdleMs?: number;
    rng?: () => number;
    setupMatch?: RoomOptions['setupMatch'];
  } = {},
) {
  let ids = 0;
  let tokens = 0;
  const hub = new Hub({
    rng: opts.rng ?? seeded(7),
    setupMatch: opts.setupMatch,
    codeRng: seeded(1),
    makeId: () => `p${++ids}`,
    makeToken: () => `token-${++tokens}`,
    maxRooms: opts.maxRooms ?? 10,
    idleMs: opts.idleMs ?? 1000,
    lobbyIdleMs: opts.lobbyIdleMs,
    defaultMapId: 'teste-12x12',
  });
  const inbox = new Map<ConnId, ServerMessage[]>();
  const closed = new Set<ConnId>();
  const deliver = (out: Out[]) => {
    for (const o of out) {
      inbox.set(o.to, [...(inbox.get(o.to) ?? []), o.msg]);
      if (o.close) closed.add(o.to);
    }
    return out;
  };
  const send = (conn: ConnId, msg: ClientMessage | object, now = 0) =>
    deliver(hub.receive(conn, JSON.stringify(msg), now));
  const all = (conn: ConnId) => inbox.get(conn) ?? [];
  const last = <T extends ServerMessage['t']>(conn: ConnId, t: T) =>
    all(conn)
      .filter((m): m is Extract<ServerMessage, { t: T }> => m.t === t)
      .at(-1);
  const clear = () => inbox.clear();
  return { hub, send, all, last, clear, closed, deliver };
}

const create = { t: 'create', v: PROTOCOL_VERSION, name: 'Ana' } as const;
const join = (code: string, name: string, token?: string) => ({
  t: 'join',
  v: PROTOCOL_VERSION,
  code,
  name,
  ...(token ? { token } : {}),
});

/** Sala com Ana (dona, conexão 1, Helena), Bia (2, Davi) e Caio (3, Iara), já jogando. */
function playing(opts: Parameters<typeof setup>[0] = {}) {
  const t = setup(opts);
  t.send(1, create);
  const code = t.last(1, 'welcome')!.code;
  t.send(2, join(code, 'Bia'));
  t.send(3, join(code, 'Caio'));
  t.send(1, { t: 'pick', agent: 'helena' });
  t.send(2, { t: 'pick', agent: 'davi' });
  t.send(3, { t: 'pick', agent: 'iara' });
  t.send(1, { t: 'start' });
  return { ...t, code };
}

/** Um destino qualquer ao alcance do agente da vez. */
function someDestination(state: GameState) {
  const world = buildWorld(findMap('teste-12x12')!);
  return [...moveReach(state, world).values()]
    .map((r) => r.coord)
    .find((c) => movePath(state, world, c))!;
}

describe('Hub e Room: sala de espera', () => {
  it('cria a sala com código curto e quem entra recebe o token e a sala', () => {
    const t = setup();
    t.send(1, create);
    const welcome = t.last(1, 'welcome')!;
    expect(welcome.code).toMatch(/^[A-HJKMNP-Z2-9]{4}$/);
    expect(welcome.token).toBe('token-1');
    t.send(2, join(welcome.code.toLowerCase(), 'Bia'));
    const lobby = t.last(1, 'lobby')!.lobby;
    expect(lobby.players.map((p) => p.name)).toEqual(['Ana', 'Bia']);
    expect(lobby.host).toBe(welcome.playerId);
    expect(t.last(2, 'lobby')!.lobby).toEqual(lobby);
  });

  it('recusa a quarta pessoa (sala cheia), sala inexistente e versão diferente', () => {
    const t = setup();
    t.send(1, create);
    const code = t.last(1, 'welcome')!.code;
    t.send(2, join(code, 'B'));
    t.send(3, join(code, 'C'));
    t.send(4, join(code, 'D'));
    expect(t.last(4, 'error')!.code).toBe('room-full');
    t.send(5, join(code === 'AAAA' ? 'BBBB' : 'AAAA', 'E'));
    expect(t.last(5, 'error')!.code).toBe('room-not-found');
    t.send(6, { ...create, v: PROTOCOL_VERSION + 1 });
    expect(t.last(6, 'error')!.code).toBe('version');
  });

  it('não deixa pegar agente já pego, nem soltar o dos outros', () => {
    const t = setup();
    t.send(1, create);
    t.send(2, join(t.last(1, 'welcome')!.code, 'Bia'));
    t.send(1, { t: 'pick', agent: 'davi' });
    t.send(2, { t: 'pick', agent: 'davi' });
    expect(t.last(2, 'rejected')!.reason).toContain('davi já é de Ana');
    t.send(2, { t: 'release', agent: 'davi' });
    expect(t.last(2, 'rejected')!.reason).toContain('não é seu');
    t.send(1, { t: 'release', agent: 'davi' });
    t.send(2, { t: 'pick', agent: 'davi' });
    expect(t.last(2, 'lobby')!.lobby.agents.davi.owner).toBe(t.last(2, 'welcome')!.playerId);
  });

  it('cada um muda a escalação só do próprio agente, dentro das regras da ficha', () => {
    const t = setup();
    t.send(1, create);
    t.send(2, join(t.last(1, 'welcome')!.code, 'Bia'));
    t.send(2, { t: 'pick', agent: 'davi' });
    t.send(1, { t: 'loadout', agent: 'davi', points: { vigor: 1 } });
    expect(t.last(1, 'rejected')!.reason).toContain('não é seu');
    t.send(2, { t: 'loadout', agent: 'davi', points: { vigor: 1, intimidacao: 1 } });
    expect(t.last(2, 'rejected')!.reason).toBe('pontos demais na ficha');
    t.send(2, { t: 'loadout', agent: 'davi', points: { vigor: 1 } });
    expect(t.last(1, 'lobby')!.lobby.agents.davi.points.vigor).toBe(1);
    // o capitão e o mapa são do dono da sala
    t.send(2, { t: 'captain', agent: 'davi' });
    expect(t.last(2, 'rejected')!.reason).toContain('dono da sala');
    t.send(1, { t: 'captain', agent: 'davi' });
    t.send(1, { t: 'map', mapId: 'aeroporto' });
    const lobby = t.last(2, 'lobby')!.lobby;
    expect([lobby.captain, lobby.mapId]).toEqual(['davi', 'aeroporto']);
  });

  it('só o dono da sala inicia; os agentes sem dono ficam com ele e todos recebem o estado', () => {
    const t = setup();
    t.send(1, create);
    const ana = t.last(1, 'welcome')!.playerId;
    t.send(2, join(t.last(1, 'welcome')!.code, 'Bia'));
    t.send(2, { t: 'pick', agent: 'davi' });
    t.send(2, { t: 'start' });
    expect(t.last(2, 'rejected')!.reason).toContain('dono da sala');
    t.send(1, { t: 'start' });
    const lobby: LobbyView = t.last(2, 'lobby')!.lobby;
    expect(lobby.phase).toBe('playing');
    expect(lobby.agents.helena.owner).toBe(ana);
    expect(lobby.agents.iara.owner).toBe(ana);
    const snap1 = t.last(1, 'snapshot')!;
    expect(snap1.seq).toBe(0);
    expect(snap1.state.order).toEqual(['helena', 'davi', 'iara']);
    expect(t.last(2, 'snapshot')!.state).toEqual(snap1.state);
    // ninguém novo entra com a partida andando
    t.send(3, join(lobby.code, 'Caio'));
    expect(t.last(3, 'error')!.code).toBe('in-progress');
  });

  it('confere as mensagens: JSON ruim, tipo desconhecido, grande demais e fora de sala', () => {
    const t = setup();
    t.deliver(t.hub.receive(1, '{nada', 0));
    expect(t.last(1, 'rejected')!.reason).toBe('JSON inválido');
    t.send(1, { t: 'hackear' });
    expect(t.last(1, 'rejected')!.reason).toContain('tipo desconhecido');
    t.deliver(t.hub.receive(1, encode({ t: 'ping', at: 1 }) + ' '.repeat(20_000), 0));
    expect(t.last(1, 'rejected')!.reason).toBe('mensagem grande demais');
    t.send(1, { t: 'start' });
    expect(t.last(1, 'rejected')!.reason).toBe('entre numa sala primeiro');
    t.send(1, { t: 'ping', at: 42 });
    expect(t.last(1, 'pong')!.at).toBe(42);
  });

  it('limita o número de salas', () => {
    const t = setup({ maxRooms: 1 });
    t.send(1, create);
    t.send(2, create);
    expect(t.last(2, 'error')!.code).toBe('server-full');
  });
});

describe('Hub e Room: partida', () => {
  it('recusa a intenção de quem não é dono do agente da vez', () => {
    const t = playing();
    t.send(2, { t: 'intent', id: 1, intent: { type: 'roll' } });
    const no = t.last(2, 'rejected')!;
    expect(no.id).toBe(1);
    expect(no.reason).toBe('é a vez de helena (Ana)');
    expect(t.last(1, 'actions')).toBeUndefined();
  });

  it('recusa a intenção fora da fase da vez (andar antes de rolar, rolar duas vezes)', () => {
    const t = playing();
    t.send(1, { t: 'intent', id: 1, intent: { type: 'move', to: { col: 0, row: 0 } } });
    expect(t.last(1, 'rejected')!.reason).toBe('role o movimento primeiro');
    t.send(1, { t: 'intent', id: 2, intent: { type: 'roll' } });
    t.send(1, { t: 'intent', id: 3, intent: { type: 'roll' } });
    expect(t.last(1, 'rejected')!.reason).toBe('já rolou nesta vez');
  });

  it('transmite as ações a todos, com sequência crescente, e todos chegam ao mesmo estado', () => {
    const t = playing();
    const states = new Map<ConnId, GameState>(
      [1, 2, 3].map((c) => [c, t.last(c, 'snapshot')!.state]),
    );
    const seen = new Map<ConnId, number[]>();
    const apply = () => {
      for (const c of [1, 2, 3]) {
        for (const m of t.all(c)) {
          if (m.t !== 'actions' || (seen.get(c) ?? []).includes(m.seq)) continue;
          seen.set(c, [...(seen.get(c) ?? []), m.seq]);
          states.set(c, m.actions.reduce(applyAction, states.get(c)!));
        }
      }
    };
    const conns = { helena: 1, davi: 2, iara: 3 } as const;
    let id = 0;
    // uma rodada inteira e mais um pouco: cada um rola, anda e passa a vez
    for (let turn = 0; turn < 4; turn++) {
      const state = states.get(1)!;
      const who = conns[state.order[state.activeIndex] as keyof typeof conns];
      t.send(who, { t: 'intent', id: ++id, intent: { type: 'roll' } });
      apply();
      const to = someDestination(states.get(1)!);
      if (to) t.send(who, { t: 'intent', id: ++id, intent: { type: 'move', to } });
      apply();
      t.send(who, { t: 'intent', id: ++id, intent: { type: 'endTurn' } });
      apply();
    }
    const seqs = seen.get(1)!;
    expect(seqs.length).toBeGreaterThanOrEqual(12);
    expect(seqs).toEqual(seqs.map((_, i) => i + 1));
    expect(seen.get(2)).toEqual(seqs);
    // o turno inimigo veio numa leva própria, depois da vez da Iara
    expect(t.all(2).some((m) => m.t === 'actions' && m.cause.kind === 'enemyTurn')).toBe(true);
    expect(states.get(2)).toEqual(states.get(1));
    expect(states.get(3)).toEqual(states.get(1));
    expect(t.hub.room(t.code)!.state).toEqual(states.get(1));
    expect(states.get(1)!.turn).toBe(5);
  });

  it('quem cai: os agentes passam para o dono da sala; ao voltar com o token, recebe o estado', () => {
    const t = playing();
    const bia = t.last(2, 'welcome')!;
    // passa a vez da Helena para chegar na do Davi
    t.send(1, { t: 'intent', id: 1, intent: { type: 'roll' } });
    t.send(1, { t: 'intent', id: 2, intent: { type: 'endTurn' } });
    t.deliver(t.hub.disconnect(2, 10));
    expect(t.last(1, 'presence')).toEqual({
      t: 'presence',
      player: bia.playerId,
      connected: false,
    });
    const lobby = t.last(1, 'lobby')!.lobby;
    expect(lobby.agents.davi.owner).toBe(bia.playerId);
    expect(lobby.agents.davi.controller).toBe(t.last(1, 'welcome')!.playerId);
    // o Caio não pode jogar com o Davi; a dona da sala pode
    t.send(3, { t: 'intent', id: 1, intent: { type: 'roll' } });
    expect(t.last(3, 'rejected')!.reason).toContain('é a vez de davi');
    t.send(1, { t: 'intent', id: 3, intent: { type: 'roll' } });
    const seq = t.last(1, 'actions')!.seq;
    // a Bia volta por outra conexão, com o token
    t.send(7, join(t.code, 'Bia', bia.token));
    expect(t.last(7, 'welcome')!.playerId).toBe(bia.playerId);
    const snap = t.last(7, 'snapshot')!;
    expect(snap.seq).toBe(seq);
    expect(snap.rolled).toBe(true);
    expect(snap.state).toEqual(t.hub.room(t.code)!.state);
    expect(t.last(1, 'presence')!.connected).toBe(true);
    expect(t.last(1, 'lobby')!.lobby.agents.davi.controller).toBe(bia.playerId);
    // e volta a jogar com o Davi
    t.send(7, { t: 'intent', id: 9, intent: { type: 'endTurn' } });
    expect(t.last(1, 'actions')!.cause).toMatchObject({
      kind: 'intent',
      player: bia.playerId,
      id: 9,
    });
  });

  it('se a dona da sala cai, os agentes dela passam para outro jogador conectado', () => {
    const t = playing();
    const bia = t.last(2, 'welcome')!.playerId;
    t.deliver(t.hub.disconnect(1, 10));
    const lobby = t.last(2, 'lobby')!.lobby;
    expect(lobby.host).toBe(bia);
    expect(lobby.agents.helena.controller).toBe(bia);
    t.send(2, { t: 'intent', id: 1, intent: { type: 'roll' } });
    expect(t.last(3, 'actions')!.cause).toMatchObject({ player: bia });
  });

  it('a conexão antiga de quem voltou é fechada', () => {
    const t = playing();
    const bia = t.last(2, 'welcome')!;
    t.send(8, join(t.code, 'Bia', bia.token));
    expect(t.last(2, 'closed')!.reason).toBe('replaced');
    expect(t.closed.has(2)).toBe(true);
    // mensagens da conexão antiga não valem mais
    t.clear();
    t.send(2, { t: 'resync' });
    expect(t.last(2, 'rejected')!.reason).toBe('entre numa sala primeiro');
  });

  it('pede o estado de novo com resync', () => {
    const t = playing();
    t.send(1, { t: 'intent', id: 1, intent: { type: 'roll' } });
    t.clear();
    t.send(3, { t: 'resync' });
    expect(t.last(3, 'snapshot')!.seq).toBe(1);
  });

  it('quem sai de vez deixa os agentes com a dona da sala', () => {
    const t = playing();
    t.send(3, { t: 'leave' });
    expect(t.last(3, 'closed')!.reason).toBe('left');
    const lobby = t.last(1, 'lobby')!.lobby;
    expect(lobby.players).toHaveLength(2);
    expect(lobby.agents.iara.owner).toBe(t.last(1, 'welcome')!.playerId);
  });

  it('sala sem ninguém conectado expira', () => {
    const t = playing();
    for (const c of [1, 2, 3]) t.deliver(t.hub.disconnect(c, 100));
    t.deliver(t.hub.tick(600));
    expect(t.hub.room(t.code)).toBeDefined();
    t.deliver(t.hub.tick(1200));
    expect(t.hub.room(t.code)).toBeUndefined();
    expect(t.hub.roomCount).toBe(0);
  });

  it('o último a sair de vez fecha a sala na hora', () => {
    const t = playing();
    for (const c of [3, 2]) t.send(c, { t: 'leave' });
    expect(t.hub.room(t.code)).toBeDefined();
    t.send(1, { t: 'leave' });
    expect(t.hub.room(t.code)).toBeUndefined();
  });

  it('a sala de espera vazia fecha antes da partida vazia', () => {
    const t = setup({ idleMs: 10_000, lobbyIdleMs: 500 });
    t.send(1, create);
    const lobby = t.last(1, 'welcome')!.code;
    t.deliver(t.hub.disconnect(1, 0));
    const p = playing({ idleMs: 10_000, lobbyIdleMs: 500 });
    for (const c of [1, 2, 3]) p.deliver(p.hub.disconnect(c, 0));
    t.deliver(t.hub.tick(600));
    p.deliver(p.hub.tick(600));
    expect(t.hub.room(lobby)).toBeUndefined();
    expect(p.hub.room(p.code)).toBeDefined();
  });
});

describe('Room: perseguição e turno inimigo (o motor conduz, a sala espera o jogador)', () => {
  /** As levas que a conexão recebeu desde `from` (tipos de ação de cada uma) e a causa. */
  const levas = (t: ReturnType<typeof playing>, conn: ConnId, from = 0) =>
    t
      .all(conn)
      .filter((m): m is Extract<ServerMessage, { t: 'actions' }> => m.t === 'actions')
      .filter((m) => m.seq > from)
      .map((m) => ({ kind: m.cause.kind, types: m.actions.map((a) => a.type) }));
  const seqOf = (t: ReturnType<typeof playing>) => t.last(2, 'actions')?.seq ?? 0;

  it('voz de prisão: a sala para no "Perseguir?", aceita só quem joga com o agente e retoma', () => {
    const t = playing({ rng: maxRng, setupMatch: chaseSetup('abordagem') });
    t.send(1, { t: 'intent', id: 1, intent: { type: 'roll' } });
    const from = seqOf(t);
    t.send(1, { t: 'intent', id: 2, intent: { type: 'approach' } });
    // a abordagem numa leva; cada passo do motor numa leva própria; para na oferta
    expect(levas(t, 2, from)).toEqual([
      { kind: 'intent', types: ['approach'] },
      { kind: 'enemyTurn', types: ['enemyRan'] },
      { kind: 'enemyTurn', types: ['chaseOffer'] },
    ]);
    const room = t.hub.room(t.code)!;
    expect(waitingFor(room.state!)).toBe('oferta');
    expect(waitingAgent(room.state!)).toBe('helena');
    // a Bia não responde pela Helena; a Ana não pode fazer outra coisa
    t.send(2, { t: 'intent', id: 1, intent: { type: 'pickChaser', agent: 'davi' } });
    expect(t.last(2, 'rejected')).toMatchObject({ id: 1, reason: 'quem responde é helena (Ana)' });
    t.send(1, { t: 'intent', id: 3, intent: { type: 'endTurn' } });
    expect(t.last(1, 'rejected')!.reason).toBe('esperando o "Perseguir?" de helena (Ana)');
    const paused = seqOf(t);
    t.send(1, { t: 'intent', id: 4, intent: { type: 'pickChaser', agent: 'helena' } });
    expect(levas(t, 1, paused)).toEqual([
      { kind: 'intent', types: ['pickChaser'] },
      { kind: 'enemyTurn', types: ['chaseInitiative'] },
    ]);
    expect(waitingFor(room.state!)).toBe('corrida');
  });

  it('quem corre cai no meio da corrida: a espera passa para quem joga com o agente agora', () => {
    const t = playing({ rng: maxRng, setupMatch: chaseSetup('abordagem') });
    t.send(1, { t: 'intent', id: 1, intent: { type: 'roll' } });
    t.send(1, { t: 'intent', id: 2, intent: { type: 'approach' } });
    t.send(1, { t: 'intent', id: 3, intent: { type: 'pickChaser', agent: 'helena' } });
    const room = t.hub.room(t.code)!;
    const chase = room.state!.chase!;
    expect(chase.stage).toBe('corrida');
    // a Ana (dona da sala, com a Helena) cai: a Bia faz as vezes e passa a jogar com a Helena
    t.deliver(t.hub.disconnect(1, 10));
    const bia = t.last(2, 'welcome')!.playerId;
    expect(t.last(2, 'lobby')!.lobby.agents.helena.controller).toBe(bia);
    t.send(3, {
      t: 'intent',
      id: 1,
      intent: { type: 'chaseResult', result: 'agarrou', agentAt: 0, enemyAt: 1 },
    });
    expect(t.last(3, 'rejected')!.reason).toBe('quem responde é helena (Ana)');
    // quem volta no meio da espera recebe o estado com a corrida aberta
    t.send(9, join(t.code, 'Caio', t.last(3, 'welcome')!.token));
    const snap = t.last(9, 'snapshot')!;
    expect(waitingFor(snap.state)).toBe('corrida');
    expect(snap.state.chase).toEqual(chase);
    const paused = seqOf(t);
    const n = chase.path.length;
    t.send(2, {
      t: 'intent',
      id: 1,
      intent: { type: 'chaseResult', result: 'agarrou', agentAt: n - 1, enemyAt: n },
    });
    expect(levas(t, 2, paused)).toEqual([
      { kind: 'intent', types: ['chaseResult'] },
      { kind: 'enemyTurn', types: ['endArrest', 'nextAgent'] },
    ]);
    const state = room.state!;
    expect(findEnemy(state, SUSPECT)).toMatchObject({ status: 'surrendered', shaken: true });
    expect(state.arrest).toBeNull();
    expect(state.activeIndex).toBe(1);
    // a vez passou ao Davi: rolar de novo
    expect(t.last(2, 'actions')!.rolled).toBe(false);
  });

  it('turno inimigo: começa numa leva própria, para na oferta de quem está perto e roda até a vez voltar', () => {
    const t = playing({ rng: maxRng, setupMatch: chaseSetup('alerta') });
    const conns = { helena: 1, davi: 2, iara: 3 } as const;
    const room = t.hub.room(t.code)!;
    let id = 0;
    for (const conn of [1, 2]) {
      t.send(conn, { t: 'intent', id: ++id, intent: { type: 'roll' } });
      t.send(conn, { t: 'intent', id: ++id, intent: { type: 'endTurn' } });
    }
    t.send(3, { t: 'intent', id: ++id, intent: { type: 'roll' } });
    const from = seqOf(t);
    t.send(3, { t: 'intent', id: ++id, intent: { type: 'endTurn' } });
    const turn = levas(t, 1, from);
    expect(turn.slice(1)).toEqual([
      { kind: 'enemyTurn', types: ['startEnemyTurn'] },
      { kind: 'enemyTurn', types: ['chaseOffer'] },
    ]);
    expect(turn[0].kind).toBe('intent');
    const s = room.state!;
    expect(waitingFor(s)).toBe('oferta');
    const agent = waitingAgent(s) as keyof typeof conns;
    // ninguém está na vez: quem responde é quem joga com o agente mais perto
    t.send(conns[agent], { t: 'intent', id: ++id, intent: { type: 'pickChaser', agent } });
    expect(waitingFor(room.state!)).toBe('corrida');
    const chase = room.state!.chase!;
    const paused = seqOf(t);
    t.send(conns[agent], {
      t: 'intent',
      id: ++id,
      intent: {
        type: 'chaseResult',
        result: 'agarrou',
        agentAt: chase.path.length - 1,
        enemyAt: chase.path.length,
      },
    });
    expect(levas(t, 1, paused)).toEqual([
      { kind: 'intent', types: ['chaseResult'] },
      { kind: 'enemyTurn', types: ['endEnemyTurn', 'nextAgent'] },
    ]);
    const end = room.state!;
    expect(end.enemyTurn).toBeNull();
    expect(end.activeIndex).toBe(0);
    expect(end.turn).toBe(4);
    // todos aplicaram as mesmas levas e chegaram ao mesmo estado
    const start = t.all(1).find((m) => m.t === 'snapshot')!;
    const replay = (conn: ConnId) =>
      t
        .all(conn)
        .filter((m): m is Extract<ServerMessage, { t: 'actions' }> => m.t === 'actions')
        .reduce(
          (st, m) => m.actions.reduce(applyAction, st),
          (start as Extract<ServerMessage, { t: 'snapshot' }>).state,
        );
    for (const c of [1, 2, 3]) expect(replay(c)).toEqual(end);
  });
});
