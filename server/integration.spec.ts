/**
 * Teste de integração de verdade: sobe o servidor numa porta livre e três clientes (o
 * `NetClient` do jogo, sobre o `ws`) jogam algumas voltas; todos têm de chegar ao mesmo estado.
 */
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { GameState, applyAction, buildWorld, movePath, moveReach } from '../src/app/game/engine';
import { findMap } from '../src/app/game/maps';
import { NetClient, SocketLike } from '../src/app/game/net/net-client';
import { AgentId, LobbyView, ServerMessage } from '../src/app/game/net/protocol';
import { DEFAULT_OPTIONS, RunningServer, startServer } from './server';

let server: RunningServer;
let staticDir: string;

beforeAll(async () => {
  staticDir = await mkdtemp(join(tmpdir(), 'ibama-static-'));
  await writeFile(join(staticDir, 'index.html'), '<!doctype html><title>Jogo do Ibama</title>');
  await mkdir(join(staticDir, 'media'));
  await writeFile(join(staticDir, 'media', 'a.txt'), 'arquivo');
  server = await startServer({
    ...DEFAULT_OPTIONS,
    port: 0,
    host: '127.0.0.1',
    staticDir,
    defaultMapId: 'teste-12x12',
  });
});

afterAll(async () => {
  await server?.close();
});

/** GET cru (o caminho vai como está, sem o `fetch` normalizar `..`). */
function get(
  path: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: string }> {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port: server.port, path, headers }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => done({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', fail);
    req.end();
  });
}

/** Um jogador: o `NetClient` e o estado que ele acompanha aplicando as levas. */
class Player {
  readonly client: NetClient;
  state: GameState | null = null;
  lobby: LobbyView | null = null;
  rejected: Extract<ServerMessage, { t: 'rejected' }>[] = [];
  seqs: number[] = [];

  constructor(readonly name: string) {
    this.client = new NetClient({
      url: `ws://127.0.0.1:${server.port}/ws`,
      socket: (url) => new WebSocket(url) as unknown as SocketLike,
      pingMs: 0,
      backoff: { min: 50, max: 200 },
    });
    this.client.on('lobby', (l) => (this.lobby = l));
    this.client.on('snapshot', (m) => (this.state = m.state));
    this.client.on('actions', (m) => {
      this.seqs.push(m.seq);
      this.state = m.actions.reduce(applyAction, this.state!);
    });
    this.client.on('rejected', (m) => this.rejected.push(m));
  }

  get id(): string {
    return this.client.session!.playerId;
  }

  /** Agentes com que este jogador joga agora. */
  agents(): AgentId[] {
    const l = this.lobby;
    return l
      ? (Object.keys(l.agents) as AgentId[]).filter((a) => l.agents[a].controller === this.id)
      : [];
  }
}

/** Espera uma condição (o servidor responde em milissegundos). */
async function until(cond: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`esperando: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

describe('servidor (integração)', () => {
  it('responde a saúde e serve o build, com fallback para o index.html', async () => {
    const health = await get('/saude');
    expect(health.status).toBe(200);
    expect(JSON.parse(health.body)).toMatchObject({ ok: true, protocol: 1 });
    expect((await get('/')).body).toContain('Jogo do Ibama');
    expect((await get('/jogo/aeroporto')).body).toContain('Jogo do Ibama');
    expect((await get('/media/a.txt')).body).toBe('arquivo');
    expect((await get('/media/nada.png')).status).toBe(404);
  });

  it('não deixa sair da pasta do build', async () => {
    for (const path of [
      '/../package.json',
      '/..%2f..%2fpackage.json',
      '/media/..%5c..%5cpackage.json',
      '/%00',
    ]) {
      const res = await get(path);
      expect(res.body, path).not.toContain('"name"');
      expect([200, 400, 404], path).toContain(res.status);
    }
  });

  it('recusa WebSocket de outra origem e caminho errado', async () => {
    const tryOpen = (url: string, origin?: string) =>
      new Promise<string>((done) => {
        const ws = new WebSocket(url, origin ? { origin } : {});
        ws.on('open', () => {
          ws.close();
          done('aberto');
        });
        ws.on('unexpected-response', (_req, res) => done(String(res.statusCode)));
        ws.on('error', () => done('erro'));
      });
    expect(await tryOpen(`ws://127.0.0.1:${server.port}/ws`, 'https://malicioso.example')).toBe(
      '403',
    );
    expect(await tryOpen(`ws://127.0.0.1:${server.port}/outro`)).toBe('404');
    expect(
      await tryOpen(`ws://127.0.0.1:${server.port}/ws`, `http://127.0.0.1:${server.port}`),
    ).toBe('aberto');
  });

  it('três jogadores jogam algumas voltas e todos chegam ao mesmo estado', async () => {
    const ana = new Player('Ana');
    const bia = new Player('Bia');
    const caio = new Player('Caio');
    const all = [ana, bia, caio];
    ana.client.createRoom('Ana');
    await until(() => !!ana.client.session && !!ana.lobby, 'sala criada');
    const code = ana.client.session!.code;
    bia.client.joinRoom(code, 'Bia');
    caio.client.joinRoom(code, 'Caio');
    await until(() => ana.lobby?.players.length === 3, 'três na sala');
    bia.client.pick('davi');
    caio.client.pick('iara');
    caio.client.setLoadout('iara', { vigor: 1, intimidacao: 0, iniciativa: 0, agilidade: 0 });
    ana.client.setCaptain('helena');
    await until(
      () => ana.lobby?.agents.iara.points.vigor === 1 && ana.lobby.captain === 'helena',
      'escalação',
    );
    ana.client.start();
    await until(() => all.every((p) => !!p.state), 'partida começou');
    expect(ana.lobby!.agents.helena.owner).toBe(ana.id);

    const world = buildWorld(findMap('teste-12x12')!);
    const seqNow = () => ana.seqs.length;
    const send = async (p: Player, intent: Parameters<NetClient['sendIntent']>[0]) => {
      const before = seqNow();
      const rejected = p.rejected.length;
      p.client.sendIntent(intent);
      await until(
        () => seqNow() > before || p.rejected.length > rejected,
        `resposta a ${intent.type}`,
      );
    };
    // Bia tenta jogar na vez da Helena: recusado
    await send(bia, { type: 'roll' });
    expect(bia.rejected.at(-1)!.reason).toContain('é a vez de helena');

    for (let turn = 0; turn < 7; turn++) {
      const s = ana.state!;
      const agent = s.order[s.activeIndex] as AgentId;
      const who = all.find((p) => p.agents().includes(agent))!;
      await send(who, { type: 'roll' });
      const now = ana.state!;
      const to = [...moveReach(now, world).values()]
        .map((r) => r.coord)
        .find((c) => movePath(now, world, c));
      if (to) await send(who, { type: 'move', to });
      await send(who, { type: 'endTurn' });
    }
    await until(
      () => all.every((p) => p.seqs.length === ana.seqs.length),
      'todos com as mesmas levas',
    );
    expect(ana.seqs).toEqual(ana.seqs.map((_, i) => i + 1));
    expect(bia.state).toEqual(ana.state);
    expect(caio.state).toEqual(ana.state);
    expect(server.hub.room(code)!.state).toEqual(ana.state);
    expect(ana.state!.turn).toBe(8);

    // a Bia fecha a conexão e volta (mesmo token): recebe o estado inteiro de novo
    bia.client.close();
    await until(
      () => ana.lobby?.players.find((p) => p.name === 'Bia')?.connected === false,
      'Bia caiu',
    );
    expect(ana.lobby!.agents.davi.controller).toBe(ana.id);
    bia.state = null;
    expect(bia.client.resume()).toBe(true);
    await until(() => !!bia.state, 'snapshot da volta');
    expect(bia.state).toEqual(ana.state);
    await until(() => ana.lobby?.agents.davi.controller === bia.id, 'Davi de volta com a Bia');

    for (const p of all) p.client.close();
  });

  it('quem cai sem querer volta sozinho com o token e recebe o snapshot', async () => {
    const ana = new Player('Ana');
    const bia = new Player('Bia');
    ana.client.createRoom('Ana');
    await until(() => !!ana.lobby, 'sala');
    bia.client.joinRoom(ana.client.session!.code, 'Bia');
    await until(() => ana.lobby?.players.length === 2, 'dois');
    bia.client.pick('davi');
    await until(() => !!ana.lobby?.agents.davi.owner, 'davi');
    ana.client.start();
    await until(() => !!ana.state && !!bia.state, 'começou');
    const code = ana.client.session!.code;
    const statuses: string[] = [];
    bia.client.on('status', (s) => statuses.push(s));
    bia.state = null;
    expect(server.hub.room(code)!.connectedCount).toBe(2);
    // a conexão cai sem aviso (como o Wi-Fi caindo)
    (bia.client as unknown as { socket: WebSocket }).socket.terminate();
    await until(() => statuses.includes('reconnecting'), 'reconectando');
    await until(() => !!bia.state && bia.client.status === 'open', 'voltou');
    expect(bia.state).toEqual(ana.state);
    expect(bia.client.session!.playerId).toBe(ana.lobby!.agents.davi.owner);
    ana.client.close();
    bia.client.close();
  });
});
