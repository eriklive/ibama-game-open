/**
 * Condução da partida: o que o servidor faz com cada intenção, sem sala, sem rede e sem dono.
 * Quem conduz guarda o estado autoritativo (`ConductedMatch`) e, para cada intenção, confere a
 * fase da vez (`intentTurnProblem`), resolve (`resolveIntent`), aplica a leva e repete os passos
 * do motor (voz de prisão e turno inimigo) até ele parar, **uma leva por passo**.
 *
 * Usam o mesmo código: a sala do servidor (`server/room.ts`, que antes confere a espera e o dono
 * do agente) e o "servidor local" do jogo solo (`game/match-driver.ts`, `LocalDriver`). Assim a
 * tela anima sempre a partir das levas, com uma pessoa ou com três.
 */
import { GameAction, applyAction, validateAction } from './index';
import { GameIntent, intentTurnProblem, resolveEnemyStep, resolveIntent } from './intent';
import type { MatchWorld } from './setup';
import type { GameState } from './state';

/** Passos do motor seguidos, no máximo, numa condução (proteção contra laço sem fim). */
export const MAX_ENEMY_STEPS = 500;

/** O estado autoritativo da partida (muda no lugar: quem conduz é dono dele). */
export interface ConductedMatch {
  state: GameState;
  readonly world: MatchWorld;
  /** O agente da vez já rolou nesta vez. */
  rolled: boolean;
}

/** Uma leva já aplicada: da intenção, ou um passo do motor (turno inimigo ou voz de prisão). */
export interface ConductedBatch {
  readonly actions: readonly GameAction[];
  readonly cause: 'intent' | 'enemyTurn';
  /** Depois da leva, o agente da vez já rolou? */
  readonly rolled: boolean;
}

/**
 * Aplica as ações em ordem, conferindo cada uma de novo (para na primeira que não vale), e
 * atualiza o `rolled`: a rolagem marca; `nextAgent`/`setActive` desmarcam. Devolve as aplicadas.
 */
export function commitActions(
  m: ConductedMatch,
  actions: readonly GameAction[],
  rolled: boolean,
): GameAction[] {
  const applied: GameAction[] = [];
  for (const a of actions) {
    if (validateAction(m.state, a)) break;
    m.state = applyAction(m.state, a);
    applied.push(a);
  }
  if (rolled) m.rolled = true;
  if (applied.some((a) => a.type === 'nextAgent' || a.type === 'setActive')) m.rolled = false;
  return applied;
}

/**
 * Repete os passos do motor até ele não ter mais o que fazer ou esperar um jogador. `startTurn`:
 * a leva anterior abriu o turno inimigo (a primeira leva daqui é só `startEnemyTurn`).
 */
export function driveSteps(
  m: ConductedMatch,
  startTurn: boolean,
  rng: () => number,
): ConductedBatch[] {
  const out: ConductedBatch[] = [];
  let start = startTurn;
  for (let i = 0; i < MAX_ENEMY_STEPS; i++) {
    if (start) {
      out.push(batch(commitActions(m, [{ type: 'startEnemyTurn' }], false), 'enemyTurn', m));
      start = false;
    }
    const step = resolveEnemyStep(m.state, m.world, rng);
    if (!step || 'error' in step) break;
    out.push(batch(commitActions(m, step.actions, false), 'enemyTurn', m));
    start = step.enemyTurn;
  }
  return out;
}

const batch = (
  actions: GameAction[],
  cause: ConductedBatch['cause'],
  m: ConductedMatch,
): ConductedBatch => ({ actions, cause, rolled: m.rolled });

/**
 * Conduz uma intenção: confere a fase da vez, resolve com `rng`, aplica e conduz os passos do
 * motor que vierem depois. A primeira leva é sempre a da intenção (pode ser vazia). Não confere
 * a espera do motor nem o dono do agente: isso é de quem chama (`intentWaitProblem` já vem dentro
 * de `resolveIntent`; o dono, só a sala sabe).
 */
export function conductIntent(
  m: ConductedMatch,
  intent: GameIntent,
  rng: () => number,
): { batches: ConductedBatch[] } | { error: string } {
  const why = intentTurnProblem(intent, m.rolled);
  if (why) return { error: why };
  const res = resolveIntent(m.state, m.world, intent, rng);
  if ('error' in res) return { error: res.error };
  const first = batch(commitActions(m, res.actions, intent.type === 'roll'), 'intent', m);
  return { batches: [first, ...driveSteps(m, res.enemyTurn, rng)] };
}
