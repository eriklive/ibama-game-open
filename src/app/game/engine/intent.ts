/**
 * Intenções: o que o jogador **quer** fazer, sem nenhum dado sorteado. No multiplayer o cliente
 * manda uma `GameIntent`; o servidor confere a espera do motor (`intentWaitProblem`), o dono
 * (`intentAgent`) e a fase da vez (`intentTurnProblem`), resolve com o próprio `rng`
 * (`resolveIntent`: chama o `plan*` certo) e transmite as `GameAction` já resolvidas, que todos
 * aplicam no mesmo motor.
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
 * | `approach` | `approach`; se ninguém correu, o fim da vez (senão a voz de prisão: passos do motor) |
 * | `startTalk` / `ask` / `endTalk` | `startTalk` / `ask` / `endTalk` (e o `spot` do comparsa entregue, se ele já enxerga alguém) |
 * | `inspectPlane` | `noteClue` (avião trancado), se ainda não anotado |
 * | `enterPlane` | `move` de custo 0 até a porta do avião, `spot`, `notice` da cabine |
 * | `enterMachine` | `move` de custo 0 até a porta da cabine da máquina, `spot` |
 * | `take` | `take` (achado, chave do avião ou peça da cabine) |
 * | `leaveKey` | `leaveKey` |
 * | `burn` | `burn` e o fim da vez |
 * | `endTurn` | `reline` (quem jogou vai para o fim da fila) e `nextAgent`, ou o turno inimigo |
 * | `endOperation` | `endOperation` |
 * | `pickChaser` / `pickTarget` / `chaseResult` | a resposta à espera do motor (ver abaixo) |
 *
 * **Passos do motor (turno inimigo e voz de prisão):** quando o último da ordem passa e ainda há
 * inimigo agindo, `resolveIntent` devolve `enemyTurn: true`: quem conduz aplica
 * `startEnemyTurn` e repete `resolveEnemyStep` (cada chamada é **um** passo de `planEnemyStep`,
 * uma leva) até ele devolver `null`. A abordagem em que alguém corre abre a voz de prisão
 * (`arrest`), conduzida do mesmo jeito. O passo que fecha a sessão já traz o que vem depois, como
 * na tela: `endArrest` com o fim da vez de quem abordou; `endEnemyTurn` com `nextAgent`.
 *
 * **Espera:** `resolveEnemyStep` devolve `null` também quando o motor espera um jogador
 * (`waitingFor`: `oferta`, `alvo` ou `corrida`). A resposta é uma intenção de perseguição
 * (`ChaseIntent`) que só o controller de `waitingAgent` pode mandar, mesmo fora da vez dele;
 * depois dela, quem conduz volta a repetir `resolveEnemyStep`. Enquanto uma sessão está aberta,
 * as outras intenções são recusadas (`intentWaitProblem`).
 */
import { BURN_RULES, canBurn } from '../burn';
import { doorOutcome, planBreakIn, planDoor } from './doors';
import type { DoorAction } from '../door';
import { canAct, onBoard } from '../enemies';
import { rollDice } from '../dice';
import { toBack, toFront } from '../group';
import { HexCoord, hexKey, pathTo, reachableHexes, sameHex } from '../hex';
import { canEndMission } from '../mission';
import { KEY_PANEL_ID, lockedClue, nextToPanel } from '../plane';
import {
  CABIN_ITEMS,
  CABIN_NOTICE_ID,
  cabinItemsLeft,
  canEnterPlane,
  planeDoorSpot,
} from '../plane-cabin';
import { cabDoorSpot, canEnterCab, machineHexes } from '../machine';
import { canReach, needsNoticeRoll } from '../search';
import { MOVE_DICE, type HexRect } from '../maps';
import { planApproach } from './approach';
import type { RunnerEnd } from '../runner';
import { EnemyWait, planEnemyStep, waitingFor } from './enemy-step';
import { firstSighting } from './enemy-turn';
import { noticeKey, planNotice } from './evidence';
import { planBurn } from './fire';
import { planMove, planRally, planReline } from './group';
import { GameAction, applyAction, validateAction } from './index';
import type { MatchWorld } from './setup';
import { GameState, activeAgent, isGrouped, lineOf, positionsOf, solidOf } from './state';
import { planAsk, planEndTalk } from './talk';

/**
 * As respostas à espera do motor no turno inimigo e na voz de prisão (ver `waitingFor`). Cada
 * uma vira a ação de mesmo nome em `engine/chase.ts`, conferida pelo motor.
 */
export type ChaseIntent =
  /**
   * O carimbo "Perseguir?" (`oferta`): quem vai atrás, um dos oferecidos (`ChaseSession.offers`),
   * ou `null`, deixa ir.
   */
  | { readonly type: 'pickChaser'; readonly agent: string | null }
  /**
   * A escolha de alvo (`alvo`): qual dos suspeitos o agente da escolha (`TargetChoice.agent`)
   * persegue, ou `null`, nenhum.
   */
  | { readonly type: 'pickTarget'; readonly enemy: string | null }
  /**
   * O resultado do reflexo da corrida (`corrida`), que roda no cliente de quem corre: agarrou ou
   * fugiu, e onde cada um parou, como índice na pista (`ChaseSession.track`). O motor confere o
   * que dá (a corrida aberta, as posições na pista, quem fugiu no fim dela).
   */
  | {
      readonly type: 'chaseResult';
      readonly result: RunnerEnd;
      readonly agentAt: number;
      readonly enemyAt: number;
    };

/** Qual intenção responde a cada espera do motor. */
export const CHASE_INTENT_FOR: Readonly<Record<EnemyWait, ChaseIntent['type']>> = {
  oferta: 'pickChaser',
  alvo: 'pickTarget',
  corrida: 'chaseResult',
};

const isChaseIntent = (intent: GameIntent): intent is ChaseIntent =>
  intent.type === 'pickChaser' || intent.type === 'pickTarget' || intent.type === 'chaseResult';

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
  /** Subir na cabine da máquina `machine` (a retroescavadeira): vai até a porta dela. */
  | { readonly type: 'enterMachine'; readonly machine: string }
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
  'enterMachine',
  'take',
  'leaveKey',
  'burn',
  'endTurn',
  'endOperation',
  'pickChaser',
  'pickTarget',
  'chaseResult',
];

export type IntentResult =
  | {
      /** Ações já resolvidas, na ordem em que valem (pode ser vazia: nada a mudar). */
      readonly actions: GameAction[];
      /**
       * Depois destas ações começa o turno inimigo: quem conduz aplica `startEnemyTurn` e repete
       * `resolveEnemyStep` (o último passo traz `endEnemyTurn` e `nextAgent`).
       */
      readonly enemyTurn: boolean;
    }
  | { readonly error: string };

/**
 * O agente de quem o motor espera a resposta agora (ver `waitingFor`), ou `null` se ele não
 * espera ninguém:
 * - `oferta` ("Perseguir?"): o oferecido mais perto do suspeito (`offers[0]`). A decisão é da
 *   equipe, e quem decide é quem joga com ele: escolhe qualquer um dos oferecidos (inclusive o
 *   agente de outro jogador, que então corre) ou deixa ir. Na voz de prisão a oferta é de um só;
 * - `alvo`: o agente da escolha (`TargetChoice.agent`);
 * - `corrida`: quem corre (`ChaseSession.agent`); o reflexo roda no cliente de quem joga com ele.
 */
export function waitingAgent(state: GameState): string | null {
  switch (waitingFor(state)) {
    case 'oferta':
      return state.chase!.offers[0]?.agent ?? null;
    case 'alvo':
      return state.enemyTurn!.target!.agent;
    case 'corrida':
      return state.chase!.agent;
    default:
      return null;
  }
}

/**
 * O agente que a intenção exige: quem pode mandá-la é quem joga com ele. As intenções da vez
 * exigem o agente da vez; as de perseguição, o agente de quem o motor espera a resposta
 * (`waitingAgent`), que pode não ser o da vez (no turno inimigo, ninguém está na vez).
 */
export function intentAgent(state: GameState, intent: GameIntent): string {
  if (isChaseIntent(intent)) return waitingAgent(state) ?? activeAgent(state);
  return activeAgent(state);
}

const WAIT_TEXT: Readonly<Record<EnemyWait, string>> = {
  oferta: 'o "Perseguir?"',
  alvo: 'a escolha de alvo',
  corrida: 'o resultado da corrida',
};

/**
 * A intenção cabe no que o motor está fazendo? Com o turno inimigo, a voz de prisão ou uma
 * perseguição aberta, só vale a resposta à espera (`CHASE_INTENT_FOR`); sem espera, as de
 * perseguição não valem. `null` se cabe.
 */
export function intentWaitProblem(state: GameState, intent: GameIntent): string | null {
  const wait = waitingFor(state);
  if (wait) {
    if (intent.type === CHASE_INTENT_FOR[wait]) return null;
    return `esperando ${WAIT_TEXT[wait]} de ${waitingAgent(state)}`;
  }
  if (isChaseIntent(intent)) return 'ninguém está esperando resposta da perseguição';
  if (state.chase) return 'há uma perseguição em andamento';
  if (state.arrest) return 'a voz de prisão ainda não acabou';
  if (state.enemyTurn) return 'é o turno inimigo';
  return null;
}

/**
 * A vez começa pela rolagem: antes dela só vale `roll`; depois, tudo menos `roll`. `rolled` é
 * se o agente da vez já rolou nesta vez (quem conduz a partida guarda isso). As intenções de
 * perseguição não dependem da vez (ver `intentWaitProblem`).
 */
export function intentTurnProblem(intent: GameIntent, rolled: boolean): string | null {
  if (isChaseIntent(intent)) return null;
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

/**
 * As respostas à espera do motor (a tela: `askEnemyStep`). Cada uma vira a ação de mesmo nome;
 * o motor confere (é a espera certa, o agente foi oferecido, o alvo está na escolha, as posições
 * cabem na pista).
 */
function resolveChase(batch: Batch, intent: ChaseIntent): IntentResult {
  const s = batch.state;
  let why: string | null;
  switch (intent.type) {
    case 'pickChaser':
      why = batch.push({ type: 'pickChaser', agent: intent.agent });
      break;
    case 'pickTarget':
      why = batch.push({
        type: 'pickTarget',
        agent: s.enemyTurn?.target?.agent ?? '',
        enemy: intent.enemy,
      });
      break;
    case 'chaseResult':
      why = batch.push({
        type: 'chaseResult',
        result: intent.result,
        agentAt: intent.agentAt,
        enemyAt: intent.enemyAt,
      });
      break;
  }
  return why ? fail(why) : { actions: batch.actions, enemyTurn: false };
}

/**
 * O próximo passo do turno inimigo ou da voz de prisão, já resolvido, como uma leva (a tela:
 * `runEnemySteps`, um passo por volta). `null`: nada a fazer agora (nenhuma sessão aberta, ou o
 * motor espera um jogador; ver `waitingFor`/`waitingAgent`).
 *
 * O passo que fecha a sessão traz o que a tela faz logo depois: `endArrest` vem com o fim da vez
 * de quem abordou (e pode devolver `enemyTurn: true`, se ele era o último da ordem);
 * `endEnemyTurn` vem com `nextAgent`.
 */
export function resolveEnemyStep(
  state: GameState,
  world: MatchWorld,
  rng: () => number,
): IntentResult | null {
  const act = planEnemyStep(state, world, rng);
  if (!act) return null;
  const batch = new Batch(state);
  const why = batch.push(act);
  if (why) return fail(why);
  if (act.type === 'endArrest') return thenEndTurn(batch, world);
  if (act.type === 'endEnemyTurn') {
    const w = batch.push({ type: 'nextAgent' });
    if (w) return fail(w);
  }
  return { actions: batch.actions, enemyTurn: false };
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
  const busy = intentWaitProblem(state, intent);
  if (busy) return fail(busy);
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
      // quem corre abre a voz de prisão (`arrest`): os passos dela vêm de `resolveEnemyStep`, e
      // o último (`endArrest`) traz o fim da vez; se ninguém correu, a vez acaba aqui
      const { act } = planApproach(state, world, rng);
      const why = batch.push(act);
      if (why) return fail(why);
      return batch.state.arrest ? done(null) : thenEndTurn(batch, world);
    }
    case 'startTalk':
      return done(batch.push({ type: 'startTalk', agent, enemy: intent.enemy }));
    case 'ask':
      return done(batch.push(planAsk(state, intent.key, rng)));
    case 'endTalk': {
      const act = planEndTalk(state, world);
      const why = batch.push(act);
      if (why) return fail(why);
      // o comparsa entregue aparece no mapa: pode já enxergar alguém da equipe
      if (act.revealAt) spotsAlong(batch, world, {});
      return done(null);
    }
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
    case 'enterMachine': {
      const m = world.machines.find((x) => x.id === intent.machine);
      if (!m || !from) return fail(`máquina desconhecida: ${intent.machine}`);
      if (!canBurn(from, { id: m.id, name: '', short: '', hexes: machineHexes(m) })) return fail('longe da máquina');
      if (!canEnterCab(m, new Set(state.burned))) return fail('a cabine já queimou');
      // até a porta da cabine: o hexágono livre colado na máquina mais perto dela (não gasta movimento)
      const blocked = moveBlocked(state, world);
      const door = cabDoorSpot(m, blocked);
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
    case 'pickChaser':
    case 'pickTarget':
    case 'chaseResult':
      return resolveChase(batch, intent);
  }
}
