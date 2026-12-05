import { describe, expect, it } from 'vitest';
import { GameState, initialMatchState } from './engine';
import { findMap } from './maps';
import { LobbyView } from './net/protocol';
import { ZERO_STATS } from './stats';
import { controllerName, presenceNotices, turnBanner } from './coop';

const lobby = (over: Partial<LobbyView> = {}): LobbyView => ({
  code: 'ABCD',
  phase: 'playing',
  host: 'p1',
  mapId: 'aeroporto',
  captain: null,
  players: [
    { id: 'p1', name: 'Ana', connected: true },
    { id: 'p2', name: 'Bia', connected: true },
  ],
  agents: {
    helena: { owner: 'p1', controller: 'p1', points: ZERO_STATS },
    davi: { owner: 'p2', controller: 'p2', points: ZERO_STATS },
    iara: { owner: 'p1', controller: 'p1', points: ZERO_STATS },
  },
  ...over,
});
const state = (): GameState => initialMatchState(findMap('aeroporto')!);

describe('turnBanner', () => {
  it('na vez do meu agente, nada', () => {
    expect(turnBanner(state(), lobby(), 'p1')).toBeNull();
  });

  it('na vez do agente de outro: de quem é a vez', () => {
    expect(turnBanner(state(), lobby(), 'p2')).toEqual({ text: 'Vez de Helena (Ana)', tone: 'turn' });
    expect(turnBanner(state(), lobby(), 'p2', 'dentro do avião')).toEqual({ text: 'Vez de Helena (Ana): dentro do avião', tone: 'turn' });
  });

  it('o servidor espera outro jogador: esperando', () => {
    const s: GameState = {
      ...state(),
      enemyTurn: { acted: [], chasers: [], targeting: true, target: { agent: 'davi', options: [] } },
    } as unknown as GameState;
    expect(turnBanner(s, lobby(), 'p1')).toEqual({ text: 'Esperando Bia escolher o alvo', tone: 'wait' });
    expect(turnBanner(s, lobby(), 'p2')).toBeNull();
  });

  it('fora da sala ou com a partida encerrada, nada', () => {
    expect(turnBanner(state(), null, 'p1')).toBeNull();
    expect(turnBanner({ ...state(), over: true }, lobby(), 'p2')).toBeNull();
  });
});

describe('controllerName', () => {
  it('o nome de quem joga com o agente', () => {
    expect(controllerName(lobby(), 'davi')).toBe('Bia');
    expect(controllerName(null, 'davi')).toBeNull();
  });
});

describe('presenceNotices', () => {
  it('quem caiu, para quem foram os agentes, e quem voltou', () => {
    const before = lobby();
    const fell = lobby({
      players: [before.players[0], { ...before.players[1], connected: false }],
      agents: { ...before.agents, davi: { owner: 'p2', controller: 'p1', points: ZERO_STATS } },
    });
    expect(presenceNotices(before, fell)).toEqual(['Bia caiu: Davi passa para Ana']);
    expect(presenceNotices(fell, before)).toEqual(['Bia voltou']);
  });

  it('quem saiu da sala', () => {
    const before = lobby();
    expect(presenceNotices(before, lobby({ players: [before.players[0]] }))).toEqual(['Bia saiu da sala']);
  });
});
