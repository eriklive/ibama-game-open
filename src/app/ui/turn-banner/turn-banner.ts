import { Component, input } from '@angular/core';

/**
 * Cooperativo: o aviso discreto de quem não está agindo ("Vez de Davi (Bia)", "Esperando Bia
 * escolher o alvo"). Só apresentação: o texto vem pronto (`game/coop.ts`, `turnBanner`); onde fica
 * é da tela.
 */
@Component({
  selector: 'app-turn-banner',
  template: `
    <p class="banner" [class.wait]="tone() === 'wait'" role="status" aria-live="polite" data-testid="turn-banner">
      <span class="eye" aria-hidden="true"></span>{{ text() }}
    </p>
  `,
  styleUrls: ['../hud/hud-base.css', './turn-banner.css'],
})
export class TurnBanner {
  readonly text = input.required<string>();
  /** `turn`: a vez de outro jogador; `wait`: o servidor espera a resposta de outro jogador. */
  readonly tone = input<'turn' | 'wait'>('turn');
}
