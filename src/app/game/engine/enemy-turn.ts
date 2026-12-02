/**
 * Turno inimigo no motor: cada inimigo que age vira **uma** ação já resolvida (o caminho
 * inteiro, quem ele avistou e em que passo, se fugiu do mapa). Primeiro o motor decide,
 * depois a tela anima; nada depende da animação.
 *
 * As regras (rota, cone de visão, fuga para a borda) continuam em `../enemies.ts`; aqui elas
 * são aplicadas ao `GameState`. A perseguição, que pode acontecer no meio do turno inimigo,
 * ainda é animada e decidida no componente (ver `docs/multiplayer.md`); o que ela deixa na rodada
 * (quem já correu, quem foi agarrado) já é do motor: `enemyRan`, `enemyCaught`, `endEnemyTurn`.
 */
import {
  ENEMY_RULES,
  EnemyState,
  facingBetween,
  isBorder,
  onBoard,
  planFlee,
  planPatrol,
  spotted,
} from '../enemies';
import { HexCoord, hexKey } from '../hex';
import { GameState, World, findEnemy, isHex, sightBlockers, solidOf } from './state';
import { stepByStep } from './turn';

/** O que um inimigo avistou: o agente e onde ele estava (o inimigo vira para lá). */
export interface Sighting {
  readonly agent: string;
  readonly at: HexCoord;
}

export type EnemyAction =
  /**
   * Trecho de patrulha: anda `path` (pode ser vazio: caminho bloqueado), atualiza a rota e,
   * se avistou alguém no último passo, entra em alerta virado para ele.
   */
  | {
      readonly type: 'enemyPatrol';
      readonly enemy: string;
      readonly path: readonly HexCoord[];
      readonly waypoint: number;
      readonly dir: 1 | -1;
      readonly target?: HexCoord;
      readonly spotted?: Sighting;
    }
  /** Fuga rumo à borda: anda `path`; `fled` se terminou na borda e saiu do mapa. */
  | {
      readonly type: 'enemyFlee';
      readonly enemy: string;
      readonly path: readonly HexCoord[];
      readonly cornered: boolean;
      readonly fled: boolean;
    }
  /** Um inimigo em patrulha avistou um agente (que andou para dentro do cone, por exemplo). */
  | { readonly type: 'spot'; readonly enemy: string; readonly agent: string; readonly at: HexCoord }
  /** Um suspeito em alerta já correu nesta rodada (não corre de novo no turno inimigo). */
  | { readonly type: 'enemyRan'; readonly enemy: string }
  /** Agarrado na perseguição: se rende, abalado, virado para quem o pegou. */
  | { readonly type: 'enemyCaught'; readonly enemy: string; readonly facing: number }
  /**
   * Fim do turno inimigo: o "abalado" passa (menos para quem foi agarrado nesta rodada) e a
   * rodada da perseguição zera.
   */
  | { readonly type: 'endEnemyTurn' }
  /**
   * TRANSITÓRIO: muda um inimigo direto. Usado pelos sistemas que ainda não migraram para o
   * motor (abordagem, perseguição, interrogatório, casos de teste) e some quando eles migrarem.
   */
  | {
      readonly type: 'patchEnemy';
      readonly enemy: string;
      readonly patch: Partial<Omit<EnemyState, 'id'>>;
    };

export const ENEMY_ACTIONS: ReadonlySet<string> = new Set<EnemyAction['type']>([
  'enemyPatrol',
  'enemyFlee',
  'spot',
  'enemyRan',
  'enemyCaught',
  'endEnemyTurn',
  'patchEnemy',
]);

const agentsOf = (state: GameState): Map<string, HexCoord> =>
  new Map(Object.entries(state.positions));

/** Onde o inimigo `id` não pode pisar: o sólido do mapa, os agentes e os outros inimigos. */
export function blockedFor(state: GameState, id: string, world: World): Set<string> {
  return new Set([
    ...solidOf(state, world),
    ...Object.values(state.positions).map(hexKey),
    ...state.enemies.filter((e) => e.id !== id && onBoard(e)).map((e) => hexKey(e.hex)),
  ]);
}

/** O inimigo depois de andar `path`, virando a cada passo para onde anda. */
function walked(enemy: EnemyState, path: readonly HexCoord[]): EnemyState {
  let e = enemy;
  for (const hex of path) e = { ...e, hex: { ...hex }, facing: facingBetween(e.hex, hex) };
  return e;
}

/**
 * Decide o trecho de patrulha. Ao avistar um agente, o inimigo para naquele passo: o caminho
 * vem cortado ali e `spotted` diz quem. Sem andar (parado ou bloqueado), ele olha de onde está,
 * com a visão da vez dele (o vigia do celular levanta o rosto). `rng` sorteia o destino de quem
 * vagueia.
 */
export function planPatrolAct(
  state: GameState,
  id: string,
  world: World,
  rng: () => number,
): Extract<EnemyAction, { type: 'enemyPatrol' }> {
  const enemy = findEnemy(state, id)!;
  const plan = planPatrol(
    enemy,
    ENEMY_RULES.patrolSteps,
    world.area,
    blockedFor(state, id, world),
    rng,
  );
  const agents = agentsOf(state);
  const sight = sightBlockers(state, world);
  const base = {
    type: 'enemyPatrol' as const,
    enemy: id,
    waypoint: plan.waypoint,
    dir: plan.dir,
    ...(plan.target ? { target: { ...plan.target } } : {}),
  };
  const path: HexCoord[] = [];
  let at = enemy;
  const look = (): Sighting | undefined => {
    const who = spotted(at, agents, world.area, sight, world.lowCover, true);
    return who ? { agent: who, at: { ...agents.get(who)! } } : undefined;
  };
  for (const hex of plan.path) {
    at = walked(at, [hex]);
    path.push({ ...hex });
    const seen = look();
    if (seen) return { ...base, path, spotted: seen };
  }
  const seen = path.length ? undefined : look();
  return seen ? { ...base, path, spotted: seen } : { ...base, path };
}

/** Decide a fuga: até `fleeSteps` passos rumo à borda mais segura; na borda, sai do mapa. */
export function planFleeAct(
  state: GameState,
  id: string,
  world: World,
): Extract<EnemyAction, { type: 'enemyFlee' }> {
  const enemy = findEnemy(state, id)!;
  const agents = Object.values(state.positions);
  const plan = planFlee(
    enemy.hex,
    ENEMY_RULES.fleeSteps,
    world.area,
    blockedFor(state, id, world),
    agents,
  );
  if (plan.cornered) return { type: 'enemyFlee', enemy: id, path: [], cornered: true, fled: false };
  const end = plan.path.at(-1) ?? enemy.hex;
  return {
    type: 'enemyFlee',
    enemy: id,
    path: plan.path.map((h) => ({ ...h })),
    cornered: false,
    fled: isBorder(end, world.area),
  };
}

/** Primeiro inimigo em patrulha que enxerga algum dos `agents` (posições ao vivo, no meio de um passo). */
export function firstSighting(
  state: GameState,
  agents: ReadonlyMap<string, HexCoord>,
  world: World,
  only?: string,
): { enemy: string; sighting: Sighting } | null {
  const sight = sightBlockers(state, world);
  for (const e of state.enemies) {
    if (only && e.id !== only) continue;
    const who = spotted(e, agents, world.area, sight, world.lowCover);
    if (who) return { enemy: e.id, sighting: { agent: who, at: { ...agents.get(who)! } } };
  }
  return null;
}

export function validateEnemy(state: GameState, action: EnemyAction): string | null {
  if (action.type === 'endEnemyTurn') return null;
  const enemy = findEnemy(state, action.enemy);
  if (!enemy) return `inimigo desconhecido: ${action.enemy}`;
  switch (action.type) {
    case 'enemyPatrol':
      if (enemy.status !== 'patrol') return `${enemy.id} não está em patrulha`;
      if (!stepByStep(enemy.hex, action.path)) return `caminho de ${enemy.id} não é passo a passo`;
      if (action.spotted && !state.positions[action.spotted.agent])
        return 'agente avistado desconhecido';
      return null;
    case 'enemyFlee':
      if (enemy.status !== 'alert') return `${enemy.id} não está em alerta`;
      return stepByStep(enemy.hex, action.path)
        ? null
        : `caminho de ${enemy.id} não é passo a passo`;
    case 'spot':
      if (enemy.status !== 'patrol') return `${enemy.id} não está em patrulha`;
      if (!state.positions[action.agent]) return `agente desconhecido: ${action.agent}`;
      return isHex(action.at) ? null : 'posição inválida';
    case 'enemyRan':
      return null;
    case 'enemyCaught':
      return enemy.status === 'fled' ? `${enemy.id} já fugiu do mapa` : null;
    case 'patchEnemy':
      return null;
  }
}

const replace = (state: GameState, next: EnemyState): GameState => ({
  ...state,
  enemies: state.enemies.map((e) => (e.id === next.id ? next : e)),
});

/** Em alerta, virado para quem avistou. */
const alerted = (e: EnemyState, s: Sighting): EnemyState => ({
  ...e,
  status: 'alert',
  facing: facingBetween(e.hex, s.at),
});

/** Junta um id numa lista sem repetir. */
const withId = (list: readonly string[], id: string): readonly string[] =>
  list.includes(id) ? list : [...list, id];

/** Quem foi avistado fica marcado na partida. */
const sawAgent = (state: GameState, s: Sighting | undefined): GameState =>
  s ? { ...state, spottedAgents: withId(state.spottedAgents, s.agent) } : state;

export function applyEnemy(state: GameState, action: EnemyAction): GameState {
  if (action.type === 'endEnemyTurn') {
    const keep = new Set(state.caughtThisRound);
    return {
      ...state,
      enemies: state.enemies.map((e) =>
        e.shaken && !keep.has(e.id) ? { ...e, shaken: false } : e,
      ),
      ranThisRound: [],
      caughtThisRound: [],
    };
  }
  const enemy = findEnemy(state, action.enemy)!;
  switch (action.type) {
    case 'enemyPatrol': {
      let next: EnemyState = {
        ...walked(enemy, action.path),
        waypoint: action.waypoint,
        dir: action.dir,
      };
      // sem destino, quem vagueia sorteia outro no próximo turno
      if (action.target) next.target = { ...action.target };
      else delete next.target;
      if (action.spotted) next = alerted(next, action.spotted);
      return sawAgent(replace(state, next), action.spotted);
    }
    case 'enemyFlee': {
      const next = walked(enemy, action.path);
      return replace(state, action.fled ? { ...next, status: 'fled' } : next);
    }
    case 'spot': {
      const sighting = { agent: action.agent, at: action.at };
      return sawAgent(replace(state, alerted(enemy, sighting)), sighting);
    }
    case 'enemyRan':
      return { ...state, ranThisRound: withId(state.ranThisRound, enemy.id) };
    case 'enemyCaught':
      return {
        ...replace(state, { ...enemy, status: 'surrendered', shaken: true, facing: action.facing }),
        caughtThisRound: withId(state.caughtThisRound, enemy.id),
      };
    case 'patchEnemy':
      return replace(state, { ...enemy, ...action.patch });
  }
}
