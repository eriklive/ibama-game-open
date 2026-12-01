import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, output } from '@angular/core';
import { PadAction } from '../../game/gamepad';
import { pressed } from '../../game/input';
import { inputScope } from '../../game/input.service';
import { BackButton } from '../back-button/back-button';

/** Uma ficha de ação (uma linha do menu). */
export interface SheetOption {
  /** Identifica a ficha no `(pick)` e no `data-testid` (`<testId>-<id>`). */
  id: string;
  name: string;
  /** Linha de baixo: o que precisa e o porquê. */
  note: string;
  /** Cor da linha de baixo (e do d20): `free` verde, `never` vermelho. */
  tone: 'need' | 'free' | 'never';
  /** Rola o d20: o dado aparece com `need` (ou ✕ quando `tone` é `never`). */
  rolls: boolean;
  /** O que vai escrito no d20: o valor a tirar (`12`) ou a chance (`"65%"`). */
  need?: number | string | null;
  /** Custo no cantinho ("1 mov."). */
  cost?: string;
  disabled?: boolean;
  /** Bloqueada por ora: continua tocável para dar o aviso, mas aparece com cadeado. */
  locked?: boolean;
  /** Texto para leitor de tela. */
  label: string;
  /** Ação do controle que aperta esta ficha (a tela procura a ficha pelo botão). */
  button?: PadAction;
  /** Símbolo do botão, já resolvido para o controle conectado (vazio sem controle). */
  glyph?: string;
}

/** Carimbo de estado na ficha: `ok` verde, `alert` vermelho, `blocked` vermelho duplo. */
export interface SheetState {
  text: string;
  tone: 'ok' | 'neutral' | 'alert' | 'blocked';
}

/** Aviso preso embaixo das fichas. */
export interface SheetNotice {
  text: string;
  tone: 'alert' | 'info';
}

/** Inclinação de cada ficha, na ordem (a de voltar vem depois das outras). */
const TILTS = ['-1deg', '.8deg', '-.6deg', '.5deg', '-.8deg'];

/**
 * Fichas de ação na direita da tela (menu da porta, menu do avião, carimbo "Perseguir?"): o título na fita, um carimbo
 * de estado, as fichas (com d20, cadeado e custo) e o **Voltar** vermelho. Onde fica na tela é da
 * tela do jogo (que lê o espaço ocupado em `(space)`); o aviso, quando há, fica embaixo
 * das fichas (`notice`).
 */
@Component({
  selector: 'app-action-sheet',
  imports: [BackButton],
  templateUrl: './action-sheet.html',
  styleUrls: ['../hud/hud-base.css', './action-sheet.css'],
})
export class ActionSheet {
  /** Prefixo dos `data-testid` (`door` → `door-sheet`, `door-state`, `door-back`…). */
  readonly testId = input.required<string>();
  /** Nome da ficha para leitor de tela ("Ações da porta"). */
  readonly ariaLabel = input.required<string>();
  /** Linha de cima da fita ("Porta · Helena"). */
  readonly kicker = input('');
  readonly title = input.required<string>();
  readonly state = input<SheetState | null>(null);
  /** Bilhete a caneta acima das fichas (some com `null`). */
  readonly memo = input<string | null>(null);
  readonly options = input.required<readonly SheetOption[]>();
  /** Aviso embaixo das fichas (o resultado de uma ação, "a porta está trancada"…). */
  readonly notice = input<SheetNotice | null>(null);
  /**
   * Mostra o **Voltar** vermelho no fim. Sem ele (o carimbo "Perseguir?"), ○/Esc aperta a ficha
   * cujo botão é o `cancel` ("Deixar fugir").
   */
  readonly showBack = input(true);
  readonly backDisabled = input(false);
  readonly backGlyph = input('');

  readonly pick = output<string>();
  readonly back = output<void>();
  /**
   * Quanto a ficha tampa da direita da tela, em px (largura + margem): sai ao aparecer e a cada
   * mudança de tamanho. A tela usa para afastar a câmera e o aviso, sem repetir o CSS.
   */
  readonly space = output<number>();

  protected readonly tilts = TILTS;

  constructor() {
    // entrada: ○/Esc volta; no controle, cada ficha pelo seu botão (o teclado não aperta fichas:
    // um Enter solto chutaria a porta). Aberta, segura o resto
    inputScope({
      name: 'fichas de ação',
      level: 'modal',
      handle: (cmd) => {
        if (pressed(cmd, 'cancel') && this.showBack()) {
          if (!this.backDisabled()) this.back.emit();
          return true;
        }
        if (pressed(cmd, 'cancel')) {
          const out = this.options().find((o) => o.button === 'cancel' && !o.disabled);
          if (out) this.pick.emit(out.id);
          return !!out;
        }
        if (cmd.from !== 'pad' || cmd.type !== 'press') return false;
        const option = this.options().find((o) => o.button === cmd.action);
        if (!option || option.disabled) return false;
        this.pick.emit(option.id);
        return true;
      },
    });
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    const measure = () => {
      const parent = host.offsetParent as HTMLElement | null;
      if (parent) this.space.emit(Math.max(0, parent.clientWidth - host.offsetLeft));
    };
    afterNextRender(() => {
      const observer = new ResizeObserver(measure);
      observer.observe(host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
