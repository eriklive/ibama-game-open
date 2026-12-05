/**
 * O servidor do jogo: um HTTP que serve o build (`static.ts`), responde a saúde em `/saude` e
 * aceita o WebSocket em `WS_PATH` (`/ws`). As salas e as regras ficam no `Hub` (puro); aqui só
 * ligam sockets, limites e relógio.
 */
import { randomBytes } from 'node:crypto';
import { createServer, IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import {
  MAX_CLIENT_MESSAGE,
  PROTOCOL_VERSION,
  WS_PATH,
  encode,
} from '../src/app/game/net/protocol';
import { Hub } from './hub';
import type { ConnId, Out, RoomOptions } from './room';
import { serveStatic } from './static';

export interface ServerOptions {
  /** Porta (0: uma livre). */
  readonly port: number;
  readonly host: string;
  /** Pasta do build do jogo. */
  readonly staticDir: string;
  /**
   * Origens aceitas no WebSocket. Vazio: só a mesma origem da página (o `Host` do pedido) e
   * clientes sem `Origin` (scripts). `['*']`: qualquer uma.
   */
  readonly allowedOrigins: readonly string[];
  readonly maxRooms: number;
  readonly maxConnections: number;
  /** Sala sem ninguém conectado por mais que isto (ms) fecha. */
  readonly idleMs: number;
  readonly defaultMapId: string;
  /** Sorteio dos dados (padrão: `crypto.randomInt`). */
  readonly rng?: () => number;
  /** Montagem da partida (padrão: `setupMatch` do motor; ver `RoomOptions.setupMatch`). */
  readonly setupMatch?: RoomOptions['setupMatch'];
  /** Mensagens por segundo por conexão antes de recusar. */
  readonly messagesPerSecond: number;
  /** Conexões abertas ao mesmo tempo vindas do mesmo endereço (0: sem limite). */
  readonly maxConnectionsPerIp: number;
  /**
   * Atrás de um proxy (o serviço que publica o servidor): o endereço de quem conecta vem do
   * primeiro `X-Forwarded-For`, não do socket (que seria sempre o do proxy).
   */
  readonly trustProxy: boolean;
}

export const DEFAULT_OPTIONS: Omit<ServerOptions, 'staticDir'> = {
  port: 8080,
  host: '0.0.0.0',
  allowedOrigins: [],
  maxRooms: 200,
  maxConnections: 600,
  idleMs: 15 * 60_000,
  defaultMapId: 'aeroporto',
  messagesPerSecond: 30,
  maxConnectionsPerIp: 20,
  trustProxy: false,
};

export interface RunningServer {
  readonly port: number;
  readonly hub: Hub;
  readonly http: Server;
  close(): Promise<void>;
}

/** Um número em [0, 1) do sorteio criptográfico (os dados não são previsíveis). */
const cryptoRng = (): number => randomBytes(6).readUIntBE(0, 6) / 2 ** 48;

/** A origem do pedido é aceita? */
export function originAllowed(
  origin: string | undefined,
  host: string | undefined,
  allowed: readonly string[],
): boolean {
  if (allowed.includes('*')) return true;
  if (!origin) return true;
  if (allowed.includes(origin)) return true;
  if (allowed.length) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** O endereço de quem pediu (ver `ServerOptions.trustProxy`). */
export function clientAddress(req: IncomingMessage, trustProxy: boolean): string {
  const forwarded = req.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return (trustProxy && first) || req.socket.remoteAddress || '?';
}

export function startServer(opts: ServerOptions): Promise<RunningServer> {
  const rng = opts.rng ?? cryptoRng;
  let nextId = 1;
  const hub = new Hub({
    rng,
    codeRng: cryptoRng,
    makeId: () => `j${(nextId++).toString(36)}`,
    makeToken: () => randomBytes(18).toString('base64url'),
    setupMatch: opts.setupMatch,
    maxRooms: opts.maxRooms,
    idleMs: opts.idleMs,
    defaultMapId: opts.defaultMapId,
  });
  const sockets = new Map<ConnId, WebSocket>();
  /** Conexões abertas por endereço (ver `maxConnectionsPerIp`). */
  const perIp = new Map<string, number>();
  let nextConn = 1;

  /** Chama o hub sem deixar um erro inesperado derrubar o servidor (a sala segue). */
  const safely = (what: string, fn: () => Out[]): Out[] => {
    try {
      return fn();
    } catch (e) {
      console.error(`erro ao tratar ${what}:`, e);
      return [];
    }
  };

  const deliver = (out: readonly Out[]) => {
    for (const o of out) {
      const ws = sockets.get(o.to);
      if (!ws || ws.readyState !== WebSocket.OPEN) continue;
      ws.send(encode(o.msg));
      if (o.close) {
        hub.forget(o.to);
        ws.close(1000, o.msg.t);
      }
    }
  };

  const http = createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    if (url === '/saude' || url === '/healthz') {
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(
        JSON.stringify({
          ok: true,
          protocol: PROTOCOL_VERSION,
          rooms: hub.roomCount,
          connections: sockets.size,
        }),
      );
      return;
    }
    serveStatic(opts.staticDir, req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_CLIENT_MESSAGE });

  http.on('upgrade', (req: IncomingMessage, socket, head) => {
    const path = (req.url ?? '').split('?')[0];
    const refuse = (status: string) => {
      socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    if (path !== WS_PATH) return refuse('404 Not Found');
    if (!originAllowed(req.headers.origin, req.headers.host, opts.allowedOrigins))
      return refuse('403 Forbidden');
    if (sockets.size >= opts.maxConnections) return refuse('503 Service Unavailable');
    const ip = clientAddress(req, opts.trustProxy);
    if (opts.maxConnectionsPerIp && (perIp.get(ip) ?? 0) >= opts.maxConnectionsPerIp)
      return refuse('429 Too Many Requests');
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, ip));
  });

  wss.on('connection', (ws: WebSocket, _req: IncomingMessage, ip: string) => {
    const conn = nextConn++;
    sockets.set(conn, ws);
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    let alive = true;
    let budget = opts.messagesPerSecond;
    let windowStart = Date.now();
    ws.on('pong', () => (alive = true));
    (ws as WebSocket & { heartbeat?: () => boolean }).heartbeat = () => {
      if (!alive) return false;
      alive = false;
      ws.ping();
      return true;
    };
    ws.on('message', (data, isBinary) => {
      const now = Date.now();
      if (now - windowStart >= 1000) {
        windowStart = now;
        budget = opts.messagesPerSecond;
      }
      if (--budget < 0) {
        // muito rápido: avisa uma vez por janela e ignora o resto
        if (budget === -1)
          ws.send(encode({ t: 'rejected', reason: 'mensagens demais; vá mais devagar' }));
        return;
      }
      deliver(safely('mensagem', () => hub.receive(conn, isBinary ? null : data.toString(), now)));
    });
    ws.on('close', () => {
      sockets.delete(conn);
      const left = (perIp.get(ip) ?? 1) - 1;
      if (left > 0) perIp.set(ip, left);
      else perIp.delete(ip);
      deliver(safely('desconexão', () => hub.disconnect(conn, Date.now())));
    });
    ws.on('error', () => ws.terminate());
  });

  // conexões mortas (sem pong) caem; salas vazias expiram
  const timer = setInterval(() => {
    for (const ws of sockets.values()) {
      const beat = (ws as WebSocket & { heartbeat?: () => boolean }).heartbeat;
      if (beat && !beat()) ws.terminate();
    }
    deliver(safely('expiração', () => hub.tick(Date.now())));
  }, 15_000);
  timer.unref();

  return new Promise((done, fail) => {
    http.once('error', fail);
    http.listen(opts.port, opts.host, () => {
      http.off('error', fail);
      const port = (http.address() as AddressInfo).port;
      done({
        port,
        hub,
        http,
        close: () =>
          new Promise<void>((closed) => {
            clearInterval(timer);
            deliver(hub.shutdown());
            for (const ws of sockets.values()) ws.terminate();
            wss.close();
            http.close(() => closed());
            http.closeAllConnections();
          }),
      });
    });
  });
}
