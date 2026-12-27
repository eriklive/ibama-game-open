// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AUTOSAVE_KEY,
  SAVE_VERSION,
  SLOT_COUNT,
  SaveGames,
  SaveState,
  parseSave,
  restoreCore,
  savedAtLabel,
  savesToContinue,
} from './save-game';
import { GameState, initialGameState } from './engine';

const core = (over: Partial<GameState> = {}): GameState => ({
  ...initialGameState({ order: ['helena', 'davi'], positions: { helena: { col: 1, row: 2 }, davi: { col: 2, row: 2 } } }),
  ...over,
});

const state = (over: Partial<SaveState> = {}): SaveState => ({
  version: SAVE_VERSION,
  savedAt: new Date(2026, 10, 26, 18, 5).getTime(),
  mapId: 'aeroporto',
  mapName: 'Aeroporto',
  round: 3,
  activeName: 'Helena',
  roster: { points: {}, captain: 'helena' },
  core: core({ turn: 9, burned: ['aviao'], hasKey: true, dialogues: { piloto: { asked: ['q1'], unlocked: [] } } }),
  ...over,
});

describe('saves do navegador', () => {
  beforeEach(() => localStorage.clear());

  it('ignora save de outra versão ou quebrado', () => {
    expect(parseSave(null)).toBeNull();
    expect(parseSave('{oops')).toBeNull();
    expect(parseSave(JSON.stringify(state({ version: SAVE_VERSION + 1 })))).toBeNull();
    expect(parseSave(JSON.stringify(state()))?.round).toBe(3);
    // formato antigo (campos soltos, sem o estado do motor)
    const { core: _, ...old } = state();
    expect(parseSave(JSON.stringify({ ...old, positions: [] }))).toBeNull();
  });

  it('grava e lê o automático e os slots, com a lista do menu', () => {
    const saves = new SaveGames();
    expect(saves.summaries().auto).toBeNull();
    expect(saves.summaries().slots).toHaveLength(SLOT_COUNT);

    saves.write('auto', state());
    saves.write(2, state({ round: 5, activeName: 'Iara' }));
    expect(localStorage.getItem(AUTOSAVE_KEY)).not.toBeNull();

    const list = saves.summaries();
    expect(list.auto).toMatchObject({ id: 'auto', round: 3, mapName: 'Aeroporto' });
    expect(list.slots.map((s) => s.save?.round ?? null)).toEqual([null, 5, null]);
    expect(saves.read(2)?.core.dialogues).toEqual({ piloto: { asked: ['q1'], unlocked: [] } });
    // o estado do motor volta igual (só dados simples)
    expect(saves.read('auto')?.core).toEqual(state().core);

    saves.clear('auto');
    expect(saves.read('auto')).toBeNull();
    expect(saves.read(2)).not.toBeNull();
  });

  it('savesToContinue: automático primeiro, slots do mais novo ao mais antigo, só mapas que existem', () => {
    const saves = new SaveGames();
    const playable = (id: string) => id !== 'apagado';
    expect(savesToContinue(saves.summaries(), playable)).toEqual([]);

    saves.write(1, state({ savedAt: 10 }));
    saves.write(2, state({ savedAt: 30 }));
    saves.write(3, state({ savedAt: 40, mapId: 'apagado' }));
    expect(savesToContinue(saves.summaries(), playable).map((s) => s.id)).toEqual([2, 1]);

    saves.write('auto', state({ savedAt: 20 }));
    expect(savesToContinue(saves.summaries(), playable).map((s) => s.id)).toEqual(['auto', 2, 1]);
  });

  it('restoreCore: volta tudo do save, menos escalação, equipe e o que é do meio de uma vez', () => {
    const saved = core({
      turn: 9,
      activeIndex: 7,
      positions: { helena: { col: 5, row: 5 } },
      dice: [4, 4],
      movesLeft: 3,
      commandsUsed: 1,
      captain: 'davi',
      over: true,
      spottedAgents: ['helena'],
      caughtThisRound: ['g'],
    });
    const fresh = core({ captain: 'helena', loadouts: { helena: { stats: {} } as never } });
    const out = restoreCore(saved, fresh);
    expect(out).toMatchObject({ turn: 9, spottedAgents: ['helena'], caughtThisRound: ['g'] });
    expect(out.positions).toEqual({ helena: { col: 5, row: 5 }, davi: { col: 2, row: 2 } });
    expect(out.activeIndex).toBe(1);
    expect(out).toMatchObject({ dice: [], movesLeft: 0, commandsUsed: 0, captain: 'helena', over: false, talk: null });
    expect(out.loadouts).toBe(fresh.loadouts);
    // turno inimigo, voz de prisão e perseguição nunca ficam pela metade num save
    expect(out).toMatchObject({ enemyTurn: null, arrest: null, chase: null });
  });

  it('mostra quando foi salvo em dia/mês hora:minuto', () => {
    expect(savedAtLabel(new Date(2026, 10, 26, 18, 5).getTime())).toBe('26/11 18:05');
  });
});
