import { Component, input, output } from '@angular/core';
import { SaveId, SaveSummary, savedAtLabel } from '../../game/save-game';

/** Um save na tela inicial, com o título da fase já pronto. */
export interface ContinueOption {
  save: SaveSummary;
  title: string;
}

/**
 * "Continuar" da tela inicial: o save principal num cartão grande e os outros em linhas menores.
 * Um toque já continua. Só apresentação: a tela diz quais saves e qual o controle destaca.
 */
@Component({
  selector: 'app-continue-save',
  template: `
    <h2 id="continue-title">Continuar</h2>
    <ul role="list" aria-labelledby="continue-title">
      @for (o of options(); track o.save.id; let first = $first) {
        <li>
          <button
            type="button"
            class="save"
            [class.main]="first"
            [class.focused]="focused() === o.save.id"
            [attr.data-testid]="'continuar-' + o.save.id"
            (click)="resume.emit(o.save.id)">
            <span class="play" aria-hidden="true">▶</span>
            <span class="info">
              <span class="name">{{ o.title }}</span>
              <span class="sub">Turno {{ o.save.round }} · vez de {{ o.save.activeName }}</span>
              <span class="sub">
                {{ o.save.id === 'auto' ? 'Automático' : 'Slot ' + o.save.id }} · {{ savedAtLabel(o.save.savedAt) }}
              </span>
            </span>
            @if (confirmGlyph() && focused() === o.save.id) {
              <span class="pad-glyph" aria-hidden="true">{{ confirmGlyph() }}</span>
            }
          </button>
        </li>
      }
    </ul>
  `,
  styleUrl: './continue-save.css',
})
export class ContinueSave {
  /** Os saves, na ordem de mostrar (o primeiro é o principal). */
  readonly options = input.required<ContinueOption[]>();
  /** O save destacado pelo controle (`null`: nenhum). */
  readonly focused = input<SaveId | null>(null);
  /** Símbolo do botão de confirmar do controle (vazio sem controle). */
  readonly confirmGlyph = input('');
  readonly resume = output<SaveId>();
  protected readonly savedAtLabel = savedAtLabel;
}
