/**
 * Grid hexagonal "flat-top" com coordenadas offset "odd-q"
 * (colunas ímpares deslocadas meio hexágono para baixo), o mesmo
 * layout usado nos esboços de tabuleiro do canvas de referências.
 */
export interface HexCoord {
  col: number;
  row: number;
}

interface Cube {
  x: number;
  y: number;
  z: number;
}

export const hexKey = (h: HexCoord): string => `${h.col},${h.row}`;

export const sameHex = (a: HexCoord | null, b: HexCoord | null): boolean =>
  !!a && !!b && a.col === b.col && a.row === b.row;

function toCube(h: HexCoord): Cube {
  const x = h.col;
  const z = h.row - (h.col - (h.col & 1)) / 2;
  return { x, y: -x - z, z };
}

function fromCube(c: Cube): HexCoord {
  const col = c.x;
  const row = c.z + (c.x - (c.x & 1)) / 2;
  return { col, row };
}

function roundCube(x: number, y: number, z: number): Cube {
  let rx = Math.round(x);
  let ry = Math.round(y);
  let rz = Math.round(z);
  const dx = Math.abs(rx - x);
  const dy = Math.abs(ry - y);
  const dz = Math.abs(rz - z);
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (dy > dz) ry = -rx - rz;
  else rz = -rx - ry;
  return { x: rx, y: ry, z: rz };
}

export function hexDistance(a: HexCoord, b: HexCoord): number {
  const ca = toCube(a);
  const cb = toCube(b);
  return Math.max(Math.abs(ca.x - cb.x), Math.abs(ca.y - cb.y), Math.abs(ca.z - cb.z));
}

/** Hexágonos até `range` passos de `from` (sem incluir a origem) que ficam dentro da área. */
export function hexesInRange(from: HexCoord, range: number, area: HexArea): HexCoord[] {
  const out: HexCoord[] = [];
  for (let col = from.col - range; col <= from.col + range; col++) {
    for (let row = from.row - range; row <= from.row + range; row++) {
      const h = { col, row };
      const d = hexDistance(from, h);
      if (d > 0 && d <= range && area.has(h)) out.push(h);
    }
  }
  return out;
}

/** Caminho em linha reta de `a` até `b`, incluindo as duas pontas. */
export function hexLine(a: HexCoord, b: HexCoord): HexCoord[] {
  const n = hexDistance(a, b);
  const ca = toCube(a);
  const cb = toCube(b);
  const path: HexCoord[] = [];
  for (let i = 0; i <= n; i++) {
    const t = n === 0 ? 0 : i / n;
    // pequeno deslocamento evita empates exatamente na aresta
    path.push(
      fromCube(
        roundCube(
          ca.x + (cb.x - ca.x) * t + 1e-6,
          ca.y + (cb.y - ca.y) * t + 1e-6,
          ca.z + (cb.z - ca.z) * t - 2e-6,
        ),
      ),
    );
  }
  return path;
}

/** Centro do hexágono no plano XZ do mundo 3D. */
export function hexToWorld(h: HexCoord, size: number): { x: number; z: number } {
  return {
    x: size * 1.5 * h.col,
    z: size * Math.sqrt(3) * (h.row + 0.5 * (h.col & 1)),
  };
}

/** Os 6 vizinhos de um hexágono (podem cair fora do mapa). */
export function hexNeighbors(h: HexCoord): HexCoord[] {
  const c = toCube(h);
  const dirs: [number, number, number][] = [
    [1, -1, 0], [1, 0, -1], [0, 1, -1], [-1, 1, 0], [-1, 0, 1], [0, -1, 1],
  ];
  return dirs.map(([dx, dy, dz]) => fromCube({ x: c.x + dx, y: c.y + dy, z: c.z + dz }));
}

/** Distância entre os centros de dois vizinhos, em unidades de `hexToWorld` com tamanho 1. */
export const HEX_STEP = Math.sqrt(3);

/**
 * Região jogável do tabuleiro: o retângulo de um mapa de teste ou o círculo de uma missão.
 * As regras (alcance, visão, patrulha, fuga) só enxergam hexágonos de dentro dela.
 */
export interface HexArea {
  /** Todos os hexágonos da área. */
  readonly hexes: readonly HexCoord[];
  has(h: HexCoord): boolean;
  /** Na borda: dentro da área, com algum vizinho fora (é por ali que se foge). */
  isEdge(h: HexCoord): boolean;
  /** Cota do hexágono (altura do terreno, em degraus). Sem isto, o terreno é plano. */
  level?(h: HexCoord): number;
}

/**
 * Desníveis: cada hexágono tem uma **cota** (degraus inteiros; ver `GameMap.levels`).
 *
 * - um degrau entre vizinhos é uma **rampa**: subir custa `climbCost` a mais; descer, só o passo;
 * - `cliff` degraus ou mais é um **barranco**: ninguém passa, nem subindo nem descendo;
 * - o terreno tapa a visão, e de cima se enxerga mais longe (ver `lineOfSight` e `visionHexes`).
 */
export const LEVEL_RULES = {
  climbCost: 1,
  cliff: 2,
  /** Hexágonos a mais que se enxerga de cima, olhando para uma cota mais baixa. */
  highGroundSight: 1,
} as const;

/** Cota de um hexágono (0 em terreno plano). */
export const levelOf = (area: HexArea, h: HexCoord): number => area.level?.(h) ?? 0;

/** Custo de passar de `a` para o vizinho `b`, ou `null` se há um barranco entre os dois. */
export function stepCost(area: HexArea, a: HexCoord, b: HexCoord): number | null {
  if (!area.level) return 1;
  const climb = area.level(b) - area.level(a);
  if (Math.abs(climb) >= LEVEL_RULES.cliff) return null;
  return climb > 0 ? 1 + LEVEL_RULES.climbCost : 1;
}

/** Movimento que um caminho gasta a partir de `from` (sem a origem): os passos e as subidas. */
export function pathCost(area: HexArea, from: HexCoord, path: readonly HexCoord[]): number {
  let cost = 0;
  let at = from;
  for (const h of path) {
    cost += stepCost(area, at, h) ?? 1;
    at = h;
  }
  return cost;
}

/** O começo do caminho que cabe em `budget` de movimento. */
export function cutPath(area: HexArea, from: HexCoord, path: readonly HexCoord[], budget: number): HexCoord[] {
  const out: HexCoord[] = [];
  let left = budget;
  let at = from;
  for (const h of path) {
    left -= stepCost(area, at, h) ?? 1;
    if (left < 0) break;
    out.push(h);
    at = h;
  }
  return out;
}

/** A mesma área com relevo: `levels` dá a cota de cada hexágono (chave de `hexKey`; sem entrada, 0). */
export const withLevels = (area: HexArea, levels: Pick<ReadonlyMap<string, number>, 'get'>): HexArea => ({
  ...area,
  level: (h) => levels.get(hexKey(h)) ?? 0,
});

function makeArea(hexes: HexCoord[]): HexArea {
  const keys = new Set(hexes.map(hexKey));
  const has = (h: HexCoord) => keys.has(hexKey(h));
  return { hexes, has, isEdge: (h) => has(h) && hexNeighbors(h).some((n) => !has(n)) };
}

/** Retângulo de `cols` × `rows` a partir de (0, 0). */
export function rectArea(cols: number, rows: number): HexArea {
  const hexes: HexCoord[] = [];
  for (let col = 0; col < cols; col++) for (let row = 0; row < rows; row++) hexes.push({ col, row });
  return makeArea(hexes);
}

/**
 * Círculo de verdade (não o "hexágono" da distância em passos): entram os hexágonos cujo
 * centro fica a até `radius` passos de `center`, medidos em linha reta no plano.
 */
export function circleArea(center: HexCoord, radius: number): HexArea {
  const c = hexToWorld(center, 1);
  const limit = radius * HEX_STEP + 1e-6;
  const hexes: HexCoord[] = [];
  const span = Math.ceil(radius * 1.2) + 1;
  for (let col = center.col - span; col <= center.col + span; col++) {
    for (let row = center.row - span; row <= center.row + span; row++) {
      const p = hexToWorld({ col, row }, 1);
      if (Math.hypot(p.x - c.x, p.z - c.z) <= limit) hexes.push({ col, row });
    }
  }
  return makeArea(hexes);
}

/**
 * Caminhos mais baratos a partir de `from`, sem atravessar hexágonos bloqueados nem barrancos.
 * Devolve, para cada hexágono atingível gastando até `steps` de movimento (exceto a origem), o
 * custo e o hexágono anterior no caminho. Cada passo custa 1 (mais a subida, ver `stepCost`) e
 * o que `extra` cobrar pelo hexágono em que se entra.
 */
export function reachableHexes(
  from: HexCoord,
  steps: number,
  area: HexArea,
  blocked: ReadonlySet<string> = new Set(),
  extra?: (key: string) => number,
): Map<string, { coord: HexCoord; cost: number; prev: string }> {
  const out = new Map<string, { coord: HexCoord; cost: number; prev: string }>();
  const startKey = hexKey(from);
  // fila de prioridade por baldes (custos inteiros e pequenos): no plano, é a busca em largura
  const buckets: { coord: HexCoord; key: string }[][] = [[{ coord: from, key: startKey }]];
  for (let c = 0; c < buckets.length; c++) {
    for (const { coord, key } of buckets[c] ?? []) {
      // já saiu por um custo menor
      if (key !== startKey && out.get(key)!.cost !== c) continue;
      for (const n of hexNeighbors(coord)) {
        const k = hexKey(n);
        if (k === startKey || !area.has(n) || blocked.has(k)) continue;
        const step = stepCost(area, coord, n);
        if (step === null) continue;
        const cost = c + step + (extra?.(k) ?? 0);
        if (cost > steps || cost >= (out.get(k)?.cost ?? Infinity)) continue;
        out.set(k, { coord: n, cost, prev: key });
        (buckets[cost] ??= []).push({ coord: n, key: k });
      }
    }
  }
  return out;
}

/** Reconstrói o caminho (sem a origem) até `to` a partir do resultado de `reachableHexes`. */
export function pathTo(
  reach: ReadonlyMap<string, { coord: HexCoord; prev: string }>,
  to: HexCoord,
): HexCoord[] {
  const path: HexCoord[] = [];
  let node = reach.get(hexKey(to));
  while (node) {
    path.unshift(node.coord);
    node = reach.get(node.prev);
  }
  return path;
}

/** Hexágono que contém o ponto (x, z) do plano do mundo — inverso de `hexToWorld`. */
export function worldToHex(x: number, z: number, size: number): HexCoord {
  const q = x / (1.5 * size);
  const r = z / (Math.sqrt(3) * size) - q / 2;
  const h = fromCube(roundCube(q, -q - r, r));
  return { col: h.col + 0, row: h.row + 0 }; // + 0 troca -0 por 0
}
