/**
 * Montagem pura da partida: o `GameState` inicial e o `World` de um mapa, a partir do id do
 * mapa, da escalação (os pontos da ficha de cada agente) e do Capitão. É o mesmo que a tela do
 * jogo faz hoje em `initialCore()`, `initialEnemies()` e `initialDoors()`, sem Angular: o
 * servidor monta a sala com isto, e a tela pode passar a usar quando migrar.
 *
 * Além do `World` do motor, a partida precisa de algumas coisas fixas do mapa para resolver as
 * intenções (`intent.ts`): o que dá para queimar, os esconderijos, o quadro de chaves e os
 * objetivos. Elas viajam juntas em `MatchWorld`.
 */
import { classBaseStats, classOf } from '../agent-class';
import type { Burnable } from '../burn';
import { spawnDoors } from '../door';
import { spawnEnemy } from '../enemies';
import { hasRunner } from '../runner-maps';
import { hexKey } from '../hex';
import { CHARACTERS, GameMap, blockedHexes, findMap, lowCoverHexes, playArea } from '../maps';
import type { Objective } from '../mission';
import type { KeyPanel } from '../plane';
import type { HiddenItem } from '../search';
import {
  Loadout,
  STAT_KEYS,
  STAT_RULES,
  Stats,
  ZERO_STATS,
  freePoints,
  sheetStats,
} from '../stats';
import { GameState, World, initialGameState } from './state';
import type { MapMachine } from '../machine';

/** Ordem fixa da equipe (a vez segue esta ordem): Helena, Davi, Iara. */
export const TEAM: readonly string[] = CHARACTERS.map((c) => c.id);

/** O `World` do motor mais o que é fixo no mapa e as intenções precisam conferir. */
export interface MatchWorld extends World {
  readonly mapId: string;
  /** O que a equipe pode queimar (o avião tem `inspect`: queima pelo menu dele). */
  readonly burnables: readonly Burnable[];
  /** Esconderijos (a arma no armário…). */
  readonly hidden: readonly HiddenItem[];
  /** Quadro de chaves com a chave do avião, se o mapa tem. */
  readonly keyPanel: KeyPanel | null;
  /** Objetivos da missão (decidem se dá para encerrar a operação). */
  readonly objectives: readonly Objective[];
  /** Máquinas do garimpo (a retroescavadeira): entra-se na cabine delas. */
  readonly machines: readonly MapMachine[];
}

/** O que a sala de espera decide antes de começar. */
export interface MatchSetup {
  readonly mapId: string;
  /** Pontos da ficha de cada agente (sem entrada: nenhum ponto distribuído). */
  readonly points?: Readonly<Record<string, Stats>>;
  /** O Capitão da equipe (`null`: ninguém). */
  readonly captain?: string | null;
}

/** O que é fixo no mapa, como o motor e as intenções precisam (montado uma vez por partida). */
export function buildWorld(map: GameMap): MatchWorld {
  return {
    mapId: map.id,
    area: playArea(map),
    blocked: blockedHexes(map),
    lowCover: lowCoverHexes(map),
    roomWalls: new Set(map.walls.map(hexKey)),
    structures: (map.structures ?? []).map((st) => st.rect),
    mapDoors: map.doors ?? [],
    chase: hasRunner(map.id),
    burnables: map.burnables ?? [],
    hidden: map.hidden ?? [],
    keyPanel: map.keyPanel ?? null,
    objectives: map.objectives ?? [],
    machines: map.machines ?? [],
  };
}

/**
 * Por que os pontos da ficha não valem, ou `null` se valem: inteiros, nenhum negativo, sem
 * gastar mais que os pontos livres e sem passar do máximo com a base da classe.
 */
export function pointsProblem(points: unknown, base: Stats = ZERO_STATS): string | null {
  if (!points || typeof points !== 'object') return 'ficha inválida';
  const p = points as Record<string, unknown>;
  for (const k of Object.keys(p)) {
    if (!STAT_KEYS.includes(k as never)) return `atributo desconhecido: ${k}`;
  }
  for (const k of STAT_KEYS) {
    const v = p[k] ?? 0;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) return `pontos inválidos em ${k}`;
    if (base[k] + v > STAT_RULES.max) return `${k} passa do máximo`;
  }
  return freePoints(normalizePoints(p)) < 0 ? 'pontos demais na ficha' : null;
}

/** Os pontos com todos os atributos (o que faltar vale 0). */
export const normalizePoints = (points: Readonly<Record<string, unknown>> | undefined): Stats =>
  Object.fromEntries(
    STAT_KEYS.map((k) => [k, typeof points?.[k] === 'number' ? points[k] : 0]),
  ) as Stats;

/** Atributos em campo do agente: base da classe + pontos da ficha (como `RosterService.loadout`). */
export const loadoutFromPoints = (
  id: string,
  points: Stats | undefined,
  captain: string | null,
): Loadout => ({
  attributes: sheetStats(points ?? ZERO_STATS, classBaseStats(classOf(id, captain))),
});

/** O estado do começo da partida nesse mapa, com essa escalação. */
export function initialMatchState(
  map: GameMap,
  points: Readonly<Record<string, Stats>> = {},
  captain: string | null = null,
): GameState {
  return initialGameState({
    order: TEAM,
    positions: Object.fromEntries(
      TEAM.map((id, i) => [id, { ...(map.starts[i] ?? { col: 0, row: 0 }) }]),
    ),
    enemies: map.enemies.map(spawnEnemy),
    loadouts: Object.fromEntries(
      TEAM.map((id) => [id, loadoutFromPoints(id, points[id], captain)]),
    ),
    captain,
    doors: Object.fromEntries(spawnDoors(map.doors ?? [], map.doorStates)),
  });
}

/**
 * Monta a partida inteira: estado inicial e mundo. Devolve o motivo se não der (mapa
 * desconhecido ou indisponível, ficha inválida, Capitão que não é da equipe).
 */
export function setupMatch(
  setup: MatchSetup,
): { state: GameState; world: MatchWorld } | { error: string } {
  const map = findMap(setup.mapId);
  if (!map || !map.available) return { error: `mapa desconhecido: ${setup.mapId}` };
  const captain = setup.captain ?? null;
  if (captain !== null && !TEAM.includes(captain))
    return { error: `capitão desconhecido: ${captain}` };
  const points: Record<string, Stats> = {};
  for (const [id, p] of Object.entries(setup.points ?? {})) {
    if (!TEAM.includes(id)) return { error: `agente desconhecido: ${id}` };
    const why = pointsProblem(p, classBaseStats(classOf(id, captain)));
    if (why) return { error: `${id}: ${why}` };
    points[id] = normalizePoints(p);
  }
  return { state: initialMatchState(map, points, captain), world: buildWorld(map) };
}
