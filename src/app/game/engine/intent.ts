/**
 * Intenções: o que o jogador **quer** fazer, sem nenhum dado sorteado. No multiplayer o cliente
 * manda uma `GameIntent`; o servidor confere o dono (`intentAgent`) e a fase da vez
 * (`intentTurnProblem`), resolve com o próprio `rng` (`resolveIntent`: chama o `plan*` certo) e
 * transmite as `GameAction` já resolvidas, que todos aplicam no mesmo motor.
 *
 * `resolveIntent` reproduz o que a tela do jogo (`game-screen.ts`) faz em cada gesto do
 * jogador, na mesma ordem de `dispatch`:
 *
 * | Intenção | Ações (em ordem) |
 * |---|---|
 * | `roll` | `reline` (quem joga vai para a frente da fila, se agrupado) e `roll` |
 * | `move` | `spot` de quem avistou alguém no caminho, `move`, `notice` da percepção |
 * | `rally` | `spot`, `rally`, `notice` |
 * | `ungroup` | `ungroup` |
 * | `door` | `door` e, se o chute abriu, `breakIn`; depois `spot` de quem passou a enxergar |
 * | `approach` | `approach`; cada um que corre: `enemyRan` e `enemyFlee`; depois o fim da vez |
 * | `startTalk` / `ask` / `endTalk` | `startTalk` / `ask` / `endTalk` |
 * | `inspectPlane` | `noteClue` (avião trancado), se ainda não anotado |
 * | `enterPlane` | `move` de custo 0 até a porta do avião, `spot`, `notice` da cabine |
 * | `take` | `take` (achado, chave do avião ou peça da cabine) |
 * | `leaveKey` | `leaveKey` |
 * | `burn` | `burn` e o fim da vez |
 * | `endTurn` | `reline` (quem jogou vai para o fim da fila) e `nextAgent`, ou o turno inimigo |
 * | `endOperation` | `endOperation` |
 *
 * **Fim da vez e turno inimigo:** quando o último da ordem passa e ainda há inimigo agindo, a
 * tela roda o turno inimigo em vez de `nextAgent`. Aqui isso volta como `enemyTurn: true`: quem
 * resolve (o servidor) conduz o turno inimigo logo depois (ver `EnemyTurnDriver` em
 * `server/enemy-turn.ts`), que termina em `endEnemyTurn` e `nextAgent`.
 *
 * **Perseguição (ponto de extensão):** a perseguição está migrando para o motor em outro
 * trabalho (`engine/chase.ts`). Até lá, quem corre na voz de prisão só foge (como nos mapas sem
 * Modo Corrida) e a intenção `chase` é recusada. Quando a perseguição migrar: (1) acrescente as
 * intenções dela em `ChaseIntent` (escolher quem perseguir, o resultado do reflexo que o cliente
 * de quem corre manda); (2) resolva-as em `resolveChase`; (3) troque `flight` (a fuga sem
 * perseguição) pela fila da voz de prisão do motor.
 */
import { BURN_RULES, canBurn } from '../burn';
import { doorOutcome, planBreakIn, planDoor } from './doors';
import type { DoorAction } from '../door';
import { canAct, onBoard } from '../enemies';
import { rollDice } from '../dice';
import { toBack, toFront } from '../group';
import { HexCoord, hexDistance, hexKey, pathTo, reachableHexes, sameHex } from '../hex';
import { canEndMission } from '../mission';
import { KEY_PANEL_ID, lockedClue, nextToPanel } from '../plane';
import {
  CABIN_ITEMS,
  CABIN_NOTICE_ID,
  cabinItemsLeft,
  canEnterPlane,
  planeDoorSpot,
} from '../plane-cabin';
import { canReach, needsNoticeRoll } from '../search';
import { MOVE_DICE, type HexRect } from '../maps';
import { planApproach } from './approach';
import { firstSighting, planFleeAct } from './enemy-turn';
import { noticeKey, planNotice } from './evidence';
import { planBurn } from './fire';
import { planMove, planRally, planReline } from './group';
import { GameAction, applyAction, validateAction } from './index';
import type { MatchWorld } from './setup';
import {
  GameState,
  activeAgent,
  findEnemy,
  isGrouped,
  lineOf,
  positionsOf,
  solidOf,
} from './state';
import { planAsk, planEndTalk } from './talk';

/**
 * Ponto de extensão da perseguição: as intenções dela entram aqui quando `engine/chase.ts`
 * existir. Hoje toda `chase` é recusada.
 */
export type ChaseIntent = { readonly type: 'chase'; readonly [key: string]: unknown };

export type GameIntent =
  /** Começar a vez: arruma a fila do grupo e rola o movimento. */
  | { readonly type: 'roll' }
  /** Andar com o agente da vez até `to` (o motor acha o caminho mais curto). */
  | { readonly type: 'move'; readonly to: HexCoord }
  /** Agrupar a equipe no ponto de encontro `at` (ver `rallyOptions`). */
  | { readonly type: 'rally'; readonly at: HexCoord }
  /** Desagrupar. */
  | { readonly type: 'ungroup' }
  /** Abrir, destrancar ou arrombar a porta `door` (o `hexKey` dela). */
  | { readonly type: 'door'; readonly door: string; readonly action: DoorAction }
  /** "Ibama! Parados!": abordar quem está ao alcance. */
  | { readonly type: 'approach' }
  /** Abrir a conversa com o rendido `enemy`. */
  | { readonly type: 'startTalk'; readonly enemy: string }
  /** Fazer a pergunta `key` na conversa aberta. */
  | { readonly type: 'ask'; readonly key: string }
  /** Encerrar a conversa aberta. */
  | { readonly type: 'endTalk' }
  /** Abrir o menu de inspecionar do avião (sem a chave, anota que está trancado). */
  | { readonly type: 'inspectPlane' }
  /** Entrar no avião (com a chave): vai até a porta e rola a percepção da cabine. */
  | { readonly type: 'enterPlane' }
  /** Pegar `item`: um achado, a chave do avião (`KEY_PANEL_ID`) ou uma peça da cabine. */
  | { readonly type: 'take'; readonly item: string }
  /** Fechar o quadro de chaves sem pegar a chave. */
  | { readonly type: 'leaveKey' }
  /** Atear fogo no alvo `target` (id de um `Burnable` do mapa). */
  | { readonly type: 'burn'; readonly target: string }
  /** Passar a vez. */
  | { readonly type: 'endTurn' }
  /** Encerrar a operação (com os objetivos que liberam o fim cumpridos). */
  | { readonly type: 'endOperation' }
  | ChaseIntent;

export type IntentType = GameIntent['type'];

/** Todos os tipos de intenção (para validar o que chega pela rede). */
export const INTENT_TYPES: readonly IntentType[] = [
  'roll',
  'move',
  'rally',
  'ungroup',
  'door',
  'approach',
  'startTalk',
  'ask',
  'endTalk',
  'inspectPlane',
  'enterPlane',
  'take',
  'leaveKey',
  'burn',
  'endTurn',
  'endOperation',
  'chase',
];

export type IntentResult =
  | {
      /** Ações já resolvidas, na ordem em que valem (pode ser vazia: nada a mudar). */
      readonly actions: GameAction[];
      /**
       * Depois destas ações começa o turno inimigo: quem resolve conduz (e termina com
       * `endEnemyTurn` e `nextAgent`).
       */
      readonly enemyTurn: boolean;
    }
  | { readonly error: string };

/**
 * O agente que a intenção exige: quem pode mandá-la é o dono dele. Hoje é sempre o agente da
 * vez; a perseguição (que pode chamar quem não está na vez) entra aqui quando migrar.
 */
export function intentAgent(state: GameState, _intent: GameIntent): string {
  return activeAgent(state);
}

/**
 * A vez começa pela rolagem: antes dela só vale `roll`; depois, tudo menos `roll`. `rolled` é
 * se o agente da vez já rolou nesta vez (quem conduz a partida guarda isso).
 */
export function intentTurnProblem(intent: GameIntent, rolled: boolean): string | null {
  if (!rolled && intent.type !== 'roll') return 'role o movimento primeiro';
  if (rolled && intent.type === 'roll') return 'já rolou nesta vez';
  return null;
}

/** Acumula ações conferindo cada uma no estado do momento. */
class Batch {
  readonly actions: GameAction[] = [];
  constructor(public state: GameState) {}
  /** Confere e aplica; devolve o motivo da recusa (ou `null`). */
  push(action: GameAction): string | null {
    const why = validateAction(this.state, action);
    if (why) return why;
    this.state = applyAction(this.state, action);
    this.actions.push(action);
    return null;
  }
}

const fail = (error: string): IntentResult => ({ error });

/** Hexágonos por onde o agente da vez não passa: os outros agentes (menos os do grupo dele), o sólido e os inimigos. */
export function moveBlocked(state: GameState, world: MatchWorld): Set<string> {
  const leader = activeAgent(state);
  const grouped = isGrouped(state);
  return new Set([
    ...Object.entries(state.positions)
      .filter(([id]) => id !== leader && !(grouped && state.group.includes(id)))
      .map(([, h]) => hexKey(h)),
    ...solidOf(state, world),
    ...state.enemies.filter(onBoard).map((e) => hexKey(e.hex)),
  ]);
}

/** Até onde o agente da vez anda com o movimento que sobra (o mesmo alcance da tela). */
export function moveReach(state: GameState, world: MatchWorld) {
  const from = state.positions[activeAgent(state)];
  if (!from) return new Map<string, { coord: HexCoord; cost: number; prev: string }>();
  return reachableHexes(from, state.movesLeft, world.area, moveBlocked(state, world));
}

/** Caminho do agente da vez até `to`, ou `null` se não dá (fora do alcance, ou ocupado). */
export function movePath(state: GameState, world: MatchWorld, to: HexCoord): HexCoord[] | null {
  const occupied = new Set(Object.values(state.positions).map(hexKey));
  if (occupied.has(hexKey(to))) return null;
  const reach = moveReach(state, world);
  if (!reach.has(hexKey(to))) return null;
  const path = pathTo(reach, to);
  return path.length ? path : null;
}

/**
 * Quem avista alguém enquanto os agentes andam `paths`, passo a passo (todos dão o passo `i`
 * juntos, como na animação). Cada avistamento vira um `spot`.
 */
function spotsAlong(
  batch: Batch,
  world: MatchWorld,
  paths: Readonly<Record<string, readonly HexCoord[]>>,
): void {
  const live = positionsOf(batch.state);
  const steps = Math.max(0, ...Object.values(paths).map((p) => p.length));
  const look = () => {
    for (const e of batch.state.enemies) {
      if (e.status !== 'patrol') continue;
      const seen = firstSighting(batch.state, live, world, e.id);
      if (seen)
        batch.push({
          type: 'spot',
          enemy: seen.enemy,
          agent: seen.sighting.agent,
          at: seen.sighting.at,
        });
    }
  };
  if (!steps) look();
  for (let i = 0; i < steps; i++) {
    for (const [id, p] of Object.entries(paths)) if (i < p.length) live.set(id, p[i]);
    look();
  }
}

/** Móveis que a percepção revela: os esconderijos ainda não achados e o quadro de chaves (com a chave lá). */
function perceivable(state: GameState, world: MatchWorld): { id: string; room: HexRect }[] {
  const list = world.hidden
    .filter((h) => !state.found.includes(h.id))
    .map((h) => ({ id: h.id, room: h.room }));
  if (world.keyPanel && !state.hasKey) list.push({ id: KEY_PANEL_ID, room: world.keyPanel.room });
  return list;
}

/** Percepção passiva de quem andou `paths` (cada um rola uma vez por móvel, como na tela). */
function perceive(
  batch: Batch,
  world: MatchWorld,
  paths: Readonly<Record<string, readonly HexCoord[]>>,
  rng: () => number,
): void {
  for (const spot of perceivable(batch.state, world)) {
    for (const [who, path] of Object.entries(paths)) {
      const s = batch.state;
      if (s.noticed.includes(spot.id)) break;
      if (!needsNoticeRoll(spot, who, path, new Set(s.noticed), new Set(s.noticeRolled))) continue;
      batch.push(planNotice(who, spot.id, rng));
    }
  }
}

/**
 * Fim da vez (a tela: `endTurn`): agrupado, quem jogou vai para o fim da fila; depois a vez
 * passa, ou começa o turno inimigo se era o último da ordem e ainda há inimigo agindo.
 */
function endTurn(batch: Batch, world: MatchWorld): { enemyTurn: boolean } | { error: string } {
  const s = batch.state;
  const reline = planReline(s, toBack(lineOf(s), activeAgent(s)), world);
  if (reline) {
    const why = batch.push(reline);
    if (why) return { error: why };
  }
  const last = batch.state.activeIndex === batch.state.order.length - 1;
  if (last && batch.state.enemies.some(canAct)) {
    return { enemyTurn: true };
  }
  const why = batch.push({ type: 'nextAgent' });
  return why ? { error: why } : { enemyTurn: false };
}

/** Termina a resolução com o fim da vez. */
function thenEndTurn(batch: Batch, world: MatchWorld): IntentResult {
  const end = endTurn(batch, world);
  return 'error' in end ? fail(end.error) : { actions: batch.actions, enemyTurn: end.enemyTurn };
}

/**
 * Voz de prisão sem perseguição: quem não se rendeu corre na hora, do mais perto de quem abordou
 * para o mais longe (`enemyRan` e a fuga). Ponto de extensão: com a perseguição no motor, cada
 * um passa antes pela fila da voz de prisão.
 */
function flight(
  batch: Batch,
  world: MatchWorld,
  agent: string,
  flee: readonly string[],
): string | null {
  const from = batch.state.positions[agent];
  const order = [...flee].sort(
    (a, b) =>
      hexDistance(from, findEnemy(batch.state, a)!.hex) -
      hexDistance(from, findEnemy(batch.state, b)!.hex),
  );
  for (const id of order) {
    if (findEnemy(batch.state, id)?.status !== 'alert') continue;
    const why =
      batch.push({ type: 'enemyRan', enemy: id }) ??
      batch.push(planFleeAct(batch.state, id, world));
    if (why) return why;
  }
  return null;
}

/** O avião (o alvo com `inspect`) ainda inteiro e colado no agente da vez. */
function nearPlane(state: GameState, world: MatchWorld) {
  const from = state.positions[activeAgent(state)];
  if (!from) return null;
  return (
    world.burnables.find((t) => t.inspect && !state.burned.includes(t.id) && canBurn(from, t)) ??
    null
  );
}

const planeState = (s: GameState) => ({ hasKey: s.hasKey, seenBy: s.keySeenBy });

/** O quadro de chaves percebido, colado no agente da vez, com a chave ainda lá. */
function nearPanel(state: GameState, world: MatchWorld): boolean {
  const panel = world.keyPanel;
  const from = state.positions[activeAgent(state)];
  return (
    !!panel &&
    !!from &&
    !state.hasKey &&
    state.noticed.includes(KEY_PANEL_ID) &&
    nextToPanel(from, panel)
  );
}

/** Intenções da perseguição (ponto de extensão; ver o comentário do módulo). */
function resolveChase(_state: GameState, _world: MatchWorld, _intent: ChaseIntent): IntentResult {
  return fail('a perseguição ainda não roda no motor');
}

/**
 * Resolve a intenção no estado atual: sorteia o que precisar com `rng`, chama o `plan*` certo e
 * devolve as ações já conferidas (cada uma passou por `validateAction` no estado em que vale).
 * Não confere o dono nem a fase da vez: isso é `intentAgent` e `intentTurnProblem`.
 */
export function resolveIntent(
  state: GameState,
  world: MatchWorld,
  intent: GameIntent,
  rng: () => number,
): IntentResult {
  if (state.over) return fail('a operação já foi encerrada');
  if (state.talk && intent.type !== 'ask' && intent.type !== 'endTalk') {
    return fail('encerre a conversa primeiro');
  }
  const batch = new Batch(state);
  const done = (why: string | null): IntentResult =>
    why ? fail(why) : { actions: batch.actions, enemyTurn: false };
  const agent = activeAgent(state);
  const from = state.positions[agent];

  switch (intent.type) {
    case 'roll': {
      const reline = planReline(state, toFront(lineOf(state), agent), world);
      const why = reline ? batch.push(reline) : null;
      if (why) return fail(why);
      const dice = rollDice(MOVE_DICE.count, MOVE_DICE.sides, rng);
      return done(batch.push({ type: 'roll', dice }));
    }
    case 'move': {
      const path = movePath(state, world, intent.to);
      if (!path) return fail('destino fora do alcance');
      const act = planMove(state, path, world);
      spotsAlong(batch, world, act.paths);
      const why = batch.push(act);
      if (why) return fail(why);
      perceive(batch, world, act.paths, rng);
      return done(null);
    }
    case 'rally': {
      if (state.order.length < 2) return fail('não há com quem agrupar');
      const act = planRally(state, intent.at, world);
      if (!act) return fail('ponto de encontro inválido');
      spotsAlong(batch, world, act.paths);
      const why = batch.push(act);
      if (why) return fail(why);
      perceive(batch, world, act.paths, rng);
      return done(null);
    }
    case 'ungroup':
      return done(batch.push({ type: 'ungroup' }));
    case 'door': {
      if (!state.doors[intent.door]) return fail(`porta desconhecida: ${intent.door}`);
      const act = planDoor(state, intent.door, intent.action, rng);
      const out = validateAction(state, act) ? null : doorOutcome(state, act);
      const why = batch.push(act);
      if (why || !out) return fail(why ?? 'ação inválida na porta');
      if (intent.action === 'arrombar' && out.opened) {
        const w = batch.push(planBreakIn(batch.state, intent.door, agent, world, rng).act);
        if (w) return fail(w);
      }
      if (out.opened) spotsAlong(batch, world, {});
      return done(null);
    }
    case 'approach': {
      const { act } = planApproach(state, world, rng);
      const why = batch.push(act) ?? flight(batch, world, agent, act.flee);
      return why ? fail(why) : thenEndTurn(batch, world);
    }
    case 'startTalk':
      return done(batch.push({ type: 'startTalk', agent, enemy: intent.enemy }));
    case 'ask':
      return done(batch.push(planAsk(state, intent.key, rng)));
    case 'endTalk':
      return done(batch.push(planEndTalk(state, world)));
    case 'inspectPlane': {
      if (!nearPlane(state, world)) return fail('longe do avião');
      const clue = lockedClue(planeState(state));
      return done(
        clue && !state.clueLog.includes(clue) ? batch.push({ type: 'noteClue', clue }) : null,
      );
    }
    case 'enterPlane': {
      const plane = nearPlane(state, world);
      if (!plane || !from) return fail('longe do avião');
      if (!canEnterPlane(planeState(state), false)) return fail('o avião está trancado');
      // até a porta: o hexágono livre colado no avião mais perto dela (não gasta movimento)
      const blocked = moveBlocked(state, world);
      const door = planeDoorSpot(plane.hexes, blocked);
      const path =
        door && !sameHex(door, from)
          ? pathTo(reachableHexes(from, Number.MAX_SAFE_INTEGER, world.area, blocked), door)
          : [];
      if (path.length) {
        const paths = { [agent]: path };
        spotsAlong(batch, world, paths);
        const why = batch.push({ type: 'move', paths, cost: 0 });
        if (why) return fail(why);
      }
      // percepção da cabine: uma vez por agente, só se ainda há o que achar
      const s = batch.state;
      if (
        cabinItemsLeft(new Set(s.found)).length &&
        !s.noticed.includes(CABIN_NOTICE_ID) &&
        !s.noticeRolled.includes(noticeKey(CABIN_NOTICE_ID, agent))
      ) {
        return done(batch.push(planNotice(agent, CABIN_NOTICE_ID, rng)));
      }
      return done(null);
    }
    case 'take': {
      if (!from) return fail(`agente desconhecido: ${agent}`);
      if (intent.item === KEY_PANEL_ID) {
        if (!nearPanel(state, world)) return fail('longe do quadro de chaves');
      } else if (CABIN_ITEMS.some((i) => i.id === intent.item)) {
        const plane = world.burnables.find((t) => t.inspect);
        if (!plane || state.burned.includes(plane.id) || !canBurn(from, plane))
          return fail('longe do avião');
        if (!canEnterPlane(planeState(state), false)) return fail('o avião está trancado');
      } else {
        const hidden = world.hidden.find((h) => h.id === intent.item);
        if (!hidden) return fail(`item desconhecido: ${intent.item}`);
        if (!state.noticed.includes(hidden.id)) return fail('ninguém reparou nisso ainda');
        if (!canReach(from, hidden.spot)) return fail('longe do esconderijo');
      }
      return done(batch.push({ type: 'take', agent, item: intent.item }));
    }
    case 'leaveKey':
      if (!nearPanel(state, world)) return fail('longe do quadro de chaves');
      return done(batch.push({ type: 'leaveKey', agent }));
    case 'burn': {
      const target = world.burnables.find((t) => t.id === intent.target);
      if (!target) return fail(`alvo desconhecido: ${intent.target}`);
      const act = planBurn(state, target);
      if (!act) return fail(`longe demais para queimar (alcance ${BURN_RULES.reach})`);
      const why = batch.push(act);
      return why ? fail(why) : thenEndTurn(batch, world);
    }
    case 'endTurn':
      return thenEndTurn(batch, world);
    case 'endOperation': {
      const progress = {
        enemies: state.enemies,
        noticed: new Set(state.noticed),
        found: new Set(state.found),
        burned: new Set(state.burned),
      };
      if (!canEndMission(world.objectives, progress))
        return fail('os objetivos ainda não liberam o fim');
      return done(batch.push({ type: 'endOperation' }));
    }
    case 'chase':
      return resolveChase(state, world, intent);
  }
}
