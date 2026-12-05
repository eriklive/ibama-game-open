/**
 * Quem conduz a partida para a tela do jogo: a tela manda **intenções** (`GameIntent`) e recebe
 * **levas** de ações já resolvidas (`Batch`), que anima e aplica no próprio estado, na hora em
 * que cada coisa aparece. Há dois condutores com a mesma cara:
 *
 * - `LocalDriver`: o "servidor local" do jogo solo. Resolve na hora, com o `rng` da partida, pelo
 *   mesmo código da sala do servidor (`engine/conductor.ts`);
 * - `NetDriver`: o cooperativo. Manda a intenção pela rede (`NetService.sendIntent`) e repassa as
 *   levas que o servidor transmite a todos (as de quem joga e as do motor).
 *
 * `BatchPlayer` põe as levas numa fila: a tela anima uma de cada vez, na ordem em que chegaram, e
 * quem fez o gesto pode esperar a leva dele terminar (`act`). Assim existe **uma** animação de
 * cada coisa, para o dono do gesto e para quem assiste. Puro: sem Angular, sem DOM.
 */
import { GameAction, GameState, applyAction } from './engine';
import { ConductedBatch, ConductedMatch, conductIntent, driveSteps } from './engine/conductor';
import type { GameIntent } from './engine/intent';

/** De onde veio a leva. */
export type BatchCause =
  /** A resposta a uma intenção; `mine`: fui eu que mandei (`id` é o do `send`). */
  | {
      readonly kind: 'intent';
      readonly intent: GameIntent;
      readonly mine: boolean;
      readonly id: number | null;
    }
  /** Um passo do motor (turno inimigo ou voz de prisão). */
  | { readonly kind: 'enemyTurn' };

/** Uma leva para animar: o estado de antes (o que a tela mostra) e as ações, em ordem. */
export interface Batch {
  readonly actions: readonly GameAction[];
  readonly before: GameState;
  readonly cause: BatchCause;
  /** Depois da leva, o agente da vez já rolou? */
  readonly rolled: boolean;
}

export interface MatchDriver {
  /** Cooperativo (a partida é do servidor). */
  readonly online: boolean;
  /** Manda a intenção; devolve o id que volta em `Batch.cause` ou na recusa (`-1`: não mandou). */
  send(intent: GameIntent): number;
  onBatch(fn: (b: Batch) => void): () => void;
  /** A intenção (`id`, ou `null` se a recusa não diz qual) não valeu. */
  onRejected(fn: (id: number | null, reason: string) => void): () => void;
  /** O estado inteiro chegou (só no cooperativo: começo, volta, ressincronização). */
  onSnapshot(fn: (state: GameState, rolled: boolean) => void): () => void;
  /** Eu jogo com esse agente agora? */
  controls(agent: string): boolean;
  dispose(): void;
}

/** Lista de ouvintes. */
class Listeners<A extends unknown[]> {
  private readonly fns = new Set<(...a: A) => void>();
  add(fn: (...a: A) => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }
  emit(...a: A): void {
    for (const fn of this.fns) fn(...a);
  }
  clear(): void {
    this.fns.clear();
  }
}

/**
 * O jogo solo: resolve cada intenção na hora, como a sala do servidor faria. As levas saem num
 * microtask (`defer`), nunca dentro do `send`: quem mandou já guardou o id quando elas chegam.
 */
export class LocalDriver implements MatchDriver {
  readonly online = false;
  private seq = 0;
  private readonly batches = new Listeners<[Batch]>();
  private readonly rejections = new Listeners<[number | null, string]>();

  constructor(
    private readonly match: ConductedMatch,
    private readonly rng: () => number,
    private readonly defer: (fn: () => void) => void = (fn) => queueMicrotask(fn),
  ) {}

  /** O estado autoritativo (já com todas as levas, à frente do que a tela mostra). */
  get state(): GameState {
    return this.match.state;
  }

  get rolled(): boolean {
    return this.match.rolled;
  }

  /** Troca a partida inteira (recomeço, save, caso de teste). */
  load(state: GameState, rolled = false): void {
    this.match.state = state;
    this.match.rolled = rolled;
  }

  send(intent: GameIntent): number {
    const id = ++this.seq;
    const before = this.match.state;
    const res = conductIntent(this.match, intent, this.rng);
    if ('error' in res) {
      this.defer(() => this.rejections.emit(id, res.error));
      return id;
    }
    this.emit(before, res.batches, { kind: 'intent', intent, mine: true, id });
    return id;
  }

  /** Abre o turno inimigo por fora de uma intenção (o caso de teste "dois fugindo"). */
  beginEnemyTurn(): void {
    this.emit(this.match.state, driveSteps(this.match, true, this.rng));
  }

  /** Retoma os passos do motor (o caso de teste da perseguição já correndo). */
  drive(): void {
    this.emit(this.match.state, driveSteps(this.match, false, this.rng));
  }

  private emit(
    start: GameState,
    batches: readonly ConductedBatch[],
    intentCause?: Extract<BatchCause, { kind: 'intent' }>,
  ): void {
    let before = start;
    const out: Batch[] = batches.map((b, i) => {
      const batch: Batch = {
        actions: b.actions,
        before,
        cause: i === 0 && intentCause ? intentCause : { kind: 'enemyTurn' },
        rolled: b.rolled,
      };
      before = b.actions.reduce(applyAction, before);
      return batch;
    });
    if (out.length) this.defer(() => out.forEach((b) => this.batches.emit(b)));
  }

  onBatch(fn: (b: Batch) => void): () => void {
    return this.batches.add(fn);
  }

  onRejected(fn: (id: number | null, reason: string) => void): () => void {
    return this.rejections.add(fn);
  }

  onSnapshot(): () => void {
    return () => undefined;
  }

  controls(): boolean {
    return true;
  }

  dispose(): void {
    this.batches.clear();
    this.rejections.clear();
  }
}

/** O que o `NetDriver` usa do `NetService` (os testes passam um falso). */
export interface NetPort {
  sendIntent(intent: GameIntent): number;
  onActions(
    fn: (
      m: {
        readonly actions: readonly GameAction[];
        readonly cause:
          | { readonly kind: 'intent'; readonly player: string; readonly id: number; readonly intent: GameIntent }
          | { readonly kind: 'enemyTurn' };
        readonly rolled: boolean;
      },
      before: GameState,
    ) => void,
  ): () => void;
  onSnapshot(fn: (m: { readonly state: GameState; readonly rolled: boolean }) => void): () => void;
  onRejected(fn: (m: { readonly reason: string; readonly id?: number }) => void): () => void;
  /** Agentes com que eu jogo agora (pode ser um signal: quem lê dentro de um `computed` acompanha). */
  myAgents(): readonly string[];
  /** Meu id de jogador na sala. */
  playerId(): string | null;
}

/** O cooperativo: a intenção vai para o servidor e as levas voltam para todos. */
export class NetDriver implements MatchDriver {
  readonly online = true;
  private readonly offs: (() => void)[];
  private readonly batches = new Listeners<[Batch]>();
  private readonly rejections = new Listeners<[number | null, string]>();
  private readonly snapshots = new Listeners<[GameState, boolean]>();

  constructor(private readonly net: NetPort) {
    this.offs = [
      net.onActions((m, before) => {
        const cause: BatchCause =
          m.cause.kind === 'intent'
            ? {
                kind: 'intent',
                intent: m.cause.intent,
                mine: m.cause.player === net.playerId(),
                id: m.cause.player === net.playerId() ? m.cause.id : null,
              }
            : { kind: 'enemyTurn' };
        this.batches.emit({ actions: m.actions, before, cause, rolled: m.rolled });
      }),
      net.onSnapshot((m) => this.snapshots.emit(m.state, m.rolled)),
      net.onRejected((m) => this.rejections.emit(m.id ?? null, m.reason)),
    ];
  }

  send(intent: GameIntent): number {
    return this.net.sendIntent(intent);
  }

  onBatch(fn: (b: Batch) => void): () => void {
    return this.batches.add(fn);
  }

  onRejected(fn: (id: number | null, reason: string) => void): () => void {
    return this.rejections.add(fn);
  }

  onSnapshot(fn: (state: GameState, rolled: boolean) => void): () => void {
    return this.snapshots.add(fn);
  }

  controls(agent: string): boolean {
    return this.net.myAgents().includes(agent);
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.batches.clear();
    this.rejections.clear();
    this.snapshots.clear();
  }
}

/**
 * A fila de levas da tela: anima uma de cada vez (`play`), na ordem de chegada. `act` manda uma
 * intenção e resolve quando a leva dela termina de animar (`true`) ou quando ela é recusada
 * (`false`). `reset` larga a fila (recomeço, snapshot): as levas que ainda não animaram não
 * animam mais, e quem esperava recebe `false`.
 */
export class BatchPlayer {
  private chain: Promise<void> = Promise.resolve();
  private readonly pending = new Map<number, (ok: boolean) => void>();
  private gen = 0;
  private queued = 0;
  private readonly offs: (() => void)[];

  constructor(
    private readonly driver: MatchDriver,
    private readonly play: (b: Batch) => Promise<void>,
    private readonly hooks: {
      /** Uma intenção foi recusada (`mine`: era uma que eu esperava). */
      rejected?(reason: string, mine: boolean): void;
      /** Depois de cada leva animada (a fila pode ter mais). */
      after?(b: Batch): void;
      /** Chegou o estado inteiro (a fila já foi largada). */
      snapshot?(state: GameState, rolled: boolean): void;
    } = {},
  ) {
    this.offs = [
      driver.onBatch((b) => this.enqueue(b)),
      driver.onRejected((id, reason) => {
        const done = id === null ? undefined : this.pending.get(id);
        if (id !== null) this.pending.delete(id);
        done?.(false);
        this.hooks.rejected?.(reason, !!done);
      }),
      driver.onSnapshot((state, rolled) => {
        this.reset();
        this.hooks.snapshot?.(state, rolled);
      }),
    ];
  }

  /** Levas na fila (contando a que está animando). */
  get busy(): boolean {
    return this.queued > 0;
  }

  /** Manda a intenção e espera a leva dela animar (`false`: recusada, ou a fila foi largada). */
  act(intent: GameIntent): Promise<boolean> {
    const id = this.driver.send(intent);
    if (id < 0) return Promise.resolve(false);
    return new Promise((done) => this.pending.set(id, done));
  }

  /** Resolve quando a fila esvaziar. */
  idle(): Promise<void> {
    return this.chain;
  }

  reset(): void {
    this.gen++;
    this.queued = 0;
    this.chain = Promise.resolve();
    const waiting = [...this.pending.values()];
    this.pending.clear();
    waiting.forEach((done) => done(false));
  }

  dispose(): void {
    this.reset();
    this.offs.forEach((off) => off());
  }

  private enqueue(b: Batch): void {
    const gen = this.gen;
    this.queued++;
    this.chain = this.chain.then(async () => {
      if (gen !== this.gen) return;
      try {
        await this.play(b);
      } catch (e) {
        console.error(e);
      }
      if (gen !== this.gen) return;
      this.queued--;
      const id = b.cause.kind === 'intent' && b.cause.mine ? b.cause.id : null;
      const done = id === null ? undefined : this.pending.get(id);
      if (id !== null) this.pending.delete(id);
      this.hooks.after?.(b);
      done?.(true);
    });
  }
}
