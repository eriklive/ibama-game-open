/**
 * Sala de espera do cooperativo, em regra pura: o que a interface mostra a partir do `LobbyView`
 * que o servidor manda (quem é quem, de quem é cada agente, quem pode mexer em quê), os textos de
 * erro em linguagem de gente e para onde a tela vai (sala ou partida). Sem Angular e sem DOM: as
 * telas (`screens/start`, `screens/lobby`) e os componentes (`ui/coop-entry`, `ui/room-panel`,
 * `ui/loadout-sheet`) só leem daqui.
 *
 * Contrato com a tela do jogo (ver `docs/multiplayer.md`): a partida online abre em
 * `#/jogo/<mapa>?sala=<código>`; com o `sala`, a tela do jogo lê o `NetService`.
 */
import { CLASS_INFO, classBaseStats, classOf } from './agent-class';
import { CHARACTERS } from './maps';
import type { FatalError, LobbyView, ServerMessage } from './net/protocol';
import { AGENTS, AgentId, ROOM_CODE_LENGTH, isRoomCode, normalizeRoomCode } from './net/protocol';
import { Stats, freePoints } from './stats';

/** Nome do query param da sala nas rotas do cooperativo (`?sala=ABCD`). */
export const ROOM_PARAM = 'sala';

/** Chave do `localStorage` com o nome do jogador (lembrado entre visitas). */
export const PLAYER_NAME_KEY = 'ibama.jogador';

/** Um jogador na lista da sala. */
export interface RoomPlayer {
  readonly id: string;
  readonly name: string;
  /** Faz as vezes de dono da sala agora. */
  readonly host: boolean;
  readonly me: boolean;
  readonly connected: boolean;
  /** Nomes dos agentes que ele pegou. */
  readonly agents: readonly string[];
}

/** Um agente na sala. */
export interface RoomAgent {
  readonly id: AgentId;
  readonly name: string;
  /** Cor do agente em CSS (`#rrggbb`). */
  readonly color: string;
  readonly captain: boolean;
  /** "Capitão" ou "Agente". */
  readonly className: string;
  readonly ownerId: string | null;
  /** Nome de quem pegou (`null`: livre). */
  readonly ownerName: string | null;
  /** Peguei eu. */
  readonly mine: boolean;
  /** Ninguém pegou. */
  readonly free: boolean;
  /** Posso pegar (está livre). */
  readonly canPick: boolean;
  /** Posso soltar (é meu). */
  readonly canRelease: boolean;
  /** Posso mexer na ficha (sou quem joga com ele agora: o dono dele, ou o dono da sala se ele está livre ou o dono caiu). */
  readonly canEdit: boolean;
  /** O dono dele caiu. */
  readonly ownerAway: boolean;
  /** Linha curta para a plaquinha: "você", "Ana", "livre", "Ana (caiu)". */
  readonly tag: string;
  readonly points: Stats;
  /** Base de atributos da classe (para a ficha). */
  readonly base: Stats;
  readonly freePoints: number;
}

/** Tudo o que a sala de espera mostra. */
export interface RoomModel {
  readonly code: string;
  readonly mapId: string;
  readonly playing: boolean;
  readonly isHost: boolean;
  readonly hostName: string;
  readonly players: readonly RoomPlayer[];
  readonly agents: readonly RoomAgent[];
  readonly captain: AgentId | null;
  /** Para o dono: o que acontece com os agentes livres ao começar. */
  readonly startNote: string;
  /** Para quem não é o dono: "Esperando Ana começar". `null` para o dono. */
  readonly waiting: string | null;
  /** Vagas que sobram na sala. */
  readonly seatsLeft: number;
}

const agentName = (id: string): string => CHARACTERS.find((c) => c.id === id)?.name ?? id;
const agentColor = (id: string): string => {
  const c = CHARACTERS.find((x) => x.id === id)?.color ?? 0x888888;
  return `#${c.toString(16).padStart(6, '0')}`;
};

/** "Ana", "Ana e Bia", "Ana, Bia e Caio". */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

/** Monta o que a sala mostra para o jogador `me` (o `playerId` da sessão; `null` antes do `welcome`). */
export function roomModel(lobby: LobbyView, me: string | null, maxPlayers = 3): RoomModel {
  const byId = new Map(lobby.players.map((p) => [p.id, p]));
  const nameOf = (id: string | null): string | null => (id ? (byId.get(id)?.name ?? '?') : null);
  const isHost = !!me && lobby.host === me;
  const hostName = nameOf(lobby.host) ?? '';

  const agents: RoomAgent[] = AGENTS.map((id) => {
    const slot = lobby.agents[id];
    const owner = slot.owner;
    const ownerAway = !!owner && byId.get(owner)?.connected === false;
    const mine = !!me && owner === me;
    const cls = classOf(id, lobby.captain);
    const ownerName = nameOf(owner);
    return {
      id,
      name: agentName(id),
      color: agentColor(id),
      captain: lobby.captain === id,
      className: CLASS_INFO[cls].name,
      ownerId: owner,
      ownerName,
      mine,
      free: !owner,
      canPick: lobby.phase === 'lobby' && !!me && !owner,
      canRelease: lobby.phase === 'lobby' && mine,
      canEdit: lobby.phase === 'lobby' && !!me && slot.controller === me,
      ownerAway,
      tag: mine ? 'você' : owner ? `${ownerName}${ownerAway ? ' (caiu)' : ''}` : 'livre',
      points: slot.points,
      base: classBaseStats(cls),
      freePoints: freePoints(slot.points),
    };
  });

  const players: RoomPlayer[] = lobby.players.map((p) => ({
    id: p.id,
    name: p.name,
    host: p.id === lobby.host,
    me: p.id === me,
    connected: p.connected,
    agents: agents.filter((a) => a.ownerId === p.id).map((a) => a.name),
  }));

  const free = agents.filter((a) => a.free).map((a) => a.name);
  const startNote = !free.length
    ? 'Cada agente já tem jogador.'
    : `${listNames(free)} ${free.length > 1 ? 'ficam' : 'fica'} com você.`;

  return {
    code: lobby.code,
    mapId: lobby.mapId,
    playing: lobby.phase === 'playing',
    isHost,
    hostName,
    players,
    agents,
    captain: lobby.captain,
    startNote,
    waiting: isHost ? null : `Esperando ${hostName} começar`,
    seatsLeft: Math.max(0, maxPlayers - lobby.players.length),
  };
}

// ---------- para onde ir ----------

/** Rota de destino do cooperativo (`commands` do `Router` mais o `?sala=`). */
export interface CoopTarget {
  readonly commands: readonly string[];
  readonly code: string;
}

/**
 * Para onde a tela vai com o que chegou do servidor: sala de espera (`/lobby/<mapa>`) ou, com a
 * partida andando e o estado já recebido (`snapshot`), a partida (`/jogo/<mapa>`). `null`: ainda
 * não há sala (ou a partida começou e o `snapshot` não chegou).
 */
export function coopTarget(lobby: LobbyView | null, hasState: boolean): CoopTarget | null {
  if (!lobby) return null;
  if (lobby.phase === 'playing') return hasState ? { commands: ['/jogo', lobby.mapId], code: lobby.code } : null;
  return { commands: ['/lobby', lobby.mapId], code: lobby.code };
}

/** Endereço para mandar aos outros (abre a tela inicial com a sala preenchida). */
export function inviteUrl(page: { origin: string; pathname: string }, code: string): string {
  return `${page.origin}${page.pathname}#/?${ROOM_PARAM}=${code}`;
}

/** O que o jogador digitou como código: normalizado, ou o problema. */
export function parseRoomCode(raw: string): { code: string } | { problem: string } {
  const code = normalizeRoomCode(raw);
  if (!code) return { problem: 'Digite o código da sala.' };
  if (code.length !== ROOM_CODE_LENGTH)
    return { problem: `O código da sala tem ${ROOM_CODE_LENGTH} letras.` };
  if (!isRoomCode(code)) return { problem: 'Esse código não existe: confira as letras.' };
  return { code };
}

// ---------- textos ----------

/** Erro que impediu entrar na sala, em linguagem de gente. */
export function fatalErrorText(code: FatalError, room?: string | null): string {
  const sala = room ? `a sala ${room}` : 'essa sala';
  switch (code) {
    case 'room-not-found':
      return `Não achei ${sala}. Confira o código (ou ela já fechou).`;
    case 'room-full':
      return `${cap(sala)} já está cheia: são até 3 jogadores.`;
    case 'in-progress':
      return `A partida ${room ? `da sala ${room}` : 'dessa sala'} já começou. Só volta quem já estava nela.`;
    case 'version':
      return 'Seu jogo e o servidor estão em versões diferentes. Recarregue a página; se não resolver, quem cuida do servidor precisa atualizá-lo.';
    case 'server-full':
      return 'O servidor está lotado agora. Tente de novo daqui a pouco.';
  }
}

/** Por que a sala fechou (`null`: saída do próprio jogador, nada a dizer). */
export function closedText(reason: Extract<ServerMessage, { t: 'closed' }>['reason']): string | null {
  switch (reason) {
    case 'expired':
      return 'A sala fechou: ficou tempo demais sem ninguém.';
    case 'shutdown':
      return 'O servidor foi desligado e a sala fechou.';
    case 'replaced':
      return 'Esta sala foi aberta em outra aba ou aparelho; aqui ela saiu. Para voltar, use "Voltar para a sala".';
    case 'left':
      return null;
  }
}

/** Recusa do servidor com o nome dos agentes no lugar do id ("davi já é de Ana" → "Davi já é de Ana"). */
export function rejectedText(reason: string): string {
  const text = reason.replace(/\b(helena|davi|iara)\b/g, (id) => agentName(id));
  return cap(text);
}

const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

// ---------- servidor ----------

/** A resposta de `/saude` é do servidor do jogo? */
export function isGameServerHealth(body: unknown): boolean {
  return (
    !!body &&
    typeof body === 'object' &&
    (body as Record<string, unknown>)['ok'] === true &&
    typeof (body as Record<string, unknown>)['protocol'] === 'number'
  );
}
