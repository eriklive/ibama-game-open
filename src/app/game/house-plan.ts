import { HexCoord, hexNeighbors, hexToWorld } from './hex';
import type { Ground } from './maps';

/**
 * Piso dos hexágonos de parede das estruturas (casa do Jô, hangar…). As paredes são retas (ver
 * `buildHouse` e `buildHangar`): as laterais e as divisórias passam pelo centro da coluna; a do
 * fundo e a da frente, na média das fileiras par e ímpar (as colunas ímpares ficam meio hexágono
 * abaixo), a 1/4 do hexágono do centro. Cada hexágono que a parede corta fica com o chão do
 * entorno e, por cima, a parte de dentro com o piso da estrutura: o hexágono recortado pelo
 * retângulo de dentro (`wallFloor`, a mesma regra para todas as estruturas).
 *
 * Saem poucos padrões, que se repetem girados/espelhados em cada parede: meio a meio
 * (laterais), as faixas de 1/4 e 3/4 (fundo e frente, colunas pares e ímpares) e as quinas
 * (cantos).
 */

/** Retângulo de uma estrutura (colunas e fileiras das paredes, inclusive). */
export interface PlanRect {
  cols: [number, number];
  rows: [number, number];
}

export interface Point {
  x: number;
  z: number;
}

/** Retângulo do lado de dentro das paredes, no mundo (as linhas por onde as paredes passam; casa ou hangar). */
export function houseInterior(
  rect: PlanRect,
  size = 1,
): { x0: number; x1: number; z0: number; z1: number } {
  const quarter = (Math.sqrt(3) * size) / 4;
  return {
    x0: hexToWorld({ col: rect.cols[0], row: 0 }, size).x,
    x1: hexToWorld({ col: rect.cols[1], row: 0 }, size).x,
    z0: hexToWorld({ col: 0, row: rect.rows[0] }, size).z + quarter,
    z1: hexToWorld({ col: 0, row: rect.rows[1] }, size).z + quarter,
  };
}

/**
 * Vão de uma porta na parede reta da estrutura: o meio dele (no chão), a largura (de um trecho de
 * parede ao outro) e se a parede corre no sentido X (fundo e frente) ou Z (laterais e
 * divisórias). `wall` é o nome do trecho de parede, o mesmo de `buildHouse`.
 */
export interface DoorOpening {
  x: number;
  z: number;
  width: number;
  horizontal: boolean;
  wall: string;
}

export function doorOpening(door: HexCoord, rect: PlanRect, size = 1): DoorOpening {
  const horizontal = door.row === rect.rows[0] || door.row === rect.rows[1];
  const p = hexToWorld(door, size);
  return {
    x: p.x,
    // fundo e frente passam na média das fileiras par e ímpar (ver `houseInterior`)
    z: horizontal ? hexToWorld({ col: 0, row: door.row }, size).z + (Math.sqrt(3) * size) / 4 : p.z,
    width: horizontal ? 1.5 * size : Math.sqrt(3) * size,
    horizontal,
    wall: horizontal ? `row ${door.row}` : `col ${door.col}`,
  };
}

/** Recorta um polígono convexo pelo semiplano `n · p <= c` (Sutherland–Hodgman). */
function clip(poly: Point[], nx: number, nz: number, c: number): Point[] {
  const out: Point[] = [];
  const d = (p: Point) => nx * p.x + nz * p.z - c;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = d(a);
    const db = d(b);
    if (da <= 0) out.push(a);
    if (da * db < 0) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  return out;
}

/** Área de um polígono (fórmula do laço; sinal pelo sentido). */
const area = (poly: Point[]): number =>
  Math.abs(
    poly.reduce(
      (s, p, i) => s + p.x * poly[(i + 1) % poly.length].z - poly[(i + 1) % poly.length].x * p.z,
      0,
    ),
  ) / 2;

/**
 * Parte de dentro da estrutura num hexágono de raio `radius` (em volta do centro dele): o contorno
 * relativo ao centro e que fração do hexágono ela cobre (0 = todo fora, 1 = todo dentro).
 */
export function wallFloorShape(
  h: HexCoord,
  rect: PlanRect,
  size = 1,
  radius = size,
): { shape: Point[]; fraction: number } {
  const c = hexToWorld(h, size);
  const { x0, x1, z0, z1 } = houseInterior(rect, size);
  const hex: Point[] = Array.from({ length: 6 }, (_, i) => ({
    x: Math.cos((i * Math.PI) / 3) * radius,
    z: Math.sin((i * Math.PI) / 3) * radius,
  }));
  let shape = hex;
  shape = clip(shape, -1, 0, -(x0 - c.x));
  shape = clip(shape, 1, 0, x1 - c.x);
  shape = clip(shape, 0, -1, -(z0 - c.z));
  shape = clip(shape, 0, 1, z1 - c.z);
  const fraction = shape.length >= 3 ? area(shape) / area(hex) : 0;
  return { shape: fraction > 0 ? shape : [], fraction };
}

/** Piso de um hexágono de parede: o chão dele inteiro e, por cima, o recorte com o piso de dentro. */
export interface WallFloor {
  /** Chão do hexágono inteiro: o piso de dentro (`floor`) ou o chão do entorno. */
  ground: Ground;
  /** Recorte de dentro (relativo ao centro), com o piso da estrutura; vazio se não há recorte. */
  inner: Point[];
}

/**
 * Piso "meio a meio" de um hexágono de parede de estrutura (casa, hangar): a parte de fora fica
 * com o chão do entorno (o de um vizinho fora da planta; grama se não houver) e a de dentro, com
 * o piso. As portas e os hexágonos todos de dentro (divisórias) ficam inteiros de piso.
 * `groundAt` diz o chão de cada hexágono do mapa.
 */
export function wallFloor(
  h: HexCoord,
  rect: PlanRect,
  opts: { groundAt?: (h: HexCoord) => Ground | undefined; door?: boolean; size?: number; radius?: number } = {},
): WallFloor {
  const { shape, fraction } = wallFloorShape(h, rect, opts.size ?? 1, opts.radius ?? opts.size ?? 1);
  if (opts.door || fraction > 0.999) return { ground: 'floor', inner: [] };
  const inRect = (n: HexCoord) =>
    n.col >= rect.cols[0] && n.col <= rect.cols[1] && n.row >= rect.rows[0] && n.row <= rect.rows[1];
  const out = hexNeighbors(h).find((n) => !inRect(n));
  const around = (out && opts.groundAt?.(out)) || 'grass';
  return { ground: around === 'floor' ? 'grass' : around, inner: shape.length >= 3 ? shape : [] };
}
