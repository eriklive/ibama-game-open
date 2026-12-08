/**
 * Protocolo do multiplayer (ver `docs/multiplayer.md`): mensagens JSON trocadas por WebSocket
 * entre o cliente (`net-client.ts`) e o servidor (`server/`). Puro: sem Angular, sem DOM, sem
 * Node. Toda mensagem tem o campo `t` (o tipo); as que abrem a conversa (`create`, `join`) levam
 * `v`, a versão do protocolo, e o servidor recusa versão diferente.
 *
 * Quem recebe nunca confia em quem mandou: `parseClientMessage` (no servidor) e
 * `parseServerMessage` (no cliente) conferem tamanho, formato e campos e montam um objeto novo,
 * só com o que conhecem.
 */
import type { GameAction } from '../engine';
import { EnemyWait, waitingFor } from '../engine/enemy-step';
import { INTENT_TYPES, waitingAgent, type GameIntent } from '../engine/intent';
import type { GameState } from '../engine/state';
import { STAT_KEYS, Stats } from '../stats';

/** Muda quando uma mensagem muda de formato: cliente e servidor precisam da mesma. */
export const PROTOCOL_VERSION = 1;

/** Tamanho máximo de uma mensagem do cliente (bytes do texto JSON). */
export const MAX_CLIENT_MESSAGE = 16 * 1024;
/** Tamanho máximo de uma mensagem do servidor (o snapshot é a maior). */
export const MAX_SERVER_MESSAGE = 1024 * 1024;

/** Jogadores por sala. */
export const MAX_PLAYERS = 3;

/** Os agentes que os jogadores pegam, na ordem da vez. */
export const AGENTS = ['helena', 'davi', 'iara'] as const;
export type AgentId = (typeof AGENTS)[number];
export const isAgent = (v: unknown): v is AgentId => AGENTS.includes(v as AgentId);

/** Letras do código da sala: sem as que se confundem (0/O, 1/I/L). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;
/** Normaliza o que o jogador digitou: maiúsculas, sem espaço nem traço. */
export const normalizeRoomCode = (raw: string): string => raw.toUpperCase().replace(/[\s-]/g, '');
export const isRoomCode = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length === ROOM_CODE_LENGTH &&
  [...v].every((c) => ROOM_CODE_ALPHABET.includes(c));

export const MAX_NAME_LENGTH = 20;
/** Caminho do WebSocket no servidor do jogo. */
export const WS_PATH = '/ws';

// ---------- mensagens ----------

/** Cliente → servidor. */
export type ClientMessage =
  /** Cria uma sala (quem cria é o dono). */
  | { readonly t: 'create'; readonly v: number; readonly name: string; readonly mapId?: string }
  /** Entra na sala `code`; com `token`, volta no lugar de antes (reconexão). */
  | {
      readonly t: 'join';
      readonly v: number;
      readonly code: string;
      readonly name: string;
      readonly token?: string;
    }
  /** Pega um agente livre (sala de espera). */
  | { readonly t: 'pick'; readonly agent: AgentId }
  /** Solta um agente seu. */
  | { readonly t: 'release'; readonly agent: AgentId }
  /** Muda a escalação (os pontos da ficha) de um agente seu. */
  | { readonly t: 'loadout'; readonly agent: AgentId; readonly points: Stats }
  /** Dono da sala: escolhe o Capitão (`null`: ninguém). */
  | { readonly t: 'captain'; readonly agent: AgentId | null }
  /** Dono da sala: escolhe o mapa. */
  | { readonly t: 'map'; readonly mapId: string }
  /** Dono da sala: começa a partida (os agentes sem dono ficam com ele). */
  | { readonly t: 'start' }
  /** Uma intenção na partida; `id` volta na recusa, para o cliente saber qual foi. */
  | { readonly t: 'intent'; readonly id: number; readonly intent: GameIntent }
  /** Pede o estado inteiro de novo (perdeu alguma sequência). */
  | { readonly t: 'resync' }
  /** Sai da sala de vez (o token deixa de valer). */
  | { readonly t: 'leave' }
  | { readonly t: 'ping'; readonly at: number };

export type ClientMessageType = ClientMessage['t'];

/** Um jogador na sala. */
export interface PlayerView {
  readonly id: string;
  readonly name: string;
  readonly connected: boolean;
}

/** Um agente na sala: quem pegou, quem joga com ele agora e a escalação. */
export interface AgentSlot {
  /** Quem pegou o agente (`null`: livre; ao começar, fica com o dono da sala). */
  readonly owner: string | null;
  /**
   * Quem joga com ele agora: o dono dele; se ele caiu, o dono da sala; se o dono da sala também
   * caiu, outro jogador conectado. `null` se ninguém pode.
   */
  readonly controller: string | null;
  /** Pontos da ficha (escalação). */
  readonly points: Stats;
}

/** Estado da sala de espera (e de quem é cada agente durante a partida). */
export interface LobbyView {
  readonly code: string;
  readonly phase: 'lobby' | 'playing';
  /** Dono da sala (quem criou; se sair, o próximo que entrou). */
  readonly host: string;
  readonly mapId: string;
  readonly captain: AgentId | null;
  /** Na ordem em que entraram. */
  readonly players: readonly PlayerView[];
  readonly agents: Readonly<Record<AgentId, AgentSlot>>;
}

/** Motivos de erro que encerram a tentativa (não adianta reconectar). */
export type FatalError = 'version' | 'room-not-found' | 'room-full' | 'in-progress' | 'server-full';

/** Servidor → cliente. */
export type ServerMessage =
  /** Entrou na sala: guarde o `token` para voltar se a conexão cair. */
  | {
      readonly t: 'welcome';
      readonly v: number;
      readonly code: string;
      readonly playerId: string;
      readonly token: string;
    }
  | { readonly t: 'lobby'; readonly lobby: LobbyView }
  /**
   * O estado inteiro da partida (no começo e ao voltar/ressincronizar). `seq` é a sequência da
   * última leva de ações já incluída; `rolled`, se o agente da vez já rolou.
   */
  | {
      readonly t: 'snapshot';
      readonly seq: number;
      readonly mapId: string;
      readonly state: GameState;
      readonly rolled: boolean;
    }
  /**
   * Uma leva de ações resolvidas, para todos aplicarem em ordem. `seq` cresce de 1 em 1; se
   * pular, peça `resync`. `cause`: a intenção de um jogador (com o `id` dela) ou o turno inimigo.
   */
  | {
      readonly t: 'actions';
      readonly seq: number;
      readonly actions: readonly GameAction[];
      readonly cause:
        | {
            readonly kind: 'intent';
            readonly player: string;
            readonly id: number;
            readonly intent: GameIntent;
          }
        | { readonly kind: 'enemyTurn' };
      readonly rolled: boolean;
    }
  /** A mensagem foi recusada (`id` da intenção, se era uma). A partida segue. */
  | {
      readonly t: 'rejected';
      readonly reason: string;
      readonly ref?: ClientMessageType;
      readonly id?: number;
    }
  /** Erro que encerra a tentativa de entrar (ver `FatalError`). */
  | { readonly t: 'error'; readonly code: FatalError; readonly reason: string }
  /** Um jogador caiu ou voltou. */
  | { readonly t: 'presence'; readonly player: string; readonly connected: boolean }
  /** A sala acabou (ou esta conexão foi substituída por outra do mesmo jogador). */
  | { readonly t: 'closed'; readonly reason: 'expired' | 'replaced' | 'left' | 'shutdown' }
  | { readonly t: 'pong'; readonly at: number };

export type ServerMessageType = ServerMessage['t'];

/** O que o servidor espera, de quem: a espera do motor, o agente e o jogador que responde. */
export interface PendingAnswer {
  readonly wait: EnemyWait;
  readonly agent: string;
  /** Quem joga com o agente agora (`AgentSlot.controller`); `null` se ninguém pode. */
  readonly player: string | null;
}

/**
 * O que o servidor espera agora, de quem, derivado só do estado e da sala (não há mensagem
 * própria para isso): o turno inimigo ou a voz de prisão parados no "Perseguir?" (`oferta`), na
 * escolha de alvo (`alvo`) ou no resultado da corrida (`corrida`). `null`: ninguém. Quem é o
 * `player` manda a intenção de `CHASE_INTENT_FOR[wait]`; os outros só assistem.
 */
export function pendingAnswer(state: GameState, lobby: LobbyView | null): PendingAnswer | null {
  const wait = waitingFor(state);
  const agent = waitingAgent(state);
  if (!wait || !agent) return null;
  return { wait, agent, player: (isAgent(agent) && lobby?.agents[agent].controller) || null };
}

// ---------- validação ----------

export type Parsed<T> =
  { readonly ok: true; readonly msg: T } | { readonly ok: false; readonly reason: string };

const bad = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const good = <T>(msg: T): { ok: true; msg: T } => ({ ok: true, msg });

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const isInt = (v: unknown, max = 1e9): v is number =>
  typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= max;
const isStr = (v: unknown, max = 64): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= max;
const isHexLike = (v: unknown): v is { col: number; row: number } =>
  isObj(v) && isInt(v['col'], 10_000) && isInt(v['row'], 10_000);

/** Nome de jogador limpo (sem controle, espaços juntos, até `MAX_NAME_LENGTH`), ou `null`. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const name = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return name ? [...name].slice(0, MAX_NAME_LENGTH).join('') : null;
}

/** Pontos da ficha só com o formato (inteiros de 0 a 5); a regra completa é `pointsProblem`. */
function parsePoints(v: unknown): Stats | null {
  if (!isObj(v)) return null;
  if (Object.keys(v).some((k) => !STAT_KEYS.includes(k as never))) return null;
  const out: Record<string, number> = {};
  for (const k of STAT_KEYS) {
    const n = v[k] ?? 0;
    if (!isInt(n, 5) || n < 0) return null;
    out[k] = n;
  }
  return out as Stats;
}

/** Uma intenção com o formato certo (um objeto novo, só com os campos dela), ou o motivo. */
export function parseIntent(v: unknown): Parsed<GameIntent> {
  if (!isObj(v) || !INTENT_TYPES.includes(v['type'] as never)) return bad('intenção desconhecida');
  const type = v['type'] as GameIntent['type'];
  switch (type) {
    case 'move':
      return isHexLike(v['to'])
        ? good({ type, to: { col: v['to'].col, row: v['to'].row } })
        : bad('destino inválido');
    case 'rally':
      return isHexLike(v['at'])
        ? good({ type, at: { col: v['at'].col, row: v['at'].row } })
        : bad('ponto de encontro inválido');
    case 'door': {
      const action = v['action'];
      if (!isStr(v['door'], 32)) return bad('porta inválida');
      if (action !== 'abrir' && action !== 'pick' && action !== 'arrombar')
        return bad('ação de porta inválida');
      return good({ type, door: v['door'], action });
    }
    case 'startTalk':
      return isStr(v['enemy']) ? good({ type, enemy: v['enemy'] }) : bad('suspeito inválido');
    case 'ask':
      return isStr(v['key']) ? good({ type, key: v['key'] }) : bad('pergunta inválida');
    case 'take':
      return isStr(v['item']) ? good({ type, item: v['item'] }) : bad('item inválido');
    case 'burn':
      return isStr(v['target']) ? good({ type, target: v['target'] }) : bad('alvo inválido');
    case 'enterMachine':
      return isStr(v['machine']) ? good({ type, machine: v['machine'] }) : bad('máquina inválida');
    case 'pickChaser':
      return v['agent'] === null || isAgent(v['agent'])
        ? good({ type, agent: v['agent'] as AgentId | null })
        : bad('agente inválido');
    case 'pickTarget':
      return v['enemy'] === null || isStr(v['enemy'])
        ? good({ type, enemy: v['enemy'] as string | null })
        : bad('suspeito inválido');
    case 'chaseResult': {
      const result = v['result'];
      if (result !== 'agarrou' && result !== 'fugiu') return bad('resultado da corrida inválido');
      const { agentAt, enemyAt } = v;
      if (!isInt(agentAt, 10_000) || !isInt(enemyAt, 10_000) || agentAt < 0 || enemyAt < 0)
        return bad('posições da corrida inválidas');
      return good({ type, result, agentAt, enemyAt });
    }
    default:
      return good({ type } as GameIntent);
  }
}

/** Confere uma mensagem que chegou do cliente (texto cru do WebSocket). */
export function parseClientMessage(raw: unknown): Parsed<ClientMessage> {
  if (typeof raw !== 'string') return bad('mensagem não é texto');
  if (raw.length > MAX_CLIENT_MESSAGE) return bad('mensagem grande demais');
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return bad('JSON inválido');
  }
  if (!isObj(v) || typeof v['t'] !== 'string') return bad('mensagem sem tipo');
  switch (v['t']) {
    case 'create': {
      if (!isInt(v['v'])) return bad('versão ausente');
      const name = cleanName(v['name']);
      if (!name) return bad('nome inválido');
      if (v['mapId'] !== undefined && !isStr(v['mapId'])) return bad('mapa inválido');
      return good({
        t: 'create',
        v: v['v'],
        name,
        ...(v['mapId'] ? { mapId: v['mapId'] as string } : {}),
      });
    }
    case 'join': {
      if (!isInt(v['v'])) return bad('versão ausente');
      const code = typeof v['code'] === 'string' ? normalizeRoomCode(v['code']) : '';
      if (!isRoomCode(code)) return bad('código de sala inválido');
      const name = cleanName(v['name']);
      if (!name) return bad('nome inválido');
      if (v['token'] !== undefined && !isStr(v['token'], 128)) return bad('token inválido');
      return good({
        t: 'join',
        v: v['v'],
        code,
        name,
        ...(v['token'] ? { token: v['token'] as string } : {}),
      });
    }
    case 'pick':
    case 'release':
      return isAgent(v['agent']) ? good({ t: v['t'], agent: v['agent'] }) : bad('agente inválido');
    case 'loadout': {
      if (!isAgent(v['agent'])) return bad('agente inválido');
      const points = parsePoints(v['points']);
      return points ? good({ t: 'loadout', agent: v['agent'], points }) : bad('ficha inválida');
    }
    case 'captain':
      return v['agent'] === null || isAgent(v['agent'])
        ? good({ t: 'captain', agent: v['agent'] as AgentId | null })
        : bad('capitão inválido');
    case 'map':
      return isStr(v['mapId']) ? good({ t: 'map', mapId: v['mapId'] }) : bad('mapa inválido');
    case 'start':
    case 'resync':
    case 'leave':
      return good({ t: v['t'] });
    case 'intent': {
      if (!isInt(v['id']) || (v['id'] as number) < 0) return bad('id da intenção inválido');
      const intent = parseIntent(v['intent']);
      return intent.ok ? good({ t: 'intent', id: v['id'] as number, intent: intent.msg }) : intent;
    }
    case 'ping':
      return isInt(v['at'], Number.MAX_SAFE_INTEGER)
        ? good({ t: 'ping', at: v['at'] as number })
        : bad('ping inválido');
    default:
      return bad(`tipo desconhecido: ${String(v['t']).slice(0, 20)}`);
  }
}

const SERVER_TYPES: readonly ServerMessageType[] = [
  'welcome',
  'lobby',
  'snapshot',
  'actions',
  'rejected',
  'error',
  'presence',
  'closed',
  'pong',
];

/**
 * Confere uma mensagem que chegou do servidor. O servidor é a autoridade, então a conferência é
 * de formato (tipo conhecido, campos principais), não de regra: o estado e as ações são do motor.
 */
export function parseServerMessage(raw: unknown): Parsed<ServerMessage> {
  if (typeof raw !== 'string') return bad('mensagem não é texto');
  if (raw.length > MAX_SERVER_MESSAGE) return bad('mensagem grande demais');
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return bad('JSON inválido');
  }
  if (!isObj(v) || !SERVER_TYPES.includes(v['t'] as ServerMessageType))
    return bad('tipo desconhecido');
  switch (v['t'] as ServerMessageType) {
    case 'welcome':
      if (!isStr(v['playerId']) || !isStr(v['token'], 128) || !isRoomCode(v['code']))
        return bad('welcome inválido');
      break;
    case 'lobby':
      if (!isObj(v['lobby']) || !isRoomCode(v['lobby']['code'])) return bad('sala inválida');
      break;
    case 'snapshot':
      if (!isInt(v['seq']) || !isObj(v['state']) || !isStr(v['mapId']))
        return bad('snapshot inválido');
      break;
    case 'actions':
      if (!isInt(v['seq']) || !Array.isArray(v['actions']) || !isObj(v['cause']))
        return bad('ações inválidas');
      break;
    case 'rejected':
    case 'error':
      if (typeof v['reason'] !== 'string') return bad('recusa sem motivo');
      break;
  }
  return good(v as unknown as ServerMessage);
}

/** Serializa para mandar (do lado que for). */
export const encode = (msg: ClientMessage | ServerMessage): string => JSON.stringify(msg);
