import { Component, input, output } from '@angular/core';

/**
 * O "Voltar" vermelho: a seta empurra o tempo todo e, de tempos em tempos, o botão balança e
 * ganha um halo. É o mesmo nas fichas de ação (porta, avião) e dentro do avião.
 *
 * Onde fica e quanto inclina é de quem usa: `--tilt` (inclinação) e `--i` (atraso da entrada,
 * na ordem das fichas) vêm por herança do elemento `app-back-button`.
 */
@Component({
  selector: 'app-back-button',
  template: `
    <button
      type="button"
      class="back"
      [disabled]="disabled()"
      [attr.aria-label]="label()"
      [attr.data-testid]="testId() || null"
      (click)="pressed.emit()">
      <svg class="back-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
      <span class="back-name">Voltar</span>
      @if (glyph()) { <span class="pad-glyph" aria-hidden="true">{{ glyph() }}</span> }
    </button>
  `,
  styleUrls: ['../hud/hud-base.css', './back-button.css'],
})
export class BackButton {
  /** Texto para leitor de tela ("Voltar ao tabuleiro"). */
  readonly label = input('Voltar');
  readonly testId = input('');
  readonly disabled = input(false);
  /** Símbolo do botão do controle (vazio sem controle). */
  readonly glyph = input('');
  readonly pressed = output<void>();
}
