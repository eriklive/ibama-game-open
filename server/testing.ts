/**
 * Montagens de partida para os testes do servidor (`RoomOptions.setupMatch`): o mapa de teste
 * com Modo Corrida ligado e um suspeito só, posto onde a perseguição acontece. Não entra no
 * servidor de verdade.
 */
import { chaseCandidates } from '../src/app/game/chase';
import {
  GameState,
  MatchSetup,
  MatchWorld,
  approachZonesFor,
  chaseAgentsOf,
  enemyWalls,
  planApproach,
  setupMatch,
  validateAction,
} from '../src/app/game/engine';
import { hexDistance, hexKey } from '../src/app/game/hex';

/** Sorteio no máximo: d4 sempre 4, d20 sempre 20 (o suspeito passa no teste de fuga, o agente arranca). */
export const maxRng = (): number => 0.999;

/** O suspeito que os testes perseguem (um dos do mapa de teste). */
export const SUSPECT = 'garimpeiro';

/**
 * - `abordagem`: o suspeito fica ao alcance da abordagem de quem joga primeiro, onde ele corre
 *   (com `maxRng`) e quem abordou pode ir atrás;
 * - `alerta`: o suspeito já em alerta, no raio de perseguição de algum agente (o turno inimigo
 *   oferece a perseguição).
 */
export type ChaseScene = 'abordagem' | 'alerta';

/**
 * `setupMatch` com Modo Corrida e o `SUSPECT` na posição da cena. `others`: os outros suspeitos
 * do mapa continuam (patrulham no turno inimigo); sem ele, o `SUSPECT` fica sozinho.
 */
export function chaseSetup(
  scene: ChaseScene,
  others = false,
): (input: MatchSetup) => ReturnType<typeof setupMatch> {
  return (input) => {
    const setup = setupMatch(input);
    if ('error' in setup) return setup;
    const world: MatchWorld = { ...setup.world, chase: true };
    let base: GameState = {
      ...setup.state,
      enemies: setup.state.enemies.filter((e) => others || e.id === SUSPECT),
    };
    const leader = base.order[base.activeIndex];
    const from = base.positions[leader];
    // os outros vão para longe, fora do alcance da abordagem (seguem patrulhando no turno inimigo)
    const far = world.area.hexes
      .filter((h) => hexDistance(from, h) > approachZonesFor(base).radius)
      .filter((h) => !world.blocked.has(hexKey(h)) && !world.lowCover.has(hexKey(h)));
    base = {
      ...base,
      enemies: base.enemies.map((e, i) =>
        e.id === SUSPECT || !far.length ? e : { ...e, hex: far[(i * 7) % far.length] },
      ),
    };
    const taken = new Set([
      ...Object.values(base.positions).map(hexKey),
      ...base.enemies.filter((e) => e.id !== SUSPECT).map((e) => hexKey(e.hex)),
      ...world.blocked,
      ...world.lowCover,
    ]);
    const free = world.area.hexes
      .filter((h) => !taken.has(hexKey(h)))
      .sort((a, b) => hexDistance(from, a) - hexDistance(from, b));
    for (const hex of free) {
      const enemies = base.enemies.map((e) =>
        e.id !== SUSPECT
          ? e
          : scene === 'alerta'
            ? { ...e, hex, status: 'alert' as const }
            : { ...e, hex },
      );
      const state: GameState = { ...base, enemies };
      if (scene === 'alerta') {
        const offers = chaseCandidates(
          hex,
          chaseAgentsOf(state),
          world.area,
          enemyWalls(state, world),
        );
        if (offers.length) return { state, world };
        continue;
      }
      const { act } = planApproach(state, world, maxRng);
      if (act.flee.includes(SUSPECT) && !validateAction(state, act)) return { state, world };
    }
    return { error: 'nenhum lugar serve para a cena da perseguição' };
  };
}
