/**
 * Objetos de arquivo 3D no mapa (`GameMap.models`): carrega o GLB uma vez por endereço e devolve
 * uma cópia pronta, na escala do jogo (o glTF é em metros) e girada. Usado pelo tabuleiro e pelo
 * construtor do Estúdio.
 */
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { gltfLoader } from './character-model';
import type { MapModel } from './maps';
import { METER } from './model-catalog';

const scenes = new Map<string, Promise<THREE.Object3D>>();

/** A cena do arquivo (carregada uma vez só; quem usa recebe cópias). */
function source(url: string): Promise<THREE.Object3D> {
  let p = scenes.get(url);
  if (!p) {
    p = gltfLoader.loadAsync(url).then((gltf) => gltf.scene);
    // falhou: tenta de novo da próxima vez (o arquivo pode ter acabado de chegar)
    p.catch(() => scenes.delete(url));
    scenes.set(url, p);
  }
  return p;
}

/** Cópia do objeto, com a base no chão (y = 0) e o meio no centro do hexágono. */
export async function buildMapModel(m: Pick<MapModel, 'url' | 'rot' | 'scale'>): Promise<THREE.Object3D> {
  const object = cloneSkinned(await source(m.url));
  object.scale.multiplyScalar(METER * (m.scale ?? 1));
  object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // geometria e material são do arquivo, divididos entre as cópias: quem descarta não mexe
      mesh.userData['shared'] = true;
    }
  });
  // o arquivo pode ter a origem em qualquer lugar: assenta a caixa no chão, centrada
  const box = new THREE.Box3().setFromObject(object);
  if (!box.isEmpty()) {
    const c = box.getCenter(new THREE.Vector3());
    object.position.set(-c.x, -box.min.y, -c.z);
  }
  const holder = new THREE.Group().add(object);
  if (m.rot) holder.rotation.y = (m.rot * Math.PI) / 180;
  holder.name = `arquivo:${m.url}`;
  return holder;
}

/**
 * Tamanho do arquivo visto de cima, em metros, sem giro nem escala (`[x, z]`), arredondado em
 * centímetros. O Estúdio grava no objeto para saber quantos hexágonos ele ocupa (`modelHexes`).
 */
export async function modelSize(url: string): Promise<[number, number]> {
  const box = new THREE.Box3().setFromObject(await source(url));
  if (box.isEmpty()) return [0, 0];
  const s = box.getSize(new THREE.Vector3());
  return [Math.round(s.x * 100) / 100, Math.round(s.z * 100) / 100];
}
