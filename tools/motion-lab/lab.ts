/**
 * Laboratório de movimento: três agentes do GEF num pedaço de mata, andando com a mesma conta do
 * jogo (`squad-motion.ts`), o mesmo `CharacterRig` e as mesmas regras do grupo (`group.ts`). Os
 * controles mexem direto em `MOTION`; "Copiar ajuste" devolve o objeto para colar no jogo.
 * Montado por `build.mjs` (ver README.md).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CharacterRig, METER, MODELS, ModelDef, provideGltf } from '../../src/app/game/character-model';
import { EMBEDDED } from './models.generated';
import { HexCoord, hexKey, hexToWorld, pathTo, reachableHexes, rectArea, sameHex, worldToHex } from '../../src/app/game/hex';
import { followLeader, lineMoves, lineSwapPaths, toBack, toFront } from '../../src/app/game/group';
import {
  GUARD_POSE,
  MOTION,
  MotionTuning,
  RouteRunner,
  Stance,
  bodyLean,
  buildRoute,
  passOffset,
  routeAt,
  squadStances,
  worldSpeed,
} from '../../src/app/game/squad-motion';

const COLS = 15;
const ROWS = 11;
const AREA = rectArea(COLS, ROWS);
const NONE = new Set<string>();
const DEFAULTS: MotionTuning = { ...MOTION };

// ---------- cena ----------

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2f4526);
scene.fog = new THREE.Fog(0x2f4526, 26, 48);
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = 1.35;
controls.minDistance = 5;
controls.maxDistance = 40;

scene.add(new THREE.HemisphereLight(0xe8f2d8, 0x30402a, 1.6));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
sun.position.set(-8, 16, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18 });
scene.add(sun, sun.target);

const world = (h: HexCoord) => {
  const p = hexToWorld(h, 1);
  return new THREE.Vector3(p.x, 0, p.z);
};
const center = world({ col: (COLS - 1) / 2, row: (ROWS - 1) / 2 });
sun.target.position.copy(center);
controls.target.copy(center);
camera.position.copy(center).add(new THREE.Vector3(0, 14, 11));

// chão: um hexágono por casa, com fresta, em dois tons de terra e mato
const tileGeo = new THREE.CylinderGeometry(0.94, 0.94, 0.3, 6).translate(0, -0.15, 0);
const tileMats = [0x58703f, 0x4f6838, 0x667a45].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }));
const hoverMat = new THREE.MeshStandardMaterial({ color: 0xa9e4ff, roughness: 0.6, emissive: 0x23485a });
const pathMat = new THREE.MeshStandardMaterial({ color: 0xe8d27a, roughness: 0.7, emissive: 0x3a2e08 });
const tiles = new Map<string, THREE.Mesh>();
for (const h of AREA.hexes) {
  const m = new THREE.Mesh(tileGeo, tileMats[(h.col * 7 + h.row * 3) % 3]);
  m.position.copy(world(h));
  m.rotation.y = Math.PI / 6;
  m.receiveShadow = true;
  m.userData['hex'] = h;
  scene.add(m);
  tiles.set(hexKey(h), m);
}
// umas touceiras e pedras na borda, só para dar escala
const rocks = new THREE.MeshStandardMaterial({ color: 0x7c7a6c, roughness: 1 });
for (let i = 0; i < 26; i++) {
  const a = (i / 26) * Math.PI * 2;
  const r = 13 + ((i * 37) % 5);
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.4 + ((i * 13) % 7) / 10), rocks);
  rock.position.set(center.x + Math.cos(a) * r, 0.1, center.z + Math.sin(a) * r * 0.8);
  rock.castShadow = true;
  scene.add(rock);
}

// ---------- agentes ----------

interface Agent {
  id: string;
  name: string;
  rig: CharacterRig;
  root: THREE.Group;
  hex: HexCoord;
  yaw: number;
  turnRate: number;
  walking: boolean;
  guard: number;
  guardMix: number;
}

const ROSTER: [string, string, ModelDef][] = [
  ['helena', 'Helena', MODELS.helena],
  ['davi', 'Davi', MODELS.davi],
  ['iara', 'Iara', MODELS.iara],
];
const START: HexCoord[] = [{ col: 7, row: 6 }, { col: 7, row: 7 }, { col: 7, row: 8 }];
const agents = new Map<string, Agent>();
let line = ROSTER.map(([id]) => id);
let stops = 0;
let poses = new Map<string, Stance>();

const status = document.querySelector<HTMLElement>('#status')!;
const say = (text: string) => (status.textContent = text);

async function loadAgents(): Promise<void> {
  say('Carregando os agentes…');
  // os modelos vêm dentro do script (base64): o servidor do artefato não entrega .glb
  for (const [url, b64] of Object.entries(EMBEDDED)) {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    provideGltf(url, bytes.buffer);
  }
  const rigs = await Promise.all(
    ROSTER.map(([, , def]) => CharacterRig.load({ ...def, anims: def.anims.replace(/\?.*$/, '') })),
  );
  ROSTER.forEach(([id, name], i) => {
    const rig = rigs[i];
    rig.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    const root = new THREE.Group();
    root.add(rig.object);
    const hex = START[i];
    root.position.copy(world(hex));
    scene.add(root);
    agents.set(id, { id, name, rig, root, hex, yaw: Math.PI, turnRate: 12, walking: false, guard: 0, guardMix: 0 });
  });
  restAll();
  say('Toque num hexágono para o grupo andar até lá.');
}

// ---------- postura ----------

function restClip(a: Agent): 'idle' | 'crouch' | 'look' {
  if (!opts.stances) return 'idle';
  switch (poses.get(a.id)?.role) {
    case 'alert':
      return 'crouch';
    case 'rear':
      if (opts.rear === 'crouch') return 'crouch';
      if (opts.rear === 'look') return 'look';
      return stops % 2 ? 'crouch' : 'look';
    default:
      return 'idle';
  }
}

function rest(a: Agent, fade: number): void {
  const clip = restClip(a);
  a.rig.play(clip, fade);
  const p = opts.stances ? poses.get(a.id) : undefined;
  a.guard = opts.guard && p && p.role !== 'watch' && clip === 'crouch' ? 1 : 0;
  if (p) {
    a.yaw = p.yaw;
    a.turnRate = MOTION.turn;
  }
}

function computePoses(at: Map<string, HexCoord>): void {
  poses = squadStances(line, new Map([...at].map(([id, h]) => [id, world(h)])));
}

function restAll(): void {
  computePoses(new Map([...agents].map(([id, a]) => [id, a.hex])));
  for (const a of agents.values()) if (!a.walking) rest(a, 0.4);
}

// ---------- andar ----------

let busy = false;

/** O mesmo laço de `HexBoard.walkRoutes`, com a opção de ver o movimento antigo para comparar. */
function walk(paths: Map<string, HexCoord[]>, pass: boolean): Promise<void> {
  const cruise = worldSpeed(MOTION.speed);
  stops++;
  const end = new Map([...agents].map(([id, a]) => [id, paths.get(id)?.at(-1) ?? a.hex]));
  computePoses(end);
  const movers = [...paths].filter(([, p]) => p.length).map(([id, path], i) => {
    const a = agents.get(id)!;
    const from = { x: a.root.position.x, z: a.root.position.z };
    const pts = path.map((h) => world(h));
    const route = opts.legacy
      ? buildRoute(from, pts, { corner: 0, cornerSpeed: 1 })
      : buildRoute(from, pts, MOTION, pass ? 1 : 0, pass ? passOffset() : 0);
    const runner = opts.legacy
      ? new RouteRunner(route, 3.6 * METER, { accel: 0.001, brake: 0.001 })
      : new RouteRunner(route, cruise, MOTION, i * (pass ? MOTION.passStagger : MOTION.stagger));
    a.walking = true;
    a.turnRate = 12;
    a.guard = 0;
    if (opts.legacy) {
      a.rig.play('run', 0.15);
      a.rig.matchSpeed('run', 3.6 * METER);
    }
    return { a, path, runner, live: true };
  });
  showPath(paths.get(line[0]) ?? []);
  return new Promise((resolve) => {
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000) * opts.rate;
      last = now;
      for (const m of movers) {
        if (!m.live) continue;
        const { a, runner } = m;
        for (const i of runner.step(dt)) {
          a.hex = m.path[i];
          tiles.get(hexKey(a.hex))!.material = tileMats[(a.hex.col * 7 + a.hex.row * 3) % 3];
        }
        const p = routeAt(runner.route, runner.s);
        a.root.position.x = p.x;
        a.root.position.z = p.z;
        if (opts.legacy) {
          // o antigo: vira de uma vez para o próximo hexágono e corre em velocidade constante
          const next = m.path.find((_, i) => runner.route.marks[i] > runner.s);
          if (next) a.yaw = Math.atan2(world(next).x - p.x, world(next).z - p.z);
        } else {
          if (runner.v > 0) a.yaw = p.heading;
          a.rig.locomote(runner.v / METER);
          a.rig.pose.spine = bodyLean(runner.a, runner.v, cruise, runner.rates.up);
        }
        readout(a, runner.v / METER);
        if (runner.done) {
          m.live = false;
          a.walking = false;
          a.rig.pose.spine = 0;
          rest(a, 0.3);
        }
      }
      if (movers.some((m) => m.live)) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
}

function positions(): Map<string, HexCoord> {
  return new Map([...agents].map(([id, a]) => [id, a.hex]));
}

/** Grupo anda até `to`: o líder (primeiro da fila) vai, os outros seguem o rastro (`followLeader`). */
async function moveTo(to: HexCoord): Promise<void> {
  if (busy) return;
  const leader = agents.get(line[0])!;
  if (sameHex(leader.hex, to) || [...agents.values()].some((a) => sameHex(a.hex, to))) return;
  const reach = reachableHexes(leader.hex, 40, AREA, NONE);
  const path = pathTo(reach, to);
  if (!path.length) return;
  const followers = new Map([...positions()].filter(([id]) => id !== leader.id));
  const plan = followLeader(leader.hex, path, followers, AREA, NONE);
  const paths = new Map<string, HexCoord[]>([[leader.id, path], ...plan.paths]);
  line = [...paths.keys()];
  busy = true;
  await walk(paths, false);
  busy = false;
  restAll();
}

/** A fila troca de lugar: cada um anda até a vaga nova, cruzando os outros. */
async function reline(next: string[], label: string): Promise<void> {
  if (busy) return;
  const at = positions();
  const moves = lineMoves(line, next, at);
  const paths = lineSwapPaths(moves, at, AREA, NONE);
  if (!paths?.size) return;
  say(label);
  line = next;
  busy = true;
  await walk(paths, true);
  busy = false;
  restAll();
}

// ---------- destaque do caminho e leitura ----------

let lit: string[] = [];
function showPath(path: HexCoord[]): void {
  for (const k of lit) {
    const h = tiles.get(k)!.userData['hex'] as HexCoord;
    tiles.get(k)!.material = tileMats[(h.col * 7 + h.row * 3) % 3];
  }
  lit = path.map(hexKey);
  for (const k of lit) tiles.get(k)!.material = pathMat;
}

const speedOut = document.querySelector<HTMLElement>('#speed')!;
function readout(a: Agent, v: number): void {
  if (a.id === line[0] || opts.legacy) speedOut.textContent = `${v.toFixed(1)} m/s`;
}

// ---------- entrada ----------

const ray = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let hovered: THREE.Mesh | null = null;
let downAt = { x: 0, y: 0 };

function hexUnder(e: PointerEvent): HexCoord | null {
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(pointer, camera);
  const hit = ray.intersectObjects([...tiles.values()], false)[0];
  if (!hit) return null;
  return worldToHex(hit.point.x, hit.point.z, 1);
}

canvas.addEventListener('pointerdown', (e) => (downAt = { x: e.clientX, y: e.clientY }));
canvas.addEventListener('pointerup', (e) => {
  if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) return; // arrastou: é a câmera
  const h = hexUnder(e);
  if (h && AREA.has(h)) moveTo(h);
});
canvas.addEventListener('pointermove', (e) => {
  const h = hexUnder(e);
  const m = h ? tiles.get(hexKey(h)) ?? null : null;
  if (hovered && hovered !== m && !lit.includes(hexKey(hovered.userData['hex']))) {
    const hh = hovered.userData['hex'] as HexCoord;
    hovered.material = tileMats[(hh.col * 7 + hh.row * 3) % 3];
  }
  hovered = m;
  if (m && !lit.includes(hexKey(m.userData['hex']))) m.material = hoverMat;
});

// ---------- controles ----------

const opts = { guard: true, stances: true, rear: 'vary' as 'vary' | 'crouch' | 'look', legacy: false, rate: 1, follow: true };

interface Knob {
  key: keyof MotionTuning;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  hint: string;
}
const KNOBS: Knob[] = [
  { key: 'speed', label: 'Velocidade', min: 1, max: 5.5, step: 0.1, unit: 'm/s', hint: 'Cruzeiro do grupo.' },
  { key: 'cadence', label: 'Cadência', min: 0.8, max: 2.4, step: 0.05, unit: '×', hint: 'Acima de 1, passos mais curtos e rápidos.' },
  { key: 'accel', label: 'Arrancada', min: 0.05, max: 1.5, step: 0.05, unit: 's', hint: 'Do parado ao cruzeiro.' },
  { key: 'brake', label: 'Frenagem', min: 0.05, max: 1.5, step: 0.05, unit: 's', hint: 'Do cruzeiro ao parado.' },
  { key: 'corner', label: 'Curva', min: 0, max: 1, step: 0.05, hint: 'Quanto o canto vira arco.' },
  { key: 'cornerSpeed', label: 'Freio na curva', min: 0.2, max: 1, step: 0.05, unit: '×', hint: 'Velocidade na curva mais fechada.' },
  { key: 'stagger', label: 'Largada em fila', min: 0, max: 0.6, step: 0.02, unit: 's', hint: 'Atraso entre um e o próximo.' },
  { key: 'lean', label: 'Inclinação', min: 0, max: 0.4, step: 0.01, unit: 'rad', hint: 'Tronco ao acelerar e frear.' },
  { key: 'speedLean', label: 'Inclinação no embalo', min: 0, max: 0.25, step: 0.01, unit: 'rad', hint: 'Tronco em cruzeiro.' },
  { key: 'walkUntil', label: 'Só anda até', min: 0.3, max: 3, step: 0.1, unit: 'm/s', hint: 'Daí para cima mistura com correr.' },
  { key: 'runFrom', label: 'Só corre a partir de', min: 0.5, max: 4, step: 0.1, unit: 'm/s', hint: 'Fim da mistura.' },
  { key: 'passSide', label: 'Desvio na troca', min: 0, max: 0.7, step: 0.02, unit: 'hex', hint: 'Cada um passa por um lado.' },
  { key: 'passStagger', label: 'Largada na troca', min: 0, max: 0.5, step: 0.02, unit: 's', hint: 'Quem vai à frente sai antes.' },
  { key: 'turn', label: 'Giro da postura', min: 2, max: 16, step: 0.5, hint: 'Rapidez de virar ao parar.' },
];

const knobs = document.querySelector<HTMLElement>('#knobs')!;
function drawKnobs(): void {
  knobs.innerHTML = KNOBS.map(
    (k) => `<label class="knob">
      <span class="k-top"><span>${k.label}</span><output id="o-${k.key}"></output></span>
      <input type="range" id="k-${k.key}" min="${k.min}" max="${k.max}" step="${k.step}" value="${MOTION[k.key]}">
      <small>${k.hint}</small>
    </label>`,
  ).join('');
  for (const k of KNOBS) {
    const input = document.querySelector<HTMLInputElement>(`#k-${k.key}`)!;
    const out = document.querySelector<HTMLOutputElement>(`#o-${k.key}`)!;
    const show = () => (out.textContent = `${(+input.value).toFixed(2).replace(/\.?0+$/, '')}${k.unit ? ' ' + k.unit : ''}`);
    input.addEventListener('input', () => {
      MOTION[k.key] = +input.value;
      show();
      save();
    });
    show();
  }
}

function save(): void {
  try {
    localStorage.setItem('motion-lab', JSON.stringify(MOTION));
  } catch {
    /* sem armazenamento: tudo bem */
  }
}
try {
  const saved = JSON.parse(localStorage.getItem('motion-lab') ?? 'null') as Partial<MotionTuning> | null;
  if (saved) for (const k of Object.keys(DEFAULTS) as (keyof MotionTuning)[]) if (typeof saved[k] === 'number') MOTION[k] = saved[k]!;
} catch {
  /* nada salvo */
}
drawKnobs();

const on = (id: string, fn: () => void) => document.querySelector(`#${id}`)!.addEventListener('click', fn);
on('to-front', () => reline(toFront(line, line.at(-1)!), `${agents.get(line.at(-1)!)!.name} vai para a frente`));
on('to-back', () => reline(toBack(line, line[0]), `${agents.get(line[0])!.name} vai para o fim da fila`));
on('reset', () => {
  Object.assign(MOTION, DEFAULTS);
  save();
  drawKnobs();
});
on('copy', async () => {
  const text = `export const MOTION: MotionTuning = ${JSON.stringify(MOTION, null, 2).replace(/"(\w+)":/g, '$1:')};`;
  const box = document.querySelector<HTMLTextAreaElement>('#config')!;
  box.value = text;
  box.hidden = false;
  try {
    await navigator.clipboard.writeText(text);
    say('Ajuste copiado. Cole na conversa para eu levar ao jogo.');
  } catch {
    box.select();
    say('Selecionei o ajuste abaixo: copie e cole na conversa.');
  }
});
on('patrol', () => patrol());

const toggle = (id: string, fn: (v: boolean) => void) =>
  document.querySelector<HTMLInputElement>(`#${id}`)!.addEventListener('change', (e) => fn((e.target as HTMLInputElement).checked));
toggle('legacy', (v) => {
  opts.legacy = v;
  say(v ? 'Movimento antigo: corrida constante, quina em cada hexágono, sem postura.' : 'Movimento novo.');
  if (v) opts.stances = false;
  else opts.stances = (document.querySelector<HTMLInputElement>('#stances')!).checked;
  restAll();
});
toggle('stances', (v) => {
  opts.stances = v && !opts.legacy;
  restAll();
});
toggle('guard', (v) => {
  opts.guard = v;
  restAll();
});
toggle('slow', (v) => (opts.rate = v ? 0.3 : 1));
toggle('follow', (v) => (opts.follow = v));
document.querySelector<HTMLSelectElement>('#rear')!.addEventListener('change', (e) => {
  opts.rear = (e.target as HTMLSelectElement).value as typeof opts.rear;
  restAll();
});

/** Roteiro automático: anda, para, troca a fila, anda de novo — para olhar sem tocar. */
let patrolling = false;
async function patrol(): Promise<void> {
  if (patrolling) return;
  patrolling = true;
  const btn = document.querySelector<HTMLButtonElement>('#patrol')!;
  btn.disabled = true;
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms / opts.rate));
  const steps: (() => Promise<void>)[] = [
    () => moveTo({ col: 3, row: 3 }),
    () => reline(toFront(line, line.at(-1)!), 'O último vem para a frente'),
    () => moveTo({ col: 11, row: 2 }),
    () => reline(toBack(line, line[0]), 'O da frente vai para o fim'),
    () => moveTo({ col: 10, row: 8 }),
    () => reline(toFront(line, line.at(-1)!), 'O último vem para a frente'),
    () => moveTo({ col: 5, row: 7 }),
  ];
  for (const s of steps) {
    await s();
    await pause(1800);
  }
  btn.disabled = false;
  patrolling = false;
}

// ---------- laço ----------

const clock = new THREE.Clock();
function resize(): void {
  const r = canvas.parentElement!.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / Math.max(1, r.height);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas.parentElement!);
resize();

const mid = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, clock.getDelta()) * opts.rate;
  for (const a of agents.values()) {
    a.rig.update(dt);
    const turn = Math.atan2(Math.sin(a.yaw - a.root.rotation.y), Math.cos(a.yaw - a.root.rotation.y));
    a.root.rotation.y += turn * (1 - Math.exp(-dt * a.turnRate));
    // a guarda do agachado entra e sai junto com o agachar (como em `HexBoard.updateGuard`)
    if (a.guardMix !== a.guard) {
      a.guardMix = a.guard > a.guardMix ? Math.min(a.guard, a.guardMix + dt / 0.45) : Math.max(a.guard, a.guardMix - dt / 0.25);
      const t = a.guardMix;
      const k = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      for (const [key, angle] of Object.entries(GUARD_POSE) as [keyof typeof GUARD_POSE, number][]) {
        if (key === 'spine' && a.walking) continue;
        a.rig.pose[key] = angle * k;
      }
    }
  }
  if (opts.follow && agents.size) {
    mid.set(0, 0, 0);
    for (const a of agents.values()) mid.add(a.root.position);
    mid.divideScalar(agents.size);
    const k = 1 - Math.exp(-dt * 2.5);
    const shift = mid.clone().sub(controls.target).multiplyScalar(k);
    controls.target.add(shift);
    camera.position.add(shift);
  }
  controls.update();
  renderer.render(scene, camera);
});

loadAgents().catch((err) => say(`Não consegui carregar os modelos: ${err}`));

// para conferir pelo console (e pelos testes de captura)
(window as unknown as { lab: unknown }).lab = {
  agents,
  camera,
  controls,
  poses: () => poses,
  line: () => line,
  playing: () => [...agents.values()].map((a) => [a.id, ...(['idle', 'crouch', 'look', 'walk', 'run'] as const).filter((n) => a.rig.isPlaying(n))]),
};
