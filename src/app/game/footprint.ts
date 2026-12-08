/**
 * Pegada de um objeto grande no tabuleiro: quais hexágonos um retângulo (o objeto visto de cima,
 * centrado num hexágono e girado) ocupa. Usado pelas máquinas (`machineHexes`) e pelos objetos de
 * arquivo 3D (`modelHexes`). Regra pura, sem three.js.
 */
import { HexCoord, hexDistance, hexToWorld } from './hex';
import { METER } from './model-catalog';

/**
 * Quando o hexágono conta. `slack`: o meio dele tem de estar dentro do retângulo encolhido tanto
 * de cada lado (unidades do tabuleiro; bom para objeto largo, como a máquina). `cover`: a fração
 * da área do hexágono que o retângulo cobre (não deixa brecha em zigue-zague num objeto fino).
 */
export type FootprintRule = { slack: { x: number; z: number } } | { cover: number };

/**
 * Regra dos objetos de arquivo: hexágono com um quinto coberto já tranca. Com isso um muro de
 * 0,8 m não deixa brecha em giro nenhum, e uma caixa de 1,6 m ainda fica num hexágono só.
 */
export const FOOTPRINT_COVER: FootprintRule = { cover: 0.2 };

/** Objeto comprido mais fino que isso (meia espessura, no tabuleiro) conta como se tivesse 0,8 m. */
const MIN_HALF = 0.4 * METER;

/** Pontos espalhados dentro de um hexágono de raio 1 (deitado, vértice em +X), para medir a área. */
const SAMPLES: { x: number; z: number }[] = (() => {
  const out: { x: number; z: number }[] = [];
  const r3 = Math.sqrt(3);
  for (let x = -0.95; x <= 0.951; x += 0.1) {
    for (let z = -0.85; z <= 0.851; z += 0.1) {
      if (Math.abs(z) <= r3 / 2 && r3 * Math.abs(x) + Math.abs(z) <= r3) out.push({ x, z });
    }
  }
  return out;
})();

/**
 * Os hexágonos que o retângulo `sizeX × sizeZ` (em metros, o objeto sem giro), centrado em `at` e
 * girado `rot` graus (como `holder.rotation.y` no tabuleiro), ocupa pela `rule`. Sempre inclui
 * `at`, então um objeto pequeno ocupa só o próprio hexágono.
 */
export function footprintHexes(
  at: HexCoord,
  rot: number | undefined,
  sizeX: number,
  sizeZ: number,
  rule: FootprintRule = FOOTPRINT_COVER,
): HexCoord[] {
  const slack = 'slack' in rule ? rule.slack : { x: 0, z: 0 };
  let halfX = (sizeX / 2) * METER - slack.x;
  let halfZ = (sizeZ / 2) * METER - slack.z;
  if ('cover' in rule) {
    // uma cerca fina passaria entre os hexágonos: comprida, ganha espessura mínima
    if (halfX > 0.87) halfZ = Math.max(halfZ, MIN_HALF);
    if (halfZ > 0.87) halfX = Math.max(halfX, MIN_HALF);
  }
  const c = hexToWorld(at, 1);
  const t = ((rot ?? 0) * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  // de volta para o espaço do objeto (giro inverso): dentro do retângulo?
  const inside = (dx: number, dz: number) => Math.abs(dx * cos - dz * sin) <= halfX && Math.abs(dx * sin + dz * cos) <= halfZ;
  // vizinhos a d passos ficam a pelo menos 1,5·d de distância
  const reach = Math.max(0, Math.ceil(Math.max(halfX, halfZ) / 1.5) + 1);
  const out: HexCoord[] = [];
  for (let col = at.col - reach; col <= at.col + reach; col++) {
    for (let row = at.row - reach; row <= at.row + reach; row++) {
      const h = { col, row };
      if (hexDistance(h, at) > reach) continue;
      if (col === at.col && row === at.row) {
        out.push(h);
        continue;
      }
      if (halfX <= 0 || halfZ <= 0) continue;
      const w = hexToWorld(h, 1);
      const dx = w.x - c.x;
      const dz = w.z - c.z;
      const hit =
        'slack' in rule
          ? inside(dx, dz)
          : SAMPLES.filter((p) => inside(dx + p.x, dz + p.z)).length >= rule.cover * SAMPLES.length;
      if (hit) out.push(h);
    }
  }
  return out;
}

/** O que `modelHexes` precisa de um objeto de arquivo 3D (`MapModel` no jogo, `DocProp` no Estúdio). */
export interface SizedModel extends HexCoord {
  rot?: number;
  scale?: number;
  /** Tamanho visto de cima em metros, sem giro nem escala (`[x, z]`). */
  size?: [number, number];
}

/** Os hexágonos que o objeto de arquivo 3D cobre (só o dele quando não se sabe o tamanho). */
export function modelHexes(m: SizedModel): HexCoord[] {
  if (!m.size) return [{ col: m.col, row: m.row }];
  const s = m.scale ?? 1;
  return footprintHexes(m, m.rot, m.size[0] * s, m.size[1] * s);
}
