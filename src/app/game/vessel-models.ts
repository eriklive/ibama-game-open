/**
 * Embarcações montadas por código: o bote de alumínio (voadeira com motor de popa) e a draga de
 * garimpo (balsa sobre tambores, cabine de lona azul, calha e tubo de sucção). Só desenho: quem
 * boia é `water-view.ts`, quem bloqueia é `water.ts`.
 *
 * Os dois são montados em metros e escalados por `METER`. Origem na quilha (o fundo do casco),
 * proa para +Z, como os outros modelos do tabuleiro.
 */
import * as THREE from 'three';
import { METER } from './model-catalog';
import type { VesselKind } from './water';

const flat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, flatShading: true, ...extra });

function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

function cylinder(r: number, len: number, mat: THREE.Material, segments = 10): THREE.Mesh {
  return new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, segments), mat);
}

/** Cano entre dois pontos. */
function pipe(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const mesh = cylinder(r, a.distanceTo(b), mat, 8);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return mesh;
}

/**
 * Casco aberto, "costurado" de seções transversais (da popa à proa). Cada seção: `z`, meia
 * largura no fundo e na borda, altura do fundo e da borda. Lados e fundo, sem tampa (o material
 * de dois lados mostra o lado de dentro).
 */
function loftHull(stations: [z: number, bottomHalf: number, topHalf: number, bottomY: number, topY: number][]): THREE.BufferGeometry {
  const pos: number[] = [];
  // a, b, c, d em volta da face; a face olha para quem vê a volta no sentido horário (para fora)
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...c, ...b, ...a, ...d, ...c);
  for (let i = 0; i < stations.length - 1; i++) {
    const [z0, b0, t0, y0, h0] = stations[i];
    const [z1, b1, t1, y1, h1] = stations[i + 1];
    // bombordo (+X), boreste (−X) e fundo
    quad([b0, y0, z0], [b1, y1, z1], [t1, h1, z1], [t0, h0, z0]);
    quad([-t0, h0, z0], [-t1, h1, z1], [-b1, y1, z1], [-b0, y0, z0]);
    quad([-b0, y0, z0], [-b1, y1, z1], [b1, y1, z1], [b0, y0, z0]);
  }
  // espelho de popa
  const [z, b, t, y, h] = stations[0];
  quad([-t, h, z], [-b, y, z], [b, y, z], [t, h, z]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Voadeira de alumínio de 4 m, faixa verde, dois bancos e motor de popa. */
export function buildBoat(): THREE.Group {
  const g = new THREE.Group();
  const aluminum = flat(0xa9b4ba, { metalness: 0.35, roughness: 0.5, side: THREE.DoubleSide });
  const stripe = flat(0x2f6b45);
  const wood = flat(0x8a6038);
  const motor = flat(0x2b2f33, { roughness: 0.4 });
  const cowl = flat(0xd9d4c4, { roughness: 0.45 });

  // popa em −2 m, proa em +2 m; a proa sobe e afina
  const stations: [number, number, number, number, number][] = [
    [-2.0, 0.55, 0.72, 0.0, 0.55],
    [-1.0, 0.56, 0.74, 0.0, 0.55],
    [0.4, 0.52, 0.72, 0.0, 0.57],
    [1.2, 0.38, 0.62, 0.06, 0.62],
    [1.75, 0.16, 0.38, 0.2, 0.7],
    [2.0, 0.02, 0.1, 0.38, 0.74],
  ];
  const hull = new THREE.Mesh(loftHull(stations), aluminum);
  g.add(hull);
  // faixa na borda: o mesmo casco, fininho, um pouco por fora
  const band = new THREE.Mesh(
    loftHull(stations.map(([z, , t, , h]) => [z, t * 1.01, t * 1.02, h - 0.14, h - 0.04])),
    stripe,
  );
  g.add(band);
  // piso e bancos
  g.add(box(1.0, 0.03, 3.0, wood, 0, 0.08, -0.4));
  g.add(box(1.36, 0.06, 0.32, wood, 0, 0.36, -1.45));
  g.add(box(1.4, 0.06, 0.32, wood, 0, 0.36, 0.1));
  g.add(box(1.0, 0.06, 0.26, wood, 0, 0.42, 1.2));
  // motor de popa: carenagem, rabeta e hélice
  const engine = new THREE.Group();
  engine.add(box(0.36, 0.42, 0.5, cowl, 0, 0.55, -0.1));
  engine.add(box(0.3, 0.08, 0.44, motor, 0, 0.5, -0.1));
  engine.add(box(0.1, 0.75, 0.14, motor, 0, -0.2, -0.16));
  const prop = box(0.36, 0.05, 0.06, motor, 0, -0.18, -0.26);
  engine.add(prop);
  engine.add(box(0.05, 0.05, 0.75, motor, 0, 0.6, 0.35)); // cana do leme
  engine.position.set(0, 0, -2.05);
  g.add(engine);
  // galão vermelho no fundo
  g.add(box(0.26, 0.32, 0.18, flat(0xb8322a), 0.32, 0.1, -1.0));

  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
  });
  g.scale.setScalar(METER);
  return g;
}

/**
 * Draga de garimpo de 6 m × 4,5 m: plataforma de madeira sobre tambores, casinha de lona azul
 * com o motor, calha inclinada na popa (onde o cascalho escorre) e lança com o tubo de sucção na
 * proa, apontando para a água.
 */
export function buildDredge(): THREE.Group {
  const g = new THREE.Group();
  const drum = flat(0xb5462c, { roughness: 0.6, metalness: 0.2 });
  const drumRust = flat(0x7d3a22, { roughness: 0.8 });
  const deck = flat(0x9a7448);
  const beam = flat(0x6b4c2c);
  const tarp = flat(0x2e6fb7, { side: THREE.DoubleSide, roughness: 0.65 });
  const post = flat(0x5a4a36);
  const steel = flat(0x4a5054, { metalness: 0.4, roughness: 0.5 });
  const hose = flat(0x1e1f21, { roughness: 0.9 });
  const sluice = flat(0x7a8a5a, { side: THREE.DoubleSide });
  const carpet = flat(0x4f6b3a);

  const L = 6;
  const W = 4.5;
  const deckY = 0.8;
  // flutuadores: duas fileiras de tambores deitados ao longo do casco
  for (const x of [-1.6, 1.6]) {
    for (let i = 0; i < 6; i++) {
      const d = cylinder(0.42, 0.88, i % 3 === 1 ? drumRust : drum, 10);
      d.rotation.x = Math.PI / 2;
      d.position.set(x, 0.42, -L / 2 + 0.5 + i * 1.0);
      g.add(d);
    }
  }
  // longarinas e o assoalho de tábuas
  for (const x of [-1.6, 0, 1.6]) g.add(box(0.18, 0.12, L, beam, x, deckY - 0.12, 0));
  const planks = 14;
  for (let i = 0; i < planks; i++) {
    const z = -L / 2 + (i + 0.5) * (L / planks);
    const p = box(W, 0.06, L / planks - 0.04, deck, 0, deckY, z);
    p.position.y += ((i * 7) % 3) * 0.006;
    g.add(p);
  }

  // casinha: quatro esteios, lona azul em duas águas, motor dentro
  const hx = 1.25;
  const hz0 = -0.9;
  const hz1 = 1.3;
  const top = deckY + 1.9;
  for (const x of [-hx, hx]) for (const z of [hz0, hz1]) g.add(box(0.1, top - deckY, 0.1, post, x, deckY, z));
  const ridge = top + 0.55;
  const roofLen = hz1 - hz0 + 0.5;
  const slope = Math.hypot(hx + 0.25, ridge - top);
  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(slope, roofLen), tarp);
    panel.rotation.order = 'ZXY';
    panel.rotation.x = -Math.PI / 2;
    panel.rotation.z = side * Math.atan2(ridge - top, hx + 0.25);
    panel.position.set((side * (hx + 0.25)) / 2, (top + ridge) / 2, (hz0 + hz1) / 2);
    g.add(panel);
  }
  // lona caída num dos lados (parede)
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(hz1 - hz0, 1.2), tarp);
  wall.rotation.y = Math.PI / 2;
  wall.position.set(-hx - 0.02, top - 0.6, (hz0 + hz1) / 2);
  g.add(wall);
  // motor e bomba
  g.add(box(1.0, 0.7, 0.8, steel, 0.2, deckY, 0.2));
  g.add(box(0.5, 0.35, 0.5, flat(0xc9a227), 0.2, deckY + 0.7, 0.2));
  g.add(pipe(new THREE.Vector3(0.45, deckY + 1.05, 0.2), new THREE.Vector3(0.45, top + 0.7, 0.2), 0.07, steel)); // escapamento

  // calha na popa: rampa inclinada com carpete, apoiada em cavaletes
  const ramp = new THREE.Group();
  const rampLen = 2.4;
  ramp.add(box(1.1, 0.04, rampLen, sluice, 0, 0, 0));
  ramp.add(box(0.95, 0.03, rampLen - 0.1, carpet, 0, 0.04, 0));
  ramp.add(box(0.05, 0.25, rampLen, sluice, -0.55, 0, 0));
  ramp.add(box(0.05, 0.25, rampLen, sluice, 0.55, 0, 0));
  ramp.rotation.x = -0.32;
  ramp.position.set(-0.6, deckY + 0.9, -L / 2 + 0.2);
  g.add(ramp);
  g.add(box(0.08, 1.1, 0.08, post, -1.1, deckY, -L / 2 + 1.2));
  g.add(box(0.08, 1.1, 0.08, post, -0.1, deckY, -L / 2 + 1.2));
  // mangueira da bomba até o alto da calha
  g.add(pipe(new THREE.Vector3(-0.2, deckY + 0.5, -0.2), new THREE.Vector3(-0.6, deckY + 1.35, -L / 2 + 1.3), 0.09, hose));

  // lança na proa: cavalete em "A", cabo e o tubo de sucção descendo para a água
  const tipZ = L / 2 + 1.0;
  const aTop = new THREE.Vector3(0.6, deckY + 2.2, L / 2 - 0.6);
  g.add(pipe(new THREE.Vector3(0.1, deckY, L / 2 - 0.9), aTop, 0.06, steel));
  g.add(pipe(new THREE.Vector3(1.1, deckY, L / 2 - 0.9), aTop, 0.06, steel));
  const tubeTop = new THREE.Vector3(0.6, deckY + 0.3, L / 2 - 0.4);
  const tubeEnd = new THREE.Vector3(0.6, -0.9, tipZ);
  g.add(pipe(tubeTop, tubeEnd, 0.14, hose));
  g.add(pipe(aTop, tubeEnd.clone().lerp(tubeTop, 0.5), 0.015, steel)); // cabo
  g.add(pipe(tubeTop, new THREE.Vector3(0.2, deckY + 0.5, 0.2), 0.11, hose)); // até a bomba

  // tambores de diesel e um balde
  for (const [x, z] of [[1.7, -1.6], [1.75, -2.3]] as const) {
    const d = cylinder(0.28, 0.85, drum, 10);
    d.position.set(x, deckY + 0.06 + 0.425, z);
    g.add(d);
  }
  const bucket = cylinder(0.16, 0.3, flat(0xd8d2c0), 8);
  bucket.position.set(-1.7, deckY + 0.21, 1.9);
  g.add(bucket);

  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
  });
  g.scale.setScalar(METER);
  return g;
}

export const buildVessel = (kind: VesselKind): THREE.Group => (kind === 'draga' ? buildDredge() : buildBoat());
