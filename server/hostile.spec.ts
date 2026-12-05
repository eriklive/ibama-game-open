/**
 * Cliente hostil: o servidor de verdade (porta livre) recebe lixo, mensagens gigantes, enxurrada,
 * intenções de quem não pode e tokens alheios, e continua de pé respondendo aos outros.
 */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { MAX_CLIENT_MESSAGE, PROTOCOL_VERSION, ServerMessage } from '../src/app/game/net/protocol';
import { Hub } from './hub';
import { DEFAULT_OPTIONS, RunningServer, startServer } from './server';

let server: RunningServer;

beforeAll(async () => {
  const staticDir = await mkdtemp(join(tmpdir(), 'ibama-hostil-'));
  await writeFile(join(staticDir, 'index.html'), '<!doctype html><title>Jogo do Ibama</title>');
  server = await startServer({
    ...DEFAULT_OPTIONS,
    port: 0,
    host: '127.0.0.1',
    staticDir,
    defaultMapId: 'teste-12x12',
    maxConnectionsPerIp: 8,
  });
});

afterAll(async () => {
  await server?.close();
});

/** Um socket cru que guarda tudo o que chega. */
async function raw(): Promise<{ ws: WebSocket; got: ServerMessage[]; closed: Promise<number> }> {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
  const got: ServerMessage[] = [];
  ws.on('message', (d) => got.push(JSON.parse(String(d))));
  const closed = new Promise<number>((done) => ws.on('close', (code) => done(code)));
  await new Promise<void>((done, fail) => {
    ws.once('open', () => done());
    ws.once('error', fail);
  });
  return { ws, got, closed };
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(cond: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('tempo esgotado');
    await pause(10);
  }
}

function health(): Promise<{ status: number; body: string }> {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port: server.port, path: '/saude' }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => done({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', fail);
    req.end();
  });
}

describe('servidor contra cliente hostil', () => {
  it('lixo, binário, JSON fundo e campos estranhos voltam recusados, sem derrubar ninguém', async () => {
    const c = await raw();
    const junk = [
      'não é json',
      '',
      'null',
      '[]',
      '{"t":42}',
      '{"t":"create"}',
      '{"t":"create","v":1,"name":"\\u0000\\u0001"}',
      '{"t":"join","v":1,"code":"../..","name":"x"}',
      '{"t":"intent","id":-1,"intent":{"type":"roll"}}',
      '{"t":"intent","id":1,"intent":{"type":"move","to":{"col":1e300,"row":"a"}}}',
      '{"t":"__proto__","constructor":{"prototype":{"x":1}}}',
      '['.repeat(5000) + ']'.repeat(5000),
    ];
    for (const j of junk) c.ws.send(j);
    c.ws.send(Buffer.from([0, 1, 2, 3]), { binary: true });
    await until(() => c.got.length >= junk.length + 1);
    expect(c.got.every((m) => m.t === 'rejected')).toBe(true);
    expect(({} as Record<string, unknown>)['x']).toBeUndefined();
    expect((await health()).status).toBe(200);
    c.ws.close();
  });

  it('mensagem maior que o limite derruba só aquela conexão', async () => {
    const c = await raw();
    c.ws.send('x'.repeat(MAX_CLIENT_MESSAGE + 10));
    expect(await c.closed).toBe(1009);
    expect((await health()).status).toBe(200);
  });

  it('enxurrada: passou do limite por segundo, avisa uma vez e ignora o resto', async () => {
    const c = await raw();
    for (let i = 0; i < 200; i++) c.ws.send(JSON.stringify({ t: 'ping', at: i }));
    await pause(300);
    const pongs = c.got.filter((m) => m.t === 'pong').length;
    const slow = c.got.filter((m) => m.t === 'rejected' && /devagar/.test(m.reason));
    expect(pongs).toBeLessThanOrEqual(DEFAULT_OPTIONS.messagesPerSecond);
    expect(slow.length).toBe(1);
    c.ws.close();
  });

  it('limita as conexões do mesmo endereço', async () => {
    const open: WebSocket[] = [];
    let refused = 0;
    for (let i = 0; i < 12; i++) {
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
      const ok = await new Promise<boolean>((done) => {
        ws.once('open', () => done(true));
        ws.once('error', () => done(false));
      });
      if (ok) open.push(ws);
      else refused++;
    }
    expect(open.length).toBe(8);
    expect(refused).toBe(4);
    open.forEach((ws) => ws.close());
    await pause(100);
    const again = await raw();
    again.ws.close();
  });

  it('token de outra sala não entra; intenção de quem não joga com o agente é recusada', async () => {
    const ana = await raw();
    ana.ws.send(JSON.stringify({ t: 'create', v: PROTOCOL_VERSION, name: 'Ana' }));
    await until(() => ana.got.some((m) => m.t === 'welcome'));
    const welcome = ana.got.find((m) => m.t === 'welcome') as Extract<ServerMessage, { t: 'welcome' }>;
    const bia = await raw();
    bia.ws.send(JSON.stringify({ t: 'join', v: PROTOCOL_VERSION, code: welcome.code, name: 'Bia' }));
    await until(() => bia.got.some((m) => m.t === 'welcome'));
    ana.ws.send(JSON.stringify({ t: 'pick', agent: 'helena' }));
    ana.ws.send(JSON.stringify({ t: 'pick', agent: 'davi' }));
    ana.ws.send(JSON.stringify({ t: 'pick', agent: 'iara' }));
    // a Bia tenta começar (só o dono começa) e soltar o agente da Ana
    bia.ws.send(JSON.stringify({ t: 'start' }));
    bia.ws.send(JSON.stringify({ t: 'release', agent: 'helena' }));
    await until(() => bia.got.filter((m) => m.t === 'rejected').length >= 2);
    ana.ws.send(JSON.stringify({ t: 'start' }));
    await until(() => bia.got.some((m) => m.t === 'snapshot'));
    // a vez é da Helena (da Ana): a intenção da Bia não vale
    bia.ws.send(JSON.stringify({ t: 'intent', id: 1, intent: { type: 'roll' } }));
    await until(() => bia.got.some((m) => m.t === 'rejected' && m.id === 1));
    expect(bia.got.some((m) => m.t === 'actions')).toBe(false);
    // um terceiro com um token inventado não entra na partida andando
    const eve = await raw();
    eve.ws.send(JSON.stringify({ t: 'join', v: PROTOCOL_VERSION, code: welcome.code, name: 'Eve', token: 'x'.repeat(24) }));
    await until(() => eve.got.some((m) => m.t === 'error'));
    expect(eve.got.find((m) => m.t === 'error')).toMatchObject({ code: 'in-progress' });
    [ana, bia, eve].forEach((c) => c.ws.close());
  });

  it('um erro inesperado ao tratar a mensagem não derruba o servidor', async () => {
    const c = await raw();
    const receive = Hub.prototype.receive;
    const spy = (Hub.prototype.receive = () => {
      throw new Error('falha de teste');
    });
    const quiet = console.error;
    console.error = () => undefined;
    try {
      c.ws.send(JSON.stringify({ t: 'ping', at: 1 }));
      await pause(100);
    } finally {
      Hub.prototype.receive = receive;
      console.error = quiet;
    }
    expect(spy).toBeTypeOf('function');
    c.ws.send(JSON.stringify({ t: 'ping', at: 2 }));
    await until(() => c.got.some((m) => m.t === 'pong' && m.at === 2));
    expect((await health()).status).toBe(200);
    c.ws.close();
  });
});
