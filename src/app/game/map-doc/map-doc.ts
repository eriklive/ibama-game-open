/**
 * Documento de mapa do Estúdio: o mapa como **dados** (JSON), do jeito que o construtor edita e
 * guarda. Regra pura, sem Angular nem three.js: cada operação recebe um documento e devolve
 * outro (o original fica intacto, o que dá o desfazer de graça; ver `history.ts`).
 *
 * O vocabulário é o do jogo (`GameMap`): paredes, portas e árvores ocupam hexágonos; os cômodos
 * são as estruturas (retângulos de hexágonos com parede no contorno); as janelas ficam entre dois
 * hexágonos de parede. `toGameMap` (em `convert.ts`) monta o `GameMap` que a partida usa.
 */
import type { DoorState } from '../door';
import { modelHexes } from '../footprint';
import { HexCoord, hexKey, hexNeighbors } from '../hex';
import { machineHexes } from '../machine';
import type { CoverKind, Ground, HexRect, StructureKind } from '../maps';
import type { Vigia } from '../enemies';
import type { WanderZone } from '../enemies';

export const MAP_DOC_VERSION = 1;

/** Objeto solto no chão: a carga e os móveis do jogo, mais a decoração (`fuel`, galões). */
/**
 * O que se põe no hexágono: carga e móveis do jogo, galões (decoração), um arquivo 3D (`model`)
 * ou uma máquina do garimpo (`retro`: a retroescavadeira, que ocupa vários hexágonos a partir
 * deste, ver `machine.ts`).
 */
export type PropKind = CoverKind | 'fuel' | 'model' | 'retro';

/** Dados do objeto de arquivo 3D (`kind: 'model'`), os mesmos de `MapModel` no jogo. */
export interface ModelSpec {
  /** Caminho a partir da raiz do site (`assets/props/tambor.glb`). */
  url: string;
  /** Escala (1 = o tamanho do arquivo, em metros). */
  scale?: number;
  /** Bloqueia como carga alta (`high`) ou baixa (`low`); sem isso, é decoração. */
  blocks?: 'high' | 'low';
  /**
   * Tamanho do arquivo visto de cima, em metros, sem giro nem escala (`[x, z]`). O construtor mede
   * o GLB e grava; com ele o objeto que bloqueia ocupa todos os hexágonos que cobre.
   */
  size?: [number, number];
}

export interface DocProp extends HexCoord, Partial<ModelSpec> {
  kind: PropKind;
  /** Giro em graus (passos de 30°: 60° segue o hexágono, 90° encosta numa parede lateral). */
  rot?: number;
}

/** O objeto tranca a passagem? (decoração e arquivo 3D sem `blocks`, não). */
export const propBlocks = (p: Pick<DocProp, 'kind' | 'blocks'>): boolean => p.kind !== 'fuel' && (p.kind !== 'model' || !!p.blocks);

const footprints = new WeakMap<object, HexCoord[]>();

/**
 * Os hexágonos que o objeto tranca: a pegada inteira da retroescavadeira e do arquivo 3D que
 * bloqueia (com o tamanho medido), só o próprio hexágono nos demais. Os objetos do documento são
 * imutáveis, então a conta fica guardada por objeto.
 */
export function propHexes(p: DocProp): HexCoord[] {
  let out = footprints.get(p);
  if (!out) {
    if (p.kind === 'retro') out = machineHexes({ id: '', kind: 'retroescavadeira', col: p.col, row: p.row, rot: p.rot });
    else if (p.kind === 'model' && p.blocks) out = modelHexes(p);
    else out = [{ col: p.col, row: p.row }];
    footprints.set(p, out);
  }
  return out;
}

/** O objeto que tranca o hexágono `h`, pela pegada (não só o que está ancorado nele). */
export const propCovering = (doc: MapDoc, h: HexCoord): DocProp | undefined =>
  propAt(doc, h) ?? doc.props.find((p) => propBlocks(p) && propHexes(p).some((x) => x.col === h.col && x.row === h.row));

export interface DocDoor extends HexCoord {
  /** Como a porta começa (sem isso, encostada). */
  state?: DoorState;
  /** Fechadura (só vale na trancada). */
  lock?: number;
}

/** Janela entre dois hexágonos de parede da mesma parede (no meio do caminho entre eles). */
export interface DocWindow {
  a: HexCoord;
  b: HexCoord;
  /** Largura em metros (sem isso, 0,8 m). */
  width?: number;
}

/** Cômodo (estrutura com telhado): o contorno é parede; dentro, piso. */
export interface DocRoom {
  id: string;
  kind: StructureKind;
  rect: HexRect;
  /** Cômodos internos cheios de névoa até abrir a porta (ver `Structure.fog`). */
  fog?: { room: HexRect; door: HexCoord }[];
}

/** Inimigo: o mesmo `EnemySpawn` do jogo, com o modelo pelo nome no catálogo (`MODELS`). */
export interface DocEnemy {
  id: string;
  name: string;
  /** Chave de `MODELS` (helena, garimpeiro, piloto…). */
  model?: string;
  npc?: string;
  patrol: HexCoord[];
  facing?: HexCoord;
  wander?: WanderZone;
  vigia?: Vigia;
  agilidade?: number;
  hidden?: boolean;
  reveals?: string;
}

export interface MapDoc {
  version: number;
  /** Id do mapa no jogo (`#/jogo/<id>`). */
  id: string;
  name: string;
  /** Linha de baixo do título no menu e no lobby ("Resgate na pista"). */
  subtitle?: string;
  /**
   * Número da fase no menu inicial. Só vale para mapa oficial (JSON em `game/fases/`): os mapas
   * guardados no navegador não entram no menu.
   */
  phase?: number;
  cols: number;
  rows: number;
  /** Chão: uma linha de texto por fileira, uma letra por coluna (ver `GROUND_CODE`). */
  ground: string[];
  trees: HexCoord[];
  walls: HexCoord[];
  doors: DocDoor[];
  windows: DocWindow[];
  rooms: DocRoom[];
  props: DocProp[];
  /** Hexágonos do avião estacionado. */
  plane: HexCoord[];
  /** Onde cada agente começa (na ordem de `CHARACTERS`). */
  starts: HexCoord[];
  enemies: DocEnemy[];
  /** Missão num círculo, com mundo de mata em volta (`margin` passos além do círculo). */
  mission?: { center: HexCoord; radius: number; margin: number };
  /**
   * O resto do `GameMap` que o construtor ainda não edita (objetivos, itens escondidos, quadro de
   * chaves, o que queimar…): vai e volta intacto, em JSON.
   */
  extras?: Record<string, unknown>;
}

/** Letra de cada chão nas linhas de `MapDoc.ground`. */
export const GROUND_CODE: Record<Ground, string> = { grass: 'g', runway: 'r', apron: 'a', floor: 'f', dirt: 'd' };
const CODE_GROUND = Object.fromEntries(Object.entries(GROUND_CODE).map(([g, c]) => [c, g])) as Record<string, Ground>;

/** Nome de cada chão na interface. */
export const GROUND_LABEL: Record<Ground, string> = {
  grass: 'Grama',
  dirt: 'Terra batida',
  floor: 'Piso',
  runway: 'Asfalto',
  apron: 'Pátio',
};

// ---------- leitura ----------

export const inBounds = (doc: Pick<MapDoc, 'cols' | 'rows'>, h: HexCoord): boolean =>
  h.col >= 0 && h.row >= 0 && h.col < doc.cols && h.row < doc.rows;

export const groundAt = (doc: MapDoc, h: HexCoord): Ground => CODE_GROUND[doc.ground[h.row]?.[h.col]] ?? 'grass';

const has = (list: readonly HexCoord[], h: HexCoord): boolean => list.some((x) => x.col === h.col && x.row === h.row);
const without = <T extends HexCoord>(list: readonly T[], hexes: readonly HexCoord[]): T[] => {
  const keys = new Set(hexes.map(hexKey));
  return list.filter((x) => !keys.has(hexKey(x)));
};
const uniq = (list: readonly HexCoord[]): HexCoord[] => {
  const seen = new Map<string, HexCoord>();
  for (const h of list) seen.set(hexKey(h), { col: h.col, row: h.row });
  return [...seen.values()];
};

export const isWall = (doc: MapDoc, h: HexCoord): boolean => has(doc.walls, h);
export const doorAt = (doc: MapDoc, h: HexCoord): DocDoor | undefined => doc.doors.find((d) => d.col === h.col && d.row === h.row);
export const propAt = (doc: MapDoc, h: HexCoord): DocProp | undefined => doc.props.find((p) => p.col === h.col && p.row === h.row);
export const enemyAt = (doc: MapDoc, h: HexCoord): DocEnemy | undefined =>
  doc.enemies.find((e) => e.patrol[0]?.col === h.col && e.patrol[0]?.row === h.row);
export const startAt = (doc: MapDoc, h: HexCoord): number => doc.starts.findIndex((s) => s.col === h.col && s.row === h.row);

export const inRect = (h: HexCoord, r: HexRect): boolean =>
  h.col >= r.cols[0] && h.col <= r.cols[1] && h.row >= r.rows[0] && h.row <= r.rows[1];
export const roomAt = (doc: MapDoc, h: HexCoord): DocRoom | undefined => doc.rooms.find((r) => inRect(h, r.rect));
export const onPerimeter = (h: HexCoord, r: HexRect): boolean =>
  inRect(h, r) && (h.col === r.cols[0] || h.col === r.cols[1] || h.row === r.rows[0] || h.row === r.rows[1]);

/** Hexágonos do contorno de um retângulo. */
export function perimeter(r: HexRect): HexCoord[] {
  const out: HexCoord[] = [];
  for (let col = r.cols[0]; col <= r.cols[1]; col++) {
    for (let row = r.rows[0]; row <= r.rows[1]; row++) {
      if (onPerimeter({ col, row }, r)) out.push({ col, row });
    }
  }
  return out;
}

/** Hexágonos de dentro (sem o contorno). */
export function interior(r: HexRect): HexCoord[] {
  const out: HexCoord[] = [];
  for (let col = r.cols[0] + 1; col < r.cols[1]; col++) {
    for (let row = r.rows[0] + 1; row < r.rows[1]; row++) out.push({ col, row });
  }
  return out;
}

/** Retângulo entre dois cantos quaisquer. */
export const rectBetween = (a: HexCoord, b: HexCoord): HexRect => ({
  cols: [Math.min(a.col, b.col), Math.max(a.col, b.col)],
  rows: [Math.min(a.row, b.row), Math.max(a.row, b.row)],
});

/** Tamanho mínimo de um cômodo (contorno incluído): 3 × 3, um hexágono de chão por dentro. */
export const MIN_ROOM = 3;

/**
 * Linha reta de parede entre dois hexágonos: as paredes do jogo correm numa fileira (sentido X)
 * ou numa coluna (sentido Z). Fica com o eixo em que o arrasto andou mais, a partir de `a`.
 */
export function wallLine(a: HexCoord, b: HexCoord): HexCoord[] {
  const out: HexCoord[] = [];
  // uma coluna anda 1,5 raio no X; uma fileira, √3 ≈ 1,73 no Z
  if (Math.abs(b.col - a.col) * 1.5 >= Math.abs(b.row - a.row) * Math.sqrt(3)) {
    const step = Math.sign(b.col - a.col) || 1;
    for (let col = a.col; col !== b.col + step; col += step) out.push({ col, row: a.row });
  } else {
    const step = Math.sign(b.row - a.row);
    for (let row = a.row; row !== b.row + step; row += step) out.push({ col: a.col, row });
  }
  return out;
}

/**
 * Trecho reto de parede (paredes e portas seguidas) que passa por `h`, no sentido dado. É o que
 * se seleciona e arrasta para mudar uma parede de lugar.
 */
export function wallRun(doc: MapDoc, h: HexCoord, axis: 'row' | 'col'): HexCoord[] {
  const solid = (x: HexCoord) => isWall(doc, x) || !!doorAt(doc, x);
  if (!solid(h)) return [];
  const room = roomAt(doc, h);
  const run = [{ col: h.col, row: h.row }];
  for (const dir of [-1, 1]) {
    for (let i = 1; ; i++) {
      const x = axis === 'row' ? { col: h.col + dir * i, row: h.row } : { col: h.col, row: h.row + dir * i };
      if (!solid(x) || (room && !inRect(x, room.rect))) break;
      // divisória: para no contorno do cômodo (que é de outra parede), mas o inclui (o encontro)
      run.push(x);
      if (room && !onPerimeter(h, room.rect) && onPerimeter(x, room.rect)) break;
    }
  }
  return run.sort((p, q) => p.col - q.col || p.row - q.row);
}

/**
 * Sentido da parede em `h` para selecionar: no contorno de um cômodo, o lado; fora disso, o
 * sentido com mais vizinhos sólidos.
 */
export function wallAxisAt(doc: MapDoc, h: HexCoord): 'row' | 'col' {
  const room = roomAt(doc, h);
  if (room && (h.row === room.rect.rows[0] || h.row === room.rect.rows[1])) return 'row';
  if (room && (h.col === room.rect.cols[0] || h.col === room.rect.cols[1])) return 'col';
  const solid = (col: number, row: number) => isWall(doc, { col, row }) || !!doorAt(doc, { col, row });
  const across = +solid(h.col - 1, h.row) + +solid(h.col + 1, h.row);
  const along = +solid(h.col, h.row - 1) + +solid(h.col, h.row + 1);
  return across > along ? 'row' : 'col';
}

// ---------- criação ----------

/** Id de mapa do Estúdio a partir do nome (`estudio-<nome>`). */
export function docId(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `estudio-${slug || 'mapa'}`;
}

/** Mapa vazio de grama, com os agentes no canto sudoeste. */
export function newDoc(name: string, cols = 24, rows = 18): MapDoc {
  return {
    version: MAP_DOC_VERSION,
    id: docId(name),
    name,
    cols,
    rows,
    ground: Array.from({ length: rows }, () => 'g'.repeat(cols)),
    trees: [],
    walls: [],
    doors: [],
    windows: [],
    rooms: [],
    props: [],
    plane: [],
    starts: [
      { col: 2, row: rows - 3 },
      { col: 1, row: rows - 2 },
      { col: 3, row: rows - 2 },
    ],
    enemies: [],
  };
}

// ---------- chão e mata ----------

export function paintGround(doc: MapDoc, hexes: readonly HexCoord[], ground: Ground): MapDoc {
  const rows = doc.ground.map((line) => [...line]);
  for (const h of hexes) if (inBounds(doc, h)) rows[h.row][h.col] = GROUND_CODE[ground];
  return { ...doc, ground: rows.map((r) => r.join('')) };
}

/** Balde: pinta a mancha de mesmo chão ligada a `h` (sem atravessar parede). */
export function fillGround(doc: MapDoc, h: HexCoord, ground: Ground): MapDoc {
  if (!inBounds(doc, h)) return doc;
  const from = groundAt(doc, h);
  if (from === ground) return doc;
  const seen = new Set([hexKey(h)]);
  const queue = [h];
  const out: HexCoord[] = [];
  while (queue.length) {
    const x = queue.shift()!;
    out.push(x);
    for (const n of hexNeighbors(x)) {
      const k = hexKey(n);
      if (seen.has(k) || !inBounds(doc, n) || groundAt(doc, n) !== from || isWall(doc, n)) continue;
      seen.add(k);
      queue.push(n);
    }
  }
  return paintGround(doc, out, ground);
}

/** Planta (`on`) ou corta árvores. Árvore não divide hexágono com parede, porta nem objeto. */
export function setTrees(doc: MapDoc, hexes: readonly HexCoord[], on: boolean): MapDoc {
  const inside = hexes.filter((h) => inBounds(doc, h));
  if (!on) return { ...doc, trees: without(doc.trees, inside) };
  const free = inside.filter((h) => !isWall(doc, h) && !doorAt(doc, h) && !has(doc.plane, h) && !roomAt(doc, h));
  return { ...clearItems(doc, free), trees: uniq([...doc.trees, ...free]) };
}

/** Tira objetos, inimigos e árvores dos hexágonos (para dar lugar a uma parede ou porta). */
function clearItems(doc: MapDoc, hexes: readonly HexCoord[]): MapDoc {
  return {
    ...doc,
    trees: without(doc.trees, hexes),
    props: without(doc.props, hexes),
    enemies: doc.enemies.filter((e) => !hexes.some((h) => e.patrol[0]?.col === h.col && e.patrol[0]?.row === h.row)),
  };
}

// ---------- paredes ----------

/** Ergue parede nos hexágonos (sem trocar portas: porta já é parede com passagem). */
export function addWalls(doc: MapDoc, hexes: readonly HexCoord[]): MapDoc {
  const free = hexes.filter((h) => inBounds(doc, h) && !doorAt(doc, h));
  const cleared = clearItems(doc, free);
  return { ...cleared, walls: uniq([...doc.walls, ...free]), plane: without(doc.plane, free) };
}

/** Derruba parede (e porta e janelas) nos hexágonos. */
export function removeWalls(doc: MapDoc, hexes: readonly HexCoord[]): MapDoc {
  const keys = new Set(hexes.map(hexKey));
  return {
    ...doc,
    walls: without(doc.walls, hexes),
    doors: without(doc.doors, hexes),
    windows: doc.windows.filter((w) => !keys.has(hexKey(w.a)) && !keys.has(hexKey(w.b))),
  };
}

/**
 * Leva um trecho reto de parede (com as portas e janelas dele) `delta` hexágonos para o lado:
 * numa fileira, anda nas fileiras; numa coluna, nas colunas. Se o trecho é um lado de um cômodo,
 * o cômodo cresce ou encolhe junto (`resizeRoom`).
 */
export function moveWallRun(doc: MapDoc, run: readonly HexCoord[], axis: 'row' | 'col', delta: number): MapDoc {
  if (!run.length || !delta) return doc;
  const room = doc.rooms.find((r) => run.every((h) => inRect(h, r.rect)));
  if (room) {
    const { cols, rows } = room.rect;
    const side =
      axis === 'row'
        ? run.every((h) => h.row === rows[0]) ? 'top' : run.every((h) => h.row === rows[1]) ? 'bottom' : null
        : run.every((h) => h.col === cols[0]) ? 'left' : run.every((h) => h.col === cols[1]) ? 'right' : null;
    const spansSide = side && run.length >= (axis === 'row' ? cols[1] - cols[0] + 1 : rows[1] - rows[0] + 1) - 1;
    if (side && spansSide) {
      const r: HexRect = { cols: [...cols], rows: [...rows] };
      if (side === 'top') r.rows[0] += delta;
      if (side === 'bottom') r.rows[1] += delta;
      if (side === 'left') r.cols[0] += delta;
      if (side === 'right') r.cols[1] += delta;
      return resizeRoom(doc, room.id, r);
    }
  }
  const shift = (h: HexCoord): HexCoord => (axis === 'row' ? { col: h.col, row: h.row + delta } : { col: h.col + delta, row: h.row });
  // divisória: as pontas no contorno do cômodo são do contorno e ficam onde estão
  const moving = room ? run.filter((h) => !onPerimeter(h, room.rect)) : [...run];
  const target = moving.map(shift);
  if (!moving.length || !target.every((h) => inBounds(doc, h) && (!room || (inRect(h, room.rect) && !onPerimeter(h, room.rect))))) return doc;
  const keys = new Set(moving.map(hexKey));
  const doors = doc.doors.filter((d) => keys.has(hexKey(d))).map((d) => ({ ...d, ...shift(d) }));
  const windows = doc.windows
    .filter((w) => keys.has(hexKey(w.a)) && keys.has(hexKey(w.b)))
    .map((w) => ({ ...w, a: shift(w.a), b: shift(w.b) }));
  const walls = moving.filter((h) => isWall(doc, h)).map(shift);
  let out = removeWalls(doc, moving);
  out = removeWalls(out, target);
  out = addWalls(out, walls);
  out = clearItems(out, doors);
  return { ...out, doors: [...out.doors, ...doors], windows: [...out.windows, ...windows] };
}

// ---------- cômodos ----------

const nextRoomId = (doc: MapDoc): string => {
  let n = doc.rooms.length + 1;
  while (doc.rooms.some((r) => r.id === `comodo-${n}`)) n++;
  return `comodo-${n}`;
};

/** Por que não dá para pôr um cômodo aqui (ou `null` se dá). */
export function checkRoom(doc: MapDoc, rect: HexRect, ignore?: string): string | null {
  if (rect.cols[1] - rect.cols[0] + 1 < MIN_ROOM || rect.rows[1] - rect.rows[0] + 1 < MIN_ROOM) {
    return `Cômodo pequeno demais (mínimo ${MIN_ROOM} × ${MIN_ROOM})`;
  }
  if (rect.cols[0] < 0 || rect.rows[0] < 0 || rect.cols[1] >= doc.cols || rect.rows[1] >= doc.rows) return 'Fora do mapa';
  const overlap = doc.rooms.find(
    (r) =>
      r.id !== ignore &&
      r.rect.cols[0] <= rect.cols[1] && rect.cols[0] <= r.rect.cols[1] &&
      r.rect.rows[0] <= rect.rows[1] && rect.rows[0] <= r.rect.rows[1],
  );
  return overlap ? 'Encosta em outro cômodo' : null;
}

/** Cômodo novo: parede no contorno e piso por dentro (árvores e objetos do contorno saem). */
export function addRoom(doc: MapDoc, rect: HexRect, kind: StructureKind = 'house'): MapDoc {
  if (checkRoom(doc, rect)) return doc;
  const id = nextRoomId(doc);
  let out: MapDoc = { ...doc, rooms: [...doc.rooms, { id, kind, rect }] };
  out = addWalls(out, perimeter(rect));
  out = { ...out, trees: without(out.trees, interior(rect)), plane: without(out.plane, perimeter(rect)) };
  return paintGround(out, [...perimeter(rect), ...interior(rect)], 'floor');
}

/** Tira o cômodo, as paredes, portas e janelas dele (os móveis ficam). */
export function removeRoom(doc: MapDoc, id: string): MapDoc {
  const room = doc.rooms.find((r) => r.id === id);
  if (!room) return doc;
  const inside = [...perimeter(room.rect), ...interior(room.rect)];
  return { ...removeWalls(doc, inside), rooms: doc.rooms.filter((r) => r.id !== id) };
}

export function setRoomKind(doc: MapDoc, id: string, kind: StructureKind): MapDoc {
  return { ...doc, rooms: doc.rooms.map((r) => (r.id === id ? { ...r, kind } : r)) };
}

const shiftRect = (r: HexRect, dc: number, dr: number): HexRect => ({
  cols: [r.cols[0] + dc, r.cols[1] + dc],
  rows: [r.rows[0] + dr, r.rows[1] + dr],
});

/** Leva o cômodo inteiro (paredes, portas, janelas, móveis e quem está dentro) para outro lugar. */
export function moveRoom(doc: MapDoc, id: string, dc: number, dr: number): MapDoc {
  const room = doc.rooms.find((r) => r.id === id);
  if (!room || (!dc && !dr)) return doc;
  const rect = shiftRect(room.rect, dc, dr);
  if (checkRoom(doc, rect, id)) return doc;
  const inOld = (h: HexCoord) => inRect(h, room.rect);
  const mv = <T extends HexCoord>(h: T): T => (inOld(h) ? { ...h, col: h.col + dc, row: h.row + dr } : h);
  const cells = [...perimeter(room.rect), ...interior(room.rect)];
  const oldGround = cells.map((h) => groundAt(doc, h));
  // o que estava no lugar de destino (fora do cômodo antigo) sai
  const dest = [...perimeter(rect), ...interior(rect)].filter((h) => !inOld(h));
  const destKeys = new Set(dest.map(hexKey));
  const clean = <T extends HexCoord>(list: readonly T[]) => list.filter((h) => inOld(h) || !destKeys.has(hexKey(h)));
  let out: MapDoc = {
    ...doc,
    rooms: doc.rooms.map((r) => (r.id === id ? { ...r, rect, fog: r.fog?.map((f) => ({ room: shiftRect(f.room, dc, dr), door: mv(f.door) })) } : r)),
    walls: clean(doc.walls).map(mv),
    doors: clean(doc.doors).map(mv),
    props: clean(doc.props).map(mv),
    trees: clean(doc.trees).filter((h) => !inOld(h)),
    plane: clean(doc.plane).filter((h) => !inOld(h)),
    windows: doc.windows.filter((w) => !destKeys.has(hexKey(w.a))).map((w) => (inOld(w.a) ? { ...w, a: mv(w.a), b: mv(w.b) } : w)),
    starts: doc.starts.map(mv),
    enemies: doc.enemies
      .filter((e) => !e.patrol[0] || inOld(e.patrol[0]) || !destKeys.has(hexKey(e.patrol[0])))
      .map((e) => (e.patrol[0] && inOld(e.patrol[0]) ? { ...e, patrol: e.patrol.map(mv), facing: e.facing && mv(e.facing) } : e)),
  };
  // chão: o lugar antigo fica com grama; o novo, com o chão que o cômodo tinha
  out = paintGround(out, cells, 'grass');
  cells.forEach((h, i) => (out = paintGround(out, [{ col: h.col + dc, row: h.row + dr }], oldGround[i])));
  return out;
}

/**
 * Muda o retângulo do cômodo: cada lado leva as suas portas e janelas para a nova posição, o
 * contorno que faltar vira parede e as divisórias que saírem do cômodo somem.
 */
export function resizeRoom(doc: MapDoc, id: string, rect: HexRect): MapDoc {
  const room = doc.rooms.find((r) => r.id === id);
  if (!room || checkRoom(doc, rect, id)) return doc;
  const old = room.rect;
  /** Onde um hexágono do contorno antigo vai parar no contorno novo (ou `null` se sai). */
  const project = (h: HexCoord): HexCoord | null => {
    let { col, row } = h;
    if (h.row === old.rows[0]) row = rect.rows[0];
    else if (h.row === old.rows[1]) row = rect.rows[1];
    if (h.col === old.cols[0]) col = rect.cols[0];
    else if (h.col === old.cols[1]) col = rect.cols[1];
    const p = { col, row };
    return onPerimeter(p, rect) ? p : null;
  };
  const oldPerimeter = perimeter(old);
  const keys = new Set(oldPerimeter.map(hexKey));
  const doors = doc.doors
    .filter((d) => keys.has(hexKey(d)))
    .map((d) => ({ d, p: project(d) }))
    .filter((x): x is { d: DocDoor; p: HexCoord } => !!x.p)
    .map(({ d, p }) => ({ ...d, ...p }));
  const windows = doc.windows
    .filter((w) => keys.has(hexKey(w.a)) && keys.has(hexKey(w.b)))
    .map((w) => ({ ...w, a: project(w.a), b: project(w.b) }))
    .filter((w): w is DocWindow => !!w.a && !!w.b);
  // divisórias de dentro: ficam as que caem dentro do novo retângulo
  const partitions = doc.walls.filter((h) => inRect(h, old) && !keys.has(hexKey(h)) && inRect(h, rect) && !onPerimeter(h, rect));
  const innerDoors = doc.doors.filter((d) => inRect(d, old) && !keys.has(hexKey(d)) && inRect(d, rect) && !onPerimeter(d, rect));
  let out = removeWalls(doc, [...oldPerimeter, ...interior(old)]);
  out = { ...out, rooms: out.rooms.map((r) => (r.id === id ? { ...r, rect } : r)) };
  const doorKeys = new Set(doors.map(hexKey));
  out = addWalls(out, [...perimeter(rect).filter((h) => !doorKeys.has(hexKey(h))), ...partitions]);
  out = clearItems(out, doors);
  out = { ...out, doors: [...out.doors, ...doors, ...innerDoors], windows: [...out.windows, ...windows.filter((w) => !doorKeys.has(hexKey(w.a)) && !doorKeys.has(hexKey(w.b)))] };
  out = { ...out, trees: without(out.trees, interior(rect)) };
  const newCells = [...perimeter(rect), ...interior(rect)].filter((h) => !inRect(h, old));
  return paintGround(out, newCells, 'floor');
}

// ---------- portas ----------

/** Por que não dá para pôr porta em `h` (ou `null`). */
export function checkDoor(doc: MapDoc, h: HexCoord): string | null {
  if (doorAt(doc, h)) return null;
  if (!isWall(doc, h)) return 'Porta vai numa parede';
  const room = roomAt(doc, h);
  if (!room) return 'Porta só em parede de cômodo';
  const r = room.rect;
  const corner = (h.col === r.cols[0] || h.col === r.cols[1]) && (h.row === r.rows[0] || h.row === r.rows[1]);
  if (corner) return 'Porta não vai no canto';
  return null;
}

/** Põe porta numa parede de cômodo (ou troca o jeito como ela começa). */
export function placeDoor(doc: MapDoc, h: HexCoord, spec: Omit<DocDoor, 'col' | 'row'> = {}): MapDoc {
  if (checkDoor(doc, h)) return doc;
  const door: DocDoor = { col: h.col, row: h.row, ...spec };
  return {
    ...doc,
    walls: without(doc.walls, [h]),
    doors: [...without(doc.doors, [h]), door],
    windows: doc.windows.filter((w) => hexKey(w.a) !== hexKey(h) && hexKey(w.b) !== hexKey(h)),
  };
}

export function setDoor(doc: MapDoc, h: HexCoord, spec: Omit<DocDoor, 'col' | 'row'>): MapDoc {
  return { ...doc, doors: doc.doors.map((d) => (d.col === h.col && d.row === h.row ? { col: d.col, row: d.row, ...spec } : d)) };
}

/** Tira a porta: `wall` fecha com parede; sem isso, fica o vão livre. */
export function removeDoor(doc: MapDoc, h: HexCoord, wall = true): MapDoc {
  if (!doorAt(doc, h)) return doc;
  const out = { ...doc, doors: without(doc.doors, [h]) };
  return wall ? { ...out, walls: [...out.walls, { col: h.col, row: h.row }] } : out;
}

// ---------- janelas ----------

/** Larguras de janela oferecidas (metros): um, dois ou três vãos de 80 cm. */
export const WINDOW_WIDTHS = [0.8, 1.6, 2.4] as const;

/** Por que não dá para pôr a janela entre `a` e `b` (ou `null`). */
export function checkWindow(doc: MapDoc, a: HexCoord, b: HexCoord): string | null {
  if (!isWall(doc, a) || !isWall(doc, b)) return 'Janela vai entre dois hexágonos de parede';
  const room = roomAt(doc, a);
  if (!room || !inRect(b, room.rect)) return 'Janela só em parede de cômodo';
  if (room.kind === 'hangar') return 'O hangar não tem janelas';
  const sameRow = a.row === b.row && Math.abs(a.col - b.col) === 1;
  const sameCol = a.col === b.col && Math.abs(a.row - b.row) === 1;
  if (!sameRow && !sameCol) return 'Os dois hexágonos precisam ser vizinhos na mesma parede';
  if (doc.windows.some((w) => windowCenterKey(w) === windowCenterKey({ a, b }))) return 'Já há janela aqui';
  return null;
}

const windowCenterKey = (w: Pick<DocWindow, 'a' | 'b'>): string =>
  `${(w.a.col + w.b.col) / 2},${(w.a.row + w.b.row) / 2}`;

export function placeWindow(doc: MapDoc, a: HexCoord, b: HexCoord, width?: number): MapDoc {
  if (checkWindow(doc, a, b)) return doc;
  const [p, q] = a.col < b.col || a.row < b.row ? [a, b] : [b, a];
  return { ...doc, windows: [...doc.windows, { a: { ...p }, b: { ...q }, ...(width ? { width } : {}) }] };
}

export const sameWindow = (w: DocWindow, v: DocWindow): boolean => windowCenterKey(w) === windowCenterKey(v);

export function setWindowWidth(doc: MapDoc, w: DocWindow, width: number): MapDoc {
  return { ...doc, windows: doc.windows.map((x) => (sameWindow(x, w) ? { ...x, width } : x)) };
}

export function removeWindow(doc: MapDoc, w: DocWindow): MapDoc {
  return { ...doc, windows: doc.windows.filter((x) => !sameWindow(x, w)) };
}

/** Janelas que encostam no hexágono. */
export const windowsAt = (doc: MapDoc, h: HexCoord): DocWindow[] =>
  doc.windows.filter((w) => hexKey(w.a) === hexKey(h) || hexKey(w.b) === hexKey(h));

// ---------- objetos ----------

/** Por que não dá para pôr objeto em `h` (ou `null`). */
/** O objeto a pôr (para `checkProp` saber a pegada). Sem isso, conta só o hexágono. */
export type PropDraft = Pick<DocProp, 'kind'> & Partial<ModelSpec> & { rot?: number };

/**
 * Por que o objeto não pode ir em `h` (ou `null`). Objeto que tranca confere a pegada inteira
 * (ver `propHexes`): paredes, portas, avião, personagens e outro objeto que tranca. O que já está
 * em `h` é trocado, e árvores debaixo saem.
 */
export function checkProp(doc: MapDoc, h: HexCoord, draft?: PropDraft): string | null {
  if (!inBounds(doc, h)) return 'Fora do mapa';
  if (isWall(doc, h) || doorAt(doc, h)) return 'Objeto não vai em parede nem porta';
  if (has(doc.plane, h)) return 'Embaixo do avião';
  if (startAt(doc, h) >= 0 || enemyAt(doc, h)) return 'Hexágono ocupado por personagem';
  const under = propCovering(doc, h);
  if (under && !(under.col === h.col && under.row === h.row)) return 'Em cima de outro objeto';
  if (!draft || !propBlocks(draft)) return null;
  const hexes = draftHexes(h, draft);
  if (hexes.length === 1) return null;
  if (hexes.some((x) => !inBounds(doc, x))) return 'Objeto saindo do mapa';
  if (hexes.some((x) => isWall(doc, x) || doorAt(doc, x))) return 'Objeto em cima de parede ou porta';
  if (hexes.some((x) => has(doc.plane, x))) return 'Embaixo do avião';
  if (hexes.some((x) => startAt(doc, x) >= 0 || enemyAt(doc, x))) return 'Personagem debaixo do objeto';
  const keys = new Set(hexes.map(hexKey));
  const other = doc.props.find((p) => !(p.col === h.col && p.row === h.row) && propBlocks(p) && propHexes(p).some((x) => keys.has(hexKey(x))));
  if (other) return 'Em cima de outro objeto';
  return null;
}

/** A pegada do objeto ainda não posto (ver `propHexes`). */
export function draftHexes(h: HexCoord, draft: PropDraft): HexCoord[] {
  return propHexes({ ...draft, col: h.col, row: h.row });
}

export function placeProp(doc: MapDoc, h: HexCoord, kind: PropKind, rot = 0, model?: ModelSpec): MapDoc {
  if (kind === 'model' && !model?.url) return doc;
  if (checkProp(doc, h, { kind, rot, ...model })) return doc;
  const prop: DocProp = { col: h.col, row: h.row, kind, ...(rot ? { rot } : {}), ...(kind === 'model' ? cleanModel(model!) : {}) };
  // as árvores debaixo do objeto (da pegada inteira, se ele tranca) saem
  return { ...doc, trees: without(doc.trees, propHexes(prop)), props: [...without(doc.props, [h]), prop] };
}

export const normalizeRot = (deg: number): number => ((Math.round(deg) % 360) + 360) % 360;

export function rotateProp(doc: MapDoc, h: HexCoord, by = 30): MapDoc {
  return {
    ...doc,
    props: doc.props.map((p) => {
      if (p.col !== h.col || p.row !== h.row) return p;
      const rot = normalizeRot((p.rot ?? 0) + by);
      const { rot: _, ...rest } = p;
      return rot ? { ...rest, rot } : rest;
    }),
  };
}

/** Troca o tipo de um objeto do jogo (um arquivo 3D troca de arquivo por `setPropModel`). */
export function setPropKind(doc: MapDoc, h: HexCoord, kind: Exclude<PropKind, 'model'>): MapDoc {
  return {
    ...doc,
    props: doc.props.map((p) => (p.col === h.col && p.row === h.row ? { col: p.col, row: p.row, kind, ...(p.rot ? { rot: p.rot } : {}) } : p)),
  };
}

const cleanModel = (m: ModelSpec): ModelSpec => ({
  url: m.url,
  ...(m.scale && m.scale !== 1 ? { scale: Math.round(m.scale * 100) / 100 } : {}),
  ...(m.blocks ? { blocks: m.blocks } : {}),
  ...(m.size ? { size: [round2(m.size[0]), round2(m.size[1])] as [number, number] } : {}),
});

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Grava o tamanho medido nos objetos de arquivo 3D que ainda não têm (`sizes`: endereço →
 * `[x, z]` em metros). Devolve o mesmo documento quando não há o que gravar.
 */
export function fillModelSizes(doc: MapDoc, sizes: ReadonlyMap<string, [number, number]>): MapDoc {
  let changed = false;
  const props = doc.props.map((p) => {
    if (p.kind !== 'model' || p.size || !p.url) return p;
    const size = sizes.get(p.url);
    if (!size) return p;
    changed = true;
    return { ...p, ...cleanModel({ url: p.url, scale: p.scale, blocks: p.blocks, size }) };
  });
  return changed ? { ...doc, props } : doc;
}

/** Muda o arquivo, a escala ou o bloqueio de um objeto de arquivo 3D. */
export function setPropModel(doc: MapDoc, h: HexCoord, patch: Partial<ModelSpec>): MapDoc {
  return {
    ...doc,
    props: doc.props.map((p) => {
      if (p.col !== h.col || p.row !== h.row || p.kind !== 'model') return p;
      // outro arquivo, outro tamanho: o construtor mede de novo
      const size = patch.url && patch.url !== p.url ? undefined : p.size;
      const m = { url: p.url!, scale: p.scale, blocks: p.blocks, size, ...patch };
      return { col: p.col, row: p.row, kind: 'model' as const, ...(p.rot ? { rot: p.rot } : {}), ...cleanModel(m) };
    }),
  };
}

export function removeProp(doc: MapDoc, h: HexCoord): MapDoc {
  return { ...doc, props: without(doc.props, [h]) };
}

export function moveProp(doc: MapDoc, from: HexCoord, to: HexCoord): MapDoc {
  const p = propAt(doc, from);
  if (!p || (from.col === to.col && from.row === to.row)) return doc;
  const rest = removeProp(doc, from);
  const model = p.kind === 'model' ? { url: p.url!, scale: p.scale, blocks: p.blocks, size: p.size } : undefined;
  return placeProp(rest, to, p.kind, p.rot ?? 0, model);
}

// ---------- personagens ----------

/** Por que um personagem não pode ficar em `h` (ou `null`). */
export function checkStand(doc: MapDoc, h: HexCoord): string | null {
  if (!inBounds(doc, h)) return 'Fora do mapa';
  if (isWall(doc, h) || has(doc.trees, h) || has(doc.plane, h)) return 'Hexágono bloqueado';
  const prop = propCovering(doc, h);
  if (prop && propBlocks(prop)) return 'Em cima de um objeto';
  return null;
}

export function setStart(doc: MapDoc, index: number, h: HexCoord): MapDoc {
  if (checkStand(doc, h) || enemyAt(doc, h)) return doc;
  const other = startAt(doc, h);
  const starts = doc.starts.map((s) => ({ ...s }));
  if (other >= 0 && other !== index) starts[other] = { ...doc.starts[index] };
  starts[index] = { col: h.col, row: h.row };
  return { ...doc, starts };
}

/** Modelos de inimigo oferecidos (chave de `MODELS`, nome e classe de NPC). */
export const ENEMY_TEMPLATES = [
  { model: 'garimpeiro', name: 'Garimpeiro', npc: 'garimpeiro' },
  { model: 'garimpeiroPa', name: 'Garimpeiro da pá', npc: 'garimpeiro' },
  { model: 'piloto', name: 'Piloto', npc: 'piloto' },
  { model: 'garimpeiro', name: 'Segurança', npc: 'seguranca' },
  { model: 'garimpeiro', name: 'Caseiro', npc: 'caseiro' },
] as const;

const nextEnemyId = (doc: MapDoc, base: string): string => {
  const slug = docId(base).replace(/^estudio-/, '');
  let n = 1;
  while (doc.enemies.some((e) => e.id === `${slug}-${n}`)) n++;
  return `${slug}-${n}`;
};

export function placeEnemy(doc: MapDoc, h: HexCoord, template: { model: string; name: string; npc?: string }): MapDoc {
  if (checkStand(doc, h) || enemyAt(doc, h) || startAt(doc, h) >= 0) return doc;
  const enemy: DocEnemy = {
    id: nextEnemyId(doc, template.name),
    name: template.name,
    model: template.model,
    ...(template.npc ? { npc: template.npc } : {}),
    patrol: [{ col: h.col, row: h.row }],
  };
  return { ...doc, enemies: [...doc.enemies, enemy] };
}

export function updateEnemy(doc: MapDoc, id: string, patch: Partial<DocEnemy>): MapDoc {
  return { ...doc, enemies: doc.enemies.map((e) => (e.id === id ? dropUndefined({ ...e, ...patch }) : e)) };
}

function dropUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

export function removeEnemy(doc: MapDoc, id: string): MapDoc {
  return { ...doc, enemies: doc.enemies.filter((e) => e.id !== id) };
}

/** Leva o inimigo (a rota inteira anda junto, e o "olhando para" também). */
export function moveEnemy(doc: MapDoc, id: string, to: HexCoord): MapDoc {
  const e = doc.enemies.find((x) => x.id === id);
  if (!e || checkStand(doc, to) || (enemyAt(doc, to) && enemyAt(doc, to) !== e) || startAt(doc, to) >= 0) return doc;
  const dc = to.col - e.patrol[0].col;
  const dr = to.row - e.patrol[0].row;
  const mv = (h: HexCoord) => ({ col: h.col + dc, row: h.row + dr });
  return updateEnemy(doc, id, {
    patrol: e.patrol.map(mv),
    facing: e.facing && mv(e.facing),
    // a área de vaguear é do lugar, não do inimigo: fica onde está se ele continua dentro dela
    wander: e.wander && (inRect(to, e.wander) ? e.wander : wanderZoneAt(doc, to)),
  });
}

/** Como o inimigo se mexe: parado (vigia), numa rota de ida e volta, ou vagueando por uma área. */
export type EnemyMove = 'parado' | 'rota' | 'vagueia';

export const enemyMove = (e: Pick<DocEnemy, 'patrol' | 'wander'>): EnemyMove =>
  e.wander ? 'vagueia' : e.patrol.length > 1 ? 'rota' : 'parado';

/** Quantos passos em volta vagueia quem está fora de cômodo. */
export const WANDER_RADIUS = 4;

/**
 * Área de vaguear de quem está em `h`: o lado de dentro do cômodo (sem o contorno); fora de
 * cômodo, um quadrado de `WANDER_RADIUS` passos em volta, cortado na borda do mapa.
 */
export function wanderZoneAt(doc: MapDoc, h: HexCoord): WanderZone {
  const room = roomAt(doc, h);
  if (room) {
    const { cols, rows } = room.rect;
    return { cols: [cols[0] + 1, cols[1] - 1], rows: [rows[0] + 1, rows[1] - 1] };
  }
  const r = WANDER_RADIUS;
  return {
    cols: [Math.max(0, h.col - r), Math.min(doc.cols - 1, h.col + r)],
    rows: [Math.max(0, h.row - r), Math.min(doc.rows - 1, h.row + r)],
  };
}

/**
 * Troca o jeito de andar. Parado fica só com o primeiro ponto; rota guarda os pontos que já
 * tinha (os novos entram pela ferramenta Rota); vagueia ganha a área do lugar onde está. Vigia só
 * vale parado.
 */
export function setEnemyMove(doc: MapDoc, id: string, move: EnemyMove): MapDoc {
  const e = doc.enemies.find((x) => x.id === id);
  if (!e) return doc;
  const start = e.patrol[0];
  if (move === 'parado') return updateEnemy(doc, id, { patrol: [start], wander: undefined });
  if (move === 'rota') return updateEnemy(doc, id, { wander: undefined, vigia: undefined });
  return updateEnemy(doc, id, { patrol: [start], wander: wanderZoneAt(doc, start), vigia: undefined });
}

/**
 * Ponto de rota: toque num ponto da rota tira (menos o primeiro, que é onde começa); em outro
 * hexágono livre, põe no fim. Ter rota tira o vaguear e o vigia.
 */
export function toggleWaypoint(doc: MapDoc, id: string, h: HexCoord): MapDoc {
  const e = doc.enemies.find((x) => x.id === id);
  if (!e) return doc;
  const i = e.patrol.findIndex((p) => p.col === h.col && p.row === h.row);
  if (i === 0) return doc;
  if (i > 0) return updateEnemy(doc, id, { patrol: e.patrol.filter((_, j) => j !== i) });
  if (checkStand(doc, h)) return doc;
  return updateEnemy(doc, id, { patrol: [...e.patrol, { col: h.col, row: h.row }], wander: undefined, vigia: undefined });
}

/** Leva um ponto da rota (não o primeiro: esse anda com o inimigo inteiro). */
export function moveWaypoint(doc: MapDoc, id: string, index: number, to: HexCoord): MapDoc {
  const e = doc.enemies.find((x) => x.id === id);
  if (!e || index <= 0 || index >= e.patrol.length || checkStand(doc, to)) return doc;
  return updateEnemy(doc, id, { patrol: e.patrol.map((p, j) => (j === index ? { col: to.col, row: to.row } : p)) });
}

// ---------- apagar ----------

/**
 * Borracha: tira a coisa de cima do hexágono, uma por vez (inimigo, objeto, janela, porta,
 * parede, árvore, avião). Porta apagada vira vão livre.
 */
export function eraseAt(doc: MapDoc, h: HexCoord): MapDoc {
  const e = enemyAt(doc, h);
  if (e) return removeEnemy(doc, e.id);
  const p = propCovering(doc, h);
  if (p) return removeProp(doc, p);
  const w = windowsAt(doc, h)[0];
  if (w) return removeWindow(doc, w);
  if (doorAt(doc, h)) return removeDoor(doc, h, false);
  if (isWall(doc, h)) return removeWalls(doc, [h]);
  if (has(doc.trees, h)) return setTrees(doc, [h], false);
  if (has(doc.plane, h)) return { ...doc, plane: without(doc.plane, [h]) };
  return doc;
}

// ---------- mapa ----------

/** Muda o tamanho do mapa (corta o que sair; o que entrar é grama). */
export function resizeDoc(doc: MapDoc, cols: number, rows: number): MapDoc {
  cols = Math.max(4, Math.min(200, Math.round(cols)));
  rows = Math.max(4, Math.min(200, Math.round(rows)));
  const fits = (h: HexCoord) => h.col < cols && h.row < rows;
  const ground = Array.from({ length: rows }, (_, r) => (doc.ground[r] ?? '').slice(0, cols).padEnd(cols, 'g'));
  return {
    ...doc,
    cols,
    rows,
    ground,
    trees: doc.trees.filter(fits),
    walls: doc.walls.filter(fits),
    doors: doc.doors.filter(fits),
    windows: doc.windows.filter((w) => fits(w.a) && fits(w.b)),
    rooms: doc.rooms.filter((r) => r.rect.cols[1] < cols && r.rect.rows[1] < rows),
    props: doc.props.filter(fits),
    plane: doc.plane.filter(fits),
    starts: doc.starts.map((s) => (fits(s) ? s : { col: Math.min(s.col, cols - 1), row: Math.min(s.row, rows - 1) })),
    enemies: doc.enemies.filter((e) => e.patrol.every(fits)),
  };
}

export function renameDoc(doc: MapDoc, name: string): MapDoc {
  return { ...doc, name };
}

/** Id de fase oficial de um mapa do Estúdio: o id sem o `estudio-` (é o nome do JSON exportado). */
export const officialId = (id: string): string => id.replace(/^estudio-/, '') || id;

/** Muda a linha de baixo do título e o número da fase (vazio/0 tira). */
export function setDocInfo(doc: MapDoc, info: { subtitle?: string; phase?: number }): MapDoc {
  const { subtitle: _s, phase: _p, ...rest } = doc;
  const subtitle = (info.subtitle ?? doc.subtitle ?? '').trim();
  const phase = info.phase !== undefined ? info.phase : doc.phase;
  return {
    ...rest,
    ...(subtitle ? { subtitle } : {}),
    ...(phase && phase > 0 ? { phase: Math.round(phase) } : {}),
  } as MapDoc;
}

/**
 * Lê um documento de JSON (arquivo importado, `localStorage`): confere o formato e completa o que
 * faltar. Lança erro com a explicação se não for um mapa.
 */
export function parseDoc(json: unknown): MapDoc {
  const o = (typeof json === 'string' ? JSON.parse(json) : json) as Partial<MapDoc>;
  if (!o || typeof o !== 'object') throw new Error('Não é um mapa');
  if (typeof o.cols !== 'number' || typeof o.rows !== 'number') throw new Error('Mapa sem tamanho (cols, rows)');
  if (!Array.isArray(o.ground) || o.ground.length !== o.rows) throw new Error('Chão (ground) não bate com o tamanho');
  if ((o.version ?? 1) > MAP_DOC_VERSION) throw new Error('Mapa de uma versão mais nova do Estúdio');
  const name = typeof o.name === 'string' && o.name ? o.name : 'Mapa sem nome';
  return {
    version: MAP_DOC_VERSION,
    id: typeof o.id === 'string' && o.id ? o.id : docId(name),
    name,
    ...(typeof o.subtitle === 'string' && o.subtitle ? { subtitle: o.subtitle } : {}),
    ...(typeof o.phase === 'number' && o.phase > 0 ? { phase: o.phase } : {}),
    cols: o.cols,
    rows: o.rows,
    ground: o.ground.map((l) => String(l).slice(0, o.cols).padEnd(o.cols!, 'g')),
    trees: o.trees ?? [],
    walls: o.walls ?? [],
    doors: o.doors ?? [],
    windows: o.windows ?? [],
    rooms: o.rooms ?? [],
    props: o.props ?? [],
    plane: o.plane ?? [],
    starts: o.starts ?? [],
    enemies: o.enemies ?? [],
    ...(o.mission ? { mission: o.mission } : {}),
    ...(o.extras ? { extras: o.extras } : {}),
  };
}
