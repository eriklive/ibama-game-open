// Gera os objetos de cenário feitos por código em public/assets/props/ (GLB, em metros), para o
// construtor do Estúdio pôr no mapa. Hoje:
// - o tambor de óleo de 200 L (0,58 m × 0,88 m);
// - a retroescavadeira do garimpo (fase 2), amarela e suja de barro, na posição de transporte:
//   pá carregadeira baixa na frente, braço da retro dobrado atrás, sapatas recolhidas. Cerca de
//   5,6 m × 2,3 m × 3,6 m. As peças são juntadas por material (poucas malhas, poucas chamadas de
//   desenho). A frente (pá carregadeira) olha para +X.
// Uso: `node tools/assets/build-props.mjs`. O GLTFExporter quer um FileReader (não há no Node).
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const THREE = await import('three');
const { GLTFExporter } = await import(pathToFileURL(require.resolve('three/examples/jsm/exporters/GLTFExporter.js')).href);
const { mergeGeometries } = await import(pathToFileURL(require.resolve('three/examples/jsm/utils/BufferGeometryUtils.js')).href);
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

// ---------- retroescavadeira ----------

/**
 * Junta as peças por material: cada `add` coloca uma geometria já posicionada no balde do
 * material; `group()` devolve uma malha por material.
 */
class Kit {
  constructor() {
    this.buckets = new Map();
  }
  add(mat, geo) {
    if (!this.buckets.has(mat)) this.buckets.set(mat, []);
    // caixas, cilindros e toros: todos indexados, com posição, normal e uv (juntam sem conversão)
    this.buckets.get(mat).push(geo);
    return this;
  }
  /** Caixa `w × h × d` (x, y, z) centrada em `(x, y, z)`, girada `rz` em torno de Z e `ry` em torno de Y. */
  box(mat, w, h, d, x, y, z, rz = 0, ry = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rz) g.rotateZ(rz);
    if (ry) g.rotateY(ry);
    return this.add(mat, g.translate(x, y, z));
  }
  /** Viga de seção `w × d` ligando dois pontos do plano XY (na profundidade `z`). */
  beam(mat, [x1, y1], [x2, y2], w, d, z) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    return this.box(mat, len, w, d, (x1 + x2) / 2, (y1 + y2) / 2, z, Math.atan2(y2 - y1, x2 - x1));
  }
  /** Cilindro de raio `r` entre dois pontos (vetores [x, y, z]). */
  rod(mat, a, b, r, seg = 10) {
    const pa = new THREE.Vector3(...a), pb = new THREE.Vector3(...b);
    const dir = pb.clone().sub(pa);
    const g = new THREE.CylinderGeometry(r, r, dir.length(), seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    return this.add(mat, g.translate(...pa.add(pb).multiplyScalar(0.5).toArray()));
  }
  /** Cilindro deitado no eixo Z (rodas, pinos), centrado em `(x, y, z)`. */
  axle(mat, r, w, x, y, z, seg = 20) {
    return this.add(mat, new THREE.CylinderGeometry(r, r, w, seg).rotateX(Math.PI / 2).translate(x, y, z));
  }
  /** Pneu: um toro grosso deitado no eixo Z. */
  tire(mat, r, tube, x, y, z) {
    const g = new THREE.TorusGeometry(r - tube, tube, 8, 22);
    return this.add(mat, g.scale(1, 1, 1.25).translate(x, y, z));
  }
  group(name) {
    const g = new THREE.Group();
    g.name = name;
    for (const [mat, geos] of this.buckets) {
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
      mesh.name = `${name}-${mat.name}`;
      g.add(mesh);
    }
    return g;
  }
}

function retroescavadeira() {
  const mat = (name, color, roughness, metalness = 0.1) => new THREE.MeshStandardMaterial({ name, color, roughness, metalness });
  const yellow = mat('pintura', 0xe0a526, 0.6, 0.25);
  const black = mat('borracha', 0x1d1e1f, 0.95);
  const dark = mat('chassi', 0x2d3033, 0.7, 0.4);
  const steel = mat('aco', 0x9aa1a6, 0.35, 0.8);
  const glass = mat('vidro', 0x31424b, 0.12, 0.6);
  const mud = mat('barro', 0x7a5a36, 1);
  const beacon = new THREE.MeshStandardMaterial({ name: 'giroflex', color: 0xff8a1c, emissive: 0x6a2c00, roughness: 0.4 });
  const k = new Kit();

  // rodas: traseiras grandes, dianteiras menores (bitola de 1,9 m, entre-eixos de 2,2 m)
  const REAR = -0.75, FRONT = 1.45, TRACK = 0.95;
  for (const s of [-1, 1]) {
    k.tire(black, 0.78, 0.24, REAR, 0.78, s * TRACK);
    k.axle(yellow, 0.42, 0.44, REAR, 0.78, s * TRACK);
    k.axle(dark, 0.12, 0.5, REAR, 0.78, s * TRACK, 10);
    k.tire(black, 0.55, 0.17, FRONT, 0.55, s * (TRACK - 0.02));
    k.axle(yellow, 0.3, 0.32, FRONT, 0.55, s * (TRACK - 0.02));
    k.axle(dark, 0.09, 0.36, FRONT, 0.55, s * (TRACK - 0.02), 10);
    // barro respingado na lateral dos para-lamas
    k.box(mud, 0.9, 0.08, 0.52, REAR - 0.1, 1.58, s * TRACK);
    // para-lamas
    k.box(yellow, 1.25, 0.06, 0.5, REAR, 1.62, s * TRACK);
    k.box(yellow, 0.06, 0.5, 0.5, REAR + 0.62, 1.38, s * TRACK, -0.25);
    k.box(yellow, 0.75, 0.05, 0.36, FRONT, 1.16, s * (TRACK - 0.02));
  }
  // eixos e chassi
  k.axle(dark, 0.1, 1.5, REAR, 0.78, 0, 8);
  k.axle(dark, 0.1, 1.5, FRONT, 0.55, 0, 8);
  k.box(dark, 3.4, 0.45, 0.8, 0.35, 0.95, 0);

  // capô do motor (na frente), com grade, escapamento e filtro de ar
  k.box(yellow, 1.75, 0.8, 0.95, 1.2, 1.55, 0);
  k.box(yellow, 1.6, 0.12, 0.85, 1.25, 2.0, 0);
  k.box(dark, 0.04, 0.55, 0.75, 2.08, 1.5, 0);
  for (const y of [1.32, 1.42, 1.52, 1.62, 1.72]) k.box(black, 0.05, 0.03, 0.7, 2.1, y, 0);
  k.rod(black, [0.75, 1.95, 0.32], [0.75, 2.75, 0.32], 0.05);
  k.rod(dark, [0.75, 2.72, 0.32], [0.83, 2.8, 0.32], 0.055);
  k.rod(dark, [0.85, 1.95, -0.32], [0.85, 2.35, -0.32], 0.09);
  // faróis no capô
  for (const s of [-1, 1]) k.box(steel, 0.05, 0.12, 0.18, 2.1, 1.85, s * 0.33);

  // cabine: piso, laterais baixas, colunas, teto, vidros, giroflex. O interior (banco, comandos,
  // painel) é do jogo (`buildRetroCabin`, prop-models.ts), montado só com alguém lá dentro: por
  // isso os vidros (`vidro`) e cada lateral baixa (`lateral-n`, do lado −Z; `lateral-s`, +Z) são
  // malhas próprias, que o tabuleiro esconde do lado de onde a câmera olha.
  const CX0 = -1.15, CX1 = 0.35, CW = 0.82, FLOOR = 1.2, ROOF = 2.85, SILL = FLOOR + 0.5;
  const sideN = mat('lateral-n', 0xe0a526, 0.6, 0.25);
  const sideS = mat('lateral-s', 0xe0a526, 0.6, 0.25);
  k.box(dark, CX1 - CX0 + 0.1, 0.12, CW * 2 + 0.1, (CX0 + CX1) / 2, FLOOR, 0);
  k.box(yellow, 0.06, SILL - FLOOR, CW * 2, CX1, (FLOOR + SILL) / 2, 0);
  k.box(yellow, 0.06, SILL - FLOOR, CW * 2, CX0, (FLOOR + SILL) / 2, 0);
  k.box(sideN, CX1 - CX0, SILL - FLOOR, 0.06, (CX0 + CX1) / 2, (FLOOR + SILL) / 2, -CW);
  k.box(sideS, CX1 - CX0, SILL - FLOOR, 0.06, (CX0 + CX1) / 2, (FLOOR + SILL) / 2, CW);
  for (const x of [CX0, CX1]) for (const s of [-1, 1]) k.box(black, 0.08, ROOF - FLOOR, 0.08, x, (FLOOR + ROOF) / 2, s * CW);
  k.box(yellow, CX1 - CX0 + 0.3, 0.1, CW * 2 + 0.26, (CX0 + CX1) / 2 + 0.05, ROOF + 0.05, 0);
  k.box(dark, CX1 - CX0 + 0.1, 0.06, CW * 2 + 0.06, (CX0 + CX1) / 2, ROOF - 0.03, 0);
  const GH = ROOF - SILL - 0.05, GY = SILL + GH / 2;
  k.box(glass, 0.03, GH, CW * 2 - 0.08, CX1 + 0.01, GY, 0);
  k.box(glass, 0.03, GH, CW * 2 - 0.08, CX0 - 0.01, GY, 0);
  for (const s of [-1, 1]) k.box(glass, CX1 - CX0 - 0.08, GH, 0.03, (CX0 + CX1) / 2, GY, s * (CW + 0.01));
  // degraus das portas, dos dois lados
  for (const s of [-1, 1]) k.box(dark, 0.4, 0.04, 0.22, -0.5, 0.75, s * (CW + 0.18));
  k.add(beacon, new THREE.CylinderGeometry(0.08, 0.09, 0.14, 12).translate(-0.6, ROOF + 0.17, 0.55));

  // pá carregadeira (frente): braços articulados atrás do capô, pá baixa à frente
  // cada braço (com o cilindro) é uma malha própria (`braco-n`, `braco-s`): passa na frente da
  // porta da cabine, e o tabuleiro esconde o do lado de onde a câmera olha lá dentro
  const PIV = [-0.05, 2.15], TIP = [2.45, 0.55];
  for (const s of [-1, 1]) {
    const z = s * 1.0;
    const arm = mat(s < 0 ? 'braco-n' : 'braco-s', 0xe0a526, 0.6, 0.25);
    k.beam(arm, PIV, [1.6, 1.25], 0.22, 0.14, z);
    k.beam(arm, [1.6, 1.25], TIP, 0.2, 0.14, z);
    k.axle(arm, 0.08, 0.2, PIV[0], PIV[1], z, 10);
    // cilindro de levante: do chassi ao braço
    k.rod(arm, [0.45, 1.05, s * 0.88], [1.05, 1.6, s * 0.88], 0.07);
    k.rod(arm, [1.05, 1.6, s * 0.88], [1.4, 1.42, s * 0.88], 0.04);
  }
  k.box(yellow, 0.18, 0.18, 2.0, 1.6, 1.25, 0);
  // a caçamba: fundo, costas, laterais, lâmina e barro dentro
  const BW = 2.3, BX = 2.6;
  k.box(yellow, 0.75, 0.06, BW, BX + 0.1, 0.12, 0, -0.05);
  k.box(yellow, 0.07, 0.85, BW, BX - 0.25, 0.5, 0, 0.18);
  k.box(yellow, 0.4, 0.07, BW, BX - 0.1, 0.92, 0, -0.6);
  for (const s of [-1, 1]) k.box(yellow, 0.75, 0.75, 0.05, BX + 0.03, 0.45, s * (BW / 2 - 0.02), 0.15);
  k.box(steel, 0.12, 0.04, BW + 0.02, BX + 0.5, 0.08, 0, -0.05);
  k.box(mud, 0.55, 0.12, BW - 0.12, BX + 0.05, 0.2, 0, -0.05);

  // retro (atrás): torre giratória, lança erguida, braço dobrado para baixo, concha recolhida
  const KX = -1.75;
  k.box(dark, 0.5, 0.65, 1.6, -1.45, 1.05, 0);
  k.box(yellow, 0.45, 0.9, 0.6, KX, 1.35, 0);
  k.axle(steel, 0.1, 0.7, KX, 1.65, 0, 10);
  const BOOM0 = [KX - 0.05, 1.65], ELBOW = [-2.55, 3.55], BUCKET = [-2.2, 1.0];
  k.beam(yellow, BOOM0, [-2.2, 3.0], 0.34, 0.32, 0);
  k.beam(yellow, [-2.2, 3.0], ELBOW, 0.3, 0.3, 0);
  k.axle(steel, 0.09, 0.42, ELBOW[0], ELBOW[1], 0, 10);
  k.beam(yellow, ELBOW, BUCKET, 0.24, 0.24, 0);
  // cilindros da lança e do braço
  k.rod(dark, [KX + 0.05, 1.25, 0.2], [-1.95, 2.6, 0.2], 0.07);
  k.rod(steel, [-1.95, 2.6, 0.2], [-2.05, 2.95, 0.2], 0.04);
  k.rod(dark, [-2.2, 3.15, -0.2], [-2.55, 3.85, -0.2], 0.065);
  k.rod(steel, [-2.55, 3.85, -0.2], [-2.62, 3.75, -0.2], 0.04);
  k.rod(dark, [-2.48, 3.3, 0.18], [-2.28, 1.85, 0.18], 0.055);
  // concha de dentes virada para dentro, rente à torre
  k.box(yellow, 0.5, 0.5, 0.62, BUCKET[0] + 0.12, BUCKET[1] - 0.05, 0, 0.5);
  k.box(mud, 0.36, 0.2, 0.5, BUCKET[0] + 0.25, BUCKET[1] + 0.12, 0, 0.5);
  for (const z of [-0.22, -0.07, 0.07, 0.22]) k.box(steel, 0.14, 0.05, 0.06, BUCKET[0] + 0.42, BUCKET[1] - 0.3, z, 0.9);
  // sapatas estabilizadoras recolhidas, uma de cada lado
  for (const s of [-1, 1]) {
    k.beam(yellow, [-1.45, 1.55], [-1.7, 0.6], 0.22, 0.22, s * 1.05);
    k.rod(dark, [-1.4, 1.75, s * 0.88], [-1.55, 1.15, s * 0.88], 0.06);
    k.box(dark, 0.45, 0.06, 0.4, -1.75, 0.5, s * 1.08);
  }

  return k.group('retroescavadeira');
}

await save(tambor(), 'tambor');
await save(retroescavadeira(), 'retroescavadeira');
