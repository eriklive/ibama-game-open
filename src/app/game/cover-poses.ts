import * as THREE from 'three';
import { aim, bakePoses, reach, tilt, v, worldPos } from './pose-ik';
import type { SquadPose } from './squad-motion';

/**
 * Poses armadas do grupo parado, montadas por código em cima de um clipe da biblioteca humanoide
 * (ajoelhado no `crouch`, de pé no `idle`), como as algemas e os vigias (ver `pose-ik.ts`): as
 * duas mãos vão para a arma por IK, com a coronha perto do ombro direito; o fuzil em si
 * (`RifleHeld`, ver `CharacterRig`) é posto entre as mãos a cada quadro.
 */
export type ArmedPose = Exclude<SquadPose, 'look'>;

/** Ossos sobrescritos pelas poses (o resto continua com o clipe de base). */
const POSED = [
  'spine_02',
  'spine_03',
  'neck_01',
  'Head',
  'upperarm_r',
  'lowerarm_r',
  'hand_r',
  'upperarm_l',
  'lowerarm_l',
  'hand_l',
] as const;
type Bone = (typeof POSED)[number];

/** Um jeito de segurar a arma (metros e proporções no espaço do corpo, que olha para +Z). */
interface Hold {
  base: 'crouch' | 'idle';
  /** Empunhadura (mão direita) a partir do ombro direito. */
  grip: { fwd: number; down: number; inward: number };
  /** Direção do cano: para a frente, para baixo (negativo, para cima) e para o meio. */
  barrel: { fwd: number; down: number; inward: number };
  /** Endireita o tronco (o `crouch` olha o chão), em rad. */
  straighten: number;
  /** Cabeça: > 0 baixa (no aparelho de pontaria), < 0 levanta. */
  head: number;
  /** Varredura: o tronco gira de um lado para o outro até tanto (rad), em `loops` voltas da base. */
  scan?: number;
  loops?: number;
}

/** Do punho até a mão de apoio, ao longo do cano. */
const SUPPORT = 0.27;

const LOW_READY = { fwd: 1, down: 0.42, inward: 0.12 };
const AIMED = { fwd: 1, down: 0.04, inward: 0.03 };

export const HOLDS: Record<ArmedPose, Hold> = {
  cover: { base: 'crouch', grip: { fwd: 0.2, down: 0.19, inward: 0.07 }, barrel: LOW_READY, straighten: 0.36, head: -0.34 },
  'cover-aim': { base: 'crouch', grip: { fwd: 0.21, down: 0.07, inward: 0.03 }, barrel: AIMED, straighten: 0.34, head: -0.18 },
  'cover-scan': {
    base: 'crouch',
    grip: { fwd: 0.2, down: 0.17, inward: 0.06 },
    barrel: { fwd: 1, down: 0.3, inward: 0.1 },
    straighten: 0.34,
    head: -0.28,
    scan: 0.45,
    loops: 3,
  },
  ready: { base: 'idle', grip: { fwd: 0.2, down: 0.2, inward: 0.07 }, barrel: LOW_READY, straighten: 0, head: -0.06 },
  'ready-aim': { base: 'idle', grip: { fwd: 0.21, down: 0.07, inward: 0.03 }, barrel: AIMED, straighten: 0, head: 0.14 },
  'ready-scan': {
    base: 'idle',
    grip: { fwd: 0.2, down: 0.18, inward: 0.06 },
    barrel: { fwd: 1, down: 0.3, inward: 0.1 },
    straighten: 0,
    head: -0.04,
    scan: 0.55,
    loops: 3,
  },
  'ready-high': { base: 'idle', grip: { fwd: 0.18, down: 0.16, inward: 0.08 }, barrel: { fwd: 1, down: -0.75, inward: 0.15 }, straighten: 0, head: -0.08 },
};

/** Gira a mão para que os dedos (o osso do meio) apontem para `dir`. */
function handToward(hand: THREE.Object3D, dir: THREE.Vector3): void {
  hand.quaternion.identity();
  hand.updateWorldMatrix(false, true);
  const middle = hand.children.find((c) => c.name.startsWith('middle_01')) ?? hand;
  aim(hand, middle, dir, 0);
}

/** Corrige um quadro do esqueleto (já com o clipe de base) para a pose `h`. */
function pose(b: Record<Bone, THREE.Object3D>, h: Hold, left: number, u: number): void {
  const X = v(1, 0, 0);
  const Y = v(0, 1, 0);
  // varredura: o tronco gira em volta do eixo vertical, e a arma e o olhar vão junto
  const sweep = h.scan ? Math.sin(u * Math.PI * 2 * (h.loops ?? 1)) * h.scan : 0;
  const fwd = v(0, 0, 1).applyAxisAngle(Y, sweep);
  const right = v(-left, 0, 0).applyAxisAngle(Y, sweep);
  if (sweep) {
    tilt(b.spine_02, Y, sweep * 0.45);
    tilt(b.spine_03, Y, sweep * 0.35);
    tilt(b.Head, Y, sweep * 0.2);
  }
  const side = v(-left, 0, 0).applyAxisAngle(Y, sweep * 0.8);
  if (h.straighten) {
    tilt(b.spine_02, side, (h.straighten * 0.6) * Math.sign(left));
    tilt(b.spine_03, side, (h.straighten * 0.4) * Math.sign(left));
  }
  tilt(b.neck_01, X, h.head * 0.35);
  tilt(b.Head, X, h.head * 0.65);

  b.upperarm_r.updateWorldMatrix(true, true);
  const shoulder = worldPos(b.upperarm_r);
  const barrel = fwd
    .clone()
    .multiplyScalar(h.barrel.fwd)
    .add(v(0, -h.barrel.down, 0))
    .add(right.clone().multiplyScalar(-h.barrel.inward))
    .normalize();
  const grip = shoulder
    .clone()
    .add(fwd.clone().multiplyScalar(h.grip.fwd))
    .add(v(0, -h.grip.down, 0))
    .add(right.clone().multiplyScalar(-h.grip.inward));
  const support = grip.clone().add(barrel.clone().multiplyScalar(SUPPORT));

  // cotovelos para baixo e um pouco para fora
  reach(b.upperarm_r, b.lowerarm_r, b.hand_r, grip, right.clone().add(v(0, -1.4, 0)));
  reach(b.upperarm_l, b.lowerarm_l, b.hand_l, support, right.clone().multiplyScalar(-1).add(v(0, -1.6, 0)));
  // a direita fecha na empunhadura; a esquerda segura o guarda-mão por baixo
  handToward(b.hand_r, right.clone().multiplyScalar(-1).add(barrel.clone().multiplyScalar(0.6)).add(v(0, -0.5, 0)));
  handToward(b.hand_l, right.clone().add(barrel.clone().multiplyScalar(0.7)).add(v(0, 0.1, 0)));
}

/** Gera as poses armadas (ver `bakePoses`); sem o clipe de base de uma pose, ela fica de fora. */
export function buildCoverClips(
  skeleton: THREE.Object3D,
  bases: { crouch?: THREE.AnimationClip; idle?: THREE.AnimationClip },
): THREE.AnimationClip[] {
  const out: THREE.AnimationClip[] = [];
  for (const base of ['crouch', 'idle'] as const) {
    const clip = bases[base];
    if (!clip) continue;
    const specs = (Object.entries(HOLDS) as [ArmedPose, Hold][])
      .filter(([, h]) => h.base === base)
      .map(([name, h]) => ({ name, loops: h.loops, pose: ({ bones, left, u }: { bones: Record<Bone, THREE.Object3D>; left: number; u: number }) => pose(bones, h, left, u) }));
    out.push(...bakePoses(skeleton, clip, POSED, specs));
  }
  return out;
}
