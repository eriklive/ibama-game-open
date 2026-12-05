/**
 * O que a tela mostra quando o motor pergunta quem persegue, puro: o carimbo "Perseguir?" (quem
 * pode ir, com a chance de arrancar, e "Deixar fugir") e a escolha de alvo com dois fugindo (qual
 * fica à esquerda e qual à direita de quem olha do agente para eles).
 */
import { initiativeChance } from './chase';
import { ChaseOffer, GameState, chaseStatsOf } from './engine';
import { HexCoord, hexToWorld } from './hex';
import { CHARACTERS } from './maps';

/** O carimbo "Perseguir?". */
export interface ChaseOfferView {
  /** Linha de cima ("Ele vai correr", "Voz de prisão", "Reforço"). */
  readonly kicker: string;
  readonly enemy: string;
  readonly options: readonly { id: string; name: string; steps: number; chance: string }[];
}

/** Uma ficha do carimbo (a mesma cara das fichas de `ui/action-sheet`). */
export interface ChaseSheetOption {
  id: string;
  name: string;
  note: string;
  tone: 'need' | 'free';
  rolls: boolean;
  need?: string;
  label: string;
  button?: 'confirm' | 'cancel';
  glyph?: string;
}

const percent = (p: number): string => `${Math.round(p * 100)}%`;
const nameOf = (id: string): string => CHARACTERS.find((c) => c.id === id)?.name ?? id;

/** O carimbo para o suspeito `enemy`, com os agentes oferecidos (o mais perto primeiro). */
export function chaseOfferView(
  state: GameState,
  enemy: string,
  offers: readonly ChaseOffer[],
  kicker: string,
): ChaseOfferView {
  return {
    kicker,
    enemy,
    options: offers.map((o) => ({
      id: o.agent,
      name: nameOf(o.agent),
      steps: o.path.length,
      chance: percent(initiativeChance(chaseStatsOf(state, o.agent))),
    })),
  };
}

/**
 * As fichas do carimbo: quem pode ir (o primeiro sai no ✕) e "Deixar fugir" (○/Esc). Sem
 * Voltar: deixar fugir é a resposta para não perseguir.
 */
export function chaseOfferSheet(offer: ChaseOfferView, confirmGlyph = '', cancelGlyph = ''): ChaseSheetOption[] {
  return [
    ...offer.options.map(
      (o, i): ChaseSheetOption => ({
        id: o.id,
        name: `${o.name} vai`,
        note: `iniciativa · ${o.steps} hex até ele`,
        tone: 'need',
        rolls: true,
        need: o.chance,
        label: `${o.name} persegue: ${o.chance} de arrancar`,
        ...(i === 0 ? { button: 'confirm' as const, glyph: confirmGlyph } : {}),
      }),
    ),
    {
      id: 'skip',
      name: 'Deixar fugir',
      note: 'ele corre como sempre',
      tone: 'free',
      rolls: false,
      label: 'Deixar fugir',
      button: 'cancel',
      glyph: cancelGlyph,
    },
  ];
}

/**
 * Os suspeitos da escolha de alvo, da esquerda para a direita de quem olha do agente para o meio
 * deles (produto vetorial no plano), com a etiqueta de cada um ("esquerda"/"direita" com dois;
 * "1", "2"… com mais).
 */
export function targetOptions(
  from: HexCoord,
  enemies: readonly { id: string; name: string; hex: HexCoord }[],
): { enemyId: string; name: string; label: string }[] {
  const w = (h: HexCoord) => hexToWorld(h, 1);
  const a = w(from);
  const n = enemies.length;
  const mid = enemies.reduce((m, e) => ({ x: m.x + w(e.hex).x / n, z: m.z + w(e.hex).z / n }), { x: 0, z: 0 });
  const f = { x: mid.x - a.x, z: mid.z - a.z };
  const across = (h: HexCoord) => f.x * (w(h).z - a.z) - f.z * (w(h).x - a.x);
  return [...enemies]
    .sort((p, q) => across(p.hex) - across(q.hex))
    .map((e, i, all) => ({
      enemyId: e.id,
      name: e.name,
      label: all.length === 2 ? (i === 0 ? 'esquerda' : 'direita') : `${i + 1}`,
    }));
}
