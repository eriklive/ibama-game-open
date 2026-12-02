import * as THREE from 'three';
import { aim, bakePoses, reach, tilt, v, worldPos } from './pose-ik';

/**
 * Poses de suspeito algemado, montadas por código em cima do `idle` da biblioteca humanoide (os
 * pacotes grátis da Quaternius não têm rendição nem algema; ver `public/assets/README.md`).
 *
 * Cada quadro do `idle` é posto no esqueleto e corrigido à mão: os braços vão para trás das costas
 * por IK de dois ossos (os pulsos juntos, onde fica a algema) e, no `kneel`, as pernas dobram com
 * os joelhos no chão. O resultado vira um `AnimationClip` comum, então troca com os outros por
 * crossfade e continua respirando como o `idle`.
 *
 * - `cuffed`: de pé, mãos algemadas nas costas, ombros caídos e cabeça baixa.
 * - `kneel`: ajoelhado, sentado nos calcanhares, mãos algemadas nas costas e cabeça baixa.
 */
export type CuffClip = 'cuffed' | 'kneel';

/** Distância entre os pulsos algemados (m): a corrente entre as duas argolas. */
export const CUFF_GAP = 0.07;

/** Ossos sobrescritos pelas poses (o resto continua com o `idle`). */
const POSED = [
  'pelvis',
  'spine_01',
  'spine_02',
  'spine_03',
  'neck_01',
  'Head',
  'clavicle_l',
  'clavicle_r',
  'upperarm_l',
  'upperarm_r',
  'lowerarm_l',
  'lowerarm_r',
  'hand_l',
  'hand_r',
  'thigh_l',
  'thigh_r',
  'calf_l',
  'calf_r',
  'foot_l',
  'foot_r',
  'ball_l',
  'ball_r',
] as const;
type Bone = (typeof POSED)[number];

/**
 * Corrige um quadro do esqueleto (já com o `idle` aplicado) para a pose `clip`. O personagem olha
 * para +Z; `left` é o lado da mão esquerda (+X ou −X, medido no esqueleto).
 */
function pose(b: Record<Bone, THREE.Object3D>, clip: CuffClip, left: number, root: THREE.Object3D): void {
  const X = v(1, 0, 0);
  const up = v(0, 1, 0);
  const fwd = v(0, 0, 1);

  if (clip === 'kneel') {
    // pernas: coxa quase de pé, canela deitada para trás e o peito do pé no chão
    for (const [thigh, calf, foot, ball, s] of [
      [b.thigh_l, b.calf_l, b.foot_l, b.ball_l, 1],
      [b.thigh_r, b.calf_r, b.foot_r, b.ball_r, -1],
    ] as const) {
      aim(thigh, calf, v(0.1 * s * left, -1, 0.18));
      aim(calf, foot, v(0.04 * s * left, -0.08, -1));
      aim(foot, ball, v(0, -0.25, -1));
      aim(ball, ball.children[0] ?? ball, v(0, -0.1, -1));
    }
    // baixa a bacia até os joelhos (e os pés) encostarem no chão
    root.updateWorldMatrix(true, true);
    const ground = Math.min(...[b.calf_l, b.calf_r, b.foot_l, b.foot_r].map((o) => worldPos(o).y)) - 0.06;
    const pelvisParent = b.pelvis.parent!;
    const at = worldPos(b.pelvis).add(v(0, -ground, 0));
    b.pelvis.position.copy(pelvisParent.worldToLocal(at));
    b.pelvis.updateWorldMatrix(false, true);
    // tronco um pouco para a frente, cabeça baixa
    tilt(b.spine_01, X, 0.05);
    tilt(b.spine_02, X, 0.04);
  } else {
    // de pé: peito caído, peso numa perna
    tilt(b.spine_02, X, 0.08);
  }
  tilt(b.neck_01, X, 0.1);
  tilt(b.Head, X, clip === 'kneel' ? 0.22 : 0.16);
  // ombros puxados para trás (as mãos vão às costas)
  tilt(b.clavicle_l, up, -0.18 * left);
  tilt(b.clavicle_r, up, 0.18 * left);

  // braços: pulsos juntos atrás da lombar, cotovelos para trás e para fora
  b.pelvis.updateWorldMatrix(true, true);
  const p = worldPos(b.pelvis);
  const back = fwd.clone().negate();
  const wrist = p.clone().add(v(0, 0.1, 0)).add(back.clone().multiplyScalar(0.2));
  for (const [upper, lower, hand, s] of [
    [b.upperarm_l, b.lowerarm_l, b.hand_l, 1],
    [b.upperarm_r, b.lowerarm_r, b.hand_r, -1],
  ] as const) {
    const side = v(left * s, 0, 0);
    const target = wrist.clone().add(side.clone().multiplyScalar(CUFF_GAP / 2));
    reach(upper, lower, hand, target, side.clone().multiplyScalar(0.8).add(back).add(v(0, 0.1, 0)));
    // mão seguindo o antebraço, com a palma para dentro (de frente para a outra mão)
    hand.quaternion.identity();
    hand.updateWorldMatrix(false, true);
    aim(hand, hand.children.find((c) => c.name.startsWith('middle_01')) ?? hand, v(0, -1, -0.15));
  }
}

/**
 * Gera as poses algemadas a partir do `idle`, num esqueleto qualquer da biblioteca humanoide.
 * `skeleton` é a cena do GLB de clipes (não é alterada: o trabalho é feito numa cópia).
 */
export function buildCuffClips(skeleton: THREE.Object3D, idle: THREE.AnimationClip): THREE.AnimationClip[] {
  return bakePoses(
    skeleton,
    idle,
    POSED,
    (['cuffed', 'kneel'] as const).map((clip) => ({
      name: clip,
      pose: ({ bones, left, root }) => pose(bones, clip, left, root),
    })),
  );
}
