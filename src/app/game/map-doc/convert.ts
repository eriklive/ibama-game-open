/**
 * Documento do Estúdio ⇄ `GameMap` da partida. Puro (sem three.js): o construtor usa para jogar o
 * mapa e para importar os mapas do código (`MAPS`) como ponto de partida.
 */
import type { DoorSpec } from '../door';
import { HexCoord, hexKey } from '../hex';
import type { CoverKind, GameMap, Ground, MapModel, Structure } from '../maps';
import { MODELS, ModelDef } from '../model-catalog';
import { openWorld } from '../world';
import { MapMachine, machineBurnables } from '../machine';
import { DocEnemy, DocRoom, DocWindow, GROUND_CODE, MAP_DOC_VERSION, MapDoc, groundAt, inRect } from './map-doc';

const plain = ({ col, row }: HexCoord): HexCoord => ({ col, row });

const modelByKey = (key: string | undefined): ModelDef | undefined =>
  key ? (MODELS as Record<string, ModelDef>)[key] : undefined;

const keyOfModel = (model: ModelDef | undefined): string | undefined =>
  model ? Object.entries(MODELS).find(([, m]) => m.url === model.url)?.[0] : undefined;

/** Janelas de um cômodo: as que têm as duas pontas dentro dele. */
const windowsOf = (room: DocRoom, windows: readonly DocWindow[]): [HexCoord, HexCoord, number?][] =>
  windows
    .filter((w) => inRect(w.a, room.rect) && inRect(w.b, room.rect))
    .map((w) => (w.width ? [plain(w.a), plain(w.b), w.width] : [plain(w.a), plain(w.b)]));

/** Monta o `GameMap` que a partida joga a partir do documento. */
export function toGameMap(doc: MapDoc): GameMap {
  const ground = new Map<string, Ground>();
  for (let row = 0; row < doc.rows; row++) {
    for (let col = 0; col < doc.cols; col++) ground.set(hexKey({ col, row }), groundAt(doc, { col, row }));
  }
  const doorStates: Record<string, DoorSpec> = {};
  for (const d of doc.doors) {
    if (d.state) doorStates[hexKey(d)] = { state: d.state, ...(d.lock !== undefined ? { lock: d.lock } : {}) };
  }
  const structures: Structure[] = doc.rooms.map((room) => {
    const windows = windowsOf(room, doc.windows);
    return {
      kind: room.kind,
      rect: { cols: [...room.rect.cols], rows: [...room.rect.rows] },
      ...(windows.length ? { windows } : {}),
      ...(room.fog?.length ? { fog: room.fog } : {}),
    };
  });
  const enemies = doc.enemies.map((e) => {
    const { model, ...rest } = e;
    const def = modelByKey(model);
    return { ...rest, ...(def ? { model: def } : {}) };
  });
  const models: MapModel[] = doc.props
    .filter((p) => p.kind === 'model' && p.url)
    .map((p) => ({
      col: p.col,
      row: p.row,
      url: p.url!,
      ...(p.rot ? { rot: p.rot } : {}),
      ...(p.scale ? { scale: p.scale } : {}),
      ...(p.blocks ? { blocks: p.blocks } : {}),
      ...(p.size ? { size: [p.size[0], p.size[1]] as [number, number] } : {}),
    }));
  // máquinas: o id sai do hexágono do meio (fica igual entre um "Jogar" e outro)
  const machines: MapMachine[] = doc.props
    .filter((p) => p.kind === 'retro')
    .map((p) => ({ id: `retro-${p.col}-${p.row}`, kind: 'retroescavadeira' as const, col: p.col, row: p.row, ...(p.rot ? { rot: p.rot } : {}) }));
  const parts = {
    cols: doc.cols,
    rows: doc.rows,
    walls: doc.walls.map(plain),
    doors: doc.doors.map(plain),
    trees: doc.trees.map(plain),
    ground,
    plane: doc.plane.map(plain),
    cover: doc.props
      .filter((p) => p.kind !== 'fuel' && p.kind !== 'model' && p.kind !== 'retro')
      .map((p) => ({ col: p.col, row: p.row, kind: p.kind as CoverKind, ...(p.rot ? { rot: p.rot } : {}) })),
    props: doc.props.filter((p) => p.kind === 'fuel').map((p) => ({ col: p.col, row: p.row, ...(p.rot ? { rot: p.rot } : {}) })),
    ...(models.length ? { models } : {}),
    ...(machines.length ? { machines } : {}),
  };
  const world = doc.mission ? openWorld(parts, { center: doc.mission.center, radius: doc.mission.radius }, doc.mission.margin) : parts;
  const extras = doc.extras as Partial<GameMap> | undefined;
  // os pontos de queima das máquinas entram nos alvos (os do mapa original continuam)
  const burnables = [...(extras?.burnables ?? []).filter((b) => !b.machine), ...machines.flatMap(machineBurnables)];
  return {
    ...extras,
    ...world,
    ...(burnables.length ? { burnables } : {}),
    id: doc.id,
    name: doc.name,
    subtitle: doc.subtitle ?? 'Mapa do Estúdio',
    ...(doc.phase ? { phase: doc.phase } : {}),
    available: true,
    starts: doc.starts.map(plain),
    doorStates,
    structures,
    enemies,
  };
}

/** Campos do `GameMap` que viram parte do documento (o resto vai para `extras`). */
const OWN_FIELDS = new Set([
  'id', 'name', 'subtitle', 'cols', 'rows', 'available', 'phase', 'starts', 'walls', 'doors', 'doorStates', 'trees',
  'ground', 'cover', 'props', 'models', 'machines', 'plane', 'structures', 'enemies', 'mission', 'world',
]);

/**
 * Documento a partir de um mapa do jogo (para editar uma cópia dele). Só o retângulo desenhado
 * entra; a mata do mundo em volta (`world`) volta a ser gerada pela missão.
 */
export function fromGameMap(map: GameMap, id = `estudio-${map.id}`): MapDoc {
  const inside = (h: HexCoord) => h.col >= 0 && h.row >= 0 && h.col < map.cols && h.row < map.rows;
  const ground = Array.from({ length: map.rows }, (_, row) =>
    Array.from({ length: map.cols }, (_, col) => GROUND_CODE[map.ground?.get(hexKey({ col, row })) ?? 'grass']).join(''),
  );
  const rooms: DocRoom[] = (map.structures ?? []).map((st, i) => ({
    id: `comodo-${i + 1}`,
    kind: st.kind,
    rect: { cols: [...st.rect.cols], rows: [...st.rect.rows] },
    ...(st.fog?.length ? { fog: st.fog } : {}),
  }));
  const windows: DocWindow[] = (map.structures ?? []).flatMap((st) =>
    (st.windows ?? []).map(([a, b, width]) => ({ a: plain(a), b: plain(b), ...(width ? { width } : {}) })),
  );
  const enemies: DocEnemy[] = map.enemies.map((e) => {
    const { model, ...rest } = e;
    const key = keyOfModel(model);
    return { ...rest, ...(key ? { model: key } : {}) };
  });
  const extras = Object.fromEntries(
    Object.entries(map)
      .filter(([k]) => !OWN_FIELDS.has(k))
      // os pontos de queima das máquinas voltam a sair delas (`toGameMap`)
      .map(([k, v]) => [k, k === 'burnables' ? (v as GameMap['burnables'])!.filter((b) => !b.machine) : v])
      .filter(([k, v]) => k !== 'burnables' || (v as unknown[]).length),
  );
  return {
    version: MAP_DOC_VERSION,
    id,
    name: map.name,
    ...(map.subtitle ? { subtitle: map.subtitle } : {}),
    ...(map.phase ? { phase: map.phase } : {}),
    cols: map.cols,
    rows: map.rows,
    ground,
    trees: (map.trees ?? []).filter(inside).map(plain),
    walls: map.walls.filter(inside).map(plain),
    doors: (map.doors ?? []).filter(inside).map((d) => ({ ...plain(d), ...(map.doorStates?.[hexKey(d)] ?? {}) })),
    windows,
    rooms,
    props: [
      ...(map.cover ?? []).map((c) => ({ col: c.col, row: c.row, kind: c.kind, ...(c.rot ? { rot: c.rot } : {}) })),
      ...(map.props ?? []).map((p) => ({ col: p.col, row: p.row, kind: 'fuel' as const, ...(p.rot ? { rot: p.rot } : {}) })),
      ...(map.models ?? []).map((m) => ({ ...m, kind: 'model' as const })),
      ...(map.machines ?? []).map((m) => ({ col: m.col, row: m.row, kind: 'retro' as const, ...(m.rot ? { rot: m.rot } : {}) })),
    ],
    plane: (map.plane ?? []).map(plain),
    starts: map.starts.map(plain),
    enemies,
    ...(map.mission
      ? { mission: { center: plain(map.mission.center), radius: map.mission.radius, margin: (map.world?.radius ?? map.mission.radius) - map.mission.radius } }
      : {}),
    ...(Object.keys(extras).length ? { extras: JSON.parse(JSON.stringify(extras)) } : {}),
  };
}
