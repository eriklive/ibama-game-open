import { Injectable, computed, signal } from '@angular/core';
import { GameAction, GameState, applyAction } from '../engine';
import type { GameIntent } from '../engine/intent';
import type { Stats } from '../stats';
import { NetClient, NetEvents, NetSession, NetStatus, SocketLike } from './net-client';
import { AgentId, LobbyView, ServerMessage } from './protocol';
import { SERVER_URL_KEY, serverUrl } from './server-url';

/**
 * O multiplayer para as telas: uma casca fina com signals em volta do `NetClient` (que faz o
 * trabalho e é testado sem Angular). Ainda não está ligado a nenhuma tela; ver
 * `docs/multiplayer.md` ("O que falta ligar") para como a sala de espera e a tela do jogo usam.
 *
 * - `lobby`, `session`, `status`: a sala de espera e a conexão;
 * - `state`: o estado da partida já com as levas aplicadas (`snapshot` + `actions`), e `rolled`;
 * - `onActions`: cada leva, para a tela animar (o `state` já mudou quando ela chega);
 * - `onSnapshot`: o estado inteiro chegou (começo, volta, ressincronização): redesenhe tudo.
 *
 * Servidor: a mesma origem da página, ou o configurado em `localStorage['ibama.servidor']` /
 * `configure()` (modo online).
 */
@Injectable({ providedIn: 'root' })
export class NetService {
  private client: NetClient | null = null;
  /** Servidor escolhido nesta página (`configure`); sem ele, o guardado ou a mesma origem. */
  private configured: string | null = null;

  readonly status = signal<NetStatus>('idle');
  readonly session = signal<NetSession | null>(null);
  readonly lobby = signal<LobbyView | null>(null);
  /** Mapa da partida em andamento (vem no snapshot). */
  readonly mapId = signal<string | null>(null);
  /** Estado da partida (o snapshot mais as levas aplicadas); `null` fora de partida. */
  readonly state = signal<GameState | null>(null);
  /** O agente da vez já rolou nesta vez. */
  readonly rolled = signal(false);
  readonly lastRejected = signal<Extract<ServerMessage, { t: 'rejected' }> | null>(null);
  readonly lastError = signal<Extract<ServerMessage, { t: 'error' }> | null>(null);
  readonly latency = signal<number | null>(null);
  /** A sala fechou (`left`, `expired`, `shutdown`, `replaced`): para a tela explicar por quê. */
  readonly lastClosed = signal<Extract<ServerMessage, { t: 'closed' }> | null>(null);

  readonly connected = computed(() => this.status() === 'open');
  /** Sou o dono da sala (posso escolher mapa e Capitão e começar). */
  readonly isHost = computed(
    () => !!this.session() && this.lobby()?.host === this.session()?.playerId,
  );
  /** Agentes com que eu jogo agora (os meus, mais os de quem caiu, se eu for o dono). */
  readonly myAgents = computed<AgentId[]>(() => {
    const me = this.session()?.playerId;
    const lobby = this.lobby();
    if (!me || !lobby) return [];
    return (Object.keys(lobby.agents) as AgentId[]).filter(
      (a) => lobby.agents[a].controller === me,
    );
  });

  private readonly actionHandlers = new Set<(m: NetEvents['actions'], before: GameState) => void>();
  private readonly snapshotHandlers = new Set<(m: NetEvents['snapshot']) => void>();
  private readonly rejectedHandlers = new Set<(m: NetEvents['rejected']) => void>();
  /** Por que a sala fechou (`closed`), até a próxima sala. */
  readonly closedReason = signal<Extract<ServerMessage, { t: 'closed' }>['reason'] | null>(null);

  /** Troca o servidor (modo online). Vazio volta para a mesma origem da página. */
  configure(url: string | null): void {
    try {
      if (url) localStorage.setItem(SERVER_URL_KEY, url);
      else localStorage.removeItem(SERVER_URL_KEY);
    } catch {
      // sem armazenamento: vale só para a próxima conexão desta página
    }
    this.configured = url;
  }

  /** URL do WebSocket que vai ser usada. */
  url(): string {
    let stored: string | null = this.configured;
    try {
      stored ??= localStorage.getItem(SERVER_URL_KEY);
    } catch {
      // idem
    }
    return serverUrl(location, stored);
  }

  createRoom(name: string, mapId?: string): void {
    this.ensure().createRoom(name, mapId);
  }

  joinRoom(code: string, name: string): void {
    this.ensure().joinRoom(code, name);
  }

  /** Volta para a sala da visita anterior; `false` se não há. */
  resume(): boolean {
    return this.ensure().resume();
  }

  /** A sala guardada, para oferecer "voltar à sala". */
  storedSession(): { code: string; name: string } | null {
    const s = this.ensure().storedSession();
    return s && { code: s.code, name: s.name };
  }

  pick(agent: AgentId): void {
    this.client?.pick(agent);
  }

  release(agent: AgentId): void {
    this.client?.release(agent);
  }

  setLoadout(agent: AgentId, points: Stats): void {
    this.client?.setLoadout(agent, points);
  }

  setCaptain(agent: AgentId | null): void {
    this.client?.setCaptain(agent);
  }

  setMap(mapId: string): void {
    this.client?.setMap(mapId);
  }

  start(): void {
    this.client?.start();
  }

  /** Manda uma intenção; devolve o `id` (volta em `lastRejected` ou na `cause` da leva). */
  sendIntent(intent: GameIntent): number {
    return this.client ? this.client.sendIntent(intent) : -1;
  }

  resync(): void {
    this.client?.resync();
  }

  leave(): void {
    this.client?.leave();
    this.reset();
  }

  /** Fecha a conexão sem sair da sala (o token fica: `resume()` volta depois). */
  close(): void {
    this.client?.close();
    this.reset();
  }

  /** Cada leva de ações (com o estado de antes, para animar a partir dele). */
  onActions(fn: (m: NetEvents['actions'], before: GameState) => void): () => void {
    this.actionHandlers.add(fn);
    return () => this.actionHandlers.delete(fn);
  }

  /** O estado inteiro chegou. */
  onSnapshot(fn: (m: NetEvents['snapshot']) => void): () => void {
    this.snapshotHandlers.add(fn);
    return () => this.snapshotHandlers.delete(fn);
  }

  /** Uma mensagem (ou intenção) recusada pelo servidor. */
  onRejected(fn: (m: NetEvents['rejected']) => void): () => void {
    this.rejectedHandlers.add(fn);
    return () => this.rejectedHandlers.delete(fn);
  }

  private reset(): void {
    this.lobby.set(null);
    this.state.set(null);
    this.mapId.set(null);
    this.rolled.set(false);
    this.session.set(null);
  }

  private ensure(): NetClient {
    if (this.client) return this.client;
    const storage = (() => {
      try {
        return localStorage;
      } catch {
        return undefined;
      }
    })();
    // o WebSocket do navegador tem o formato de `SocketLike` (os handlers recebem `Event`s)
    const socket = (u: string) => new WebSocket(u) as unknown as SocketLike;
    const c = new NetClient({ url: () => this.url(), socket, storage });
    // o serviço vive o app inteiro: ninguém precisa parar de escutar
    c.on('status', (s) => this.status.set(s));
    c.on('welcome', (s) => this.session.set(s));
    c.on('lobby', (l) => this.lobby.set(l));
    c.on('snapshot', (m) => {
      this.mapId.set(m.mapId);
      this.state.set(m.state);
      this.rolled.set(m.rolled);
      for (const fn of this.snapshotHandlers) fn(m);
    });
    c.on('actions', (m) => {
      const before = this.state();
      if (!before) return;
      this.state.set(m.actions.reduce<GameState>((s, a: GameAction) => applyAction(s, a), before));
      this.rolled.set(m.rolled);
      for (const fn of this.actionHandlers) fn(m, before);
    });
    c.on('rejected', (m) => {
      this.lastRejected.set(m);
      for (const fn of this.rejectedHandlers) fn(m);
    });
    c.on('welcome', () => this.closedReason.set(null));
    c.on('error', (m) => {
      this.lastError.set(m);
      this.reset();
    });
    c.on('closed', (m) => {
      this.closedReason.set(m.reason);
      this.lastClosed.set(m);
      this.reset();
    });
    c.on('latency', (ms) => this.latency.set(ms));
    this.client = c;
    return c;
  }
}
