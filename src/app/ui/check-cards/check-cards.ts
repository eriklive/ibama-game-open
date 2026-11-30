import { Component, ElementRef, effect, input, output, viewChild } from '@angular/core';
import { D20 } from '../dice/d20';

/** Teste de d20 mostrado na ficha da lateral. */
export interface CheckView {
  /** Um por teste: um teste novo recria a ficha (e relança o dado). */
  id: number;
  /** Título da ficha ("Percepção", "Arrombar"…). */
  kicker: string;
  who: string;
  /** O que precisa tirar ("precisa de mais que 6", "precisa de 12 ou mais"). */
  need: string;
  /** Carimbo de quando passa e de quando não passa. */
  passText: string;
  failText: string;
  /** Face já sorteada (portas): o dado cai nela, em `duration` ms (a hora do impacto do chute). */
  value?: number;
  duration?: number;
  /** Resultado final; `null` enquanto rola. */
  result: number | null;
  pass: boolean | null;
  /** O resultado já foi visto e o jogo espera o **Continuar**. */
  waiting?: boolean;
  /** Texto do botão que fecha a ficha (padrão: "Continuar"). */
  confirmText?: string;
  /** De quem é o dado: o do garimpeiro é vermelho e fica à direita das fichas da equipe. */
  side: CheckSide;
}

/** De quem é o dado. */
export type CheckSide = 'team' | 'enemy';

/**
 * Testes de d20 (percepção, portas, perseguição): fichas lado a lado; várias rolam juntas. As do
 * garimpeiro (dado vermelho) ficam à direita das da equipe. Onde ficam na tela é da tela do jogo
 * (o elemento `app-check-cards` é o contêiner); aqui fica só o visual de cada ficha.
 */
@Component({
  selector: 'app-check-cards',
  imports: [D20],
  templateUrl: './check-cards.html',
  styleUrls: ['../hud/hud-base.css', './check-cards.css'],
})
export class CheckCards {
  readonly checks = input.required<readonly CheckView[]>();
  /** Símbolo do controle para "confirmar" (vazio sem controle). */
  readonly confirmGlyph = input('');

  /** O d20 de uma ficha parou. */
  readonly rolled = output<{ id: number; value: number }>();
  /** **Continuar** de uma ficha que esperava. */
  readonly closed = output<number>();

  private readonly closeBtn = viewChild('checkClose', { read: ElementRef<HTMLButtonElement> });

  constructor() {
    // resultado visto: o foco vai para "Continuar" (Enter/Espaço fecham)
    effect(() => this.closeBtn()?.nativeElement.focus({ preventScroll: true }));
  }
}
