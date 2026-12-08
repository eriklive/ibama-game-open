/**
 * Movimento dos agentes no tabuleiro, como conta pura (sem three.js), para dar para testar e para
 * o laboratório de movimento (`tools/motion-lab`) usar a mesma conta que o jogo:
 *
 * - **Rota** (`buildRoute`): o caminho de hexágonos vira uma linha com as curvas arredondadas (o
 *   agente não "quina" no centro de cada hexágono) e, na troca de lugar da fila, um desvio para o
 *   lado (quem vai para a frente passa por um lado, quem volta passa pelo outro).
 * - **Andamento** (`RouteRunner`): sai do parado acelerando, freia antes de curvas fechadas e
 *   para devagar no fim, em vez de andar em velocidade constante e parar seco.
 * - **Postura tática** (`squadStances`): o grupo parado agacha com a arma em punho e divide os
 *   lados: o da frente cobre a frente, o de trás vira e cobre a retaguarda e o do meio cobre o
 *   lado em que está.
 */
import { METER } from './model-catalog';

export interface P2 {
  x: number;
  z: number;
}

/** Ajuste fino do movimento (velocidades em m/s; o tabuleiro converte com `METER`). */
export interface MotionTuning {
  /** Velocidade de cruzeiro (m/s). */
  speed: number;
  /** Segundos para sair do parado até o cruzeiro. */
  accel: number;
  /** Segundos para frear do cruzeiro até parar. */
  brake: number;
  /** Arredondamento das curvas: fração (0–1) de meio trecho, de cada lado do canto, que vira arco. */
  corner: number;
  /** Velocidade numa curva fechada (120°), como fração do cruzeiro (0–1); curvas abertas freiam menos. */
  cornerSpeed: number;
  /** Atraso (s) entre a largada de um membro do grupo e a do próximo da fila. */
  stagger: number;
  /** Inclinação do tronco (rad, para a frente) em plena aceleração; freando, inclina para trás. */
  lean: number;
  /** Inclinação do tronco (rad) em cruzeiro, só pela velocidade. */
  speedLean: number;
  /** Cadência: acima de 1 a passada encurta (passos mais rápidos para a mesma velocidade). */
  cadence: number;
  /** Até onde (m/s) só se anda; daí até `runFrom` o passo mistura andar e correr. */
  walkUntil: number;
  /** Daqui para cima (m/s) só se corre. */
  runFrom: number;
  /** Desvio lateral (fração da distância entre hexágonos) de quem cruza a fila ao trocar de lugar. */
  passSide: number;
  /** Atraso (s) entre um e outro na troca de lugar (quem vai para a frente sai primeiro). */
  passStagger: number;
  /** Rapidez do giro ao assumir a postura parado (maior, vira mais rápido). */
  turn: number;
}

export const MOTION: MotionTuning = {
  speed: 3,
  accel: 0.45,
  brake: 0.55,
  corner: 0.55,
  cornerSpeed: 0.55,
  stagger: 0.18,
  lean: 0.16,
  speedLean: 0.07,
  cadence: 1.6,
  walkUntil: 1.1,
  runFrom: 2.2,
  passSide: 0.45,
  passStagger: 0.12,
  turn: 6,
};

/** Velocidade de `MotionTuning` (m/s) em unidades do mundo por segundo. */
export const worldSpeed = (metersPerSecond: number): number => metersPerSecond * METER;

/** Distância entre os centros de dois hexágonos vizinhos (raio 1). */
const STEP = Math.sqrt(3);
/** Pontos de cada arco de curva. */
const ARC_SAMPLES = 8;

export interface Route {
  /** Pontos da linha, do início ao fim. */
  readonly points: readonly P2[];
  /** Distância percorrida até cada ponto. */
  readonly dist: readonly number[];
  /** Teto de velocidade em cada ponto (fração do cruzeiro, 0–1): as curvas freiam. */
  readonly cap: readonly number[];
  /** Distância em que cada hexágono do caminho é alcançado (um por hexágono, na ordem). */
  readonly marks: readonly number[];
  readonly length: number;
}

const sub = (a: P2, b: P2): P2 => ({ x: a.x - b.x, z: a.z - b.z });
const len = (v: P2): number => Math.hypot(v.x, v.z);
const lerp = (a: P2, b: P2, t: number): P2 => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });

/** Ângulo (0 a π) entre dois trechos seguidos: 0 é seguir reto. */
function turnAngle(a: P2, v: P2, b: P2): number {
  const u = sub(v, a);
  const w = sub(b, v);
  const d = len(u) * len(w);
  if (d < 1e-9) return 0;
  return Math.acos(Math.max(-1, Math.min(1, (u.x * w.x + u.z * w.z) / d)));
}

/**
 * Rota de `from` passando pelos `waypoints` (centros dos hexágonos do caminho, sem a origem). Cada
 * canto vira um arco (Bézier quadrática) que começa `corner` de meio trecho antes dele; o hexágono
 * do canto conta como alcançado no meio do arco. `side` desvia a rota para o lado (+1 à esquerda
 * de quem anda, −1 à direita) em `sideAmount` unidades no meio do caminho, voltando a zero nas
 * pontas: é o "passar por um lado" da troca de lugar.
 */
export function buildRoute(
  from: P2,
  waypoints: readonly P2[],
  tuning: Pick<MotionTuning, 'corner' | 'cornerSpeed'> = MOTION,
  side = 0,
  sideAmount = 0,
): Route {
  const nodes = [from, ...waypoints];
  const points: P2[] = [{ ...from }];
  const cap: number[] = [1];
  const markIdx: number[] = [];
  const c = Math.max(0, Math.min(1, tuning.corner));
  for (let i = 1; i < nodes.length; i++) {
    const v = nodes[i];
    const next = nodes[i + 1];
    const angle = next ? turnAngle(nodes[i - 1], v, next) : 0;
    if (!next || angle < 1e-3 || c === 0) {
      points.push({ ...v });
      cap.push(1);
      markIdx.push(points.length - 1);
      continue;
    }
    const inLen = len(sub(v, nodes[i - 1]));
    const outLen = len(sub(next, v));
    const cut = (c * Math.min(inLen, outLen)) / 2;
    const p1 = lerp(v, nodes[i - 1], cut / inLen);
    const p2 = lerp(v, next, cut / outLen);
    // 120° (a curva mais fechada que o hexágono permite sem voltar) freia até `cornerSpeed`
    const slow = 1 - (1 - tuning.cornerSpeed) * Math.min(1, angle / ((2 * Math.PI) / 3));
    for (let k = 0; k <= ARC_SAMPLES; k++) {
      const t = k / ARC_SAMPLES;
      const a = lerp(p1, v, t);
      const b = lerp(v, p2, t);
      points.push(lerp(a, b, t));
      cap.push(slow);
      if (k === ARC_SAMPLES / 2) markIdx.push(points.length - 1);
    }
  }
  if (side && sideAmount && points.length === 2) {
    // reta de um hexágono só: ganha pontos no meio para poder curvar (com teto e marca junto)
    const [a, b] = points;
    points.splice(1, 0, ...Array.from({ length: 7 }, (_, i) => lerp(a, b, (i + 1) / 8)));
    cap.splice(1, 0, ...Array<number>(7).fill(1));
    markIdx[markIdx.length - 1] = points.length - 1;
  }
  if (side && sideAmount && points.length > 1) bend(points, side * sideAmount);
  const dist = [0];
  for (let i = 1; i < points.length; i++) dist.push(dist[i - 1] + len(sub(points[i], points[i - 1])));
  return { points, dist, cap, marks: markIdx.map((i) => dist[i]), length: dist.at(-1)! };
}

/**
 * Empurra a linha para o lado da corda (início → fim) em até `amount` no meio, em seno: as pontas
 * não saem do lugar.
 */
function bend(points: P2[], amount: number): void {
  const a = points[0];
  const chord = sub(points.at(-1)!, a);
  const total = len(chord);
  if (total < 1e-6) return;
  // esquerda de quem anda de `a` para o fim (o mundo tem +Y para cima: esquerda de +Z é +X)
  const nx = chord.z / total;
  const nz = -chord.x / total;
  for (let i = 1; i < points.length - 1; i++) {
    const along = ((points[i].x - a.x) * chord.x + (points[i].z - a.z) * chord.z) / (total * total);
    const k = Math.sin(Math.PI * Math.max(0, Math.min(1, along))) * amount;
    points[i] = { x: points[i].x + nx * k, z: points[i].z + nz * k };
  }
}

/** Ponto e direção (rad em torno de Y, 0 = +Z) da rota a `s` do começo. */
export function routeAt(route: Route, s: number): { x: number; z: number; heading: number } {
  const { points, dist } = route;
  if (points.length < 2) return { ...points[0], heading: 0 };
  const d = Math.max(0, Math.min(route.length, s));
  let i = 1;
  while (i < dist.length - 1 && dist[i] < d) i++;
  const span = dist[i] - dist[i - 1];
  const t = span > 1e-9 ? (d - dist[i - 1]) / span : 1;
  const p = lerp(points[i - 1], points[i], t);
  const dir = sub(points[i], points[i - 1]);
  return { x: p.x, z: p.z, heading: Math.atan2(dir.x, dir.z) };
}

/**
 * Anda por uma rota no tempo: acelera até o cruzeiro, freia a tempo para as curvas e para no fim.
 * `step(dt)` avança um quadro; quem chama lê `s`, `v` e `a` e posiciona o modelo.
 */
export class RouteRunner {
  /** Distância percorrida. */
  s = 0;
  /** Velocidade (unidades do mundo/s) e aceleração do último quadro. */
  v = 0;
  a = 0;
  /** Quantos hexágonos do caminho já foram alcançados. */
  reached = 0;
  private wait: number;

  constructor(
    readonly route: Route,
    /** Velocidade de cruzeiro (unidades do mundo/s). */
    readonly cruise: number,
    private readonly tuning: Pick<MotionTuning, 'accel' | 'brake'> = MOTION,
    /** Segundos parado antes de largar (o grupo sai em sequência). */
    delay = 0,
  ) {
    this.wait = Math.max(0, delay);
  }

  get done(): boolean {
    return this.s >= this.route.length;
  }

  /** Aceleração e frenagem máximas (unidades/s²). */
  get rates(): { up: number; down: number } {
    return {
      up: this.cruise / Math.max(0.01, this.tuning.accel),
      down: this.cruise / Math.max(0.01, this.tuning.brake),
    };
  }

  /** Avança `dt` segundos. Devolve os índices dos hexágonos alcançados neste quadro. */
  step(dt: number): number[] {
    if (this.done || dt <= 0) {
      this.a = 0;
      return [];
    }
    if (this.wait > 0) {
      this.wait -= dt;
      if (this.wait > 0) return [];
      dt = -this.wait;
      this.wait = 0;
    }
    const { up, down } = this.rates;
    const target = this.limit(down);
    const before = this.v;
    this.v = this.v < target ? Math.min(target, this.v + up * dt) : Math.max(target, this.v - down * dt);
    // nunca empaca a um passo do fim: um resto de velocidade garante que chega
    this.v = Math.max(this.v, this.cruise * 0.06);
    this.a = (this.v - before) / dt;
    this.s = Math.min(this.route.length, this.s + this.v * dt);
    // conta quebrada (rota degenerada): termina a rota em vez de andar para sempre
    if (!Number.isFinite(this.s)) {
      this.s = this.route.length;
      this.a = 0;
    }
    if (this.done) this.v = 0;
    const hit: number[] = [];
    const marks = this.route.marks;
    while (this.reached < marks.length && (this.done || marks[this.reached] <= this.s + 1e-6)) hit.push(this.reached++);
    return hit;
  }

  /** Velocidade máxima agora: o cruzeiro, a que ainda dá para frear até o fim e até cada curva à frente. */
  private limit(down: number): number {
    const { dist, cap, length } = this.route;
    let v = Math.min(this.cruise, Math.sqrt(2 * down * Math.max(0, length - this.s)));
    const reach = (this.cruise * this.cruise) / (2 * down);
    for (let i = 0; i < dist.length; i++) {
      const ahead = dist[i] - this.s;
      if (ahead < -1e-6 || cap[i] >= 1) continue;
      if (ahead > reach) break;
      const c = this.cruise * cap[i];
      v = Math.min(v, Math.sqrt(c * c + 2 * down * Math.max(0, ahead)));
    }
    return v;
  }
}

/** Pesos de parado, andar e correr para a velocidade `speed` (m/s), somando 1. */
export function gaitWeights(
  speed: number,
  tuning: Pick<MotionTuning, 'walkUntil' | 'runFrom'> = MOTION,
): { idle: number; walk: number; run: number } {
  const idle = Math.max(0, 1 - speed / 0.35);
  const span = Math.max(0.01, tuning.runFrom - tuning.walkUntil);
  const run = Math.max(0, Math.min(1, (speed - tuning.walkUntil) / span)) * (1 - idle);
  return { idle, walk: 1 - idle - run, run };
}

/** Inclinação do tronco (rad, > 0 para a frente) pela aceleração e pela velocidade. */
export function bodyLean(
  accel: number,
  speed: number,
  cruise: number,
  rateUp: number,
  tuning: Pick<MotionTuning, 'lean' | 'speedLean'> = MOTION,
): number {
  const push = Math.max(-1, Math.min(1, accel / Math.max(0.01, rateUp)));
  return push * tuning.lean + (cruise > 0 ? Math.min(1, speed / cruise) : 0) * tuning.speedLean;
}

// ---------- grupo ----------

/** Como cada um fica quando o grupo para. */
export interface Stance {
  /** Que setor cobre: `alert` a frente, `watch` o lado, `rear` a retaguarda (todos agachados, armados). */
  role: 'alert' | 'watch' | 'rear';
  /** Para onde olha (rad em torno de Y; 0 = +Z). */
  yaw: number;
}

/** Quanto (rad) quem fica no meio abre da frente para o lado dele: cobre o flanco. */
export const FLANK = 1.1;

const headingOf = (from: P2, to: P2): number => Math.atan2(to.x - from.x, to.z - from.z);

/**
 * Postura do grupo parado, da fila `line` (da frente para trás) e das posições de cada um. A frente
 * é o lado do primeiro da fila (de onde o segundo está para onde o primeiro está): ele aponta
 * para lá; o último vira de costas para o grupo; quem fica no meio aponta para a frente, aberto
 * para o lado em que está (o grupo cobre mais ângulos). Sozinho não há postura.
 */
export function squadStances(line: readonly string[], positions: ReadonlyMap<string, P2>): Map<string, Stance> {
  const out = new Map<string, Stance>();
  const ids = line.filter((id) => positions.has(id));
  if (ids.length < 2) return out;
  const at = (id: string) => positions.get(id)!;
  const front = headingOf(at(ids[1]), at(ids[0]));
  out.set(ids[0], { role: 'alert', yaw: front });
  const last = ids.at(-1)!;
  out.set(last, { role: 'rear', yaw: headingOf(at(ids.at(-2)!), at(last)) });
  // eixo do grupo: do último ao primeiro; o do meio abre para o lado em que está
  const head = at(ids[0]);
  const tail = at(last);
  const ax = { x: head.x - tail.x, z: head.z - tail.z };
  ids.slice(1, -1).forEach((id, i) => {
    const p = at(id);
    const cross = ax.x * (p.z - tail.z) - ax.z * (p.x - tail.x);
    // no eixo (fila reta), alterna os lados
    const sideSign = Math.abs(cross) > 1e-3 ? -Math.sign(cross) : i % 2 ? -1 : 1;
    out.set(id, { role: 'watch', yaw: front + sideSign * FLANK });
  });
  return out;
}

/**
 * Na troca de lugar da fila, todos desviam para a **mesma mão** (a esquerda de quem anda, `side`
 * +1 em `buildRoute`): quem vai para a frente passa por um lado do grupo e quem volta, andando ao
 * contrário, passa pelo outro — os dois se cruzam sem se atravessar.
 */
/** Desvio lateral da troca de lugar em unidades do mundo. */
export const passOffset = (tuning: Pick<MotionTuning, 'passSide'> = MOTION): number => tuning.passSide * STEP;

// ---------- poses do grupo parado ----------

/**
 * Poses de quem está parado no grupo (os clipes vêm de `cover-poses.ts`, menos o `look`, da
 * biblioteca): `cover*` ajoelhado, `ready*` de pé, todas com o fuzil na mão; `look` é de pé com o
 * fuzil no peito, olhando em volta.
 */
export type SquadPose = 'cover' | 'cover-aim' | 'cover-scan' | 'ready' | 'ready-aim' | 'ready-scan' | 'ready-high' | 'look';

export const SQUAD_POSES: Record<SquadPose, { low: boolean; label: string }> = {
  cover: { low: true, label: 'ajoelhado, arma em pronto-baixo' },
  'cover-aim': { low: true, label: 'ajoelhado, mirando' },
  'cover-scan': { low: true, label: 'ajoelhado, varrendo o setor' },
  ready: { low: false, label: 'de pé, arma em pronto-baixo' },
  'ready-aim': { low: false, label: 'de pé, mirando' },
  'ready-scan': { low: false, label: 'de pé, varrendo o setor' },
  'ready-high': { low: false, label: 'de pé, arma em pronto-alto' },
  look: { low: false, label: 'de pé, olhando em volta' },
};

/**
 * O que cada posição pode fazer: a frente e a retaguarda tendem a abaixar, o meio quase sempre
 * fica de pé (uma só opção abaixada).
 */
export const ROLE_POSES: Record<Stance['role'], readonly SquadPose[]> = {
  alert: ['cover', 'cover-aim', 'cover-scan', 'ready-aim', 'ready'],
  watch: ['ready', 'ready-scan', 'ready-high', 'ready-aim', 'look', 'cover'],
  rear: ['cover-aim', 'cover-scan', 'cover', 'ready-aim', 'ready-scan'],
};

/** Gerador pseudoaleatório pequeno (mulberry32): a mesma semente dá as mesmas poses. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Sorteia a pose de cada um do grupo parado, da lista da posição dele (`ROLE_POSES`). Com dois
 * ou mais, nunca ficam todos abaixados nem todos de pé, e ninguém repete a pose de outro.
 */
export function pickPoses(stances: ReadonlyMap<string, Stance>, seed: number): Map<string, SquadPose> {
  const rnd = random(seed);
  const ids = [...stances.keys()];
  let pick = new Map<string, SquadPose>();
  for (let attempt = 0; attempt < 40; attempt++) {
    pick = new Map(ids.map((id) => {
      const list = ROLE_POSES[stances.get(id)!.role];
      return [id, list[Math.floor(rnd() * list.length)]];
    }));
    const poses = [...pick.values()];
    const lows = poses.filter((p) => SQUAD_POSES[p].low).length;
    const mixed = ids.length < 2 || (lows > 0 && lows < ids.length);
    if (mixed && new Set(poses).size === poses.length) break;
  }
  return pick;
}
