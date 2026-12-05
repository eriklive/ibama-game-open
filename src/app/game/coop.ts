/**
 * Textos do cooperativo na tela do jogo, puros: de quem é a vez, quem o servidor espera e quem
 * caiu ou voltou. A tela lê o estado (`GameState`) e a sala (`LobbyView`) do `NetService` e mostra
 * o que estas funções devolvem (ver `ui/turn-banner`).
 */
import type { EnemyWait } from './engine/enemy-step';
import { GameState, activeAgent } from './engine/state';
import { CHARACTERS } from './maps';
import { AgentId, LobbyView, isAgent, pendingAnswer } from './net/protocol';

/** Nome do agente ("Davi"). */
export const agentName = (id: string): string => CHARACTERS.find((c) => c.id === id)?.name ?? id;

/** Nome do jogador na sala. */
export const playerName = (lobby: LobbyView | null, id: string | null): string =>
  (id && lobby?.players.find((p) => p.id === id)?.name) || 'outro jogador';

/** Quem joga com o agente agora (o nome), ou `null` fora da sala. */
export function controllerName(lobby: LobbyView | null, agent: string): string | null {
  if (!lobby || !isAgent(agent)) return null;
  const id = lobby.agents[agent].controller;
  return id ? playerName(lobby, id) : null;
}

/** O que cada espera é, para "esperando Fulano …". */
const WAIT_TEXT: Readonly<Record<EnemyWait, string>> = {
  oferta: 'decidir quem persegue',
  alvo: 'escolher o alvo',
  corrida: 'terminar a corrida',
};

export interface TurnBanner {
  readonly text: string;
  /** `turn`: a vez de outro jogador; `wait`: o servidor espera a resposta de outro jogador. */
  readonly tone: 'turn' | 'wait';
}

/**
 * O aviso discreto de quem não está agindo: "Vez de Davi (Bia)", ou "Esperando Bia escolher o
 * alvo". `null` quando sou eu quem age (ou na partida encerrada, ou no turno inimigo sem espera).
 */
export function turnBanner(
  state: GameState,
  lobby: LobbyView | null,
  me: string | null,
  doing: string | null = null,
): TurnBanner | null {
  if (state.over || !lobby) return null;
  const pending = pendingAnswer(state, lobby);
  if (pending) {
    if (pending.player === me) return null;
    const who = playerName(lobby, pending.player);
    const suspect = (state.chase && state.enemies.find((e) => e.id === state.chase!.enemy)?.name) || 'o suspeito';
    const chase = pending.wait === 'corrida' ? ` (${agentName(pending.agent)} persegue ${suspect})` : '';
    return { text: `Esperando ${who} ${WAIT_TEXT[pending.wait]}${chase}`, tone: 'wait' };
  }
  if (state.enemyTurn || state.arrest || state.chase) return null;
  const active = activeAgent(state);
  if (!isAgent(active)) return null;
  const controller = lobby.agents[active].controller;
  if (controller === me) return null;
  const what = doing ? `: ${doing}` : '';
  return { text: `Vez de ${agentName(active)} (${playerName(lobby, controller)})${what}`, tone: 'turn' };
}

/**
 * Avisos de quem caiu ou voltou, comparando a sala de antes com a de agora: "Bia caiu: Davi
 * passa para Ana", "Bia voltou".
 */
export function presenceNotices(prev: LobbyView | null, next: LobbyView | null): string[] {
  if (!prev || !next || prev.code !== next.code) return [];
  const out: string[] = [];
  for (const p of next.players) {
    const before = prev.players.find((q) => q.id === p.id);
    if (!before || before.connected === p.connected) continue;
    if (p.connected) {
      out.push(`${p.name} voltou`);
      continue;
    }
    const moved = (Object.keys(next.agents) as AgentId[])
      .filter((a) => next.agents[a].owner === p.id && next.agents[a].controller !== p.id)
      .map((a) => `${agentName(a)} passa para ${playerName(next, next.agents[a].controller)}`);
    out.push(`${p.name} caiu${moved.length ? `: ${moved.join(', ')}` : ''}`);
  }
  for (const p of prev.players) {
    if (!next.players.some((q) => q.id === p.id)) out.push(`${p.name} saiu da sala`);
  }
  return out;
}
