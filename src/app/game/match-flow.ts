/**
 * O roteiro das levas na tela do jogo, solo e cooperativo: a fila (`BatchPlayer`), qual animação
 * cada leva pede (pela intenção que a causou, ou passo a passo no turno inimigo e na voz de
 * prisão), o que fazer depois dela (a vez passou? o motor espera alguém?) e a resposta às esperas
 * do motor (o alvo, o "Perseguir?", a corrida).
 *
 * Quem anima é a tela (`MatchStage`): aqui só se decide **o quê** e **em que ordem**. Puro: sem
 * Angular, sem DOM, sem three.js (o spec usa um palco falso).
 */
import type { GameAction, GameState } from './engine';
import type { ChaseOffer, ChaseSession } from './engine/chase';
import { EnemyWait, waitingFor } from './engine/enemy-step';
import { GameIntent, waitingAgent } from './engine/intent';
import { activeAgent, findEnemy } from './engine/state';
import { agentName } from './coop';
import { Batch, BatchPlayer, MatchDriver } from './match-driver';

/** A ação do tipo `T`. */
export type Act<T extends GameAction['type']> = Extract<GameAction, { type: T }>;

/** Um passo do motor que a tela anima (o resto só vira estado). */
export type StepAct = Act<'enemyPatrol' | 'enemyFlee' | 'chaseOffer' | 'chaseInitiative'>;

/** O que a tela sabe fazer: cada animação aplica as próprias ações (`dispatch`) na hora certa. */
export interface MatchStage {
  /** Contador de recomeços (save, caso de teste, snapshot): leva de outra época para no meio. */
  epoch(): number;
  /** A tela ainda está aberta e na mesma época? */
  alive(epoch: number): boolean;
  state(): GameState;
  dispatch(a: GameAction): boolean;
  /** Eu jogo com o agente da vez agora? */
  canAct(): boolean;
  /** Um aviso no telegrama (quem assiste: "Davi entrou no avião"). */
  say(text: string): void;
  /** Outro jogador abriu a conversa: quem assiste vê o painel só de leitura. */
  watchTalk(a: Act<'startTalk'>): void;
  /** O que o agente da vez (de outro jogador) está fazendo, para o aviso de cima; `null`: nada. */
  doing(text: string | null): void;
  // a animação da leva de cada intenção (`mine`: o gesto foi meu; quem assiste vê só o resultado)
  showRoll(a: Act<'roll'>): void;
  /** Anda pelo caminho da leva (`move`, `rally`, `enterPlane`, `enterMachine`); `false` se não deu. */
  walk(b: Batch, epoch: number): Promise<boolean>;
  /** Depois de andar: a percepção, o fim do movimento. */
  afterMove(): void;
  door(b: Batch, mine: boolean, epoch: number): Promise<void>;
  approach(b: Batch, epoch: number): Promise<void>;
  burn(b: Batch, mine: boolean, epoch: number): Promise<void>;
  ask(a: Act<'ask'>, before: GameState, epoch: number): Promise<void>;
  endTalk(b: Batch, epoch: number): Promise<void>;
  take(a: Act<'take'>, mine: boolean): void;
  /** O grupo se desfez (a ação já virou estado). */
  ungrouped(): void;
  endOperation(a: GameAction): void;
  chaseResult(a: Act<'chaseResult'>, before: GameState, epoch: number): Promise<void>;
  // os passos do motor
  enemyTurnIntro(a: Act<'startEnemyTurn'>, epoch: number): Promise<boolean>;
  enemyStep(a: StepAct, epoch: number): Promise<boolean>;
  reline(a: Act<'reline'>, epoch: number): Promise<boolean>;
  /** A vez terminou (voz de prisão encerrada, passar a vez): fase de fim. */
  ending(): void;
  /** Ninguém mais age (o fim da voz de prisão sem inimigos, o fim do turno inimigo)? */
  announceIfOver(onlyIfIdle: boolean): void;
  /** A vez passou para outro agente. */
  startTurn(): void;
  // as esperas do motor
  chooseTarget(agent: string, enemies: readonly string[]): Promise<string | null>;
  offerChase(enemy: string, offers: readonly ChaseOffer[], kicker: string): Promise<string | null>;
  runChase(chase: ChaseSession, epoch: number): Promise<boolean>;
  /** Quem assiste a corrida de outro: o aviso e a câmera no suspeito. */
  watchChase(agent: string, enemy: string): void;
  /** A intenção não valeu (`mine`: era um gesto meu). */
  rejected(reason: string, mine: boolean): void;
  /** Chegou o estado inteiro (cooperativo): redesenha. */
  snapshot(state: GameState, rolled: boolean): void;
  later(ms: number, fn: () => void): void;
}

export class MatchFlow {
  private readonly player: BatchPlayer;
  /** Ações da leva que ainda não viraram estado (o que a animação não aplicou entra no fim). */
  private left = new Set<GameAction>();
  /** A leva que anima é de um gesto meu (as fichas esperam o meu **Continuar**). */
  private mine = true;
  /** Espera em curso (para não perguntar duas vezes a mesma coisa). */
  private asking: string | null = null;
  private rolling = false;
  /** Uma vez: quando a corrida acabar (o caso de teste da perseguição já correndo). */
  private chaseEnds: (() => void) | null = null;

  constructor(
    private readonly driver: MatchDriver,
    private readonly stage: MatchStage,
  ) {
    this.player = new BatchPlayer(driver, (b) => this.play(b), {
      after: (b) => this.after(b),
      rejected: (reason, mine) => stage.rejected(reason, mine),
      snapshot: (state, rolled) => stage.snapshot(state, rolled),
    });
  }

  /** Levas na fila (contando a que está animando). */
  get busy(): boolean {
    return this.player.busy;
  }

  /** A leva que anima agora é de um gesto meu? */
  get batchMine(): boolean {
    return this.mine;
  }

  /** Manda a intenção e espera a leva dela animar (`false`: recusada ou a partida recomeçou). */
  act(intent: GameIntent): Promise<boolean> {
    return this.player.act(intent);
  }

  /** Pede a rolagem da vez, uma só (a vez que passa e o controle que muda de mão chegam juntos). */
  requestRoll(): void {
    if (this.rolling) return;
    this.rolling = true;
    void this.act({ type: 'roll' }).finally(() => (this.rolling = false));
  }

  /** A ação virou estado pela animação (a tela avisa a cada `dispatch`). */
  applied(a: GameAction): void {
    this.left.delete(a);
  }

  /** Recomeço: larga a fila e as esperas. */
  reset(): void {
    this.player.reset();
    this.asking = null;
    this.chaseEnds = null;
  }

  /** Quando a corrida aberta acabar, uma vez. */
  onChaseEnd(fn: () => void): void {
    this.chaseEnds = fn;
  }

  dispose(): void {
    this.player.dispose();
    this.driver.dispose();
  }

  /** Anima uma leva, a minha ou a de outro jogador; o que a animação não aplicou vale igual. */
  private async play(b: Batch): Promise<void> {
    const epoch = this.stage.epoch();
    this.left = new Set(b.actions);
    this.mine = b.cause.kind === 'intent' ? b.cause.mine : this.stage.canAct();
    if (b.cause.kind === 'enemyTurn') await this.playSteps(b.actions, epoch);
    else {
      const doing = b.cause.mine ? null : watchedDoing(b);
      if (doing !== undefined) this.stage.doing(doing);
      await this.playIntent(b, b.cause.intent.type, b.cause.mine, epoch);
    }
    if (!this.stage.alive(epoch)) return;
    for (const a of b.actions) if (this.left.has(a)) this.stage.dispatch(a);
    this.left.clear();
  }

  /** A leva de uma intenção: a animação de cada gesto, a minha ou a de outro jogador. */
  private async playIntent(b: Batch, type: GameIntent['type'], mine: boolean, epoch: number): Promise<void> {
    const s = this.stage;
    const first = b.actions[0];
    switch (type) {
      case 'roll':
        for (const a of b.actions) {
          if (a.type === 'reline' && !(await s.reline(a, epoch))) return;
          if (a.type === 'roll') s.showRoll(a);
        }
        return;
      case 'move':
      case 'rally':
        if (await s.walk(b, epoch)) s.afterMove();
        return;
      case 'enterPlane':
        // quem entrou segue para a cabine (fluxo local dele); quem assiste vê só a chegada
        if ((await s.walk(b, epoch)) && !mine) {
          s.say(`${agentName(activeAgent(b.before))} entrou no avião`);
          s.afterMove();
        }
        return;
      case 'enterMachine':
        // quem subiu segue para a cabine (fluxo local dele); quem assiste vê só a chegada
        if ((await s.walk(b, epoch)) && !mine) {
          s.say(`${agentName(activeAgent(b.before))} subiu na cabine da retroescavadeira`);
          s.afterMove();
        }
        return;
      case 'door':
        return s.door(b, mine, epoch);
      case 'approach':
        return s.approach(b, epoch);
      case 'burn':
        return s.burn(b, mine, epoch);
      case 'startTalk':
        if (first?.type !== 'startTalk') return;
        s.dispatch(first);
        if (!mine) s.watchTalk(first);
        return;
      case 'ask':
        if (first?.type === 'ask') await s.ask(first, b.before, epoch);
        return;
      case 'endTalk':
        return s.endTalk(b, epoch);
      case 'take':
        if (first?.type === 'take') s.take(first, mine);
        return;
      case 'ungroup':
        if (first && s.dispatch(first)) s.ungrouped();
        return;
      case 'endTurn':
        s.ending();
        await this.playSteps(b.actions, epoch);
        return;
      case 'endOperation':
        if (first) s.endOperation(first);
        return;
      case 'chaseResult':
        if (first?.type === 'chaseResult') await s.chaseResult(first, b.before, epoch);
        return;
      default:
        // inspectPlane, leaveKey, pickChaser, pickTarget: só estado
        return;
    }
  }

  /**
   * Os passos do motor (turno inimigo e voz de prisão) e o fim da vez que vem nas levas: cada
   * ação anima e vira estado. Devolve `false` se a partida recomeçou no meio.
   */
  async playSteps(actions: readonly GameAction[], epoch: number): Promise<boolean> {
    const s = this.stage;
    for (const a of actions) {
      if (!s.alive(epoch)) return false;
      switch (a.type) {
        case 'startEnemyTurn':
          if (!(await s.enemyTurnIntro(a, epoch))) return false;
          break;
        case 'enemyPatrol':
        case 'enemyFlee':
        case 'chaseOffer':
        case 'chaseInitiative':
          if (!(await s.enemyStep(a, epoch))) return false;
          break;
        case 'reline':
          if (!(await s.reline(a, epoch))) return false;
          break;
        case 'endArrest':
          // voz de prisão encerrada: a vez de quem abordou acaba (o resto da leva)
          s.dispatch(a);
          s.ending();
          s.announceIfOver(true);
          break;
        case 'endEnemyTurn':
          // o abalado de uma rodada atrás passa aqui
          s.dispatch(a);
          s.announceIfOver(false);
          break;
        default:
          s.dispatch(a);
      }
    }
    return true;
  }

  /** Depois de cada leva: a vez passou, ou o motor espera alguém. */
  private after(b: Batch): void {
    if (b.actions.some((a) => a.type === 'nextAgent' || a.type === 'setActive')) this.stage.startTurn();
    else if (this.chaseEnds && b.cause.kind === 'intent' && b.cause.intent.type === 'chaseResult' && !this.stage.state().chase) {
      const fn = this.chaseEnds;
      this.chaseEnds = null;
      fn();
    }
    this.checkWait();
  }

  /**
   * O motor espera uma resposta (o alvo, o "Perseguir?", a corrida). Se quem responde sou eu,
   * pergunta e manda; senão, quem assiste a corrida vê o aviso (o de cima diz quem se espera).
   */
  checkWait(): void {
    const core = this.stage.state();
    const wait = waitingFor(core);
    const agent = wait && waitingAgent(core);
    if (!wait || !agent || this.player.busy) return;
    const epoch = this.stage.epoch();
    if (!this.stage.alive(epoch)) return;
    const key = `${epoch}:${wait}:${agent}:${core.chase?.enemy ?? ''}:${core.chase?.stage ?? ''}`;
    if (this.asking === key) return;
    if (!this.driver.controls(agent)) {
      if (wait === 'corrida') {
        this.asking = key;
        this.stage.watchChase(agent, core.chase!.enemy);
      }
      return;
    }
    this.asking = key;
    void this.answer(wait, epoch).then((ok) => {
      if (this.asking === key) this.asking = null;
      if (!ok) this.stage.later(600, () => this.checkWait());
    });
  }

  /** O motor espera o jogador: pergunta e manda a resposta. Devolve `false` se não valeu. */
  private async answer(wait: EnemyWait, epoch: number): Promise<boolean> {
    const s = this.stage;
    const core = s.state();
    if (wait === 'alvo') {
      const t = core.enemyTurn!.target!;
      const enemy = await s.chooseTarget(t.agent, t.options.map((o) => o.enemy));
      return !s.alive(epoch) || (await this.act({ type: 'pickTarget', enemy }));
    }
    const chase = core.chase!;
    if (wait === 'oferta') {
      const agent = await s.offerChase(chase.enemy, chase.offers, offerKicker(core));
      return !s.alive(epoch) || (await this.act({ type: 'pickChaser', agent }));
    }
    return s.runChase(chase, epoch);
  }
}

/** O título do carimbo "Perseguir?": no turno inimigo, na voz de prisão (quem abordou) ou reforço. */
export function offerKicker(state: GameState): string {
  const chase = state.chase!;
  if (chase.cause !== 'prisao') return 'Ele vai correr';
  return chase.offers[0].agent === state.arrest?.leader ? 'Voz de prisão' : 'Reforço';
}

/**
 * Para quem assiste: o que o agente da vez passou a fazer com a leva de outro jogador ("dentro do
 * avião", "conversando com o Piloto"); `null` volta ao aviso normal; `undefined` não muda (pegar
 * uma peça na cabine, perguntar: ele continua lá).
 */
export function watchedDoing(b: Batch): string | null | undefined {
  if (b.cause.kind !== 'intent') return undefined;
  switch (b.cause.intent.type) {
    case 'enterPlane':
      return 'dentro do avião';
    case 'enterMachine':
      return 'na cabine da retroescavadeira';
    case 'startTalk': {
      const a = b.actions[0];
      return a?.type === 'startTalk' ? `conversando com ${findEnemy(b.before, a.enemy)?.name ?? 'o suspeito'}` : null;
    }
    case 'take':
    case 'inspectPlane':
    case 'leaveKey':
    case 'ask':
      return undefined;
    default:
      return null;
  }
}
