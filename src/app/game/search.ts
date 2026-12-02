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
 *   no móvel: ele ganha o contorno pulsante dos alvos tocáveis (a aura) e, no zoom, a peça — a
 *   arma, a chave do avião — aparece destacada. Falhando, nada se destaca. Um suspeito que conta
 *   (o caseiro, o piloto) também faz o móvel contar como percebido. Nos esconderijos (o armário
 *   do quarto do Jô) a percepção decide **só** a aura: falhando, o móvel continua tocável e abre
 *   o zoom do mesmo jeito (ver `hiddenSpots`).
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
  /** Aviso quando é achado ("Arma apreendida!"). */
  seized: string;
  /** Cômodo em que se rola percepção ao entrar (colunas e fileiras, inclusive). */
  room: HexRect;
}

/** Passa no teste: tirou mais que o alvo. */
export const beats = (roll: number, target: number): boolean => roll > target;

/** Chance (0..1) de passar num d`sides` precisando de mais que `target`. */
export const chance = (target: number, sides: number = SEARCH_RULES.die): number =>
  Math.min(1, Math.max(0, (sides - target) / sides));

/** Algum passo do caminho (ou a posição de partida) cai dentro do cômodo. */
export const entersRoom = (path: readonly HexCoord[], room: HexRect): boolean => path.some((h) => inStructure(h, room));

/** Colado no móvel: dá para inspecionar. */
export const canReach = (agent: HexCoord, spot: HexCoord): boolean => hexDistance(agent, spot) === 1;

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

/** Um esconderijo como fica no tabuleiro: tocável (abre o zoom) e, se alguém reparou, com aura. */
export interface HiddenSpot<T> {
  item: T;
  /** Contorno pulsante dos alvos tocáveis: só quando alguém reparou (percepção ou um suspeito que contou). */
  aura: boolean;
}

/**
 * Móveis de esconderijo que dá para tocar: todos os que ainda guardam algo (o achado some da
 * lista), tenha alguém passado na percepção ou não. A percepção só acende a aura (`aura`).
 * `veiled` tira da lista o que ainda não se vê (o quarto tomado pela névoa, de porta fechada):
 * tocar nele contaria que há algo ali.
 */
export function hiddenSpots<T extends { id: string }>(
  items: readonly T[],
  noticed: ReadonlySet<string>,
  found: ReadonlySet<string>,
  veiled: (item: T) => boolean = () => false,
): HiddenSpot<T>[] {
  return items.filter((h) => !found.has(h.id) && !veiled(h)).map((item) => ({ item, aura: noticed.has(item.id) }));
}

/**
 * O móvel em `spot` ainda está escondido pela névoa de um cômodo (ver `GameMap.structures[].fog`):
 * a porta do cômodo está fechada e nenhum agente está lá dentro (quem começa ou entra no cômodo
 * já o vê, como no tabuleiro).
 */
export function veiledByFog(
  spot: HexCoord,
  fogs: readonly { room: HexRect; door: HexCoord }[],
  doorClosed: (door: HexCoord) => boolean,
  agents: readonly HexCoord[],
): boolean {
  return fogs.some((f) => inStructure(spot, f.room) && doorClosed(f.door) && !agents.some((a) => inStructure(a, f.room)));
}
