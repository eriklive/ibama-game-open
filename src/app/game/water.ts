/**
 * Água: regra pura (sem three.js), usada pelo desenho da superfície (`water-view.ts`), pelos
 * barcos que boiam e pelos agentes que nadam.
 *
 * A peça central é `waveHeight`: a mesma soma de ondas roda no processador (para saber onde o
 * barco boia) e na placa de vídeo (`wavesGlsl` escreve o GLSL com os mesmos números). Uma fonte
 * só: o casco nunca "atravessa" a onda desenhada.
 *
 * Unidades: as do mundo do tabuleiro (raio do hexágono = 1; um metro vale `METER` ≈ 1,33).
 */
import { HexCoord, hexDistance, hexKey, hexToWorld, worldToHex } from './hex';
import type { GameMap } from './maps';
import { METER } from './model-catalog';

// ---------- números ----------

export const WATER = {
  /** Altura da superfície parada (o chão seco fica em 0: a água corre um pouco abaixo da margem). */
  level: -0.14,
  /** Altura do topo do hexágono de água (o leito, visto pela água). */
  bed: -0.42,
  /** Quanto o nadador afunda abaixo da superfície (os pés): a linha d'água fica no peito (1,3 m). */
  swimSink: 1.3 * METER,
  /** Distância da margem até onde a água fica rasa e clara; daí em diante, funda. */
  shallowSpan: 2.2,
  /** Faixa de espuma junto da margem. */
  foamSpan: 0.32,
} as const;

/** Uma onda de seno que corre na direção `dir` (rad no plano XZ). */
export interface Wave {
  dir: number;
  /** Comprimento de onda. */
  length: number;
  /** Altura (metade do vale ao pico). */
  amp: number;
  /** Velocidade (por segundo). */
  speed: number;
  /** Fase inicial (rad): ondas com a mesma direção não somam em cheio. */
  phase: number;
}

/** Rio de mata: ondinhas curtas descendo a corrente, quase sem altura. */
export const RIVER_WAVES: readonly Wave[] = [
  { dir: 0.35, length: 4.6, amp: 0.045, speed: 1.1, phase: 0 },
  { dir: -0.6, length: 2.7, amp: 0.024, speed: 0.85, phase: 1.7 },
  { dir: 1.9, length: 1.6, amp: 0.012, speed: 0.7, phase: 4.1 },
  { dir: 2.8, length: 0.95, amp: 0.006, speed: 0.55, phase: 2.3 },
];

/** Altura máxima que a soma de ondas alcança (acima ou abaixo de `WATER.level`). */
export const maxWaveAmp = (waves: readonly Wave[] = RIVER_WAVES): number => waves.reduce((s, w) => s + w.amp, 0);

/** Fase da onda no ponto (x, z) no tempo t. */
function wavePhase(w: Wave, x: number, z: number, t: number): number {
  const k = (2 * Math.PI) / w.length;
  return k * (Math.cos(w.dir) * x + Math.sin(w.dir) * z - w.speed * t) + w.phase;
}

/** Altura da superfície no ponto (x, z), no tempo `t` (s). */
export function waveHeight(x: number, z: number, t: number, waves: readonly Wave[] = RIVER_WAVES): number {
  let h = WATER.level;
  for (const w of waves) h += w.amp * Math.sin(wavePhase(w, x, z, t));
  return h;
}

/** Inclinação da superfície (derivadas de `waveHeight` em x e em z). */
export function waveSlope(x: number, z: number, t: number, waves: readonly Wave[] = RIVER_WAVES): { dx: number; dz: number } {
  let dx = 0;
  let dz = 0;
  for (const w of waves) {
    const k = (2 * Math.PI) / w.length;
    const c = w.amp * k * Math.cos(wavePhase(w, x, z, t));
    dx += c * Math.cos(w.dir);
    dz += c * Math.sin(w.dir);
  }
  return { dx, dz };
}

const glslFloat = (n: number): string => (Number.isInteger(n) ? `${n}.0` : `${+n.toFixed(6)}`);

/**
 * As mesmas ondas em GLSL: `float waterHeight(vec2 p, float t)` e `vec2 waterSlope(vec2 p, float t)`
 * (as derivadas em x e em z). `p` é o ponto no plano XZ do mundo.
 */
export function wavesGlsl(waves: readonly Wave[] = RIVER_WAVES): string {
  const terms = waves.map((w) => {
    const k = (2 * Math.PI) / w.length;
    const dx = Math.cos(w.dir);
    const dz = Math.sin(w.dir);
    const phase = `(${glslFloat(k)} * (dot(p, vec2(${glslFloat(dx)}, ${glslFloat(dz)})) - ${glslFloat(w.speed)} * t) + ${glslFloat(w.phase)})`;
    return { w, k, dx, dz, phase };
  });
  const height = terms.map(({ w, phase }) => `  h += ${glslFloat(w.amp)} * sin${phase};`).join('\n');
  const slope = terms
    .map(({ w, k, dx, dz, phase }) => `  s += ${glslFloat(w.amp * k)} * cos${phase} * vec2(${glslFloat(dx)}, ${glslFloat(dz)});`)
    .join('\n');
  return [
    `float waterHeight(vec2 p, float t) {\n  float h = ${glslFloat(WATER.level)};\n${height}\n  return h;\n}`,
    `vec2 waterSlope(vec2 p, float t) {\n  vec2 s = vec2(0.0);\n${slope}\n  return s;\n}`,
  ].join('\n');
}

// ---------- flutuação ----------

/** Casco visto de cima: comprimento (proa a popa) e boca (bombordo a boreste), em unidades do mundo. */
export interface Hull {
  length: number;
  width: number;
  /** Quanto do casco fica abaixo da linha d'água. */
  draft: number;
}

/** Como o barco está boiando agora: altura da quilha de referência e inclinações (rad). */
export interface FloatPose {
  /** Altura da origem do barco (a linha d'água do casco fica em `y + draft`). */
  y: number;
  /** Proa para cima: positivo. */
  pitch: number;
  /** Bombordo (esquerda, olhando para a proa) para cima: positivo. */
  roll: number;
}

/**
 * Pose de um casco parado em (x, z), com a proa apontando para `yaw` (rad em torno de Y; 0 = +Z,
 * o mesmo dos modelos do tabuleiro). Amostra a onda na proa, na popa e nos dois bordos: casco
 * comprido "alisa" as ondas curtas (a draga quase não balança; o bote sacode).
 */
export function floatPose(hull: Hull, x: number, z: number, yaw: number, t: number, waves: readonly Wave[] = RIVER_WAVES): FloatPose {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  // esquerda de quem olha para a proa (+Z com yaw 0 → esquerda é +X)
  const lx = fz;
  const lz = -fx;
  const hl = hull.length / 2;
  const hw = hull.width / 2;
  const at = (dx: number, dz: number) => waveHeight(x + dx, z + dz, t, waves);
  const bow = at(fx * hl, fz * hl);
  const stern = at(-fx * hl, -fz * hl);
  const port = at(lx * hw, lz * hw);
  const starboard = at(-lx * hw, -lz * hw);
  const center = at(0, 0);
  const mean = (bow + stern + port + starboard + center * 2) / 6;
  return {
    y: mean - hull.draft,
    pitch: Math.atan2(bow - stern, hull.length),
    roll: Math.atan2(port - starboard, hull.width),
  };
}

/**
 * Aproxima `pose` de `goal` com inércia (o casco não segue a onda na hora: tem peso).
 * `rate` maior = mais leve. Devolve uma pose nova.
 */
export function settleFloat(pose: FloatPose, goal: FloatPose, dt: number, rate: number): FloatPose {
  const k = 1 - Math.exp(-dt * rate);
  return {
    y: pose.y + (goal.y - pose.y) * k,
    pitch: pose.pitch + (goal.pitch - pose.pitch) * k,
    roll: pose.roll + (goal.roll - pose.roll) * k,
  };
}

/** Altura dos pés de quem nada em (x, z): a linha d'água fica no peito e sobe e desce com a onda. */
export const swimmerY = (x: number, z: number, t: number, waves: readonly Wave[] = RIVER_WAVES): number =>
  waveHeight(x, z, t, waves) - WATER.swimSink;

// ---------- margem ----------

/** Raio do círculo inscrito num hexágono de raio `size` (do centro ao meio da aresta). */
const inradius = (size: number) => (size * Math.sqrt(3)) / 2;

/**
 * Distância do ponto (x, z) até a margem mais próxima: 0 em cima da margem, crescendo para o
 * meio do rio, cortada em `max`. Contínua (não tem degrau entre um hexágono e outro), para a cor e
 * a espuma da superfície. Cada hexágono seco conta como um círculo do tamanho do hexágono.
 */
export function shoreDistance(x: number, z: number, isWater: (h: HexCoord) => boolean, size = 1, max = 3): number {
  const here = worldToHex(x, z, size);
  const rings = Math.ceil(max / (size * Math.sqrt(3))) + 1;
  let best = max;
  for (let col = here.col - rings - 1; col <= here.col + rings + 1; col++) {
    for (let row = here.row - rings - 1; row <= here.row + rings + 1; row++) {
      const h = { col, row };
      if (hexDistance(h, here) > rings || isWater(h)) continue;
      const c = hexToWorld(h, size);
      const d = Math.hypot(x - c.x, z - c.z) - inradius(size);
      if (d < best) best = d;
    }
  }
  return Math.max(0, best);
}

// ---------- mapa ----------

/** Hexágonos de água do mapa (chave de `hexKey`). */
export function waterHexes(map: Pick<GameMap, 'ground'>): Set<string> {
  const out = new Set<string>();
  for (const [k, g] of map.ground ?? []) if (g === 'water') out.add(k);
  return out;
}

/** O hexágono é água? */
export const isWater = (map: Pick<GameMap, 'ground'>, h: HexCoord): boolean => map.ground?.get(hexKey(h)) === 'water';

// ---------- embarcações ----------

/** O que boia: o bote de alumínio (voadeira) e a draga de garimpo (balsa). */
export type VesselKind = 'bote' | 'draga';

export interface VesselDef {
  name: string;
  hull: Hull;
  /**
   * Como bloqueia: `high` passagem e visão (a cabine da draga), `low` só passagem (o bote: quem
   * nada colado nele fica escondido, como atrás de carga baixa).
   */
  blocks: 'high' | 'low';
  /** Raio do que ocupa no tabuleiro, em passos: 0 = só o hexágono, 1 = ele e os 6 vizinhos… */
  footprint: number;
  /** Peso na água: quanto mais leve, mais rápido segue a onda (ver `settleFloat`). */
  settle: number;
}

export const VESSELS: Record<VesselKind, VesselDef> = {
  // voadeira de 4 m: cabe no hexágono e nos vizinhos
  bote: { name: 'Bote', hull: { length: 4 * METER, width: 1.4 * METER, draft: 0.16 }, blocks: 'low', footprint: 1, settle: 6 },
  // balsa de 6 m × 4,5 m: dois anéis de hexágonos
  draga: { name: 'Draga', hull: { length: 6 * METER, width: 4.5 * METER, draft: 0.5 }, blocks: 'high', footprint: 2, settle: 1.8 },
};

/** Embarcação posta no mapa (pelo Estúdio, como objeto). */
export interface MapVessel extends HexCoord {
  kind: VesselKind;
  /** Giro em graus (para onde a proa aponta). */
  rot?: number;
}

/** Hexágonos que a embarcação ocupa: o dela e os que ficam a até `footprint` passos. */
export function vesselHexes(v: MapVessel): HexCoord[] {
  const r = VESSELS[v.kind].footprint;
  const out: HexCoord[] = [];
  for (let col = v.col - r; col <= v.col + r; col++) {
    for (let row = v.row - r; row <= v.row + r; row++) {
      const h = { col, row };
      if (hexDistance(h, v) <= r) out.push(h);
    }
  }
  return out;
}

/** Hexágonos ocupados por embarcações que bloqueiam na altura pedida. */
export const vesselBlocks = (map: Pick<GameMap, 'vessels'>, height: 'high' | 'low'): HexCoord[] =>
  (map.vessels ?? []).filter((v) => VESSELS[v.kind].blocks === height).flatMap(vesselHexes);

export const isVesselKind = (kind: string): kind is VesselKind => kind in VESSELS;
