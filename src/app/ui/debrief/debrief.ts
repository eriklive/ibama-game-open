import { Component, input, output } from '@angular/core';
import { pressed } from '../../game/input';
import { inputScope } from '../../game/input.service';
import type { FieldNoteData } from '../../game/engine';
import { NoteKind } from '../../game/interrogation';
import { ObjectiveState, Verdict } from '../../game/mission';

/** Um objetivo como aparece na ficha (já com a situação calculada). */
export interface DebriefObjective {
  id: string;
  text: string;
  primary: boolean;
  state: ObjectiveState;
}

/** Contagem dos suspeitos no fim da operação. */
export interface DebriefSuspects {
  surrendered: number;
  fled: number;
  /** Em patrulha ou em alerta: ainda à solta. */
  loose: number;
}

const VERDICT_LABEL: Record<Verdict, string> = {
  success: 'Missão cumprida',
  partial: 'Missão parcial',
  failure: 'Missão fracassada',
};

/** Carimbo de cada tipo de anotação na caderneta. */
const NOTE_LABEL: Record<NoteKind, string> = { declarou: 'declarou', sinal: 'sinal', confessou: 'confessou' };

/**
 * Relatório da operação: em `confirm`, pergunta antes de encerrar (Continuar / Encerrar); em
 * `over`, carimba o resultado (Início / Jogar de novo). Só mostra: quem decide é a tela do jogo.
 */
@Component({
  selector: 'app-debrief',
  templateUrl: './debrief.html',
  styleUrls: ['../hud/hud-base.css', './debrief.css'],
})
export class Debrief {
  readonly stage = input.required<'confirm' | 'over'>();
  readonly opName = input('');
  readonly verdict = input.required<Verdict>();
  readonly objectives = input.required<readonly DebriefObjective[]>();
  readonly suspects = input.required<DebriefSuspects>();
  readonly round = input.required<number>();
  readonly deadline = input.required<number>();
  readonly late = input(false);
  /** Caderneta de campo: o que cada suspeito disse no interrogatório. */
  readonly notes = input<readonly FieldNoteData[]>([]);
  /** Símbolos do controle (vazios sem controle). */
  readonly cancelGlyph = input('');
  readonly confirmGlyph = input('');

  /** `confirm`: volta ao jogo sem encerrar. */
  readonly cancel = output<void>();
  /** `confirm`: encerra a operação. */
  readonly confirm = output<void>();
  /** `over`: volta à tela inicial. */
  readonly home = output<void>();
  /** `over`: recomeça a partida. */
  readonly restart = output<void>();

  protected readonly verdictLabel = VERDICT_LABEL;
  protected readonly noteLabel = NOTE_LABEL;

  constructor() {
    // entrada: ✕ encerra (no fim, joga de novo); ○ volta ao jogo (só antes de encerrar)
    inputScope({
      name: 'relatório',
      level: 'modal',
      handle: (cmd) => {
        const confirming = this.stage() === 'confirm';
        if (pressed(cmd, 'confirm')) (confirming ? this.confirm : this.restart).emit();
        else if (pressed(cmd, 'cancel') && confirming) this.cancel.emit();
        else return false;
        return true;
      },
    });
  }
}
