/**
 * Motor da partida (ver `docs/multiplayer.md`): `GameState` mudado só por `GameAction`.
 * `validateAction` diz se a ação vale; `applyAction` aplica. No multiplayer, o servidor roda
 * os dois e transmite a ação; cada cliente aplica e anima.
 */
import { EnemyAction, ENEMY_ACTIONS, applyEnemy, validateEnemy } from './enemy-turn';
import { APPROACH_ACTIONS, ApproachAction, applyApproach, validateApproach } from './approach';
import { DOORS_ACTIONS, DoorsAction, applyDoors, validateDoors } from './doors';
import { EVIDENCE_ACTIONS, EvidenceAction, applyEvidence, validateEvidence } from './evidence';
import { CHASE_ACTIONS, ChaseAction, applyChase, busyFor, validateChase } from './chase';
import { TALK_ACTIONS, TalkAction, applyTalk, validateTalk } from './talk';
import { FIRE_ACTIONS, FireAction, applyFire, validateFire } from './fire';
import { GROUP_ACTIONS, GroupAction, applyGroup, validateGroup } from './group';
import { GameState } from './state';
import { TurnAction, applyTurn, validateTurn } from './turn';

export type GameAction =
  | TurnAction
  | EnemyAction
  | GroupAction
  | DoorsAction
  | ApproachAction
  | EvidenceAction
  | TalkAction
  | FireAction
  | ChaseAction;

const isEnemyAction = (a: GameAction): a is EnemyAction => ENEMY_ACTIONS.has(a.type);
const isGroupAction = (a: GameAction): a is GroupAction => GROUP_ACTIONS.has(a.type);
const isDoorsAction = (a: GameAction): a is DoorsAction => DOORS_ACTIONS.has(a.type);
const isApproachAction = (a: GameAction): a is ApproachAction => APPROACH_ACTIONS.has(a.type);
const isEvidenceAction = (a: GameAction): a is EvidenceAction => EVIDENCE_ACTIONS.has(a.type);
const isTalkAction = (a: GameAction): a is TalkAction => TALK_ACTIONS.has(a.type);
const isFireAction = (a: GameAction): a is FireAction => FIRE_ACTIONS.has(a.type);
const isChaseAction = (a: GameAction): a is ChaseAction => CHASE_ACTIONS.has(a.type);

/** Por que a ação não vale neste estado, ou `null` se vale. */
export function validateAction(state: GameState, action: GameAction): string | null {
  const busy = busyFor(state, action, isEnemyAction(action));
  if (busy) return busy;
  if (isChaseAction(action)) return validateChase(state, action);
  if (isEnemyAction(action)) return validateEnemy(state, action);
  if (isGroupAction(action)) return validateGroup(state, action);
  if (isDoorsAction(action)) return validateDoors(state, action);
  if (isApproachAction(action)) return validateApproach(state, action);
  if (isEvidenceAction(action)) return validateEvidence(state, action);
  if (isTalkAction(action)) return validateTalk(state, action);
  if (isFireAction(action)) return validateFire(state, action);
  return validateTurn(state, action);
}

/** Aplica uma ação (que já passou por `validateAction`) e devolve o estado novo. */
export function applyAction(state: GameState, action: GameAction): GameState {
  if (isChaseAction(action)) return applyChase(state, action);
  if (isEnemyAction(action)) return applyEnemy(state, action);
  if (isGroupAction(action)) return applyGroup(state, action);
  if (isDoorsAction(action)) return applyDoors(state, action);
  if (isApproachAction(action)) return applyApproach(state, action);
  if (isEvidenceAction(action)) return applyEvidence(state, action);
  if (isTalkAction(action)) return applyTalk(state, action);
  if (isFireAction(action)) return applyFire(state, action);
  return applyTurn(state, action);
}

export * from './state';
export type { TurnAction } from './turn';
export { movementFor } from './turn';
export type { EnemyAction, Sighting } from './enemy-turn';
export { blockedFor, firstSighting, planFleeAct, planPatrolAct } from './enemy-turn';
export type { GroupAction } from './group';
export { planMove, planRally, planReline, rallyFree, rallyOptions } from './group';
export type { DoorsAction } from './doors';
export {
  breakInBoostOf,
  doorNeedFor,
  doorOutcome,
  pickBonusOf,
  planBreakIn,
  planDoor,
} from './doors';
export type { ApproachAction } from './approach';
export { approachPreview, approachZonesFor, openArrest, planApproach } from './approach';
export type { EvidenceAction } from './evidence';
export { noticeKey, noticePasses, planNotice } from './evidence';
export type { FieldNoteData, TalkAction, TalkSession } from './talk';
export { askResult, cluesOf, memoryOf, planAsk, planEndTalk } from './talk';
export type { FireAction } from './fire';
export { planBurn } from './fire';
export type {
  ArrestSession,
  ChaseAction,
  ChaseCause,
  ChaseOffer,
  ChaseSession,
  ChaseStage,
  EnemyTurnSession,
  TargetChoice,
} from './chase';
export {
  chaseAgentsOf,
  chaseRoute,
  chaseStatsOf,
  chaseTrack,
  planInitiative,
  runningChase,
} from './chase';
export type { EnemyWait } from './enemy-step';
export { planEnemyStep, waitingFor } from './enemy-step';
export type { MatchSetup, MatchWorld } from './setup';
export {
  TEAM,
  buildWorld,
  initialMatchState,
  loadoutFromPoints,
  normalizePoints,
  pointsProblem,
  setupMatch,
} from './setup';
export type { ChaseIntent, GameIntent, IntentResult, IntentType } from './intent';
export {
  CHASE_INTENT_FOR,
  INTENT_TYPES,
  intentAgent,
  intentTurnProblem,
  intentWaitProblem,
  moveBlocked,
  movePath,
  moveReach,
  resolveEnemyStep,
  resolveIntent,
  waitingAgent,
} from './intent';
