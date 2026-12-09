// Gera os objetos de cenário feitos por código em public/assets/props/ (GLB, em metros), para o
// construtor do Estúdio pôr no mapa. Hoje:
// - o tambor de óleo de 200 L (0,58 m × 0,88 m);
// - a "PC" do garimpo (fase 2, a `retroescavadeira` do jogo): escavadeira de esteiras amarela e
//   suja de barro, do modelo enviado pelo time, parada com o braço dobrado e a concha no chão. As
//   peças são juntadas por material (poucas malhas, poucas chamadas de desenho). Frente para +X.
// Uso: `node tools/assets/build-props.mjs`. O GLTFExporter quer um FileReader (não há no Node).
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const THREE = await import('three');
const { GLTFExporter } = await import(pathToFileURL(require.resolve('three/examples/jsm/exporters/GLTFExporter.js')).href);
const { mergeGeometries, mergeVertices } = await import(pathToFileURL(require.resolve('three/examples/jsm/utils/BufferGeometryUtils.js')).href);
const { RoundedBoxGeometry } = await import(pathToFileURL(require.resolve('three/examples/jsm/geometries/RoundedBoxGeometry.js')).href);
globalThis.FileReader = class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((b) => { this.result = b; this.onloadend?.(); this.onload?.(); }); }
  readAsDataURL(blob) { blob.arrayBuffer().then((b) => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(b).toString('base64'); this.onloadend?.(); this.onload?.(); }); }
};

/** Grava o grupo em `public/assets/props/<nome>.glb`. */
async function save(group, name) {
  const scene = new THREE.Scene().add(group);
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
  writeFileSync(fileURLToPath(new URL(`../../public/assets/props/${name}.glb`, import.meta.url)), Buffer.from(glb));
  console.log('ok', name, glb.byteLength);
}

// ---------- tambor ----------

function tambor() {
  const r = 0.29, h = 0.88;
  const blue = new THREE.MeshStandardMaterial({ color: 0x2f5d8a, roughness: 0.55, metalness: 0.35, name: 'pintura' });
  const rust = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.9, metalness: 0.2, name: 'ferrugem' });
  const lid = new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.4, metalness: 0.7, name: 'tampa' });
  const g = new THREE.Group();
  g.name = 'tambor';
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 28), blue);
  body.position.y = h / 2;
  g.add(body);
  for (const y of [0.02, h / 3, (2 * h) / 3, h - 0.02]) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(r + 0.004, 0.012, 6, 28).rotateX(Math.PI / 2), y < 0.1 ? rust : blue);
    hoop.position.y = y;
    g.add(hoop);
  }
  const top = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.01, r - 0.01, 0.01, 28), lid);
  top.position.y = h + 0.005;
  g.add(top);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.025, 10), lid);
  cap.position.set(0.15, h + 0.02, 0.05);
  g.add(cap);
  return g;
}

// ---------- retroescavadeira (PC de esteiras) ----------

/**
 * A "PC" do garimpo: escavadeira hidráulica de esteiras, amarela desbotada e suja de barro, com
 * a lâmina na frente, a cabine gradeada do lado +Z e o braço (lança, braço, concha) estacionado
 * dobrado na frente, com a concha no chão. A geometria segue o modelo "PC Retroescavadeira 3D"
 * (Three.js) enviado pelo time, na pose parada. Frente (lâmina e braço) para +X.
 *
 * Monta a mesma árvore de grupos do modelo original (esteiras, torre, cabine, lança…) e no fim
 * achata tudo numa malha por material. Os vidros (`vidro`) são malha própria: o tabuleiro os
 * esconde quando alguém entra na cabine (o interior é do jogo, `buildRetroCabin` em
 * prop-models.ts) e quando a cabine queima.
 */
function retroescavadeira() {
  // aleatório com semente: o barro sai igual a cada geração
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const std = (name, color, roughness = 0.55, metalness = 0.08, extra = {}) =>
    new THREE.MeshStandardMaterial({ name, color, roughness, metalness, ...extra });
  const MAT = {
    paint: std('pintura', 0xe6a817, 0.46, 0.12),
    paintDark: std('pintura-escura', 0xc78d10, 0.46, 0.12),
    paintLight: std('pintura-clara', 0xf2bc35, 0.46, 0.12),
    dark: std('chassi', 0x2e2a26, 0.85, 0.05),
    track: std('esteira', 0x35302b, 0.9, 0.05),
    steel: std('aco', 0x9aa0a3, 0.3, 0.85),
    chrome: std('cromo', 0xd7dde2, 0.15, 1.0),
    rubber: std('borracha', 0x1e1c1a, 0.95, 0),
    glass: std('vidro', 0x9fd4de, 0.08, 0, { transparent: true, opacity: 0.55 }),
    seat: std('banco', 0x3a332a, 0.9, 0),
    mud: std('barro', 0x6b4a2b, 0.95, 0),
    mudLight: std('barro-claro', 0x8a6238, 0.95, 0),
    dirtDark: std('terra', 0x7a5c38, 1, 0),
    lamp: std('farol', 0xfff2b0, 0.3, 0, { emissive: 0xffc93c, emissiveIntensity: 1.6 }),
    beacon: std('giroflex', 0xff8c1a, 0.4, 0, { emissive: 0xff6a00, emissiveIntensity: 1.2 }),
  };
  const mesh = (g, mat) => new THREE.Mesh(g, mat);
  const RB = (w, h, d, r, mat) => mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r || 0.06, Math.min(w, h, d) / 2.01)), mat);
  const BOX = (w, h, d, mat) => mesh(new THREE.BoxGeometry(w, h, d), mat);
  const CYL = (rt, rb, h, mat, seg = 20) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  const at = (o, x, y, z) => (o.position.set(x, y, z), o);
  const mudBlob = (parent, x, y, z, s, sy = 0.55) => {
    const b = mesh(new THREE.SphereGeometry(s, 10, 8), rand() > 0.5 ? MAT.mud : MAT.mudLight);
    b.position.set(x, y, z);
    b.scale.y = sy;
    parent.add(b);
  };

  const machine = new THREE.Group();

  // esteiras
  function makeTrack(side) {
    const g = new THREE.Group();
    g.add(at(RB(4.3, 0.78, 0.92, 0.16, MAT.track), 0, 0.55, 0));
    g.add(at(RB(3.7, 0.5, 0.98, 0.1, MAT.dark), 0, 0.55, 0));
    const wheel = (r, len, mat) => mesh(new THREE.CylinderGeometry(r, r, len, 18).rotateX(Math.PI / 2), mat);
    for (let i = 0; i < 5; i++) {
      const wx = -1.55 + i * 0.78;
      g.add(at(wheel(0.3, 0.99, MAT.steel), wx, 0.42, 0));
      g.add(at(wheel(0.13, 1.02, MAT.dark), wx, 0.42, 0));
    }
    g.add(at(wheel(0.4, 0.99, MAT.dark), 1.95, 0.55, 0));
    g.add(at(wheel(0.4, 0.99, MAT.dark), -1.95, 0.55, 0));
    for (let i = 0; i < 12; i++) {
      const px = -1.87 + i * 0.34;
      g.add(at(BOX(0.34, 0.09, 1.06, MAT.dark), px, 0.97, 0));
      g.add(at(BOX(0.34, 0.09, 1.06, MAT.dark), px, 0.13, 0));
    }
    for (let i = 0; i < 6; i++) mudBlob(g, -1.8 + i * 0.72, 0.16, (rand() - 0.5) * 0.7, 0.2 + rand() * 0.14, 0.5);
    mudBlob(g, 1.6, 0.55, side * 0.5, 0.26, 0.6);
    mudBlob(g, -1.2, 0.8, side * 0.48, 0.2, 0.5);
    g.position.z = side * 1.18;
    return g;
  }
  machine.add(makeTrack(1), makeTrack(-1));
  machine.add(at(RB(3.1, 0.5, 1.7, 0.08, MAT.dark), 0, 1.02, 0));
  machine.add(at(CYL(0.85, 0.95, 0.34, MAT.steel, 24), 0, 1.32, 0));

  // lâmina da frente
  const bladeGroup = at(new THREE.Group(), 2.45, 0, 0);
  machine.add(bladeGroup);
  for (const z of [0.85, -0.85]) {
    const arm = at(BOX(0.7, 0.16, 0.16, MAT.paintDark), -0.3, 0.85, z);
    arm.rotation.z = 0.5;
    bladeGroup.add(arm);
  }
  const blade = at(RB(0.18, 1.05, 2.9, 0.06, MAT.paint), 0.18, 0.62, 0);
  blade.rotation.z = -0.18;
  bladeGroup.add(blade, at(BOX(0.1, 0.16, 2.9, MAT.steel), 0.26, 0.13, 0));
  mudBlob(bladeGroup, 0.3, 0.25, 0.9, 0.22, 0.5);
  mudBlob(bladeGroup, 0.3, 0.2, -0.7, 0.18, 0.5);

  // torre: plataforma, contrapeso (atrás), capô do motor (atrás, lado −Z), tanque
  const turret = at(new THREE.Group(), 0, 1.48, 0);
  machine.add(turret);
  turret.add(at(RB(3.9, 0.32, 2.9, 0.1, MAT.paintDark), 0, 0.16, 0));
  turret.add(at(RB(3.5, 0.1, 2.5, 0.05, MAT.dark), 0, 0.36, 0));
  turret.add(at(RB(0.85, 1.5, 2.5, 0.22, MAT.paint), -1.85, 1.05, 0));
  turret.add(at(BOX(0.06, 0.3, 2.2, MAT.dark), -2.29, 0.75, 0));
  turret.add(at(RB(1.9, 1.05, 1.25, 0.1, MAT.paint), -0.95, 0.95, -0.72));
  for (let i = 0; i < 4; i++) turret.add(at(BOX(1.3, 0.07, 0.06, MAT.dark), -0.95, 0.68 + i * 0.2, -1.36));
  turret.add(at(CYL(0.07, 0.07, 0.65, MAT.dark, 10), -1.55, 1.75, -1.05));
  turret.add(at(CYL(0.09, 0.07, 0.14, MAT.dark, 10), -1.55, 2.1, -1.05));
  turret.add(at(RB(1.1, 0.8, 0.9, 0.08, MAT.paintDark), 0.15, 0.82, -0.85));

  // cabine (frente, lado +Z): base, colunas, teto, vidros, fundo cego (−Z) e grade na frente.
  // O banco e os comandos ficam no interior do jogo (`buildRetroCabin`).
  const cabin = at(new THREE.Group(), 0.85, 0.4, 0.78);
  turret.add(cabin);
  cabin.add(at(RB(1.55, 0.18, 1.45, 0.05, MAT.dark), 0, 0.05, 0));
  for (const [x, z] of [[0.72, 0.66], [0.72, -0.66], [-0.72, 0.66], [-0.72, -0.66]]) cabin.add(at(BOX(0.09, 1.85, 0.09, MAT.paintDark), x, 1.85 / 2 + 0.12, z));
  cabin.add(at(RB(1.62, 0.14, 1.5, 0.06, MAT.paint), 0, 2.05, 0));
  cabin.add(at(BOX(0.04, 1.55, 1.2, MAT.glass), 0.7, 1.08, 0));
  cabin.add(at(BOX(1.3, 1.55, 0.04, MAT.glass), 0, 1.08, 0.67));
  cabin.add(at(BOX(0.04, 1.55, 1.2, MAT.glass), -0.7, 1.08, 0));
  cabin.add(at(BOX(1.3, 1.8, 0.05, MAT.paint), 0, 1.02, -0.68));
  for (let i = 0; i < 4; i++) cabin.add(at(BOX(0.05, 1.6, 0.05, MAT.dark), 0.76, 1.08, -0.48 + i * 0.32));
  cabin.add(at(BOX(0.05, 0.06, 1.25, MAT.dark), 0.76, 1.5, 0));
  cabin.add(at(BOX(0.05, 0.06, 1.25, MAT.dark), 0.76, 0.68, 0));
  cabin.add(at(mesh(new THREE.SphereGeometry(0.07, 10, 8), MAT.lamp), 0.6, 2.16, 0.45));
  cabin.add(at(mesh(new THREE.SphereGeometry(0.07, 10, 8), MAT.lamp), 0.6, 2.16, -0.45));
  cabin.add(at(BOX(0.5, 0.07, 0.4, MAT.steel), 0.4, -0.12, 0.95));
  const rail = at(CYL(0.03, 0.03, 1.1, MAT.steel, 8), 0.78, 1.55, 0);
  rail.rotation.x = Math.PI / 2;
  cabin.add(rail);
  cabin.add(at(CYL(0.07, 0.09, 0.14, MAT.beacon, 12), -0.6, 2.2, 0.5));
  mudBlob(cabin, 0.3, 0.02, 0.6, 0.2, 0.45);
  mudBlob(turret, -1.2, 0.36, 1.2, 0.24, 0.5);
  mudBlob(turret, 0.8, 0.36, -1.25, 0.2, 0.5);

  // braço: lança -> braço -> concha
  const boomPivot = at(new THREE.Group(), 1.55, 1.15, 0);
  turret.add(boomPivot);
  boomPivot.add(at(RB(0.7, 0.9, 0.62, 0.1, MAT.paintDark), -0.1, -0.25, 0));
  const boomGroup = new THREE.Group();
  boomPivot.add(boomGroup);
  const boom1 = at(RB(3.1, 0.62, 0.5, 0.1, MAT.paint), 1.45, 0.28, 0);
  boom1.rotation.z = 0.1;
  const boom2 = at(RB(1.5, 0.5, 0.44, 0.09, MAT.paintLight), 2.6, 0.62, 0);
  boom2.rotation.z = 0.28;
  const boomPin = CYL(0.13, 0.13, 0.66, MAT.steel, 14);
  boomPin.rotation.x = Math.PI / 2;
  boomGroup.add(boom1, boom2, boomPin);
  const stickGroup = at(new THREE.Group(), 3.15, 0.95, 0);
  boomGroup.add(stickGroup);
  const stick = at(RB(2.5, 0.42, 0.36, 0.09, MAT.paint), 1.15, -0.18, 0);
  stick.rotation.z = -0.12;
  const stickPin = CYL(0.11, 0.11, 0.56, MAT.steel, 14);
  stickPin.rotation.x = Math.PI / 2;
  stickGroup.add(stick, stickPin);
  const bucketGroup = at(new THREE.Group(), 2.3, -0.42, 0);
  stickGroup.add(bucketGroup);
  const bucketPin = CYL(0.09, 0.09, 0.5, MAT.steel, 12);
  bucketPin.rotation.x = Math.PI / 2;
  bucketGroup.add(bucketPin);
  const shape = new THREE.Shape();
  shape.moveTo(-0.55, 0.55);
  for (const [x, y] of [[0.35, 0.62], [0.72, 0.05], [0.55, -0.42], [-0.15, -0.5], [-0.55, -0.1], [-0.55, 0.55]]) shape.lineTo(x, y);
  const shell = mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.78, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1 }), MAT.dark);
  shell.position.z = -0.39;
  bucketGroup.add(shell, at(RB(0.28, 0.5, 0.8, 0.06, MAT.paintDark), -0.5, 0.55, 0));
  for (let i = 0; i < 4; i++) {
    const tooth = at(BOX(0.34, 0.1, 0.13, MAT.steel), 0.68, -0.5, -0.3 + i * 0.2);
    tooth.rotation.z = -0.35;
    bucketGroup.add(tooth);
  }
  const load = at(mesh(new THREE.SphereGeometry(0.42, 10, 8), MAT.dirtDark), 0.05, 0.28, 0);
  load.scale.set(1.1, 0.55, 0.85);
  bucketGroup.add(load);
  mudBlob(bucketGroup, 0.2, -0.3, 0.3, 0.17, 0.5);

  // cilindros hidráulicos e mangueiras
  function hydraulic(parent, x, y, z, len, angZ) {
    const g = at(new THREE.Group(), x, y, z);
    g.rotation.z = angZ;
    const barrel = at(CYL(0.11, 0.12, len * 0.58, MAT.paintDark, 14), len * 0.29, 0, 0);
    barrel.rotation.z = Math.PI / 2;
    const rod = at(CYL(0.06, 0.06, len * 0.55, MAT.chrome, 12), len * 0.72, 0, 0);
    rod.rotation.z = Math.PI / 2;
    g.add(barrel, rod);
    parent.add(g);
  }
  hydraulic(turret, 1.0, 0.62, 0.33, 1.7, 0.62);
  hydraulic(turret, 1.0, 0.62, -0.33, 1.7, 0.62);
  hydraulic(boomGroup, 0.7, 0.78, 0, 1.9, -0.12);
  hydraulic(stickGroup, 0.35, 0.3, 0, 1.4, -0.2);
  const tube = (pts, r, seg) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 8), MAT.rubber);
  boomGroup.add(tube([[0.2, 0.35, 0.28], [1.4, 0.75, 0.3], [2.6, 1.05, 0.26], [3.2, 1.0, 0.2]], 0.045, 20));
  boomGroup.add(tube([[0.2, 0.35, -0.28], [1.4, 0.7, -0.3], [2.6, 1.0, -0.26]], 0.04, 16));

  // pose parada: torre reta, lança erguida, braço dobrado para baixo, concha apoiada no chão
  const D2R = Math.PI / 180;
  boomGroup.rotation.z = POSE.boom * D2R;
  stickGroup.rotation.z = POSE.stick * D2R;
  bucketGroup.rotation.z = POSE.bucket * D2R;
  return flatten(machine, 'retroescavadeira');
}

/** Pose da máquina parada (graus, como nos controles do modelo original: a pose "descanso", com a torre reta). */
const POSE = { boom: -8, stick: -88, bucket: -95 };

/** Junta as malhas da árvore numa malha por material (geometria já na posição final). */
function flatten(root, name) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(g);
  });
  const out = new THREE.Group();
  out.name = name;
  for (const [mat, geos] of buckets) {
    // de volta a indexada (os vértices repetidos das peças viram um só): arquivo bem menor
    const m = new THREE.Mesh(mergeVertices(mergeGeometries(geos, false), 1e-4), mat);
    m.name = `${name}-${mat.name}`;
    out.add(m);
  }
  const box = new THREE.Box3().setFromObject(out);
  console.log(name, 'caixa', box.min.toArray().map((v) => v.toFixed(2)), box.max.toArray().map((v) => v.toFixed(2)));
  return out;
}

await save(tambor(), 'tambor');
await save(retroescavadeira(), 'retroescavadeira');
