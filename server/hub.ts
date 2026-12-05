/**
 * As salas do servidor, em memória: cria com código curto, acha a sala de cada conexão,
 * confere cada mensagem que chega (`parseClientMessage`) e expira as salas vazias. Puro como a
 * `Room`: recebe texto cru e devolve o que mandar (`Out`); os sockets ficam em `main.ts`.
 */
import { findMap } from '../src/app/game/maps';
import {
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ServerMessage,
  parseClientMessage,
} from '../src/app/game/net/protocol';
import { ConnId, Out, Room, RoomOptions } from './room';

export interface HubOptions extends RoomOptions {
  /** Máximo de salas abertas ao mesmo tempo. */
  readonly maxRooms: number;
  /** Sala sem ninguém conectado por mais que isto (ms) é fechada. */
  readonly idleMs: number;
  /**
   * Sala ainda na espera (sem partida) e sem ninguém conectado fecha antes, depois disto (ms;
   * padrão: 2 minutos, ou `idleMs` se for menor). Quem recarrega a página volta em segundos.
   */
  readonly lobbyIdleMs?: number;
  /** Mapa de quem cria a sala sem escolher. */
  readonly defaultMapId: string;
  /** Sorteio do código da sala (não precisa ser o mesmo dos dados). */
  readonly codeRng: () => number;
}

/** Ver `HubOptions.lobbyIdleMs`. */
export const LOBBY_IDLE_MS = 2 * 60_000;

export class Hub {
  private readonly rooms = new Map<string, Room>();
  /** Em que sala está cada conexão. */
  private readonly where = new Map<ConnId, Room>();

  constructor(private readonly opts: HubOptions) {}

  get roomCount(): number {
    return this.rooms.size;
  }

  room(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  /** Texto cru que chegou pela conexão `conn`. */
  receive(conn: ConnId, raw: unknown, now: number): Out[] {
    const parsed = parseClientMessage(raw);
    if (!parsed.ok) return [{ to: conn, msg: { t: 'rejected', reason: parsed.reason } }];
    const msg = parsed.msg;
    const room = this.where.get(conn);
    if (room) {
      const out = this.track(room.handle(conn, msg, now));
      // o último saiu de vez (`leave`): a sala não serve para mais ninguém
      if (!room.playerCount) this.rooms.delete(room.code);
      return out;
    }
    if (msg.t === 'ping') return [{ to: conn, msg: { t: 'pong', at: msg.at } }];
    if (msg.t !== 'create' && msg.t !== 'join') {
      return [{ to: conn, msg: { t: 'rejected', reason: 'entre numa sala primeiro', ref: msg.t } }];
    }
    if (msg.v !== PROTOCOL_VERSION) {
      return this.fatal(
        conn,
        'version',
        `versão do protocolo diferente (servidor: ${PROTOCOL_VERSION}); recarregue a página`,
      );
    }
    if (msg.t === 'join') {
      const target = this.rooms.get(msg.code);
      if (!target) return this.fatal(conn, 'room-not-found', `sala ${msg.code} não existe`);
      return this.enter(target, conn, msg.name, msg.token);
    }
    if (this.rooms.size >= this.opts.maxRooms)
      return this.fatal(conn, 'server-full', 'o servidor está cheio');
    const mapId = msg.mapId && findMap(msg.mapId) ? msg.mapId : this.opts.defaultMapId;
    const created = new Room(this.newCode(), mapId, this.opts, now);
    this.rooms.set(created.code, created);
    return this.enter(created, conn, msg.name);
  }

  /** A conexão fechou. */
  disconnect(conn: ConnId, now: number): Out[] {
    const room = this.where.get(conn);
    this.where.delete(conn);
    return room ? room.drop(conn, now) : [];
  }

  /** Fecha as salas vazias há mais de `idleMs`. Chame de tempos em tempos. */
  tick(now: number): Out[] {
    const out: Out[] = [];
    for (const [code, room] of this.rooms) {
      const idle =
        room.phase === 'lobby'
          ? Math.min(this.opts.idleMs, this.opts.lobbyIdleMs ?? LOBBY_IDLE_MS)
          : this.opts.idleMs;
      if (room.emptySince === null || now - room.emptySince < idle) continue;
      out.push(...this.closeRoom(code, 'expired'));
    }
    return out;
  }

  /** Fecha tudo (desligando o servidor). */
  shutdown(): Out[] {
    return [...this.rooms.keys()].flatMap((code) => this.closeRoom(code, 'shutdown'));
  }

  /** Esquece a conexão (o `main.ts` chama quando manda um `close`). */
  forget(conn: ConnId): void {
    this.where.delete(conn);
  }

  private closeRoom(code: string, reason: 'expired' | 'shutdown'): Out[] {
    const room = this.rooms.get(code)!;
    this.rooms.delete(code);
    for (const [conn, r] of this.where) if (r === room) this.where.delete(conn);
    return room.close(reason);
  }

  private enter(room: Room, conn: ConnId, name: string, token?: string): Out[] {
    const { playerId, out } = room.join(conn, name, token);
    if (playerId) this.where.set(conn, room);
    return this.track(out);
  }

  /** Conexão que vai ser fechada (saiu, ou foi substituída por outra) deixa de ser da sala. */
  private track(out: Out[]): Out[] {
    for (const o of out) if (o.close) this.where.delete(o.to);
    return out;
  }

  private fatal(
    conn: ConnId,
    code: Extract<ServerMessage, { t: 'error' }>['code'],
    reason: string,
  ): Out[] {
    return [{ to: conn, msg: { t: 'error', code, reason } }];
  }

  private newCode(): string {
    for (;;) {
      const code = Array.from(
        { length: ROOM_CODE_LENGTH },
        () => ROOM_CODE_ALPHABET[Math.floor(this.opts.codeRng() * ROOM_CODE_ALPHABET.length)],
      ).join('');
      if (!this.rooms.has(code)) return code;
    }
  }
}
