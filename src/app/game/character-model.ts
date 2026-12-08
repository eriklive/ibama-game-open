import * as THREE from 'three';
import { MOVING_SHADOW_LAYER } from './static-shadow';
import type { ModelDef } from './model-catalog';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildCuffClips } from './cuff-poses';
import { buildSentryClips } from './sentry-poses';
import { HOLDS, buildCoverClips } from './cover-poses';
import { METER } from './model-catalog';
import { MOTION, MotionTuning, gaitWeights } from './squad-motion';

export { HEX_WIDTH_METERS, HUMANOID_ANIMS, METER, MODELS, heightOf } from './model-catalog';
export type { ModelDef } from './model-catalog';

/**
 * Clipes da biblioteca humanoide (`public/assets/anims/humanoid-base.glb`, gerada por
 * `tools/assets/build-anims.mjs`). Os loops tocam no relógio (`play`); os gestos do Modo Corrida
 * (`jump`, `slide`, `trip`, `crash`) são percorridos no tempo da regra (`scrub`). `cuffed` e `kneel`
 * (suspeito algemado, de pé e ajoelhado) não vêm do arquivo: são montados por código a partir do
 * `idle` (`cuff-poses.ts`), assim como `phone` e `smoke` (vigias no celular e fumando,
 * `sentry-poses.ts`), e as poses armadas do grupo parado (`cover*` ajoelhado, `ready*` de pé, `cover-poses.ts`). `kick` (uma joelhada) e `look` (olha de um lado para o outro, em loop) vêm
 * de clipes CC0 avulsos (`tools/assets/cc0-clips`); o arrombamento não usa o `kick` (ver `LegPose`).
 */
export type ClipName =
  | 'idle'
  | 'walk'
  | 'run'
  | 'crouch'
  | 'sprint'
  | 'jump'
  | 'slide'
  | 'trip'
  | 'crash'
  | 'cuffed'
  | 'kneel'
  | 'kick'
  | 'look'
  | 'phone'
  | 'smoke'
  | 'cover'
  | 'cover-aim'
  | 'cover-scan'
  | 'ready'
  | 'ready-aim'
  | 'ready-scan'
  | 'ready-high';

/** Se a biblioteca não tem o clipe (arquivo antigo), toca este no lugar, em vez de congelar. */
const CLIP_FALLBACK: Partial<Record<ClipName, ClipName>> = { sprint: 'run' };

/**
 * Velocidade de deslocamento de cada clipe de locomoção no tamanho original (m/s),
 * medida na versão com root motion da Universal Animation Library. Serve para casar a
 * velocidade da animação com a velocidade real da peça, sem os pés "patinarem".
 */
const CLIP_SPEED: Partial<Record<ClipName, number>> = { walk: 0.97, run: 5.36, sprint: 8.25 };

/** Clipes da passada misturada (`CharacterRig.locomote`), do parado ao correr. */
const GAIT = ['idle', 'walk', 'run'] as const;
/** Segundos para a passada misturada entrar por cima do clipe que estava tocando. */
const GAIT_FADE_IN = 0.18;

/** Do osso da cabeça ao topo do crânio, em metros, nos corpos da Quaternius. */
const HEAD_TOP = 0.21;

/**
 * Camada procedural (`CharacterRig.pose`): cada entrada gira um osso no próprio eixo X local
 * (multiplicando depois do clipe), com os sinais medidos no `idle` da biblioteca:
 * - `thigh` < 0 levanta a coxa direita para a frente; `calf` > 0 dobra o joelho direito;
 *   `foot` < 0 puxa a ponta do pé direito para cima (bate de calcanhar);
 * - `thighL` / `calfL`: o mesmo na perna de apoio (esquerda);
 * - `spine` < 0 inclina o tronco para trás (> 0, para a frente);
 * - `armR` / `armL` > 0 levam o braço para a frente (< 0, para trás); `foreR` / `foreL` > 0
 *   dobram o cotovelo.
 */
const POSE_BONES = {
  thigh: 'thigh_r',
  calf: 'calf_r',
  foot: 'foot_r',
  thighL: 'thigh_l',
  calfL: 'calf_l',
  spine: 'spine_01',
  armR: 'upperarm_r',
  foreR: 'lowerarm_r',
  armL: 'upperarm_l',
  foreL: 'lowerarm_l',
} as const;
export type PoseKey = keyof typeof POSE_BONES;
export type Pose = Record<PoseKey, number>;
/** Pose neutra: nada por cima do clipe. */
export const restPose = (): Pose =>
  Object.fromEntries(Object.keys(POSE_BONES).map((k) => [k, 0])) as Pose;
const X_AXIS = new THREE.Vector3(1, 0, 0);
const poseTurn = new THREE.Quaternion();

/**
 * Perna direita posta à mão no espaço do corpo (`CharacterRig.leg`), para gestos que o `idle` não
 * pode atrapalhar (o chute do arrombamento). Os ângulos (rad) giram em volta do eixo lateral do
 * corpo, a partir da perna do bind pose (reta para baixo, pé para a frente), e não do clipe:
 * - `hip` > 0 levanta a coxa para a frente (flexão do quadril; ~1,6 = coxa na horizontal);
 * - `knee` > 0 dobra o joelho (a canela vai para trás da coxa);
 * - `ankle` > 0 puxa a ponta do pé para cima.
 * `weight` mistura do clipe (0) até a pose (1), osso a osso.
 *
 * A camada local (`POSE_BONES`) gira cada osso no próprio eixo X, que na perna dos corpos da UAL
 * não é o eixo do joelho (na canela ele fica ~45° fora, e o `idle` já deixa a perna de trás
 * torta): serve para ajustes pequenos, não para levar o joelho ao peito.
 */
export interface LegPose {
  weight: number;
  hip: number;
  knee: number;
  ankle: number;
}
export const restLeg = (): LegPose => ({ weight: 0, hip: 0, knee: 0, ankle: 0 });
const LEG_BONES = ['thigh_r', 'calf_r', 'foot_r'] as const;
const legTurn = new THREE.Quaternion();
const legGoal = new THREE.Quaternion();
const legParent = new THREE.Quaternion();
const legRoot = new THREE.Quaternion();

/** Clipes em que o agente está com o fuzil na mão (os outros, com ele pendurado no peito). */
const ARMED = Object.keys(HOLDS) as ClipName[];
/** Da articulação do pulso até o meio da palma (fração do caminho até o osso do dedo médio). */
const PALM = 0.6;
const armA = new THREE.Vector3();
const armB = new THREE.Vector3();
const armX = new THREE.Vector3();
const armY = new THREE.Vector3();
const armZ = new THREE.Vector3();
const armBasis = new THREE.Matrix4();
const armQuat = new THREE.Quaternion();
const armRootQuat = new THREE.Quaternion();

/** Quanto da cor de `tint` entra no material (0 = nada, 1 = cor cheia). */
const TINT_STRENGTH = 0.6;

/** Leitor de GLB com o decodificador meshopt (os assets do jogo vêm comprimidos). */
export const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const loader = gltfLoader;
const cache = new Map<string, Promise<GLTF>>();
/** Clipes do arquivo mais as poses algemadas e as dos vigias, montadas uma vez por biblioteca. */
const clipCache = new WeakMap<GLTF, THREE.AnimationClip[]>();

function clipsOf(anims: GLTF): THREE.AnimationClip[] {
  let clips = clipCache.get(anims);
  if (!clips) {
    const idle = anims.animations.find((c) => c.name === 'idle');
    const crouch = anims.animations.find((c) => c.name === 'crouch');
    clips = [
      ...anims.animations,
      ...(idle ? [...buildCuffClips(anims.scene, idle), ...buildSentryClips(anims.scene, idle)] : []),
      ...buildCoverClips(anims.scene, { crouch, idle }),
    ];
    clipCache.set(anims, clips);
  }
  return clips;
}

/** Algema: uma argola em cada pulso e a corrente entre elas, feitas uma vez e divididas. */
const CUFF_RING = new THREE.TorusGeometry(0.05, 0.013, 8, 20);
const CUFF_LINK = new THREE.CylinderGeometry(0.009, 0.009, 1, 6).translate(0, 0.5, 0);
const CUFF_MATERIAL = new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.85, roughness: 0.3 });

function loadGltf(url: string): Promise<GLTF> {
  let p = cache.get(url);
  if (!p) {
    p = loader.loadAsync(url);
    cache.set(url, p);
    p.catch(() => cache.delete(url)); // permite tentar de novo depois de uma falha
  }
  return p;
}

/**
 * Entrega um GLB já em memória para `url` (sem baixar): o laboratório de movimento
 * (`tools/motion-lab`) leva os modelos dentro do próprio script.
 */
export function provideGltf(url: string, data: ArrayBuffer): void {
  cache.set(url, loader.parseAsync(data, ''));
}

/**
 * Instância animada de um personagem: uma cópia do modelo (malhas compartilhadas,
 * esqueleto próprio), um `AnimationMixer` e troca de clipes com crossfade.
 */
export class CharacterRig {
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<ClipName, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  /**
   * Camada procedural por cima do clipe (em radianos, aplicada depois do mixer; ver
   * `POSE_BONES`): o arrombamento monta o golpe à mão (perna de apoio, tronco e braços; a perna
   * do chute vai em `leg`), e a posição de largada de quem foge também.
   */
  readonly pose: Pose = restPose();
  private readonly bones: Partial<Record<PoseKey, THREE.Object3D>> = {};
  /** Ângulos aplicados no último quadro: desfeitos antes do mixer (osso sem trilha no clipe não acumula). */
  private readonly applied: Partial<Record<PoseKey, number>> = {};
  /** Perna direita no espaço do corpo, por cima de tudo (ver `LegPose`). */
  readonly leg: LegPose = restLeg();
  /** Ossos da perna, com a orientação de cada um no bind pose, no espaço do corpo. */
  private readonly legBones: { bone: THREE.Object3D; bind: THREE.Quaternion }[] = [];
  /** Rotações locais que o clipe deu à perna no último quadro (devolvidas antes do mixer). */
  private legSaved: THREE.Quaternion[] | null = null;
  /**
   * Passada misturada (ver `locomote`): a velocidade atual (m/s), a cadência e quanto ela já
   * entrou por cima do clipe anterior (0 a 1). `null` fora dela.
   */
  private gait: { speed: number; tuning: Pick<MotionTuning, 'cadence' | 'walkUntil' | 'runFrom'>; in: number } | null = null;
  /**
   * Fuzil: pendurado no peito (`Rifle`, parte da malha com esqueleto) e a cópia da mão
   * (`RifleHeld`, dentro de `holder`, que é posto entre as mãos a cada quadro). Modelos sem
   * fuzil (ou de antes da separação) não têm nenhum dos dois.
   */
  private weapon: {
    slung: THREE.Object3D;
    holder: THREE.Object3D;
    palms: [THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D];
  } | null = null;
  /** Argolas e corrente da algema (criadas no primeiro `setCuffed(true)`). */
  private cuffs: { rings: THREE.Mesh[]; link: THREE.Mesh } | null = null;

  private constructor(
    /** Raiz do modelo já na escala do tabuleiro, com os pés em y = 0 e de frente para +Z. */
    readonly object: THREE.Object3D,
    /** Fator entre o modelo original (metros) e o tabuleiro. */
    readonly scale: number,
    clips: THREE.AnimationClip[],
    /** Materiais tingidos, só desta instância. */
    private readonly ownMaterials: THREE.Material[] = [],
  ) {
    this.mixer = new THREE.AnimationMixer(object);
    for (const clip of clips) this.actions.set(clip.name as ClipName, this.mixer.clipAction(clip));
    for (const [key, name] of Object.entries(POSE_BONES) as [PoseKey, string][]) {
      const bone = object.getObjectByName(name);
      if (bone) this.bones[key] = bone;
    }
    // aqui o esqueleto ainda está no bind pose e a raiz sem giro: o mundo é o espaço do corpo
    object.updateMatrixWorld(true);
    this.weapon = this.findWeapon();
    const legBones = LEG_BONES.map((n) => object.getObjectByName(n));
    if (legBones.every((b) => b?.parent)) {
      for (const bone of legBones) this.legBones.push({ bone: bone!, bind: bone!.getWorldQuaternion(new THREE.Quaternion()) });
    }
  }

  static async load(def: ModelDef): Promise<CharacterRig> {
    const [model, anims] = await Promise.all([loadGltf(def.url), loadGltf(def.anims)]);
    const inner = cloneSkinned(model.scene);
    const tint = def.tint === undefined ? null : new THREE.Color(0xffffff).lerp(new THREE.Color(def.tint), TINT_STRENGTH);
    const owned: THREE.Material[] = [];
    inner.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (tint && !Array.isArray(mat) && !/eye|hair/i.test(mat.name)) {
        // material próprio desta cópia: os clones dividem os materiais do modelo em cache
        const own = mat.clone();
        own.color.multiply(tint);
        mesh.material = own;
        owned.push(own);
      }
      // sombra móvel: desenhada a cada quadro por cima da sombra estática (ver StaticShadow)
      mesh.layers.enable(MOVING_SHADOW_LAYER);
      // a caixa de colisão da malha é a da pose de repouso; animada, ela pode sair
      // dela e sumir na borda da tela
      mesh.frustumCulled = false;
    });
    const box = new THREE.Box3().setFromObject(inner);
    // a altura do corpo vem do esqueleto (osso da cabeça), não da caixa da malha: assim
    // chapéu, coque e mochila não mudam o tamanho de ninguém
    inner.updateWorldMatrix(true, true);
    const head = inner.getObjectByName('Head');
    const bodyHeight = head
      ? head.getWorldPosition(new THREE.Vector3()).y - box.min.y + HEAD_TOP
      : box.getSize(new THREE.Vector3()).y;
    const scale = def.height / (bodyHeight || 1);
    inner.scale.setScalar(scale);
    inner.position.y = -box.min.y * scale;
    const root = new THREE.Group();
    root.name = 'character';
    root.add(inner);
    return new CharacterRig(root, scale, clipsOf(anims), owned);
  }

  /** Nomes de todos os clipes que este modelo toca (para o navegador de assets do Estúdio). */
  get clipNames(): string[] {
    return [...this.actions.keys()];
  }

  /** Duração de um clipe em segundos (0 se não houver). */
  clipDuration(name: string): number {
    return this.actions.get(name as ClipName)?.getClip().duration ?? 0;
  }

  /** Velocidade de todos os clipes (1 = normal; 0 pausa). */
  setSpeed(scale: number): void {
    this.mixer.timeScale = scale;
  }

  /** Toca um clipe em loop, com crossfade a partir do atual. */
  play(name: ClipName, fade = 0.25): void {
    const next = this.action(name);
    if (!next) return;
    if (this.gait) return this.leaveGait(next, fade);
    if (next === this.current) return;
    next.reset().setEffectiveWeight(1).play();
    if (this.current && fade > 0) next.crossFadeFrom(this.current, fade, true);
    else this.current?.stop();
    this.current = next;
  }

  /**
   * Para o clipe `name` no ponto `t` (0 a 1 da duração), com crossfade se ele ainda não era o
   * atual. Serve para gestos que precisam bater com o tempo da regra (o pulo dura o que o pulo
   * dura), em vez de correr no relógio. Devolve `false` se a biblioteca não tem o clipe.
   */
  scrub(name: ClipName, t: number, fade = 0.1): boolean {
    const action = this.actions.get(name);
    if (!action) return false;
    if (this.gait) this.leaveGait(null, fade);
    if (action !== this.current) {
      action.reset().setEffectiveWeight(1).play();
      action.timeScale = 0;
      // sem "warp": a velocidade deste clipe fica em 0, quem anda o tempo é `t`
      if (this.current && fade > 0) action.crossFadeFrom(this.current, fade, false);
      else this.current?.stop();
      this.current = action;
    }
    action.time = Math.min(0.999, Math.max(0, t)) * action.getClip().duration;
    return true;
  }

  /** O clipe `name`, ou o de reserva dele (`CLIP_FALLBACK`). */
  private action(name: ClipName): THREE.AnimationAction | undefined {
    const fallback = CLIP_FALLBACK[name];
    return this.actions.get(name) ?? (fallback ? this.actions.get(fallback) : undefined);
  }

  /** A biblioteca tem o clipe `name` (sem contar o de reserva). */
  has(name: ClipName): boolean {
    return this.actions.has(name);
  }

  /** O clipe em loop agora é `name`. */
  isPlaying(name: ClipName): boolean {
    const action = this.action(name);
    return !!action && action === this.current;
  }

  /** Onde o clipe `name` está (0 a 1 da duração), se é o atual; senão, `null`. */
  phaseOf(name: ClipName): number | null {
    const action = this.actions.get(name);
    if (!action || action !== this.current) return null;
    const d = action.getClip().duration;
    return d ? (((action.time % d) + d) % d) / d : 0;
  }

  /** Velocidade de um clipe (negativa toca ao contrário: andar de costas). */
  setTimeScale(name: ClipName, scale: number): void {
    const action = this.action(name);
    if (action) action.timeScale = scale;
  }

  /** Ajusta a velocidade do clipe de locomoção à velocidade da peça (unidades do mundo/s). */
  matchSpeed(name: ClipName, worldSpeed: number): void {
    const action = this.actions.get(name);
    const clipSpeed = CLIP_SPEED[name];
    if (action && clipSpeed) action.timeScale = worldSpeed / (clipSpeed * this.scale);
  }

  /**
   * Passada misturada pela velocidade `speed` (m/s, a do mundo dividida por `METER`): parado,
   * andar e correr tocam juntos, com pesos pela velocidade (`gaitWeights`) e no mesmo ponto do
   * ciclo (o pé que pisa num é o que pisa no outro), na cadência que casa a passada com o chão.
   * Chamar a cada quadro enquanto anda; `play` (ou `scrub`) sai dela com crossfade.
   */
  locomote(speed: number, tuning: Pick<MotionTuning, 'cadence' | 'walkUntil' | 'runFrom'> = MOTION): void {
    const [idle, walk, run] = GAIT.map((n) => this.actions.get(n));
    if (!idle || !walk || !run) {
      // biblioteca sem os três clipes: corre no clipe que tiver
      this.play('run', 0.15);
      this.matchSpeed('run', speed * METER);
      return;
    }
    if (!this.gait) {
      // entra por cima do clipe atual: ele sai sumindo e a passada sobe junto (`update`)
      const prev = this.current;
      for (const a of [walk, run]) if (a !== prev) a.reset().setEffectiveWeight(0).play();
      if (idle !== prev) idle.reset().setEffectiveWeight(0).play();
      // o correr acompanha o andar no mesmo ponto do ciclo
      run.time = (walk.time / walk.getClip().duration) * run.getClip().duration;
      if (prev && !GAIT.some((n) => this.actions.get(n) === prev)) prev.fadeOut(GAIT_FADE_IN);
      this.gait = { speed, tuning, in: prev && prev !== idle ? 0 : 1 };
      this.current = null;
    }
    this.gait.speed = speed;
    this.gait.tuning = tuning;
  }

  /** Pesos e velocidades dos clipes da passada neste quadro. */
  private applyGait(dt: number): void {
    const g = this.gait!;
    g.in = Math.min(1, g.in + dt / GAIT_FADE_IN);
    const [idle, walk, run] = GAIT.map((n) => this.actions.get(n)!);
    const w = gaitWeights(g.speed, g.tuning);
    // o que falta para 1 enquanto a passada entra é do clipe anterior, que está sumindo
    idle.setEffectiveWeight(w.idle * g.in);
    walk.setEffectiveWeight(w.walk * g.in);
    run.setEffectiveWeight(w.run * g.in);
    // ciclos por segundo de cada clipe na velocidade de agora; os dois andam no ritmo misturado
    const moving = w.walk + w.run;
    const rate = (name: 'walk' | 'run', a: THREE.AnimationAction) =>
      (g.speed * g.tuning.cadence) / (CLIP_SPEED[name]! * a.getClip().duration);
    const cycles = moving > 0 ? (w.walk * rate('walk', walk) + w.run * rate('run', run)) / moving : 0;
    walk.timeScale = cycles * walk.getClip().duration;
    run.timeScale = cycles * run.getClip().duration;
    idle.timeScale = 1;
  }

  /** Sai da passada para `next` (ou para nada, quando quem chama cuida do próximo clipe). */
  private leaveGait(next: THREE.AnimationAction | null, fade: number): void {
    const parts = GAIT.map((n) => this.actions.get(n)!);
    this.gait = null;
    for (const a of parts) {
      if (a === next) continue;
      if (fade > 0 && a.getEffectiveWeight() > 0) a.fadeOut(fade);
      else a.stop();
    }
    if (next) {
      if (parts.includes(next) && next.getEffectiveWeight() > 0) {
        next.setEffectiveWeight(1);
        next.timeScale = 1;
      } else {
        next.reset().setEffectiveWeight(1).play();
        if (fade > 0) next.fadeIn(fade);
      }
    }
    this.current = next;
  }

  /** Mostra ou esconde a algema nos pulsos (para as poses `cuffed` e `kneel`). */
  setCuffed(on: boolean): void {
    if (on && !this.cuffs) {
      const hands = ['hand_l', 'hand_r'].map((n) => this.object.getObjectByName(n));
      if (!hands[0] || !hands[1]) return;
      const rings = hands.map((hand) => {
        // argola em volta do pulso: o osso da mão aponta +Y ao longo do braço
        const ring = new THREE.Mesh(CUFF_RING, CUFF_MATERIAL);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = -0.015;
        ring.layers.enable(MOVING_SHADOW_LAYER);
        hand!.add(ring);
        return ring;
      });
      const link = new THREE.Mesh(CUFF_LINK, CUFF_MATERIAL);
      link.layers.enable(MOVING_SHADOW_LAYER);
      this.object.add(link);
      this.cuffs = { rings, link };
    }
    if (!this.cuffs) return;
    for (const r of this.cuffs.rings) r.visible = on;
    this.cuffs.link.visible = on;
  }

  /**
   * Põe a perna direita na pose `leg`: cada osso vai para a orientação do bind pose girada em
   * volta do eixo lateral do corpo (a soma dos ângulos até ele: a canela gira junto com a coxa),
   * misturada com a do clipe por `weight`. Os giros do clipe são guardados e voltam no próximo
   * quadro, antes do mixer.
   */
  private placeLeg(): void {
    const { weight, hip, knee, ankle } = this.leg;
    const angles = [-hip, -hip + knee, -hip + knee - ankle];
    this.legSaved = this.legBones.map((b) => b.bone.quaternion.clone());
    this.object.getWorldQuaternion(legRoot);
    this.legBones.forEach((b, i) => {
      const parent = b.bone.parent!;
      parent.updateWorldMatrix(true, false);
      parent.getWorldQuaternion(legParent);
      legGoal.copy(legRoot).multiply(legTurn.setFromAxisAngle(X_AXIS, angles[i])).multiply(b.bind);
      legGoal.premultiply(legParent.invert());
      b.bone.quaternion.slerp(legGoal, Math.min(1, weight));
      b.bone.updateMatrixWorld();
    });
  }

  /**
   * Separa o fuzil da mão: sai de dentro do modelo (onde a quantização deixou escala e posição
   * próprias no nó) para um suporte filho da raiz, que fica escondido até o agente sacar.
   */
  private findWeapon(): CharacterRig['weapon'] {
    const slung = this.object.getObjectByName('Rifle');
    const held = this.object.getObjectByName('RifleHeld');
    const names = ['hand_r', 'middle_01_r', 'hand_l', 'middle_01_l'];
    const palms = names.map((n) => this.object.getObjectByName(n));
    if (!slung || !held || palms.some((p) => !p)) return null;
    const holder = new THREE.Group();
    holder.name = 'rifle-holder';
    holder.scale.setScalar(this.scale);
    holder.visible = false;
    held.removeFromParent();
    holder.add(held);
    held.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.layers.enable(MOVING_SHADOW_LAYER);
        o.frustumCulled = false;
      }
    });
    this.object.add(holder);
    return { slung, holder, palms: palms as [THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D] };
  }

  /** Com o fuzil na mão agora (o clipe armado passou da metade do crossfade). */
  get armed(): boolean {
    let w = 0;
    for (const name of ARMED) w += this.actions.get(name)?.getEffectiveWeight() ?? 0;
    return w > 0.5;
  }

  /**
   * Fuzil na mão: a origem (a empunhadura) no meio da palma direita e o cano apontando para a
   * palma esquerda, com o alto da arma o mais para cima que der.
   */
  private placeWeapon(armed: boolean): void {
    const w = this.weapon!;
    w.slung.visible = !armed;
    w.holder.visible = armed;
    if (!armed) return;
    this.object.updateMatrixWorld(true);
    const [hr, mr, hl, ml] = w.palms.map((b) => b.getWorldPosition(new THREE.Vector3()));
    armA.copy(hr).lerp(mr, PALM);
    armB.copy(hl).lerp(ml, PALM);
    armX.copy(armB).sub(armA).normalize();
    // o "para cima" do mundo, tirado o que vai ao longo do cano
    armY.set(0, 1, 0).addScaledVector(armX, -armX.y).normalize();
    armZ.crossVectors(armX, armY);
    armBasis.makeBasis(armX, armY, armZ);
    armQuat.setFromRotationMatrix(armBasis);
    this.object.getWorldQuaternion(armRootQuat);
    w.holder.quaternion.copy(armRootQuat.invert().multiply(armQuat));
    w.holder.position.copy(this.object.worldToLocal(armA));
  }

  /** Estica a corrente da algema entre as argolas, na pose deste quadro. */
  private placeCuffLink(): void {
    const c = this.cuffs!;
    this.object.updateMatrixWorld(true);
    const [a, b] = c.rings.map((r) => this.object.worldToLocal(r.getWorldPosition(new THREE.Vector3())));
    const along = b.clone().sub(a);
    const length = along.length();
    c.link.position.copy(a);
    c.link.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.divideScalar(length || 1));
    c.link.scale.set(this.scale, length, this.scale);
  }

  update(dt: number): void {
    for (const key in this.applied) {
      const k = key as PoseKey;
      this.bones[k]?.quaternion.multiply(poseTurn.setFromAxisAngle(X_AXIS, -this.applied[k]!));
      delete this.applied[k];
    }
    if (this.legSaved) {
      this.legBones.forEach((b, i) => b.bone.quaternion.copy(this.legSaved![i]));
      this.legSaved = null;
    }
    if (this.gait) this.applyGait(dt);
    this.mixer.update(dt);
    for (const key in this.pose) {
      const k = key as PoseKey;
      const angle = this.pose[k];
      const bone = this.bones[k];
      if (!angle || !bone) continue;
      bone.quaternion.multiply(poseTurn.setFromAxisAngle(X_AXIS, angle));
      this.applied[k] = angle;
    }
    if (this.leg.weight > 0 && this.legBones.length) this.placeLeg();
    if (this.cuffs?.link.visible) this.placeCuffLink();
    if (this.weapon) this.placeWeapon(this.armed);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.object);
    for (const m of this.ownMaterials) m.dispose();
  }
}
