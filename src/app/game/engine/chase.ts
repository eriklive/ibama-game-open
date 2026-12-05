/**
 * Perseguição no motor: quem pode ir atrás de um suspeito que corre, a escolha de alvo, a
 * iniciativa, a rota travada e o resultado da corrida. A perseguição aberta é uma sessão no
 * estado (`GameState.chase`), como a conversa do interrogatório: serializável, quem assiste vê o
 * mesmo e entra no save sem trabalho extra.
 *
 * Três sessões, todas no `GameState`:
 * - `enemyTurn`: o turno inimigo em andamento (quem já agiu, quem já foi atrás de alguém, a
 *   escolha de alvo do começo). O laço que decide o próximo passo está em `enemy-step.ts`.
 * - `arrest`: a voz de prisão depois de uma abordagem (quem fugiu, um por vez, e a fila de quem
 *   pode ir atrás). Abre com a ação `approach`.
 * - `chase`: a perseguição de um suspeito: a oferta ("Perseguir?"), a iniciativa, a corrida e,
 *   se ninguém foi, a fuga normal (`solto`).
 *
 * O sorteio (a iniciativa) vem resolvido na ação (`planInitiative`, chamado por
 * `planEnemyStep`). O reflexo da corrida (`../runner*.ts`) roda no cliente de quem corre e só o
 * resultado (agarrou ou fugiu, e onde cada um parou na pista) viaja em `chaseResult`.
 *
 * As regras continuam em `../chase.ts` (raio, fila da voz de prisão, iniciativa, rota travada).
 */
import {
  CHASE_RULES,
  ChaseAgent,
  ChaseStats,
  agentSight,
  initiativeCheck,
  lockRoute,
} from '../chase';
import { rollDie } from '../dice';
import { facingBetween, onBoard } from '../enemies';
import { HexCoord, hexKey } from '../hex';
import type { RunnerEnd } from '../runner';
import { GameState, World, actedBy, findEnemy, isHex, loadoutOf, sightBlockers } from './state';
import { stepByStep } from './turn';

/** Quem pode ir atrás do suspeito e o caminho até ele (sem a origem, termina nele). */
export interface ChaseOffer {
  readonly agent: string;
  readonly path: readonly HexCoord[];
}

/** De onde veio a perseguição: o turno inimigo, a escolha de alvo dele ou a voz de prisão. */
export type ChaseCause = 'turno' | 'alvo' | 'prisao';

/**
 * Em que pé está a perseguição:
 * - `oferta`: o carimbo "Perseguir?" espera o jogador escolher quem vai (ou deixar fugir);
 * - `iniciativa`: quem vai já foi escolhido e rola a iniciativa (passo do motor);
 * - `corrida`: a corrida roda no cliente de quem corre, até ele mandar o resultado;
 * - `solto`: ninguém foi (ou hesitou): ele foge como sempre (`enemyFlee`).
 */
export type ChaseStage = 'oferta' | 'iniciativa' | 'corrida' | 'solto';

export interface ChaseSession {
  /** Quem foge. */
  readonly enemy: string;
  readonly cause: ChaseCause;
  readonly stage: ChaseStage;
  /** Quem pode ir (na oferta). */
  readonly offers: readonly ChaseOffer[];
  /** Voz de prisão: ainda tem gente na fila depois de quem foi oferecido. */
  readonly backup: boolean;
  /** Quem vai (a partir da iniciativa). */
  readonly agent: string | null;
  /** Caminho de quem vai até o suspeito. */
  readonly path: readonly HexCoord[];
  /** O d20 da iniciativa. */
  readonly roll: number | null;
  /** Quanto (%) a iniciativa muda a velocidade dele a corrida inteira (os críticos). */
  readonly boost: number;
  /** A pista da corrida: de onde o agente arrancou, o caminho até o suspeito e a rota travada. */
  readonly track: readonly HexCoord[];
  /** A rota chega à borda: se ninguém pegar, ele foge do mapa. */
  readonly escapes: boolean;
}

/** A escolha de alvo (`decisao:alvo`): `agent` está no raio de mais de um que vai correr. */
export interface TargetChoice {
  readonly agent: string;
  readonly options: readonly { readonly enemy: string; readonly path: readonly HexCoord[] }[];
}

export interface EnemyTurnSession {
  /** Inimigos que já agiram nesta vez. */
  readonly acted: readonly string[];
  /** Agentes que já foram atrás de alguém nesta vez (rolaram a iniciativa) ou desistiram da escolha. */
  readonly chasers: readonly string[];
  /** Ainda na escolha de alvo do começo do turno (fecha quando o primeiro inimigo age). */
  readonly targeting: boolean;
  /** A escolha de alvo aberta agora, esperando o jogador. */
  readonly target: TargetChoice | null;
}

export interface ArrestSession {
  /** Quem deu a voz de prisão (rola primeiro). */
  readonly leader: string;
  /** Onde ele estava e o alcance do grito (só quem está nele vai de reforço). */
  readonly from: HexCoord;
  readonly range: number;
  /** Quem fugiu e ainda vai correr, na ordem (o mais perto de quem abordou primeiro). */
  readonly queue: readonly string[];
  /** Agentes que já arrancaram atrás de um (não vão atrás do próximo). */
  readonly ran: readonly string[];
  /** Agentes que já rolaram para o suspeito da vez (os que arrancaram e os que hesitaram). */
  readonly tried: readonly string[];
}

export type ChaseAction =
  /** Começa o turno inimigo. */
  | { readonly type: 'startEnemyTurn' }
  /** Abre a escolha de alvo de `agent` (no raio de dois ou mais que vão correr). */
  | {
      readonly type: 'chaseTargets';
      readonly agent: string;
      readonly options: readonly { readonly enemy: string; readonly path: readonly HexCoord[] }[];
    }
  /** O jogador escolhe o alvo (`null`: deixa todos; ele não vai atrás de ninguém nesta vez). */
  | { readonly type: 'pickTarget'; readonly agent: string; readonly enemy: string | null }
  /** O carimbo "Perseguir?": `enemy` vai correr e `offers` podem ir atrás. */
  | {
      readonly type: 'chaseOffer';
      readonly enemy: string;
      readonly cause: 'turno' | 'prisao';
      readonly offers: readonly ChaseOffer[];
      readonly backup: boolean;
    }
  /** O jogador escolhe quem vai (`null`: deixa fugir). */
  | { readonly type: 'pickChaser'; readonly agent: string | null }
  /**
   * A iniciativa de quem vai, com o d20 já sorteado. Se arrancou, `route` é a rota de fuga travada
   * (sem a origem) e a corrida começa.
   */
  | {
      readonly type: 'chaseInitiative';
      readonly agent: string;
      readonly roll: number;
      readonly route?: { readonly flee: readonly HexCoord[]; readonly escapes: boolean };
    }
  /**
   * O resultado do reflexo da corrida (do cliente de quem corre): agarrou ou fugiu, e onde cada
   * um parou, como índice na pista (`ChaseSession.track`).
   */
  | {
      readonly type: 'chaseResult';
      readonly result: RunnerEnd;
      readonly agentAt: number;
      readonly enemyAt: number;
    }
  /** Fim da voz de prisão: todo mundo que fugiu já correu (ou foi pego). */
  | { readonly type: 'endArrest' };

export const CHASE_ACTIONS: ReadonlySet<string> = new Set<ChaseAction['type']>([
  'startEnemyTurn',
  'chaseTargets',
  'pickTarget',
  'chaseOffer',
  'pickChaser',
  'chaseInitiative',
  'chaseResult',
  'endArrest',
]);

type InitiativeAct = Extract<ChaseAction, { type: 'chaseInitiative' }>;

/** Atributos de perseguição do agente: os da ficha (o grupo não soma). */
export function chaseStatsOf(state: GameState, id: string): ChaseStats {
  const { vigor, iniciativa } = loadoutOf(state, id).attributes;
  return { vigor, iniciativa };
}

/** Agentes no tabuleiro, na ordem da equipe, com os atributos de perseguição. */
export const chaseAgentsOf = (state: GameState): ChaseAgent[] =>
  state.order.flatMap((id) => {
    const hex = state.positions[id];
    return hex ? [{ id, hex, stats: chaseStatsOf(state, id) }] : [];
  });

/** A pista da corrida: onde o agente arrancou, o caminho até o suspeito e a rota de fuga. */
export const chaseTrack = (chase: Pick<ChaseSession, 'track' | 'path'>) => ({
  track: chase.track,
  /** Passos do agente até o suspeito (o resto é a fuga). */
  n: chase.path.length,
  flee: chase.track.slice(chase.path.length + 1),
});

/**
 * Trava a rota de fuga de `enemy` com `agent` atrás dele: até a borda mais barata, fugindo do
 * que os agentes enxergam (ver `lockRoute`).
 */
export function chaseRoute(
  state: GameState,
  world: World,
  enemy: string,
  agent: string,
): { flee: HexCoord[]; escapes: boolean } {
  const e = findEnemy(state, enemy)!;
  const others = Object.entries(state.positions)
    .filter(([id]) => id !== agent)
    .map(([, h]) => h);
  const blocked = new Set([
    ...world.blocked,
    ...world.lowCover,
    ...state.enemies.filter((o) => o.id !== enemy && onBoard(o)).map((o) => hexKey(o.hex)),
  ]);
  // ele foge do que os agentes enxergam (todos, inclusive quem corre atrás dele)
  const sight = agentSight(Object.values(state.positions), world.area, sightBlockers(state, world));
  const route = lockRoute(
    e.hex,
    world.area,
    blocked,
    new Map(Object.entries(state.doors)),
    others,
    sight,
  );
  return { flee: route.flee.map((h) => ({ ...h })), escapes: route.escapes };
}

/** A iniciativa de quem vai, com o d20 de `rng`; se arrancar, já com a rota travada. */
export function planInitiative(state: GameState, world: World, rng: () => number): InitiativeAct {
  const chase = state.chase!;
  const agent = chase.agent!;
  const roll = rollDie(CHASE_RULES.die, rng);
  if (!initiativeCheck(roll, chaseStatsOf(state, agent)).go)
    return { type: 'chaseInitiative', agent, roll };
  return {
    type: 'chaseInitiative',
    agent,
    roll,
    route: chaseRoute(state, world, chase.enemy, agent),
  };
}

/**
 * A perseguição já correndo, sem carimbo nem iniciativa (os casos de teste): `agent` vai atrás
 * de `enemy` pelo caminho da fila da voz de prisão. `null` se ele não chega até lá.
 */
export function runningChase(
  state: GameState,
  world: World,
  enemy: string,
  agent: string,
  path: readonly HexCoord[],
): ChaseSession | null {
  const from = state.positions[agent];
  if (!from || !findEnemy(state, enemy)) return null;
  const route = chaseRoute(state, world, enemy, agent);
  return {
    ...closedSession(enemy, 'prisao', 'corrida'),
    agent,
    path: path.map((h) => ({ ...h })),
    track: [{ ...from }, ...path.map((h) => ({ ...h })), ...route.flee],
    escapes: route.escapes,
  };
}

const closedSession = (enemy: string, cause: ChaseCause, stage: ChaseStage): ChaseSession => ({
  enemy,
  cause,
  stage,
  offers: [],
  backup: false,
  agent: null,
  path: [],
  roll: null,
  boost: 0,
  track: [],
  escapes: false,
});

const validPath = (
  state: GameState,
  agent: string,
  path: readonly HexCoord[],
  to: HexCoord,
): boolean => {
  const end = path.at(-1);
  return (
    stepByStep(state.positions[agent], path) && !!end && end.col === to.col && end.row === to.row
  );
};

/**
 * Enquanto uma perseguição, a voz de prisão ou o turno inimigo está aberto, só valem as ações
 * deles (o resto da partida espera). `null` se a ação pode seguir.
 */
export function busyFor(
  state: GameState,
  action: { readonly type: string; readonly enemy?: unknown },
  enemyAction: boolean,
): string | null {
  if (CHASE_ACTIONS.has(action.type)) return null;
  const chase = state.chase;
  if (chase) {
    // ninguém foi atrás dele: ele foge como sempre
    if (action.type === 'enemyFlee' && chase.stage === 'solto' && action.enemy === chase.enemy)
      return null;
    return 'há uma perseguição em andamento';
  }
  if ((state.enemyTurn || state.arrest) && !enemyAction)
    return state.enemyTurn ? 'é o turno inimigo' : 'a voz de prisão ainda não acabou';
  return null;
}

export function validateChase(state: GameState, action: ChaseAction): string | null {
  const chase = state.chase;
  const turn = state.enemyTurn;
  switch (action.type) {
    case 'startEnemyTurn':
      if (turn) return 'o turno inimigo já começou';
      if (chase || state.arrest) return 'a perseguição da abordagem ainda não acabou';
      return null;
    case 'chaseTargets': {
      if (!turn || !turn.targeting || turn.target || chase) return 'fora da escolha de alvo';
      if (!state.positions[action.agent]) return `agente desconhecido: ${action.agent}`;
      if (turn.chasers.includes(action.agent)) return `${action.agent} já foi atrás de alguém`;
      if (action.options.length < 2) return 'a escolha de alvo precisa de dois ou mais';
      for (const o of action.options) {
        const e = findEnemy(state, o.enemy);
        if (!e || e.status !== 'alert') return `${o.enemy} não vai correr`;
        if (!validPath(state, action.agent, o.path, e.hex))
          return 'caminho até o suspeito inválido';
      }
      return null;
    }
    case 'pickTarget': {
      const t = turn?.target;
      if (!t || t.agent !== action.agent) return 'não há escolha de alvo aberta para esse agente';
      return action.enemy === null || t.options.some((o) => o.enemy === action.enemy)
        ? null
        : 'alvo fora da escolha';
    }
    case 'chaseOffer': {
      if (chase) return 'já há uma perseguição aberta';
      const e = findEnemy(state, action.enemy);
      if (!e || e.status !== 'alert') return `${action.enemy} não vai correr`;
      if (action.cause === 'turno' && (!turn || turn.target)) return 'fora do turno inimigo';
      if (action.cause === 'prisao' && !state.arrest?.queue.includes(action.enemy))
        return 'fora da voz de prisão';
      if (!action.offers.length) return 'ninguém para ir atrás';
      for (const o of action.offers) {
        if (!validPath(state, o.agent, o.path, e.hex)) return 'caminho até o suspeito inválido';
      }
      return null;
    }
    case 'pickChaser':
      if (chase?.stage !== 'oferta') return 'não há carimbo "Perseguir?" aberto';
      return action.agent === null || chase.offers.some((o) => o.agent === action.agent)
        ? null
        : `${action.agent} não pode ir`;
    case 'chaseInitiative': {
      if (chase?.stage !== 'iniciativa' || chase.agent !== action.agent)
        return 'não é a vez dessa iniciativa';
      if (!Number.isInteger(action.roll) || action.roll < 1 || action.roll > CHASE_RULES.die)
        return 'd20 inválido';
      const go = initiativeCheck(action.roll, chaseStatsOf(state, action.agent)).go;
      if (go !== !!action.route) return go ? 'arrancou: falta a rota' : 'hesitou: não há rota';
      const e = findEnemy(state, chase.enemy);
      if (action.route && (!e || !stepByStep(e.hex, action.route.flee)))
        return 'rota de fuga não é passo a passo';
      return null;
    }
    case 'chaseResult': {
      if (chase?.stage !== 'corrida') return 'não há corrida em andamento';
      if (action.result !== 'agarrou' && action.result !== 'fugiu')
        return 'resultado da corrida inválido';
      const last = chase.track.length - 1;
      const { agentAt, enemyAt } = action;
      if (
        !Number.isInteger(agentAt) ||
        !Number.isInteger(enemyAt) ||
        agentAt < 0 ||
        enemyAt > last ||
        agentAt >= enemyAt
      )
        return 'posições fora da pista';
      if (!isHex(chase.track[agentAt]) || !isHex(chase.track[enemyAt]))
        return 'posições fora da pista';
      return action.result === 'fugiu' && enemyAt !== last
        ? 'quem fugiu chega ao fim da pista'
        : null;
    }
    case 'endArrest':
      if (!state.arrest) return 'não há voz de prisão aberta';
      return chase ? 'a perseguição ainda não acabou' : null;
  }
}

const withId = (list: readonly string[], id: string): readonly string[] =>
  list.includes(id) ? list : [...list, id];

export function applyChase(state: GameState, action: ChaseAction): GameState {
  const chase = state.chase;
  const turn = state.enemyTurn;
  switch (action.type) {
    case 'startEnemyTurn':
      return { ...state, enemyTurn: { acted: [], chasers: [], targeting: true, target: null } };
    case 'chaseTargets':
      return {
        ...state,
        enemyTurn: {
          ...turn!,
          target: {
            agent: action.agent,
            options: action.options.map((o) => ({ enemy: o.enemy, path: [...o.path] })),
          },
        },
      };
    case 'pickTarget': {
      const t = turn!.target!;
      // desistiu (ou escolheu): ele não vai atrás de ninguém mais nesta vez
      const next = {
        ...state,
        enemyTurn: { ...turn!, target: null, chasers: withId(turn!.chasers, action.agent) },
      };
      const option = t.options.find((o) => o.enemy === action.enemy);
      if (!option) return next;
      return {
        ...next,
        chase: {
          ...closedSession(option.enemy, 'alvo', 'iniciativa'),
          agent: action.agent,
          path: [...option.path],
        },
      };
    }
    case 'chaseOffer':
      return {
        ...state,
        // o primeiro inimigo a agir fecha a escolha de alvo
        enemyTurn: action.cause === 'turno' && turn ? { ...turn, targeting: false } : turn,
        chase: {
          ...closedSession(action.enemy, action.cause, 'oferta'),
          offers: action.offers.map((o) => ({ agent: o.agent, path: [...o.path] })),
          backup: action.backup,
        },
      };
    case 'pickChaser': {
      const c = chase!;
      const offer = c.offers.find((o) => o.agent === action.agent);
      if (!offer) return { ...state, chase: { ...c, stage: 'solto' } };
      return {
        ...state,
        enemyTurn:
          c.cause === 'turno' && turn
            ? { ...turn, chasers: withId(turn.chasers, offer.agent) }
            : turn,
        chase: { ...c, stage: 'iniciativa', agent: offer.agent, path: [...offer.path] },
      };
    }
    case 'chaseInitiative': {
      const c = chase!;
      const arrest = state.arrest;
      const tried =
        c.cause === 'prisao' && arrest
          ? { ...arrest, tried: withId(arrest.tried, action.agent) }
          : arrest;
      if (!action.route) {
        // hesitou: no turno inimigo ele foge como sempre; na voz de prisão, vem o próximo da fila;
        // na escolha de alvo, ele segue na fila normal do turno
        if (c.cause === 'turno')
          return { ...state, chase: { ...c, stage: 'solto', roll: action.roll } };
        return { ...state, arrest: tried, chase: null };
      }
      const from = state.positions[action.agent];
      return {
        ...state,
        arrest: tried,
        chase: {
          ...c,
          stage: 'corrida',
          roll: action.roll,
          boost: initiativeCheck(action.roll, chaseStatsOf(state, action.agent)).permanent,
          track: [
            { ...from },
            ...c.path.map((h) => ({ ...h })),
            ...action.route.flee.map((h) => ({ ...h })),
          ],
          escapes: action.route.escapes,
        },
      };
    }
    case 'chaseResult': {
      const c = chase!;
      const agent = c.agent!;
      const at = { ...c.track[action.agentAt] };
      const hex = { ...c.track[action.enemyAt] };
      const enemies = state.enemies.map((e) => {
        if (e.id !== c.enemy) return e;
        // agarrou: se rende na hora, abalado, virado para quem o pegou
        if (action.result === 'agarrou')
          return {
            ...e,
            hex,
            status: 'surrendered' as const,
            shaken: true,
            facing: facingBetween(hex, at),
          };
        const moved = { ...e, hex, facing: facingBetween(at, hex) };
        return action.result === 'fugiu' && c.escapes
          ? { ...moved, status: 'fled' as const }
          : moved;
      });
      const arrest = state.arrest;
      const next: GameState = {
        ...state,
        positions: { ...state.positions, [agent]: at },
        enemies,
        caughtThisRound:
          action.result === 'agarrou'
            ? withId(state.caughtThisRound, c.enemy)
            : state.caughtThisRound,
        // quem arrancou atrás de um não vai atrás do próximo
        arrest:
          c.cause === 'prisao' && arrest ? { ...arrest, ran: withId(arrest.ran, agent) } : arrest,
      };
      // na escolha de alvo, a escolha continua (o turno ainda não começou a fila)
      return { ...actedBy(next, c.enemy, c.cause !== 'alvo'), chase: null };
    }
    case 'endArrest':
      return { ...state, arrest: null };
  }
}
