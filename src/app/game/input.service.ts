import { DestroyRef, Injectable, inject } from '@angular/core';
import { PadState } from './gamepad';
import { GamepadService } from './gamepad.service';
import { InputCmd, keyCmd, nativeConfirm, padCmd, padDirCmd } from './input';

/**
 * Nível de um escopo de entrada: decide quem ouve primeiro.
 * - `overlay`: por cima de tudo (o menu de pausa).
 * - `modal`: um painel aberto na frente da tela (lousa, abertura, relatório, fichas de ação).
 * - `screen`: a tela da rota e os modos dela (tabuleiro, perseguição, interrogatório…).
 */
export type InputLevel = 'overlay' | 'modal' | 'screen';

const RANK: Record<InputLevel, number> = { overlay: 3, modal: 2, screen: 1 };

/** Quem quer ouvir a entrada enquanto está na tela. */
export interface InputScope {
  /** Para quem lê (e para depurar). */
  readonly name: string;
  readonly level: InputLevel;
  /** Usou o comando? */
  handle(cmd: InputCmd): boolean;
  /** Ouvindo agora (padrão: sempre, enquanto registrado). */
  active?(): boolean;
  /**
   * Deixa passar para os escopos de baixo o que não usa. Padrão: não (segura tudo), que é o que
   * um painel aberto quer.
   */
  passThrough?: boolean;
  /** Responde ao Enter/Espaço mesmo com um botão em foco (senão o botão é que responde). */
  ownsEnter?: boolean;
  /** Todo quadro, com o controle (câmera no analógico, zoom nos gatilhos). */
  frame?(dt: number, state: PadState): void;
}

interface Entry {
  scope: InputScope;
  seq: number;
}

/** Há um botão (ou campo) em foco: Enter/Espaço são dele. */
const focusedControl = (): boolean =>
  typeof document !== 'undefined' &&
  !!document.activeElement?.closest('button, input, select, textarea, a[href]');

/**
 * A entrada do app num lugar só: lê o teclado e o controle, traduz para `InputCmd` e entrega aos
 * escopos registrados, do mais alto para o mais baixo (nível; no mesmo nível, o mais novo
 * primeiro). Os controles só emitem: quem decide o que um comando faz é o escopo de quem está
 * na tela, que se registra ao aparecer e sai ao sumir (`inputScope`).
 *
 * Só escuta (teclado e controle) enquanto há algum escopo registrado.
 */
@Injectable({ providedIn: 'root' })
export class InputService {
  private readonly gamepad = inject(GamepadService);
  private entries: Entry[] = [];
  private seq = 0;
  private stopPad?: () => void;

  /** Registra um escopo; devolve a função que o tira. */
  register(scope: InputScope): () => void {
    const entry = { scope, seq: ++this.seq };
    this.entries = [...this.entries, entry].sort(
      (a, b) => RANK[b.scope.level] - RANK[a.scope.level] || b.seq - a.seq,
    );
    this.listen();
    return () => {
      this.entries = this.entries.filter((e) => e !== entry);
      if (!this.entries.length) this.unlisten();
    };
  }

  /**
   * Entrega um comando: o primeiro escopo ativo que usa fica com ele; um escopo que não deixa
   * passar segura o resto. Devolve se alguém usou (o teclado só segura a tecla nesse caso).
   */
  dispatch(cmd: InputCmd): boolean {
    const native = nativeConfirm(cmd);
    for (const { scope } of this.entries) {
      if (scope.active && !scope.active()) continue;
      if (native && !scope.ownsEnter) return false;
      if (scope.handle(cmd)) return true;
      if (!scope.passThrough) return false;
    }
    return false;
  }

  /** O quadro do controle vai para o primeiro escopo ativo que o quer (sem passar por um painel). */
  private frame(dt: number, state: PadState): void {
    for (const { scope } of this.entries) {
      if (scope.active && !scope.active()) continue;
      if (scope.frame) {
        scope.frame(dt, state);
        return;
      }
      if (!scope.passThrough) return;
    }
  }

  private readonly onKey = (ev: KeyboardEvent): void => {
    const cmd = keyCmd(ev.key);
    if (!cmd) return;
    const full: InputCmd = cmd.type === 'press' ? { ...cmd, focused: focusedControl() } : cmd;
    if (this.dispatch(full)) ev.preventDefault();
  };

  private listen(): void {
    if (this.stopPad) return;
    document.addEventListener('keydown', this.onKey);
    this.stopPad = this.gamepad.listen({
      button: (b) => {
        const cmd = padCmd(b);
        if (cmd) this.dispatch(cmd);
      },
      move: (dir) => this.dispatch(padDirCmd(dir)),
      frame: (dt, state) => this.frame(dt, state),
    });
  }

  private unlisten(): void {
    document.removeEventListener('keydown', this.onKey);
    this.stopPad?.();
    this.stopPad = undefined;
  }
}

/**
 * Registra um escopo de entrada enquanto o componente (ou tela) existir. Chame no construtor ou
 * num inicializador de campo.
 */
export function inputScope(scope: InputScope): void {
  const unregister = inject(InputService).register(scope);
  inject(DestroyRef).onDestroy(unregister);
}
