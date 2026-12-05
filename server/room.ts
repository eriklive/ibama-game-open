/**
 * Uma sala: sala de espera (quem pegou qual agente, escalação, Capitão, mapa) e a partida (o
 * estado do motor, a sequência das ações, quem já rolou). Pura e testável sem socket: recebe as
 * mensagens já conferidas (`parseClientMessage`) com a conexão de quem mandou e devolve o que
 * mandar a quem (`Out`). Quem fala com os sockets é `main.ts`; quem acha a sala é `hub.ts`.
 *
 * Regras:
 * - até `MAX_PLAYERS` jogadores; cada agente tem um dono (quem pegou). Ao começar, os agentes
 *   sem dono ficam com o dono da sala;
 * - dono da sala: quem criou. Se ele cair, o primeiro conectado (na ordem de entrada) faz as
 *   vezes até ele voltar; se ele sair (`leave`), o próximo vira o dono;
 * - quem cair continua dono dos agentes, mas quem joga com eles (`controller`) passa a ser o
 *   dono da sala até ele voltar (com o mesmo token); se o dono da sala também caiu, outro
 *   conectado;
 * - na partida, cada intenção passa por: a espera do motor (`intentWaitProblem`), quem joga com
 *   o agente que ela exige (`intentAgent`), fase da vez (`intentTurnProblem`) e `resolveIntent`
 *   com o `rng` da sala. As ações vão para todos numa leva com `seq` crescente;
 * - depois de cada intenção, a sala conduz os passos do motor (`drive`): a voz de prisão e o
 *   turno inimigo, **uma leva por passo** (`resolveEnemyStep`, `cause.kind === 'enemyTurn'`), até
 *   o motor não ter mais o que fazer. Se ele espera um jogador (`waitingFor`: o "Perseguir?", a
 *   escolha de alvo, o resultado da corrida), a sala para ali: só a intenção esperada, de quem
 *   joga com `waitingAgent`, vale; ela vem numa leva própria e a sala retoma. A espera está no
 *   estado (sessões `chase`/`enemyTurn`/`arrest`), então vale para quem passar a jogar com o
 *   agente se o jogador cair, e o `snapshot` basta para quem volta no meio dela.
 */
import {
  CHASE_INTENT_FOR,
  GameAction,
  GameState,
  MatchWorld,
  applyAction,
  intentAgent,
  intentTurnProblem,
  intentWaitProblem,
  pointsProblem,
  resolveEnemyStep,
  resolveIntent,
  setupMatch,
  validateAction,
  waitingAgent,
} from '../src/app/game/engine';
import { classBaseStats, classOf } from '../src/app/game/agent-class';
import { findMap } from '../src/app/game/maps';
import { ZERO_STATS, Stats } from '../src/app/game/stats';
import {
  AGENTS,
  AgentId,
  ClientMessage,
  LobbyView,
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  ServerMessage,
} from '../src/app/game/net/protocol';

/** Passos do motor seguidos, no máximo, numa condução (proteção contra laço sem fim). */
const MAX_ENEMY_STEPS = 500;

type Cause = Extract<ServerMessage, { t: 'actions' }>['cause'];
const ENEMY_STEP: Cause = { kind: 'enemyTurn' };

/** Identifica uma conexão (o `main.ts` dá um número a cada socket). */
export type ConnId = number;

/** Uma mensagem a mandar; `close`: depois de mandar, fecha essa conexão. */
export interface Out {
  readonly to: ConnId;
  readonly msg: ServerMessage;
  readonly close?: boolean;
}

export interface RoomOptions {
  /** Sorteio da partida (dados, destinos): só o servidor sorteia. */
  readonly rng: () => number;
  /** Id novo de jogador (curto, público). */
  readonly makeId: () => string;
  /** Token novo de reconexão (secreto, só o jogador sabe). */
  readonly makeToken: () => string;
  /**
   * Monta a partida (padrão: `setupMatch` do motor). Os testes trocam para começar de um estado
   * preparado (um suspeito colado, um mapa com Modo Corrida).
   */
  readonly setupMatch?: typeof setupMatch;
}

interface Player {
  readonly id: string;
  name: string;
  readonly token: string;
  conn: ConnId | null;
}

interface Match {
  state: GameState;
  readonly world: MatchWorld;
  /** Sequência da última leva transmitida. */
  seq: number;
  /** O agente da vez já rolou nesta vez. */
  rolled: boolean;
}

export class Room {
  private players: Player[] = [];
  private host = '';
  private captain: AgentId | null = null;
  private readonly agents = new Map<AgentId, { owner: string | null; points: Stats }>(
    AGENTS.map((a) => [a, { owner: null, points: ZERO_STATS }]),
  );
  private match: Match | null = null;
  /** Desde quando ninguém está conectado (`null`: tem gente). */
  emptySince: number | null;

  constructor(
    readonly code: string,
    private mapId: string,
    private readonly opts: RoomOptions,
    now: number,
  ) {
    this.emptySince = now;
  }

  get phase(): 'lobby' | 'playing' {
    return this.match ? 'playing' : 'lobby';
  }

  /** Estado da partida (para testes e para o painel de saúde). */
  get state(): GameState | null {
    return this.match?.state ?? null;
  }

  get playerCount(): number {
    return this.players.length;
  }

  get connectedCount(): number {
    return this.players.filter((p) => p.conn !== null).length;
  }

  /**
   * Alguém entra pela conexão `conn`. Com o `token` de um jogador da sala, volta no lugar dele
   * (a conexão antiga, se ainda aberta, é fechada). Devolve o id do jogador (ou `null` se não
   * entrou) e o que mandar.
   */
  join(conn: ConnId, name: string, token?: string): { playerId: string | null; out: Out[] } {
    const back = token ? this.players.find((p) => p.token === token) : undefined;
    const out: Out[] = [];
    let player: Player;
    if (back) {
      if (back.conn !== null && back.conn !== conn) {
        out.push({ to: back.conn, msg: { t: 'closed', reason: 'replaced' }, close: true });
      }
      back.conn = conn;
      back.name = name;
      player = back;
    } else {
      if (this.match) return this.refuse(conn, 'in-progress', 'a partida já começou');
      if (this.players.length >= MAX_PLAYERS)
        return this.refuse(conn, 'room-full', 'a sala está cheia');
      player = { id: this.opts.makeId(), name, token: this.opts.makeToken(), conn };
      this.players.push(player);
      if (!this.host) this.host = player.id;
    }
    this.emptySince = null;
    out.push({
      to: conn,
      msg: {
        t: 'welcome',
        v: PROTOCOL_VERSION,
        code: this.code,
        playerId: player.id,
        token: player.token,
      },
    });
    if (back)
      out.push(...this.toOthers(player.id, { t: 'presence', player: player.id, connected: true }));
    out.push(...this.lobbyToAll());
    if (this.match) out.push({ to: conn, msg: this.snapshot() });
    return { playerId: player.id, out };
  }

  /** A conexão caiu (sem `leave`): o jogador continua na sala, desconectado. */
  drop(conn: ConnId, now: number): Out[] {
    const p = this.players.find((x) => x.conn === conn);
    if (!p) return [];
    p.conn = null;
    if (!this.connectedCount) this.emptySince = now;
    return [
      ...this.toOthers(p.id, { t: 'presence', player: p.id, connected: false }),
      ...this.lobbyToAll(),
    ];
  }

  /** Fecha a sala: avisa e desconecta todos. */
  close(reason: 'expired' | 'shutdown'): Out[] {
    return this.connected().map((p) => ({
      to: p.conn!,
      msg: { t: 'closed', reason },
      close: true,
    }));
  }

  /** Uma mensagem (já conferida) de um jogador da sala. */
  handle(conn: ConnId, msg: ClientMessage, now: number): Out[] {
    const p = this.players.find((x) => x.conn === conn);
    if (!p) return [];
    const no = (reason: string, id?: number): Out[] => [
      { to: conn, msg: { t: 'rejected', reason, ref: msg.t, ...(id !== undefined ? { id } : {}) } },
    ];
    switch (msg.t) {
      case 'ping':
        return [{ to: conn, msg: { t: 'pong', at: msg.at } }];
      case 'resync':
        return [
          { to: conn, msg: this.match ? this.snapshot() : { t: 'lobby', lobby: this.view() } },
        ];
      case 'leave':
        return this.leave(p, now);
      case 'create':
      case 'join':
        return no('já está numa sala');
      case 'intent':
        return this.intent(p, msg.id, msg.intent, no);
    }
    // daqui para baixo: só na sala de espera
    if (this.match) return no('a partida já começou');
    const slot = 'agent' in msg && msg.agent ? this.agents.get(msg.agent) : undefined;
    switch (msg.t) {
      case 'pick':
        if (slot!.owner && slot!.owner !== p.id)
          return no(`${msg.agent} já é de ${this.nameOf(slot!.owner)}`);
        slot!.owner = p.id;
        return this.lobbyToAll();
      case 'release':
        if (slot!.owner !== p.id) return no(`${msg.agent} não é seu`);
        slot!.owner = null;
        return this.lobbyToAll();
      case 'loadout': {
        if (this.controllerOf(msg.agent) !== p.id) return no(`${msg.agent} não é seu`);
        const why = pointsProblem(msg.points, classBaseStats(classOf(msg.agent, this.captain)));
        if (why) return no(why);
        slot!.points = msg.points;
        return this.lobbyToAll();
      }
      case 'captain':
        if (this.actingHost() !== p.id) return no('só o dono da sala escolhe o Capitão');
        this.captain = msg.agent;
        return this.lobbyToAll();
      case 'map':
        if (this.actingHost() !== p.id) return no('só o dono da sala escolhe o mapa');
        if (!findMap(msg.mapId)) return no(`mapa desconhecido: ${msg.mapId}`);
        this.mapId = msg.mapId;
        return this.lobbyToAll();
      case 'start':
        return this.start(p, no);
    }
  }

  // ---------- partida ----------

  private start(p: Player, no: (reason: string) => Out[]): Out[] {
    if (this.actingHost() !== p.id) return no('só o dono da sala começa a partida');
    const setup = (this.opts.setupMatch ?? setupMatch)({
      mapId: this.mapId,
      captain: this.captain,
      points: Object.fromEntries([...this.agents].map(([a, s]) => [a, s.points])),
    });
    if ('error' in setup) return no(setup.error);
    // os agentes que ninguém pegou ficam com o dono da sala
    for (const slot of this.agents.values()) slot.owner ??= this.host;
    this.match = { state: setup.state, world: setup.world, seq: 0, rolled: false };
    return [...this.lobbyToAll(), ...this.toAll(this.snapshot())];
  }

  private intent(
    p: Player,
    id: number,
    intent: Extract<ClientMessage, { t: 'intent' }>['intent'],
    no: (reason: string, id?: number) => Out[],
  ): Out[] {
    const m = this.match;
    if (!m) return no('a partida ainda não começou', id);
    const busy = intentWaitProblem(m.state, intent);
    if (busy) return no(this.withPlayer(busy, m.state), id);
    const agent = intentAgent(m.state, intent);
    const controller = this.controllerOf(agent as AgentId);
    if (controller !== p.id) {
      const owner = this.agents.get(agent as AgentId)?.owner;
      const who = `${agent}${owner ? ` (${this.nameOf(owner)})` : ''}`;
      const answer = (Object.values(CHASE_INTENT_FOR) as string[]).includes(intent.type);
      return no(answer ? `quem responde é ${who}` : `é a vez de ${who}`, id);
    }
    const why = intentTurnProblem(intent, m.rolled);
    if (why) return no(why, id);
    const res = resolveIntent(m.state, m.world, intent, this.opts.rng);
    if ('error' in res) return no(res.error, id);
    const out = this.commit(
      res.actions,
      { kind: 'intent', player: p.id, id, intent },
      intent.type === 'roll',
    );
    return [...out, ...this.drive(res.enemyTurn)];
  }

  /**
   * Conduz os passos do motor (voz de prisão e turno inimigo), uma leva por passo, até ele não
   * ter mais o que fazer ou esperar um jogador. `startTurn`: a intenção abriu o turno inimigo
   * (a primeira leva é só `startEnemyTurn`).
   */
  private drive(startTurn: boolean): Out[] {
    const m = this.match!;
    const out: Out[] = [];
    let start = startTurn;
    for (let i = 0; i < MAX_ENEMY_STEPS; i++) {
      if (start) {
        out.push(...this.commit([{ type: 'startEnemyTurn' }], ENEMY_STEP, false));
        start = false;
      }
      const step = resolveEnemyStep(m.state, m.world, this.opts.rng);
      if (!step || 'error' in step) break;
      out.push(...this.commit(step.actions, ENEMY_STEP, false));
      start = step.enemyTurn;
    }
    return out;
  }

  /** Aplica uma leva (conferindo cada ação de novo) e transmite a todos com a próxima sequência. */
  private commit(
    actions: readonly GameAction[],
    cause: Extract<ServerMessage, { t: 'actions' }>['cause'],
    rolled: boolean,
  ): Out[] {
    const m = this.match!;
    const applied: GameAction[] = [];
    for (const a of actions) {
      if (validateAction(m.state, a)) break;
      m.state = applyAction(m.state, a);
      applied.push(a);
    }
    if (rolled) m.rolled = true;
    if (applied.some((a) => a.type === 'nextAgent' || a.type === 'setActive')) m.rolled = false;
    m.seq++;
    return this.toAll({ t: 'actions', seq: m.seq, actions: applied, cause, rolled: m.rolled });
  }

  /** O motivo da espera com o nome de quem joga com o agente esperado. */
  private withPlayer(reason: string, state: GameState): string {
    const agent = waitingAgent(state);
    if (!agent) return reason;
    const controller = this.controllerOf(agent as AgentId);
    return controller ? `${reason} (${this.nameOf(controller)})` : reason;
  }

  private snapshot(): ServerMessage {
    const m = this.match!;
    return { t: 'snapshot', seq: m.seq, mapId: this.mapId, state: m.state, rolled: m.rolled };
  }

  // ---------- jogadores ----------

  private leave(p: Player, now: number): Out[] {
    const out: Out[] = [{ to: p.conn!, msg: { t: 'closed', reason: 'left' }, close: true }];
    this.players = this.players.filter((x) => x !== p);
    if (this.host === p.id) this.host = this.players[0]?.id ?? '';
    for (const slot of this.agents.values()) {
      // na espera, o agente fica livre; na partida, passa para o dono da sala
      if (slot.owner === p.id) slot.owner = this.match ? this.host || null : null;
    }
    if (!this.connectedCount) this.emptySince = now;
    return [...out, ...this.lobbyToAll()];
  }

  /** Quem faz as vezes de dono da sala agora: o dono, ou o primeiro conectado se ele caiu. */
  private actingHost(): string | null {
    const host = this.players.find((p) => p.id === this.host);
    if (host?.conn !== null && host) return host.id;
    return this.connected()[0]?.id ?? null;
  }

  /** Quem joga com o agente agora (ver o comentário do módulo). */
  private controllerOf(agent: AgentId): string | null {
    const owner = this.agents.get(agent)?.owner;
    const p = owner ? this.players.find((x) => x.id === owner) : undefined;
    if (p && p.conn !== null) return p.id;
    return this.actingHost();
  }

  private connected(): Player[] {
    return this.players.filter((p) => p.conn !== null);
  }

  private nameOf(id: string): string {
    return this.players.find((p) => p.id === id)?.name ?? id;
  }

  view(): LobbyView {
    return {
      code: this.code,
      phase: this.phase,
      host: this.actingHost() ?? this.host,
      mapId: this.mapId,
      captain: this.captain,
      players: this.players.map((p) => ({ id: p.id, name: p.name, connected: p.conn !== null })),
      agents: Object.fromEntries(
        [...this.agents].map(([a, s]) => [
          a,
          { owner: s.owner, controller: this.controllerOf(a), points: s.points },
        ]),
      ) as LobbyView['agents'],
    };
  }

  private toAll(msg: ServerMessage): Out[] {
    return this.connected().map((p) => ({ to: p.conn!, msg }));
  }

  private toOthers(id: string, msg: ServerMessage): Out[] {
    return this.connected()
      .filter((p) => p.id !== id)
      .map((p) => ({ to: p.conn!, msg }));
  }

  private lobbyToAll(): Out[] {
    return this.toAll({ t: 'lobby', lobby: this.view() });
  }

  private refuse(
    conn: ConnId,
    code: 'in-progress' | 'room-full',
    reason: string,
  ): { playerId: null; out: Out[] } {
    return { playerId: null, out: [{ to: conn, msg: { t: 'error', code, reason } }] };
  }
}
