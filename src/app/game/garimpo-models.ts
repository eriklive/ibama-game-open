import * as THREE from 'three';
import { HEX_STEP } from './hex';
import { METER } from './model-catalog';
import { Parts, PropInfo, body, detachable } from './prop-models';

/**
 * Objetos do garimpo (fase 2), em metros: a barraca de lona, os tambores, a calha, a motobomba
 * e a retroescavadeira sob a folhagem. Cada um sai numa malha só (ver `Parts`).
 */

const C = {
  tarpBlue: 0x2f6fb8,
  tarpBlack: 0x33373a,
  wood: 0x8a6236,
  woodLight: 0xa98552,
  drumBlue: 0x2b5d9e,
  drumRed: 0xa83a2c,
  rim: 0x23364a,
  engine: 0xb3302a,
  steel: 0x7d868b,
  hose: 0x1f2224,
  mud: 0x7a4824,
  yellow: 0xf0b01e,
  yellowDark: 0xc98a12,
  track: 0x2a2d30,
  glass: 0x2b4650,
} as const;

const pick = (seed: number, n: number): number => {
  const x = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

const single = (p: Parts): THREE.Group => new THREE.Group().add(body(p));

/** Comprimento de um hexágono de barraca, em metros (uma coluna de `n` vira uma barraca só). */
const TENT_STEP = HEX_STEP / METER;

/** Barraca de lona sobre armação de pau, ao longo da coluna; ocupa `n` hexágonos, o primeiro no centro. */
export function buildTent(seed: number, n = 1): THREE.Group {
  const p = new Parts();
  const len = n * TENT_STEP - 0.12;
  const mid = ((n - 1) / 2) * TENT_STEP;
  const color = pick(seed, 1) < 0.55 ? C.tarpBlue : C.tarpBlack;
  const half = 0.72;
  const eave = 1.0;
  const top = 1.75;
  const slope = Math.atan2(top - eave, half);
  const side = Math.hypot(top - eave, half) + 0.12;
  for (const s of [-1, 1]) {
    // água do telhado e a lona caída do lado
    p.box(side, 0.03, len, color, (s * half) / 2, (top + eave) / 2, mid, [0, 0, -s * slope], { outline: true });
    p.box(0.03, eave - 0.1, len, color, s * (half - 0.04), (eave - 0.1) / 2 + 0.05, mid, undefined, { outline: true });
  }
  const posts = Math.max(2, n + 1);
  for (let i = 0; i < posts; i++) {
    const z = mid - len / 2 + 0.05 + (i * (len - 0.1)) / (posts - 1);
    for (const x of [-half + 0.1, half - 0.1]) p.cyl(0.035, 0.045, eave + 0.05, C.wood, x, (eave + 0.05) / 2, z, undefined, 6);
    p.cyl(0.035, 0.045, top, C.wood, 0, top / 2, z, undefined, 6);
  }
  p.cyl(0.03, 0.03, len + 0.2, C.wood, 0, top - 0.04, mid, [Math.PI / 2, 0, 0], 6);
  // o que se guarda ali: caixote e um colchão
  p.box(0.5, 0.35, 0.4, C.woodLight, -0.3, 0.18, mid - len / 2 + 0.3);
  p.box(0.55, 0.14, Math.min(1.7, len - 0.3), 0x8f8a78, 0.3, 0.12, mid);
  return single(p);
}

/** Tambores de diesel, às vezes um tombado. */
export function buildDrums(seed: number): THREE.Group {
  const p = new Parts();
  const spots: [number, number][] = [[-0.3, -0.12], [0.28, -0.22], [0.05, 0.33]];
  spots.forEach(([x, z], i) => {
    const color = pick(seed, i) < 0.6 ? C.drumBlue : C.drumRed;
    p.add(new THREE.CylinderGeometry(0.27 * METER, 0.27 * METER, 0.82 * METER, 14), color, x, 0.41, z, undefined, { outline: true });
    for (const y of [0.27, 0.55]) p.cyl(0.28, 0.28, 0.03, C.rim, x, y, z, undefined, 14);
    p.cyl(0.24, 0.24, 0.02, C.rim, x, 0.825, z, undefined, 14);
  });
  return single(p);
}

/** Calha de lavagem: um cocho de tábuas inclinado, com o tapete no fundo, sobre cavaletes. */
export function buildSluice(): THREE.Group {
  const p = new Parts();
  const tilt = 0.14;
  p.box(1.5, 0.04, 0.6, C.woodLight, 0, 0.72, 0, [0, 0, tilt], { outline: true });
  p.box(1.45, 0.02, 0.5, 0x4a5a3c, 0, 0.75, 0, [0, 0, tilt]);
  for (const z of [-0.3, 0.3]) p.box(1.5, 0.22, 0.03, C.wood, 0, 0.8, z, [0, 0, tilt], { outline: true });
  for (let i = -3; i <= 3; i++) p.box(0.03, 0.05, 0.54, C.wood, i * 0.2, 0.77 + i * 0.2 * tilt, 0);
  for (const x of [-0.6, 0.6]) for (const z of [-0.24, 0.24]) {
    const h = 0.7 + x * tilt;
    p.box(0.06, h, 0.06, C.wood, x, h / 2, z);
  }
  return single(p);
}

/** Motobomba sobre um estrado, com a mangueira preta enrolada. */
export function buildPump(seed: number): THREE.Group {
  const p = new Parts();
  p.box(1.1, 0.1, 0.7, C.wood, 0, 0.05, 0);
  p.box(0.55, 0.45, 0.42, C.engine, -0.15, 0.35, 0, undefined, { outline: true });
  p.box(0.3, 0.14, 0.3, C.hose, -0.15, 0.63, 0);
  p.cyl(0.17, 0.17, 0.26, C.steel, 0.28, 0.32, 0, [0, 0, Math.PI / 2], 12);
  p.cyl(0.03, 0.03, 0.3, C.steel, -0.35, 0.72, 0.12, undefined, 6);
  for (let i = 0; i < 3; i++) p.ring(0.3 - i * 0.02, 0.045, C.hose, 0.42, 0.08 + i * 0.08, 0.42, [Math.PI / 2, 0, 0]);
  p.cyl(0.05, 0.05, 0.6, C.hose, 0.5, 0.3, 0.1, [Math.PI / 2, 0, 0], 8);
  const g = single(p);
  g.rotation.y = Math.floor(pick(seed, 4) * 6) * (Math.PI / 3);
  return g;
}

/**
 * Retroescavadeira (a "PC") camuflada: o corpo é a máquina inteira; a peça destacável, o monte
 * de folhagem que a cobre. Cabe nos sete hexágonos do meio de uma clareira. A folhagem
 * cobre tudo: quem entrega a máquina são os rastros e a percepção.
 */
export function buildMachine(seed: number): THREE.Group {
  const p = new Parts();
  const o = { outline: true };
  // esteiras: sapata, rodas nas pontas e as garras por cima
  for (const z of [-0.85, 0.85]) {
    p.box(2.6, 0.62, 0.5, C.track, -0.1, 0.36, z, undefined, o);
    for (const x of [-1.4, 1.2]) p.add(new THREE.CylinderGeometry(0.31 * METER, 0.31 * METER, 0.5 * METER, 12), C.track, x, 0.36, z, [Math.PI / 2, 0, 0], o);
    for (let i = 0; i < 9; i++) p.box(0.07, 0.05, 0.54, C.mud, -1.3 + i * 0.3, 0.69, z);
    p.box(2.2, 0.16, 0.04, C.mud, -0.1, 0.36, z + Math.sign(z) * 0.26);
  }
  p.cyl(0.6, 0.65, 0.22, C.track, -0.1, 0.78, 0, undefined, 14);
  // casa de máquinas, contrapeso e cabine
  p.box(2.1, 0.75, 1.9, C.yellow, -0.35, 1.26, 0, undefined, o);
  p.box(0.5, 0.95, 1.95, C.yellowDark, -1.45, 1.3, 0, undefined, o);
  p.box(0.7, 0.08, 1.2, C.track, -0.7, 1.68, -0.1);
  p.cyl(0.06, 0.06, 0.4, C.track, -0.95, 1.85, -0.5, undefined, 8);
  p.box(1.0, 1.15, 0.8, C.yellow, 0.25, 2.0, 0.52, undefined, o);
  p.box(0.8, 0.65, 0.84, C.glass, 0.25, 2.15, 0.52);
  p.box(0.04, 0.75, 0.62, C.glass, 0.76, 2.1, 0.52);
  // lança dobrada: sobe, desce, e a concha apoiada no chão
  p.box(1.9, 0.34, 0.32, C.yellow, 1.15, 2.05, -0.35, [0, 0, 0.62], o);
  p.box(1.55, 0.28, 0.28, C.yellow, 1.75, 1.95, -0.35, [0, 0, -1.25], o);
  p.cyl(0.06, 0.06, 1.1, C.steel, 1.0, 2.5, -0.35, [0, 0, -0.95], 8);
  p.box(0.6, 0.5, 0.75, C.track, 1.75, 0.95, -0.35, [0, 0, -0.35], o);
  for (let i = 0; i < 4; i++) p.box(0.22, 0.06, 0.07, C.steel, 1.62, 0.66, -0.62 + i * 0.18, [0, 0, 0.6]);

  // a folhagem: galhos em moitas e folhas de palmeira jogadas por cima
  const f = new Parts();
  const greens = [0x4a7a3a, 0x3d6b35, 0x5c8a42, 0x7d7a3e, 0x35602f];
  const clump = (x: number, y: number, z: number, r: number, i: number) => {
    const geo = new THREE.SphereGeometry(r * METER, 7, 5);
    geo.scale(1, 0.72, 1);
    f.add(geo, greens[i % greens.length], x, y, z, [0, pick(seed, i) * 3, 0]);
  };
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2;
    clump(Math.cos(a) * 1.6, 0.6, Math.sin(a) * 1.1, 0.74 + pick(seed, i) * 0.16, i);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    clump(Math.cos(a) * 1.3, 1.45, Math.sin(a) * 0.8, 0.82 + pick(seed, i + 20) * 0.14, i + 2);
  }
  for (const [i, [x, y, z]] of ([[-0.75, 2.0, 0.1], [0.25, 2.25, 0.45], [1.05, 2.25, -0.3], [0.2, 2.2, -0.45], [1.75, 1.6, -0.3], [1.75, 2.45, -0.35], [-1.35, 1.5, -0.7], [-1.35, 1.5, 0.7]] as const).entries()) clump(x, y, z, 0.88, i + 1);
  for (let i = 0; i < 22; i++) {
    const a = i * 2.4;
    const d = 0.35 + (i / 22) * 1.35;
    const leaf = new THREE.ConeGeometry(0.13 * METER, 1.15 * METER, 4);
    leaf.scale(1, 1, 0.25);
    f.add(leaf, i % 4 === 0 ? 0xa3924c : greens[i % 5], Math.cos(a) * d, 2.95 - d * 0.95, Math.sin(a) * d * 0.8, [Math.sin(a) * 1.25, 0, -Math.cos(a) * 1.25]);
  }
  const foliage = detachable(f, 0.05, 0.05);
  // no tabuleiro, o contorno do alvo sai da folhagem enquanto ela está lá
  delete foliage.item.userData['noOutline'];

  const g = single(p).add(foliage.item);
  const m = METER;
  g.userData['prop'] = {
    facing: new THREE.Vector3(0, 0, 1),
    pitch: THREE.MathUtils.degToRad(38),
    focus: new THREE.Box3(new THREE.Vector3(-2.1 * m, 0, -1.4 * m), new THREE.Vector3(2.2 * m, 2.9 * m, 1.4 * m)),
    ...foliage,
  } satisfies PropInfo;
  return g;
}

/** Marca de esteira num hexágono: as garras das duas esteiras, na direção `(dx, dz)` (matrizes de uma caixa 1×1×1). */
export function trackMarks(dx: number, dz: number): THREE.Matrix4[] {
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-dz, dx));
  const out: THREE.Matrix4[] = [];
  for (const side of [-0.5, 0.5]) {
    for (const along of [-0.6, -0.3, 0, 0.3, 0.6]) {
      const at = new THREE.Vector3(along, 0.012, side).applyQuaternion(turn);
      // fora do hexágono a peça ficaria no ar quando ele flutua
      if (Math.hypot(at.x, at.z) > 0.82) continue;
      out.push(new THREE.Matrix4().compose(at, turn, new THREE.Vector3(0.13, 0.02, 0.42)));
    }
  }
  return out;
}
