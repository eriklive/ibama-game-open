import { Component, computed, input, output } from '@angular/core';
import type { NetStatus } from '../../game/net/net-client';

/**
 * Cooperativo: a conexão com a sala. Caiu, a faixa "Reconectando…" (os controles da partida ficam
 * travados, quem decide é a tela); a sala fechou (ou deu erro), o bilhete com o motivo e o botão
 * para voltar ao início. Só apresentação.
 */
@Component({
  selector: 'app-net-status',
  template: `
    @if (closed(); as why) {
      <div class="closed paper" role="alertdialog" aria-modal="true" aria-labelledby="net-closed-title" data-testid="net-closed">
        <strong id="net-closed-title" class="stencil">Fim da sala</strong>
        <span>{{ why }}</span>
        <button type="button" class="paper home" (click)="home.emit()" data-testid="net-home">Voltar ao início</button>
      </div>
    } @else if (reconnecting()) {
      <p class="strip" role="status" aria-live="assertive" data-testid="net-reconnecting">Reconectando…</p>
    }
  `,
  styleUrls: ['../hud/hud-base.css', './net-status.css'],
})
export class NetStatusBar {
  readonly status = input<NetStatus>('open');
  /** Por que a sala fechou (`null`: aberta). */
  readonly closed = input<string | null>(null);
  readonly home = output<void>();
  protected readonly reconnecting = computed(() => this.status() === 'reconnecting' || this.status() === 'connecting');
}
