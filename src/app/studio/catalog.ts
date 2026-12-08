/**
 * Catálogo do Estúdio: tudo o que o navegador de assets mostra e o construtor de mapa oferece.
 * Cada entrada é uma linha. Para o Estúdio conhecer uma coisa nova:
 *
 * - **Objeto de cenário novo** (carga, móvel): o jogo precisa dele em `CoverKind` (`maps.ts`),
 *   `COVER_HEIGHT` e `buildCover` (`scenery.ts`); aqui, uma linha em `PROPS`.
 * - **Personagem novo**: entra em `MODELS` (`model-catalog.ts`) e aparece sozinho.
 * - **GLB, imagem ou som solto**: basta pôr em `public/assets/` (lista gerada por
 *   `tools/asset-manifest.mjs`). Também dá para arrastar um arquivo do computador para o
 *   navegador de assets e olhar sem copiar nada.
 * - **Peça montada por código** (estrutura, avião…): uma linha em `PROCEDURAL`.
 */
import * as THREE from 'three';
import { spawnDoors } from '../game/door';
import { DoorViews } from '../game/door-view';
import { HexCoord, hexKey } from '../game/hex';
import { COVER_HEIGHT, CoverKind } from '../game/maps';
import { MODELS, ModelDef } from '../game/model-catalog';
import { buildDiningTable } from '../game/prop-models';
import { buildCover, buildFuelProps, buildHangar, buildHouse, buildPlane } from '../game/scenery';
import type { ModelSpec, PropKind } from '../game/map-doc/map-doc';
import { buildMapModel } from '../game/map-models';
import { VESSELS, WATER, isVesselKind } from '../game/water';
import { buildVessel } from '../game/vessel-models';

/** Tamanho do hexágono nas cenas do Estúdio (o mesmo do tabuleiro: raio 1). */
export const HEX_SIZE = 1;

export interface PropEntry {
  kind: PropKind;
  name: string;
  /** Alta: bloqueia passagem e visão. Baixa: bloqueia passagem e esconde quem está colado. Deco: nada. */
  height: 'alta' | 'baixa' | 'deco';
  /** Onde encosta (o jogo já monta o móvel colado nessa parede). */
  wall?: string;
  /** Grupo na paleta. */
  group: 'Carga' | 'Móveis' | 'Missão' | 'Água';
}

const height = (kind: CoverKind): 'alta' | 'baixa' => (COVER_HEIGHT[kind] === 'high' ? 'alta' : 'baixa');

/** Objetos que se põem no mapa (paleta do construtor e grupo "Objetos" dos assets). */
export const PROPS: PropEntry[] = [
  { kind: 'crates', name: 'Caixotes', height: height('crates'), group: 'Carga' },
  { kind: 'lowCrate', name: 'Caixote baixo', height: height('lowCrate'), group: 'Carga' },
  { kind: 'boxes', name: 'Papelão', height: height('boxes'), group: 'Carga' },
  { kind: 'sacks', name: 'Sacos', height: height('sacks'), group: 'Carga' },
  { kind: 'cages', name: 'Gaiolas', height: height('cages'), group: 'Carga' },
  { kind: 'fuel', name: 'Galões', height: 'deco', group: 'Carga' },
  { kind: 'table', name: 'Mesa', height: height('table'), group: 'Móveis' },
  { kind: 'shelf', name: 'Armário', height: height('shelf'), wall: 'fundo', group: 'Móveis' },
  { kind: 'shelves', name: 'Prateleiras', height: height('shelves'), wall: 'fundo', group: 'Móveis' },
  { kind: 'bed', name: 'Cama', height: height('bed'), wall: 'frente', group: 'Móveis' },
  { kind: 'nightstand', name: 'Mesinha', height: height('nightstand'), wall: 'frente', group: 'Móveis' },
  { kind: 'tv', name: 'Rack da TV', height: height('tv'), wall: 'leste', group: 'Móveis' },
  { kind: 'supplies', name: 'Suprimentos', height: height('supplies'), group: 'Missão' },
  { kind: 'keys', name: 'Quadro de chaves', height: height('keys'), wall: 'fundo', group: 'Missão' },
  { kind: 'bote', name: VESSELS.bote.name, height: 'baixa', group: 'Água' },
  { kind: 'draga', name: VESSELS.draga.name, height: 'alta', group: 'Água' },
];

/** Entrada do objeto de arquivo 3D (não está em `PROPS`: a paleta lista os arquivos). */
export const MODEL_ENTRY: PropEntry = { kind: 'model', name: 'Arquivo 3D', height: 'deco', group: 'Carga' };

export const propEntry = (kind: PropKind): PropEntry =>
  kind === 'model' ? MODEL_ENTRY : (PROPS.find((p) => p.kind === kind) ?? PROPS[0]);

/** Nome curto de um arquivo (`assets/props/tambor.glb` → `tambor`). */
export const fileLabel = (url: string): string => url.split('/').pop()!.replace(/\.[^.]+$/, '');

/** Os GLB de `public/assets` que servem de objeto (personagens e animações ficam de fora). */
export async function modelFiles(): Promise<string[]> {
  try {
    const res = await fetch('assets/manifest.json', { cache: 'no-cache' });
    const { files } = (await res.json()) as { files: { path: string; type: string }[] };
    return files
      .filter((f) => f.type === 'model' && /\.(glb|gltf)$/i.test(f.path) && !/^assets\/(characters|anims)\//.test(f.path))
      .map((f) => f.path);
  } catch {
    return [];
  }
}

/**
 * Modelo 3D de um objeto, igual ao do jogo (`seed` e `col` como em `HexBoard.buildCargo`). O de
 * arquivo (`model`) chega depois: aqui sai um grupo vazio que o recebe quando o GLB carregar.
 */
export function buildProp(kind: PropKind, h: HexCoord = { col: 0, row: 0 }, rot = 0, spec?: Pick<ModelSpec, 'url' | 'scale'>): THREE.Object3D {
  if (kind === 'model') {
    const holder = new THREE.Group();
    if (spec?.url) {
      buildMapModel({ url: spec.url, rot, scale: spec.scale }).then(
        (o) => holder.add(o),
        () => holder.add(missingModel()),
      );
    }
    return holder;
  }
  if (isVesselKind(kind)) {
    // parado na linha d'água (no jogo, boia: ver `VesselFleet`)
    const holder = new THREE.Group();
    const vessel = buildVessel(kind);
    vessel.position.y = WATER.level - VESSELS[kind].hull.draft;
    vessel.rotation.y = (rot * Math.PI) / 180;
    return holder.add(vessel);
  }
  const model =
    kind === 'fuel'
      ? buildFuelProps(h.col * 13 + h.row * 7)
      : kind === 'table'
        ? buildDiningTable()
        : buildCover(kind, h.col * 31 + h.row * 17, h.col);
  if (rot) model.rotation.y += (rot * Math.PI) / 180;
  return model;
}

/** Caixa vermelha de arame no lugar de um arquivo que não carregou. */
function missingModel(): THREE.Object3D {
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshBasicMaterial({ color: 0xff5a4e, wireframe: true }));
  box.position.y = 0.6;
  return box;
}

/** Peça montada por código, mostrada no navegador de assets. */
export interface ProceduralEntry {
  id: string;
  name: string;
  note: string;
  build(): THREE.Object3D;
}

/** Uma casa pequena de exemplo: porta na frente, janela no fundo, divisória com porta. */
function sampleHouse(): THREE.Object3D {
  const rect = { cols: [0, 6] as [number, number], rows: [0, 4] as [number, number] };
  const walls: HexCoord[] = [];
  for (let col = 0; col <= 6; col++) for (let row = 0; row <= 4; row++) {
    if (col === 0 || col === 6 || row === 0 || row === 4 || col === 3) walls.push({ col, row });
  }
  const doors = [{ col: 2, row: 4 }, { col: 3, row: 2 }];
  const doorKeys = new Set(doors.map(hexKey));
  const wallKeys = new Set(walls.map(hexKey).filter((k) => !doorKeys.has(k)));
  const group = buildHouse(rect, wallKeys, HEX_SIZE, doorKeys, [[{ col: 4, row: 0 }, { col: 5, row: 0 }, 1.6]]);
  const solid = new Set([...wallKeys, ...doorKeys]);
  const views = new DoorViews(doors, [rect], HEX_SIZE, solid);
  views.setStates(spawnDoors(doors), true);
  group.add(views.group);
  return group;
}

function sampleHangar(): THREE.Object3D {
  const rect = { cols: [0, 8] as [number, number], rows: [0, 6] as [number, number] };
  const walls = new Set<string>();
  for (let col = 0; col <= 8; col++) for (let row = 0; row <= 6; row++) {
    const edge = col === 0 || col === 8 || row === 0 || row === 6;
    if (edge && !(row === 6 && col >= 2 && col <= 6)) walls.add(hexKey({ col, row }));
  }
  return buildHangar(rect, walls, HEX_SIZE);
}

export const PROCEDURAL: ProceduralEntry[] = [
  { id: 'casa', name: 'Casa de tábuas', note: 'buildHouse (scenery.ts): paredes, janelas, telhado', build: sampleHouse },
  { id: 'hangar', name: 'Hangar', note: 'buildHangar (scenery.ts): chapa e telhado em arco', build: sampleHangar },
  {
    id: 'aviao',
    name: 'Avião',
    note: 'buildPlane (scenery.ts), na escala dobrada do mapa',
    build: () => {
      const p = buildPlane();
      p.scale.setScalar(2);
      return p;
    },
  },
];

/** Personagens do catálogo do jogo (`MODELS`). */
export const CHARACTER_MODELS: { id: string; def: ModelDef }[] = Object.entries(MODELS).map(([id, def]) => ({ id, def }));
