import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Rng, rollDie, sum } from '../../game/dice';
import {
  ChaseAction,
  ChaseOffer,
  ChaseSession,
  EnemyAction,
  FieldNoteData,
  GameAction,
  GameIntent,
  GameState,
  MatchWorld,
  Sighting,
  TEAM,
  activeAgent,
  applyAction,
  approachPreview,
  askResult,
  approachZonesFor,
  buildWorld,
  doorOutcome,
  initialMatchState,
  isGrouped,
  isLed,
  lineOf,
  chaseAgentsOf,
  chaseStatsOf,
  chaseTrack,
  findEnemy,
  loadoutOf,
  pickBonusOf,
  rallyFree,
  rallyOptions,
  runningChase,
  sightBlockers,
  solidOf,
  validateAction,
} from '../../game/engine';
import { Batch, LocalDriver, MatchDriver } from '../../game/match-driver';
import { MatchFlow } from '../../game/match-flow';
import { NetService } from '../../game/net/net.service';
import { OnlineMatch } from '../../game/net/online-match';
import { e2eProbe } from '../../game/e2e-probe';
import { rollTerms } from '../../game/roll-terms';
import { previewMarks } from '../../ui/approach-tablet/tablet-layout';
import { ChaseOfferView, chaseOfferSheet, chaseOfferView, targetOptions } from '../../game/chase-offer';
import { TurnBanner } from '../../ui/turn-banner/turn-banner';
import { NetStatusBar } from '../../ui/net-status/net-status';
import {
  CHASE_RULES,
  Side,
  arrestQueue,
  initiativeChance,
  initiativeCheck,
  agentRate,
  resolveSprint,
  sprintRate,
  sprintTotalMs,
} from '../../game/chase';
import { RunnerEvent } from '../../game/runner';
import { hasRunner, runnerStart } from '../../game/runner-maps';
import { RunnerSession } from '../../game/runner-session';
import { ChaseHud, ChaseOverlay, SPRINT_DIE_MS, SprintView, TargetPrompt } from '../../ui/chase/chase-overlay';
import { CloseUpInsets, HexBoard, NPC_TARGET, SECONDS_PER_HEX } from '../../game/hex-board';
import { Sound } from '../../game/sound.service';
import { zoneAt } from '../../game/audio/ambience';
import { surfaceAt } from '../../game/audio/footsteps';
import { STRIKE_BEATS, STRIKE_SECONDS } from '../../game/audio/sounds';
import { MatchFx, MatchStage } from '../../ui/match-fx/match-fx';
import { PadAction, PadState, Stick, deadzone, glyphFor, neighborToward } from '../../game/gamepad';
import { GamepadService } from '../../game/gamepad.service';
import { InputAction, InputCmd, nativeConfirm, pressed, sideways, upDown } from '../../game/input';
import { inputScope } from '../../game/input.service';
import { MainButton } from '../../ui/main-button';
import { D4 } from '../../ui/dice/d4';
import { TalkButton } from '../../ui/interrogation/talk-button';
import { InterrogationPanel, InterrogationView } from '../../ui/interrogation/interrogation-panel';
import { RENDER_PROFILES, RenderSettings } from '../../game/render-settings';
import {
  APPROACH_RULES,
  ENEMY_RULES,
  EnemyState,
  canAct,
  facingBetween,
  known,
  lineOfSight,
  onBoard,
  stationary,
  visionHexes,
  visionRangeOf,
} from '../../game/enemies';
import { HiddenItem, SEARCH_RULES, beats, canReach } from '../../game/search';
import {
  BREAK_IN_RULES,
  BreakInRoll,
  DOOR_REACTIONS,
  DOOR_RULES,
  DOOR_STATE_LABEL,
  Door,
  DoorAction,
  DoorOption,
  doorMenuOptions,
  doorNeed,
  isOpen,
  nextToDoor,
} from '../../game/door';
import { BREAK_IN_SCENE, breakInVerdict } from '../../game/break-in-scene';
import { BURN_RULES, Burnable, burnTarget, canBurn, seeFire } from '../../game/burn';
import {
  MACHINE_CAB_CLUTTER,
  MACHINE_SPECS,
  MapMachine,
  burnPointId,
  cabPoint,
  cabSummary,
  canEnterCab,
  machineDisabled,
  machineHexes,
  pointsLeft,
} from '../../game/machine';
import {
  KEY_PANEL_ID,
  PlaneState,
  WITNESS_LINE,
  lookInside,
  nextToPanel,
  witness,
} from '../../game/plane';
import {
  CABIN_ITEMS,
  CabinEvent,
  CabinState,
  INITIAL_CABIN,
  cabinBuilt,
  cabinItem,
  cabinItemsLeft,
  cabinStep,
  CABIN_NOTICE_ID,
  canEnterPlane,
} from '../../game/plane-cabin';
import { MissionProgress, Verdict, canEndMission, missionVerdict, objectiveBurns, objectiveState, visibleObjectives } from '../../game/mission';
import { IntroTarget, STRUCTURE_TOP, introTargets } from '../../game/mission-intro';
import { IntroMark, MissionIntro } from '../../ui/mission-intro/mission-intro';
import { LessonId, insideScreen, lessonDue, markSeen, readSeen } from '../../game/tactical-board';
import { HintView, RunnerCoach, markHint, readCurveArrow, readHints } from '../../game/runner-coach';
import { TacticalBoard } from '../../ui/tactical-board/tactical-board';
import { PauseMenu, RenderStats } from '../../ui/pause-menu/pause-menu';
import { Debrief, DebriefSuspects } from '../../ui/debrief/debrief';
import { CheckCards, CheckSide, CheckView } from '../../ui/check-cards/check-cards';
import { ActionSheet, SheetNotice, SheetOption, SheetState } from '../../ui/action-sheet/action-sheet';
import { BackButton } from '../../ui/back-button/back-button';
import { CLASS_INFO, CLASS_RULES, SKILLS } from '../../game/agent-class';
import {
  GROUP_RULES,
  RallyPlan,
  suggestedRally,
} from '../../game/group';
import { AIM_PATTERN, APPROACH_PATTERN, Haptics, ROLL_PATTERN, SETTLE_PATTERN } from '../../game/haptics';
import { waveArrival, waveDuration } from '../../game/approach-fx';
import { ApproachTablet, TabletReport } from '../../ui/approach-tablet/approach-tablet';
import { HexCoord, hexDistance, hexKey, hexToWorld, hexesInRange, pathTo, reachableHexes, rectArea, sameHex } from '../../game/hex';
import { CHARACTERS, Character, GameMap, HexRect, MOVE_DICE, findMap, lowCoverHexes, playArea } from '../../game/maps';
import { RosterService } from '../../game/roster.service';
import { SLOT_COUNT, SAVE_VERSION, SaveGames, SaveId, SaveState, restoreCore } from '../../game/save-game';
import { TestCase, findTestCase, testCaseChase, testCaseStart } from '../../game/test-cases';
import {
  Clues,
  DialogueMemory,
  EMPTY_MEMORY,
  INTERROGATION_RULES,
  PoolUsage,
  dialogueOptions,
  hasDialogue,
  inAura,
  hasTalked,
  itemClue,
  noteKind,
  openingLine,
  pickLine,
  talkTarget,
} from '../../game/interrogation';
import { npcClass } from '../../game/npc-dialogue';
import { DOOR_TARGET, TapContext, TapTarget, farRoute, nearestStop, tapTargetList, tapTargetOf } from '../../game/tap-targets';
import { approachRulesFor, signed, statBreakdown } from '../../game/stats';

/** Turnos (rodadas) até o carro fugir — por enquanto só aparece na linha do tempo. */
const MISSION_DEADLINE = 5;

/**
 * Folga (ms) entre um "segura" do slow e o próximo: decisão → rolagem, ou um dado atrás do outro,
 * ficam no mesmo slow, sem voltar ao normal no meio.
 */
const SLOW_GRACE_MS = 300;

/**
 * `checking`: rolando um d20 (percepção, inspecionar) — nada mais anda até o dado parar.
 * `interrogating`: interrogatório em close-up (balões e cartões de pergunta na tela).
 * `over`: a operação foi encerrada (fica o relatório na tela).
 */
type EnemyPatrolAct = Extract<EnemyAction, { type: 'enemyPatrol' }>;
type EnemyFleeAct = Extract<EnemyAction, { type: 'enemyFlee' }>;
type InitiativeAct = Extract<ChaseAction, { type: 'chaseInitiative' }>;
type ChaseResultAct = Extract<ChaseAction, { type: 'chaseResult' }>;
type Act<T extends GameAction['type']> = Extract<GameAction, { type: T }>;
type RelineAct = Act<'reline'>;
type RollAct = Act<'roll'>;
type MoveAct = Act<'move'>;
type RallyAct = Act<'rally'>;
type SpotAct = Act<'spot'>;
type NoticeAct = Act<'notice'>;
type DoorAct = Act<'door'>;
type BreakInAct = Act<'breakIn'>;
type AskAct = Act<'ask'>;
type EndTalkAct = Act<'endTalk'>;

/** `watching`: a vez é de um agente que não é meu (cooperativo): só assisto. */
type Phase = 'rolling' | 'moving-choice' | 'watching' | 'walking' | 'checking' | 'door' | 'plane' | 'machine' | 'cabin' | 'interrogating' | 'ending' | 'chase' | 'enemy' | 'over';

/**
 * Zoom num móvel já percebido (o quadro de chaves, o armário de um esconderijo): a câmera fica
 * de frente para ele, a peça (a chave do avião, a arma) aparece destacada e se pega tocando nela.
 */
interface PropView {
  kind: 'keys' | 'cache';
  /** O esconderijo (`cache`). */
  hidden?: HiddenItem;
  spot: HexCoord;
  /** Título do bilhete ("Quadro de chaves", "Armário do caseiro"). */
  title: string;
  /** A peça ("a chave do avião", "a arma"). */
  item: string;
  /** O que se destaca ("Uma coronha de madeira…"). */
  glimpse: string;
  /** Quem olha (nome). */
  who: string;
  /** A peça foi pega. */
  taken: boolean;
  /** O que se vê ao tocar no resto do móvel ou ao pegar a peça. */
  note: string | null;
}

/** O que quem rola informa (o resto da ficha é montado por `rollD20`). */
type CheckAsk = Pick<CheckView, 'kicker' | 'who' | 'need' | 'passText' | 'failText' | 'value' | 'duration'> & { side?: CheckSide };

/** "Fulano", "Fulano e Beltrano", "Fulano, Beltrano e Sicrano". */
const namesOf = (es: readonly EnemyState[]): string => {
  const names = es.map((e) => e.name);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0];
};

/** A equipe inteira, junta (como a partida começa). */

/** Quanto a câmera fecha no agente e no alvo enquanto o fósforo cobre a tela (1 = o quadro normal). */
const MATCH_CLOSE = 0.5;

/** Botão do controle de cada ação da porta (✕ arromba, □ destranca, △ abre). */
const DOOR_BUTTON: Record<DoorAction, PadAction> = { arrombar: 'confirm', pick: 'approach', abrir: 'endTurn' };

/** Cor do carimbo de cada estado da porta. */
const DOOR_STATE_TONE: Record<Door['state'], SheetState['tone']> = {
  aberta: 'ok',
  encostada: 'neutral',
  trancada: 'alert',
  bloqueada: 'blocked',
};

/** Uma camada da entrada (ver `GameScreen.inputLayers`). */
interface InputLayer {
  /** Para quem lê (e para depurar). */
  name: string;
  active(): boolean;
  /** Usou o comando? */
  handle(cmd: InputCmd): boolean;
  /** Segura tudo enquanto ativa (o que ela não usa não passa para as camadas de baixo). */
  modal?: boolean;
  /** Responde ao Enter/Espaço mesmo com um botão em foco. */
  ownsEnter?: boolean;
}

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

@Component({
  selector: 'app-game-screen',
  imports: [PauseMenu, Debrief, CheckCards, ActionSheet, BackButton, MainButton, D4, TalkButton, InterrogationPanel, ChaseOverlay, ApproachTablet, MissionIntro, TacticalBoard, MatchFx, TurnBanner, NetStatusBar],
  templateUrl: './game-screen.html',
  styleUrls: ['../../ui/hud/hud-base.css', './game-screen.css'],
  host: { '(window:resize)': 'onViewResize()' },
})
export class GameScreen implements AfterViewInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly gamepad = inject(GamepadService);
  private readonly renderSettings = inject(RenderSettings);
  /** Atributos escolhidos na ficha (escalação). */
  private readonly roster = inject(RosterService);
  private readonly haptics = inject(Haptics);
  private readonly sound = inject(Sound);
  /** Saves da sessão: o automático (começo de cada vez) e os slots do menu. */
  private readonly saves = inject(SaveGames);
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('board');
  private board?: HexBoard;
  private timers: ReturnType<typeof setTimeout>[] = [];
  /** Quantos seguram o slow da perseguição agora (decisões e rolagens); > 0: tudo desacelera. */
  private slowHolds = 0;
  /** Volta do slow agendada (a folga de `SLOW_GRACE_MS`). */
  private slowResume?: ReturnType<typeof setTimeout>;
  /** Muda no `resetSlow`: quem segurava antes não solta mais nada. */
  private slowGen = 0;
  private readonly rollConfirmBtn = viewChild('rollConfirm', { read: ElementRef<HTMLButtonElement> });
  private destroyed = false;
  /** Muda a cada "Recomeçar": animações antigas param de mexer no estado. */
  private epoch = 0;

  private readonly route = inject(ActivatedRoute);
  protected readonly map: GameMap | undefined = findMap(this.route.snapshot.paramMap.get('mapId'));
  protected readonly characters = CHARACTERS;
  /** Carga baixa: bloqueia passagem; esconde da visão só quem está colado nela. */
  private readonly lowCover = this.map ? lowCoverHexes(this.map) : new Set<string>();
  /** Só há perseguição nos mapas com Modo Corrida; nos outros, quem corre só foge. */
  protected readonly hasChase = hasRunner(this.map?.id);
  /**
   * Portas comuns (ver `door.ts`): fechadas, bloqueiam passagem e visão como parede. Vêm do
   * motor (`engine/doors.ts`); a referência só muda quando alguma porta muda.
   */
  private readonly doorsRecord = computed(() => this.core().doors);
  protected readonly doors = computed<ReadonlyMap<string, Door>>(
    () => new Map(Object.entries(this.doorsRecord())),
  );
  /** O que bloqueia a visão: paredes e afins, mais as portas fechadas. */
  private readonly walls = computed(() => sightBlockers({ doors: this.doorsRecord() }, this.world()));
  /** Tudo o que ninguém atravessa (paredes, toda a carga e as portas fechadas). */
  private readonly solid = computed(() => solidOf({ doors: this.doorsRecord() }, this.world()));
  /** Onde se joga: o círculo da missão (ou o retângulo do mapa de teste). */
  private readonly area = this.map ? playArea(this.map) : rectArea(0, 0);
  protected readonly diceSides = MOVE_DICE.sides;

  /**
   * Estado da partida no motor (vez, posições, movimento, inimigos; ver `game/engine/`). Só
   * muda por `dispatch`: no multiplayer, é o que vai e volta pelo servidor.
   */
  private readonly core = signal<GameState>(this.freshState());
  // cada leitura pega a mesma referência enquanto aquela parte do estado não muda: quem depende
  // dela (alcance, bloqueios, auras) só recalcula quando precisa
  private readonly positionsRecord = computed(() => this.core().positions);
  protected readonly positions = computed<ReadonlyMap<string, HexCoord>>(
    () => new Map(Object.entries(this.positionsRecord())),
  );
  protected readonly activeIndex = computed(() => this.core().activeIndex);
  /** Turno global: aumenta a cada vez que um personagem começa a jogar. */
  protected readonly turn = computed(() => this.core().turn);
  /** Sorteio da partida (dados, destino de quem vagueia). No multiplayer, quem sorteia é o servidor. */
  private readonly rng: Rng = Math.random;
  /** Cooperativo (`?sala=<código>`): a partida é do servidor (ver `game/net/online-match.ts`). */
  private readonly match = new OnlineMatch(inject(NetService), this.route.snapshot.queryParamMap.get('sala'), () =>
    new LocalDriver({ state: this.core(), world: this.world(), rolled: false }, this.rng),
  );
  protected readonly online = this.match.online;
  private readonly driver: MatchDriver = this.match.driver;
  /** O roteiro das levas (ver `game/match-flow.ts`; montado com o tabuleiro, em `ngAfterViewInit`). */
  private flow?: MatchFlow;
  /** Eu jogo com o agente da vez (no solo, sempre); sem conexão, ninguém age. */
  protected readonly canAct = computed(() => this.match.controls(this.active().id));
  /** O que o agente da vez de outro jogador está fazendo (ver `watchedDoing`). */
  private readonly doing = signal<string | null>(null);
  protected readonly banner = computed(() => this.match.banner(this.core(), this.doing()));
  protected readonly netStatus = this.match.status;
  protected readonly netClosed = this.match.closed;
  protected chipPlayer(c: Character): string | null {
    return this.match.playerOf(c.id);
  }
  protected readonly phase = signal<Phase>('rolling');
  /** Valores da rolagem à mostra: só aparecem quando os dados param (o estado já os tem antes). */
  protected readonly dice = signal<number[]>(Array(MOVE_DICE.count).fill(1));
  protected readonly rolled = signal(0);
  /** Valor imposto a cada `app-d4`: o resultado é sorteado antes e o dado só cai nele. */
  protected readonly rollValues = signal<readonly number[]>([]);
  /**
   * Um `app-d4` por chave: cada rolagem ganha chaves novas, então os dados são recriados e
   * lançados de novo. Cada um sorteia o seu valor e avisa quando para (`dieRolled`).
   */
  protected readonly rollKeys = signal<readonly string[]>([]);
  private rollSeq = 0;
  private dieResults: number[] = [];
  protected readonly movesLeft = computed(() => this.core().movesLeft);
  protected readonly selected = signal<HexCoord | null>(null);
  /** Personagem em foco na interface (tocado no tabuleiro ou no retrato). */
  protected readonly focusedId = signal<string>(CHARACTERS[0].id);
  protected readonly enemies = computed<readonly EnemyState[]>(() => this.core().enemies);
  /**
   * Inimigo no meio da animação: o estado já tem o fim do trecho, mas o cone de visão segue
   * o passo que está na tela.
   */
  private enemyView: Pick<EnemyState, 'id' | 'hex' | 'facing' | 'status'> | null = null;
  /** Vigia do celular de rosto levantado, na vez dele: o cone mostra o alcance cheio. */
  private lookingUp: string | null = null;
  /** Último acontecimento com inimigos (avistou, correu, fugiu…), mostrado num aviso. */
  protected readonly notice = signal<SheetNotice | null>(null);
  /**
   * Onde o aviso aparece: no menu da porta, embaixo das fichas; fora dele (e na cena de quem
   * reage ao arrombamento, quando as fichas saem), no telegrama do topo.
   */
  protected readonly noticeSlot = computed(() => (this.phase() === 'door' && !this.breakInCine() ? 'sheet' : 'telegram'));
  /**
   * No menu da porta (fichas ou cena do arrombamento) o aviso fica até sair dele ou até o
   * Confirmar da cena (quem limpa é `closeDoorMenu` e o fim da cena); fora, some sozinho.
   */
  private readonly noticeHolds = computed(() => this.phase() === 'door');
  private noticeTimer?: ReturnType<typeof setTimeout>;

  /** Controle conectado (DualShock 4 ou outro): troca os textos de toque pelos botões. */
  protected readonly pad = this.gamepad.pad;
  /** Hexágono apontado pelo cursor do controle. */
  protected readonly cursor = signal<HexCoord | null>(null);
  /** Legenda dos botões do controle (Options mostra/esconde). */
  protected readonly padHelp = signal(false);

  /** Menu de pausa (ver `ui/pause-menu`). */
  protected readonly menuOpen = signal(false);
  protected readonly renderMode = this.renderSettings.mode;
  /** Números do carregamento, para a página Performance do menu. */
  protected readonly renderStatsSource = (): RenderStats | null => this.board?.renderStats() ?? null;

  protected toggleMenu(): void {
    this.menuOpen.update((v) => !v);
  }

  protected closeMenu(): void {
    this.menuOpen.set(false);
  }

  /** Menu: sai da partida para a tela inicial (o automático fica: "Continuar" volta aqui; no cooperativo, sai da sala). */
  protected quitToMainMenu(): void {
    this.closeMenu();
    this.match.leave();
    this.router.navigate(['/']);
  }

  /** Acessibilidade: seta piscando na borda da tela em toda curva do Modo Corrida. */
  protected readonly curveArrow = signal(readCurveArrow());

  constructor() {
    // cooperativo: quem caiu e voltou vira aviso; mudou quem joga com o agente da vez (ou com quem
    // o motor espera), a tela confere de novo se é a minha vez
    this.match.watchPresence((text) => this.say(text, 'info'));
    effect(() => {
      const mine = this.canAct();
      if (!this.online || !this.flow) return;
      queueMicrotask(() => this.controlChanged(mine));
    });
    // só nos testes de ponta a ponta (ver `game/e2e-probe.ts`): leituras para o roteiro conferir
    e2eProbe('jogo', {
      view: () => {
        const c = this.core();
        return {
          turn: c.turn, active: this.active().id, positions: c.positions, over: c.over,
          enemies: c.enemies.map((e) => [e.id, e.status, e.hex.col, e.hex.row]),
          chase: c.chase?.stage ?? null, talk: c.talk?.enemy ?? null, enemyTurn: !!c.enemyTurn,
          phase: this.phase(), canAct: this.canAct(), banner: this.banner()?.text ?? null,
          rolled: this.rolled(), dice: c.dice, movesLeft: c.movesLeft, busy: !!this.flow?.busy,
          destinations: [...this.destinations()], checks: this.checks().map((k) => !!k.waiting),
          offer: !!this.chaseOffer(), target: !!this.targetPrompt(), runner: this.runnerOn(),
          interrogation: !!this.interrogation(),
          notice: this.notice()?.text ?? null, intro: !!this.intro(), lesson: this.lesson(),
          players: Object.fromEntries(CHARACTERS.map((ch) => [ch.id, this.chipPlayer(ch)])),
          models: this.board?.modelsLoaded ?? 0,
          burned: c.burned,
        };
      },
      hexPoint: (col: number, row: number) => {
        const p = this.board?.hexOnScreen({ col, row });
        const r = this.canvasRef().nativeElement.getBoundingClientRect();
        return p ? { x: r.left + p.x, y: r.top + p.y } : null;
      },
    });
    // a partida ouve a entrada pelo `InputService` enquanto está na tela (ver `inputLayers`)
    inputScope({
      name: 'partida',
      level: 'screen',
      ownsEnter: true,
      handle: (cmd) => this.handleInput(cmd),
      frame: (dt, state) => this.padFrame(dt, state),
    });
    // resultado na tela: o foco vai para "Confirmar" (Enter/Espaço fecham)
    effect(() => this.rollConfirmBtn()?.nativeElement.focus({ preventScroll: true }));
    // zoom num móvel: o foco vai para "Fechar" (Esc também fecha)
    effect(() => this.propCloseBtn()?.nativeElement.focus({ preventScroll: true }));
    // agrupados e parados, os agentes ficam em postura tática (a fila diz quem é a frente e quem é o fim)
    effect(() => {
      const core = this.core();
      const line = core.group.length > 1 ? lineOf(core) : null;
      this.board?.setSquad(line);
    });
    // troca de modo no menu: o tabuleiro remonta o mundo em segundo plano
    effect(() => {
      const mode = this.renderMode();
      this.board?.setProfile(RENDER_PROFILES[mode]);
    });
    // o cursor só aparece no tabuleiro com um controle conectado
    // (lê os sinais antes do `?.`: sem tabuleiro ainda, o effect precisa ficar inscrito neles)
    effect(() => {
      const hex = this.pad() ? this.cursor() : null;
      this.board?.setCursor(hex);
    });
    // o que se toca direto (o avião, os suprimentos, as portas fechadas, o quadro de chaves, o
    // móvel com algo percebido) ganha o contorno pulsante; refaz quando um deles muda de estado
    effect(() => {
      const list = this.tapTargetList();
      this.board?.setTargetOutlines(list);
    });
    // rendidos tocáveis, como o avião: com interação, contorno amarelo; sem, o balão "Nenhuma interação"
    effect(() => {
      const list = this.npcTargets();
      this.board?.setNpcTargets(list);
    });
    // os alvos tocáveis (o avião, os suprimentos, as portas…) não têm aura no chão: o próprio modelo
    // ganha um contorno que pulsa, e só quando dá para tocar nele (a escolha da vez, sem outro modo aberto)
    effect(() => {
      const free =
        this.phase() === 'moving-choice' && !this.prop() &&
        !this.approaching() && !this.grouping() && !this.burning();
      this.board?.showTargetOutlines(free);
      // alvo já tocado uma vez (o caminho até ele está marcado): contorno maior e amarelo, fantasma
      // do agente no destino, pontos correndo no caminho e o balão do segundo toque
      const target = free ? this.armedTarget() : null;
      const aim = this.aimedTarget();
      const cost = this.selectedCost();
      // tocado de longe demais: o mesmo caminho e fantasma, em cinza e com cadeado
      const far = free ? this.lockedTarget() : null;
      this.board?.setTargetAim(
        target && aim
          ? {
              id: target.id,
              unitId: this.active().id,
              dest: aim.hex,
              path: this.selectedPath(),
              label: `Toque de novo para ir · ${cost} ${cost === 1 ? 'passo' : 'passos'}`,
              avoid: () => this.hudRects(),
            }
          : far
            ? {
                id: far.id,
                unitId: this.active().id,
                dest: far.hex,
                path: far.path,
                label: 'Longe demais para interagir',
                locked: true,
                avoid: () => this.hudRects(),
              }
            : null,
      );
    });
    // cartão em foco no interrogatório (controle): o foco do teclado acompanha
    effect(() => {
      const i = this.questionPick();
      const iv = this.interrogation();
      if (!iv || iv.busy) return;
      queueMicrotask(() => {
        const card = document.querySelectorAll<HTMLButtonElement>('.question-card:not(.done)')[i];
        // só a lista rola (não a página): o cartão escolhido não fica cortado embaixo
        card?.focus({ preventScroll: true });
        card?.scrollIntoView({ block: 'nearest' });
      });
    });
  }

  /** O que a interface põe por cima do tabuleiro (cartões, placar, botões), em coordenadas da janela. */
  private hudRects(): DOMRect[] {
    return [...document.querySelectorAll<HTMLElement>('.game .corner, .game .goal, .game .agents, .game .tools, .game .actions > *')].map(
      (e) => e.getBoundingClientRect(),
    );
  }

    /** Símbolo do botão do controle para uma ação (✕, ○, □, △ no DualShock 4). */
  protected glyph(action: PadAction): string {
    const p = this.pad();
    return p ? glyphFor(p.kind, action) : '';
  }

  protected readonly enemyCounts = computed(() => {
    const es = this.enemies();
    return {
      patrol: es.filter((e) => e.status === 'patrol').length,
      alert: es.filter((e) => e.status === 'alert').length,
      surrendered: es.filter((e) => e.status === 'surrendered').length,
      fled: es.filter((e) => e.status === 'fled').length,
    };
  });

  /** Pré-visualizando a abordagem (zonas pintadas, aguardando confirmação). */
  protected readonly approaching = signal(false);
  /** Muda quando a tela muda de tamanho ou a câmera anda: refaz as posições dos rabiscos do tablet. */
  private readonly viewTick = signal(0);
  /**
   * Prévia da abordagem no tablet de campo (antes de rolar): cada suspeito no raio com o que
   * aconteceria (se rende, rola o d20 com a chance, corre) e onde está na tela.
   */
  protected readonly tabletReport = computed((): TabletReport | null => {
    this.viewTick();
    if (!this.approaching()) return null;
    const from = this.positions().get(this.active().id);
    if (!from) return null;
    const at = (id: string) => this.board?.pieceOnScreen(id) ?? null;
    const radius = this.activeApproach().radius;
    return {
      agent: this.active().name,
      round: this.round(),
      op: this.map?.name ?? '',
      hex: from,
      radius,
      agentAt: at(this.active().id),
      ring: this.board?.groundRingOnScreen(from, radius) ?? [],
      preview: true,
      marks: previewMarks(this.approachPlan(), this.missionTargets(), at),
    };
  });

  /**
   * A tela do tablet foi medida: a câmera sobe e enquadra o raio inteiro dentro dela; enquanto
   * a câmera anda, os rabiscos acompanham.
   */
  protected frameTablet(area: { x: number; y: number; w: number; h: number }): void {
    const from = this.positions().get(this.active().id);
    if (!this.approaching() || !from) return;
    this.board?.frameRing(from, this.activeApproach().radius, area);
    const t0 = performance.now();
    const tick = (now: number) => {
      if (!this.approaching() || this.destroyed) return;
      this.viewTick.update((n) => n + 1);
      if (now - t0 < 1800) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  /** Suspeitos que a equipe conhece (os escondidos só entram depois de revelados). */
  protected readonly knownEnemies = computed(() => this.enemies().filter(known));

  // ---------- percepção e esconderijos ----------

  /** Teste de d20 na ficha da lateral (percepção ao entrar no cômodo, inspecionar o móvel). */
  /** Carimbo "Perseguir?" (ver `MatchFlow.checkWait`). */
  protected readonly chaseOffer = signal<ChaseOfferView | null>(null);
  private chaseOfferDone?: (agentId: string | null) => void;
  protected readonly chaseSheetOptions = computed(() => {
    const offer = this.chaseOffer();
    return offer ? chaseOfferSheet(offer, this.glyph('confirm'), this.glyph('cancel')) : [];
  });
  /** Placar da perseguição em curso: distância e quanto da rota dele já foi. */
  protected readonly chaseHud = signal<ChaseHud | null>(null);
  /** Modo Corrida: o mapa de corrida está na tela (por cima do tabuleiro). */
  protected readonly runnerOn = signal(false);
  private readonly runnerRef = viewChild.required<ElementRef<HTMLCanvasElement>>('runner');
  /** A corrida em curso (ver `runnerSteps`). */
  private runner?: RunnerSession;
  /** Modo Corrida: a seta do gesto na tela (dica da primeira vez e a de cada curva). */
  protected readonly runnerHint = signal<HintView | null>(null);
  /** Corrida da perseguição em curso (ver `sprint`): `null` fora da perseguição. */
  protected readonly chaseSprint = signal<SprintView | null>(null);
  /** Dá o gás na perseguição em curso, sem parar a corrida (ver `runnerSteps`). */
  private sprintStart?: () => void;
  /** Escolha de alvo (`decisao:alvo`): os suspeitos, da esquerda para a direita, e o em prévia. */
  protected readonly targetPrompt = signal<{
    id: number;
    agent: string;
    agentId: string;
    options: { enemyId: string; name: string; label: string }[];
    pick: number | null;
  } | null>(null);
  private targetDone?: (enemyId: string | null) => void;
  /** O que a camada da perseguição mostra na escolha de alvo. */
  protected readonly targetView = computed<TargetPrompt | null>(() => {
    const t = this.targetPrompt();
    return t && { agent: t.agent, count: t.options.length, picked: t.pick === null ? null : t.options[t.pick].name };
  });
  private targetSeq = 0;
  /**
   * As fichas de d20 na tela, lado a lado: várias podem rolar juntas (o agente grita enquanto o
   * garimpeiro rola a curva dele). As da equipe ficam à esquerda; as do garimpeiro, à direita.
   */
  protected readonly checks = signal<readonly CheckView[]>([]);
  /** Quem espera o jogador fechar cada ficha (**Continuar**, ✕), pelo `id` dela. */
  private readonly checkDone = new Map<number, () => void>();
  /** Quem espera o d20 de cada ficha parar, pelo `id` dela. */
  private readonly checkRolled = new Map<number, (value: number) => void>();
  /** A ficha das portas em cena (essas não esperam o Continuar: a cena da porta segue). */
  private doorCheckId?: number;
  /** Some com a ficha do d20 das portas. */
  private doorCheckTimer?: ReturnType<typeof setTimeout>;
  private checkSeq = 0;
  protected readonly searchRules = SEARCH_RULES;
  /**
   * Zoom num móvel (o quadro de chaves, o armário): a câmera trava de frente para ele, a HUD
   * some e sobram o bilhete e **Fechar**; a peça, destacada, se pega tocando nela.
   */
  protected readonly prop = signal<PropView | null>(null);
  private readonly propCloseBtn = viewChild('propClose', { read: ElementRef<HTMLButtonElement> });
  private readonly tablet = viewChild(ApproachTablet);
  /**
   * Móveis em que alguém reparou (percepção ou um suspeito que contou): os esconderijos e o
   * quadro de chaves (`KEY_PANEL_ID`). Só esses ganham o contorno e abrem o zoom.
   */
  private readonly noticedIds = computed(() => this.core().noticed);
  protected readonly noticed = computed<ReadonlySet<string>>(() => new Set(this.noticedIds()));
  /** Esconderijos já achados (o que havia lá foi apreendido). Vêm do motor (`engine/evidence.ts`). */
  private readonly foundIds = computed(() => this.core().found);
  protected readonly found = computed<ReadonlySet<string>>(() => new Set(this.foundIds()));

  /** Esconderijo percebido, ainda não achado, cujo móvel está colado no agente da vez. */
  protected readonly inspectable = computed<HiddenItem | null>(() => {
    if (this.phase() !== 'moving-choice' || this.viewingOther() || this.prop()) return null;
    const from = this.positions().get(this.active().id);
    if (!from) return null;
    const noticed = this.noticed();
    const found = this.found();
    return (this.map?.hidden ?? []).find((h) => noticed.has(h.id) && !found.has(h.id) && canReach(from, h.spot)) ?? null;
  });

  // ---------- interrogatório ----------

  protected readonly interrogationRules = INTERROGATION_RULES;
  /** Interrogatório aberto (close-up no agente e no suspeito). */
  protected readonly interrogation = signal<InterrogationView | null>(null);
  /** Cartão destacado pelo controle (índice entre as perguntas abertas). */
  protected readonly questionPick = signal(0);
  /** Memória de cada NPC na missão: perguntas feitas e réplicas liberadas (por id do inimigo). */
  // memória dos suspeitos, falas usadas, pistas e caderneta: vêm do motor (`engine/talk.ts`)
  private readonly dialoguesRecord = computed(() => this.core().dialogues);
  protected readonly dialogues = computed<ReadonlyMap<string, DialogueMemory>>(
    () => new Map(Object.entries(this.dialoguesRecord())),
  );
  /** Falas já usadas dos pools compartilhados da missão (ver `LinePool`). */
  private readonly linePoolsRecord = computed(() => this.core().linePools);
  private readonly linePools = computed<PoolUsage>(() => new Map(Object.entries(this.linePoolsRecord())));
  /** Pistas registradas pelas respostas (`Outcome.clue`). */
  private readonly clueIds = computed(() => this.core().clueLog);
  private readonly clueLog = computed<ReadonlySet<string>>(() => new Set(this.clueIds()));
  /** Pistas da missão: o que a inspeção achou (`item:<id>`) e o que as respostas registraram. */
  protected readonly clues = computed<Clues>(() => new Set([...[...this.found()].map(itemClue), ...this.clueLog()]));
  /** Caderneta de campo: o que cada suspeito disse (sai no relatório da operação). */
  protected readonly fieldNotes = computed<readonly FieldNoteData[]>(() => this.core().fieldNotes);

  /** Todo rendido ganha a aura (a dos que não têm diálogo fica apagada). */
  private readonly surrenderedEnemies = computed(() => this.enemies().filter((e) => e.status === 'surrendered'));
  /** Rendidos que se tocam no tabuleiro (`talk` = tem interação, ganha o contorno amarelo). */
  private readonly npcTargets = computed(
    () => this.surrenderedEnemies().map((e) => ({ id: e.id, talk: hasDialogue(npcClass(e.npc)) })),
    { equal: (a, b) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.talk === b[i].talk) },
  );
  /**
   * Rendido em cuja aura o agente da vez está: a ação de conversa aparece (bloqueada, se ele não
   * tem diálogo). Dá para conversar quantas vezes quiser.
   */
  protected readonly talkTarget = computed(() => {
    if (this.phase() !== 'moving-choice' || this.viewingOther()) return null;
    const from = this.positions().get(this.active().id);
    return from ? talkTarget(from, this.enemies(), npcClass) : null;
  });
  /** Já conversou com esse suspeito nesta missão. */
  protected talked(id: string): boolean {
    return hasTalked(this.dialogues().get(id));
  }
  /** Conversa possível agora (o rendido ao lado tem diálogo). */
  protected readonly canTalk = computed(() => !!this.talkTarget() && !this.talkTarget()!.silent);
  /** Perguntas ainda abertas, na ordem dos cartões. */
  protected readonly openQuestions = computed(() => this.interrogation()?.options.filter((o) => !o.done) ?? []);

  // ---------- portas ----------

  /**
   * Arrombamento recente: a equipe ganha intimidação até o começo deste turno (rodada).
   * `0` = sem bônus. Ver `BREAK_IN_RULES`.
   */
  protected readonly breakInUntil = computed(() => this.core().breakInUntil);
  /** Intimidação extra da equipe agora (o arrombamento assusta por alguns turnos). */
  protected readonly breakInBoost = computed(() =>
    this.round() < this.breakInUntil() ? BREAK_IN_RULES.intimidation : 0,
  );
  /** Turnos que ainda restam do bônus do arrombamento (contando o atual). */
  protected readonly breakInLeft = computed(() => Math.max(0, this.breakInUntil() - this.round()));

  /** Porta com o menu aberto (câmera de cena, fichas na direita). */
  protected readonly doorKey = signal<string | null>(null);
  /** Animação de porta em andamento: as fichas ficam travadas. */
  protected readonly doorBusy = signal(false);
  /**
   * Cena de quem reage ao arrombamento (ver `breakIn`): a câmera fecha no garimpeiro, a HUD e
   * as fichas da porta saem, e só ficam a ficha do d20 e os avisos até o **Confirmar**.
   */
  protected readonly breakInCine = signal(false);
  protected readonly doorStateLabel = DOOR_STATE_LABEL;
  /** Carimbo de estado no menu da porta. */
  protected readonly doorSheetState = computed((): SheetState | null => {
    const door = this.openDoor();
    if (!door) return null;
    if (door.broken) return { text: 'Arrombada', tone: 'ok' };
    return { text: DOOR_STATE_LABEL[door.state], tone: DOOR_STATE_TONE[door.state] };
  });

  /** Portas coladas no agente da vez (dá para interagir). */
  protected readonly nearDoors = computed<Door[]>(() => {
    if (this.phase() !== 'moving-choice' || this.viewingOther()) return [];
    const from = this.positions().get(this.active().id);
    if (!from) return [];
    return [...this.doors().values()].filter((d) => nextToDoor(from, d.hex));
  });
  /** A porta que o botão "Porta" abre: a fechada primeiro. */
  protected readonly nearDoor = computed<Door | null>(
    () => this.nearDoors().find((d) => !isOpen(d)) ?? this.nearDoors()[0] ?? null,
  );
  protected readonly openDoor = computed<Door | null>(() => {
    const k = this.doorKey();
    return k ? (this.doors().get(k) ?? null) : null;
  });
  /** Fichas do menu da porta: arrombar, destrancar e abrir (a de voltar fica no próprio menu). */
  protected readonly doorOptions = computed<DoorOption[]>(() => {
    const door = this.openDoor();
    if (!door) return [];
    return doorMenuOptions(door, {
      movesLeft: this.movesLeft(),
      pick: { bonus: this.pickBonus(), skill: SKILLS.gazua.name },
      busy: this.doorBusy(),
    });
  });
  /** As fichas da porta como a interface mostra, cada uma com o seu botão do controle. */
  protected readonly doorSheetOptions = computed((): SheetOption[] =>
    this.doorOptions().map((o) => ({
      ...o,
      id: o.action,
      button: DOOR_BUTTON[o.action],
      glyph: this.glyph(DOOR_BUTTON[o.action]),
    })),
  );

  /** O que já aconteceu e decide os objetivos (rendidos, achados, queimados). */
  private readonly progress = computed<MissionProgress>(() => ({
    enemies: this.enemies(),
    noticed: this.noticed(),
    found: this.found(),
    burned: this.burned(),
  }));

  /**
   * Objetivos da missão com a situação de cada um (os principais primeiro). Passos
   * seguintes (`after`) só aparecem depois do anterior: "Investigar a casa" vira, ao achar
   * a arma, um ✓ e o novo "Apreender a arma escondida".
   */
  protected readonly objectives = computed(() => {
    const p = this.progress();
    return visibleObjectives(this.map?.objectives ?? [], p)
      .map((o) => ({ id: o.id, text: o.text, primary: !!o.primary, state: objectiveState(o, p) }))
      .sort((a, b) => Number(b.primary) - Number(a.primary));
  });

  // ---------- abertura da missão (tutorial, passo 1) ----------

  /** Abertura na tela: as estruturas circuladas (vazio enquanto a câmera chega) e se já está saindo. */
  protected readonly intro = signal<{ marks: IntroMark[]; leaving: boolean } | null>(null);
  protected readonly introSize = signal({ w: 0, h: 0 });
  private introTargetsNow: IntroTarget[] = [];
  private introThen?: () => void;
  private introEpoch = 0;
  /** O mapa tem o que circular agora (o menu oferece rever a abertura). */
  protected readonly hasIntro = computed(() => !!this.map && introTargets(this.map, this.openObjectives()).length > 0);

  /** Objetivos visíveis e ainda em aberto: os que a abertura circula. */
  private openObjectives() {
    const p = this.progress();
    return visibleObjectives(this.map?.objectives ?? [], p).filter((o) => objectiveState(o, p) === 'open');
  }

  /**
   * Começa a abertura: câmera alta sobre as estruturas com objetivo, mapa escuro, círculos a
   * caneta e o botão **Iniciar missão**. Depois do pan (ou do Pular), chama `then`. Devolve
   * `false` se não há o que circular.
   */
  private playIntro(then: () => void): boolean {
    const board = this.board;
    if (!this.map || !board) return false;
    const targets = introTargets(this.map, this.openObjectives());
    if (!targets.length) return false;
    this.introTargetsNow = targets;
    this.introThen = then;
    this.intro.set({ marks: [], leaving: false });
    const epoch = ++this.introEpoch;
    void board.frameIntro(targets.map((t) => t.rect)).then(() => {
      if (epoch === this.introEpoch) this.layoutIntro();
    });
    addEventListener('resize', this.onIntroResize);
    return true;
  }

  /** Projeta as estruturas na tela e põe os círculos (quando a câmera para, e a cada resize). */
  private layoutIntro(): void {
    const s = this.intro();
    if (!s || s.leaving || !this.board) return;
    const t = this.introTargetsNow;
    const ellipses = this.board.introEllipses(
      t.map((x) => x.rect),
      t.map((x) => STRUCTURE_TOP[x.kind]),
    );
    const canvas = this.canvasRef().nativeElement;
    this.introSize.set({ w: canvas.clientWidth, h: canvas.clientHeight });
    this.intro.set({ leaving: false, marks: ellipses.map((e, i) => ({ ...e, label: t[i].label, notes: t[i].notes })) });
  }

  private readonly onIntroResize = () => {
    const s = this.intro();
    if (!s || s.leaving || !this.board) return;
    // a proporção da tela muda o enquadramento: refaz e reposiciona os círculos
    const epoch = ++this.introEpoch;
    void this.board.frameIntro(this.introTargetsNow.map((t) => t.rect)).then(() => {
      if (epoch === this.introEpoch) this.layoutIntro();
    });
  };

  /** Onde a câmera termina a abertura: quem está na vez. */
  private introAnchor(): HexCoord {
    return this.positions().get(this.active().id) ?? this.map!.starts[0];
  }

  /** **Iniciar missão**: a tinta some e a câmera desce em linha reta até a equipe. */
  protected beginMission(): void {
    const s = this.intro();
    if (!s || s.leaving || !this.board) return;
    this.sound.play('ui.confirmar');
    this.intro.set({ ...s, leaving: true });
    const epoch = ++this.introEpoch;
    void this.board.panFromIntro(this.introAnchor()).then(() => {
      if (epoch === this.introEpoch) this.finishIntro();
    });
  }

  /** **Pular**: corta direto para a equipe. */
  protected skipMissionIntro(): void {
    if (!this.intro()) return;
    this.introEpoch++;
    this.board?.skipIntro(this.introAnchor());
    this.finishIntro();
  }

  private finishIntro(): void {
    this.intro.set(null);
    removeEventListener('resize', this.onIntroResize);
    const then = this.introThen;
    this.introThen = undefined;
    then?.();
  }

  // ---------- lousa tática (tutorial, passo 2) ----------

  /** Lição aberta na lousa (ver `game/tactical-board.ts`). */
  protected readonly lesson = signal<LessonId | null>(null);
  private readonly lessonsSeen = readSeen();
  private lessonTicker?: ReturnType<typeof setInterval>;

  /**
   * Abre a lição na primeira vez que a situação aparece: um garimpeiro (vigiando ou em fuga)
   * dentro da tela, ou o primeiro suspeito rendido. Só com o jogador livre para agir (escolhendo
   * o destino), nunca no meio de uma animação, da abertura, do menu ou de outro painel.
   */
  private checkLessons(): void {
    const board = this.board;
    if (!board || this.destroyed || this.lesson() || this.intro() || this.menuOpen()) return;
    if (this.phase() !== 'moving-choice' || this.approaching() || this.interrogation() || this.prop()) return;
    const canvas = this.canvasRef().nativeElement;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const due = lessonDue({
      seen: this.lessonsSeen,
      suspectOnScreen: this.enemies().some(
        (e) => (e.status === 'patrol' || e.status === 'alert') && insideScreen(board.pieceOnScreen(e.id), w, h),
      ),
      anySurrendered: this.surrenderedEnemies().length > 0,
    });
    if (due) this.lesson.set(due);
  }

  /** **Entendi** (ou ×): a lição fica marcada como vista e não abre sozinha de novo. */
  protected closeLesson(): void {
    const id = this.lesson();
    if (id) {
      this.lessonsSeen.add(id);
      markSeen(id);
    }
    this.lesson.set(null);
  }

  /** Menu: rever uma lição da lousa. */
  protected reviewLesson(id: LessonId): void {
    this.closeMenu();
    this.lesson.set(id);
  }

  /** Menu: rever a abertura no meio da partida (volta para quem está na vez). */
  protected replayIntro(): void {
    this.closeMenu();
    this.playIntro(() => this.board?.focus(this.active().id));
  }

  // ---------- queimar e encerrar a operação ----------

  protected readonly burnRules = BURN_RULES;
  /** Alvos já queimados (o fogo fica aceso até o fim). */
  private readonly burnedIds = computed(() => this.core().burned);
  protected readonly burned = computed<ReadonlySet<string>>(() => new Set(this.burnedIds()));
  /** Pré-visualizando o "Queimar" (aguardando confirmação). */
  protected readonly burning = signal(false);
  /**
   * O fósforo em tela cheia depois do "Queimar!": `pour` (gasolina), as três riscadas (`fail`,
   * `spark`, `lit`, nos tempos do som), `drop` (o fósforo cai na direção da câmera) e `out` (o
   * overlay some e a câmera recua para o fogo). `null` fora disso.
   */
  protected readonly matchFx = signal<{ stage: MatchStage; caption: string } | null>(null);

  /** Alvo ainda inteiro colado no agente da vez. */
  protected readonly burnable = computed<Burnable | null>(() => {
    if (this.phase() !== 'moving-choice' || this.viewingOther()) return null;
    const from = this.positions().get(this.active().id);
    if (!from) return null;
    const burnables = this.map?.burnables ?? [];
    // um ponto da máquina, escolhido na ficha dela (ou lá dentro da cabine)
    const chosen = this.chosenBurn();
    if (chosen) return burnables.find((t) => t.id === chosen && !this.burned().has(t.id) && canBurn(from, t)) ?? null;
    // o avião (`inspect`) só se queima pelo menu de inspecionar (`planeBurn`); as máquinas, pela ficha delas
    const direct = burnTarget(from, burnables.filter((t) => !t.inspect && !t.machine), this.burned());
    if (direct || !this.planeBurn()) return direct;
    return burnables.find((t) => t.inspect && !this.burned().has(t.id) && canBurn(from, t)) ?? null;
  });
  /** O "Queimar" do menu do avião está valendo (o avião entra como alvo para a confirmação). */
  private readonly planeBurn = signal(false);
  /** Ponto de queima de uma máquina escolhido na ficha dela (id do alvo, `retro-1:motor`). */
  private readonly chosenBurn = signal<string | null>(null);
  /** Quem está vigiando perto e veria o fogo (entra em alerta ao queimar). */
  protected readonly burnWitnesses = computed(() => {
    const target = this.burnable();
    return target ? seeFire(target, this.enemies()) : [];
  });

  /** Objetivos que liberam o fim cumpridos (queimar o avião): a equipe pode encerrar. */
  protected readonly canEnd = computed(() => canEndMission(this.map?.objectives ?? [], this.progress()));
  protected readonly verdict = computed<Verdict>(() => missionVerdict(this.map?.objectives ?? [], this.progress()));
  /** Suspeitos no relatório: rendidos, fugidos e à solta. */
  protected readonly debriefSuspects = computed((): DebriefSuspects => {
    const c = this.enemyCounts();
    return { surrendered: c.surrendered, fled: c.fled, loose: c.patrol + c.alert };
  });
  /** Relatório da operação: `confirm` pergunta antes de encerrar; `over` é o resultado final. */
  protected readonly debrief = signal<'confirm' | 'over' | null>(null);
  /** Dá para abrir o relatório agora (na vez de um agente, sem outra ação aberta). */
  protected readonly endAvailable = computed(
    () => this.canEnd() && this.phase() === 'moving-choice' && !this.debrief(),
  );

  // ---------- grupo ----------

  /**
   * Agentes agrupados (andam juntos e ganham movimento extra); vazio = cada um por si.
   * A equipe chega junta: a partida começa com todos no grupo. Vem do motor (`engine/group.ts`).
   */
  private readonly groupIds = computed(() => this.core().group);
  protected readonly group = computed<ReadonlySet<string>>(() => new Set(this.groupIds()));
  /** Capitão e ordem da equipe, como o motor guarda. */
  private readonly coreCaptain = computed(() => this.core().captain);
  private readonly order = computed(() => this.core().order);
  protected readonly groupBonus = GROUP_RULES.moveBonus;
  protected readonly groupApproachBonus = GROUP_RULES.approachBonus;
  protected readonly leaderBonus = CLASS_RULES.leadership;
  protected readonly signed = signed;

  /** Quem é o Capitão da equipe (escolhido na ficha). */
  protected readonly captainId = computed(() => this.core().captain);
  protected isCaptain(c: Character): boolean {
    return c.id === this.captainId();
  }
  /** O grupo tem o Capitão: quem está nele ganha a Liderança. */
  protected readonly led = computed(() => isLed({ captain: this.coreCaptain(), group: this.groupIds() }));
  /** Bônus de grupo de movimento e de intimidação (com a Liderança, se o Capitão estiver no grupo). */
  protected readonly groupMove = computed(() => GROUP_RULES.moveBonus + (this.led() ? CLASS_RULES.leadership.vigor : 0));
  protected readonly groupInt = computed(
    () => GROUP_RULES.approachBonus + (this.led() ? CLASS_RULES.leadership.intimidacao : 0),
  );
  /** Bônus de agrupar com o Capitão na equipe (o que o botão "Agrupar" promete). */
  protected readonly rallyMove = computed(() => GROUP_RULES.moveBonus + (this.captainId() ? CLASS_RULES.leadership.vigor : 0));
  protected readonly rallyInt = computed(
    () => GROUP_RULES.approachBonus + (this.captainId() ? CLASS_RULES.leadership.intimidacao : 0),
  );
  /** Gazua do agente da vez (0 para quem não tem a perícia). */
  protected readonly pickBonus = computed(() => pickBonusOf(this.core(), this.active().id));
  /** O Agrupar do agente da vez sai de graça (Comando do Capitão, ainda não usado no turno). */
  protected readonly freeRally = computed(() => rallyFree(this.core()));
  protected readonly classInfo = CLASS_INFO;

  /** Atributos de um agente em campo (com o bônus do grupo, se ele estiver agrupado). */
  protected fieldStats(c: Character): { vig: number; int: number; range: number } {
    const loadout = loadoutOf(this.core(), c.id);
    const grouped = this.group().has(c.id);
    const led = this.led();
    const boost = this.breakInBoost();
    return {
      vig: statBreakdown(loadout, 'vigor', grouped, led).total,
      int: statBreakdown(loadout, 'intimidacao', grouped, led).total + boost,
      range: approachRulesFor(loadout, grouped, APPROACH_RULES, boost, led).surrenderRange,
    };
  }
  /** Vigor do agente da vez que entra na rolagem (sem o grupo, que aparece à parte). */
  protected readonly activeSpeed = computed(
    () => statBreakdown(loadoutOf(this.core(), this.active().id), 'vigor', false).total,
  );
  /** Parcela do vigor na conta da rolagem (" + 1 (vigor)"), vazia sem modificador. */
  protected readonly speedTerm = computed(() => {
    const v = this.activeSpeed();
    return v ? ` ${v > 0 ? '+' : '−'} ${Math.abs(v)} (vigor)` : '';
  });
  /** Escolhendo o ponto de encontro do "Agrupar". */
  protected readonly grouping = signal(false);
  /** Ponto de encontro destacado (aguardando confirmação). */
  protected readonly rallyHex = signal<HexCoord | null>(null);
  protected inGroup(c: Character): boolean {
    return this.group().has(c.id);
  }
  protected readonly grouped = computed(() =>
    isGrouped({ group: this.groupIds(), order: this.order(), activeIndex: this.activeIndex() }),
  );

  /** Pontos de encontro possíveis com o movimento que resta ao agente da vez. */
  private readonly rallyPlans = computed<Map<string, RallyPlan>>(() => {
    const map = this.map;
    if (!map || this.phase() !== 'moving-choice') return new Map();
    return rallyOptions(this.core(), this.world());
  });
  protected readonly canGroup = computed(() => CHARACTERS.length > 1 && this.rallyPlans().size > 0);
  protected readonly rallyPlan = computed(() => {
    const h = this.rallyHex();
    return h ? this.rallyPlans().get(hexKey(h)) : undefined;
  });

  /** Turno máximo: no último turno o carro foge. */
  protected readonly deadline = MISSION_DEADLINE;
  protected readonly late = computed(() => this.round() > MISSION_DEADLINE);

  // ---------- bilhete de objetivos (compacto; abre ao toque) ----------
  protected readonly goalOpen = signal(false);
  protected toggleGoal(): void {
    this.goalOpen.update((v) => !v);
  }
  /** Resumo da linha fechada: o próximo objetivo principal pendente e quantos já foram cumpridos. */
  protected readonly goalSummary = computed(() => {
    const list = this.objectives();
    const next = list.find((o) => o.primary && o.state === 'open') ?? list.find((o) => o.state === 'open') ?? list[0];
    return { done: list.filter((o) => o.state === 'done').length, total: list.length, text: next?.text ?? '' };
  });

  // ---------- coluna da esquerda ----------
  /** Quem está em foco vai para o topo; os outros seguem na ordem da equipe. */
  protected readonly orderedAgents = computed<Character[]>(() => {
    const f = this.focused();
    return [f, ...CHARACTERS.filter((c) => c.id !== f.id)];
  });
  /** As ferramentas (agrupar e passar a vez) só aparecem quando nenhum outro modo ocupa a tela. */
  protected readonly toolsVisible = computed(
    () =>
      this.canAct() &&
      this.phase() !== 'enemy' &&
      this.phase() !== 'chase' &&
      this.phase() !== 'rolling' &&
      !this.approaching() &&
      !(this.burning() && this.burnable()) &&
      !this.grouping() &&
      !this.viewingOther() &&
      !(this.selected() && this.phase() === 'moving-choice'),
  );

  // ---------- conta da rolagem: cada parcela explica de onde vem ----------
  protected readonly termKey = signal<string | null>(null);
  protected toggleTerm(key: string): void {
    this.termKey.update((k) => (k === key ? null : key));
  }
  protected readonly rollTerms = computed(() =>
    rollTerms({
      who: this.active().name,
      dice: this.dice(),
      vigor: this.activeSpeed(),
      group: this.grouped() ? this.groupBonus : null,
      leader: this.led() ? this.leaderBonus.vigor : null,
    }),
  );
  protected readonly termHint = computed(() => this.rollTerms().find((t) => t.key === this.termKey())?.hint ?? null);
  protected readonly rollSummary = computed(
    () => this.rollTerms().map((t) => `${t.label} ${t.value}`).join(', ') + `: ${this.movesLeft()} de movimento`,
  );
  /** Inclinação dos papéis (fotos e fichas), para não ficarem alinhados demais. */
  protected readonly tilts = [-3, 2, -1, 1.5];

  protected onTurn(c: Character): boolean {
    return c.id === this.active().id && this.phase() !== 'enemy';
  }

  /** Cor da silhueta na foto 3x4: a cor do agente escurecida. */
  protected shade(c: Character): string {
    const k = 0.62;
    const r = Math.round(((c.color >> 16) & 255) * k);
    const g = Math.round(((c.color >> 8) & 255) * k);
    const b = Math.round((c.color & 255) * k);
    return `rgb(${r}, ${g}, ${b})`;
  }
  /**
   * Faixas da abordagem do agente da vez: o raio de abordagem base (`APPROACH_RULES`) +
   * intimidação, +1 enquanto estiver agrupado e +1 com o Capitão no grupo; a zona de rolagem e a
   * de fuga vêm logo depois (ver `approachRulesFor` em `stats.ts`).
   */
  protected readonly activeApproach = computed(() => approachZonesFor(this.core()));
  /** Quem se renderia, quem rolaria o teste de fuga e quem correria se o agente da vez abordasse agora. */
  // só quem o agente alcança direto (sem parede nem porta fechada no meio); vem do motor
  protected readonly approachPlan = computed(() => approachPreview(this.core(), this.world()));
  protected readonly canApproach = computed(() => this.approachCount() > 0);
  /** Inimigos que a missão pede para render (o alvo, como o Caseiro Jô): a prévia avisa a chance deles. */
  protected readonly missionTargets = computed(
    () => new Set((this.map?.objectives ?? []).flatMap((o) => ('surrender' in o ? [o.surrender] : []))),
  );
  /** Modificador do teste como parcela da conta (" −1"), vazio quando é 0. */
  protected modTerm(v: number): string {
    return v ? ` ${signed(v)}` : '';
  }

  protected readonly approachCount = computed(() => {
    const p = this.approachPlan();
    return p.surrender.length + p.roll.length + p.flee.length;
  });

  protected readonly active = computed<Character>(() => CHARACTERS[this.activeIndex()]);
  protected readonly focused = computed<Character>(
    () => CHARACTERS.find((c) => c.id === this.focusedId()) ?? this.active(),
  );
  protected readonly viewingOther = computed(() => this.focusedId() !== this.active().id);
  protected readonly round = computed(() => Math.floor((this.turn() - 1) / CHARACTERS.length) + 1);

  /** Alcance do personagem da vez com o movimento que ainda resta (contornando os outros). */
  private readonly reach = computed(() => {
    const map = this.map;
    const from = this.positions().get(this.active().id);
    if (!map || !from || this.phase() !== 'moving-choice') return new Map();
    return reachableHexes(from, this.movesLeft(), this.area, this.moveBlocked());
  });
  /** Hexágonos por onde o personagem da vez não passa (os outros, paredes, inimigos). */
  private readonly moveBlocked = computed(() => {
    const group = this.group();
    const leader = this.active().id;
    return new Set([
      // no grupo, o líder passa por entre os companheiros (eles andam junto)
      ...[...this.positions()]
        .filter(([id]) => id !== leader && !(group.has(leader) && group.has(id)))
        .map(([, h]) => hexKey(h)),
      ...this.solid(),
      ...this.onBoardEnemies().map((e) => hexKey(e.hex)),
    ]);
  });
  /** Destinos que dá para escolher: o alcance menos os hexágonos com agentes. */
  private readonly destinations = computed(() => {
    const occupied = new Set([...this.positions().values()].map(hexKey));
    return new Set([...this.reach().keys()].filter((k) => !occupied.has(k)));
  });
  /** Caminho mais curto até o destino escolhido (sem a origem). */
  private readonly selectedPath = computed(() => {
    const s = this.selected();
    return s ? pathTo(this.reach(), s) : [];
  });
  protected readonly selectedCost = computed(() => {
    const s = this.selected();
    return s ? (this.reach().get(hexKey(s))?.cost ?? 0) : 0;
  });

  /** O agente da vez é o ouvinte; a zona dele (e o avião queimado) decide o ambiente. */
  private readonly soundZone = effect(() => {
    const map = this.map;
    if (!map) return;
    const here = this.positions().get(this.active().id);
    const fire = (map.burnables ?? []).some((b) => b.inspect && this.burned().has(b.id));
    this.sound.setListener(here);
    this.sound.setZone(zoneAt(map, here, fire ? ['fogo'] : []));
  });
  private readonly soundApproach = effect(() => this.sound.setApproach(this.approaching()));

  ngAfterViewInit(): void {
    if (!this.map) return;
    if (this.online) this.say(`Sala ${this.match.roomCode}`, 'info');
    // o toque em "Iniciar" já destravou o áudio na maioria dos navegadores
    this.sound.unlock();
    this.board = new HexBoard(
      this.canvasRef().nativeElement,
      this.map,
      CHARACTERS.map((c, i) => ({
        id: c.id,
        color: c.color,
        model: c.model,
        start: this.map!.starts[i],
      })),
      {
        onHexTap: (hex) => this.tapHex(hex),
        onUnitTap: (id) => this.pickCharacter(id),
        onPropTap: (part) => this.tapProp(part),
        onCabinTap: (part) => this.tapCabin(part),
        onTargetTap: (id) => {
          this.tapTarget(id);
          this.centerOnTarget(id);
        },
      },
      {
        profile: this.renderSettings.profile(),
        walls: this.map.walls,
        enemies: this.enemies().map((e) => ({
          id: e.id,
          start: e.hex,
          facing: e.facing,
          model: this.map!.enemies.find((s) => s.id === e.id)?.model,
          hidden: e.status === 'hidden',
          ...(e.vigia ? { vigia: e.vigia } : {}),
        })),
      },
    );
    // os queimáveis não levam ícone de chama nem aura: um contorno pulsante no modelo, que se toca
    // de qualquer lugar (vai até lá e abre a ação, ver `tapTarget`)
    this.board.setBurnTargets([]);
    this.board.setTargetOutlines(this.tapTargetList());
    this.board.setNpcTargets(this.npcTargets());
    this.board.setDoors(this.doors(), true);
    this.refreshVision();
    // as levas (do servidor local ou do cooperativo) animam numa fila, uma de cada vez
    this.flow = new MatchFlow(this.driver, {
      epoch: () => this.epoch,
      alive: (epoch) => !this.destroyed && this.epoch === epoch,
      state: () => this.core(),
      dispatch: (a) => this.dispatch(a),
      canAct: () => this.canAct(),
      say: (text) => this.say(text, 'info'),
      watchTalk: (a) => void this.openTalk(this.enemy(a.enemy)!, this.epoch, false),
      doing: (text) => this.doing.set(text),
      showRoll: (a) => this.showRoll(a),
      walk: (b, epoch) => this.playWalk(b, epoch),
      afterMove: () => this.afterMove(),
      door: (b, mine, epoch) => this.playDoor(b, mine, epoch),
      approach: (b, epoch) => this.playApproach(b, epoch),
      burn: (b, mine, epoch) => this.playBurn(b, mine, epoch),
      ask: (a, before, epoch) => this.playAsk(a, before, epoch),
      endTalk: (b, epoch) => this.playEndTalk(b, epoch),
      take: (a, mine) => this.playTake(a, mine),
      ungrouped: () => {
        this.sound.play('eq.desagrupar');
        this.say('Equipe desagrupada: cada um por si', 'info');
        if (this.phase() === 'moving-choice') this.refreshBoard();
      },
      endOperation: (a) => this.playEndOperation(a),
      chaseResult: (a, before, epoch) => this.playChaseResult(a, before, epoch),
      enemyTurnIntro: (a, epoch) => this.enemyTurnIntro(a, epoch),
      enemyStep: (a, epoch) => this.playEnemyStep(a, epoch),
      reline: (a, epoch) => this.playReline(a, epoch),
      ending: () => this.phase.set('ending'),
      announceIfOver: (onlyIfIdle) => (!onlyIfIdle || !this.actingEnemies().length) && this.announceIfOver(),
      startTurn: () => this.startTurn(),
      chooseTarget: (agent, enemies) => this.chooseTarget(agent, enemies),
      offerChase: (enemy, offers, kicker) => this.offerChase(this.enemy(enemy)!, offers, kicker),
      runChase: (chase, epoch) => this.runChase(chase, epoch),
      watchChase: (agent, enemy) => {
        this.say(`${this.nameOf(agent)} persegue ${this.enemy(enemy)?.name}!`, 'alert');
        this.board?.focusHex(this.enemy(enemy)!.hex);
      },
      rejected: (reason, mine) => {
        if (mine || this.online) this.say(`Não deu: ${reason}`, 'alert');
        else console.error(`Intenção recusada: ${reason}`);
      },
      snapshot: (state, rolled) => this.redraw(state, rolled),
      later: (ms, fn) => this.later(ms, fn),
    });
    this.lessonTicker = setInterval(() => this.checkLessons(), 400);
    if (this.online) return this.match.join((state, rolled) => this.redraw(state, rolled), () => this.goHome());
    // `?caso=` abre direto num caso de teste (o menu usa isso para trocar de mapa)
    const testCase = findTestCase(this.route.snapshot.queryParamMap.get('caso'));
    // `?save=` carrega um save (o menu usa isso para trocar de mapa); sem nada, o automático
    // deste mapa, se houver (a página recarregou no meio da partida)
    const save = this.saveFromUrl() ?? this.saves.read('auto');
    if (testCase?.mapId === this.map.id) void this.runTestCase(testCase);
    else if (save?.mapId === this.map.id) this.applySave(save);
    else this.beginMatch();
    // tira o `?save=` da URL: recarregar a página volta ao automático, não a este slot
    if (this.route.snapshot.queryParamMap.has('save')) {
      void this.router.navigate([], { relativeTo: this.route, queryParams: { save: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }

  /** Cooperativo: passei a jogar (ou deixei de jogar) com o agente da vez. */
  private controlChanged(mine: boolean): void {
    const phase = this.phase();
    if (mine && phase === 'watching' && !this.flow?.busy) {
      // o agente da vez caiu na minha mão: rola, se ainda não rolou
      if (this.match.rolled()) this.beginChoosing();
      else this.requestRoll();
    } else if (!mine && ['moving-choice', 'door', 'plane', 'machine'].includes(phase)) {
      this.closeApproach();
      this.closeGrouping();
      this.closeBurn();
      this.doorKey.set(null);
      this.board?.releaseDoorFocus();
      this.beginChoosing();
    }
    this.flow?.checkWait();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    if (this.flow) this.flow.dispose();
    else this.driver.dispose();
    this.clearTimers();
    clearTimeout(this.slowResume);
    clearTimeout(this.noticeTimer);
    clearTimeout(this.speechTimer);
    clearInterval(this.lessonTicker);
    removeEventListener('resize', this.onInterrogationResize);
    removeEventListener('resize', this.onIntroResize);
    clearTimeout(this.doorCheckTimer);
    this.board?.dispose();
    this.sound.stopAll();
  }

  // ---------- turnos ----------

  private startTurn(): void {
    const active = this.active();
    this.doing.set(null);
    // fim do turno anterior: a partida vai para o save automático da sessão (só no solo)
    if (!this.online) this.autosave();
    this.closeApproach();
    this.closeGrouping();
    this.closeBurn();
    this.selected.set(null);
    this.focusedId.set(active.id);
    this.placeCursor(this.positions().get(active.id));
    this.board?.setActive(active.id);
    this.board?.focus(active.id);
    this.board?.setSelected(null);
    this.board?.setReachable([]);
    this.sound.play('ui.vez-agente');
    // quem joga com o agente da vez rola (a leva traz a fila do grupo arrumada e os dados); os
    // outros assistem até a leva chegar
    this.phase.set('watching');
    if (this.canAct()) this.requestRoll();
  }

  /** Pede a rolagem da vez, uma só (a vez que passa e o controle que muda de mão chegam juntos). */
  private requestRoll(): void {
    this.flow?.requestRoll();
  }

  /**
   * A fila do grupo muda de ordem (`reline`): cada um anda até a vaga nova e a ação vira estado
   * quando todos chegam. Devolve `false` se a partida recomeçou no meio.
   */
  private async playReline(act: RelineAct, epoch: number): Promise<boolean> {
    if (!this.board) return this.dispatch(act);
    this.phase.set('walking');
    // quem vai para a frente cruza com quem volta, cada um por um lado do grupo
    await this.board.moveUnits(act.line[0], new Map(Object.entries(act.paths).map(([id, p]) => [id, [...p]])), undefined, {
      pass: true,
      line: act.line,
    });
    if (this.destroyed || this.epoch !== epoch) return false;
    return this.dispatch(act);
  }

  /**
   * A rolagem de movimento: põe dois `app-d4` novos na tela, que caem e param nos dados que já
   * vieram na ação. O resultado fica na tela até o jogador confirmar (quem assiste segue sozinho).
   */
  private showRoll(act: RollAct): void {
    this.phase.set('rolling');
    this.rolled.set(0);
    const seq = ++this.rollSeq;
    this.dieResults = [];
    // o motor soma vigor, grupo e Liderança
    this.dispatch(act);
    this.rollValues.set(act.dice);
    this.rollKeys.set(Array.from({ length: act.dice.length }, (_, i) => `${seq}-${i}`));
    // no celular, os dados "quicam" na mão (a não ser que a animação esteja reduzida)
    if (!reducedMotion()) this.haptics.vibrate(ROLL_PATTERN);
    this.sound.play('dado.2d4', { delay: 0.45 });
  }

  /** Um dos d4 parou; quando todos pararem, mostra o total. */
  protected dieRolled(key: string, index: number, value: number): void {
    if (this.destroyed || this.phase() !== 'rolling' || !this.rollKeys().includes(key)) return;
    this.dieResults[index] = value;
    if (this.dieResults.filter(Number.isFinite).length < this.rollKeys().length) return;
    const final = [...this.core().dice];
    this.dice.set(final);
    this.rolled.set(sum(final));
    this.gamepad.rumble(0.3, 0.2, 120);
    this.haptics.vibrate(SETTLE_PATTERN);
    // quem assiste não confirma: o resultado fica um instante e a vez segue
    const seq = this.rollSeq;
    if (!this.canAct()) this.later(1400, () => seq === this.rollSeq && this.phase() === 'rolling' && this.beginChoosing());
  }

  /** Fecha o resultado da rolagem e libera o movimento. */
  protected confirmRoll(): void {
    if (this.phase() !== 'rolling' || this.rolled() === 0 || !this.canAct()) return;
    this.beginChoosing();
  }

  /** Volta à escolha da vez (quem não joga com o agente da vez só assiste). */
  private beginChoosing(): void {
    this.termKey.set(null);
    this.phase.set(this.canAct() ? 'moving-choice' : 'watching');
    this.refreshBoard();
  }

  /** **Passar a vez**: a leva traz a fila do grupo e a vez passando (ou o turno inimigo). */
  protected endTurn(): void {
    if (this.phase() !== 'moving-choice') return;
    this.sound.play('ui.passar');
    this.clearTimers();
    this.phase.set('ending');
    this.closeApproach();
    this.closeGrouping();
    this.closeBurn();
    void this.act({ type: 'endTurn' }).then((ok) => !ok && this.phase() === 'ending' && this.beginChoosing());
  }

  // ---------- levas (ver `game/match-driver.ts`) ----------

  /** Manda a intenção e espera a leva dela animar (`false`: recusada ou a partida recomeçou). */
  private act(intent: GameIntent): Promise<boolean> {
    return this.flow?.act(intent) ?? Promise.resolve(false);
  }

  // ---------- turno inimigo ----------

  /** O começo do turno inimigo (`startEnemyTurn`): o aviso, e então o motor diz cada passo. */
  private async enemyTurnIntro(start: Act<'startEnemyTurn'>, epoch: number): Promise<boolean> {
    this.phase.set('enemy');
    this.selected.set(null);
    this.board?.setActive(null);
    this.board?.setSelected(null);
    this.board?.setReachable([]);
    this.say('Turno inimigo', 'info');
    this.sound.play('ui.vez-inimigo');
    await this.wait(700);
    if (this.destroyed || this.epoch !== epoch) return false;
    return this.dispatch(start);
  }

  /** Aplica um passo do motor e anima. Devolve `false` se não deu (recusado ou recomeço). */
  private async playEnemyStep(act: EnemyAction | ChaseAction, epoch: number): Promise<boolean> {
    const before = this.core();
    const enemyOf = (id: string) => findEnemy(before, id)!;
    switch (act.type) {
      case 'enemyPatrol': {
        const enemy = enemyOf(act.enemy);
        // parado no lugar, o do celular levanta o rosto e olha em volta
        const shown = stationary(enemy) ? await this.lookUp(enemy, act, epoch) : await this.patrol(enemy, act, epoch);
        if (shown === null) return false;
        if (shown) await this.wait(300);
        return true;
      }
      case 'enemyFlee': {
        // debaixo de um telhado que o jogador não enxerga, o inimigo age sem câmera nem animação
        const shown = await this.flee(enemyOf(act.enemy), act, epoch);
        if (shown === null) return false;
        // na voz de prisão, cada um que fugiu dá um respiro antes do próximo
        if (shown || before.arrest) await this.wait(300);
        return true;
      }
      case 'chaseOffer': {
        if (!this.dispatch(act)) return false;
        const enemy = enemyOf(act.enemy);
        this.board?.focusHex(enemy.hex);
        this.board?.startleEnemy(enemy.id);
        this.sound.play('abo.carimbo');
        return true;
      }
      case 'chaseInitiative':
        return this.initiative(act, before, epoch);
      default:
        return this.dispatch(act);
    }
  }

  /** Patrulha um trecho. Devolve se o jogador viu alguma coisa (câmera, animação, aviso); `null` se não deu. */
  private async patrol(enemy: EnemyState, act: EnemyPatrolAct, epoch: number): Promise<boolean | null> {
    // o motor já decidiu o trecho inteiro (e em que passo ele avista alguém); a tela só anima
    if (!this.dispatch(act)) return null;
    if (!act.path.length) {
      // parado no lugar, olhou de onde está e avistou alguém
      if (act.spotted) {
        this.showSpotted(enemy.id, act.spotted);
        if (this.board!.isCovered(enemy.hex)) return false;
        await this.wait(900);
        return true;
      }
      if (this.board!.isCovered(enemy.hex)) return false;
      this.say(`${enemy.name} espera: o caminho está bloqueado`, 'info');
      return true;
    }
    const shown = await this.walkEnemy(enemy, act.path, () => this.epoch === epoch);
    if (this.epoch !== epoch || !act.spotted) return shown;
    // o caminho já termina onde ele avistou: mostra o "!" e dá tempo de ver antes de seguir
    this.showSpotted(enemy.id, act.spotted);
    await this.wait(900);
    return true;
  }

  /**
   * Vigia do celular na vez dele: levanta o rosto e olha em volta (o cone cresce até o alcance
   * normal); se avistar alguém, entra em alerta. Depois volta ao celular. Devolve se o jogador viu.
   */
  private async lookUp(enemy: EnemyState, act: EnemyPatrolAct, epoch: number): Promise<boolean | null> {
    const board = this.board!;
    if (board.isCovered(enemy.hex)) {
      if (!this.dispatch(act)) return null;
      if (act.spotted) this.showSpotted(enemy.id, act.spotted);
      return false;
    }
    board.focusHex(enemy.hex);
    await this.wait(350);
    if (this.epoch !== epoch) return true;
    board.setEnemyLookingUp(enemy.id, true);
    this.lookingUp = enemy.id;
    this.refreshVision();
    await this.wait(900);
    if (this.epoch !== epoch) return true;
    this.lookingUp = null;
    // o motor já decidiu; o estado muda quando ele termina de olhar
    if (!this.dispatch(act)) {
      board.setEnemyLookingUp(enemy.id, false);
      this.refreshVision();
      return null;
    }
    if (act.spotted) {
      board.setEnemyLookingUp(enemy.id, false);
      this.showSpotted(enemy.id, act.spotted);
      await this.wait(900);
      return true;
    }
    await this.wait(500);
    board.setEnemyLookingUp(enemy.id, false);
    this.refreshVision();
    return true;
  }

  /** Foge para a borda. Devolve se o jogador viu alguma coisa (câmera, animação, aviso); `null` se não deu. */
  private async flee(enemy: EnemyState, act: EnemyFleeAct, epoch: number): Promise<boolean | null> {
    if (!this.dispatch(act)) return null;
    const covered = this.board!.isCovered(enemy.hex);
    if (act.cornered) {
      if (!covered) {
        this.say(`${enemy.name} está encurralado!`, 'info');
        this.sound.play('ini.encurralado');
      }
      return !covered;
    }
    let shown = false;
    if (act.path.length) {
      if (!covered) this.say(`${enemy.name} corre para a borda!`, 'alert');
      shown = await this.walkEnemy(enemy, act.path, () => this.epoch === epoch, 1.8);
    }
    if (this.epoch !== epoch) return shown;
    if (act.fled) {
      this.say(`${enemy.name} fugiu do mapa!`, 'alert');
      this.sound.play('ini.foge', { at: this.enemy(enemy.id)!.hex });
      await this.board!.removeEnemy(enemy.id);
      return true;
    }
    return shown;
  }

  // ---------- perseguição (regra em `engine/chase.ts`) ----------

  /**
   * A iniciativa de quem vai atrás: o d20 já veio do motor e a ficha cai nele. Arrancou, a corrida
   * vem a seguir; hesitou, ele foge (ou vai o próximo da fila).
   */
  private async initiative(act: InitiativeAct, before: GameState, epoch: number): Promise<boolean> {
    if (!this.dispatch(act)) return false;
    const chase = before.chase!;
    const who = this.nameOf(act.agent);
    const stats = chaseStatsOf(before, act.agent);
    const need = CHASE_RULES.initiativeDC - (stats.iniciativa ?? 0);
    const ini = await this.rollD20(
      { value: act.roll, kicker: 'Iniciativa', who, need: `precisa de ${need} ou mais`, passText: 'Arrancou!', failText: 'Hesitou' },
      () => !!act.route,
      900,
    );
    if (!ini || this.destroyed || this.epoch !== epoch) return false;
    if (!act.route) {
      this.resetSlow();
      this.sound.chaseEnd();
      this.board?.setChaseCamera(null);
      const name = findEnemy(before, chase.enemy)!.name;
      this.say(chase.backup ? `${who} hesitou! Quem vai?` : `${who} hesitou. ${name} corre!`, 'alert');
      // na escolha de alvo, um respiro antes da próxima
      if (chase.cause === 'alvo') await this.wait(300);
      return true;
    }
    // d20 natural 20 ou 1 na iniciativa: muda a velocidade dele a corrida inteira
    const { crit, permanent } = initiativeCheck(act.roll, stats);
    if (crit === 'critico') this.say(`Acerto crítico! ${who} arranca ${permanent}% mais rápido nesta corrida.`, 'alert');
    else if (crit === 'falha') this.say(`Falha crítica! ${who} arranca ${-permanent}% mais lento nesta corrida.`, 'alert');
    return true;
  }

  /**
   * A cena da escolha: a câmera desce atrás do agente olhando para o meio dos suspeitos, tudo
   * fica cinza (menos eles, com a etiqueta do lado) e a música entra em ultra slow. O 1º toque
   * num lado vira o agente para aquele; o 2º no mesmo lado confirma. Resolve com o escolhido
   * (ou `null`: deixar os dois).
   */
  private async chooseTarget(agentId: string, enemyIds: readonly string[]): Promise<string | null> {
    const board = this.board!;
    const enemies = enemyIds.map((id) => this.enemy(id)!).filter(Boolean);
    const options = targetOptions(this.positions().get(agentId)!, enemies);
    board.setChaseCamera(agentId, undefined, enemies.map((e) => e.hex));
    await this.sound.chaseStart(4);
    const release = this.holdSlow();
    this.say(`${this.nameOf(agentId)}: dois fugindo! Qual?`, 'alert');
    const picked = await new Promise<string | null>((done) => {
      this.targetDone = done;
      this.targetPrompt.set({ id: ++this.targetSeq, agent: this.nameOf(agentId), agentId, options, pick: null });
      this.paintTargets();
    });
    this.board?.setSpotlight(null);
    // escolheu: o slow emenda na iniciativa (ver `SLOW_GRACE_MS`)
    release();
    if (!picked) {
      this.resetSlow();
      this.sound.chaseEnd();
      this.board?.setChaseCamera(null);
    }
    return picked;
  }

  /** Cinza da escolha de alvo, com a etiqueta de cada um (a do que está em prévia, marcada). */
  private paintTargets(): void {
    const t = this.targetPrompt();
    if (!t) return;
    this.board?.setSpotlight({
      units: [t.agentId],
      labels: t.options.map((o, i) => ({
        id: o.enemyId,
        text: t.pick === i ? `▶ ${o.label} · ${o.name}` : o.label,
        tone: t.pick === i ? ('roll' as const) : ('flee' as const),
      })),
      hexes: [],
    });
  }

  /**
   * Toque/seta para um lado na escolha de alvo: o 1º vira o agente para aquele suspeito, o 2º
   * no mesmo lado confirma. Com mais de dois, cada toque anda um para aquele lado.
   */
  protected targetSide(side: Side, confirmAgain = true): void {
    const t = this.targetPrompt();
    if (!t) return;
    const n = t.options.length;
    const next =
      t.pick === null ? (side === 'esquerda' ? 0 : n - 1) : Math.max(0, Math.min(n - 1, t.pick + (side === 'esquerda' ? -1 : 1)));
    if (t.pick === next) {
      // no controle o direcional repete enquanto segura: lá só ✕ confirma
      if (confirmAgain) this.targetConfirm();
      return;
    }
    this.sound.play('ui.hex');
    this.targetPrompt.set({ ...t, pick: next });
    this.board?.faceEnemy(t.agentId, t.options[next].enemyId);
    this.paintTargets();
  }

  /** Confirma o alvo em prévia (✕, Enter, 2º toque). */
  protected targetConfirm(): void {
    const t = this.targetPrompt();
    if (!t || t.pick === null) return;
    this.sound.play('ui.confirmar');
    this.finishTarget(t.options[t.pick].enemyId);
  }

  /** Deixa os dois fugirem (○, Esc). */
  protected targetCancel(): void {
    if (this.targetPrompt()) this.finishTarget(null);
  }

  private finishTarget(enemyId: string | null): void {
    const done = this.targetDone;
    this.targetDone = undefined;
    this.targetPrompt.set(null);
    done?.(enemyId);
  }

  /** Mostra o carimbo "Perseguir?" com os agentes que podem ir. Resolve com o escolhido (ou `null`). */
  private offerChase(enemy: EnemyState, offers: readonly ChaseOffer[], kicker: string): Promise<string | null> {
    return new Promise((done) => {
      this.chaseOfferDone = done;
      this.chaseOffer.set(chaseOfferView(this.core(), enemy.name, offers, kicker));
    });
  }

  /** Escolha no carimbo "Perseguir?" (`null`: deixar fugir). */
  protected pickChase(agentId: string | null): void {
    const done = this.chaseOfferDone;
    if (!done) return;
    this.chaseOfferDone = undefined;
    this.chaseOffer.set(null);
    if (agentId) this.sound.play('ui.confirmar');
    done(agentId);
  }

  /**
   * A perseguição: a rota já veio travada do motor e a corrida roda no mapa de corrida (Modo
   * Corrida, ver `runnerSteps`). O resultado volta para o motor (`chaseResult`): distância 0,
   * agarrou; ele no fim da pista, escapou (e fugiu do mapa, se a rota chega à borda).
   */
  private async runChase(chase: ChaseSession, epoch: number): Promise<boolean> {
    try {
      return await this.runnerSteps(chase, () => !this.destroyed && this.epoch === epoch);
    } finally {
      // terminou, ou a partida recomeçou no meio: a câmera sobe, a faixa some e o placar sai
      this.resetSlow();
      this.board?.setChaseCamera(null);
      this.sound.chaseEnd();
      this.chaseHud.set(null);
      this.chaseSprint.set(null);
      this.sprintStart = undefined;
    }
  }

  /**
   * Modo Corrida: a câmera desce nas costas do agente, as peças viram e a perseguição corre no mapa
   * de corrida (três faixas, obstáculos). No fim, o resultado vai para quem conduz (`chaseResult`)
   * e a leva dele traz a onda de volta, com os dois onde a corrida os deixou (`playChaseResult`).
   * Devolve `false` se o resultado foi recusado.
   */
  private async runnerSteps(chase: ChaseSession, alive: () => boolean): Promise<boolean> {
    const board = this.board!;
    const enemyId = chase.enemy;
    const agentId = chase.agent!;
    const { track, n, flee } = chaseTrack(chase);
    const enemy = this.enemy(enemyId)!;
    const who = this.nameOf(agentId);
    const character = CHARACTERS.find((c) => c.id === agentId)!;
    const start = runnerStart(enemy.hex, flee, this.map!);
    this.say(`${who} persegue ${enemy.name}!`, 'alert');
    board.setChaseCamera(agentId, enemyId);

    // corrida (gás): o mesmo botão de sempre, de novo a cada recarga
    let sprintAt = 0;
    let sprintPct = 0;
    // críticos (d20 natural 20 na iniciativa ou no gás, 1 na iniciativa): mudam a velocidade até o fim da corrida
    let permanentPct = chase.boost;
    const boost = () => agentRate(sprintPct ? sprintRate(sprintPct, performance.now() - sprintAt) : 1, permanentPct);
    let shown = -1;
    const session = new RunnerSession({
      canvas: this.runnerRef().nativeElement,
      tactical: board,
      start,
      agent: { id: agentId, color: character.color, model: character.model, hex: track[0] },
      enemy: {
        id: enemyId,
        model: this.map!.enemies.find((e) => e.id === enemyId)?.model,
        hex: enemy.hex,
        agilidade: enemy.agilidade,
      },
      track: [...track],
      n,
      profile: this.renderSettings.profile(),
      boost,
      alive,
      instant: reducedMotion(),
      // o reflexo roda no cliente de quem corre: os dados dele (o tropeço dele, o gás) ficam aqui
      rollEnemy: () => rollDie(CHASE_RULES.die, this.rng),
      onEvent: (ev) => this.runnerEvent(ev, who, enemy.name),
      coach: new RunnerCoach(readHints(), (kind) => markHint(kind), this.curveArrow()),
      onHint: (h) => this.runnerHint.set(h),
      onHud: (distance, step, total) => {
        const now = this.chaseHud();
        if (!now || now.distance !== distance || now.step !== step) this.chaseHud.set({ agent: who, enemy: enemy.name, distance, step, total });
        if (distance !== shown) this.sound.chaseDistance((shown = distance));
      },
    });
    this.runner = session;
    // o placar entra já (a papelada sai) e a câmera desce
    session.hud();
    try {
      // a câmera desce e encosta (como sempre), enquanto o mapa de corrida compila; aí as peças viram
      await Promise.all([this.wait(600), session.prepare()]);
      if (!alive()) return true;
      this.runnerOn.set(true);
      void this.sound.chaseStart(Math.max(0, n - 1));
      this.sound.play('ui.hex');
      await session.enter();
      if (!alive()) return true;
      this.say('← → vira nas curvas · ↑ pula · ↓ desliza (ou arraste na tela)', 'info');
      this.chaseSprint.set({ state: 'ready', roll: null, vigor: 0, percent: 0, ms: 0 });
      this.sprintStart = () => {
        const roll = rollDie(CHASE_RULES.sprintDie, this.rng);
        const vigor = chaseStatsOf(this.core(), agentId).vigor ?? 0;
        const { percent, crit, permanent, trip } = resolveSprint(roll, { vigor });
        // tropeço: sem gás, o selo fica só o tempo de ler e a recarga começa
        const ms = crit === 'tropeco' ? 1200 : sprintTotalMs();
        const rolling: SprintView = { state: 'rolling', roll, vigor, percent, ms, crit, permanent: permanentPct + permanent };
        const active: SprintView = { ...rolling, state: 'active' };
        this.chaseSprint.set(rolling);
        this.sound.play('dado.d20');
        const swap = (from: SprintView, to: SprintView) => {
          if (!alive() || this.chaseSprint() !== from) return false;
          this.chaseSprint.set(to);
          return true;
        };
        const cooldownMs = CHASE_RULES.sprintCooldownSeconds * 1000;
        const cooldown: SprintView = { ...active, state: 'cooldown', ms: cooldownMs };
        this.timers.push(
          setTimeout(() => {
            if (!swap(rolling, active)) return;
            if (crit === 'tropeco') {
              // tirou 1: sem gás, ele tropeça e perde `sprintTripSeconds`
              session.race.trip(trip);
              this.gamepad.rumble(0.7, 0.4, 220);
              this.haptics.vibrate(60);
              this.sound.play('teste.falhou');
              this.say(`${who} tropeçou na arrancada e perdeu terreno!`, 'alert');
              return;
            }
            sprintAt = performance.now();
            sprintPct = percent;
            permanentPct += permanent;
            this.gamepad.rumble(crit ? 0.8 : 0.4, crit ? 0.6 : 0.3, crit ? 350 : 200);
            this.say(`${who} deu o gás: +${percent}% de velocidade por ${CHASE_RULES.sprintSeconds} s!`, 'alert');
            if (crit === 'critico') {
              this.sound.play('teste.20');
              this.say(`Acerto crítico! ${who} fica ${CHASE_RULES.sprintCritPercent}% mais rápido até o fim da corrida.`, 'alert');
            }
          }, SPRINT_DIE_MS + 150),
          setTimeout(() => swap(active, cooldown), SPRINT_DIE_MS + 150 + ms),
          // recarregou: pode rolar outro d20
          setTimeout(() => {
            if (swap(cooldown, { state: 'ready', roll: null, vigor, percent: 0, ms: 0 })) this.sound.play('ui.confirmar');
          }, SPRINT_DIE_MS + 150 + ms + cooldownMs),
        );
      };
      const over = await session.run();
      this.chaseSprint.set(null);
      this.sprintStart = undefined;
      if (!alive() || !over) return true;
      await this.wait(300);
      if (!alive()) return true;
      // onde a corrida os deixou: o resultado do reflexo vai para quem conduz; a leva anima a saída
      const at = session.tacticalIndices();
      return await this.act({ type: 'chaseResult', result: over, agentAt: at.agent, enemyAt: at.enemy });
    } finally {
      this.runnerOn.set(false);
      this.runnerHint.set(null);
      session.dispose();
      if (this.runner === session) this.runner = undefined;
    }
  }

  /**
   * O resultado da corrida (`chaseResult`): os dois aparecem no tabuleiro onde a corrida os deixou
   * e o fim se vê e se ouve. Quem correu sai do mapa de corrida (a sessão dele ainda está aberta);
   * quem assistia vê só o tabuleiro.
   */
  private async playChaseResult(act: ChaseResultAct, before: GameState, epoch: number): Promise<void> {
    const chase = before.chase;
    const board = this.board;
    if (!chase?.agent || !board || !this.dispatch(act)) return;
    const alive = () => !this.destroyed && this.epoch === epoch;
    const { track } = chaseTrack(chase);
    const agentHex = track[act.agentAt];
    const enemyHex = track[act.enemyAt];
    board.endChaseRun(chase.agent, agentHex, chase.enemy, enemyHex);
    board.setChaseCamera(chase.agent, chase.enemy);
    const session = this.runner;
    if (session) {
      this.sound.play('ui.hex');
      await session.leave(agentHex, enemyHex);
      this.runnerOn.set(false);
      session.dispose();
    }
    if (!alive()) return;
    await this.chaseOutcome(act.result, chase.escapes, chase.enemy, chase.agent, alive);
    if (alive()) await this.wait(300);
  }

  /** O que aconteceu na corrida: bater, ele tropeçar, pular, deslizar. */
  private runnerEvent(ev: RunnerEvent, who: string, enemy: string): void {
    if (ev.type === 'bateu') {
      this.gamepad.rumble(0.7, 0.4, 220);
      this.haptics.vibrate(60);
      this.sound.play('teste.falhou');
      const what: Record<string, string> = { aviao: 'no avião', asa: 'na asa do avião', parede: 'na parede', porta: 'na porta' };
      this.say(`${who} bateu ${what[ev.obstacle.kind] ?? 'no obstáculo'} e perdeu terreno!`, 'alert');
    } else if (ev.type === 'curva-perto') {
      this.say(ev.side === 'esquerda' ? '← Curva à esquerda!' : 'Curva à direita! →', 'info');
      this.sound.play('ui.relogio');
    } else if (ev.type === 'virou') {
      this.sound.play('ui.confirmar');
    } else if (ev.type === 'bateu-curva') {
      this.gamepad.rumble(0.9, 0.5, 300);
      this.haptics.vibrate(90);
      this.sound.play('teste.falhou');
      this.say(ev.wrong ? `${who} virou para o lado errado e bateu!` : `${who} passou da curva e bateu!`, 'alert');
    } else if (ev.type === 'tropecou') {
      this.sound.play('teste.passou');
      this.say(`${enemy} tropeçou (d20 ${ev.roll}, precisava de ${ev.need})!`, 'info');
    } else if ((ev.type === 'pulo' || ev.type === 'deslize') && ev.who === 'agente') {
      this.sound.play('ui.caminho');
    }
  }

  /** Fim da perseguição: agarrou (ele se rende), ou ele foge ou escapa. */
  private async chaseOutcome(
    over: 'agarrou' | 'fugiu' | null,
    escapes: boolean,
    enemyId: string,
    agentId: string,
    alive: () => boolean,
  ): Promise<void> {
    // o motor já aplicou (`chaseResult`): aqui só o que se vê e se ouve
    if (over === 'agarrou') {
      const e = this.enemy(enemyId)!;
      this.board?.setEnemyFacing(enemyId, e.facing);
      this.board?.setEnemyAlert(enemyId, false);
      this.board?.setEnemySurrendered(enemyId, true);
      this.sound.play('ini.rende', { at: e.hex });
      this.gamepad.rumble(0.8, 0.5, 300);
      this.say(`${this.nameOf(agentId)} agarrou ${e.name}! Rendido e abalado: +${CHASE_RULES.shakenBonus} no interrogatório.`, 'alert');
    } else if (escapes) {
      const e = this.enemy(enemyId)!;
      this.say(`${e.name} escapou de ${this.nameOf(agentId)} e fugiu do mapa!`, 'alert');
      this.sound.play('ini.foge', { at: e.hex });
      await this.board?.removeEnemy(enemyId);
    } else this.say(`${this.enemy(enemyId)!.name} escapou de ${this.nameOf(agentId)}.`, 'alert');
    this.refreshVision();
    this.sound.chaseEnd();
    await this.wait(1000);
    if (!alive()) return;
    this.board?.setChaseCamera(null);
    this.chaseHud.set(null);
    await this.wait(500);
  }

  /** Botão **Correr!** (toque, C, □): com os dois correndo, de novo a cada recarga. */
  protected sprint(): void {
    const start = this.sprintStart;
    if (this.chaseSprint()?.state !== 'ready' || !start) return;
    start();
  }

  /**
   * Segura o slow da perseguição (a escolha de alvo e o dado que vem dela): enquanto
   * alguém segurar, a música, a animação, os passos e o zoom ficam desacelerados. Devolve quem
   * solta (uma vez só). O último a soltar volta tudo ao normal depois de `SLOW_GRACE_MS`, se
   * ninguém segurar de novo antes.
   */
  private holdSlow(): () => void {
    if (this.slowResume !== undefined) {
      clearTimeout(this.slowResume);
      this.slowResume = undefined;
    } else if (this.slowHolds === 0) this.applySlow(true);
    this.slowHolds++;
    const gen = this.slowGen;
    let held = true;
    return () => {
      if (!held || gen !== this.slowGen) return;
      held = false;
      if (--this.slowHolds > 0) return;
      this.slowResume = setTimeout(() => {
        this.slowResume = undefined;
        if (this.slowHolds === 0) this.applySlow(false);
      }, SLOW_GRACE_MS);
    };
  }

  /** O slow está valendo (alguém segura, ou acabou de soltar e ainda está na folga). */
  private slowActive(): boolean {
    return this.slowHolds > 0 || this.slowResume !== undefined;
  }

  private applySlow(on: boolean): void {
    this.sound.chaseSlow(on);
    this.board?.setChaseSlowmo(on);
  }

  /** Fim da perseguição (ou recomeço): ninguém segura mais, e tudo volta ao normal na hora. */
  private resetSlow(): void {
    clearTimeout(this.slowResume);
    const was = this.slowActive();
    this.slowResume = undefined;
    this.slowHolds = 0;
    this.slowGen++;
    if (was) this.applySlow(false);
  }

  /**
   * Anda com o inimigo pelo caminho. Os passos de um hexágono coberto a outro (debaixo de
   * um telhado que o jogador não enxerga, ver `HexBoard.isCovered`) acontecem na hora, sem
   * câmera nem animação — o jogador não sabe o que se passa lá dentro. O resto anda
   * normalmente, com a câmera chegando antes do primeiro trecho visível. `onStep` é como o
   * de `moveEnemy`. Devolve se algum trecho apareceu na tela.
   */
  private async walkEnemy(
    enemy: EnemyState,
    path: readonly HexCoord[],
    onStep: (hex: HexCoord) => boolean,
    speed = 1,
  ): Promise<boolean> {
    const board = this.board!;
    const { id, status } = enemy;
    const hiddenStep = (from: HexCoord, to: HexCoord) => board.isCovered(from) && board.isCovered(to);
    // o passo que está na tela (o estado já tem o fim do trecho): o cone de visão segue ele
    let view = { id, status, hex: enemy.hex, facing: enemy.facing };
    const step = (hex: HexCoord): boolean => {
      view = { ...view, hex, facing: facingBetween(view.hex, hex) };
      this.enemyView = view;
      this.refreshVision();
      return onStep(hex);
    };
    try {
      return await this.walkEnemySteps(board, id, path, step, hiddenStep, () => view.hex, speed);
    } finally {
      this.enemyView = null;
      this.refreshVision();
    }
  }

  private async walkEnemySteps(
    board: HexBoard,
    id: string,
    path: readonly HexCoord[],
    onStep: (hex: HexCoord) => boolean,
    hiddenStep: (from: HexCoord, to: HexCoord) => boolean,
    at: () => HexCoord,
    speed: number,
  ): Promise<boolean> {
    let shown = false;
    let i = 0;
    while (i < path.length) {
      const from = at();
      if (hiddenStep(from, path[i])) {
        board.jumpEnemy(id, path[i]);
        this.enemySteps(path[i], speed, true);
        if (!onStep(path[i++])) return shown;
        continue;
      }
      let j = i + 1;
      while (j < path.length && !hiddenStep(path[j - 1], path[j])) j++;
      if (!shown) {
        board.focusHex(from);
        await this.wait(350);
        shown = true;
      }
      let stopped = false;
      await board.moveEnemy(
        id,
        path.slice(i, j),
        (hex) => {
          this.enemySteps(hex, speed);
          stopped = !onStep(hex);
          return !stopped;
        },
        speed,
      );
      if (stopped || hexKey(at()) !== hexKey(path[j - 1])) return shown;
      i = j;
    }
    return shown;
  }

  /** Um `spot` da leva: o inimigo avistou alguém (vira estado e aparece na tela). */
  private showSpot(act: SpotAct): void {
    if (this.dispatch(act)) this.showSpotted(act.enemy, act);
  }

  /** Mostra que o inimigo avistou alguém (o estado já está em alerta): "!", giro, som e aviso. */
  private showSpotted(enemyId: string, { agent: who }: Sighting): void {
    const enemy = this.enemy(enemyId);
    if (!enemy) return;
    // quem foi visto não se abaixa mais na cobertura
    this.board?.setSeenAgents(this.core().spottedAgents);
    // vira para quem viu
    this.board?.setEnemyFacing(enemyId, enemy.facing);
    this.board?.setEnemyAlert(enemyId, true);
    this.refreshVision();
    this.gamepad.rumble(0.7, 0.4, 260);
    this.sound.spotted();
    this.say(`${enemy.name} avistou ${this.nameOf(who)}! Vai correr para a borda.`, 'alert');
  }

  // ---------- seleção e movimento ----------

  private tapHex(hex: HexCoord | null): void {
    if (this.phase() !== 'moving-choice') return;
    if (hex && !this.approaching() && !this.burning()) this.cursor.set(hex);
    // no modo de abordagem só os dois botões decidem: toque no tabuleiro não faz nada
    if (this.approaching()) return;
    if (this.burning()) {
      this.cancelBurn();
      return;
    }
    if (this.grouping()) {
      this.pickRally(hex, true);
      return;
    }
    // porta fechada: como tocar no contorno dela (colado, abre o menu; de longe, marca o caminho)
    const door = hex && this.doors().get(hexKey(hex));
    if (door && !isOpen(door)) {
      this.tapTarget(DOOR_TARGET + hexKey(door.hex));
      return;
    }
    if (this.viewingOther()) this.focusCharacter(this.active().id);
    this.farTarget.set(null);
    if (hex && this.destinations().has(hexKey(hex))) {
      // segundo toque no mesmo hexágono confirma o movimento
      if (sameHex(hex, this.selected())) {
        void this.confirm();
        return;
      }
      this.selected.set(hex);
      this.sound.play('ui.hex');
      this.sound.play('ui.caminho', { delay: 0.06 });
    } else {
      if (hex) this.sound.play('ui.invalido');
      this.selected.set(null);
    }
    this.board?.setSelected(this.selected(), this.selectedPath());
  }

  /** O que se toca direto no tabuleiro para interagir (ver `game/tap-targets.ts`). */
  private tapTargetOf(id: string): TapTarget | null {
    return tapTargetOf(id, this.tapContext());
  }
  private readonly tapContext = computed<TapContext>(() => ({
    map: this.map,
    doors: this.doors(),
    enemies: this.enemies(),
    burned: this.burned(),
    panelNoticed: this.panelNoticed(),
    spots: this.spotTargets(),
  }));

  /** A ação do alvo, colado nele: o menu da porta, o zoom no móvel, a conversa, o avião ou o "Queimar". */
  private actOnTarget(t: TapTarget): void {
    const w = t.what;
    if (w.kind === 'door') this.openDoorMenu(this.doors().get(w.key) ?? null);
    else if (w.kind === 'keys') void this.openProp('keys');
    else if (w.kind === 'spot') void this.openProp(w.item);
    else if (w.kind === 'npc') void this.startInterrogation(w.enemy.id);
    else if (w.kind === 'machine') this.openMachineMenu(w.machine);
    else if (w.target.inspect) this.openPlaneMenu();
    else this.startBurn();
  }

  /**
   * Alvo tocado direto no tabuleiro (o avião, os suprimentos, um NPC rendido). Colado nele, abre
   * a ação (o menu do avião, o "Queimar", a conversa); de longe, escolhe o caminho mais curto até
   * ficar colado — e o segundo toque (no alvo ou no Confirmar) anda até lá e já abre a ação. NPC
   * rendido sem interação só mostra o balão "Nenhuma interação".
   */
  /** Primeiro toque num alvo (o avião, os suprimentos, um NPC rendido): a câmera vai até ele. */
  private centerOnTarget(id: string): void {
    const spot = this.tapTargetList().find((t) => t.id === id);
    if (spot && !(this.map?.burnables ?? []).some((b) => b.id === id)) {
      this.board?.focusArea(spot.hexes);
      return;
    }
    if (id.startsWith(NPC_TARGET)) {
      const e = this.enemies().find((x) => NPC_TARGET + x.id === id);
      if (e) this.board?.focusArea([e.hex]);
      return;
    }
    const t = (this.map?.burnables ?? []).find((b) => b.id === id);
    if (t) this.board?.focusArea(t.hexes);
  }

  private tapTarget(id: string): void {
    if (this.phase() !== 'moving-choice' || this.approaching() || this.grouping()) return;
    if (this.burning()) {
      this.cancelBurn();
      return;
    }
    const from = this.positions().get(this.active().id);
    if (!from) return;
    const target = this.tapTargetOf(id);
    if (!target) {
      // rendido sem nada a dizer (o tabuleiro só manda rendidos): balão sobre ele, sem andar
      if (id.startsWith(NPC_TARGET)) {
        if (this.viewingOther()) this.focusCharacter(this.active().id);
        this.sound.play('ui.invalido');
        this.board?.flashTargetLabel(id, 'Nenhuma interação', { avoid: () => this.hudRects() });
      }
      return;
    }
    if (this.viewingOther()) this.focusCharacter(this.active().id);
    if (target.near(from)) {
      this.aimedTarget.set(null);
      this.farTarget.set(null);
      this.actOnTarget(target);
      return;
    }
    const best = nearestStop(this.destinations(), this.reach(), this.movesLeft() - target.spare, target.near);
    if (!best) {
      this.sound.play('ui.invalido');
      this.selected.set(null);
      this.aimedTarget.set(null);
      this.board?.setSelected(null);
      // sem movimento para chegar: mostra mesmo assim, em cinza, o caminho até ficar colado
      const occupied = new Set([...this.positions().values()].map(hexKey));
      const far = farRoute(from, target.near, occupied, this.area, this.moveBlocked());
      if (far) this.farTarget.set({ id: target.id, from: hexKey(from), ...far });
      else this.say(target.far, 'info');
      return;
    }
    this.farTarget.set(null);
    if (sameHex(best, this.selected())) {
      void this.confirm();
      return;
    }
    this.selected.set(best);
    this.aimedTarget.set({ id: target.id, hex: best });
    this.cursor.set(best);
    // "trava-mira": som e vibração próprios, diferentes do toque comum num hexágono
    this.sound.play('ui.mira');
    this.sound.play('ui.caminho', { delay: 0.2 });
    this.haptics.vibrate(AIM_PATTERN);
    this.board?.setSelected(this.selected(), this.selectedPath());
  }

  /**
   * Alvo tocado de longe demais (o movimento não alcança): o caminho até ele fica marcado em
   * cinza, com o balão "Longe demais para interagir". Vale enquanto o agente não sair do lugar.
   */
  private readonly farTarget = signal<{ id: string; from: string; hex: HexCoord; path: HexCoord[] } | null>(null);
  protected readonly lockedTarget = computed(() => {
    const far = this.farTarget();
    if (!far || this.phase() !== 'moving-choice' || this.selected()) return null;
    if (hexKey(this.positions().get(this.active().id) ?? { col: NaN, row: NaN }) !== far.from) return null;
    return this.tapTargetOf(far.id) ? far : null;
  });

  /** Alvo escolhido por toque e o hexágono colado nele para onde o agente vai andar. */
  private readonly aimedTarget = signal<{ id: string; hex: HexCoord } | null>(null);
  /**
   * Alvo tocado uma vez cujo caminho ainda está marcado (o destino não mudou): some o Confirmar
   * e o tabuleiro mostra que o agente vai andar até lá, com o balão pedindo o segundo toque.
   */
  protected readonly armedTarget = computed<TapTarget | null>(() => {
    const aim = this.aimedTarget();
    if (!aim || !sameHex(aim.hex, this.selected()) || this.phase() !== 'moving-choice') return null;
    // lê aqui o que faz o alvo sumir (queimou, deixou de estar rendido, a porta abriu, a chave saiu)
    this.enemies();
    this.burned();
    this.doors();
    this.hasKey();
    this.spotTargets();
    return this.tapTargetOf(aim.id);
  });

  /** Móveis de esconderijos percebidos e ainda não achados: tocar neles aproxima a câmera (ver `openProp`). */
  private readonly spotTargets = computed<HiddenItem[]>(() => {
    const noticed = this.noticed();
    const found = this.found();
    return (this.map?.hidden ?? []).filter((h) => noticed.has(h.id) && !found.has(h.id));
  });

  /**
   * Tudo o que se toca direto no tabuleiro, com o contorno pulsante (ver `HexBoard.setTargetOutlines`):
   * os queimáveis ainda inteiros, as portas fechadas, o quadro de chaves (percebido, enquanto a
   * chave estiver lá) e os móveis dos esconderijos percebidos e ainda não achados. Os NPCs rendidos vão à parte (`setNpcTargets`).
   */
  protected readonly tapTargetList = computed(() => tapTargetList(this.tapContext()));

  /** Os retratos de quem não está em foco ficam empilhados; abrem ao toque. */
  protected readonly agentsOpen = signal(false);
  protected tapAgent(c: Character): void {
    if (c.id !== this.focused().id && !this.agentsOpen()) {
      this.agentsOpen.set(true);
      return;
    }
    this.agentsOpen.set(false);
    this.pickCharacter(c.id);
  }

  /** Toque numa peça ou num retrato: o mesmo que `focusCharacter`, com o som do cartão. */
  protected pickCharacter(id: string): void {
    if (id !== this.focusedId()) this.sound.play('ui.retrato');
    this.focusCharacter(id);
  }

  protected focusCharacter(id: string): void {
    if (id !== this.active().id) {
      this.cancelApproach();
      this.cancelGrouping();
      this.cancelBurn();
    }
    this.focusedId.set(id);
    this.board?.focus(id);
    this.placeCursor(this.positions().get(id));
    if (id !== this.active().id) {
      this.selected.set(null);
      this.board?.setSelected(null);
    }
  }

  protected async confirm(): Promise<void> {
    const target = this.selected();
    if (!this.board || !target || this.phase() !== 'moving-choice') return;
    if (!pathTo(this.reach(), target).length) return;
    this.sound.play('ui.confirmar');
    const id = this.active().id;
    // andou até um alvo tocado: chegando colado, a ação dele já abre
    const aimed = this.aimedTarget();
    const aim = aimed && sameHex(aimed.hex, target) ? aimed : null;
    this.aimedTarget.set(null);
    this.phase.set('walking');
    this.selected.set(null);
    if (!(await this.act({ type: 'move', to: target }))) return this.backToChoice();
    const goal = aim && this.tapTargetOf(aim.id);
    const here = this.positions().get(id);
    if (goal && here && this.phase() === 'moving-choice' && goal.near(here)) this.actOnTarget(goal);
  }

  /** O gesto não valeu (recusado, ou a partida recomeçou): volta a escolher, se ainda for a vez. */
  private backToChoice(): void {
    if (['walking', 'ending', 'checking'].includes(this.phase())) this.beginChoosing();
  }

  /**
   * A caminhada de uma leva (`move`, `rally`, a ida até a porta do avião): todos andam juntos, o
   * `spot` de quem foi avistado aparece no passo em que aconteceu e, no fim, a percepção de quem
   * passou pelos cômodos (`notice`). Devolve `false` se a partida recomeçou no meio.
   */
  private async playWalk(b: Batch, epoch: number): Promise<boolean> {
    const walk = b.actions.find((a): a is MoveAct | RallyAct => a.type === 'move' || a.type === 'rally');
    const spots = b.actions.filter((a): a is SpotAct => a.type === 'spot');
    if (walk && this.board) {
      const leader = walk.type === 'rally' ? walk.leader : activeAgent(b.before);
      const paths = new Map(Object.entries(walk.paths).map(([who, p]) => [who, [...p]]));
      const line = walk.type === 'move' ? walk.line : undefined;
      if (!(await this.walkUnits(leader, paths, walk, spots, line))) return false;
      if (walk.type === 'move' && walk.left?.length) this.sayLeft(walk.left, 'ficou para trás');
      if (walk.type === 'rally') {
        this.sound.play('eq.agrupar');
        this.say(
          `${rallyFree(b.before) ? 'Comando do Capitão: agrupou sem gastar movimento! ' : 'Equipe agrupada! '}` +
            `Juntos: +${this.groupMove()} de movimento e +${this.groupInt()} de intimidação` +
            (this.led() ? ' (com a Liderança)' : ''),
          'info',
        );
      }
    } else spots.forEach((a) => this.showSpot(a));
    return this.playNotices(b.actions.filter((a): a is NoticeAct => a.type === 'notice'));
  }

  /**
   * Anda com um ou mais agentes ao mesmo tempo. Quem foi avistado no caminho (`spots`, já
   * decididos) aparece no passo em que o agente chega ao hexágono do avistamento; quando todos
   * chegam, a ação (`commit`) vira estado.
   */
  private async walkUnits(
    leaderId: string,
    paths: ReadonlyMap<string, HexCoord[]>,
    commit: GameAction,
    spots: readonly SpotAct[] = [],
    line?: readonly string[],
  ): Promise<boolean> {
    const epoch = this.epoch;
    this.phase.set('walking');
    this.selected.set(null);
    const pending = [...spots];
    const flush = (due: (s: SpotAct) => boolean) => {
      for (const s of [...pending]) {
        if (!due(s)) continue;
        pending.splice(pending.indexOf(s), 1);
        this.showSpot(s);
      }
    };
    // o grupo soa como um passo mais cheio, não como três: só o líder pisa
    const together = [...paths.values()].filter((p) => p.length).length > 1;
    await this.board!.moveUnits(leaderId, paths, (who, hex) => {
      if (this.epoch !== epoch) return;
      if (who === leaderId) this.agentSteps(hex, together);
      // quem entra no cone de visão é avistado na hora, mesmo só de passagem
      flush((s) => !paths.get(s.agent)?.length || (s.agent === who && sameHex(s.at, hex)));
    }, { line });
    if (this.destroyed || this.epoch !== epoch) return false;
    flush(() => true);
    return this.dispatch(commit);
  }

  /**
   * Depois de andar: segue escolhendo. Mesmo sem movimento a vez não passa sozinha: aparece o
   * botão "Encerrar turno" e o jogador decide (ainda pode abordar, queimar, inspecionar...).
   */
  private afterMove(): void {
    this.beginChoosing();
  }

  // ---------- agrupar ----------

  /** Primeiro passo: mostra os pontos de encontro possíveis. */
  protected startGrouping(): void {
    if (this.phase() !== 'moving-choice' || !this.canGroup()) return;
    this.focusCharacter(this.active().id);
    this.closeBurn();
    this.selected.set(null);
    this.rallyHex.set(null);
    this.grouping.set(true);
    this.board?.setSelected(null);
    this.board?.setReachable(this.rallyPlans().keys());
    // já deixa destacado o ponto sugerido: é só confirmar (ou tocar em outro)
    const suggested = suggestedRally(this.rallyPlans(), this.active().id);
    if (suggested) {
      this.pickRally(suggested.point, false);
      this.cursor.set({ ...suggested.point });
      this.board?.keepInView(suggested.point);
    }
    this.say('Ponto de encontro sugerido: confirme ou escolha outro', 'info');
  }

  /** Destaca um ponto de encontro (o caminho do líder brilha); tocar de novo confirma. */
  private pickRally(hex: HexCoord | null, tapToConfirm: boolean): void {
    const plan = hex ? this.rallyPlans().get(hexKey(hex)) : undefined;
    if (plan && tapToConfirm && sameHex(hex, this.rallyHex())) {
      void this.confirmGrouping();
      return;
    }
    this.rallyHex.set(plan ? plan.point : null);
    this.board?.setSelected(this.rallyHex(), plan?.paths.get(this.active().id) ?? []);
  }

  protected cancelGrouping(): void {
    if (!this.grouping()) return;
    this.closeGrouping();
    if (this.phase() === 'moving-choice') this.refreshBoard();
  }

  private closeGrouping(): void {
    if (!this.grouping()) return;
    this.grouping.set(false);
    this.rallyHex.set(null);
    this.board?.setSelected(null);
  }

  /** Todos andam até o ponto de encontro e passam a andar juntos. */
  protected async confirmGrouping(): Promise<void> {
    const plan = this.rallyPlan();
    if (!this.board || !plan || !this.grouping() || this.phase() !== 'moving-choice') return;
    this.closeGrouping();
    // o motor junta a equipe, põe quem chamou na frente da fila e decide se o Comando paga
    this.phase.set('walking');
    if (!(await this.act({ type: 'rally', at: plan.point }))) this.backToChoice();
  }

  /** Desfaz o grupo: cada um volta a andar por conta própria. */
  protected ungroup(): void {
    if (this.phase() !== 'moving-choice' || !this.group().size) return;
    void this.act({ type: 'ungroup' });
  }

  /** Avisa quem saiu do grupo (o motor já tirou; com menos de dois, o grupo acaba). */
  private sayLeft(ids: readonly string[], why: string): void {
    const names = ids.map((id) => CHARACTERS.find((c) => c.id === id)?.name ?? id);
    this.say(`${names.join(' e ')} ${why}`, 'info');
  }

  // ---------- zoom nos móveis: percepção e a peça destacável ----------

  /**
   * Percepção passiva (os `notice` da leva): quem acabou de andar pelo cômodo de um móvel com
   * algo escondido (o armário do caseiro, o fundo do hangar com o quadro de chaves) e ainda não
   * tinha rolado ali rola 1d20 (já sorteado). Passando, repara no móvel: ele ganha o contorno
   * pulsante e passa a abrir o zoom. Devolve `false` se a partida foi recomeçada no meio.
   */
  private async playNotices(notices: readonly NoticeAct[]): Promise<boolean> {
    for (const act of notices) {
      // a ficha cai no d20 sorteado e a percepção vale quando ele aparece
      this.phase.set('checking');
      const spot = this.perceivable().find((p) => p.id === act.spot);
      const pass = await this.rollCheck('notice', act.agent, SEARCH_RULES.notice, act.roll);
      if (pass === null) return false;
      this.dispatch(act);
      if (!pass) continue;
      this.sound.play('eq.percebeu');
      if (!spot) continue;
      this.board?.keepInView(spot.spot);
      this.say(`${this.nameOf(act.agent)} reparou ${spot.what}!`, 'info');
    }
    return true;
  }

  /** Móveis que a percepção revela: os esconderijos ainda não achados e o quadro de chaves (com a chave lá). */
  private perceivable(): { id: string; room: HexRect; spot: HexCoord; what: string }[] {
    const list = (this.map?.hidden ?? [])
      .filter((h) => !this.found().has(h.id))
      .map((h) => ({ id: h.id, room: h.room, spot: h.spot, what: `em algo ${h.at}` }));
    const panel = this.map?.keyPanel;
    if (panel && !this.hasKey()) list.push({ id: KEY_PANEL_ID, room: panel.room, spot: panel.spot, what: 'no quadro de chaves do fundo do hangar' });
    return list;
  }

  /**
   * Toque no quadro de chaves (`keys`) ou no móvel de um esconderijo, já percebido: a câmera
   * fica de frente para ele (`HexBoard.propCloseUp`), a HUD some e a peça (a chave do avião, a
   * arma) aparece destacada; tocar nela pega (`tapProp`). Não gasta movimento.
   */
  protected openProp(target: 'keys' | HiddenItem): void {
    if (this.phase() !== 'moving-choice' || this.prop() || !this.board) return;
    const id = this.active().id;
    const from = this.positions().get(id);
    if (!from) return;
    const keys = target === 'keys';
    const spot = keys
      ? this.nearPanel()?.spot
      : this.noticed().has(target.id) && canReach(from, target.spot) && !this.found().has(target.id) ? target.spot : null;
    if (!spot) return;
    this.closeApproach();
    this.closeGrouping();
    this.closeBurn();
    this.focusCharacter(id);
    this.selected.set(null);
    this.board.setSelected(null);
    this.board.setReachable([]);
    this.board.setInputEnabled(false);
    if (!this.board.propCloseUp(id, spot, this.propInsets())) {
      this.board.setInputEnabled(true);
      this.refreshBoard();
      return;
    }
    this.sound.play('ui.confirmar');
    this.board.setPropHighlight(spot, true);
    this.prop.set({
      kind: keys ? 'keys' : 'cache',
      hidden: keys ? undefined : target,
      spot,
      title: keys ? 'Quadro de chaves' : target.title,
      item: keys ? 'a chave do avião' : `a ${target.name}`,
      glimpse: keys ? 'A chave de etiqueta vermelha é a do avião.' : target.glimpse,
      who: this.nameOf(id),
      taken: false,
      note: null,
    });
  }

  private patchProp(patch: Partial<PropView>): void {
    this.prop.update((v) => v && { ...v, ...patch });
  }

  /**
   * O que a papelada cobre no zoom (o bilhete e os botões, no canto de baixo à direita): em
   * paisagem, a faixa da direita; em retrato, a de baixo. As faixas pretas também contam.
   */
  private propInsets(): { bottom: number; right: number } {
    const el = this.canvasRef().nativeElement;
    const w = Math.max(el.clientWidth || innerWidth, 1);
    const h = Math.max(el.clientHeight || innerHeight, 1);
    return w > h * 1.1 ? { bottom: 40 / h, right: Math.min(0.4, 270 / w) } : { bottom: Math.min(0.4, 210 / h), right: 0 };
  }

  /** Toque no zoom: na peça, pega; no resto do móvel, diz o que tem ali. */
  private tapProp(part: 'item' | 'other'): void {
    const v = this.prop();
    if (!v || v.taken || this.phase() !== 'moving-choice') return;
    if (part === 'item') {
      this.takeProp();
      return;
    }
    this.sound.play('ui.hex');
    this.patchProp({ note: v.kind === 'keys' ? 'Só chaves de cadeado, de gaveta e um cadeado velho.' : (v.hidden?.clutter ?? 'Nada de mais.') });
  }

  /**
   * Pega a peça (toque nela, ou ✕ / **Pegar** pelo teclado): a chave vai com a equipe (as
   * perguntas sobre ela somem); a arma é apreendida. A peça sobe e some do móvel.
   */
  protected takeProp(): void {
    const v = this.prop();
    if (!v || v.taken || this.phase() !== 'moving-choice') return;
    const item = v.kind === 'keys' ? KEY_PANEL_ID : v.hidden?.id;
    if (!item) return;
    this.patchProp({ taken: true });
    void this.act({ type: 'take', item }).then((ok) => {
      if (!ok || this.prop()?.spot !== v.spot) return this.patchProp({ taken: false });
      this.board?.takePropItem(v.spot);
      this.haptics.vibrate(SETTLE_PATTERN);
      this.gamepad.rumble(0.8, 0.5, 220);
      if (v.kind === 'keys') {
        this.sound.play('eq.chave');
        this.closeSpeech();
        this.patchProp({ note: 'Chave do avião com a equipe.' });
      } else {
        this.sound.play('eq.vasculhar');
        this.patchProp({ note: v.hidden!.seized });
      }
    });
  }

  /**
   * Alguém pegou uma peça (`take`). Quem pegou já viu no zoom ou na cabine; quem assiste vê a
   * peça sumir do móvel e o aviso.
   */
  private playTake(act: Extract<GameAction, { type: 'take' }>, mine: boolean): void {
    if (!this.dispatch(act) || mine) return;
    const who = this.nameOf(act.agent);
    const hidden = this.map?.hidden?.find((h) => h.id === act.item);
    const panel = this.map?.keyPanel;
    if (act.item === KEY_PANEL_ID && panel) {
      this.board?.hidePropItem(panel.spot);
      this.say(`${who} pegou a chave do avião`, 'info');
    } else if (hidden) {
      this.board?.hidePropItem(hidden.spot);
      this.say(`${who} achou a ${hidden.name} ${hidden.at}. ${hidden.seized}`, 'alert');
    } else {
      const piece = CABIN_ITEMS.find((i) => i.id === act.item);
      if (piece) this.say(`${who} pegou ${piece.name} no avião`, 'info');
    }
  }

  /**
   * **Fechar**: a câmera volta e a vez segue. Quem viu a chave e não pegou lembra disso (ver
   * `witness`).
   */
  protected closeProp(): void {
    const v = this.prop();
    if (!v || this.phase() !== 'moving-choice') return;
    if (v.kind === 'keys' && !v.taken) void this.act({ type: 'leaveKey' });
    this.dropProp();
    if (v.taken && v.kind === 'keys') this.say(`${v.who} pegou a chave do avião`, 'info');
    else if (v.taken && v.hidden) this.say(`${v.who} achou a ${v.hidden.name} ${v.hidden.at}. ${v.hidden.seized}`, 'alert');
    else if (v.kind === 'keys') this.say(`${v.who} deixou a chave no quadro`, 'info');
    this.afterMove();
  }

  /** Some com o zoom (recomeço, saída ou fim do **Fechar**) sem seguir a vez. */
  private dropProp(): void {
    const v = this.prop();
    this.prop.set(null);
    if (v) this.board?.setPropHighlight(v.spot, false);
    this.board?.endCloseUp();
    this.board?.setInputEnabled(true);
  }

  /**
   * Rola 1d20 na ficha da lateral (um `app-d20` que cai, para e brilha verde ou vermelho).
   * O resultado fica na tela até o jogador tocar em **Continuar** (ou ✕); só então o jogo
   * segue. Devolve se passou (mais que `target`), ou `null` se a partida foi recomeçada.
   */
  private async rollCheck(
    kind: 'notice' | 'find',
    who: string,
    target: number,
    /** O d20 já sorteado (pelo motor); sem ele, o dado sorteia. */
    value?: number,
  ): Promise<boolean | null> {
    const r = await this.rollD20(
      {
        value,
        kicker: kind === 'notice' ? 'Percepção' : 'Inspecionar',
        who: this.nameOf(who),
        need: `precisa de mais que ${target}`,
        passText: kind === 'notice' ? 'Percebeu algo!' : 'Achou!',
        failText: kind === 'notice' ? 'Não percebeu' : 'Nada ainda',
      },
      (roll) => beats(roll, target),
      // a ficha de quem assiste some sozinha: só quem fez o gesto confirma
      (this.flow?.batchMine ?? true) ? undefined : 1600,
    );
    return r && r.pass;
  }

  /**
   * Um d20 na ficha da lateral. `passes` decide pelo valor tirado. Sem `autoMs`, o resultado
   * fica até o **Continuar**; com ele, a ficha some sozinha depois desse tempo (a perseguição
   * não para a cada dado). `null` se a partida foi recomeçada.
   */
  private async rollD20(
    view: CheckAsk,
    passes: (roll: number) => boolean,
    autoMs?: number,
  ): Promise<{ roll: number; pass: boolean } | null> {
    // só a escolha de alvo desacelera: o dado da equipe que vem logo depois dela (a iniciativa)
    // emenda no mesmo slow
    const release = view.side !== 'enemy' && this.slowActive() ? this.holdSlow() : undefined;
    try {
      return await this.rollD20Sheet(view, passes, autoMs);
    } finally {
      release?.();
    }
  }

  private async rollD20Sheet(
    { side = 'team', ...view }: CheckAsk,
    passes: (roll: number) => boolean,
    autoMs?: number,
  ): Promise<{ roll: number; pass: boolean } | null> {
    const epoch = this.epoch;
    const id = ++this.checkSeq;
    const rolled = new Promise<number>((done) => this.checkRolled.set(id, done));
    this.addCheck({ id, ...view, side, result: null, pass: null });
    if (!reducedMotion()) this.haptics.vibrate(ROLL_PATTERN);
    this.sound.play('dado.d20', { delay: 0.2 });
    const result = await rolled;
    if (this.destroyed || this.epoch !== epoch) return null;
    const pass = passes(result);
    this.checkSound(result, pass);
    this.patchCheck(id, { result, pass });
    this.haptics.vibrate(SETTLE_PATTERN);
    this.gamepad.rumble(0.3, 0.2, 120);
    if (autoMs !== undefined) {
      await this.wait(autoMs);
      if (this.destroyed || this.epoch !== epoch) return null;
      this.dropCheck(id);
      return { roll: result, pass };
    }
    // um instante para o carimbo aparecer antes do botão (evita fechar sem querer)
    await this.wait(450);
    if (this.destroyed || this.epoch !== epoch) return null;
    const closed = new Promise<void>((done) => this.checkDone.set(id, done));
    this.patchCheck(id, { waiting: true });
    await closed;
    if (this.destroyed || this.epoch !== epoch) return null;
    return { roll: result, pass };
  }

  // ---------- portas: menu e ações ----------

  /**
   * Quanto as fichas da direita (porta, avião) tampam da tela, medido pela própria ficha
   * (`ActionSheet.space`). A câmera se afasta metade disso; o aviso usa como `--door-w`.
   */
  protected readonly sheetSpace = signal(0);

  protected onSheetSpace(px: number): void {
    this.sheetSpace.set(px);
    this.board?.setDoorFocusOffset(px / 2);
  }

  /** Abre o menu da porta: a câmera gira e aproxima, a HUD some e as fichas entram na direita. */
  protected openDoorMenu(door: Door | null = this.nearDoor()): void {
    if (!door || this.phase() !== 'moving-choice' || !this.board) return;
    this.closeApproach();
    this.closeGrouping();
    this.closeBurn();
    this.focusCharacter(this.active().id);
    this.selected.set(null);
    this.board.setSelected(null);
    this.board.setReachable([]);
    this.phase.set('door');
    this.doorKey.set(hexKey(door.hex));
    this.board.focusDoor(door.hex, this.active().id, this.sheetSpace() / 2);
  }

  /** Fecha o menu da porta e volta ao movimento (ou passa a vez, sem movimento). */
  /** Uma ficha do menu da porta foi tocada (ou apertada no controle). */
  protected doorSheetPick(id: string): void {
    const option = this.doorOptions().find((o) => o.action === id);
    if (option) void this.doorAction(option.action);
  }

  protected closeDoorMenu(): void {
    if (this.phase() !== 'door' || this.doorBusy()) return;
    this.doorKey.set(null);
    this.notice.set(null);
    this.board?.releaseDoorFocus();
    this.afterMove();
  }

  /**
   * Faz a ação na porta com animação: **arrombar** é um chute (o d20 gira na ficha e para
   * quando o pé bate); **destrancar** agacha, rola enquanto mexe na fechadura e levanta, dê
   * certo ou não; **abrir** empurra a folha. Uma porta sem tranca arrombada faz o inimigo
   * mais perto comentar.
   */
  protected async doorAction(action: DoorAction): Promise<void> {
    const door = this.openDoor();
    if (!door || !this.board || this.phase() !== 'door' || this.doorBusy()) return;
    const need = doorNeed(action, door, action === 'pick' ? this.pickBonus() : 0);
    if (action === 'pick' && (need === null || this.movesLeft() < DOOR_RULES.pickCost)) return;
    if (action === 'abrir' && isOpen(door)) return;
    const epoch = this.epoch;
    // o d20 e o resultado vêm na leva; a cena anima (`playDoor`) e as fichas ficam travadas
    this.doorBusy.set(true);
    await this.act({ type: 'door', door: hexKey(door.hex), action });
    if (!this.destroyed && this.epoch === epoch) this.doorBusy.set(false);
  }

  /**
   * A ação na porta com animação: **arrombar** é um chute (o d20 gira na ficha e para quando o pé
   * bate); **destrancar** agacha, rola enquanto mexe na fechadura e levanta, dê certo ou não;
   * **abrir** empurra a folha. Uma porta sem tranca arrombada faz o inimigo mais perto comentar.
   * Tudo já veio decidido na leva (`door`, `breakIn`, `spot`); cada ação vira estado na hora em
   * que aparece.
   */
  private async playDoor(b: Batch, mine: boolean, epoch: number): Promise<void> {
    const act = b.actions.find((a): a is DoorAct => a.type === 'door');
    const breakInAct = b.actions.find((a): a is BreakInAct => a.type === 'breakIn');
    const spots = b.actions.filter((a): a is SpotAct => a.type === 'spot');
    const board = this.board;
    const door = act && b.before.doors[act.door];
    if (!act || !door || !board) return;
    const stale = () => this.destroyed || this.epoch !== epoch;
    const id = act.agent;
    const action = act.action;
    const gazua = action === 'pick' ? pickBonusOf(b.before, id) : 0;
    const need = doorNeed(action, door, gazua);
    const out = doorOutcome(b.before, act);
    const roll = act.roll;
    const showSpots = () => spots.splice(0).forEach((a) => this.showSpot(a));
    let committed = false;
    const commit = () => {
      if (committed || stale()) return;
      committed = true;
      this.dispatch(act);
    };
    // quem assiste: a câmera vai até a porta
    if (!mine) board.focusHex(door.hex);
    const settle = (mode: 'swing' | 'slam') => {
      commit();
      board.setDoors(this.doors());
      board.pushDoor(door.hex, id, mode);
      this.refreshVision();
      // no arrombamento, quem está do lado de lá só reage depois do susto (ver `breakIn`)
      if (mode !== 'slam') showSpots();
    };
    try {
      if (action === 'abrir') {
        await board.stepToDoor(id, door.hex, 0.75);
        if (stale()) return;
        if (out.opened) {
          settle('swing');
          this.sound.play('porta.abrir');
          this.say('Porta aberta', 'info');
        } else {
          this.sound.play('porta.trancada');
          board.pushDoor(door.hex, id, 'rattle');
          await this.wait(260);
          board.pushDoor(door.hex, id, 'rattle');
          this.say(door.state === 'trancada' ? 'Trancada. Tente destrancar ou arrombar' : 'Bloqueada: não abre', 'alert');
        }
        await this.wait(450);
      } else if (action === 'pick') {
        await board.stepToDoor(id, door.hex, 0.55);
        if (stale()) return;
        board.crouchAtDoor(id, true);
        await this.wait(450);
        if (out.rolled) {
          const reveal = this.startDoorCheck('Destrancar', this.nameOf(id), this.needText(need!, gazua), 'Destrancou!', 'Não deu', roll, 1300);
          this.sound.play('porta.gazua');
          await this.wait(1300); // mexendo na fechadura
          if (stale()) return;
          reveal(roll, out.pass);
          if (out.opened) {
            this.sound.play('porta.destrancou');
            await this.wait(250);
            settle('swing');
          } else board.pushDoor(door.hex, id, 'rattle');
        } else {
          this.sound.play('porta.destrancou');
          await this.wait(300);
          settle('swing');
          this.say('Sem tranca: abriu sozinha', 'info');
        }
        await this.wait(500);
        // deu certo ou não, levanta
        board.crouchAtDoor(id, false);
        await this.wait(450);
      } else {
        await board.stepToDoor(id, door.hex, board.kickReach(id));
        if (stale()) return;
        // a câmera fecha na porta; o agente recolhe o joelho, a cena entra em slow e o d20 rola
        // com a perna no ar; quando o dado para, o slow acaba e o pé bate na porta
        board.zoomOnDoor(door.hex);
        let reveal: ((result: number, pass: boolean) => void) | null = null;
        const ROLL_MS = 1100;
        await board.kick(id, {
          through: out.pass,
          onSlow: out.rolled
            ? async () => {
                reveal = this.startDoorCheck('Arrombar', this.nameOf(id), this.needText(need!), 'Arrombou!', door.state === 'bloqueada' ? 'Não cedeu' : 'Aguentou', roll, ROLL_MS);
                await this.wait(ROLL_MS);
              }
            : undefined,
          onImpact: () => {
            if (stale()) return;
            reveal?.(roll, out.pass);
            this.sound.play(out.pass ? 'porta.chute-ok' : 'porta.chute-falha');
            if (out.pass) settle('slam');
            else {
              // a porta aguenta, mas cede um pouco: o próximo chute precisa de menos
              commit();
              board.setDoors(this.doors());
              board.pushDoor(door.hex, id, 'rattle');
            }
            if (out.damage) board.floatDoorDamage(door.hex, `−${out.damage}`);
            this.gamepad.rumble(out.pass ? 1 : 0.6, 0.5, 220);
            this.haptics.vibrate(SETTLE_PATTERN);
          },
        });
        if (stale()) return;
        if (out.reaction) this.reactToBreakIn(door.hex, id);
        if (out.opened && breakInAct) {
          await this.wait(250);
          if (!(await this.breakIn(door.hex, breakInAct, mine, stale))) return;
          showSpots();
        } else if (!out.pass && out.damage && door.state !== 'bloqueada') {
          const next = doorNeed('arrombar', this.doors().get(hexKey(door.hex)) ?? door);
          if (next) this.say(`A porta cedeu um pouco: o próximo chute precisa de ${next}+`, 'info');
        }
        await this.wait(400);
        board.resetCineAim();
      }
      if (stale()) return;
      await board.stepBack(id);
    } finally {
      // o que não mudou a porta (trancada que não abriu, fechadura que não cedeu) também conta:
      // o movimento do destrancar é gasto do mesmo jeito
      commit();
      if (!stale()) showSpots();
    }
  }

  /**
   * Põe a ficha do d20 da porta na tela: o dado 3D cai já em `value` (o resultado sorteado) e
   * leva `duration` ms para parar, a mesma hora em que a ação resolve (no chute, o impacto).
   * A função devolvida pinta o dado de verde ou vermelho e carimba; com `hold`, a ficha fica na
   * tela até `confirmDoorCheck` (senão, some sozinha uns segundos depois).
   */
  private startDoorCheck(
    kicker: string,
    who: string,
    need: string,
    passText: string,
    failText: string,
    value: number,
    duration: number,
    side: CheckSide = 'team',
    hold = false,
  ): (result: number, pass: boolean) => void {
    clearTimeout(this.doorCheckTimer);
    if (this.doorCheckId !== undefined) this.dropCheck(this.doorCheckId);
    const id = (this.doorCheckId = ++this.checkSeq);
    this.addCheck({ id, kicker, who, need, passText, failText, value, duration, side, result: null, pass: null });
    if (!reducedMotion()) this.haptics.vibrate(ROLL_PATTERN);
    this.sound.play('dado.d20', { delay: 0.1 });
    return (result, pass) => {
      this.patchCheck(id, { result, pass });
      this.checkSound(result, pass);
      this.haptics.vibrate(SETTLE_PATTERN);
      // `hold`: a ficha fica até o botão (ver `confirmDoorCheck`)
      if (hold) return;
      this.doorCheckTimer = setTimeout(() => {
        if (this.doorCheckId === id) this.doorCheckId = undefined;
        this.dropCheck(id);
      }, 3200);
    };
  }

  /** "precisa de 6 ou mais (Gazua +6)": com a perícia, o valor já vem descontado. */
  private needText(need: number, skill = 0): string {
    if (need === Infinity) return 'nunca passa';
    return `precisa de ${need} ou mais${skill ? ` (${SKILLS.gazua.name} +${skill})` : ''}`;
  }

  /**
   * Depois de arrombar: a equipe ganha intimidação por alguns turnos, e cada inimigo do
   * cômodo arrombado rola o seu d20 (ver `BREAK_IN_RULES`): perto da porta, só não se rende
   * quem resiste; mais longe, só corre quem tem atitude. Na ficha, o verde é sempre o que é
   * bom para a equipe (rendeu, ficou parado). Devolve `false` se a partida foi recomeçada.
   */
  private async breakIn(doorHex: HexCoord, act: BreakInAct, mine: boolean, stale: () => boolean): Promise<boolean> {
    const board = this.board;
    if (!board) return true;
    // o motor achou o cômodo do outro lado, rolou o d20 de cada um e decidiu tudo (e o bônus da
    // equipe); a cena abaixo só mostra, um por um
    const before = this.core();
    const rolls = act.reactions.flatMap((r) => {
      const enemy = findEnemy(before, r.enemy);
      return enemy ? [{ enemy, test: r.test ?? 'resist', need: r.need ?? 0, roll: r.roll ?? 1, outcome: r.outcome }] : [];
    });
    this.dispatch(act);
    // o estouro da porta: todo mundo do cômodo dá um passo para trás, de frente para ela
    for (const r of rolls) void board.enemyFlinch(r.enemy.id, doorHex);
    if (rolls.length) await this.wait(380);
    if (stale()) return false;
    // a cena de cada um: a HUD e as fichas da porta saem (só ficam a ficha do d20 e os avisos),
    // a câmera fecha nele com o cenário da frente escondido, e o jogo espera o Confirmar
    if (rolls.length) {
      this.breakInCine.set(true);
      board.setDoorFocusOffset(0);
    }
    try {
      for (const r of rolls) {
        const e = r.enemy;
        const resist = r.test === 'resist';
        // a câmera fecha nele, que olha de um lado para o outro; a rolagem vem em slow
        board.focusBreakIn(e.id);
        board.enemyLookAround(e.id, true);
        await this.wait(BREAK_IN_SCENE.lookMs);
        if (stale()) return false;
        board.setSceneSlowmo(true);
        const reveal = this.startDoorCheck(
          resist ? 'Resistir à rendição' : 'Atitude para correr',
          e.name,
          resist ? `resiste com ${r.need} ou mais` : `corre com mais que ${r.need}`,
          resist ? 'Rendido!' : 'Ficou parado',
          resist ? 'Resistiu: vai correr' : 'Vai correr',
          r.roll,
          BREAK_IN_SCENE.rollMs,
          'enemy',
          true,
        );
        await this.wait(BREAK_IN_SCENE.rollMs);
        board.setSceneSlowmo(false);
        if (stale()) return false;
        reveal(r.roll, r.outcome !== 'flee');
        board.enemyLookAround(e.id, false);
        const facing = facingBetween(e.hex, doorHex);
        if (r.outcome === 'surrender') {
          // falhou: rende na hora
          board.setEnemyFacing(e.id, facing);
          if (!rolls.slice(0, rolls.indexOf(r)).some((o) => o.outcome === 'surrender')) this.sound.play('ini.rende', { at: e.hex });
          board.setEnemySurrendered(e.id, true);
        } else if (r.outcome === 'flee') {
          // passou: vira de costas e fica pronto para correr (sai na vez dele)
          board.setEnemyAlert(e.id, true);
          board.enemyBolt(e.id, doorHex);
        } else {
          board.setEnemyFacing(e.id, facing);
        }
        board.startleEnemy(e.id);
        this.refreshVision();
        this.say(breakInVerdict(r), r.outcome === 'surrender' ? 'info' : 'alert');
        await this.wait(BREAK_IN_SCENE.reactMs);
        if (stale()) return false;
        // o carimbo e o aviso ficam até o jogador confirmar (quem assiste segue sozinho)
        if (!(await this.confirmDoorCheck(mine))) return false;
      }
    } finally {
      if (rolls.length && !stale()) {
        board.focusBreakIn(null);
        // as fichas voltam e se medem de novo (`onSheetSpace`): a câmera volta a abrir espaço
        this.notice.set(null);
        this.breakInCine.set(false);
      }
    }
    board.resetCineAim();
    const said = (o: BreakInRoll['outcome']) => rolls.filter((r) => r.outcome === o).map((r) => r.enemy);
    const parts = [
      said('surrender').length && `${namesOf(said('surrender'))} se ${said('surrender').length === 1 ? 'rendeu' : 'renderam'}`,
      said('flee').length && `${namesOf(said('flee'))} vai correr`,
      said('stay').length && `${namesOf(said('stay'))} ficou parado`,
    ].filter(Boolean);
    this.say(
      `Porta arrombada! Equipe +${BREAK_IN_RULES.intimidation} de intimidação por ${BREAK_IN_RULES.rounds} turnos.` +
        (parts.length ? ` ${parts.join('; ')}.` : ''),
      'alert',
    );
    return true;
  }

  /**
   * Espera o **Confirmar** na ficha do d20 da porta (a de `startDoorCheck` com `hold`) e tira a
   * ficha da tela. Devolve `false` se a partida foi recomeçada no meio.
   */
  private async confirmDoorCheck(mine = true): Promise<boolean> {
    const id = this.doorCheckId;
    if (id === undefined || !this.checks().some((c) => c.id === id)) return true;
    const epoch = this.epoch;
    if (!mine) {
      await this.wait(1600);
      if (this.doorCheckId === id) this.doorCheckId = undefined;
      this.dropCheck(id);
      return !this.destroyed && this.epoch === epoch;
    }
    // um instante para o carimbo aparecer antes do botão (evita fechar sem querer)
    await this.wait(450);
    if (this.destroyed || this.epoch !== epoch) return false;
    const closed = new Promise<void>((done) => this.checkDone.set(id, done));
    this.patchCheck(id, { waiting: true, confirmText: BREAK_IN_SCENE.confirm });
    await closed;
    if (this.doorCheckId === id) this.doorCheckId = undefined;
    return !this.destroyed && this.epoch === epoch;
  }

  /** Arrombou uma porta sem tranca: o inimigo mais perto (que esteja vendo) comenta. */
  private reactToBreakIn(doorHex: HexCoord, agentId: string): void {
    const witness = this.onBoardEnemies()
      .filter((e) => hexDistance(e.hex, doorHex) <= DOOR_RULES.witnessRange)
      .sort((a, b) => hexDistance(a.hex, doorHex) - hexDistance(b.hex, doorHex))
      .find((e) => this.board?.enemyHeadOnScreen(e.id));
    if (!witness) return;
    this.board?.enemyLookAt(witness.id, agentId);
    this.board?.speak(witness.id, DOOR_REACTIONS[Math.floor(Math.random() * DOOR_REACTIONS.length)]);
  }

  /** Fecha uma ficha do d20 (**Continuar** ou ✕; sem `id`, a primeira que espera) e o jogo segue. */
  protected closeCheck(id = this.waitingCheck()?.id): void {
    if (id === undefined || !this.checks().find((c) => c.id === id)?.waiting) return;
    const done = this.checkDone.get(id);
    this.dropCheck(id);
    done?.();
  }

  /** A primeira ficha que espera o **Continuar** (a do controle e do teclado). */
  private waitingCheck(): CheckView | undefined {
    return this.checks().find((c) => c.waiting);
  }

  /** O d20 de uma ficha parou. */
  protected checkDieRolled(id: number, value: number): void {
    const done = this.checkRolled.get(id);
    this.checkRolled.delete(id);
    done?.(value);
  }

  /** Põe uma ficha na tela, ao lado das que já estão (as do garimpeiro sempre à direita). */
  private addCheck(view: CheckView): void {
    this.checks.update((cs) => {
      const team = [...cs.filter((c) => c.side === 'team'), ...(view.side === 'team' ? [view] : [])];
      const enemy = [...cs.filter((c) => c.side === 'enemy'), ...(view.side === 'enemy' ? [view] : [])];
      return [...team, ...enemy];
    });
  }

  private patchCheck(id: number, patch: Partial<CheckView>): void {
    this.checks.update((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  private dropCheck(id: number): void {
    this.checkRolled.delete(id);
    this.checkDone.delete(id);
    this.checks.update((cs) => cs.filter((c) => c.id !== id));
  }

  private clearChecks(): void {
    this.checkRolled.clear();
    this.checkDone.clear();
    this.doorCheckId = undefined;
    this.checks.set([]);
  }

  private nameOf(id: string): string {
    return CHARACTERS.find((c) => c.id === id)?.name ?? id;
  }

  // ---------- interrogatório ----------

  /**
   * Quanto da tela a papelada do interrogatório cobre (igual ao CSS de `.interro`): embaixo, em
   * retrato e na tela larga; à direita, em paisagem baixa (celular deitado).
   */
  private interrogationInsets(): CloseUpInsets {
    const el = this.canvasRef().nativeElement;
    const w = el.clientWidth || innerWidth;
    const h = el.clientHeight || innerHeight;
    if (w > h && h <= 560) return { bottom: 0, right: Math.min(440, w * 0.52) / w };
    return { bottom: h > w ? 0.52 : 0.46, right: 0 };
  }

  private readonly onInterrogationResize = (): void => this.board?.setCloseUpInsets(this.interrogationInsets());

  /** Vinheta do close-up (elipse clara) em cima da dupla, acompanhando o que a papelada cobre. */
  protected interrogationVignette(): string {
    const { bottom, right } = this.interrogationInsets();
    return right ? '30% 46% at 26% 50%' : `52% 30% at 50% ${Math.round((1 - bottom) * 50)}%`;
  }

  /**
   * **Conversar** (dentro da aura de um suspeito rendido com diálogo, a qualquer momento): close-up
   * no agente e no suspeito, como na inspeção e nas portas; a HUD sai e o suspeito abre com a fala
   * de entrada da classe (ou a de retomada, se já conversaram). As perguntas são as que ele tem
   * guardadas na memória: as feitas aparecem marcadas; as pendentes, inclusive réplicas, seguem.
   */
  protected async startInterrogation(enemyId?: string): Promise<void> {
    const here = this.positions().get(this.active().id);
    const e = enemyId
      ? this.enemies().find((x) => x.id === enemyId && x.status === 'surrendered' && !!here && inAura(here, x.hex))
      : this.talkTarget()?.enemy;
    const cls = npcClass(e?.npc);
    if (!e || !hasDialogue(cls) || this.phase() !== 'moving-choice' || !this.board) return;
    if (this.movesLeft() < INTERROGATION_RULES.moveCost) {
      this.say(`Sem movimento para conversar com ${e.name} agora`, 'info');
      return;
    }
    const epoch = this.epoch;
    this.phase.set('ending');
    if (!(await this.act({ type: 'startTalk', enemy: e.id })) || this.epoch !== epoch || !this.board) return this.backToChoice();
    await this.openTalk(e, epoch, true);
  }

  /**
   * Abre o close-up da conversa com `e` (a conversa já está no estado). `mine`: sou eu que
   * pergunto; senão (cooperativo), assisto com o painel só de leitura, sem mudar a minha fase.
   */
  private async openTalk(e: EnemyState, epoch: number, mine: boolean): Promise<void> {
    const cls = npcClass(e.npc);
    if (!this.board || !cls) return;
    const memory = this.dialogues().get(e.id) ?? EMPTY_MEMORY;
    this.focusCharacter(this.active().id);
    this.closeApproach();
    this.closeGrouping();
    this.closeBurn();
    this.selected.set(null);
    this.board.setSelected(null);
    this.board.setReachable([]);
    this.board.setInputEnabled(false);
    if (mine) this.phase.set('interrogating');
    else this.say(`${this.active().name} conversa com ${e.name}`, 'info');
    this.sound.play('eq.closeup');
    this.board.closeUp(this.active().id, e.hex, { frame: 'pair', faceEnemy: e.id, insets: this.interrogationInsets() });
    addEventListener('resize', this.onInterrogationResize);
    this.questionPick.set(0);
    const opening = openingLine(cls, memory);
    this.interrogation.set({
      enemyId: e.id,
      suspect: e.name,
      cls,
      options: dialogueOptions(cls, memory, this.clues()),
      agentLine: null,
      suspectLine: null,
      busy: true,
      asked: 0,
      reveal: null,
    });
    // a câmera chega; o suspeito abre com a postura e a fala da classe
    await this.wait(450);
    if (!this.interrogating(epoch, e.id)) return;
    if (opening) {
      const ok = await this.suspectSays(pickLine(opening), { posture: cls.intro?.posture, think: 300 }, epoch, e.id);
      if (!ok) return;
    }
    this.patchInterrogation({ busy: false });
  }

  /** O interrogatório de `enemyId` ainda está aberto (e a partida não recomeçou). */
  private interrogating(epoch: number, enemyId: string): boolean {
    return !this.destroyed && this.epoch === epoch && this.interrogation()?.enemyId === enemyId;
  }

  private patchInterrogation(patch: Partial<InterrogationView>): void {
    this.interrogation.update((v) => v && { ...v, ...patch });
  }

  /** Escreve o texto aos poucos (máquina de escrever); sem animação, de uma vez. */
  private async typeOut(text: string, speed: number, set: (t: string) => void, alive: () => boolean): Promise<boolean> {
    if (reducedMotion()) {
      set(text);
      return alive();
    }
    let shown = '';
    for (const ch of text) {
      shown += ch;
      set(shown);
      await new Promise<void>((r) => this.later(',.…?!'.includes(ch) ? speed * 6 : speed, r));
      if (!alive()) return false;
    }
    return true;
  }

  /** Balão do suspeito: "…" pensando, a fala aparecendo e, se houver, o sinal de mentira. */
  private async suspectSays(
    text: string,
    opts: { posture?: string; tell?: string; think?: number },
    epoch: number,
    enemyId: string,
  ): Promise<boolean> {
    const alive = () => this.interrogating(epoch, enemyId);
    this.patchInterrogation({ suspectLine: { text: '', full: text, posture: opts.posture, thinking: true } });
    if (opts.think) await this.wait(opts.think);
    if (!alive()) return false;
    const set = (t: string) =>
      this.interrogation.update((v) => v && v.suspectLine ? { ...v, suspectLine: { ...v.suspectLine, text: t, thinking: false } } : v);
    if (!(await this.typeOut(text, 22, set, alive))) return false;
    if (opts.tell) {
      await this.wait(350);
      if (!alive()) return false;
      this.interrogation.update((v) => v && v.suspectLine ? { ...v, suspectLine: { ...v.suspectLine, tell: opts.tell } } : v);
      // a pequena reação: um tranco no lugar
      if (!reducedMotion()) this.board?.startleEnemy(enemyId);
      this.gamepad.rumble(0.25, 0.15, 90);
    }
    return true;
  }

  /**
   * Faz uma pergunta (cartão de papel, uma vez só): o agente pergunta no balão de cima; o
   * suspeito rola d20 escondido (passa com mais que a CD) e responde no balão de baixo. Passou
   * e há réplica (ou tréplica): ela surge logo abaixo. A resposta vai para a caderneta.
   */
  protected async ask(key: string): Promise<void> {
    const iv = this.interrogation();
    if (!iv || iv.busy || this.phase() !== 'interrogating' || !this.canAct()) return;
    // o d20 escondido e a fala vêm na leva; o close-up anima a resposta (`playAsk`)
    this.patchInterrogation({ busy: true });
    if (!(await this.act({ type: 'ask', key }))) this.patchInterrogation({ busy: false });
  }

  /**
   * Uma pergunta (cartão de papel, uma vez só): o agente pergunta no balão de cima; o suspeito
   * rolou o d20 escondido (passa com mais que a CD) e responde no balão de baixo. Passou e há
   * réplica (ou tréplica): ela surge logo abaixo. A resposta vai para a caderneta. Só quem
   * conversa vê o close-up; os outros só recebem o estado.
   */
  private async playAsk(act: AskAct, before: GameState, epoch: number): Promise<void> {
    // a pergunta fica feita, a nota vai para a caderneta, a pista e o esconderijo entregue valem
    // já (a intimidação do próprio agente sobe a CD; agarrado numa perseguição, o suspeito está
    // abalado: +2 a favor do agente)
    const res = askResult(before, act);
    if (!res || !this.dispatch(act)) return;
    const iv = this.interrogation();
    if (!iv || iv.enemyId !== before.talk?.enemy) return;
    const alive = () => this.interrogating(epoch, iv.enemyId);
    const { answer } = res;
    // o cartão feito fica marcado na hora; a réplica só aparece depois da resposta
    this.patchInterrogation({
      busy: true,
      asked: iv.asked + 1,
      options: iv.options.map((o) => (o.key === act.key ? { ...o, done: true } : o)),
      agentLine: '',
      suspectLine: null,
    });
    const node = answer.option.node;
    if (!(await this.typeOut(node.ask, 13, (t) => this.patchInterrogation({ agentLine: t }), alive))) return;
    const out = answer.outcome;
    if (!(await this.suspectSays(answer.line, { tell: out.tell, think: 600 }, epoch, iv.enemyId))) return;
    // resistiu ao último nível: o agente fecha a insistência (sem cartão, sem resposta)
    if (answer.closing) {
      await this.wait(500);
      if (!alive()) return;
      this.patchInterrogation({ agentLine: '' });
      if (!(await this.typeOut(answer.closing, 13, (t) => this.patchInterrogation({ agentLine: t }), alive))) return;
    }
    this.sound.play(noteKind(out) === 'confessou' ? 'eq.confessou' : 'eq.anotar');
    // entregou alguém: aparece no mapa ao encerrar (se a missão tiver essa unidade escondida)
    const hidden = this.core().talk?.reveal ?? null;
    const options = dialogueOptions(iv.cls, this.dialogues().get(iv.enemyId) ?? res.memory, this.clues());
    const open = options.filter((o) => !o.done);
    const pick = answer.unlocked ? open.findIndex((o) => o.key === answer.unlocked!.key) : 0;
    this.questionPick.set(Math.max(0, pick));
    this.patchInterrogation({ options, busy: false, ...(hidden ? { reveal: hidden } : {}) });
  }

  /**
   * **Encerrar**: a câmera volta e o jogo segue com o que foi anotado. Se o suspeito entregou
   * alguém escondido, a unidade aparece no mapa.
   */
  protected endInterrogation(): void {
    const iv = this.interrogation();
    if (!iv || iv.busy || !this.canAct()) return;
    this.patchInterrogation({ busy: true });
    void this.act({ type: 'endTalk' }).then((ok) => !ok && this.patchInterrogation({ busy: false }));
  }

  /**
   * A conversa fechou (`endTalk`): o abalado passa (só vale para a primeira) e quem foi entregue
   * aparece no hexágono livre mais perto do esconderijo (e pode já enxergar alguém: `spot`).
   */
  private async playEndTalk(b: Batch, epoch: number): Promise<void> {
    const end = b.actions.find((a): a is EndTalkAct => a.type === 'endTalk');
    if (!end) return;
    const talk = b.before.talk;
    const suspect = (talk && findEnemy(b.before, talk.enemy)?.name) ?? '';
    const iv = this.interrogation();
    this.dispatch(end);
    if (iv) {
      this.dropInterrogation();
      this.phase.set('moving-choice');
    }
    const revealId = talk?.reveal ?? null;
    const revealed = !!end.revealAt && !!revealId && this.showAccomplice(revealId, suspect);
    b.actions.filter((a): a is SpotAct => a.type === 'spot').forEach((a) => this.showSpot(a));
    if (!revealed && iv?.asked) {
      const n = this.fieldNotes().filter((note) => note.suspect === iv.suspect).length;
      this.say(`Conversa com ${iv.suspect}: ${n} ${n === 1 ? 'anotação' : 'anotações'} na caderneta`, 'info');
    }
    if (revealed) {
      // dá tempo de ver quem apareceu antes de seguir
      this.phase.set('ending');
      await new Promise<void>((r) => this.later(reducedMotion() ? 300 : 1400, r));
      if (this.destroyed || this.epoch !== epoch) return;
    }
    if (iv || revealed) this.afterMove();
  }

  /** Some com o close-up do interrogatório (sem seguir a vez). */
  private dropInterrogation(): void {
    if (!this.interrogation()) return;
    this.interrogation.set(null);
    this.board?.endCloseUp();
    this.board?.setInputEnabled(true);
    removeEventListener('resize', this.onInterrogationResize);
  }

  /** Mostra a unidade entregue aparecendo no mapa (o motor já a pôs no lugar). */
  private showAccomplice(id: string, by: string): boolean {
    const e = this.enemy(id);
    if (!e || e.status !== 'patrol') return false;
    const hex = e.hex;
    this.board?.revealEnemy(id, hex, e.facing);
    this.board?.focusHex(hex);
    this.refreshVision();
    this.gamepad.rumble(0.7, 0.4, 260);
    this.say(`${by} entregou: ${e.name} apareceu no mapa!`, 'alert');
    return true;
  }

  // ---------- abordagem ----------

  /**
   * Primeiro passo (toque no **Abordar** ou □): entra no modo de abordagem e o tablet de campo
   * sobe com a prévia (a câmera sobe e enquadra o raio na tela dele); nada é rolado até o
   * jogador confirmar (**Abordar!**, ✕) ou cancelar (tecla vermelha, ○). As duas teclas
   * guardam o tablet antes.
   */
  protected startApproach(): void {
    if (this.phase() !== 'moving-choice' || !this.canApproach()) return;
    if (!this.map || !this.positions().get(this.active().id)) return;
    this.closeBurn();
    this.clearBoardForApproach();
    this.approaching.set(true);
    this.sound.play('abo.modo');
    // o tablet sobe com a prévia (ver `tabletReport`): é a tela de confirmação; as zonas
    // pintadas aparecem pela lente dele
    this.paintApproachZones();
  }

  /** Pinta as zonas da abordagem (rendição, rolagem e fuga) em volta de quem está na vez. */
  private paintApproachZones(): { surrender: string[]; roll: string[]; flee: string[] } | null {
    const from = this.positions().get(this.active().id);
    if (!from) return null;
    const walls = this.walls();
    const ring = (min: number, max: number) =>
      hexesInRange(from, max, this.area)
        .filter((h) => !this.solid().has(hexKey(h)))
        .filter((h) => lineOfSight(from, h, walls))
        .filter((h) => hexDistance(from, h) > min)
        .filter((h) => lineOfSight(from, h, walls))
        .map(hexKey);
    const rules = this.activeApproach();
    const zones = {
      surrender: ring(0, rules.surrenderRange),
      roll: ring(rules.surrenderRange, rules.rollRange),
      flee: ring(rules.rollRange, rules.radius),
    };
    this.board?.setApproachZones(zones);
    return zones;
  }

  private clearBoardForApproach(): void {
    this.focusCharacter(this.active().id);
    this.closeGrouping();
    this.selected.set(null);
    this.board?.setSelected(null);
    this.board?.setReachable([]);
  }

  protected cancelApproach(): void {
    if (this.approaching()) this.sound.play('abo.cancelar');
    this.closeApproach();
    if (this.phase() === 'moving-choice') this.refreshBoard();
  }

  /** Confirma o modo de abordagem (**Abordar!** ou ✕). */
  protected confirmApproach(): void {
    if (!this.approaching() || this.phase() !== 'moving-choice') return;
    this.executeApproach();
  }

  /**
   * Aborda: quem está na zona de rolagem rola o teste de fuga (passou, corre; falhou, se
   * rende). Rendições e alertas valem na hora, mas no tabuleiro cada suspeito reage quando
   * a onda de voz chega até ele. Depois da onda aparece o auto de abordagem e a vez acaba.
   */
  private executeApproach(): void {
    if (this.phase() !== 'moving-choice') return;
    const from = this.positions().get(this.active().id);
    if (!from || this.approachCount() === 0) return;
    // o motor rola o teste de fuga de cada um e decide quem se rende e quem corre (a leva anima)
    this.approaching.set(false);
    this.board?.frameRing(null);
    this.phase.set('ending');
    void this.act({ type: 'approach' }).then((ok) => {
      if (ok) return;
      this.board?.setApproachZones(null);
      this.backToChoice();
    });
  }

  /**
   * A abordagem (`approach`): rendições e alertas valem na hora, mas no tabuleiro cada suspeito
   * reage quando a onda de voz chega até ele. Quem não se rendeu abre a voz de prisão (as levas
   * seguintes, passos do motor); se ninguém correu, o resto da leva é o fim da vez.
   */
  private async playApproach(b: Batch, epoch: number): Promise<void> {
    const act = b.actions[0];
    if (act?.type !== 'approach') return;
    const from = b.before.positions[act.agent];
    const enemies = (ids: readonly string[]) => ids.flatMap((id) => findEnemy(b.before, id) ?? []);
    const surrender = enemies(act.surrender);
    const flee = enemies(act.flee);
    if (!from || !this.dispatch(act)) return;
    this.approaching.set(false);
    this.board?.frameRing(null);
    this.paintApproachZones();
    this.phase.set('ending');
    const motion = !reducedMotion();
    this.refreshVision();
    this.gamepad.rumble(1, 0.6, 320);
    this.haptics.vibrate(APPROACH_PATTERN);
    this.sound.play('abo.carimbo');
    this.sound.play('abo.onda', { delay: 0.12 });
    this.sound.duck();
    const radius = approachZonesFor(b.before).radius;
    const firstSurrender = [...surrender].sort((a, c) => hexDistance(from, a.hex) - hexDistance(from, c.hex))[0];
    if (motion) this.board?.playApproachWave(from, radius);
    for (const e of [...surrender, ...flee]) {
      const delay = motion ? waveArrival(hexDistance(from, e.hex)) * 1000 : 0;
      this.later(delay, () => {
        const facing = facingBetween(e.hex, from);
        this.board?.setEnemyFacing(e.id, facing);
        if (motion) this.board?.startleEnemy(e.id);
        if (surrender.includes(e)) {
          this.board?.setEnemySurrendered(e.id, true);
          // a cena congela uma vez só, no primeiro que se rende
          if (e === firstSurrender) this.sound.play('ini.rende');
        } else this.board?.setEnemyAlert(e.id, true);
      });
    }
    await new Promise<void>((r) => this.later(motion ? waveDuration(radius) * 1000 : 300, r));
    if (this.destroyed || this.epoch !== epoch) return;
    this.board?.setApproachZones(null);
    // voz de prisão: quem não se rendeu corre agora, nas levas do motor (depois passa a vez)
    if (this.core().arrest) {
      this.phase.set('chase');
      return;
    }
    if (!this.actingEnemies().length) this.announceIfOver();
    await this.flow?.playSteps(b.actions.slice(1), epoch);
  }

  /** A tela mudou de tamanho: o tabuleiro reajusta a câmera no próximo quadro, então refaz as posições. */
  protected onViewResize(): void {
    requestAnimationFrame(() => this.viewTick.update((n) => n + 1));
  }

  private closeApproach(): void {
    if (!this.approaching()) return;
    this.approaching.set(false);
    this.board?.frameRing(null);
    this.board?.setApproachZones(null);
  }

  // ---------- queimar ----------

  /** Primeiro passo: mostra o que vai queimar e quem veria o fogo. */
  protected startBurn(): void {
    const target = this.burnable();
    if (!target || this.phase() !== 'moving-choice') return;
    this.focusCharacter(this.active().id);
    this.closeApproach();
    this.closeGrouping();
    this.selected.set(null);
    this.burning.set(true);
    this.board?.setSelected(null);
    this.board?.setReachable([]);
    // a câmera aproxima e enquadra o agente e o alvo juntos no meio da tela (issue #126)
    const from = this.positions().get(this.active().id);
    this.board?.frameGroupOn(from ? [from, ...target.hexes] : target.hexes);
  }

  protected cancelBurn(): void {
    if (!this.burning()) return;
    this.closeBurn();
    if (this.phase() === 'moving-choice') this.refreshBoard();
  }

  /** Fecha a confirmação; `keepFrame` segura o enquadramento (o fogo pegando, ver `setFire`). */
  private closeBurn(keepFrame = false): void {
    if (!keepFrame) this.board?.frameGroupOn(null);
    this.burning.set(false);
    this.planeBurn.set(false);
    this.chosenBurn.set(null);
  }

  /** Confirma: o alvo pega fogo, quem vigia perto entra em alerta e a vez do agente acaba. */
  protected confirmBurn(): void {
    const target = this.burnable();
    if (!this.burning() || !target || this.phase() !== 'moving-choice') return;
    // a câmera continua no agente e no alvo enquanto o fogo pega; volta quando a vez acaba
    this.closeBurn(true);
    this.phase.set('ending');
    void this.act({ type: 'burn', target: target.id }).then((ok) => {
      if (ok) return;
      this.board?.frameGroupOn(null);
      this.backToChoice();
    });
  }

  /**
   * O fogo (`burn`): o fósforo e o fogo pegando, quem vigia perto entra em alerta; o resto da
   * leva é o fim da vez.
   */
  private async playBurn(b: Batch, mine: boolean, epoch: number): Promise<void> {
    const act = b.actions[0];
    const target = act?.type === 'burn' ? this.map?.burnables?.find((t) => t.id === act.target) : undefined;
    if (act?.type !== 'burn' || !target) return;
    const witnesses = act.witnesses.flatMap((id) => findEnemy(b.before, id) ?? []);
    const from = b.before.positions[act.agent];
    // quem assiste: a câmera enquadra o agente e o alvo, como na confirmação de quem queima
    if (!mine) this.board?.frameGroupOn(from ? [from, ...target.hexes] : target.hexes);
    this.phase.set('ending');
    // o fogo só pega depois da gasolina e das riscadas de fósforo (o som e a animação andam juntos)
    this.sound.play('fogo.riscar', { at: target.hexes[0] });
    this.sound.duck();
    const fx = !reducedMotion();
    if (fx) this.playMatch(target);
    await new Promise<void>((r) => this.later(fx || this.sound.audible() ? STRIKE_SECONDS * 1000 : 0, r));
    if (this.destroyed || this.epoch !== epoch) return;
    const lit = this.setFire(target, witnesses, act);
    await new Promise<void>((r) => this.later(reducedMotion() ? 400 : lit ? 2600 : 2000, r));
    if (this.destroyed || this.epoch !== epoch) return;
    this.board?.frameGroupOn(null);
    await this.flow?.playSteps(b.actions.slice(1), epoch);
  }

  /**
   * O fósforo toma a tela: um overlay escuro com a caixa de fósforos, três riscadas no tempo do
   * som e o fósforo aceso caindo na direção da câmera. Por baixo, a câmera fecha no agente e no
   * alvo; quando o fogo pega (`setFire`), o overlay some e a câmera recua (`setGroupClose`).
   */
  private playMatch(target: Burnable): void {
    this.matchFx.set({ stage: 'pour', caption: `${this.active().name} espalha gasolina n${target.name}.` });
    const stage = (s: MatchStage) => this.matchFx.update((m) => (m ? { ...m, stage: s } : m));
    // a câmera fecha só quando o overlay já cobre a tela
    this.later(350, () => this.board?.setGroupClose(MATCH_CLOSE, true));
    this.later(STRIKE_BEATS.fail * 1000, () => stage('fail'));
    this.later(STRIKE_BEATS.spark * 1000, () => stage('spark'));
    this.later(STRIKE_BEATS.lit * 1000, () => {
      stage('lit');
      this.haptics.vibrate(40);
    });
    this.later((STRIKE_SECONDS - 0.3) * 1000, () => stage('drop'));
  }

  /** O fogo pega (o estado muda aqui). Devolve se o fósforo estava na tela. */
  private setFire(target: Burnable, witnesses: EnemyState[], act: GameAction): boolean {
    if (!this.dispatch(act)) return false;
    const machine = this.machineOf(target);
    if (machine) this.lightMachine(machine, target);
    else this.board?.ignite(target.id, target.hexes);
    const plane = !!target.inspect;
    this.sound.ignite(target.id, target.hexes, plane);
    this.sound.play(plane ? 'fogo.aviao' : 'fogo.pegar', { at: target.hexes[0] });
    if (!plane) this.sound.play('fogo.tambor', { at: target.hexes[0], delay: 2.5 });
    for (const e of witnesses) {
      const facing = facingBetween(e.hex, target.hexes[0]);
      this.board?.setEnemyFacing(e.id, facing);
      this.board?.setEnemyAlert(e.id, true);
    }
    this.refreshVision();
    this.gamepad.rumble(1, 0.7, 420);
    this.haptics.vibrate(SETTLE_PATTERN);
    const seen = witnesses.length
      ? ` ${namesOf(witnesses)} ${witnesses.length === 1 ? 'viu o fogo e vai correr' : 'viram o fogo e vão correr'}!`
      : '';
    const unlocked = this.canEnd() && this.map?.objectives?.some((o) => o.unlocksEnd && objectiveBurns(o, target.id) && objectiveState(o, this.progress()) === 'done');
    this.say(
      // "n" + "o avião" = "no avião"; "n" + "os suprimentos…" = "nos suprimentos…"
      `${this.nameOf((act as { agent: string }).agent)} ateou fogo n${target.name}!${seen}` +
        (machine ? ` ${this.machineProgressLine(machine)}` : '') +
        (unlocked ? ' A equipe já pode encerrar a operação.' : ''),
      'alert',
    );
    // o fósforo sai de cena e a câmera recua devagar do close até o fogo inteiro
    const fx = !!this.matchFx();
    if (fx) {
      this.matchFx.update((m) => (m ? { ...m, stage: 'out' } : m));
      this.board?.setGroupClose(1);
      this.later(500, () => this.matchFx.set(null));
    }
    return fx;
  }

  // ---------- avião trancado e quadro de chaves ----------

  /** A equipe pegou a chave. */
  protected readonly hasKey = computed(() => this.core().hasKey);
  /** Quem viu a chave no quadro e deixou lá. */
  private readonly keySeenBy = computed(() => this.core().keySeenBy);
  /** Linha do que se vê no menu do avião ("O avião está trancado."). */
  protected readonly planeNote = signal<string | null>(null);
  /** Fala embaixo da tela, com o avatar de quem fala. */
  protected readonly speech = signal<{ who: Character; text: string } | null>(null);
  private speechTimer?: ReturnType<typeof setTimeout>;

  /** O que a equipe sabe do avião e da chave (a regra está em `plane.ts`). */
  private readonly planeState = computed<PlaneState>(() => ({
    hasKey: this.hasKey(),
    seenBy: this.keySeenBy(),
  }));
  /**
   * O quadro de chaves tem o contorno e abre o zoom: alguém reparou nele (percepção no fundo do
   * hangar) ou o piloto contou (`notices` põe o quadro entre os percebidos), e a chave está lá.
   */
  protected readonly panelNoticed = computed(() => !!this.map?.keyPanel && !this.hasKey() && this.noticed().has(KEY_PANEL_ID));

  /**
   * Avião ainda inteiro, colado no agente da vez. Não tem botão na tela: o menu de inspecionar abre
   * tocando no próprio avião (`tapTarget`) ou, no controle, no □.
   */
  protected readonly nearPlane = computed<Burnable | null>(() => {
    if (this.phase() !== 'moving-choice' || this.viewingOther()) return null;
    const from = this.positions().get(this.active().id);
    if (!from) return null;
    return (this.map?.burnables ?? []).find((t) => t.inspect && !this.burned().has(t.id) && canBurn(from, t)) ?? null;
  });
  /** Quadro de chaves percebido, colado no agente da vez (a chave ainda está lá). */
  protected readonly nearPanel = computed(() => {
    const panel = this.map?.keyPanel;
    if (!panel || !this.panelNoticed() || this.phase() !== 'moving-choice' || this.viewingOther()) return null;
    const from = this.positions().get(this.active().id);
    return from && nextToPanel(from, panel) ? panel : null;
  });

  /** Fala embaixo da tela (some sozinha ou ao tocar). */
  private speak(who: string, text: string, ms = 5200): void {
    const c = CHARACTERS.find((x) => x.id === who);
    if (!c) return;
    this.speech.set({ who: c, text });
    clearTimeout(this.speechTimer);
    this.speechTimer = setTimeout(() => this.speech.set(null), reducedMotion() ? ms + 1500 : ms);
  }

  protected closeSpeech(): void {
    clearTimeout(this.speechTimer);
    this.speech.set(null);
  }

  /**
   * Abre o menu de inspecionar do avião (olhar dentro / queimar), como o da porta. Sem a chave,
   * o carimbo "Trancado" já conta como saber que está trancado (`lockedClue`).
   */
  protected openPlaneMenu(): void {
    const plane = this.nearPlane();
    if (!plane || this.phase() !== 'moving-choice' || !this.board) return;
    this.closeApproach();
    this.closeGrouping();
    this.closeBurn();
    this.focusCharacter(this.active().id);
    this.selected.set(null);
    this.board.setSelected(null);
    this.board.setReachable([]);
    this.planeNote.set(null);
    this.phase.set('plane');
    // o carimbo "Trancado" já está à vista: as perguntas sobre a chave passam a existir
    void this.act({ type: 'inspectPlane' });
    this.board.focusSpot(plane.hexes, this.active().id, this.sheetSpace() / 2, 1.2);
  }

  protected closePlaneMenu(): void {
    if (this.phase() !== 'plane') return;
    this.board?.releaseDoorFocus();
    this.planeNote.set(null);
    this.afterMove();
  }

  /**
   * "Olhar dentro": sem a chave, só um leve zoom out e o aviso de que está trancado — e as
   * perguntas sobre a chave passam a existir nos interrogatórios. Quem já viu a chave e deixou
   * lá comenta embaixo da tela. Com a chave, o avião abre.
   */
  /** Carimbo de estado no menu do avião. */
  protected readonly planeSheetState = computed((): SheetState =>
    this.hasKey() ? { text: 'Chave na mão', tone: 'ok' } : { text: 'Trancado', tone: 'alert' },
  );
  /** Fichas do menu do avião: olhar dentro (✕) e queimar (□). */
  protected readonly planeSheetOptions = computed((): SheetOption[] => [
    {
      id: 'look',
      name: 'Olhar dentro',
      note: this.hasKey() ? 'tem a chave, entra' : 'sem a chave, está trancado',
      tone: 'free',
      rolls: false,
      label: 'Olhar dentro do avião: sem rolagem',
      button: 'confirm',
      glyph: this.glyph('confirm'),
    },
    {
      id: 'burn',
      name: 'Queimar',
      note: 'encerra a vez',
      tone: 'free',
      rolls: false,
      label: 'Queimar o avião: encerra a vez',
      button: 'approach',
      glyph: this.glyph('approach'),
    },
  ]);

  protected planeSheetPick(id: string): void {
    if (id === 'look') this.planeLook();
    else if (id === 'burn') this.planeBurnPick();
  }

  protected planeLook(): void {
    if (this.phase() !== 'plane') return;
    if (lookInside(this.planeState()) === 'open') {
      this.sound.play('porta.destrancou');
      void this.enterPlane();
      return;
    }
    this.sound.play('eq.aviao-trancado');
    this.planeNote.set('O avião está trancado. Pergunte ao piloto e aos ajudantes onde está a chave.');
    this.board?.setCineZoom(1.45);
    const who = witness(this.planeState());
    if (who) this.speak(who, WITNESS_LINE);
  }

  /** "Queimar" do menu do avião: volta ao tabuleiro e abre a confirmação de queimar. */
  protected planeBurnPick(): void {
    if (this.phase() !== 'plane') return;
    this.planeBurn.set(true);
    this.board?.releaseDoorFocus();
    this.planeNote.set(null);
    this.phase.set('moving-choice');
    this.startBurn();
  }

  // ---------- dentro do avião (issue #125; a regra está em `plane-cabin.ts`) ----------

  /** Etapa da entrada no avião e quem entrou. */
  private readonly cabinState = signal<CabinState>(INITIAL_CABIN);
  /** Alguém está dentro: o interior está montado e a ficha da cabine aparece. */
  protected readonly cabinInside = computed(() => cabinBuilt(this.cabinState()));
  /** Peças que ainda estão na cabine (o GPS, o rádio). */
  protected readonly cabinLeft = computed(() => cabinItemsLeft(this.found()));
  /** Quem está dentro (nome, para o aviso ao sair). */
  protected readonly cabinWho = computed(() => {
    const id = this.cabinState().agent;
    return id ? this.nameOf(id) : '';
  });

  private cabinEvent(e: CabinEvent): void {
    this.cabinState.update((s) => cabinStep(s, e));
  }

  /**
   * Entrar no avião (com a chave): o agente anda até a porta da cabine (sem gastar movimento) e
   * a câmera vai junto; a porta abre e só então o interior é montado no tabuleiro.
   */
  private async enterPlane(): Promise<void> {
    const plane = (this.map?.burnables ?? []).find((t) => t.inspect);
    const board = this.board;
    const id = this.active().id;
    if (!plane || !board || !this.positions().get(id) || this.phase() !== 'plane') return;
    if (!canEnterPlane(this.planeState(), this.burned().has(plane.id))) return;
    const epoch = this.epoch;
    board.releaseDoorFocus();
    this.planeNote.set(null);
    this.cabinEvent({ type: 'enter', agent: id });
    this.phase.set('cabin');
    board.focus(id);
    // a leva traz a ida até a porta (sem gastar movimento) e a percepção de quem entra: passando
    // (ou se alguém da equipe já reparou), o GPS e o rádio aparecem destacados lá dentro
    if (!(await this.act({ type: 'enterPlane' })) || this.epoch !== epoch) {
      this.dropCabin();
      if (this.epoch === epoch) this.afterMove();
      return;
    }
    this.cabinEvent({ type: 'arrived' });
    const spotted = this.cabinLeft().length > 0 && this.noticed().has(CABIN_NOTICE_ID);
    if (this.cabinState().stage !== 'opening') return;
    this.phase.set('cabin');
    board.setPlaneDoor(true);
    this.sound.play('porta.abrir');
    this.later(reducedMotion() ? 150 : 750, () => {
      if (this.epoch !== epoch || this.cabinState().stage !== 'opening') return;
      board.setInputEnabled(false);
      if (!board.enterPlaneCabin(id, this.found(), this.propInsets())) {
        board.setInputEnabled(true);
        board.setPlaneDoor(false);
        this.dropCabin();
        this.afterMove();
        return;
      }
      board.setCabinHighlight(spotted);
      this.cabinEvent({ type: 'opened' });
      this.sound.play('eq.closeup');
      addEventListener('resize', this.onCabinResize);
    });
  }

  private readonly onCabinResize = (): void => this.board?.setCloseUpInsets(this.propInsets());

  /** Toque na cabine: na peça, pega; no resto, diz o que tem ali. */
  private tapCabin(part: string): void {
    if (!this.cabinInside()) return;
    if (this.cabinMachine()) {
      if (part !== 'other') this.machineCabBurn();
      else {
        this.sound.play('ui.hex');
        this.cabinEvent({ type: 'poke' });
        this.cabNote.set(MACHINE_CAB_CLUTTER[(this.cabinState().pokes - 1) % MACHINE_CAB_CLUTTER.length]);
      }
      return;
    }
    if (part !== 'other') {
      this.takeCabin(part);
      return;
    }
    this.sound.play('ui.hex');
    this.cabinEvent({ type: 'poke' });
  }

  /** Pega o GPS ou o rádio: vai para os achados da equipe (como a arma) e some da cabine. */
  protected takeCabin(id: string): void {
    if (!this.cabinInside()) return;
    const item = cabinItem(id, this.found());
    if (!item) return;
    void this.act({ type: 'take', item: item.id }).then((ok) => ok && this.cabinInside() && this.takenInCabin(item.id));
  }

  private takenInCabin(id: string): void {
    this.board?.takeCabinItem(id);
    this.haptics.vibrate(SETTLE_PATTERN);
    this.gamepad.rumble(0.8, 0.5, 220);
    this.sound.play('eq.vasculhar');
  }

  /** **Sair do avião**: o interior é descartado, a câmera volta, a porta fecha e a vez segue. */
  protected leavePlane(): void {
    if (!this.cabinInside()) return;
    const who = this.cabinWho();
    const took = CABIN_ITEMS.filter((i) => this.found().has(i.id)).map((i) => i.name);
    this.cabinEvent({ type: 'leave' });
    this.dropCabin();
    this.sound.play('porta.abrir');
    this.say(took.length ? `${who} saiu do avião com ${took.join(' e ')}` : `${who} saiu do avião`, 'info');
    this.afterMove();
  }

  /** Some com o interior e fecha a porta (saída ou recomeço), sem seguir a vez. */
  private dropCabin(): void {
    const was = this.cabinState().stage;
    this.cabinEvent({ type: 'closed' });
    removeEventListener('resize', this.onCabinResize);
    if (was === 'outside') return;
    this.board?.leaveCabin();
    if (!this.cabinMachine()) this.board?.setPlaneDoor(false, was !== 'leaving');
    this.cabinMachine.set(null);
    this.board?.setInputEnabled(true);
  }

  // ---------- máquinas do garimpo (a retroescavadeira; a regra está em `machine.ts`) ----------

  /** Máquina com a ficha aberta (colado nela). */
  protected readonly machineOpen = signal<MapMachine | null>(null);
  /** Máquina em cuja cabine alguém está (com `cabinState`; `null` no avião). */
  protected readonly cabinMachine = signal<MapMachine | null>(null);
  /** Bilhete da cabine da máquina (o que se vê ao tocar no resto dela). */
  protected readonly cabNote = signal<string | null>(null);

  /** A máquina de um ponto de queima, se ele for de uma. */
  private machineOf(t: Burnable): MapMachine | undefined {
    return t.machine ? this.map?.machines?.find((m) => m.id === t.machine) : undefined;
  }

  /** O ponto de queima `t` da máquina pega fogo; com o último, ela escurece inteira. */
  private lightMachine(m: MapMachine, t: Burnable): void {
    const point = MACHINE_SPECS[m.kind].points.find((p) => burnPointId(m.id, p.id) === t.id);
    if (point) this.board?.igniteMachinePoint(m, t.id, point.at, point.place === 'cab');
    if (machineDisabled(m, this.burned())) this.board?.charMachine(m);
  }

  /** "Falta queimar a cabine." / "A retroescavadeira está inutilizada." */
  private machineProgressLine(m: MapMachine): string {
    const left = pointsLeft(m, this.burned());
    const name = MACHINE_SPECS[m.kind].name;
    if (!left.length) return `${name[0].toUpperCase()}${name.slice(1)} está inutilizada.`;
    return `Falta queimar ${left.map((p) => p.name).join(' e ')}.`;
  }

  /** Carimbo da ficha da máquina: quantos pontos já queimaram. */
  protected readonly machineSheetState = computed((): SheetState | null => {
    const m = this.machineOpen();
    if (!m) return null;
    const all = MACHINE_SPECS[m.kind].points.length;
    const done = all - pointsLeft(m, this.burned()).length;
    return { text: `${done} de ${all} pontos queimados`, tone: done ? 'alert' : 'neutral' };
  });

  /** Bilhete da ficha: o que inutiliza a máquina. */
  protected readonly machineMemo = computed(() => {
    const m = this.machineOpen();
    if (!m) return null;
    const points = MACHINE_SPECS[m.kind].points.map((p) => p.short);
    return `Para inutilizar, queime ${points.slice(0, -1).join(', ')} e ${points.at(-1)}. Cada fogo encerra a vez.`;
  });

  /** Fichas da máquina: subir na cabine (✕) e queimar cada ponto de fora (□, △). */
  protected readonly machineSheetOptions = computed((): SheetOption[] => {
    const m = this.machineOpen();
    if (!m) return [];
    const burned = this.burned();
    const cabOpen = canEnterCab(m, burned);
    const buttons: PadAction[] = ['approach', 'endTurn'];
    const outside = MACHINE_SPECS[m.kind].points.filter((p) => p.place === 'outside');
    return [
      {
        id: 'cab',
        name: 'Subir na cabine',
        note: cabOpen ? 'queimar o painel e os comandos lá dentro' : 'a cabine já queimou',
        tone: cabOpen ? 'free' : 'never',
        rolls: false,
        disabled: !cabOpen,
        label: cabOpen ? 'Subir na cabine da retroescavadeira: sem rolagem' : 'A cabine já queimou',
        button: 'confirm',
        glyph: this.glyph('confirm'),
      },
      ...outside.map((p, i): SheetOption => {
        const done = burned.has(burnPointId(m.id, p.id));
        return {
          id: `burn:${p.id}`,
          name: `Queimar ${p.short}`,
          note: done ? 'já queimou' : `encerra a vez · ${p.why}`,
          tone: done ? 'never' : 'free',
          rolls: false,
          disabled: done,
          label: done ? `${p.name} já queimou` : `Queimar ${p.name}: encerra a vez`,
          button: buttons[i],
          glyph: buttons[i] ? this.glyph(buttons[i]) : '',
        };
      }),
    ];
  });

  /** Abre a ficha da máquina (colado nela): subir na cabine ou queimar um ponto de fora. */
  protected openMachineMenu(m: MapMachine): void {
    if (this.phase() !== 'moving-choice' || !this.board || machineDisabled(m, this.burned())) return;
    this.closeApproach();
    this.closeGrouping();
    this.closeBurn();
    this.focusCharacter(this.active().id);
    this.selected.set(null);
    this.board.setSelected(null);
    this.board.setReachable([]);
    this.machineOpen.set(m);
    this.phase.set('machine');
    this.board.focusSpot(machineHexes(m), this.active().id, this.sheetSpace() / 2, 1.2);
  }

  protected closeMachineMenu(): void {
    if (this.phase() !== 'machine') return;
    this.board?.releaseDoorFocus();
    this.machineOpen.set(null);
    this.afterMove();
  }

  protected machineSheetPick(id: string): void {
    const m = this.machineOpen();
    if (this.phase() !== 'machine' || !m) return;
    if (id === 'cab') {
      void this.enterMachine(m);
      return;
    }
    const point = id.startsWith('burn:') ? id.slice('burn:'.length) : null;
    if (!point || this.burned().has(burnPointId(m.id, point))) return;
    this.board?.releaseDoorFocus();
    this.machineOpen.set(null);
    this.phase.set('moving-choice');
    this.chosenBurn.set(burnPointId(m.id, point));
    this.startBurn();
  }

  /**
   * Subir na cabine: o agente anda até a porta (sem gastar movimento) e a vista entra na cabine,
   * aberta do lado dele; o painel aparece destacado (tocar nele ateia fogo).
   */
  private async enterMachine(m: MapMachine): Promise<void> {
    const board = this.board;
    const id = this.active().id;
    const cab = cabPoint(m);
    if (!board || !cab || !this.positions().get(id) || this.phase() !== 'machine' || !canEnterCab(m, this.burned())) return;
    const epoch = this.epoch;
    board.releaseDoorFocus();
    this.machineOpen.set(null);
    this.cabinMachine.set(m);
    this.cabNote.set(null);
    this.cabinEvent({ type: 'enter', agent: id });
    this.phase.set('cabin');
    board.focus(id);
    if (!(await this.act({ type: 'enterMachine', machine: m.id })) || this.epoch !== epoch) {
      this.dropCabin();
      if (this.epoch === epoch) this.afterMove();
      return;
    }
    this.cabinEvent({ type: 'arrived' });
    if (this.cabinState().stage !== 'opening') return;
    this.phase.set('cabin');
    this.sound.play('porta.abrir');
    this.later(reducedMotion() ? 100 : 350, () => {
      if (this.epoch !== epoch || this.cabinState().stage !== 'opening') return;
      board.setInputEnabled(false);
      if (!board.enterMachineCabin(m.id, id, burnPointId(m.id, cab.id), this.propInsets())) {
        this.dropCabin();
        this.afterMove();
        return;
      }
      board.setCabinHighlight(true);
      this.cabinEvent({ type: 'opened' });
      this.sound.play('eq.closeup');
      addEventListener('resize', this.onCabinResize);
    });
  }

  /** Texto do bilhete da cabine da máquina. */
  protected readonly cabSlip = computed(() => {
    const m = this.cabinMachine();
    return m ? (this.cabNote() ?? cabSummary(m, this.burned())) : '';
  });

  /** "Atear fogo" lá dentro: desce da cabine e abre a confirmação de queimar a cabine. */
  protected machineCabBurn(): void {
    const m = this.cabinMachine();
    const cab = m && cabPoint(m);
    if (!this.cabinInside() || !m || !cab) return;
    this.cabinEvent({ type: 'leave' });
    this.dropCabin();
    this.phase.set('moving-choice');
    this.chosenBurn.set(burnPointId(m.id, cab.id));
    this.startBurn();
    if (!this.burning()) this.afterMove();
  }

  /** **Descer da cabine** sem queimar: a vista volta e a vez segue. */
  protected leaveMachine(): void {
    if (!this.cabinInside() || !this.cabinMachine()) return;
    const who = this.cabinWho();
    this.cabinEvent({ type: 'leave' });
    this.dropCabin();
    this.sound.play('porta.abrir');
    this.say(`${who} desceu da cabine`, 'info');
    this.afterMove();
  }

  // ---------- encerrar a operação ----------

  /** Abre o relatório para confirmar o fim (só depois de cumprir o que libera o fim). */
  protected openDebrief(): void {
    if (!this.endAvailable()) return;
    this.closeApproach();
    this.closeGrouping();
    this.closeBurn();
    this.selected.set(null);
    this.board?.setSelected(null);
    this.debrief.set('confirm');
  }

  /** Volta ao jogo sem encerrar. */
  protected closeDebrief(): void {
    if (this.debrief() !== 'confirm') return;
    this.debrief.set(null);
    if (this.phase() === 'moving-choice') this.refreshBoard();
  }

  /** Encerra a operação: nada mais anda e o relatório fica com o resultado. */
  protected confirmEnd(): void {
    if (this.debrief() !== 'confirm') return;
    void this.act({ type: 'endOperation' });
  }

  /** A operação foi encerrada (por mim ou por outro jogador): o relatório fica para todos. */
  private playEndOperation(act: GameAction): void {
    if (!this.dispatch(act)) return;
    this.dropProp();
    this.dropInterrogation();
    this.closeApproach();
    this.closeGrouping();
    this.closeBurn();
    this.clearTimers();
    this.phase.set('over');
    this.debrief.set('over');
    this.board?.setReachable([]);
    this.board?.setSelected(null);
    this.board?.setActive(null);
    this.gamepad.rumble(0.6, 0.6, 300);
    this.sound.play('fogo.encerrar');
  }

  protected cancel(): void {
    this.selected.set(null);
    this.board?.setSelected(null);
  }

  protected restart(): void {
    if (this.online) return;
    this.resetMatch();
    this.beginMatch();
  }

  /** Início de partida: a abertura da missão (se o mapa tem o que circular) e então a primeira rolagem. */
  private beginMatch(): void {
    // nada da partida anterior fica por baixo da abertura: sem dados na mesa nem destino marcado
    this.rollSeq++;
    this.rollKeys.set([]);
    this.phase.set('rolling');
    this.board?.setReachable([]);
    this.board?.setSelected(null);
    if (!this.playIntro(() => this.startTurn())) this.startTurn();
  }

  /**
   * Redesenha a partida inteira num estado (o começo, um save, um caso de teste, o snapshot do
   * servidor), sem animação e sem começar a vez: posições, inimigos, portas, peças pegas, fogo.
   * As animações e a fila de levas em curso param.
   */
  private resetMatch(state: GameState = this.freshState(), rolled = false): void {
    this.epoch++;
    this.flow?.reset();
    this.lookingUp = null;
    this.clearTimers();
    this.resetSlow();
    this.closeApproach();
    this.core.set(state);
    if (this.driver instanceof LocalDriver) this.driver.load(state, rolled);
    this.closeGrouping();
    this.board?.placeUnits(this.positions());
    this.board?.setSeenAgents(this.core().spottedAgents);
    this.clearChecks();
    this.dropProp();
    this.board?.resetProps();
    this.dropInterrogation();
    this.planeNote.set(null);
    this.planeBurn.set(false);
    this.machineOpen.set(null);
    this.dropCabin();
    this.closeSpeech();
    this.chaseOffer.set(null);
    this.chaseOfferDone = undefined;
    this.targetPrompt.set(null);
    this.targetDone = undefined;
    this.doorKey.set(null);
    this.doorBusy.set(false);
    this.breakInCine.set(false);
    clearTimeout(this.doorCheckTimer);
    this.board?.releaseDoorFocus();
    this.board?.setSceneSlowmo(false);
    this.board?.setDoors(this.doors(), true);
    this.closeBurn();
    this.debrief.set(null);
    this.board?.clearFires();
    this.sound.clearFires();
    this.board?.placeEnemies(
      this.enemies().map((e) => ({
        ...e,
        alert: e.status === 'alert',
        surrendered: e.status === 'surrendered',
        gone: e.status === 'hidden' || e.status === 'fled',
      })),
    );
    // o que já foi pego some dos móveis; o que já queimou volta a arder
    for (const h of this.map?.hidden ?? []) if (this.found().has(h.id)) this.board?.hidePropItem(h.spot);
    const panel = this.map?.keyPanel;
    if (panel && state.hasKey) this.board?.hidePropItem(panel.spot);
    for (const t of this.map?.burnables ?? []) {
      if (!this.burned().has(t.id)) continue;
      const machine = this.machineOf(t);
      if (machine) this.lightMachine(machine, t);
      else this.board?.ignite(t.id, t.hexes);
      this.sound.ignite(t.id, t.hexes, !!t.inspect);
    }
    this.refreshVision();
    this.notice.set(null);
    this.rollSeq++;
    this.rollKeys.set([]);
  }

  // ---------- saves (ver `save-game.ts`) ----------

  /** A partida agora, num formato que vai para o `sessionStorage`. Só no começo de uma vez. */
  private snapshot(): SaveState | null {
    const map = this.map;
    if (!map) return null;
    return {
      version: SAVE_VERSION,
      savedAt: Date.now(),
      mapId: map.id,
      mapName: map.name,
      round: this.round(),
      activeName: this.active().name,
      roster: {
        points: Object.fromEntries(CHARACTERS.map((c) => [c.id, this.roster.spent(c.id)])),
        captain: this.roster.captain(),
      },
      core: this.core(),
    };
  }

  private autosave(): void {
    const state = this.snapshot();
    if (state) this.saves.write('auto', state);
  }

  /** O save pedido na URL (`?save=auto` ou `?save=2`). */
  private saveFromUrl(): SaveState | null {
    const raw = this.route.snapshot.queryParamMap.get('save');
    if (!raw) return null;
    const id: SaveId = raw === 'auto' ? 'auto' : Number(raw);
    return id === 'auto' || (Number.isInteger(id) && id >= 1 && id <= SLOT_COUNT) ? this.saves.read(id) : null;
  }

  /** Remonta a partida do save (sem a abertura da missão) e começa a vez de quem estava nela. */
  private applySave(s: SaveState): void {
    this.roster.confirm(s.roster.points, s.roster.captain);
    // o motor volta inteiro (a escalação acima já vale para a partida nova de referência)
    this.resetMatch(restoreCore(s.core, this.freshState()));
    this.phase.set('rolling');
    this.say(`Save carregado · turno ${this.round()}, vez de ${this.active().name}`, 'info');
    this.startTurn();
  }

  /** Menu: copia o estado do começo do turno atual (o automático) para um slot (já confirmado). */
  protected saveToSlot(slot: number): void {
    const state = this.saves.read('auto') ?? this.snapshot();
    const ok = !!state && state.mapId === this.map?.id && this.saves.write(slot, { ...state, savedAt: Date.now() });
    this.sound.play(ok ? 'ui.confirmar' : 'ui.hex');
    this.say(ok ? `Salvo no slot ${slot} · começo do turno ${state!.round}` : 'Não deu para salvar neste navegador', ok ? 'info' : 'alert');
  }

  /** Carrega um save: no mesmo mapa, aqui; em outro, abre a partida lá com `?save=`. */
  protected loadSave(id: SaveId): void {
    const state = this.saves.read(id);
    if (!state) return;
    this.closeMenu();
    if (state.mapId === this.map?.id) {
      this.applySave(state);
      return;
    }
    void this.router
      .navigateByUrl('/', { skipLocationChange: true })
      .then(() => this.router.navigate(['/jogo', state.mapId], { queryParams: { save: id } }));
  }

  /** Menu, Novo jogo (já confirmado): apaga o automático (os slots ficam) e volta para a escolha da missão. */
  protected newGame(): void {
    this.saves.clear('auto');
    this.router.navigate(['/']);
  }

  // ---------- casos de teste (ver `test-cases.ts`) ----------

  /** Escolhido no menu: no mesmo mapa, carrega aqui; em outro, abre a partida lá com `?caso=`. */
  protected loadTestCase(testCase: TestCase): void {
    this.closeMenu();
    if (testCase.mapId === this.map?.id) {
      void this.runTestCase(testCase);
      return;
    }
    // a rota é a mesma: passa pela tela inicial para a partida ser montada de novo
    void this.router
      .navigateByUrl('/', { skipLocationChange: true })
      .then(() => this.router.navigate(['/jogo', testCase.mapId], { queryParams: { caso: testCase.id } }));
  }

  /** Recomeça a partida já na situação do caso e dispara o que ele começa. */
  private async runTestCase(testCase: TestCase): Promise<void> {
    // a partida já começa na situação do caso (agentes e inimigos no lugar, a vez, a chave)
    const fresh = testCaseStart(this.freshState(), testCase);
    // a perseguição já em curso: sem carimbo nem iniciativa, o agente corre atrás dele
    const running = testCaseChase(fresh, testCase, this.world());
    const chase = !!running;
    const start = testCase.start;
    this.resetMatch(running ?? fresh, chase);
    const epoch = this.epoch;
    const active = this.active();
    this.focusedId.set(active.id);
    this.board?.setActive(active.id);
    this.board?.focus(active.id);
    this.board?.setSelected(null);
    this.board?.setReachable([]);
    this.say(testCase.name, 'info');
    if (start.kind === 'targets') {
      // dois fugindo: o turno inimigo abre com a escolha de alvo (ver `resolveTargetChoices`)
      await this.wait(600);
      if (!this.destroyed && this.epoch === epoch && this.driver instanceof LocalDriver) this.driver.beginEnemyTurn();
      return;
    }
    if (!chase) return this.startTurn();
    this.phase.set('chase');
    // acabou a corrida: a vez passa
    this.flow?.onChaseEnd(() => {
      this.phase.set('ending');
      if (!this.actingEnemies().length) this.announceIfOver();
      void this.act({ type: 'endTurn' });
    });
    this.flow?.checkWait();
  }

  // ---------- cooperativo (ver `docs/multiplayer.md`) ----------

  private openingShown = false;

  /** O estado inteiro chegou do servidor (começo, volta, ressincronização): redesenha sem animar. */
  private redraw(state: GameState, rolled: boolean): void {
    this.resetMatch(state, rolled);
    if (state.over) {
      this.phase.set('over');
      this.debrief.set('over');
      this.board?.setActive(null);
      return;
    }
    if (state.talk) {
      // voltou no meio de uma conversa: o close-up reabre (só de leitura, se não é comigo)
      this.focusedId.set(this.active().id);
      this.board?.setActive(this.active().id);
      this.phase.set(this.canAct() ? 'ending' : 'watching');
      void this.openTalk(this.enemy(state.talk.enemy)!, this.epoch, this.canAct());
      return;
    }
    if (state.enemyTurn || state.arrest || state.chase) {
      this.phase.set(state.enemyTurn ? 'enemy' : 'chase');
      this.board?.setActive(state.enemyTurn ? null : this.active().id);
      this.flow?.checkWait();
      return;
    }
    // o começo da partida: a abertura da missão para cada um (a vez começa quando ela fecha)
    const opening = state.turn === 1 && !this.openingShown;
    this.openingShown = true;
    if (!rolled) {
      if (!opening || !this.playIntro(() => this.startTurn())) this.startTurn();
      return;
    }
    const active = this.active();
    this.focusedId.set(active.id);
    this.board?.setActive(active.id);
    this.board?.focus(active.id);
    this.dice.set([...state.dice]);
    this.beginChoosing();
  }

  /** Volta à tela inicial (sala encerrada, sem sessão, ou saiu). */
  protected goHome(): void {
    void this.router.navigate(['/']);
  }

  /** O relatório final: Voltar ao início (no cooperativo, sai da sala, que acabou). */
  protected exit(): void {
    this.match.leave();
    this.router.navigate(['/']);
  }

  protected positionOf(id: string): HexCoord | undefined {
    return this.positions().get(id);
  }

  protected hexColor(c: Character): string {
    return '#' + c.color.toString(16).padStart(6, '0');
  }

  // ---------- entrada: teclado e controle (ver `game/input.ts`) ----------

  /**
   * Os modos da partida que respondem à entrada, de cima para baixo: a primeira camada ativa
   * decide. Uma camada `modal` segura tudo (o que ela não usa não passa para as de baixo); as
   * outras deixam passar o que não usam. `ownsEnter`: responde ao Enter/Espaço mesmo com um botão
   * em foco.
   *
   * A lista inteira é **um** escopo do `InputService` (nível `screen`). Os painéis que são
   * componentes (menu de pausa, lousa, abertura, relatório, fichas da porta, do avião e do
   * "Perseguir?") têm o
   * próprio escopo, acima deste, e tratam a própria entrada.
   *
   * ✕ confirma · ○ cancela · □ aborda · △ passa a vez · L1/R1 trocam o personagem em foco ·
   * touchpad/R3 voltam para quem está na vez · Options mostra os comandos.
   */
  private readonly inputLayers: readonly InputLayer[] = [
    {
      // Modo Corrida: direções trocam de faixa, pulam e deslizam; ✕/Enter pula, ○/Esc desliza
      // (o resto, como o □ da corrida, passa adiante)
      name: 'runner',
      ownsEnter: true,
      active: () => !!this.runner && this.runnerOn(),
      handle: (cmd) => {
        const runner = this.runner!;
        const side = sideways(cmd);
        const vert = upDown(cmd);
        if (side) runner.input(side < 0 ? 'left' : 'right');
        else if (vert) runner.input(vert < 0 ? 'up' : 'down');
        else if (pressed(cmd, 'confirm')) runner.input('up');
        else if (pressed(cmd, 'cancel')) runner.input('down');
        else return false;
        return true;
      },
    },
    {
      // escolha de alvo: esquerda/direita olham (no teclado, de novo confirmam); ✕ confirma, ○ cancela
      name: 'target',
      modal: true,
      ownsEnter: true,
      active: () => !!this.targetPrompt(),
      handle: (cmd) => {
        const side = sideways(cmd);
        if (side) this.targetSide(side < 0 ? 'esquerda' : 'direita', cmd.from === 'key');
        else if (pressed(cmd, 'confirm')) this.targetConfirm();
        else if (pressed(cmd, 'cancel')) this.targetCancel();
        else return false;
        return true;
      },
    },
    {
      // perseguição correndo: □ (ou C) dá o gás
      name: 'chase',
      modal: true,
      active: () => !!this.chaseHud() || !!this.chaseSprint(),
      handle: (cmd) => {
        if (!pressed(cmd, 'approach')) return false;
        this.sprint();
        return true;
      },
    },
    {
      // interrogatório: cima/baixo escolhem o cartão, ✕ pergunta e ○ encerra
      name: 'interrogation',
      modal: true,
      active: () => !!this.interrogation(),
      handle: (cmd) => {
        const open = this.openQuestions();
        const vert = upDown(cmd);
        if (vert && open.length) this.questionPick.update((i) => (i + (vert > 0 ? 1 : open.length - 1)) % open.length);
        else if (pressed(cmd, 'confirm') && open.length) void this.ask(open[Math.min(this.questionPick(), open.length - 1)].key);
        else if (pressed(cmd, 'cancel')) this.endInterrogation();
        else if (pressed(cmd, 'help')) this.padHelp.update((v) => !v);
        else return false;
        return true;
      },
    },
    {
      // cena do arrombamento (as fichas da porta saíram): só o Confirmar da ficha do d20. Com as
      // fichas na tela, quem responde é o escopo delas (ui/action-sheet)
      name: 'door',
      modal: true,
      active: () => this.phase() === 'door',
      handle: (cmd) => {
        if (!this.breakInCine() || !pressed(cmd, 'confirm') || !this.waitingCheck()) return false;
        this.closeCheck();
        return true;
      },
    },
    {
      // dentro do avião: ✕ pega a peça que está na vista, ○ sai; os lados deslizam a vista
      name: 'cabin',
      modal: true,
      active: () => this.phase() === 'cabin',
      handle: (cmd) => {
        if (cmd.type === 'dir') {
          if (!cmd.x || !this.cabinInside()) return false;
          this.board?.panCabinSide(cmd.x > 0 ? 1 : -1);
        } else if (pressed(cmd, 'cancel')) {
          if (this.cabinMachine()) this.leaveMachine();
          else this.leavePlane();
        } else if (pressed(cmd, 'confirm') && this.cabinMachine()) this.machineCabBurn();
        else if (pressed(cmd, 'confirm')) {
          const inView = this.board?.cabinItemInView();
          if (inView) this.takeCabin(inView);
          else this.tapCabin('other');
        } else return false;
        return true;
      },
    },
    {
      // zoom num móvel: ✕ pega a peça (pega, fecha), ○/Esc fecha; Options mostra os comandos
      name: 'prop',
      modal: true,
      active: () => !!this.prop(),
      handle: (cmd) => {
        if (pressed(cmd, 'cancel')) this.closeProp();
        else if (pressed(cmd, 'confirm')) {
          if (this.prop()!.taken) this.closeProp();
          else this.takeProp();
        } else if (pressed(cmd, 'help')) this.padHelp.update((v) => !v);
        else return false;
        return true;
      },
    },
    {
      // o tabuleiro: só o controle por enquanto (o cursor só aparece com controle conectado)
      name: 'board',
      active: () => true,
      handle: (cmd) => (cmd.from === 'pad' ? (cmd.type === 'dir' ? this.boardDir(cmd) : this.boardPress(cmd.action)) : false),
    },
  ];

  /** Passa o comando pelas camadas. Devolve se alguém usou. */
  private handleInput(cmd: InputCmd): boolean {
    const native = nativeConfirm(cmd);
    for (const layer of this.inputLayers) {
      if (!layer.active()) continue;
      if (native && !layer.ownsEnter) return false;
      if (layer.handle(cmd)) return true;
      if (layer.modal) return false;
    }
    return false;
  }

  /** Ações do controle no tabuleiro (sem nenhuma camada por cima). */
  private boardPress(action: InputAction): boolean {
    const choosing = this.phase() === 'moving-choice';
    switch (action) {
      case 'confirm':
        if (this.waitingCheck()) this.closeCheck();
        else if (this.phase() === 'rolling') this.confirmRoll();
        else if (this.approaching()) { const t = this.tablet(); if (t) t.press(); else this.confirmApproach(); }
        else if (this.burning()) this.confirmBurn();
        else if (this.grouping()) void this.confirmGrouping();
        else if (this.viewingOther()) this.focusCharacter(this.active().id);
        else if (choosing && this.selected()) void this.confirm();
        else this.focusUnitUnderCursor();
        return true;
      case 'cancel':
        if (this.approaching()) { const t = this.tablet(); if (t) t.cancel(); else this.cancelApproach(); }
        else if (this.burning()) this.cancelBurn();
        else if (this.grouping()) this.cancelGrouping();
        else if (this.viewingOther()) this.focusCharacter(this.active().id);
        else if (this.selected()) {
          this.cancel();
          this.placeCursor(this.positions().get(this.active().id));
        }
        return true;
      case 'approach':
        // □ abre o modo de abordagem (de novo, cancela);
        // sem ninguém no raio, queima o alvo ou inspeciona o móvel percebido ao lado
        if (this.approaching()) { const t = this.tablet(); if (t) t.cancel(); else this.cancelApproach(); }
        else if (this.burning()) this.cancelBurn();
        else if (this.grouping()) return true;
        else if (this.canApproach()) this.startApproach();
        else if (this.burnable()) this.startBurn();
        else if (this.nearPlane()) this.openPlaneMenu();
        else if (this.nearPanel()) void this.openProp('keys');
        else if (this.inspectable()) void this.openProp(this.inspectable()!);
        else if (this.canTalk()) void this.startInterrogation();
        else if (this.nearDoor()) this.openDoorMenu();
        return true;
      case 'endMission':
        this.openDebrief();
        return true;
      case 'group':
        // Share: agrupa (ou desagrupa) a equipe
        if (this.grouping()) this.cancelGrouping();
        else if (this.group().size) this.ungroup();
        else this.startGrouping();
        return true;
      case 'endTurn':
        if (choosing && !this.approaching() && !this.burning()) this.endTurn();
        return true;
      case 'prev':
      case 'next': {
        if (this.phase() === 'enemy' || this.phase() === 'chase') return true;
        const ids = CHARACTERS.map((c) => c.id);
        const i = ids.indexOf(this.focusedId());
        this.focusCharacter(ids[(i + (action === 'next' ? 1 : ids.length - 1)) % ids.length]);
        return true;
      }
      case 'recenter':
        if (this.phase() !== 'enemy') this.focusCharacter(this.active().id);
        return true;
      case 'help':
        this.padHelp.update((v) => !v);
        return true;
    }
  }

  /** Anda o cursor um hexágono; sobre um destino alcançável, já mostra o caminho (como o 1º toque). */
  private boardDir(dir: Stick): boolean {
    const map = this.map;
    if (!map || !this.board || this.phase() === 'enemy' || this.phase() === 'chase' || this.approaching() || this.burning()) return false;
    const from = this.cursor() ?? this.positions().get(this.active().id);
    if (!from) return false;
    const next = neighborToward(from, dir);
    if (!this.area.has(next)) return false;
    this.cursor.set(next);
    this.board.keepInView(next);
    if (this.phase() !== 'moving-choice') return true;
    if (this.viewingOther()) {
      this.focusedId.set(this.active().id);
      this.board.focus(this.active().id, false);
    }
    if (this.grouping()) {
      this.pickRally(next, false);
      return true;
    }
    this.selected.set(this.destinations().has(hexKey(next)) ? next : null);
    this.board.setSelected(this.selected(), this.selectedPath());
    return true;
  }

  /** Analógico direito move a câmera; R2 aproxima e L2 afasta. */
  private padFrame(dt: number, state: PadState): void {
    if (!this.board || this.intro() || this.menuOpen()) return;
    const r = deadzone(state.right);
    if (r.x || r.y) this.board.panBy(r.x * dt * 9, r.y * dt * 9);
    const zoom = state.buttons.l2 - state.buttons.r2;
    if (Math.abs(zoom) > 0.1) this.board.zoomBy(Math.exp(zoom * dt * 1.6));
  }

  /** ✕ sobre um agente (que não é destino) mostra aquele agente. */
  private focusUnitUnderCursor(): void {
    const c = this.cursor();
    const who = c && [...this.positions()].find(([, h]) => sameHex(h, c))?.[0];
    if (who) this.focusCharacter(who);
  }

  private placeCursor(hex: HexCoord | undefined): void {
    if (hex) this.cursor.set({ ...hex });
  }

  // ---------- auxiliares ----------

  private refreshBoard(): void {
    this.board?.setReachable(this.destinations());
    this.board?.setSelected(this.selected(), this.selectedPath());
  }

  private enemy(id: string): EnemyState | undefined {
    return this.enemies().find((e) => e.id === id);
  }

  /** Inimigos que ocupam hexágono (inclusive rendidos). */
  private onBoardEnemies(): EnemyState[] {
    return this.enemies().filter(onBoard);
  }

  /** Inimigos que ainda agem no turno inimigo. */
  private actingEnemies(): EnemyState[] {
    return this.enemies().filter(canAct);
  }

  /** Quando não sobra ninguém agindo, mostra o resultado da missão. */
  private announceIfOver(): void {
    if (this.actingEnemies().length || !this.knownEnemies().length) return;
    const { surrendered, fled } = this.enemyCounts();
    this.say(
      `Fim da abordagem: ${surrendered} ${surrendered === 1 ? 'rendido' : 'rendidos'}, ${fled} ${fled === 1 ? 'fugiu' : 'fugiram'}`,
      'info',
    );
  }

  /** O que é fixo no mapa, como o motor e as intenções precisam (as portas vêm do estado). */
  private worldMap?: MatchWorld;
  private world(): MatchWorld {
    return (this.worldMap ??= this.map
      ? buildWorld(this.map)
      : { mapId: '', area: this.area, blocked: new Set(), lowCover: new Set(), roomWalls: new Set(), structures: [], mapDoors: [], chase: false, burnables: [], hidden: [], keyPanel: null, objectives: [], machines: [] });
  }

  /** Pinta no tabuleiro o que os inimigos em patrulha enxergam. */
  private refreshVision(): void {
    const map = this.map;
    if (!map) return;
    const view = this.enemyView;
    const keys = this.enemies()
      .map((e) => (view && e.id === view.id ? { ...e, ...view } : e))
      .filter((e) => e.status === 'patrol')
      .flatMap((e) =>
        visionHexes(
          e,
          this.area,
          this.walls(),
          visionRangeOf(e, e.id === this.lookingUp),
          ENEMY_RULES.visionAngle,
          this.lowCover,
        ).map(hexKey),
      );
    this.board?.setVision(keys);
  }

  // ---------- som ----------

  /** Passos do agente ao chegar num hexágono: duas pisadas por hexágono, na corrida. */
  private agentSteps(hex: HexCoord, together: boolean): void {
    if (!this.map) return;
    const surface = surfaceAt(this.map, hex);
    const gain = together ? 1.15 : 1;
    this.sound.step(surface, { gain });
    this.sound.step(surface, { gain: gain * 0.85, delay: SECONDS_PER_HEX / 2 });
  }

  /** Passos de galocha do inimigo (de longe, mais baixos; debaixo de telhado, abafados e só de perto). */
  private enemySteps(hex: HexCoord, speed: number, hidden = false): void {
    if (!this.map) return;
    const surface = surfaceAt(this.map, hex);
    const opts = { boot: 'galocha' as const, at: hex, hidden, gain: speed > 1 ? 1 : 0.7 };
    this.sound.step(surface, opts);
    if (!hidden) this.sound.step(surface, { ...opts, gain: opts.gain * 0.85, delay: SECONDS_PER_HEX / speed / 2 });
  }

  /** Resultado de um d20 que o jogador vê (o do interrogatório é escondido e não passa por aqui). */
  private checkSound(result: number, pass: boolean): void {
    this.sound.play(result === 20 && pass ? 'teste.20' : pass ? 'teste.passou' : 'teste.falhou');
  }

  private say(text: string, tone: 'alert' | 'info'): void {
    this.notice.set({ text, tone });
    clearTimeout(this.noticeTimer);
    if (!this.noticeHolds()) this.noticeTimer = setTimeout(() => this.notice.set(null), 2600);
  }

  private wait(ms: number): Promise<void> {
    return new Promise((r) => this.later(reducedMotion() ? Math.min(ms, 150) : ms, r));
  }

  /** O começo da partida neste mapa com a escalação da ficha (o mesmo que o servidor monta). */
  private freshState(): GameState {
    const points = Object.fromEntries(TEAM.map((id) => [id, this.roster.spent(id)]));
    return this.map ? initialMatchState(this.map, points, this.roster.captain()) : initialMatchState({ ...findMap('aeroporto')!, enemies: [] });
  }

  /**
   * Única entrada do estado que a tela mostra: confere a ação (que veio numa leva) e aplica, na
   * hora em que ela aparece na animação.
   */
  private dispatch(action: GameAction): boolean {
    const why = validateAction(this.core(), action);
    if (why) {
      console.error(`Ação recusada (${action.type}): ${why}`);
      return false;
    }
    this.core.update((s) => applyAction(s, action));
    this.flow?.applied(action);
    return true;
  }

  private later(ms: number, fn: () => void): void {
    this.timers.push(setTimeout(fn, ms));
  }

  private clearTimers(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    // o fósforo vive de timers: sem eles, não sobra overlay nem câmera fechada
    this.matchFx.set(null);
    this.board?.setGroupClose(1, true);
  }
}
