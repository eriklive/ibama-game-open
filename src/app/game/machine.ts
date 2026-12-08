import type { Burnable } from './burn';
import { HexCoord, hexDistance, hexKey, hexNeighbors, hexToWorld } from './hex';
import { METER } from './model-catalog';

/**
 * Máquinas do garimpo (fase 2): a **retroescavadeira**, escondida no mato. Regra pura (sem
 * three.js): a pegada no mapa, os pontos que a equipe queima para inutilizá-la e a porta da
 * cabine. O desenho é o GLB `assets/props/retroescavadeira.glb` (`tools/assets/build-props.mjs`)
 * e o interior da cabine é `buildRetroCabin` (`prop-models.ts`).
 *
 * **Inutilizar** a máquina é queimar **cada um** dos pontos de `MACHINE_SPECS[kind].points`. O
 * Ibama não queima "a máquina" de qualquer jeito: a inutilização (Decreto 6.514/2008, art. 111)
 * mira as partes essenciais ao funcionamento. No jogo, cada ponto vira um alvo (`Burnable`) com o
 * id `<máquina>:<ponto>`, e atear fogo em cada um encerra a vez, como no avião.
 *
 * - Os pontos de fora (`place: 'outside'`) se queimam do lado da máquina, pela ficha dela.
 * - O da cabine (`place: 'cab'`) só se queima **lá dentro**: o agente entra na cabine (como no
 *   avião, a vista vai para o interior) e ateia fogo no painel e nos comandos.
 */

export type MachineKind = 'retroescavadeira';

/** Um ponto que se queima para inutilizar a máquina. */
export interface BurnPoint {
  id: string;
  /** Com artigo, para as frases ("o motor"). */
  name: string;
  /** Rótulo curto do botão ("motor"). */
  short: string;
  /** Onde se ateia fogo: do lado de fora ou dentro da cabine. */
  place: 'outside' | 'cab';
  /** Por que esse ponto (aparece na ficha). */
  why: string;
  /** Onde fica no modelo (metros, no espaço do GLB: frente para +X, chão em y = 0). */
  at: readonly [number, number, number];
}

export interface MachineSpec {
  /** Com artigo ("a retroescavadeira"). */
  name: string;
  short: string;
  /** Arquivo 3D (em metros). */
  url: string;
  /** Caixa do modelo em metros: comprimento (X) e largura (Z), centrada no meio do hexágono. */
  length: number;
  width: number;
  /** Centro da caixa do modelo (metros, no espaço do GLB): `buildMapModel` assenta a caixa no meio do hexágono. */
  center: readonly [number, number];
  /** Meio da cabine (metros, no espaço do GLB, no chão): a porta fica de um lado ou do outro. */
  cab: readonly [number, number];
  /** Pontos de queima, na ordem em que a ficha lista. */
  points: readonly BurnPoint[];
}

export const MACHINE_SPECS: Record<MachineKind, MachineSpec> = {
  retroescavadeira: {
    name: 'a retroescavadeira',
    short: 'retro',
    url: 'assets/props/retroescavadeira.glb',
    length: 5.84,
    width: 2.56,
    center: [0.24, 0],
    cab: [-0.4, 0],
    points: [
      {
        id: 'cabine',
        name: 'a cabine',
        short: 'cabine',
        place: 'cab',
        why: 'painel, chicote elétrico e comandos: sem eles a máquina não liga nem obedece',
        at: [-0.4, 1.75, 0],
      },
      {
        id: 'motor',
        name: 'o motor',
        short: 'motor',
        place: 'outside',
        why: 'o compartimento do motor, com o diesel, as correias e a fiação',
        at: [1.2, 1.55, 0],
      },
      {
        id: 'hidraulica',
        name: 'as mangueiras hidráulicas',
        short: 'hidráulica',
        place: 'outside',
        why: 'mangueiras e cilindros que mexem a lança e a pá: sem óleo sob pressão, o braço não cava',
        at: [-2.05, 2.2, 0],
      },
    ],
  },
};

/** Máquina posta no mapa: o hexágono do meio dela e o giro (graus; 0 = frente para o leste, +X). */
export interface MapMachine extends HexCoord {
  id: string;
  kind: MachineKind;
  rot?: number;
}

/** Id do alvo de um ponto de queima (`retro-1:motor`). */
export const burnPointId = (machine: string, point: string): string => `${machine}:${point}`;

/** Converte um ponto do GLB (metros) para o mundo do mapa (hexágono de raio 1), sem a altura. */
export function machineToWorld(m: MapMachine, x: number, z: number): { x: number; z: number } {
  const spec = MACHINE_SPECS[m.kind];
  const lx = (x - spec.center[0]) * METER;
  const lz = (z - spec.center[1]) * METER;
  const t = ((m.rot ?? 0) * Math.PI) / 180;
  const c = hexToWorld(m, 1);
  // giro em torno de Y, como o three.js (`rotation.y`): +X vira (cos, −sen)
  return { x: c.x + lx * Math.cos(t) + lz * Math.sin(t), z: c.z - lx * Math.sin(t) + lz * Math.cos(t) };
}

/**
 * Hexágonos que a máquina ocupa: os de centro dentro da caixa dela (um pouco encolhida, para os
 * cantos não pegarem hexágonos que mal encostam). Sempre inclui o do meio. Bloqueiam passagem e
 * visão, como o avião.
 */
export function machineHexes(m: MapMachine): HexCoord[] {
  const spec = MACHINE_SPECS[m.kind];
  const halfL = (spec.length / 2) * METER - 0.3;
  const halfW = (spec.width / 2) * METER - 0.5;
  const c = hexToWorld(m, 1);
  const t = ((m.rot ?? 0) * Math.PI) / 180;
  const reach = Math.ceil(halfL / 1.5) + 1;
  const out: HexCoord[] = [];
  for (let col = m.col - reach; col <= m.col + reach; col++) {
    for (let row = m.row - reach; row <= m.row + reach; row++) {
      const h = { col, row };
      if (hexDistance(h, m) > reach) continue;
      const w = hexToWorld(h, 1);
      const dx = w.x - c.x;
      const dz = w.z - c.z;
      // de volta para o espaço da máquina (giro inverso)
      const lx = dx * Math.cos(t) - dz * Math.sin(t);
      const lz = dx * Math.sin(t) + dz * Math.cos(t);
      if ((Math.abs(lx) <= halfL && Math.abs(lz) <= halfW) || (col === m.col && row === m.row)) out.push(h);
    }
  }
  return out;
}

/** Os alvos de queima da máquina, um por ponto (entram em `GameMap.burnables`). */
export function machineBurnables(m: MapMachine): Burnable[] {
  const spec = MACHINE_SPECS[m.kind];
  const hexes = machineHexes(m);
  return spec.points.map((p) => ({
    id: burnPointId(m.id, p.id),
    name: `${p.name} d${spec.name}`,
    short: p.short,
    hexes,
    machine: m.id,
    ...(p.place === 'cab' ? { inside: true } : {}),
  }));
}

/** Os pontos da máquina que ainda não queimaram (de um lugar só, se `place` vier). */
export const pointsLeft = (m: MapMachine, burned: ReadonlySet<string>, place?: BurnPoint['place']): BurnPoint[] =>
  MACHINE_SPECS[m.kind].points.filter((p) => !burned.has(burnPointId(m.id, p.id)) && (!place || p.place === place));

/** Todos os pontos queimados: a máquina está inutilizada. */
export const machineDisabled = (m: MapMachine, burned: ReadonlySet<string>): boolean => pointsLeft(m, burned).length === 0;

/** Os ids de todos os pontos da máquina (para o objetivo "inutilizar", ver `burnAll` em `mission.ts`). */
export const machinePointIds = (m: MapMachine): string[] => MACHINE_SPECS[m.kind].points.map((p) => burnPointId(m.id, p.id));

/** O ponto da cabine, se a máquina tiver um. */
export const cabPoint = (m: MapMachine): BurnPoint | undefined => MACHINE_SPECS[m.kind].points.find((p) => p.place === 'cab');

/** Dá para entrar na cabine: ela ainda não queimou. */
export const canEnterCab = (m: MapMachine, burned: ReadonlySet<string>): boolean => {
  const cab = cabPoint(m);
  return !!cab && !burned.has(burnPointId(m.id, cab.id));
};

/**
 * Hexágono livre colado nos hexágonos `hexes` e mais perto de um dos pontos `doors` (mundo,
 * hexágono de raio 1). `blocked` traz paredes, carga, inimigos e os outros agentes. `null` se não há.
 */
export function nearestFreeNeighbor(
  hexes: readonly HexCoord[],
  doors: readonly { x: number; z: number }[],
  blocked: ReadonlySet<string>,
): HexCoord | null {
  const own = new Set(hexes.map(hexKey));
  let best: { h: HexCoord; d: number } | null = null;
  const seen = new Set<string>();
  for (const p of hexes) {
    for (const n of hexNeighbors(p)) {
      const k = hexKey(n);
      if (seen.has(k) || own.has(k) || blocked.has(k)) continue;
      seen.add(k);
      const w = hexToWorld(n, 1);
      const d = Math.min(...doors.map((door) => Math.hypot(w.x - door.x, w.z - door.z)));
      if (!best || d < best.d) best = { h: n, d };
    }
  }
  return best?.h ?? null;
}

/** As duas portas da cabine (uma de cada lado, no mundo). */
export function cabDoors(m: MapMachine): { x: number; z: number }[] {
  const spec = MACHINE_SPECS[m.kind];
  const side = spec.width / 2 + 0.4;
  return [machineToWorld(m, spec.cab[0], spec.cab[1] - side), machineToWorld(m, spec.cab[0], spec.cab[1] + side)];
}

/** Onde o agente para para subir na cabine (`null` se as duas portas estão tapadas). */
export const cabDoorSpot = (m: MapMachine, blocked: ReadonlySet<string>): HexCoord | null =>
  nearestFreeNeighbor(machineHexes(m), cabDoors(m), blocked);

/** O que se ouve ao tocar no resto da cabine (gira a cada toque). */
export const MACHINE_CAB_CLUTTER: readonly string[] = [
  'O banco do operador está afundado e sujo de barro seco.',
  'As alavancas da retro estão gastas onde as mãos seguram. Tem ouro em pó no tapete de borracha.',
  'Um caderno de horas de trabalho, ensebado, preso atrás do banco.',
];

/** Texto da ficha da cabine: o que se faz lá dentro. */
export function cabSummary(m: MapMachine, burned: ReadonlySet<string>): string {
  const cab = cabPoint(m);
  if (!cab || burned.has(burnPointId(m.id, cab.id))) return 'A cabine já queimou.';
  return `Toque no painel para atear fogo n${cab.name}: ${cab.why}.`;
}
