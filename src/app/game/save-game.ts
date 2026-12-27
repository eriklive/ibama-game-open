/**
 * Saves da partida, guardados no navegador (`localStorage`): continuam lá depois de fechar o jogo.
 *
 * - **Automático**: no começo da vez de cada agente (fim do turno anterior, inimigos incluídos)
 *   a partida inteira vira um `SaveState`. Ao abrir o jogo, a tela inicial oferece continuar dele.
 * - **Slots**: o menu de pausa copia o estado do automático (o começo do turno atual) para um
 *   dos slots, e qualquer save carrega de volta.
 *
 * O estado é sempre o de um começo de vez (antes de rolar o movimento): nada de animação no
 * meio, dados na mesa ou zoom aberto. Carregar = remontar o tabuleiro e rolar de novo.
 */
import { Injectable, signal } from '@angular/core';
import type { GameState } from './engine';
import type { Stats } from './stats';

/** Versão do formato: um save de outra versão é ignorado (o jogo muda rápido). */
// 2: a equipe virou o GEF (Helena, Davi e Iara); saves com Ana, Bruno e Clara não abrem mais
// 3: a partida vai inteira como o estado do motor (`core`), sem copiar campo a campo
export const SAVE_VERSION = 3;
export const AUTOSAVE_KEY = 'ibama.save.auto';
export const SLOT_KEY = (n: number) => `ibama.save.slot.${n}`;
/** Quantos slots o menu oferece. */
export const SLOT_COUNT = 3;

/** Id de um save: `auto` ou o número do slot. */
export type SaveId = 'auto' | number;

/**
 * A partida num começo de vez: o estado do motor inteiro (`core`, só dados simples) mais o que
 * fica fora dele (a escalação) e um resumo para a lista do menu.
 */
export interface SaveState {
  version: number;
  /** Quando foi salvo (`Date.now()`). */
  savedAt: number;
  mapId: string;
  /** Nome do mapa, para a lista de saves. */
  mapName: string;
  /** Rodada (o "Turno N" do bilhete), para a lista de saves. */
  round: number;
  /** Quem joga agora (nome), para a lista de saves. */
  activeName: string;

  /** Escalação: pontos de cada agente e o Capitão. */
  roster: { points: Record<string, Stats>; captain: string | null };

  /** A partida no motor (ver `engine/state.ts`). */
  core: GameState;
}

/**
 * O estado do motor de um save, pronto para jogar: vem tudo do save, menos o que sai da escalação
 * e da equipe atual (`fresh`, uma partida nova já com a escalação do save) e o que é do meio de
 * uma vez (dados, movimento, Comando, conversa, perseguição), que recomeça porque o save é sempre um começo de vez.
 */
export function restoreCore(saved: GameState, fresh: GameState): GameState {
  return {
    ...fresh,
    ...saved,
    order: fresh.order,
    loadouts: fresh.loadouts,
    captain: fresh.captain,
    activeIndex: Math.min(Math.max(0, saved.activeIndex), fresh.order.length - 1),
    // um agente que o save não tem fica onde a partida nova o põe
    positions: { ...fresh.positions, ...saved.positions },
    dice: fresh.dice,
    movesLeft: fresh.movesLeft,
    commandsUsed: fresh.commandsUsed,
    talk: null,
    // começo de vez: nenhum turno inimigo, voz de prisão ou perseguição pela metade
    enemyTurn: null,
    arrest: null,
    chase: null,
    over: false,
  };
}

/** Resumo de um save para a tela do menu. */
export interface SaveSummary {
  id: SaveId;
  mapId: string;
  mapName: string;
  round: number;
  activeName: string;
  savedAt: number;
}

const keyOf = (id: SaveId) => (id === 'auto' ? AUTOSAVE_KEY : SLOT_KEY(id));

/** Lê um save cru; qualquer coisa estranha (versão velha, JSON quebrado) vira `null`. */
export function parseSave(raw: string | null): SaveState | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<SaveState>;
    if (
      !s ||
      s.version !== SAVE_VERSION ||
      typeof s.mapId !== 'string' ||
      typeof s.core !== 'object' ||
      !s.core ||
      typeof s.core.positions !== 'object' ||
      !Array.isArray(s.core.enemies)
    )
      return null;
    return s as SaveState;
  } catch {
    return null;
  }
}

export const summaryOf = (id: SaveId, s: SaveState): SaveSummary => ({
  id,
  mapId: s.mapId,
  mapName: s.mapName,
  round: s.round,
  activeName: s.activeName,
  savedAt: s.savedAt,
});

/** "26/11 18:40": quando um save foi feito, curto. */
export function savedAtLabel(t: number): string {
  const d = new Date(t);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getDate())}/${two(d.getMonth() + 1)} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/**
 * Os saves que a tela inicial oferece: o automático (a última partida jogada) primeiro, depois os
 * slots, do mais novo ao mais antigo. Fica de fora o de um mapa que não existe mais (`playable`).
 */
export function savesToContinue(
  { auto, slots }: ReturnType<SaveGames['summaries']>,
  playable: (mapId: string) => boolean,
): SaveSummary[] {
  const filled = slots.flatMap((s) => s.save ?? []).sort((a, b) => b.savedAt - a.savedAt);
  return [...(auto ? [auto] : []), ...filled].filter((s) => playable(s.mapId));
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function localStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Os saves do navegador. A lista (`summaries`) é um sinal: o menu se atualiza quando o automático
 * grava no fim do turno ou um slot é sobrescrito.
 */
@Injectable({ providedIn: 'root' })
export class SaveGames {
  private readonly store: Store | null;
  private readonly version = signal(0);

  constructor() {
    this.store = localStore();
  }

  /** Dá para salvar (sem armazenamento, no modo privado de alguns navegadores, não dá). */
  get supported(): boolean {
    return !!this.store;
  }

  read(id: SaveId): SaveState | null {
    try {
      return parseSave(this.store?.getItem(keyOf(id)) ?? null);
    } catch {
      return null;
    }
  }

  write(id: SaveId, state: SaveState): boolean {
    try {
      this.store?.setItem(keyOf(id), JSON.stringify(state));
      this.version.update((v) => v + 1);
      return !!this.store;
    } catch {
      // cota cheia ou armazenamento bloqueado
      return false;
    }
  }

  clear(id: SaveId): void {
    try {
      this.store?.removeItem(keyOf(id));
    } catch {
      // nada a fazer
    }
    this.version.update((v) => v + 1);
  }

  /** Automático e slots, na ordem do menu (`null` = vazio). */
  summaries(): { auto: SaveSummary | null; slots: { slot: number; save: SaveSummary | null }[] } {
    this.version();
    const auto = this.read('auto');
    return {
      auto: auto && summaryOf('auto', auto),
      slots: Array.from({ length: SLOT_COUNT }, (_, i) => {
        const s = this.read(i + 1);
        return { slot: i + 1, save: s && summaryOf(i + 1, s) };
      }),
    };
  }
}
