/**
 * Turno inimigo conduzido pelo servidor.
 *
 * PROVISÓRIO: o laço do turno inimigo ainda mora na tela do jogo (`GameScreen.enemyTurn`) e está
 * migrando para o motor (`engine/enemy-turn.ts`) junto com a perseguição, em outro trabalho.
 * Até lá, o servidor usa este laço, que faz o mesmo que a tela **sem perseguição** (como nos
 * mapas sem Modo Corrida): quem está em alerta foge, quem patrulha anda, os parados ficam (o do
 * celular levanta o rosto e olha), e no fim `endEnemyTurn` e `nextAgent`.
 *
 * Quando o motor tiver o laço, troque `provisionalEnemyTurn` pela função dele na criação do
 * `Hub` (`server/main.ts`): qualquer função com a forma de `EnemyTurnDriver` serve.
 */
import { canAct, looksUp, stationary } from '../src/app/game/enemies';
import {
  GameAction,
  GameState,
  MatchWorld,
  applyAction,
  findEnemy,
  planFleeAct,
  planPatrolAct,
  validateAction,
} from '../src/app/game/engine';

/** Resolve o turno inimigo inteiro: as ações em ordem, terminando com a vez do próximo agente. */
export type EnemyTurnDriver = (
  state: GameState,
  world: MatchWorld,
  rng: () => number,
) => GameAction[];

export const provisionalEnemyTurn: EnemyTurnDriver = (start, world, rng) => {
  let state = start;
  const actions: GameAction[] = [];
  const push = (a: GameAction) => {
    if (validateAction(state, a)) return;
    state = applyAction(state, a);
    actions.push(a);
  };
  // quem já correu nesta rodada (na abordagem) não corre de novo
  const handled = new Set(state.ranThisRound);
  for (const { id } of start.enemies) {
    const enemy = findEnemy(state, id);
    if (!enemy || !canAct(enemy) || handled.has(id)) continue;
    if (enemy.status === 'patrol' && stationary(enemy)) {
      if (looksUp(enemy)) push(planPatrolAct(state, id, world, rng));
      continue;
    }
    push(
      enemy.status === 'alert'
        ? planFleeAct(state, id, world)
        : planPatrolAct(state, id, world, rng),
    );
  }
  push({ type: 'endEnemyTurn' });
  push({ type: 'nextAgent' });
  return actions;
};
