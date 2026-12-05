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
import {
  GameIntent,
  GameState,
  applyAction,
  buildWorld,
  movePath,
  moveReach,
  waitingAgent,
  waitingFor,
} from '../src/app/game/engine';
import { findMap } from '../src/app/game/maps';
import { NetClient, SocketLike } from '../src/app/game/net/net-client';
import { AgentId, LobbyView, ServerMessage, pendingAnswer } from '../src/app/game/net/protocol';
import { DEFAULT_OPTIONS, RunningServer, startServer } from './server';
import { chaseSetup, maxRng } from './testing';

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
  levas: Extract<ServerMessage, { t: 'actions' }>[] = [];

  constructor(
    readonly name: string,
    port = server.port,
  ) {
    this.client = new NetClient({
      url: `ws://127.0.0.1:${port}/ws`,
      socket: (url) => new WebSocket(url) as unknown as SocketLike,
      pingMs: 0,
      backoff: { min: 50, max: 200 },
    });
    this.client.on('lobby', (l) => (this.lobby = l));
    this.client.on('snapshot', (m) => (this.state = m.state));
    this.client.on('actions', (m) => {
      this.seqs.push(m.seq);
      this.levas.push(m);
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

describe('servidor (integração): perseguição e turno inimigo', () => {
  let chaseServer: RunningServer;

  beforeAll(async () => {
    // Modo Corrida ligado, um suspeito ao alcance da abordagem da Helena, d20 sempre 20
    chaseServer = await startServer({
      ...DEFAULT_OPTIONS,
      port: 0,
      host: '127.0.0.1',
      staticDir,
      defaultMapId: 'teste-12x12',
      rng: maxRng,
      setupMatch: chaseSetup('abordagem', true),
    });
  });

  afterAll(async () => {
    await chaseServer?.close();
  });

  it('abordagem, fuga, perseguição com o resultado do cliente e o turno inimigo até a vez voltar', async () => {
    const ana = new Player('Ana', chaseServer.port);
    const bia = new Player('Bia', chaseServer.port);
    const caio = new Player('Caio', chaseServer.port);
    const all = [ana, bia, caio];
    ana.client.createRoom('Ana');
    await until(() => !!ana.client.session && !!ana.lobby, 'sala criada');
    const code = ana.client.session!.code;
    bia.client.joinRoom(code, 'Bia');
    caio.client.joinRoom(code, 'Caio');
    await until(() => ana.lobby?.players.length === 3, 'três na sala');
    bia.client.pick('davi');
    caio.client.pick('iara');
    await until(() => !!ana.lobby?.agents.iara.owner, 'escalação');
    ana.client.start();
    await until(() => all.every((p) => !!p.state), 'partida começou');
    const room = chaseServer.hub.room(code)!;

    /** Todos (e o servidor) no mesmo estado. */
    const settled = () =>
      until(
        () => all.every((p) => JSON.stringify(p.state) === JSON.stringify(room.state)),
        'todos no estado do servidor',
      );
    const send = async (p: Player, intent: GameIntent) => {
      const rejected = p.rejected.length;
      const before = ana.seqs.length;
      p.client.sendIntent(intent);
      await until(
        () => ana.seqs.length > before || p.rejected.length > rejected,
        `resposta a ${intent.type}`,
      );
      await settled();
    };
    const owner = (agent: string) => all.find((p) => p.agents().includes(agent as AgentId))!;
    /** Responde as esperas do motor (deixa ir, nenhum alvo, agarrou) até não haver mais. */
    const answerAll = async () => {
      for (let i = 0; i < 20; i++) {
        const s = ana.state!;
        const wait = waitingFor(s);
        if (!wait) return;
        const c = s.chase;
        const intent: GameIntent =
          wait === 'oferta'
            ? { type: 'pickChaser', agent: null }
            : wait === 'alvo'
              ? { type: 'pickTarget', enemy: null }
              : {
                  type: 'chaseResult',
                  result: 'agarrou',
                  agentAt: c!.path.length - 1,
                  enemyAt: c!.path.length,
                };
        await send(owner(waitingAgent(s)!), intent);
      }
      throw new Error('o motor não parou de esperar');
    };

    // a Helena aborda: o suspeito corre e a voz de prisão para no "Perseguir?" dela
    await send(ana, { type: 'roll' });
    await send(ana, { type: 'approach' });
    expect(waitingFor(ana.state!)).toBe('oferta');
    expect(waitingAgent(ana.state!)).toBe('helena');
    // os clientes sabem quem o servidor espera só pelo estado (e pelo `controller` da sala)
    for (const p of all)
      expect(pendingAnswer(p.state!, p.lobby)).toEqual({
        wait: 'oferta',
        agent: 'helena',
        player: ana.id,
      });
    await send(bia, { type: 'pickChaser', agent: 'davi' });
    expect(bia.rejected.at(-1)!.reason).toContain('quem responde é helena');
    // a Ana persegue: a iniciativa vem do servidor; a corrida roda no cliente dela
    await send(ana, { type: 'pickChaser', agent: 'helena' });
    expect(waitingFor(ana.state!)).toBe('corrida');
    const chase = ana.state!.chase!;
    const last = chase.track.length - 1;
    // ela manda o resultado do reflexo: ele escapou até o fim da pista
    await send(ana, {
      type: 'chaseResult',
      result: 'fugiu',
      agentAt: chase.path.length - 1,
      enemyAt: last,
    });
    await answerAll();
    expect(ana.state!.arrest).toBeNull();
    expect(ana.state!.order[ana.state!.activeIndex]).toBe('davi');
    const fled = ana.state!.enemies.find((e) => e.id === chase.enemy)!;
    expect(fled.hex).toEqual(chase.track[last]);
    expect(fled.status).toBe(chase.escapes ? 'fled' : 'alert');

    // Davi e Iara passam; o turno inimigo roda (respondendo o que ele perguntar) até a vez voltar
    await send(bia, { type: 'roll' });
    await send(bia, { type: 'endTurn' });
    await send(caio, { type: 'roll' });
    const from = ana.levas.length;
    await send(caio, { type: 'endTurn' });
    await answerAll();
    const s = ana.state!;
    expect(s.enemyTurn).toBeNull();
    expect(s.order[s.activeIndex]).toBe('helena');
    const turn = ana.levas.slice(from);
    expect(turn.find((m) => m.cause.kind === 'enemyTurn')!.actions).toEqual([
      { type: 'startEnemyTurn' },
    ]);
    const enemySteps = turn.filter((m) => m.cause.kind === 'enemyTurn');
    expect(enemySteps.at(-1)!.actions.map((a) => a.type)).toEqual(['endEnemyTurn', 'nextAgent']);
    // um passo por leva: nenhuma leva do motor junta dois inimigos
    for (const m of enemySteps) {
      const enemies = new Set(
        m.actions.flatMap((a) => ('enemy' in a && typeof a.enemy === 'string' ? [a.enemy] : [])),
      );
      expect(enemies.size).toBeLessThanOrEqual(1);
    }

    await until(() => all.every((p) => p.seqs.length === ana.seqs.length), 'mesmas levas');
    expect(ana.seqs).toEqual(ana.seqs.map((_, i) => i + 1));
    expect(bia.state).toEqual(ana.state);
    expect(caio.state).toEqual(ana.state);
    expect(room.state).toEqual(ana.state);
    for (const p of all) p.client.close();
  });
});
