/**
 * Água em three.js: a superfície que ondula sobre os hexágonos de água e as embarcações que boiam
 * nela. A altura das ondas sai de `water.ts` (a mesma conta no shader e no processador), então o
 * casco acompanha exatamente a onda desenhada.
 *
 * Usado pelo tabuleiro (`hex-board.ts`) e pelo construtor do Estúdio.
 */
import * as THREE from 'three';
import { HexCoord, hexToWorld } from './hex';
import { buildVessel } from './vessel-models';
import {
  FloatPose,
  MapVessel,
  VESSELS,
  VesselDef,
  WATER,
  floatPose,
  settleFloat,
  shoreDistance,
  wavesGlsl,
} from './water';

/** Cores da água: rio de mata, barrento perto da margem e esverdeado no fundo. */
export const WATER_COLORS = {
  shallow: 0x6aae9c,
  deep: 0x23606a,
  foam: 0xe9f4ef,
} as const;

/** Subdivisões de cada fatia do hexágono: mais = onda mais lisa (4 → 96 triângulos por hexágono). */
const SUBDIV = 4;

const glsl = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/**
 * Malha contínua cobrindo os hexágonos de água (raio cheio, sem a fresta dos prismas), com a
 * distância até a margem em cada vértice (`aShore`, para a cor e a espuma).
 */
export function waterGeometry(hexes: readonly HexCoord[], isWater: (h: HexCoord) => boolean, size: number, subdiv = SUBDIV): THREE.BufferGeometry {
  const pos: number[] = [];
  const shore: number[] = [];
  const cache = new Map<string, number>();
  const shoreAt = (x: number, z: number) => {
    const k = `${x.toFixed(3)},${z.toFixed(3)}`;
    let d = cache.get(k);
    if (d === undefined) {
      d = shoreDistance(x, z, isWater, size, WATER.shallowSpan + 0.5);
      cache.set(k, d);
    }
    return d;
  };
  const push = (x: number, z: number) => {
    pos.push(x, 0, z);
    shore.push(shoreAt(x, z));
  };
  const corners = Array.from({ length: 6 }, (_, i) => [Math.cos((i * Math.PI) / 3) * size, Math.sin((i * Math.PI) / 3) * size]);
  for (const h of hexes) {
    const c = hexToWorld(h, size);
    for (let k = 0; k < 6; k++) {
      const [ax, az] = corners[k];
      const [bx, bz] = corners[(k + 1) % 6];
      // ponto da fatia (centro, canto k, canto k+1) pela grade baricêntrica i/n, j/n
      const p = (i: number, j: number): [number, number] => [
        c.x + (ax * i + bx * j) / subdiv,
        c.z + (az * i + bz * j) / subdiv,
      ];
      for (let i = 0; i < subdiv; i++) {
        for (let j = 0; j < subdiv - i; j++) {
          const a = p(i, j);
          const b = p(i + 1, j);
          const d = p(i, j + 1);
          // sentido anti-horário visto de cima (normal para +Y)
          push(...a);
          push(...d);
          push(...b);
          if (i + j < subdiv - 1) {
            const e = p(i + 1, j + 1);
            push(...b);
            push(...d);
            push(...e);
          }
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setAttribute('aShore', new THREE.Float32BufferAttribute(shore, 1));
  geo.computeBoundingSphere();
  if (geo.boundingSphere) geo.boundingSphere.radius += 0.5;
  return geo;
}

/**
 * Material da água: o `MeshStandardMaterial` de sempre (luz, sombra e névoa da cena), com a onda
 * deslocando os vértices e a cor vindo da distância até a margem: clara e transparente no raso,
 * funda e fechada no meio, espuma que respira junto da margem e manchas nas cristas.
 */
export function waterMaterial(): { material: THREE.MeshStandardMaterial; time: { value: number } } {
  const time = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0, transparent: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uTime'] = time;
    shader.uniforms['uShallow'] = { value: new THREE.Color(WATER_COLORS.shallow) };
    shader.uniforms['uDeep'] = { value: new THREE.Color(WATER_COLORS.deep) };
    shader.uniforms['uFoam'] = { value: new THREE.Color(WATER_COLORS.foam) };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
attribute float aShore;
varying float vShore;
varying vec2 vWaterXZ;
varying float vCrest;
${wavesGlsl()}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `vec2 waterXZ = (modelMatrix * vec4(position, 1.0)).xz;
vec2 waterS = waterSlope(waterXZ, uTime);
vec3 objectNormal = normalize(vec3(-waterS.x, 1.0, -waterS.y));`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = vec3(position);
float waterH = waterHeight(waterXZ, uTime);
transformed.y = waterH;
vShore = aShore;
vWaterXZ = waterXZ;
vCrest = waterH - (${glsl(WATER.level)});`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uFoam;
varying float vShore;
varying vec2 vWaterXZ;
varying float vCrest;
float waterHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float waterNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(waterHash(i), waterHash(i + vec2(1.0, 0.0)), u.x), mix(waterHash(i + vec2(0.0, 1.0)), waterHash(i + vec2(1.0)), u.x), u.y);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float waterDeep = smoothstep(0.0, ${glsl(WATER.shallowSpan)}, vShore);
vec3 waterCol = mix(uShallow, uDeep, waterDeep);
waterCol += vCrest * 0.8;
float waterN = waterNoise(vWaterXZ * 2.2 + vec2(uTime * 0.18, uTime * 0.11));
float foamEdge = ${glsl(WATER.foamSpan)} * (0.75 + 0.45 * sin(uTime * 1.3 + vWaterXZ.x * 1.7 + vWaterXZ.y * 1.1));
float foam = 1.0 - smoothstep(foamEdge * 0.55, foamEdge, vShore + (waterN - 0.5) * 0.18);
foam = max(foam, smoothstep(0.84, 0.9, waterN) * smoothstep(0.045, 0.07, vCrest) * 0.6);
diffuseColor.rgb = mix(waterCol, uFoam, foam);
diffuseColor.a = max(mix(0.6, 0.9, waterDeep), foam);`,
      );
  };
  // o shader muda com as ondas: a chave separa do MeshStandardMaterial comum no cache do three
  material.customProgramCacheKey = () => 'agua-v1';
  return { material, time };
}

/** A superfície da água de um mapa. */
export class WaterSurface {
  readonly mesh: THREE.Mesh;
  private readonly time: { value: number };

  constructor(hexes: readonly HexCoord[], isWater: (h: HexCoord) => boolean, size: number) {
    const { material, time } = waterMaterial();
    this.time = time;
    this.mesh = new THREE.Mesh(waterGeometry(hexes, isWater, size), material);
    this.mesh.receiveShadow = true;
    this.mesh.name = 'agua';
  }

  update(t: number): void {
    this.time.value = t;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

interface Floating {
  object: THREE.Object3D;
  def: VesselDef;
  x: number;
  z: number;
  yaw: number;
  pose: FloatPose | null;
}

/** Embarcações boiando: cada quadro, a pose segue a onda debaixo do casco, com o peso do barco. */
export class VesselFleet {
  readonly root = new THREE.Group();
  private readonly items: Floating[] = [];

  constructor(vessels: readonly MapVessel[], size: number) {
    this.root.name = 'embarcacoes';
    for (const v of vessels) this.add(v, size);
  }

  /** Põe uma embarcação; devolve o objeto (para quem quiser destacar ou tocar nele). */
  add(v: MapVessel, size: number): THREE.Object3D {
    const object = buildVessel(v.kind);
    object.rotation.order = 'YXZ';
    const c = hexToWorld(v, size);
    const yaw = ((v.rot ?? 0) * Math.PI) / 180;
    object.position.set(c.x, WATER.level, c.z);
    object.rotation.y = yaw;
    this.root.add(object);
    this.items.push({ object, def: VESSELS[v.kind], x: c.x, z: c.z, yaw, pose: null });
    return object;
  }

  update(t: number, dt: number): void {
    for (const it of this.items) {
      const goal = floatPose(it.def.hull, it.x, it.z, it.yaw, t);
      it.pose = it.pose ? settleFloat(it.pose, goal, dt, it.def.settle) : goal;
      it.object.position.y = it.pose.y;
      // proa para cima = giro negativo em X (a proa é +Z); bombordo (+X) para cima = giro positivo em Z
      it.object.rotation.x = -it.pose.pitch;
      it.object.rotation.z = it.pose.roll;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      for (const m of [mesh.material].flat()) m.dispose();
    });
    this.items.length = 0;
  }
}
