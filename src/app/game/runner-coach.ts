/**
 * Modo Corrida — as dicas de gesto (regras puras, testadas em `runner-coach.spec.ts`).
 *
 * - **Primeira vez de cada gesto** (pular, deslizar, virar na curva): quando o obstáculo (ou a
 *   curva) chega perto, a cena desacelera e uma seta desenhada na tela mostra o arrasto. Pertinho
 *   dele, o tempo **para** até o jogador fazer o gesto certo (o errado é ignorado nessa hora).
 *   Feito o gesto, a dica some, a cena volta e aquele gesto fica marcado como aprendido (no
 *   navegador, `HINTS_KEY`).
 * - **Toda curva** (opção de acessibilidade, `CURVE_ARROW_KEY`, desligada por padrão): uma seta
 *   piscando na borda da tela, do lado da curva, até virar.
 */
import type { Side } from './runner-path';
import { RUNNER_RULES, type RunnerEvent } from './runner';

export type HintKind = 'pular' | 'deslizar' | 'curva';
export type HintDir = 'up' | 'down' | 'left' | 'right';

/** O que a tela mostra: a seta do gesto; `teach` é a dica grande (primeira vez). */
export interface HintView {
  kind: HintKind;
  dir: HintDir;
  teach: boolean;
}

export const HINT_KINDS: readonly HintKind[] = ['pular', 'deslizar', 'curva'];

/** Chave no `localStorage` com os gestos já aprendidos (lista separada por vírgula). */
export const HINTS_KEY = 'ibama.corrida.dicas';

export const COACH_RULES = {
  /** A quantas fileiras do obstáculo o tempo para (o pulo começa aqui e passa por cima dele). */
  freezeObstacle: 2.5,
  /** A quantas fileiras da esquina o tempo para (já dentro da janela da curva). */
  freezeCurve: 3,
} as const;

export function readHints(storage: Pick<Storage, 'getItem'> | null = safeStorage()): Set<HintKind> {
  try {
    const raw = storage?.getItem(HINTS_KEY) ?? '';
    return new Set(raw.split(',').filter((s): s is HintKind => HINT_KINDS.includes(s as HintKind)));
  } catch {
    return new Set();
  }
}

export function markHint(
  kind: HintKind,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage(),
): void {
  try {
    const seen = readHints(storage);
    seen.add(kind);
    storage?.setItem(HINTS_KEY, [...seen].join(','));
  } catch {
    // armazenamento bloqueado: a dica volta na próxima corrida
  }
}

/** Chave no `localStorage` da seta nas curvas (acessibilidade): `'1'` ligada. */
export const CURVE_ARROW_KEY = 'ibama.corrida.setaCurva';

export function readCurveArrow(storage: Pick<Storage, 'getItem'> | null = safeStorage()): boolean {
  try {
    return storage?.getItem(CURVE_ARROW_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeCurveArrow(
  on: boolean,
  storage: Pick<Storage, 'setItem'> | null = safeStorage(),
): void {
  try {
    storage?.setItem(CURVE_ARROW_KEY, on ? '1' : '0');
  } catch {
    // armazenamento bloqueado: vale só nesta sessão
  }
}

/** Esquece os gestos aprendidos (o menu Tutoriais mostra as dicas de novo). */
export function resetHints(storage: Pick<Storage, 'removeItem'> | null = safeStorage()): void {
  try {
    storage?.removeItem(HINTS_KEY);
  } catch {
    // idem
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

const dirOfSide = (s: Side): HintDir => (s === 'esquerda' ? 'left' : 'right');

/** O comando do jogador (o mesmo de `RunnerSession.input`). */
export type RunnerCmd = HintDir;

interface Lesson {
  kind: HintKind;
  dir: HintDir;
  /** Onde o tempo para (fileiras do caminho). */
  freezeAt: number;
  /**
   * Obstáculo: a partir de onde o gesto já passa por cima dele (fileiras do caminho). Antes
   * disso o gesto certo fica guardado (`held`) e sai sozinho ao chegar aqui.
   */
  goFrom?: number;
  held?: boolean;
}

/** Quantas fileiras o pulo (ou o deslize) cobre, na velocidade normal. */
const gestureRows = (kind: HintKind): number =>
  RUNNER_RULES.rowsPerSecond * (kind === 'pular' ? RUNNER_RULES.jumpSeconds : RUNNER_RULES.slideSeconds);

export class RunnerCoach {
  private lesson: Lesson | null = null;
  /** A curva que vem aí (a seta na borda), até virar ou bater. */
  private curve: HintDir | null = null;

  constructor(
    private readonly seen: Set<HintKind>,
    private readonly learned: (kind: HintKind) => void = () => {},
    /** Seta piscando na borda em toda curva (acessibilidade). */
    private readonly curveArrow = false,
  ) {}

  /** Ensinando agora (a cena desacelera). */
  get teaching(): boolean {
    return !!this.lesson;
  }

  view(): HintView | null {
    if (this.lesson) return { kind: this.lesson.kind, dir: this.lesson.dir, teach: true };
    if (this.curve && this.curveArrow) return { kind: 'curva', dir: this.curve, teach: false };
    return null;
  }

  /**
   * Velocidade do relógio da corrida: a da cena (`sceneRate`, com o slow) e zero quando a dica
   * espera o gesto, pertinho do obstáculo ou da curva (se o gesto já foi feito, não para).
   */
  timeScale(agentAt: number, sceneRate: number): number {
    if (this.lesson && !this.lesson.held && agentAt >= this.lesson.freezeAt) return 0;
    return sceneRate;
  }

  /** O gesto passa para a corrida? Na dica, só o certo. */
  allows(cmd: RunnerCmd): boolean {
    return !this.lesson || cmd === this.lesson.dir;
  }

  /**
   * O gesto do jogador com o agente em `agentAt`: `pass` vai para a corrida; `drop` é ignorado
   * (o errado, na dica); `hold` é o certo feito cedo demais: a seta aparece longe do obstáculo e
   * o pulo dali acabaria antes dele. Fica guardado e `release` o solta na hora certa.
   */
  accept(cmd: RunnerCmd, agentAt: number): 'pass' | 'hold' | 'drop' {
    const l = this.lesson;
    if (!l) return 'pass';
    if (cmd !== l.dir) return 'drop';
    if (l.goFrom !== undefined && agentAt < l.goFrom) {
      l.held = true;
      return 'hold';
    }
    return 'pass';
  }

  /** O gesto guardado, quando o agente chega aonde ele passa por cima (uma vez só). */
  release(agentAt: number): RunnerCmd | null {
    const l = this.lesson;
    if (!l?.held || l.goFrom === undefined || agentAt < l.goFrom) return null;
    l.held = false;
    return l.dir;
  }

  onEvent(ev: RunnerEvent): void {
    switch (ev.type) {
      case 'obstaculo-perto': {
        const kind: HintKind = ev.obstacle.move;
        if (!this.lesson && !this.seen.has(kind)) {
          this.lesson = {
            kind,
            dir: kind === 'pular' ? 'up' : 'down',
            freezeAt: ev.obstacle.at - COACH_RULES.freezeObstacle,
            // um pouco antes do fim do gesto, para o obstáculo cair no meio dele
            goFrom: ev.obstacle.at - gestureRows(kind) * 0.8,
          };
        }
        break;
      }
      case 'curva-perto':
        this.curve = dirOfSide(ev.side);
        if (!this.lesson && !this.seen.has('curva')) {
          this.lesson = {
            kind: 'curva',
            dir: this.curve,
            freezeAt: ev.at - COACH_RULES.freezeCurve,
          };
        }
        break;
      case 'pulo':
      case 'deslize':
        if (ev.who === 'agente') this.done(ev.type === 'pulo' ? 'pular' : 'deslizar');
        break;
      case 'virou':
        this.curve = null;
        this.done('curva');
        break;
      case 'bateu-curva':
        this.curve = null;
        this.drop('curva');
        break;
      case 'bateu':
        this.drop(ev.obstacle.move);
        break;
      case 'agarrou':
      case 'fugiu':
        this.lesson = null;
        this.curve = null;
        break;
    }
  }

  /** Fez o gesto da dica: aprendeu. */
  private done(kind: HintKind): void {
    if (this.lesson?.kind !== kind) return;
    this.lesson = null;
    this.seen.add(kind);
    this.learned(kind);
  }

  /** A dica perdeu a vez (bateu antes): some sem marcar, volta na próxima. */
  private drop(kind: HintKind): void {
    if (this.lesson?.kind === kind) this.lesson = null;
  }
}
