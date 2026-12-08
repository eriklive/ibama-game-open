import { describe, expect, it } from 'vitest';
import { INTENT_TYPES, TEAM, initialGameState } from '../engine';
import { ZERO_STATS } from '../stats';
import {
  AGENTS,
  LobbyView,
  MAX_CLIENT_MESSAGE,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  cleanName,
  encode,
  isRoomCode,
  normalizeRoomCode,
  parseClientMessage,
  parseIntent,
  parseServerMessage,
  pendingAnswer,
} from './protocol';
import { serverUrl } from './server-url';

const parse = (v: unknown) => parseClientMessage(JSON.stringify(v));

describe('protocolo', () => {
  it('os agentes são a equipe do motor, na mesma ordem', () => {
    expect([...AGENTS]).toEqual(TEAM);
  });

  it('código da sala: sem letras que se confundem; o digitado é normalizado', () => {
    for (const c of '01OIL') expect(ROOM_CODE_ALPHABET).not.toContain(c);
    expect(normalizeRoomCode(' ab-cd ')).toBe('ABCD');
    expect(isRoomCode('ABCD')).toBe(true);
    expect(isRoomCode('AB0D')).toBe(false);
    expect(isRoomCode('ABCDE')).toBe(false);
  });

  it('nome: sem controle, espaços juntos, até 20 letras', () => {
    expect(cleanName('  Ana \n  Maria\u0007 ')).toBe('Ana Maria');
    expect(cleanName('x'.repeat(50))).toHaveLength(20);
    expect(cleanName('   ')).toBeNull();
    expect(cleanName(3)).toBeNull();
  });

  it('aceita as mensagens do cliente e monta um objeto novo, só com os campos conhecidos', () => {
    expect(parse({ t: 'create', v: PROTOCOL_VERSION, name: 'Ana', admin: true })).toEqual({
      ok: true,
      msg: { t: 'create', v: PROTOCOL_VERSION, name: 'Ana' },
    });
    expect(parse({ t: 'join', v: 1, code: 'ab cd', name: 'Bia', token: 'x' })).toEqual({
      ok: true,
      msg: { t: 'join', v: 1, code: 'ABCD', name: 'Bia', token: 'x' },
    });
    expect(parse({ t: 'pick', agent: 'davi' })).toEqual({
      ok: true,
      msg: { t: 'pick', agent: 'davi' },
    });
    expect(parse({ t: 'loadout', agent: 'iara', points: { vigor: 1 } })).toEqual({
      ok: true,
      msg: {
        t: 'loadout',
        agent: 'iara',
        points: { vigor: 1, intimidacao: 0, iniciativa: 0, agilidade: 0 },
      },
    });
    expect(parse({ t: 'captain', agent: null })).toEqual({
      ok: true,
      msg: { t: 'captain', agent: null },
    });
    expect(
      parse({ t: 'intent', id: 3, intent: { type: 'move', to: { col: 1, row: 2, z: 9 } } }),
    ).toEqual({
      ok: true,
      msg: { t: 'intent', id: 3, intent: { type: 'move', to: { col: 1, row: 2 } } },
    });
  });

  it('recusa o que não confere', () => {
    const reasons = [
      parseClientMessage(5),
      parseClientMessage('{'),
      parseClientMessage('x'.repeat(MAX_CLIENT_MESSAGE + 1)),
      parse([]),
      parse({ t: 'voar' }),
      parse({ t: 'create', name: 'Ana' }),
      parse({ t: 'create', v: 1, name: '' }),
      parse({ t: 'join', v: 1, code: 'ZZ', name: 'Bia' }),
      parse({ t: 'pick', agent: 'jo' }),
      parse({ t: 'loadout', agent: 'davi', points: { vigor: 9 } }),
      parse({ t: 'loadout', agent: 'davi', points: { voar: 1 } }),
      parse({ t: 'intent', id: -1, intent: { type: 'roll' } }),
      parse({ t: 'intent', id: 1, intent: { type: 'teleportar' } }),
      parse({ t: 'intent', id: 1, intent: { type: 'move', to: { col: 1.5, row: 2 } } }),
      parse({ t: 'intent', id: 1, intent: { type: 'door', door: '4,5', action: 'explodir' } }),
    ].map((r) => (r.ok ? 'ok' : r.reason));
    expect(reasons).not.toContain('ok');
  });

  it('toda intenção do motor tem formato no protocolo', () => {
    const samples: Record<string, object> = {
      move: { to: { col: 1, row: 1 } },
      rally: { at: { col: 1, row: 1 } },
      door: { door: '4,5', action: 'pick' },
      startTalk: { enemy: 'jo' },
      ask: { key: '0' },
      take: { item: 'arma' },
      burn: { target: 'aviao' },
      enterMachine: { machine: 'retro-1' },
      pickChaser: { agent: 'davi' },
      pickTarget: { enemy: 'piloto' },
      chaseResult: { result: 'agarrou', agentAt: 2, enemyAt: 3 },
    };
    for (const type of INTENT_TYPES) {
      const parsed = parseIntent({ type, ...samples[type] });
      expect(parsed.ok, type).toBe(true);
    }
  });

  it('intenções da perseguição: campo a campo, só com os campos conhecidos', () => {
    expect(parseIntent({ type: 'pickChaser', agent: null, extra: 1 })).toEqual({
      ok: true,
      msg: { type: 'pickChaser', agent: null },
    });
    expect(parseIntent({ type: 'pickTarget', enemy: null })).toEqual({
      ok: true,
      msg: { type: 'pickTarget', enemy: null },
    });
    expect(
      parseIntent({ type: 'chaseResult', result: 'fugiu', agentAt: 0, enemyAt: 7, track: [] }),
    ).toEqual({ ok: true, msg: { type: 'chaseResult', result: 'fugiu', agentAt: 0, enemyAt: 7 } });
    const bad = [
      { type: 'pickChaser' },
      { type: 'pickChaser', agent: 'jo' },
      { type: 'pickTarget' },
      { type: 'pickTarget', enemy: 3 },
      { type: 'chaseResult', result: 'empatou', agentAt: 0, enemyAt: 1 },
      { type: 'chaseResult', result: 'agarrou', agentAt: -1, enemyAt: 1 },
      { type: 'chaseResult', result: 'agarrou', agentAt: 0.5, enemyAt: 1 },
      { type: 'chaseResult', result: 'agarrou', agentAt: 0 },
      { type: 'chase' },
    ].map((v) => parseIntent(v).ok);
    expect(bad).not.toContain(true);
  });

  it('mensagens do servidor: tipo conhecido e campos principais', () => {
    const welcome = { t: 'welcome', v: 1, code: 'ABCD', playerId: 'p1', token: 't' };
    expect(parseServerMessage(JSON.stringify(welcome))).toEqual({ ok: true, msg: welcome });
    expect(parseServerMessage(encode({ t: 'pong', at: 5 }))).toEqual({
      ok: true,
      msg: { t: 'pong', at: 5 },
    });
    expect(parseServerMessage('{"t":"actions","seq":"x"}').ok).toBe(false);
    expect(parseServerMessage('{"t":"hack"}').ok).toBe(false);
    expect(parseServerMessage('nada').ok).toBe(false);
  });
});

describe('endereço do servidor', () => {
  it('padrão: a mesma origem da página, no caminho do WebSocket', () => {
    expect(serverUrl({ protocol: 'http:', host: '192.168.0.10:8080' })).toBe(
      'ws://192.168.0.10:8080/ws',
    );
    expect(serverUrl({ protocol: 'https:', host: 'jogo.exemplo.org' })).toBe(
      'wss://jogo.exemplo.org/ws',
    );
  });

  it('configurado (modo online): wss, https ou só o host', () => {
    const page = { protocol: 'https:', host: 'usuario.github.io' };
    expect(serverUrl(page, 'wss://ibama.fly.dev/ws')).toBe('wss://ibama.fly.dev/ws');
    expect(serverUrl(page, 'https://ibama.fly.dev/')).toBe('wss://ibama.fly.dev/ws');
    expect(serverUrl(page, 'ibama.fly.dev')).toBe('wss://ibama.fly.dev/ws');
    expect(serverUrl(page, '  ')).toBe('wss://usuario.github.io/ws');
  });
});

describe('protocolo: quem o servidor espera', () => {
  it('sem espera do motor, ninguém; numa espera, o agente e quem joga com ele', () => {
    const lobby = {
      agents: {
        helena: { owner: 'p1', controller: 'p2', points: ZERO_STATS },
        davi: { owner: 'p2', controller: 'p2', points: ZERO_STATS },
        iara: { owner: 'p3', controller: 'p3', points: ZERO_STATS },
      },
    } as unknown as LobbyView;
    const s = initialGameState({
      order: ['helena', 'davi', 'iara'],
      positions: { helena: { col: 0, row: 0 }, davi: { col: 1, row: 0 }, iara: { col: 2, row: 0 } },
      captain: null,
      doors: {},
      enemies: [],
    });
    expect(pendingAnswer(s, lobby)).toBeNull();
    const target = { agent: 'helena', options: [] };
    const waiting = { ...s, enemyTurn: { acted: [], chasers: [], targeting: true, target } };
    expect(pendingAnswer(waiting, lobby)).toEqual({ wait: 'alvo', agent: 'helena', player: 'p2' });
    expect(pendingAnswer(waiting, null)).toEqual({ wait: 'alvo', agent: 'helena', player: null });
  });
});
