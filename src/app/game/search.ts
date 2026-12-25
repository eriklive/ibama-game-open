import { HexCoord, hexDistance } from './hex';
import type { HexRect } from './maps';

/** Dentro do retângulo (colunas e fileiras, inclusive). Local para não puxar `maps.ts` (e o 3D) junto. */
const inStructure = (h: HexCoord, rect: HexRect): boolean =>
  h.col >= rect.cols[0] && h.col <= rect.cols[1] && h.row >= rect.rows[0] && h.row <= rect.rows[1];

/**
 * Testes de dados fora do movimento: todos com 1d20, e passa quem tira **mais que** o número
 * da regra.
 *
 * - `notice` (percepção passiva): quem anda pelo cômodo de um móvel com algo escondido (o armário
 *   do caseiro, o fundo do hangar com o quadro de chaves) rola percepção uma vez. Passando, repara
 *   no móvel: ele ganha o contorno pulsante dos alvos tocáveis e a equipe passa a poder abri-lo
 *   (zoom, com a peça — a arma, a chave do avião — destacada). Falhando, nada se destaca. Um
 *   suspeito que conta (o caseiro, o piloto) também faz o móvel contar como percebido.
 */
export const SEARCH_RULES = {
  die: 20,
  notice: 6,
} as const;

/** Algo escondido no mapa (a arma no armário, por exemplo). */
export interface HiddenItem {
  id: string;
  /** Nome do que está escondido ("arma"). */
  name: string;
  /** Onde está guardado ("armário"): o hexágono do móvel. */
  furniture: string;
  /** Título do zoom no móvel ("Armário do caseiro"). */
  title: string;
  /** O móvel com a preposição, para as frases ("no armário"). */
  at: string;
  /** O que se vê tocando no resto do móvel ("Potes, latas e roupa dobrada."). */
  clutter: string;
  /** O que se destaca no zoom do móvel ("Uma coronha de madeira…"). */
  glimpse: string;
  spot: HexCoord;
  /** Hexágonos que ele ocupa, quando é mais que o `spot` (a máquina sob a folhagem). */
  hexes?: HexCoord[];
  /**
   * Não é algo que se leva, é algo que se descobre: os textos do zoom no lugar de "Toque nela
   * para pegar" (a folhagem sai e o que estava embaixo fica no mapa).
   */
  uncover?: { hint: string; button: string; item: string };
  /** Aviso quando é achado ("Arma apreendida!"). */
  seized: string;
  /** Cômodo em que se rola percepção ao entrar (colunas e fileiras, inclusive). */
  room: HexRect;
}

/**
 * Pista: alguém da equipe pisou nas marcas de esteira do chão (`GameMap.tracks`). Só depois disso
 * os agentes podem falar delas no interrogatório.
 */
export const TRACKS_SEEN = 'marcas-esteira';

/** Passa no teste: tirou mais que o alvo. */
export const beats = (roll: number, target: number): boolean => roll > target;

/** Chance (0..1) de passar num d`sides` precisando de mais que `target`. */
export const chance = (target: number, sides: number = SEARCH_RULES.die): number =>
  Math.min(1, Math.max(0, (sides - target) / sides));

/** Algum passo do caminho (ou a posição de partida) cai dentro do cômodo. */
export const entersRoom = (path: readonly HexCoord[], room: HexRect): boolean => path.some((h) => inStructure(h, room));

/** Hexágonos que o esconderijo ocupa. */
export const hiddenHexes = (item: Pick<HiddenItem, 'spot' | 'hexes'>): readonly HexCoord[] => item.hexes ?? [item.spot];

/** Colado no móvel: dá para inspecionar. */
export const canReach = (agent: HexCoord, item: Pick<HiddenItem, 'spot' | 'hexes'>): boolean =>
  Math.min(...hiddenHexes(item).map((h) => hexDistance(agent, h))) === 1;

/**
 * Precisa rolar percepção: o agente `who` entrou (pelo `path`) no cômodo do móvel `id`, ainda
 * não rolou ali e ninguém reparou nele. Já percebido — por um teste ou porque alguém contou
 * (um suspeito que confessa, ver `Outcome.notices` em `interrogation.ts`) — não rola mais.
 */
export function needsNoticeRoll(
  item: { id: string; room: HexRect },
  who: string,
  path: readonly HexCoord[],
  noticed: ReadonlySet<string>,
  rolled: ReadonlySet<string>,
): boolean {
  return !noticed.has(item.id) && !rolled.has(`${item.id}:${who}`) && entersRoom(path, item.room);
}
