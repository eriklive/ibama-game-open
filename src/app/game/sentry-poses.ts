import * as THREE from 'three';
import { aim, bakePoses, reach, tilt, v, worldPos } from './pose-ik';

/**
 * Poses dos vigias parados (`EnemySpawn.vigia`), montadas por código em cima do `idle` da
 * biblioteca humanoide, como as algemas (ver `pose-ik.ts`):
 *
 * - `phone`: de cabeça baixa, olhando o celular na mão direita, na frente do peito.
 * - `smoke`: fumando. A mão direita, com o cigarro, sobe até a boca, segura a tragada, desce, e
 *   ele solta a fumaça olhando um pouco para cima (ver `smokeAt`, que a cena usa para acender a
 *   brasa e soltar a fumaça no tempo certo).
 */
export type SentryClip = 'phone' | 'smoke';

/** Ossos sobrescritos pelas poses (o resto continua com o `idle`). */
const POSED = [
  'spine_03',
  'neck_01',
  'Head',
  'clavicle_r',
  'upperarm_r',
  'lowerarm_r',
  'hand_r',
] as const;
type Bone = (typeof POSED)[number];

/**
 * Cigarro na mão direita, no espaço do osso da mão (metros; +Y segue os dedos, −X é a palma):
 * o meio dele e a ponta do filtro, que a pose leva até a boca. `sentry-props.ts` desenha o
 * cigarro no mesmo lugar.
 */
export const CIGARETTE = {
  length: 0.085,
  center: new THREE.Vector3(0.0075, 0.085, 0.02),
  get filter(): THREE.Vector3 {
    return this.center.clone().add(new THREE.Vector3(-this.length / 2, 0, 0));
  },
};

/** Voltas do `idle` que dura uma tragada (o `idle` da biblioteca tem uns 2 s). */
const SMOKE_LOOPS = 3;

/** A boca, a partir do osso da cabeça (metros). */
const MOUTH = { up: 0.0, fwd: 0.11 };

const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

/**
 * Um ciclo do cigarro, de 0 a 1: em repouso, sobe (`lift` vai a 1), traga (`drag`: a brasa
 * acende), desce, e solta a fumaça (`exhale`) já com a mão embaixo.
 */
export function smokeAt(u: number): { lift: number; drag: number; exhale: number } {
  const lift = smooth(0.2, 0.34, u) * (1 - smooth(0.52, 0.66, u));
  const drag = smooth(0.32, 0.36, u) * (1 - smooth(0.48, 0.54, u));
  const exhale = smooth(0.56, 0.6, u) * (1 - smooth(0.7, 0.82, u));
  return { lift, drag, exhale };
}

/** Corrige um quadro do esqueleto (já com o `idle`) para a pose `clip`. O personagem olha para +Z. */
function pose(b: Record<Bone, THREE.Object3D>, clip: SentryClip, left: number, u: number): void {
  const X = v(1, 0, 0);
  const fwd = v(0, 0, 1);
  const up = v(0, 1, 0);
  const right = v(-left, 0, 0);

  if (clip === 'phone') {
    // ombros um pouco para a frente e cabeça baixa, no celular
    tilt(b.spine_03, X, 0.04);
    tilt(b.neck_01, X, 0.22);
    tilt(b.Head, X, 0.3);
    // a mão direita na frente do peito, um pouco para o meio, com a tela virada para o rosto
    b.spine_03.updateWorldMatrix(true, true);
    const chest = worldPos(b.spine_03);
    const wrist = chest
      .clone()
      .add(fwd.clone().multiplyScalar(0.3))
      .add(v(0, -0.16, 0))
      .add(right.clone().multiplyScalar(-0.07));
    reach(b.upperarm_r, b.lowerarm_r, b.hand_r, wrist, right.clone().add(v(0, -1, 0)).add(fwd.clone().multiplyScalar(-0.4)));
    handToward(b.hand_r, fwd.clone().add(right.clone().multiplyScalar(-0.6)).add(v(0, 0.15, 0)), 0);
    return;
  }

  const { lift, exhale } = smokeAt(u);
  // soltando a fumaça: o queixo sobe um pouco
  tilt(b.neck_01, X, -0.12 * exhale);
  tilt(b.Head, X, -0.14 * exhale);
  b.Head.updateWorldMatrix(true, true);
  b.spine_03.updateWorldMatrix(true, true);
  const head = worldPos(b.Head);
  // em repouso: o antebraço dobrado, a mão na altura da cintura, um pouco à frente, palma para
  // dentro e para cima (a brasa fica para fora)
  const low = worldPos(b.spine_03)
    .add(v(0, -0.4, 0))
    .add(right.clone().multiplyScalar(0.2))
    .add(fwd.clone().multiplyScalar(0.2));
  // na boca: o filtro nos lábios, a mão ao lado do rosto, os dedos deitados para o meio e a
  // palma virada para a boca
  const mouth = head.clone().add(v(0, MOUTH.up, 0)).add(fwd.clone().multiplyScalar(MOUTH.fwd));
  const left_ = right.clone().negate();
  const fingers = fwd.clone().add(left_.clone().multiplyScalar(0.25)).lerp(left_.clone().add(v(0, 0.35, 0.1)), lift);
  const palm = left_.clone().add(v(0, 0.6, 0)).lerp(fwd.clone().negate().add(left_.clone().multiplyScalar(0.3)), lift);
  const pole = right.clone().add(v(0, -1, 0)).add(fwd.clone().multiplyScalar(-0.2 + 0.3 * lift));
  // em três passadas: põe o pulso, vê onde o filtro caiu e corrige pelo erro
  let wrist = low.clone().lerp(mouth.clone().add(right.clone().multiplyScalar(0.08)).add(v(0, -0.08, 0)), lift);
  for (let pass = 0; pass < 3; pass++) {
    reach(b.upperarm_r, b.lowerarm_r, b.hand_r, wrist, pole);
    orientHand(b.hand_r, fingers, palm);
    if (lift <= 0) break;
    const filter = b.hand_r.localToWorld(CIGARETTE.filter);
    const goal = low.clone().lerp(mouth, lift);
    // em repouso a mão manda; perto da boca, o filtro
    wrist = wrist.add(goal.sub(filter).multiplyScalar(lift));
  }
}

/**
 * Orienta a mão direita no mundo: os dedos (+Y do osso) para `fingers` e a palma (−X do osso,
 * medido no `idle` da biblioteca) o mais perto possível de `palm`.
 */
function orientHand(hand: THREE.Object3D, fingers: THREE.Vector3, palm: THREE.Vector3): void {
  const y = fingers.clone().normalize();
  const x = palm.clone().negate();
  x.sub(y.clone().multiplyScalar(x.dot(y))).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  const world = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  hand.parent!.updateWorldMatrix(true, false);
  const parent = hand.parent!.getWorldQuaternion(new THREE.Quaternion());
  hand.quaternion.copy(parent.invert().multiply(world));
  hand.updateWorldMatrix(false, true);
}

/** Aponta os dedos da mão para `dir` (a partir da mão reta no antebraço). */
function handToward(hand: THREE.Object3D, dir: THREE.Vector3, twist: number): void {
  hand.quaternion.identity();
  hand.updateWorldMatrix(false, true);
  const middle = hand.children.find((c) => c.name.startsWith('middle_01')) ?? hand;
  aim(hand, middle, dir, twist);
}

/** Gera as poses dos vigias a partir do `idle` (ver `bakePoses`). */
export function buildSentryClips(skeleton: THREE.Object3D, idle: THREE.AnimationClip): THREE.AnimationClip[] {
  return bakePoses(skeleton, idle, POSED, [
    { name: 'phone', pose: ({ bones, left, u }) => pose(bones, 'phone', left, u) },
    { name: 'smoke', loops: SMOKE_LOOPS, pose: ({ bones, left, u }) => pose(bones, 'smoke', left, u) },
  ]);
}
