/**
 * Estruturas (casas, hangar): o que fica dentro da planta e quando o telhado some. Regra pura,
 * sem three.js, para o motor (`engine/`) e o tabuleiro usarem a mesma. Reexportado por `maps.ts`.
 */
import { HexCoord, hexDistance } from './hex';
import type { HexRect } from './maps';

/** Distância (em hexágonos) a partir da qual o interior de uma estrutura deixa de ser desenhado. */
export const STRUCTURE_SIGHT = 6;

/** O hexágono fica na planta da estrutura (paredes e portas inclusive). */
export const inStructure = (h: HexCoord, rect: HexRect): boolean =>
  h.col >= rect.cols[0] && h.col <= rect.cols[1] && h.row >= rect.rows[0] && h.row <= rect.rows[1];

/** Passos de um hexágono até a estrutura (0 se estiver nela). */
export function stepsToStructure(h: HexCoord, rect: HexRect): number {
  if (inStructure(h, rect)) return 0;
  const [c0, c1] = rect.cols;
  const [r0, r1] = rect.rows;
  // de fora, o hexágono mais próximo está sempre no perímetro
  let best = Infinity;
  for (let col = c0; col <= c1; col++) {
    best = Math.min(best, hexDistance(h, { col, row: r0 }), hexDistance(h, { col, row: r1 }));
  }
  for (let row = r0; row <= r1; row++) {
    best = Math.min(best, hexDistance(h, { col: c0, row }), hexDistance(h, { col: c1, row }));
  }
  return best;
}

/** Distância (em hexágonos) de uma porta a partir da qual o teto some para mostrar o interior. */
export const DOOR_REVEAL = 2;

/**
 * O que se desenha de uma estrutura, dadas as posições dos agentes: o teto some quando
 * algum agente entra ou está a até `DOOR_REVEAL` hexágonos de uma das portas (`doors`) —
 * ao se afastar da porta, ele volta. O que há dentro só aparece com um agente a até
 * `sight` hexágonos dela.
 */
export function structureView(
  rect: HexRect,
  agents: Iterable<HexCoord>,
  doors: readonly HexCoord[] = [],
  sight = STRUCTURE_SIGHT,
): { roof: boolean; interior: boolean } {
  let roof = true;
  let interior = false;
  for (const a of agents) {
    if (inStructure(a, rect) || doors.some((d) => hexDistance(a, d) <= DOOR_REVEAL)) roof = false;
    if (stepsToStructure(a, rect) <= sight) interior = true;
  }
  return { roof, interior };
}

/**
 * Para onde corre a parede que passa pelo hexágono `h` da estrutura: `row` (no sentido X, como
 * as paredes do fundo e da frente) ou `col` (no sentido Z, como as laterais). Nas paredes de
 * fora, o lado decide; dentro (divisórias), os vizinhos sólidos (`solid`: paredes e portas): uma
 * divisória que corre numa fileira tem parede a leste e a oeste, a de uma coluna, ao norte e ao
 * sul. Sem vizinho nenhum, vale coluna (o caso das divisórias antigas, sempre em coluna).
 */
export function wallAxis(h: HexCoord, rect: HexRect, solid: ReadonlySet<string>): 'row' | 'col' {
  if (h.row === rect.rows[0] || h.row === rect.rows[1]) return 'row';
  if (h.col === rect.cols[0] || h.col === rect.cols[1]) return 'col';
  const has = (col: number, row: number) => solid.has(`${col},${row}`);
  const across = +has(h.col - 1, h.row) + +has(h.col + 1, h.row);
  const along = +has(h.col, h.row - 1) + +has(h.col, h.row + 1);
  return across > along ? 'row' : 'col';
}
