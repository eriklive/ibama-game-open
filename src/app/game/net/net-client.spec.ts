import { beforeEach, describe, expect, it } from 'vitest';
import { Clock, KeyValueStore, NetClient, NetEvents, SocketLike } from './net-client';
import { ClientMessage, PROTOCOL_VERSION, ServerMessage } from './protocol';

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: ClientMessage[] = [];
  closedWith: number | undefined;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  constructor(readonly url: string) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(code?: number): void {
    this.closedWith = code;
    this.readyState = 3;
  }
  // do lado do "servidor"
  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(msg: ServerMessage): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  drop(): void {
    this.readyState = 3;
    this.onclose?.({ code: 1006 });
  }
}

class FakeClock implements Clock {
  t = 0;
  private timers: { at: number; fn: () => void; id: number }[] = [];
  private ids = 0;
  now(): number {
    return this.t;
  }
  setTimeout(fn: () => void, ms: number): unknown {
    const id = ++this.ids;
    this.timers.push({ at: this.t + ms, fn, id });
    return id;
  }
  clearTimeout(h: unknown): void {
    this.timers = this.timers.filter((x) => x.id !== h);
  }
  advance(ms: number): void {
    const end = this.t + ms;
    for (;;) {
      const next = this.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.timers = this.timers.filter((x) => x !== next);
      this.t = next.at;
      next.fn();
    }
    this.t = end;
  }
  get pending(): number {
    return this.timers.length;
  }
}

class MemoryStore implements KeyValueStore {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

const welcome: ServerMessage = {
  t: 'welcome',
  v: PROTOCOL_VERSION,
  code: 'ABCD',
  playerId: 'p1',
  token: 'segredo',
};
const snapshot = (seq: number): ServerMessage => ({
  t: 'snapshot',
  seq,
  mapId: 'teste-12x12',
  state: { turn: 1 } as never,
  rolled: false,
});
const actions = (seq: number): ServerMessage => ({
  t: 'actions',
  seq,
  actions: [{ type: 'nextAgent' }],
  cause: { kind: 'enemyTurn' },
  rolled: false,
});

describe('NetClient', () => {
  let sockets: FakeSocket[];
  let clock: FakeClock;
  let store: MemoryStore;
  let client: NetClient;
  let events: { [K in keyof NetEvents]?: NetEvents[K][] };
  const last = () => sockets.at(-1)!;

  beforeEach(() => {
    sockets = [];
    clock = new FakeClock();
    store = new MemoryStore();
    client = new NetClient({
      url: 'ws://teste/ws',
      socket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
      storage: store,
      clock,
      random: () => 0,
      pingMs: 1000,
    });
    events = {};
    for (const k of [
      'status',
      'welcome',
      'lobby',
      'snapshot',
      'actions',
      'rejected',
      'error',
      'closed',
      'latency',
    ] as const) {
      client.on(k, (v) => ((events[k] ??= [] as never[]) as unknown[]).push(v));
    }
  });

  it('cria a sala ao abrir, guarda o token e manda a fila depois do welcome', () => {
    client.createRoom('Ana', 'aeroporto');
    client.pick('helena');
    expect(client.status).toBe('connecting');
    expect(last().url).toBe('ws://teste/ws');
    last().open();
    expect(last().sent).toEqual([
      { t: 'create', v: PROTOCOL_VERSION, name: 'Ana', mapId: 'aeroporto' },
    ]);
    last().receive(welcome);
    expect(client.status).toBe('open');
    expect(last().sent.at(-1)).toEqual({ t: 'pick', agent: 'helena' });
    expect(client.session).toEqual({ code: 'ABCD', playerId: 'p1', token: 'segredo', name: 'Ana' });
    expect(JSON.parse(store.getItem('ibama.net.sessao')!)).toEqual({
      code: 'ABCD',
      token: 'segredo',
      name: 'Ana',
    });
    expect(events.status).toEqual(['connecting', 'open']);
  });

  it('caiu: reconecta com recuo e entra de novo com o token', () => {
    client.createRoom('Ana');
    last().open();
    last().receive(welcome);
    last().drop();
    expect(client.status).toBe('reconnecting');
    expect(sockets).toHaveLength(1);
    clock.advance(374);
    expect(sockets).toHaveLength(1);
    clock.advance(1);
    expect(sockets).toHaveLength(2);
    // a segunda tentativa também falha: espera o dobro
    last().drop();
    clock.advance(749);
    expect(sockets).toHaveLength(2);
    clock.advance(1);
    expect(sockets).toHaveLength(3);
    last().open();
    expect(last().sent[0]).toEqual({
      t: 'join',
      v: PROTOCOL_VERSION,
      code: 'ABCD',
      name: 'Ana',
      token: 'segredo',
    });
    last().receive(welcome);
    expect(client.status).toBe('open');
  });

  it('o recuo não passa do máximo', () => {
    client.createRoom('Ana');
    for (let i = 0; i < 10; i++) {
      last().drop();
      clock.advance(10_000);
    }
    expect(sockets).toHaveLength(11);
  });

  it('sequência: aplica em ordem, ignora repetida e pede resync quando pula', () => {
    client.joinRoom('ABCD', 'Bia');
    last().open();
    last().receive(welcome);
    last().receive(snapshot(4));
    last().receive(actions(5));
    last().receive(actions(5));
    expect(events.actions!.map((a) => a.seq)).toEqual([5]);
    last().receive(actions(7));
    expect(last().sent.at(-1)).toEqual({ t: 'resync' });
    // até o snapshot chegar, as levas são ignoradas
    last().receive(actions(8));
    expect(events.actions).toHaveLength(1);
    last().receive(snapshot(8));
    last().receive(actions(9));
    expect(events.actions!.map((a) => a.seq)).toEqual([5, 9]);
    expect(client.seq).toBe(9);
  });

  it('intenções levam id crescente', () => {
    client.joinRoom('ABCD', 'Bia');
    last().open();
    last().receive(welcome);
    expect(client.sendIntent({ type: 'roll' })).toBe(1);
    expect(client.sendIntent({ type: 'move', to: { col: 1, row: 2 } })).toBe(2);
    expect(last().sent.slice(-2)).toEqual([
      { t: 'intent', id: 1, intent: { type: 'roll' } },
      { t: 'intent', id: 2, intent: { type: 'move', to: { col: 1, row: 2 } } },
    ]);
  });

  it('erro definitivo para de reconectar e esquece o token', () => {
    store.setItem(
      'ibama.net.sessao',
      JSON.stringify({ code: 'ABCD', token: 'velho', name: 'Bia' }),
    );
    expect(client.resume()).toBe(true);
    last().open();
    expect(last().sent[0]).toMatchObject({ t: 'join', token: 'velho' });
    last().receive({ t: 'error', code: 'room-not-found', reason: 'sala ABCD não existe' });
    expect(client.status).toBe('closed');
    expect(store.getItem('ibama.net.sessao')).toBeNull();
    expect(events.error).toHaveLength(1);
    clock.advance(60_000);
    expect(sockets).toHaveLength(1);
    expect(client.resume()).toBe(false);
  });

  it('substituída por outra aba: para sem esquecer o token', () => {
    client.joinRoom('ABCD', 'Bia');
    last().open();
    last().receive(welcome);
    last().receive({ t: 'closed', reason: 'replaced' });
    expect(client.status).toBe('closed');
    expect(client.storedSession()).toEqual({ code: 'ABCD', token: 'segredo', name: 'Bia' });
    clock.advance(60_000);
    expect(sockets).toHaveLength(1);
  });

  it('sair manda leave, fecha e esquece', () => {
    client.joinRoom('ABCD', 'Bia');
    last().open();
    last().receive(welcome);
    client.leave();
    expect(last().sent.at(-1)).toEqual({ t: 'leave' });
    expect(last().closedWith).toBe(1000);
    expect(client.storedSession()).toBeNull();
    expect(client.status).toBe('closed');
  });

  it('entrar de novo na mesma sala usa o token guardado', () => {
    store.setItem('ibama.net.sessao', JSON.stringify({ code: 'ABCD', token: 'meu', name: 'Bia' }));
    client.joinRoom('ABCD', 'Bia');
    last().open();
    expect(last().sent[0]).toEqual({
      t: 'join',
      v: PROTOCOL_VERSION,
      code: 'ABCD',
      name: 'Bia',
      token: 'meu',
    });
    client.joinRoom('WXYZ', 'Bia');
    last().open();
    expect(last().sent[0]).toEqual({ t: 'join', v: PROTOCOL_VERSION, code: 'WXYZ', name: 'Bia' });
  });

  it('ping mede a latência; sem ouvir o servidor por três pings, derruba e reconecta', () => {
    client.joinRoom('ABCD', 'Bia');
    last().open();
    last().receive(welcome);
    clock.advance(1000);
    const ping = last().sent.at(-1) as Extract<ClientMessage, { t: 'ping' }>;
    expect(ping.t).toBe('ping');
    clock.advance(40);
    last().receive({ t: 'pong', at: ping.at });
    expect(events.latency).toEqual([40]);
    const before = sockets.length;
    clock.advance(4000);
    expect(sockets[before - 1].closedWith).toBe(4000);
    clock.advance(1000);
    expect(sockets.length).toBe(before + 1);
  });

  it('ignora mensagens que não conferem e as de um socket antigo', () => {
    client.joinRoom('ABCD', 'Bia');
    const old = last();
    old.open();
    old.onmessage?.({ data: '{"t":"hack"}' });
    old.drop();
    clock.advance(500);
    old.receive(welcome);
    expect(events.welcome).toBeUndefined();
  });
});
