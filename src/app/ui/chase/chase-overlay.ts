import { Component, input, output } from '@angular/core';
import { CHASE_RULES, type Side, type SprintCrit } from '../../game/chase';
import { D20 } from '../dice/d20';
import type { HintDir, HintView } from '../../game/runner-coach';

/** Placar da perseguição: distância até ele e quanto da rota travada já foi. */
export interface ChaseHud {
  agent: string;
  enemy: string;
  distance: number;
  step: number;
  total: number;
}

/**
 * Corrida da perseguição (quantas vezes quiser): `ready` pode correr; `rolling` o d20 está no ar;
 * `active` a velocidade maior vale (`percent`, por `ms`); `cooldown` recarregando (por `ms`) até
 * poder rolar outro d20.
 */
export interface SprintView {
  state: 'ready' | 'rolling' | 'active' | 'cooldown';
  /** Face do d20 (já sorteada); `null` antes de rolar. */
  roll: number | null;
  /** Modificador de vigor do agente, somado ao d20. */
  vigor: number;
  /** d20 + vigor: quanto (%) o agente fica mais rápido. */
  percent: number;
  /** Quanto dura (ms) a fase atual (`active` ou `cooldown`), para a barrinha do botão. */
  ms: number;
  /** d20 natural 20 (acerto crítico) ou 1 (falha crítica). */
  crit?: SprintCrit;
  /** Quanto os críticos já mudaram a velocidade do agente nesta corrida (%), contando este. */
  permanent?: number;
}

/** Escolha de alvo aberta: quem escolhe, quantos fogem e qual está em prévia (`null`: nenhum). */
export interface TargetPrompt {
  agent: string;
  count: number;
  picked: string | null;
}

/** Quanto o d20 da corrida gira (ms): o resultado sai rapidinho. */
export const SPRINT_DIE_MS = 650;

/**
 * Por cima do tabuleiro durante a perseguição: o placar no topo e o botão de correr. Na escolha
 * de alvo (`decisao:alvo`), tocar numa metade da tela olha para aquele lado e tocar de novo
 * confirma.
 */
@Component({
  selector: 'app-chase-overlay',
  imports: [D20],
  templateUrl: './chase-overlay.html',
  styleUrl: './chase-overlay.css',
})
export class ChaseOverlay {
  readonly hud = input<ChaseHud | null>(null);
  readonly target = input<TargetPrompt | null>(null);
  /** Corrida: `null` sem botão (fora da perseguição). */
  readonly sprint = input<SprintView | null>(null);
  readonly sprintPress = output<void>();
  /** Símbolo do botão do controle que corre (□ no DualShock); vazio sem controle (mostra a tecla C). */
  readonly padGlyph = input('');
  /** Modo Corrida: a seta do gesto (`null`: nenhuma). Não pega o toque: o arrasto vai para a corrida. */
  readonly hint = input<HintView | null>(null);

  /** A dica para leitor de tela (na tela só aparece a seta, sem texto de direção). */
  protected hintText(h: HintView): string {
    switch (h.kind) {
      case 'pular':
        return 'Arraste para cima para pular';
      case 'deslizar':
        return 'Arraste para baixo para deslizar por baixo';
      default:
        return `Arraste para a ${h.dir === 'left' ? 'esquerda' : 'direita'} para virar na curva`;
    }
  }

  /** Giro da seta desenhada (ela é feita apontando para cima). */
  protected hintTurn(dir: HintDir): number {
    return { up: 0, right: 90, down: 180, left: -90 }[dir];
  }
  protected readonly dieMs = SPRINT_DIE_MS;
  protected readonly critPct = CHASE_RULES.sprintCritPercent;

  protected sprintSub(sp: SprintView): string {
    switch (sp.state) {
      case 'ready':
        return 'teste de vigor';
      case 'rolling':
        return 'rolando…';
      case 'active':
        return sp.crit === 'tropeco'
          ? `tropeçou! (${this.sprintRoll(sp)})`
          : `+${sp.percent}% de velocidade (${this.sprintRoll(sp)})${this.critText(sp)}`;
      default:
        return 'recuperando o fôlego…';
    }
  }

  /** A etiqueta curta embaixo do botão: o que ele faz agora, em poucas palavras. */
  protected sprintTag(sp: SprintView): string {
    switch (sp.state) {
      case 'ready':
        return 'd20 de vigor: + rápido';
      case 'rolling':
        return 'rolando…';
      case 'active':
        return sp.crit === 'tropeco' ? 'tropeçou!' : `+${sp.percent}% de velocidade`;
      default:
        return 'recuperando o fôlego…';
    }
  }

  /** " · crítico! +5% até o fim"; nada sem crítico. */
  protected critText(sp: SprintView): string {
    return sp.crit === 'critico' ? ` · crítico! +${CHASE_RULES.sprintCritPercent}% até o fim` : '';
  }

  /** "d20 13 + 1 vigor" (ou só "d20 13", sem vigor). */
  protected sprintRoll(sp: SprintView): string {
    if (!sp.vigor) return `d20 ${sp.roll}`;
    return `d20 ${sp.roll} ${sp.vigor > 0 ? '+' : '−'} ${Math.abs(sp.vigor)} vigor`;
  }

  protected sprintLabel(sp: SprintView): string {
    return sp.state === 'ready'
      ? `Correr: teste de vigor, d20 + vigor, o total vira o bônus de velocidade por ${CHASE_RULES.sprintSeconds} segundos. Tirar 20 deixa o agente ${CHASE_RULES.sprintCritPercent}% mais rápido até o fim da corrida; tirar 1, ele tropeça`
      : `Correr: ${this.sprintSub(sp)}`;
  }

  /** Escolha de alvo: tocou num lado (metade da tela ou seta), confirmou ou desistiu. */
  readonly targetSide = output<Side>();
  readonly targetConfirm = output<void>();
  readonly targetCancel = output<void>();

  /** Toque na metade esquerda ou direita da tela, na escolha de alvo. */
  protected targetTap(ev: MouseEvent): void {
    const el = ev.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    this.targetSide.emit(ev.clientX < r.left + r.width / 2 ? 'esquerda' : 'direita');
  }
}
