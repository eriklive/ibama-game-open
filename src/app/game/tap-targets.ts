/**
 * Alvos que se tocam direto no tabuleiro para interagir: as portas fechadas, o quadro de chaves,
 * os móveis com algo percebido, os NPCs rendidos com conversa, os queimáveis (o avião, os
 * suprimentos) e as máquinas (a retroescavadeira: um alvo só, com a ficha dos pontos de queima). Puro: a tela monta o contexto, pergunta o alvo pelo id e decide a ação pelo
 * `what` (ver `GameScreen.tapTarget`).
 */
import type { Burnable } from './burn';
import { canBurn } from './burn';
import { Door, isOpen, nextToDoor } from './door';
import type { EnemyState } from './enemies';
import { HexArea, HexCoord, pathTo, reachableHexes } from './hex';
import { INTERROGATION_RULES, hasDialogue, inAura } from './interrogation';
import type { GameMap } from './maps';
import { npcClass } from './npc-dialogue';
import { nextToPanel } from './plane';
import { HiddenItem, canReach } from './search';
import { MACHINE_SPECS, MapMachine, machineDisabled, machineHexes } from './machine';

/** Prefixo do id de alvo das portas fechadas (`porta:<col,row>`). */
export const DOOR_TARGET = 'porta:';
/** Id de alvo do quadro de chaves. */
export const KEY_TARGET = 'quadro-chaves';
/** Prefixo do id de alvo dos móveis com algo percebido (`movel:<id do item escondido>`). */
export const SPOT_TARGET = 'movel:';
/** Prefixo do id de alvo dos NPCs rendidos (`npc:<id>`). */
export const NPC_TARGET = 'npc:';
/** Prefixo do id de alvo das máquinas (`maquina:<id>`): a ficha dela traz a cabine e os pontos de queima. */
export const MACHINE_TARGET = 'maquina:';

/** O que o alvo é (a tela escolhe a ação por isto). */
export type TapTargetKind =
  | { readonly kind: 'door'; readonly key: string }
  | { readonly kind: 'keys' }
  | { readonly kind: 'spot'; readonly item: HiddenItem }
  | { readonly kind: 'npc'; readonly enemy: EnemyState }
  | { readonly kind: 'burn'; readonly target: Burnable }
  | { readonly kind: 'machine'; readonly machine: MapMachine };

export interface TapTarget {
  readonly id: string;
  /** Dá para agir daqui (colado no alvo). */
  near(h: HexCoord): boolean;
  /** Movimento que precisa sobrar depois de chegar (conversar gasta a primeira pergunta). */
  readonly spare: number;
  /** Aviso quando não há caminho até ele. */
  readonly far: string;
  readonly what: TapTargetKind;
}

/** O que os alvos precisam saber da partida. */
export interface TapContext {
  readonly map: GameMap | undefined;
  readonly doors: ReadonlyMap<string, Door>;
  readonly enemies: readonly EnemyState[];
  readonly burned: ReadonlySet<string>;
  /** O quadro de chaves foi percebido e a chave ainda está lá. */
  readonly panelNoticed: boolean;
  /** Móveis de esconderijos percebidos e ainda não achados. */
  readonly spots: readonly HiddenItem[];
}

/** O alvo de id `id`, ou `null` se ele não existe mais (a porta abriu, queimou, a chave saiu…). */
export function tapTargetOf(id: string, ctx: TapContext): TapTarget | null {
  if (id.startsWith(DOOR_TARGET)) {
    const key = id.slice(DOOR_TARGET.length);
    const door = ctx.doors.get(key);
    if (!door || isOpen(door)) return null;
    return {
      id,
      near: (h) => nextToDoor(h, door.hex),
      spare: 0,
      far: 'Chegue colado na porta para interagir com ela',
      what: { kind: 'door', key },
    };
  }
  if (id === KEY_TARGET) {
    const panel = ctx.map?.keyPanel;
    if (!panel || !ctx.panelNoticed) return null;
    return {
      id,
      near: (h) => nextToPanel(h, panel),
      spare: 0,
      far: 'Chegue colado no quadro de chaves para olhar de perto',
      what: { kind: 'keys' },
    };
  }
  if (id.startsWith(SPOT_TARGET)) {
    const item = ctx.spots.find((h) => SPOT_TARGET + h.id === id);
    if (!item) return null;
    return {
      id,
      near: (h) => canReach(h, item.spot),
      spare: 0,
      far: `Chegue colado ${item.at} para olhar de perto`,
      what: { kind: 'spot', item },
    };
  }
  if (id.startsWith(NPC_TARGET)) {
    const e = ctx.enemies.find((x) => NPC_TARGET + x.id === id && x.status === 'surrendered');
    if (!e || !hasDialogue(npcClass(e.npc))) return null;
    return {
      id,
      near: (h) => inAura(h, e.hex),
      spare: INTERROGATION_RULES.moveCost,
      far: `Chegue perto de ${e.name} para conversar`,
      what: { kind: 'npc', enemy: e },
    };
  }
  if (id.startsWith(MACHINE_TARGET)) {
    const m = ctx.map?.machines?.find((x) => MACHINE_TARGET + x.id === id);
    if (!m || machineDisabled(m, ctx.burned)) return null;
    const hexes = machineHexes(m);
    const spec = MACHINE_SPECS[m.kind];
    return {
      id,
      near: (h) => canBurn(h, { id, name: spec.name, short: spec.short, hexes }),
      spare: 0,
      far: `Chegue colado n${spec.name} para interagir`,
      what: { kind: 'machine', machine: m },
    };
  }
  // os pontos de queima das máquinas não se tocam soltos: vão pela ficha da máquina
  const t = (ctx.map?.burnables ?? []).find((b) => b.id === id && !b.machine && !ctx.burned.has(b.id));
  return t
    ? {
        id,
        near: (h) => canBurn(h, t),
        spare: 0,
        far: `Chegue colado n${t.name} para interagir`,
        what: { kind: 'burn', target: t },
      }
    : null;
}

/**
 * Tudo o que tem contorno pulsante no tabuleiro: os queimáveis ainda inteiros, as portas fechadas,
 * o quadro de chaves (percebido, com a chave) e os móveis percebidos. Os NPCs rendidos vão à parte.
 */
export function tapTargetList(ctx: TapContext): { id: string; hexes: HexCoord[] }[] {
  const list = (ctx.map?.burnables ?? [])
    .filter((b) => !b.machine && !ctx.burned.has(b.id))
    .map((b) => ({ id: b.id, hexes: [...b.hexes] }));
  for (const m of ctx.map?.machines ?? []) {
    if (!machineDisabled(m, ctx.burned)) list.push({ id: MACHINE_TARGET + m.id, hexes: machineHexes(m) });
  }
  for (const [key, d] of ctx.doors) if (!isOpen(d)) list.push({ id: DOOR_TARGET + key, hexes: [d.hex] });
  const panel = ctx.map?.keyPanel;
  if (panel && ctx.panelNoticed) list.push({ id: KEY_TARGET, hexes: [panel.spot] });
  for (const h of ctx.spots) list.push({ id: SPOT_TARGET + h.id, hexes: [h.spot] });
  return list;
}

/**
 * O destino mais barato, dentro do movimento (`budget`), de onde dá para agir no alvo (`near`), ou
 * `null`. `destinations` são as chaves `col,row` livres; `reach`, o custo de cada uma.
 */
export function nearestStop(
  destinations: Iterable<string>,
  reach: ReadonlyMap<string, { readonly cost: number }>,
  budget: number,
  near: (h: HexCoord) => boolean,
): HexCoord | null {
  let best: HexCoord | null = null;
  let bestCost = Infinity;
  for (const key of destinations) {
    const [col, row] = key.split(',').map(Number);
    const h = { col, row };
    const cost = reach.get(key)?.cost ?? Infinity;
    if (cost < bestCost && cost <= budget && near(h)) {
      best = h;
      bestCost = cost;
    }
  }
  return best;
}

/**
 * Caminho mais curto até ficar colado no alvo, sem o limite de movimento (o hexágono de chegada e
 * os passos até ele), ou `null` se não há como chegar.
 */
export function farRoute(
  from: HexCoord,
  near: (h: HexCoord) => boolean,
  occupied: ReadonlySet<string>,
  area: HexArea,
  blocked: ReadonlySet<string>,
): { hex: HexCoord; path: HexCoord[] } | null {
  const all = reachableHexes(from, Number.MAX_SAFE_INTEGER, area, blocked);
  let best: { coord: HexCoord; cost: number } | null = null;
  for (const [key, node] of all) {
    if (occupied.has(key) || !near(node.coord)) continue;
    if (!best || node.cost < best.cost) best = node;
  }
  return best ? { hex: best.coord, path: pathTo(all, best.coord) } : null;
}
