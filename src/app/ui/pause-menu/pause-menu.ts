import { Component, DestroyRef, ElementRef, computed, inject, input, model, output, signal } from '@angular/core';
import type { HexBoard } from '../../game/hex-board';
import { Haptics, SETTLE_PATTERN } from '../../game/haptics';
import { pressed } from '../../game/input';
import { inputScope } from '../../game/input.service';
import { RENDER_PROFILES, RenderMode, RenderSettings } from '../../game/render-settings';
import { resetHints, writeCurveArrow } from '../../game/runner-coach';
import { SaveGames, SaveId, savedAtLabel } from '../../game/save-game';
import { Sound } from '../../game/sound.service';
import { LESSONS, LessonId } from '../../game/tactical-board';
import { TEST_CASES, TestCase } from '../../game/test-cases';

/** Páginas do menu de pausa (cada uma é uma lista nova). */
export type MenuPage =
  | 'root'
  | 'saves'
  | 'settings'
  | 'performance'
  | 'sound'
  | 'vibration'
  | 'accessibility'
  | 'tutorials'
  | 'debug'
  | 'test-cases';

/** "Voltar" de cada página; a raiz não tem pai (fecha o menu). */
const MENU_PARENT: Record<MenuPage, MenuPage | null> = {
  root: null,
  saves: 'root',
  settings: 'root',
  performance: 'settings',
  sound: 'settings',
  vibration: 'settings',
  accessibility: 'settings',
  tutorials: 'root',
  debug: 'root',
  'test-cases': 'debug',
};

const MENU_TITLES: Record<MenuPage, string> = {
  root: 'Pausa',
  saves: 'Saves',
  settings: 'Configurações',
  performance: 'Performance',
  sound: 'Sons',
  vibration: 'Vibração',
  accessibility: 'Acessibilidade',
  tutorials: 'Tutoriais',
  debug: 'Debug',
  'test-cases': 'Casos de teste',
};

export type RenderStats = ReturnType<HexBoard['renderStats']>;

/**
 * Menu de pausa da partida: tela cheia, fundo sólido; cada item com › abre uma lista nova e
 * "Voltar" sobe um nível (Esc e ○ também, via `back()`). Raiz: Saves, Configurações
 * (Performance, Sons, Vibração, Acessibilidade), Tutoriais, Debug (Casos de teste) e a saída.
 *
 * As preferências (render, som, vibração, seta nas curvas) o menu grava sozinho; o que mexe na
 * partida (salvar, carregar, recomeçar, sair) sai como evento para a tela do jogo decidir.
 * Ações destrutivas pedem um segundo toque (o "armado" fica aqui dentro).
 *
 * Entrada: o menu é o escopo mais alto (`overlay`) enquanto está aberto. ○/Esc volta um nível
 * (na raiz, fecha); ✕ aperta o item em foco; cima/baixo andam pela lista.
 */
@Component({
  selector: 'app-pause-menu',
  templateUrl: './pause-menu.html',
  styleUrls: ['../hud/hud-base.css', './pause-menu.css'],
})
export class PauseMenu {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly saves = inject(SaveGames);
  private readonly renderSettings = inject(RenderSettings);
  private readonly sound = inject(Sound);
  private readonly haptics = inject(Haptics);

  /** Nome da operação (acima do título, na raiz). */
  readonly opName = input('');
  /** Símbolo do botão do controle para "voltar" (vazio sem controle). */
  readonly backGlyph = input('');
  /** A fase tem abertura (mostra "Rever objetivos da missão"). */
  readonly hasIntro = input(false);
  /** Cooperativo: sem saves, sem recomeçar, sem casos de teste; "Sair" sai da sala. */
  readonly online = input(false);
  /** Números do carregamento (Performance); lido a cada 250 ms enquanto o menu está aberto. */
  readonly statsSource = input<() => RenderStats | null>(() => null);
  /** Acessibilidade: seta piscando nas curvas do Modo Corrida (persistida aqui). */
  readonly curveArrow = model(false);

  /** "Continuar" ou "Voltar" na raiz. */
  readonly resume = output<void>();
  readonly restart = output<void>();
  readonly replayIntro = output<void>();
  readonly reviewLesson = output<LessonId>();
  /** Salvar no slot (já confirmado, se ele estava cheio). */
  readonly saveTo = output<number>();
  readonly load = output<SaveId>();
  /** "Novo jogo" confirmado (segundo toque). */
  readonly newGame = output<void>();
  /** "Voltar ao menu principal" confirmado (segundo toque). */
  readonly quit = output<void>();
  readonly loadTestCase = output<TestCase>();

  protected readonly page = signal<MenuPage>('root');
  protected readonly title = computed(() => MENU_TITLES[this.page()]);
  /** Acima do título: a página de onde se veio (na raiz, a operação). */
  protected readonly kicker = computed(() => {
    const parent = MENU_PARENT[this.page()];
    return parent ? MENU_TITLES[parent] : `Op. ${this.opName()}`;
  });

  protected readonly lessons = LESSONS;
  protected readonly testCases = TEST_CASES;
  protected readonly savesSupported = this.saves.supported;
  protected readonly saveList = computed(() => this.saves.summaries());
  protected readonly savedAtLabel = savedAtLabel;
  protected readonly renderMode = this.renderSettings.mode;
  protected readonly renderProfiles = Object.values(RENDER_PROFILES);
  protected readonly renderStats = signal<RenderStats | null>(null);
  protected readonly soundSupported = this.sound.supported;
  protected readonly soundOn = this.sound.enabled;
  protected readonly vibrationSupported = this.haptics.supported;
  protected readonly vibration = this.haptics.enabled;
  /** "Gestos da corrida" tocado: as setas voltam na próxima perseguição. */
  protected readonly hintsReset = signal(false);

  /** Slot cheio tocado uma vez em "Salvar": o segundo toque sobrescreve. */
  protected readonly overwriteArmed = signal<number | null>(null);
  /** "Novo jogo" tocado uma vez: o segundo toque apaga o automático e volta ao início. */
  protected readonly newGameArmed = signal(false);
  /** "Voltar ao menu principal" tocado uma vez: o segundo toque sai da partida. */
  protected readonly quitArmed = signal(false);

  constructor() {
    const tick = () => this.renderStats.set(this.statsSource()());
    queueMicrotask(tick);
    const ticker = setInterval(tick, 250);
    inject(DestroyRef).onDestroy(() => clearInterval(ticker));
    inputScope({
      name: 'menu de pausa',
      level: 'overlay',
      handle: (cmd) => {
        if (pressed(cmd, 'cancel')) this.back();
        else if (pressed(cmd, 'confirm')) this.press();
        else if (cmd.type === 'dir' && cmd.y) this.stepFocus(cmd.y < 0 ? -1 : 1);
        else return false;
        return true;
      },
    });
  }

  /** "Voltar": sobe um nível; na raiz, volta ao jogo. */
  protected back(): void {
    const parent = MENU_PARENT[this.page()];
    if (!parent) {
      this.resume.emit();
      return;
    }
    this.disarm();
    this.page.set(parent);
    this.focusFirst();
  }

  /** Passa o foco para o item de cima/baixo (dá a volta nas pontas). */
  private stepFocus(step: 1 | -1): void {
    const items = this.items('button:not(:disabled), input:not(:disabled)');
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[i < 0 ? (step > 0 ? 0 : items.length - 1) : (i + step + items.length) % items.length].focus();
  }

  /** ✕: aperta o item em foco; sem foco no menu, foca o primeiro. */
  private press(): void {
    const el = document.activeElement as HTMLElement | null;
    if (el && this.host.nativeElement.contains(el)) el.click();
    else this.stepFocus(1);
  }

  /** Abre uma página do menu (um item com ›). */
  protected open(page: MenuPage): void {
    this.disarm();
    if (page === 'tutorials') this.hintsReset.set(false);
    this.page.set(page);
    this.sound.play('ui.hex');
    this.focusFirst();
  }

  protected saveToSlot(slot: number): void {
    const filled = !!this.saveList().slots.find((x) => x.slot === slot)?.save;
    if (filled && this.overwriteArmed() !== slot) {
      this.overwriteArmed.set(slot);
      return;
    }
    this.overwriteArmed.set(null);
    this.saveTo.emit(slot);
  }

  protected confirmNewGame(): void {
    if (!this.newGameArmed()) this.newGameArmed.set(true);
    else this.newGame.emit();
  }

  protected confirmQuit(): void {
    if (!this.quitArmed()) this.quitArmed.set(true);
    else this.quit.emit();
  }

  protected setRenderMode(mode: RenderMode): void {
    this.renderSettings.set(mode);
  }

  protected setSound(on: boolean): void {
    this.sound.setEnabled(on);
    if (on) this.sound.play('ui.confirmar');
  }

  protected setVibration(on: boolean): void {
    this.haptics.setEnabled(on);
    if (on) this.haptics.vibrate(SETTLE_PATTERN);
  }

  protected setCurveArrow(on: boolean): void {
    this.curveArrow.set(on);
    writeCurveArrow(on);
  }

  protected replayRunnerHints(): void {
    resetHints();
    this.hintsReset.set(true);
  }

  private disarm(): void {
    this.overwriteArmed.set(null);
    this.newGameArmed.set(false);
    this.quitArmed.set(false);
  }

  /** Põe o foco no primeiro item da página nova (teclado e leitor de tela seguem a lista). */
  private focusFirst(): void {
    setTimeout(() => this.items('.menu-list button, .menu-list input')[0]?.focus());
  }

  private items(selector: string): HTMLElement[] {
    return [...this.host.nativeElement.querySelectorAll<HTMLElement>(selector)];
  }
}
