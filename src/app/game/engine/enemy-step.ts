/**
 * O laço do turno inimigo (e da voz de prisão) no motor: dado o estado, qual é o próximo passo.
 * Quem conduz (a tela no jogo solo, o servidor no cooperativo) só repete:
 *
 *   planeja (`planEnemyStep`) → aplica → a tela anima → planeja de novo
 *
 * até o motor devolver `null`. Aí ou acabou (nenhuma sessão aberta), ou o motor espera um jogador
 * (`waitingFor`): escolher o alvo, escolher quem vai atrás ("Perseguir?") ou o resultado do
 * reflexo da corrida.
 *
 * Ordem do turno inimigo: primeiro a escolha de alvo (um agente no raio de dois ou mais que vão
 * correr escolhe qual perseguir); depois cada inimigo, na ordem do estado: o parado só olha (o do
 * celular levanta o rosto), quem patrulha anda e quem está em alerta corre, se ninguém for atrás
 * dele (o carimbo "Perseguir?", a iniciativa e a corrida). No fim, `endEnemyTurn`.
 */
import { arrestQueue, chaseCandidates, targetChoices } from '../chase';
import { canAct, looksUp, stationary } from '../enemies';
import { ChaseAction, chaseAgentsOf, planInitiative } from './chase';
import { EnemyAction, planFleeAct, planPatrolAct } from './enemy-turn';
import { GameState, World, enemyWalls, findEnemy, sightBlockers, underRoof } from './state';

/** O que o motor espera de um jogador: a escolha de alvo, quem vai atrás ou o fim da corrida. */
export type EnemyWait = 'alvo' | 'oferta' | 'corrida';

export function waitingFor(state: GameState): EnemyWait | null {
  if (state.chase?.stage === 'oferta') return 'oferta';
  if (state.chase?.stage === 'corrida') return 'corrida';
  if (!state.chase && state.enemyTurn?.target) return 'alvo';
  return null;
}

/**
 * O próximo passo do turno inimigo ou da voz de prisão, já resolvido (os dados vêm de `rng`).
 * `null`: nada a fazer agora (acabou, ou esperando um jogador; ver `waitingFor`).
 */
export function planEnemyStep(
  state: GameState,
  world: World,
  rng: () => number,
): EnemyAction | ChaseAction | null {
  const chase = state.chase;
  if (chase) {
    if (chase.stage === 'iniciativa') return planInitiative(state, world, rng);
    // ninguém foi atrás dele: ele foge como sempre
    if (chase.stage === 'solto') return planFleeAct(state, chase.enemy, world);
    return null;
  }
  if (state.arrest) return planArrestStep(state, world);
  if (state.enemyTurn) return planTurnStep(state, world, rng);
  return null;
}

/**
 * Voz de prisão: quem fugiu da abordagem corre na hora, um por vez. Para cada um, a fila
 * (`arrestQueue`): primeiro quem abordou, depois os outros no alcance do grito dele. Quem hesita
 * dá a vez ao próximo; ninguém foi, ele foge como no turno inimigo.
 */
function planArrestStep(state: GameState, world: World): EnemyAction | ChaseAction {
  const arrest = state.arrest!;
  const id = arrest.queue.find((q) => findEnemy(state, q)?.status === 'alert');
  if (!id) return { type: 'endArrest' };
  // fugiu na hora: não corre de novo no turno inimigo
  if (!state.ranThisRound.includes(id)) return { type: 'enemyRan', enemy: id };
  const enemy = findEnemy(state, id)!;
  if (!world.chase) return planFleeAct(state, id, world);
  const queue = arrestQueue(
    enemy.hex,
    arrest.leader,
    chaseAgentsOf(state),
    world.area,
    enemyWalls(state, world),
    new Set(arrest.tried),
    { from: arrest.from, range: arrest.range, walls: sightBlockers(state, world) },
  );
  const [next] = queue;
  if (!next) return planFleeAct(state, id, world);
  return {
    type: 'chaseOffer',
    enemy: id,
    cause: 'prisao',
    offers: [{ agent: next.id, path: next.path }],
    backup: queue.length > 1,
  };
}

function planTurnStep(
  state: GameState,
  world: World,
  rng: () => number,
): EnemyAction | ChaseAction | null {
  const turn = state.enemyTurn!;
  if (turn.target) return null;
  const agents = chaseAgentsOf(state);
  const walls = enemyWalls(state, world);
  const chasers = new Set(turn.chasers);
  const skip = (id: string) => state.ranThisRound.includes(id) || turn.acted.includes(id);
  // debaixo de um telhado que o jogador não enxerga, ninguém vê ele arrancar
  const seen = (hex: { col: number; row: number }) => !underRoof(state, world, hex);
  if (turn.targeting && world.chase) {
    const runners = state.enemies.filter((e) => e.status === 'alert' && !skip(e.id) && seen(e.hex));
    const offers = new Map(
      runners.map((e) => [e.id, chaseCandidates(e.hex, agents, world.area, walls, chasers)]),
    );
    const [choice] = targetChoices(offers);
    if (choice) {
      const [agent, enemies] = choice;
      return {
        type: 'chaseTargets',
        agent,
        options: enemies.map((enemy) => ({
          enemy,
          path: offers.get(enemy)!.find((o) => o.id === agent)!.path,
        })),
      };
    }
  }
  for (const enemy of state.enemies) {
    if (!canAct(enemy) || skip(enemy.id)) continue;
    // parado no lugar (o Jô comendo, o vigia fumando): não anda nem gira; o do celular levanta o rosto
    if (enemy.status === 'patrol' && stationary(enemy)) {
      if (looksUp(enemy)) return planPatrolAct(state, enemy.id, world, rng);
      continue;
    }
    if (enemy.status === 'patrol') return planPatrolAct(state, enemy.id, world, rng);
    // em alerta: antes de correr, quem está perto pode ir atrás dele
    if (world.chase && seen(enemy.hex)) {
      const offers = chaseCandidates(enemy.hex, agents, world.area, walls, chasers);
      if (offers.length)
        return {
          type: 'chaseOffer',
          enemy: enemy.id,
          cause: 'turno',
          offers: offers.map((o) => ({ agent: o.id, path: o.path })),
          backup: false,
        };
    }
    return planFleeAct(state, enemy.id, world);
  }
  return { type: 'endEnemyTurn' };
}
