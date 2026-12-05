/**
 * Cliente de rede do multiplayer: fala o protocolo (`protocol.ts`) com o servidor do jogo por
 * WebSocket. Puro (sem Angular): o socket, o armazenamento do token e o relógio são injetados,
 * para testar sem rede. O serviço Angular em volta é `NetService` (`net.service.ts`).
 *
 * O que ele faz sozinho:
 * - abre a conexão e manda o `create`/`join`; depois do `welcome`, guarda o token da sala no
 *   armazenamento (para voltar depois de recarregar a página: `resume()`);
 * - se a conexão cai sem querer, reconecta com recuo (0,5 s, 1 s, 2 s… até 10 s, com um pouco de
 *   sorteio) e entra de novo com o token: o servidor manda o estado inteiro (`snapshot`);
 * - o que for mandado sem conexão fica numa fila e sai depois do `welcome`;
 * - confere a sequência das ações: leva repetida é ignorada; se pular alguma, pede `resync` e
 *   ignora as levas até o `snapshot` chegar;
 * - manda `ping` de tempos em tempos (a latência sai no evento `latency`); sem ouvir nada do
 *   servidor por três pings, derruba a conexão e reconecta.
 *
 * Erros que não adianta repetir (sala que não existe, cheia, versão diferente, sala encerrada)
 * param a reconexão e apagam o token guardado.
 */
import type { GameIntent } from '../engine/intent';
import type { Stats } from '../stats';
import {
  AgentId,
  ClientMessage,
  LobbyView,
  PROTOCOL_VERSION,
  ServerMessage,
  encode,
  parseServerMessage,
} from './protocol';

/** O mínimo de um WebSocket que o cliente usa (o do navegador e o do pacote `ws` servem). */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export type SocketFactory = (url: string) => SocketLike;

/** Onde guardar o token (o `localStorage`/`sessionStorage` do navegador servem). */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface NetClientOptions {
  /** URL do WebSocket (ver `serverUrl` em `server-url.ts`); função: lida a cada conexão. */
  readonly url: string | (() => string);
  readonly socket: SocketFactory;
  /** Sem armazenamento, o token fica só na memória (não volta depois de recarregar). */
  readonly storage?: KeyValueStore;
  readonly clock?: Clock;
  /** Sorteio do recuo da reconexão. */
  readonly random?: () => number;
  /** Recuo da reconexão (ms). */
  readonly backoff?: { readonly min: number; readonly max: number };
  /** Intervalo do ping (ms; 0 desliga). */
  readonly pingMs?: number;
}

/**
 * `idle`: nunca conectou · `connecting`: abrindo · `open`: na sala · `reconnecting`: caiu e está
 * tentando voltar · `closed`: parou (saiu, erro definitivo ou `close()`).
 */
export type NetStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

/** Quem é este jogador na sala. */
export interface NetSession {
  readonly code: string;
  readonly playerId: string;
  readonly token: string;
  readonly name: string;
}

type Msg<T extends ServerMessage['t']> = Extract<ServerMessage, { t: T }>;

export interface NetEvents {
  status: NetStatus;
  /** Entrou (ou voltou) na sala. */
  welcome: NetSession;
  /** A sala de espera mudou (jogadores, agentes, escalação, Capitão, mapa, quem caiu). */
  lobby: LobbyView;
  /** O estado inteiro: a partida começou, ou voltou/ressincronizou. Substitui o que havia. */
  snapshot: Msg<'snapshot'>;
  /** Uma leva de ações, na ordem: aplique com `applyAction` e anime. */
  actions: Msg<'actions'>;
  /** Uma mensagem foi recusada (`id` da intenção, se era uma). */
  rejected: Msg<'rejected'>;
  /** Erro definitivo ao entrar (sala não existe, cheia…). A reconexão parou. */
  error: Msg<'error'>;
  /** Alguém caiu ou voltou. */
  presence: Msg<'presence'>;
  /** A sala acabou para este jogador (saiu, expirou, outra aba entrou no lugar). */
  closed: Msg<'closed'>;
  /** Ida e volta de um ping (ms). */
  latency: number;
}

type Handlers = { [K in keyof NetEvents]: Set<(v: NetEvents[K]) => void> };

const STORAGE_KEY = 'ibama.net.sessao';
const MAX_QUEUE = 100;
const OPEN = 1;

const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export class NetClient {
  private readonly clock: Clock;
  private readonly random: () => number;
  private readonly backoff: { min: number; max: number };
  private readonly pingMs: number;
  private readonly handlers: Handlers = {
    status: new Set(),
    welcome: new Set(),
    lobby: new Set(),
    snapshot: new Set(),
    actions: new Set(),
    rejected: new Set(),
    error: new Set(),
    presence: new Set(),
    closed: new Set(),
    latency: new Set(),
  };
  private socket: SocketLike | null = null;
  /** O que mandar ao abrir cada conexão (`create` na primeira; depois, `join` com o token). */
  private hello: ClientMessage | null = null;
  private queue: ClientMessage[] = [];
  private welcomed = false;
  private attempt = 0;
  private retryTimer: unknown = null;
  private pingTimer: unknown = null;
  private lastHeard = 0;
  private stopped = false;
  private awaitingSnapshot = false;
  private intentId = 0;
  private _status: NetStatus = 'idle';
  private _session: NetSession | null = null;
  private _seq = 0;

  constructor(private readonly opts: NetClientOptions) {
    this.clock = opts.clock ?? realClock;
    this.random = opts.random ?? Math.random;
    this.backoff = { min: opts.backoff?.min ?? 500, max: opts.backoff?.max ?? 10_000 };
    this.pingMs = opts.pingMs ?? 10_000;
  }

  get status(): NetStatus {
    return this._status;
  }

  get session(): NetSession | null {
    return this._session;
  }

  /** Sequência da última leva aplicada. */
  get seq(): number {
    return this._seq;
  }

  /** Escuta um evento; devolve a função que para de escutar. */
  on<K extends keyof NetEvents>(type: K, fn: (v: NetEvents[K]) => void): () => void {
    this.handlers[type].add(fn);
    return () => this.handlers[type].delete(fn);
  }

  /** A sala em que este jogador está (ou a guardada de uma visita anterior, para oferecer "voltar à sala"). */
  storedSession(): { code: string; token: string; name: string } | null {
    const mine = this._session;
    if (mine) return { code: mine.code, token: mine.token, name: mine.name };
    try {
      const raw = this.opts.storage?.getItem(STORAGE_KEY);
      const s = raw ? (JSON.parse(raw) as Partial<NetSession>) : null;
      return s &&
        typeof s.code === 'string' &&
        typeof s.token === 'string' &&
        typeof s.name === 'string'
        ? { code: s.code, token: s.token, name: s.name }
        : null;
    } catch {
      return null;
    }
  }

  /** Cria uma sala (você vira o dono). */
  createRoom(name: string, mapId?: string): void {
    this.begin({ t: 'create', v: PROTOCOL_VERSION, name, ...(mapId ? { mapId } : {}) });
  }

  /** Entra na sala `code`. */
  joinRoom(code: string, name: string): void {
    const stored = this.storedSession();
    const token = stored && stored.code === code ? stored.token : undefined;
    this.begin({ t: 'join', v: PROTOCOL_VERSION, code, name, ...(token ? { token } : {}) });
  }

  /** Volta para a sala guardada (depois de recarregar a página). `false` se não há. */
  resume(): boolean {
    const s = this.storedSession();
    if (!s) return false;
    this.begin({ t: 'join', v: PROTOCOL_VERSION, code: s.code, name: s.name, token: s.token });
    return true;
  }

  pick(agent: AgentId): void {
    this.send({ t: 'pick', agent });
  }

  release(agent: AgentId): void {
    this.send({ t: 'release', agent });
  }

  setLoadout(agent: AgentId, points: Stats): void {
    this.send({ t: 'loadout', agent, points });
  }

  setCaptain(agent: AgentId | null): void {
    this.send({ t: 'captain', agent });
  }

  setMap(mapId: string): void {
    this.send({ t: 'map', mapId });
  }

  start(): void {
    this.send({ t: 'start' });
  }

  /** Manda uma intenção; devolve o `id` dela (volta na recusa e na `cause` das ações). */
  sendIntent(intent: GameIntent): number {
    const id = ++this.intentId;
    this.send({ t: 'intent', id, intent });
    return id;
  }

  /** Pede o estado inteiro de novo. */
  resync(): void {
    this.awaitingSnapshot = true;
    this.send({ t: 'resync' });
  }

  /** Sai da sala de vez: o servidor solta o lugar e o token guardado é apagado. */
  leave(): void {
    if (this.socket?.readyState === OPEN && this.welcomed) this.socket.send(encode({ t: 'leave' }));
    this.forget();
    this.stop();
  }

  /** Fecha a conexão sem sair da sala (o token fica: dá para `resume()` depois). */
  close(): void {
    this.stop();
  }

  // ---------- conexão ----------

  private begin(hello: ClientMessage): void {
    this.teardown();
    this.stopped = false;
    this.hello = hello;
    this.queue = [];
    this.attempt = 0;
    this._seq = 0;
    this.awaitingSnapshot = false;
    this.open();
  }

  private open(): void {
    this.setStatus(this.attempt ? 'reconnecting' : 'connecting');
    this.welcomed = false;
    let socket: SocketLike;
    try {
      const url = this.opts.url;
      socket = this.opts.socket(typeof url === 'function' ? url() : url);
    } catch {
      this.retry();
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket !== socket || !this.hello) return;
      this.lastHeard = this.clock.now();
      socket.send(encode(this.hello));
      this.schedulePing();
    };
    socket.onmessage = (ev) => {
      if (this.socket !== socket) return;
      this.lastHeard = this.clock.now();
      const parsed = parseServerMessage(ev.data);
      if (parsed.ok) this.receive(parsed.msg);
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.clearPing();
      if (this.stopped) return;
      this.retry();
    };
    socket.onerror = () => {
      // o `onclose` vem logo depois e decide
    };
  }

  private retry(): void {
    if (this.stopped) return;
    this.setStatus('reconnecting');
    const wait = Math.min(this.backoff.max, this.backoff.min * 2 ** this.attempt);
    this.attempt++;
    this.retryTimer = this.clock.setTimeout(
      () => {
        this.retryTimer = null;
        if (!this.stopped) this.open();
      },
      wait * (0.75 + this.random() * 0.25),
    );
  }

  private stop(): void {
    this.teardown();
    if (this._status !== 'idle') this.setStatus('closed');
  }

  /** Para tudo (timers, socket) sem mudar o status. */
  private teardown(): void {
    this.stopped = true;
    if (this.retryTimer !== null) this.clock.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.clearPing();
    const s = this.socket;
    this.socket = null;
    if (s && s.readyState <= OPEN) s.close(1000, 'cliente saiu');
  }

  private schedulePing(): void {
    this.clearPing();
    if (!this.pingMs) return;
    this.pingTimer = this.clock.setTimeout(() => {
      this.pingTimer = null;
      const s = this.socket;
      if (!s) return;
      if (this.clock.now() - this.lastHeard > this.pingMs * 3) {
        // o servidor sumiu sem fechar: derruba e reconecta
        this.socket = null;
        s.close(4000, 'sem resposta');
        this.retry();
        return;
      }
      if (s.readyState === OPEN) s.send(encode({ t: 'ping', at: this.clock.now() }));
      this.schedulePing();
    }, this.pingMs);
  }

  private clearPing(): void {
    if (this.pingTimer !== null) this.clock.clearTimeout(this.pingTimer);
    this.pingTimer = null;
  }

  private send(msg: ClientMessage): void {
    if (this.socket?.readyState === OPEN && this.welcomed) {
      this.socket.send(encode(msg));
      return;
    }
    this.queue.push(msg);
    if (this.queue.length > MAX_QUEUE) this.queue.shift();
  }

  // ---------- mensagens do servidor ----------

  private receive(msg: ServerMessage): void {
    switch (msg.t) {
      case 'welcome': {
        const name = this.hello && 'name' in this.hello ? this.hello.name : '';
        this._session = { code: msg.code, playerId: msg.playerId, token: msg.token, name };
        this.hello = { t: 'join', v: PROTOCOL_VERSION, code: msg.code, name, token: msg.token };
        this.remember();
        this.welcomed = true;
        this.attempt = 0;
        this.setStatus('open');
        this.emit('welcome', this._session);
        const queued = this.queue;
        this.queue = [];
        for (const m of queued) this.send(m);
        return;
      }
      case 'snapshot':
        this._seq = msg.seq;
        this.awaitingSnapshot = false;
        this.emit('snapshot', msg);
        return;
      case 'actions':
        if (this.awaitingSnapshot || msg.seq <= this._seq) return;
        if (msg.seq !== this._seq + 1) {
          // perdeu alguma leva: o estado inteiro de novo
          this.resync();
          return;
        }
        this._seq = msg.seq;
        this.emit('actions', msg);
        return;
      case 'error':
        this.forget();
        this.stop();
        this.emit('error', msg);
        return;
      case 'closed':
        // outra aba entrou no lugar: não reconecta (senão as duas ficam se derrubando)
        if (msg.reason !== 'replaced') this.forget();
        this.stop();
        this.emit('closed', msg);
        return;
      case 'pong':
        this.emit('latency', Math.max(0, this.clock.now() - msg.at));
        return;
      case 'lobby':
        this.emit('lobby', msg.lobby);
        return;
      case 'rejected':
        this.emit('rejected', msg);
        return;
      case 'presence':
        this.emit('presence', msg);
        return;
    }
  }

  private remember(): void {
    const s = this._session;
    if (!s) return;
    try {
      this.opts.storage?.setItem(
        STORAGE_KEY,
        JSON.stringify({ code: s.code, token: s.token, name: s.name }),
      );
    } catch {
      // sem armazenamento: fica só na memória
    }
  }

  private forget(): void {
    this._session = null;
    try {
      this.opts.storage?.removeItem(STORAGE_KEY);
    } catch {
      // idem
    }
  }

  private setStatus(s: NetStatus): void {
    if (s === this._status) return;
    this._status = s;
    this.emit('status', s);
  }

  private emit<K extends keyof NetEvents>(type: K, value: NetEvents[K]): void {
    for (const fn of [...this.handlers[type]]) fn(value);
  }
}
