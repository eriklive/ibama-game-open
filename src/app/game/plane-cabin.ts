import { HexCoord, hexKey, hexNeighbors, hexToWorld } from './hex';
import { PlaneState, lookInside } from './plane';

/**
 * Entrar no avião (issue #125). Com a chave, `olhar dentro` não é mais só um aviso: o agente
 * anda até a porta da cabine (lado oeste, atrás da asa), a câmera vai junto, a porta abre e só
 * então o interior é montado (ver `buildPlaneInterior` em `prop-models.ts`). Lá dentro:
 *
 * - um cockpit básico e gasto: manche (volante de avião), banco do piloto rasgado e remendado;
 * - um **GPS** preso no painel, atrás do manche, e um **rádio** preso no teto: os dois se tocam
 *   e se pegam (vão para os achados da equipe, como a arma do armário) e somem da cabine;
 * - o fundo da fuselagem vazio: tiraram tudo para levar combustível.
 *
 * - a câmera fica parada num eixo (polar), logo depois da porta, e **gira** entre o painel e
 *   o fundo (`CabinOrbit`): entra olhando o painel; o fundo só aparece deslizando a vista (arrasto,
 *   rodinha, setas ou direcional), que vira a câmera para o lado da rolagem (issue #139);
 * - o GPS tem uma luzinha branca piscando no canto de cima e o rádio (um walkie-talkie preso no
 *   teto) uma vermelha (`cabinBlink`): bem sutis, só para quem falhou na percepção ver que tem
 *   algo ali;
 * - ao chegar na porta, quem entra rola **percepção** (uma vez por agente, `CABIN_NOTICE_ID`):
 *   passando, o GPS e o rádio aparecem destacados; falhando, continuam tocáveis, sem destaque. A
 *   ficha nunca conta o que tem lá dentro.
 *
 * **Sair do avião** desmonta o interior e devolve a câmera. Aqui fica só a regra (as etapas, o
 * que ainda está lá e onde fica a porta); o tabuleiro desenha e a tela amarra.
 */

/** Uma peça da cabine que se pega. */
export interface CabinItem {
  /** Id do achado (entra em `found`, como os esconderijos). */
  id: string;
  /** Com artigo, para as frases ("o GPS"). */
  name: string;
  /** Rótulo curto do botão ("GPS"). */
  short: string;
  /** Aviso quando é pega. */
  seized: string;
}

export const CABIN_GPS = 'gps-aviao';
/** Id da percepção da cabine (entra em `noticed` quando alguém repara no GPS e no rádio). */
export const CABIN_NOTICE_ID = 'cabine-aviao';
export const CABIN_RADIO = 'radio-aviao';

/** As peças da cabine, na ordem em que o controle pega (✕). */
export const CABIN_ITEMS: readonly CabinItem[] = [
  {
    id: CABIN_GPS,
    name: 'o GPS',
    short: 'GPS',
    seized: 'GPS apreendido: as rotas do garimpo ficam com a equipe.',
  },
  {
    id: CABIN_RADIO,
    name: 'o rádio',
    short: 'rádio',
    seized: 'Rádio apreendido: acabou a conversa com o garimpo.',
  },
];

/** O que se ouve ao tocar no resto da cabine (gira a cada toque). */
export const CABIN_CLUTTER: readonly string[] = [
  'O banco do piloto está rasgado, remendado com fita.',
  'O manche está gasto onde as mãos seguram. Metade dos mostradores não funciona.',
  'O fundo do avião está vazio: tiraram os bancos para levar galões de combustível.',
];

/** Etapas da entrada: andar até a porta, abrir, ficar dentro, sair. */
export type CabinStage = 'outside' | 'approaching' | 'opening' | 'inside' | 'leaving';

export interface CabinState {
  stage: CabinStage;
  /** Quem entrou (fora: `null`). */
  agent: string | null;
  /** Quantos toques no resto da cabine (escolhe a frase de `CABIN_CLUTTER`). */
  pokes: number;
}

export const INITIAL_CABIN: CabinState = { stage: 'outside', agent: null, pokes: 0 };

export type CabinEvent =
  | { type: 'enter'; agent: string }
  | { type: 'arrived' }
  | { type: 'opened' }
  | { type: 'poke' }
  | { type: 'leave' }
  | { type: 'closed' }
  | { type: 'reset' };

/** Avança as etapas; um evento fora de hora não muda nada. */
export function cabinStep(s: CabinState, e: CabinEvent): CabinState {
  switch (e.type) {
    case 'enter':
      return s.stage === 'outside' ? { stage: 'approaching', agent: e.agent, pokes: 0 } : s;
    case 'arrived':
      return s.stage === 'approaching' ? { ...s, stage: 'opening' } : s;
    case 'opened':
      return s.stage === 'opening' ? { ...s, stage: 'inside' } : s;
    case 'poke':
      return s.stage === 'inside' ? { ...s, pokes: s.pokes + 1 } : s;
    case 'leave':
      return s.stage === 'inside' ? { ...s, stage: 'leaving' } : s;
    case 'closed':
    case 'reset':
      return INITIAL_CABIN;
  }
}

/** O interior só existe (é montado e desenhado) com alguém dentro. */
export const cabinBuilt = (s: CabinState): boolean => s.stage === 'inside';

/** Dá para entrar: o avião abre com a chave e ainda não queimou. */
export const canEnterPlane = (plane: PlaneState, burned: boolean): boolean => !burned && lookInside(plane) === 'open';

/** As peças que ainda estão na cabine (as pegas foram para `found`). */
export const cabinItemsLeft = (found: ReadonlySet<string>): CabinItem[] => CABIN_ITEMS.filter((i) => !found.has(i.id));

/** A peça da cabine com esse id, se ainda estiver lá. */
export const cabinItem = (id: string, found: ReadonlySet<string>): CabinItem | null =>
  cabinItemsLeft(found).find((i) => i.id === id) ?? null;

/** Frase do toque no resto da cabine. */
export const cabinClutter = (s: CabinState): string => CABIN_CLUTTER[s.pokes % CABIN_CLUTTER.length];

/**
 * Texto da ficha da cabine: só como olhar (nunca o que tem lá; isso é com a percepção). Sem nada
 * de valor sobrando, diz que acabou.
 */
export function cabinSummary(found: ReadonlySet<string>): string {
  if (!cabinItemsLeft(found).length) return 'Não sobrou nada de valor: o fundo do avião está vazio.';
  return 'Deslize para olhar o fundo do avião. Toque no que quiser pegar.';
}

/**
 * Porta da cabine em relação ao centro do avião (unidades do mundo, com o avião na escala do
 * mapa): do lado oeste (−X), um pouco à frente do meio (o nariz aponta para +Z). Mesmo desenho
 * de `buildPlane` (`scenery.ts`), dobrado.
 */
export const CABIN_DOOR_OFFSET = { x: -1.05, z: 0.75 } as const;

/** Centro (mundo, hexágono de tamanho 1) do retângulo dos hexágonos do avião, como o tabuleiro o põe. */
export function planeCenter(hexes: readonly HexCoord[]): { x: number; z: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const h of hexes) {
    const w = hexToWorld(h, 1);
    minX = Math.min(minX, w.x);
    maxX = Math.max(maxX, w.x);
    minZ = Math.min(minZ, w.z);
    maxZ = Math.max(maxZ, w.z);
  }
  return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
}

/**
 * Hexágono onde o agente para para entrar: colado no avião, livre (`blocked` traz paredes,
 * carga, inimigos e os outros agentes) e o mais perto da porta da cabine. `null` se não há.
 */
export function planeDoorSpot(hexes: readonly HexCoord[], blocked: ReadonlySet<string>): HexCoord | null {
  if (!hexes.length) return null;
  const plane = new Set(hexes.map(hexKey));
  const c = planeCenter(hexes);
  const door = { x: c.x + CABIN_DOOR_OFFSET.x, z: c.z + CABIN_DOOR_OFFSET.z };
  let best: { h: HexCoord; d: number } | null = null;
  const seen = new Set<string>();
  for (const p of hexes) {
    for (const n of hexNeighbors(p)) {
      const k = hexKey(n);
      if (seen.has(k) || plane.has(k) || blocked.has(k)) continue;
      seen.add(k);
      const w = hexToWorld(n, 1);
      const d = Math.hypot(w.x - door.x, w.z - door.z);
      if (!best || d < best.d) best = { h: n, d };
    }
  }
  return best?.h ?? null;
}

// ---------- vista de dentro (issue #139) ----------

/**
 * A câmera de dentro do avião fica parada num ponto (o eixo, logo depois da porta) e só gira
 * em volta dele, no chão: `front` é o ângulo que olha o painel (onde ela entra, `t = 0`) e `back`
 * o que olha o fundo (`t = 1`). Ângulos em radianos no plano XZ do mundo, com a direção
 * `(cos a, sin a)`: aumentar o ângulo vira a câmera para a **direita** da tela.
 */
export interface CabinOrbit {
  front: number;
  back: number;
  /**
   * Inclinação nas duas pontas (radianos, positivo olha para baixo): reto para o painel (o GPS
   * embaixo, o rádio no teto em cima), para baixo no fundo (o piso vazio, as manchas). Opcional.
   */
  frontPitch?: number;
  backPitch?: number;
}

/** Leva um ângulo para (−π, π]. */
function wrapAngle(a: number): number {
  const w = a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
  return w === -Math.PI ? Math.PI : w;
}

/** Quanto a câmera gira do painel ao fundo, pelo lado mais curto (com sinal). */
export const cabinSpan = (o: CabinOrbit): number => wrapAngle(o.back - o.front);

/** Ângulo da câmera no ponto `t` (0: painel, 1: fundo) do giro. */
export const cabinYaw = (o: CabinOrbit, t: number): number => o.front + cabinSpan(o) * Math.min(1, Math.max(0, t));

/** Inclinação da câmera no ponto `t` do giro (vai de uma ponta à outra junto com o ângulo). */
export function cabinPitch(o: CabinOrbit, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  const a = o.frontPitch ?? 0;
  return a + ((o.backPitch ?? a) - a) * k;
}

/**
 * Arrasto de `dx` px numa tela de `width` px com abertura horizontal `hfov` (radianos): o
 * conteúdo acompanha o dedo, como uma rolagem (arrastar para a esquerda vira a câmera para a
 * direita). Devolve quanto andar no giro (frações, positivo vai para o fundo).
 */
export function cabinDragStep(o: CabinOrbit, dx: number, width: number, hfov: number): number {
  const span = cabinSpan(o);
  if (Math.abs(span) < 1e-6 || width <= 0) return 0;
  return (-dx / width) * hfov / span;
}

/**
 * Setas e direcional: vira a câmera para o lado da tela pedido (`1`: direita, `-1`: esquerda),
 * um passo de `step` do giro. O lado que é o fundo depende de como o giro foi montado.
 */
export const cabinSideStep = (o: CabinOrbit, side: 1 | -1, step = 0.25): number => side * Math.sign(cabinSpan(o) || 1) * step;

/** Ritmo de uma luzinha piscante da cabine (segundos). */
export interface Blink {
  /** De quanto em quanto tempo pisca. */
  period: number;
  /** Quanto dura cada piscada. */
  flash: number;
  /** Atraso, para as luzes não piscarem juntas. */
  phase: number;
}

/** A luz branca do GPS: uma piscada curta a cada 2,4 s. */
export const GPS_BLINK: Blink = { period: 2.4, flash: 0.22, phase: 0 };
/** A luz vermelha do rádio: um pouco mais rápida e fora de compasso com a do GPS. */
export const RADIO_BLINK: Blink = { period: 1.7, flash: 0.18, phase: 0.6 };
/** Com "menos movimento" a luz não pisca: fica acesa, fraca. */
export const BLINK_STEADY = 0.55;

/**
 * Brilho (0 a 1) da luzinha no instante `seconds`: apagada quase o tempo todo, com uma piscada
 * suave (sobe e desce) de `flash` segundos a cada `period`. Com `reduced` ("menos movimento"),
 * fica acesa fixa em `BLINK_STEADY`.
 */
export function cabinBlink(seconds: number, b: Blink, reduced = false): number {
  if (reduced) return BLINK_STEADY;
  const t = (((seconds - b.phase) % b.period) + b.period) % b.period;
  if (t >= b.flash) return 0;
  return Math.sin((Math.PI * t) / b.flash);
}
