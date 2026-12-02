import * as THREE from 'three';

/**
 * Ferramentas para montar poses por código em cima do `idle` da biblioteca humanoide (as algemas
 * em `cuff-poses.ts`, os vigias em `sentry-poses.ts`): girar ossos no mundo, IK de dois ossos e
 * "assar" o resultado num `AnimationClip` comum, que troca com os outros por crossfade e continua
 * respirando como o `idle`.
 */

/** Quadros por segundo das poses geradas. */
const FPS = 15;

export const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const worldPos = (o: THREE.Object3D) => o.getWorldPosition(v());

/**
 * Gira `bone` (no mundo) para que o caminho até `tip` aponte para `dir`. `twist`, se dado, gira
 * ainda em torno dessa direção (rad).
 */
export function aim(bone: THREE.Object3D, tip: THREE.Object3D, dir: THREE.Vector3, twist = 0): void {
  bone.updateWorldMatrix(true, true);
  const from = worldPos(tip).sub(worldPos(bone)).normalize();
  const to = dir.clone().normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(from, to);
  if (twist) turn.premultiply(new THREE.Quaternion().setFromAxisAngle(to, twist));
  rotateWorld(bone, turn);
}

/** Aplica uma rotação de mundo a um osso (antes da rotação que ele já tem). */
export function rotateWorld(bone: THREE.Object3D, turn: THREE.Quaternion): void {
  bone.updateWorldMatrix(true, false);
  const world = bone.getWorldQuaternion(new THREE.Quaternion());
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parent.invert().multiply(turn.multiply(world)));
  bone.updateWorldMatrix(false, true);
}

/** Gira o osso em torno de um eixo do mundo. */
export const tilt = (bone: THREE.Object3D, axis: THREE.Vector3, angle: number) =>
  rotateWorld(bone, new THREE.Quaternion().setFromAxisAngle(axis, angle));

/**
 * IK de dois ossos: põe a ponta de `lower` (o pulso, origem de `hand`) em `target`, com o
 * cotovelo dobrando para o lado de `pole`.
 */
export function reach(
  upper: THREE.Object3D,
  lower: THREE.Object3D,
  hand: THREE.Object3D,
  target: THREE.Vector3,
  pole: THREE.Vector3,
): void {
  upper.updateWorldMatrix(true, true);
  const s = worldPos(upper);
  const a = worldPos(lower).distanceTo(s);
  const b = worldPos(hand).distanceTo(worldPos(lower));
  const toT = target.clone().sub(s);
  const c = THREE.MathUtils.clamp(toT.length(), Math.abs(a - b) + 1e-3, a + b - 1e-3);
  const axis = toT.normalize();
  const x = (a * a - b * b + c * c) / (2 * c);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const side = pole.clone().sub(axis.clone().multiplyScalar(pole.dot(axis))).normalize();
  const elbow = s.clone().add(axis.clone().multiplyScalar(x)).add(side.multiplyScalar(h));
  aim(upper, lower, elbow.clone().sub(s));
  aim(lower, hand, s.clone().add(axis.multiplyScalar(c)).sub(elbow));
}

/** O que cada pose recebe a cada quadro: os ossos, o lado da mão esquerda e a raiz. */
export interface PoseFrame<B extends string> {
  bones: Record<B, THREE.Object3D>;
  /** Lado da mão esquerda no esqueleto (+X ou −X). O personagem olha para +Z. */
  left: number;
  root: THREE.Object3D;
  /** Onde o quadro está no clipe (0 a 1). */
  u: number;
}

/** Uma pose a assar: nome do clipe, quantas voltas do `idle` ela dura e a correção de cada quadro. */
export interface PoseSpec<B extends string> {
  name: string;
  /** Duração em voltas do `idle` (para gestos mais longos que a respiração; padrão 1). */
  loops?: number;
  pose(frame: PoseFrame<B>): void;
}

/**
 * Assa as poses `specs` a partir do `idle`, num esqueleto qualquer da biblioteca humanoide.
 * `bones` são os ossos sobrescritos (o resto continua com o `idle`); se `pelvis` está entre
 * eles, a posição dela também vai para o clipe. `skeleton` é a cena do GLB de clipes (não é
 * alterada: o trabalho é feito numa cópia). Sem algum dos ossos, não devolve nada.
 */
export function bakePoses<B extends string>(
  skeleton: THREE.Object3D,
  idle: THREE.AnimationClip,
  bones: readonly B[],
  specs: readonly PoseSpec<B>[],
): THREE.AnimationClip[] {
  const root = skeleton.clone(true);
  root.position.set(0, 0, 0);
  root.rotation.set(0, 0, 0);
  root.scale.set(1, 1, 1);
  const b = {} as Record<B, THREE.Object3D>;
  for (const name of bones) {
    const o = root.getObjectByName(name);
    if (!o) return [];
    b[name] = o;
  }
  const hasPelvis = (bones as readonly string[]).includes('pelvis');
  const pelvis = hasPelvis ? b['pelvis' as B] : null;
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(idle).play();
  root.updateWorldMatrix(true, true);
  const handL = root.getObjectByName('hand_l');
  const handR = root.getObjectByName('hand_r');
  const left = handL && handR ? Math.sign(worldPos(handL).x - worldPos(handR).x) || 1 : 1;

  const clips: THREE.AnimationClip[] = [];
  for (const spec of specs) {
    const loops = Math.max(1, Math.round(spec.loops ?? 1));
    const duration = idle.duration * loops;
    const frames = Math.max(2, Math.round(duration * FPS) + 1);
    const times = new Float32Array(frames);
    const quats = Object.fromEntries(bones.map((n) => [n, new Float32Array(frames * 4)])) as Record<B, Float32Array>;
    const pelvisPos = new Float32Array(frames * 3);
    for (let i = 0; i < frames; i++) {
      const u = i / (frames - 1);
      const t = u * duration;
      times[i] = t;
      // a última volta termina exatamente no fim do `idle` (o laço fecha sem salto)
      mixer.setTime(i === frames - 1 ? idle.duration : t % idle.duration);
      root.updateWorldMatrix(true, true);
      spec.pose({ bones: b, left, root, u });
      for (const n of bones) b[n].quaternion.toArray(quats[n], i * 4);
      pelvis?.position.toArray(pelvisPos, i * 3);
    }
    const tracks = idle.tracks
      .filter((tr) => {
        const [node, prop] = tr.name.split('.');
        if (pelvis && node === 'pelvis' && prop === 'position') return false;
        return !(bones as readonly string[]).includes(node) || prop !== 'quaternion';
      })
      .map((tr) => (loops > 1 ? repeatTrack(tr, loops, idle.duration) : tr.clone()));
    for (const n of bones) tracks.push(new THREE.QuaternionKeyframeTrack(`${n}.quaternion`, times.slice(), quats[n]));
    if (pelvis) tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times.slice(), pelvisPos));
    clips.push(new THREE.AnimationClip(spec.name, duration, tracks));
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  return clips;
}

/** A trilha do `idle` repetida `loops` vezes, uma volta atrás da outra. */
function repeatTrack(track: THREE.KeyframeTrack, loops: number, duration: number): THREE.KeyframeTrack {
  const n = track.times.length;
  const size = track.getValueSize();
  const times = new Float32Array(n * loops);
  const values = new Float32Array(n * size * loops);
  for (let k = 0; k < loops; k++) {
    for (let i = 0; i < n; i++) times[k * n + i] = track.times[i] + k * duration + (k && i === 0 ? 1e-4 : 0);
    values.set(track.values, k * n * size);
  }
  const Ctor = track.constructor as new (name: string, times: Float32Array, values: Float32Array) => THREE.KeyframeTrack;
  return new Ctor(track.name, times, values);
}
