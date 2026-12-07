import * as THREE from 'three';
import { aim, bakePoses, reach, tilt, v, worldPos } from './pose-ik';

/**
 * Pose de cobertura do grupo parado (`cover`), montada por código em cima do `crouch` da
 * biblioteca humanoide (ajoelhado), como as algemas e os vigias (ver `pose-ik.ts`): tronco
 * erguido, cabeça alta e o fuzil empunhado em pronto-baixo, com a coronha no ombro direito e o
 * cano para a frente e um pouco para baixo. As duas mãos vão para a arma por IK; o fuzil em si
 * (`RifleHeld`, ver `CharacterRig`) é posto entre as mãos a cada quadro.
 */
export const COVER_CLIP = 'cover';

/** Ossos sobrescritos pela pose (o resto continua com o `crouch`). */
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

/**
 * Onde a arma fica (metros, a partir do ombro direito, no espaço do corpo, que olha para +Z):
 * a empunhadura (mão direita) e o guarda-mão (mão esquerda), ao longo do cano.
 */
export const COVER_GRIP = {
  /** Empunhadura: à frente e abaixo do ombro, puxada um pouco para o meio do peito. */
  grip: { fwd: 0.2, down: 0.19, inward: 0.07 },
  /** Do punho até a mão de apoio, ao longo do cano. */
  reach: 0.27,
  /** Cano: para a frente, caído (pronto-baixo) e virado de leve para o meio. */
  barrel: { fwd: 1, down: 0.42, inward: 0.12 },
};

/** Gira a mão para que os dedos (o osso do meio) apontem para `dir`, com `twist` em volta dele. */
function handToward(hand: THREE.Object3D, dir: THREE.Vector3, twist: number): void {
  hand.quaternion.identity();
  hand.updateWorldMatrix(false, true);
  const middle = hand.children.find((c) => c.name.startsWith('middle_01')) ?? hand;
  aim(hand, middle, dir, twist);
}

/** Corrige um quadro do esqueleto (já com o `crouch`) para a cobertura. */
function pose(b: Record<Bone, THREE.Object3D>, left: number): void {
  const X = v(1, 0, 0);
  const fwd = v(0, 0, 1);
  const up = v(0, 1, 0);
  const right = v(-left, 0, 0);
  // o `crouch` olha o chão: endireita o tronco e levanta a cabeça
  tilt(b.spine_02, X, -0.22);
  tilt(b.spine_03, X, -0.14);
  tilt(b.neck_01, X, -0.12);
  tilt(b.Head, X, -0.22);

  b.upperarm_r.updateWorldMatrix(true, true);
  const shoulder = worldPos(b.upperarm_r);
  const g = COVER_GRIP;
  const barrel = fwd
    .clone()
    .multiplyScalar(g.barrel.fwd)
    .add(up.clone().multiplyScalar(-g.barrel.down))
    .add(right.clone().multiplyScalar(-g.barrel.inward))
    .normalize();
  const grip = shoulder
    .clone()
    .add(fwd.clone().multiplyScalar(g.grip.fwd))
    .add(up.clone().multiplyScalar(-g.grip.down))
    .add(right.clone().multiplyScalar(-g.grip.inward));
  const support = grip.clone().add(barrel.clone().multiplyScalar(g.reach));

  // cotovelos para baixo e um pouco para fora
  reach(b.upperarm_r, b.lowerarm_r, b.hand_r, grip, right.clone().add(v(0, -1.4, 0)));
  reach(b.upperarm_l, b.lowerarm_l, b.hand_l, support, right.clone().multiplyScalar(-1).add(v(0, -1.6, 0)));
  // a direita fecha na empunhadura (dedos para o meio e para baixo); a esquerda segura o
  // guarda-mão por baixo (dedos para o outro lado)
  handToward(b.hand_r, right.clone().multiplyScalar(-1).add(barrel.clone().multiplyScalar(0.6)).add(v(0, -0.5, 0)), 0);
  handToward(b.hand_l, right.clone().add(barrel.clone().multiplyScalar(0.7)).add(v(0, 0.1, 0)), 0);
}

/** Gera a pose de cobertura a partir do `crouch` (ver `bakePoses`). */
export function buildCoverClips(skeleton: THREE.Object3D, crouch: THREE.AnimationClip): THREE.AnimationClip[] {
  return bakePoses(skeleton, crouch, POSED, [{ name: COVER_CLIP, pose: ({ bones, left }) => pose(bones, left) }]);
}
