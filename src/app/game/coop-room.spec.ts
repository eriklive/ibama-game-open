import { describe, expect, it } from 'vitest';
import {
  closedText,
  coopTarget,
  fatalErrorText,
  inviteUrl,
  isGameServerHealth,
  listNames,
  parseRoomCode,
  rejectedText,
  roomModel,
} from './coop-room';
import type { LobbyView } from './net/protocol';
import { ZERO_STATS } from './stats';

const lobby = (extra: Partial<LobbyView> = {}): LobbyView => ({
  code: 'ABCD',
  phase: 'lobby',
  host: 'p1',
  mapId: 'aeroporto',
  captain: 'helena',
  players: [
    { id: 'p1', name: 'Ana', connected: true },
    { id: 'p2', name: 'Bia', connected: true },
  ],
  agents: {
    helena: { owner: 'p1', controller: 'p1', points: { ...ZERO_STATS, vigor: 1 } },
    davi: { owner: 'p2', controller: 'p2', points: ZERO_STATS },
    iara: { owner: null, controller: 'p1', points: ZERO_STATS },
  },
  ...extra,
});

describe('roomModel', () => {
  it('diz de quem é cada agente e quem pode mexer em quê', () => {
    const m = roomModel(lobby(), 'p2');
    const [helena, davi, iara] = m.agents;
    expect(m.isHost).toBe(false);
    expect(m.hostName).toBe('Ana');
    expect(helena).toMatchObject({ ownerName: 'Ana', mine: false, canPick: false, canEdit: false, tag: 'Ana' });
    expect(davi).toMatchObject({ mine: true, canRelease: true, canEdit: true, tag: 'você' });
    expect(iara).toMatchObject({ free: true, canPick: true, canEdit: false, tag: 'livre' });
    expect(m.waiting).toBe('Esperando Ana começar');
  });

  it('o dono da sala mexe na ficha dos agentes livres e fica com eles ao começar', () => {
    const m = roomModel(lobby(), 'p1');
    expect(m.isHost).toBe(true);
    expect(m.waiting).toBeNull();
    expect(m.agents[2].canEdit).toBe(true);
    expect(m.startNote).toBe('Iara fica com você.');
    const none = roomModel(
      lobby({
        agents: {
          helena: { owner: null, controller: 'p1', points: ZERO_STATS },
          davi: { owner: null, controller: 'p1', points: ZERO_STATS },
          iara: { owner: null, controller: 'p1', points: ZERO_STATS },
        },
      }),
      'p1',
    );
    expect(none.startNote).toBe('Helena, Davi e Iara ficam com você.');
    const full = roomModel(
      lobby({ agents: { ...lobby().agents, iara: { owner: 'p2', controller: 'p2', points: ZERO_STATS } } }),
      'p1',
    );
    expect(full.startNote).toBe('Cada agente já tem jogador.');
  });

  it('classe, base e pontos livres seguem o Capitão', () => {
    const m = roomModel(lobby(), 'p1');
    expect(m.agents[0]).toMatchObject({ captain: true, className: 'Capitão', freePoints: 0 });
    expect(m.agents[0].base.iniciativa).toBe(1);
    expect(m.agents[1]).toMatchObject({ captain: false, className: 'Agente', freePoints: 1 });
    expect(m.agents[1].base.agilidade).toBe(1);
  });

  it('marca quem caiu e lista os agentes de cada jogador', () => {
    const m = roomModel(
      lobby({
        players: [
          { id: 'p1', name: 'Ana', connected: true },
          { id: 'p2', name: 'Bia', connected: false },
        ],
      }),
      'p1',
    );
    expect(m.players[1]).toMatchObject({ connected: false, host: false, me: false, agents: ['Davi'] });
    expect(m.players[0]).toMatchObject({ host: true, me: true, agents: ['Helena'] });
    expect(m.agents[1]).toMatchObject({ ownerAway: true, tag: 'Bia (caiu)' });
    expect(m.seatsLeft).toBe(1);
  });

  it('com a partida andando ninguém pega, solta nem mexe na ficha', () => {
    const m = roomModel(lobby({ phase: 'playing' }), 'p1');
    expect(m.playing).toBe(true);
    expect(m.agents.some((a) => a.canPick || a.canRelease || a.canEdit)).toBe(false);
  });

  it('antes do welcome, ninguém é "eu"', () => {
    const m = roomModel(lobby(), null);
    expect(m.isHost).toBe(false);
    expect(m.agents.some((a) => a.mine || a.canPick)).toBe(false);
  });
});

describe('coopTarget', () => {
  it('sala de espera, partida só com o estado, nada sem sala', () => {
    expect(coopTarget(null, false)).toBeNull();
    expect(coopTarget(lobby(), false)).toEqual({ commands: ['/lobby', 'aeroporto'], code: 'ABCD' });
    expect(coopTarget(lobby({ phase: 'playing' }), false)).toBeNull();
    expect(coopTarget(lobby({ phase: 'playing' }), true)).toEqual({
      commands: ['/jogo', 'aeroporto'],
      code: 'ABCD',
    });
  });
});

describe('códigos e textos', () => {
  it('normaliza o código e explica o que está errado', () => {
    expect(parseRoomCode(' ab-cd ')).toEqual({ code: 'ABCD' });
    expect(parseRoomCode('')).toEqual({ problem: 'Digite o código da sala.' });
    expect(parseRoomCode('abc')).toHaveProperty('problem');
    expect(parseRoomCode('AB0D')).toHaveProperty('problem');
  });

  it('erros do servidor em linguagem de gente', () => {
    expect(fatalErrorText('room-not-found', 'ABCD')).toContain('sala ABCD');
    expect(fatalErrorText('room-full', 'ABCD')).toMatch(/^A sala ABCD já está cheia/);
    expect(fatalErrorText('in-progress', 'ABCD')).toContain('da sala ABCD já começou');
    expect(fatalErrorText('in-progress')).toContain('dessa sala');
    expect(fatalErrorText('version')).toContain('versões diferentes');
    expect(fatalErrorText('server-full')).toContain('lotado');
    expect(closedText('left')).toBeNull();
    expect(closedText('expired')).toContain('fechou');
  });

  it('troca o id do agente pelo nome na recusa', () => {
    expect(rejectedText('davi já é de Ana')).toBe('Davi já é de Ana');
    expect(rejectedText('é a vez de iara (Bia)')).toBe('É a vez de Iara (Bia)');
  });

  it('lista de nomes, convite e saúde do servidor', () => {
    expect(listNames([])).toBe('');
    expect(listNames(['Ana'])).toBe('Ana');
    expect(listNames(['Ana', 'Bia'])).toBe('Ana e Bia');
    expect(inviteUrl({ origin: 'http://192.168.0.5:8080', pathname: '/' }, 'ABCD')).toBe(
      'http://192.168.0.5:8080/#/?sala=ABCD',
    );
    expect(isGameServerHealth({ ok: true, protocol: 1, rooms: 0 })).toBe(true);
    expect(isGameServerHealth('<html>')).toBe(false);
    expect(isGameServerHealth(null)).toBe(false);
  });
});
