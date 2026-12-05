import { Component, ElementRef, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import type { RoomAgent } from '../../game/coop-room';
import { pressed } from '../../game/input';
import { inputScope } from '../../game/input.service';
import {
  STAT_KEYS,
  STAT_TEXT,
  StatKey,
  Stats,
  addPoint,
  canAddPoint,
  canRemovePoint,
  removePoint,
  rulerCells,
  signed,
} from '../../game/stats';

/**
 * Ficha de um agente na sala de espera do cooperativo: os quatro atributos (base da classe mais o
 * ponto livre). Quem joga com o agente põe e tira o ponto (cada toque sai em `change` com os
 * pontos novos; a tela manda ao servidor); para os outros a ficha é só leitura e muda ao vivo,
 * porque os pontos chegam por `input` a cada `lobby`.
 *
 * Entrada: escopo `modal`. ○/Esc (e ✕) fecham; no controle, cima/baixo escolhem o atributo e os
 * lados tiram e põem o ponto.
 */
@Component({
  selector: 'app-loadout-sheet',
  templateUrl: './loadout-sheet.html',
  styleUrl: './loadout-sheet.css',
  host: { role: 'dialog', '[attr.aria-label]': "'Ficha de ' + agent().name" },
})
export class LoadoutSheet {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly agent = input.required<RoomAgent>();
  /** Símbolos do controle (vazios sem controle). */
  readonly backGlyph = input('');
  /** Há controle ligado: mostra o atributo destacado por ele. */
  readonly padFocus = input(false);
  readonly change = output<Stats>();
  readonly closed = output<void>();

  protected readonly signed = signed;
  /** Atributo destacado pelo controle. */
  protected readonly padStat = signal(0);

  protected readonly free = computed(() => this.agent().freePoints);
  protected readonly rows = computed(() => {
    const a = this.agent();
    return STAT_KEYS.map((key) => {
      const v = a.base[key] + a.points[key];
      const t = STAT_TEXT[key];
      return {
        key,
        name: t.name,
        aria: t.aria,
        value: v,
        effect: v ? `${signed(v)} ${t.on}` : t.off,
        fromClass: a.base[key] ? `${signed(a.base[key])} da classe` : '',
        cells: rulerCells(v, a.canEdit ? a.freePoints : 0),
        canInc: a.canEdit && canAddPoint(a.points, key, a.base),
        canDec: a.canEdit && canRemovePoint(a.points, key),
      };
    });
  });
  protected readonly owner = computed(() => {
    const a = this.agent();
    if (a.mine) return 'Seu agente: você distribui o ponto.';
    if (a.canEdit) return a.free ? 'Livre: fica com você se ninguém pegar.' : `${a.ownerName} caiu: por enquanto a ficha é sua.`;
    return a.free ? 'Livre: só o dono da sala mexe nesta ficha.' : `De ${a.ownerName}: só ${a.ownerName} mexe nesta ficha.`;
  });

  constructor() {
    afterNextRender(() => {
      this.host.nativeElement.querySelector<HTMLButtonElement>('.close')?.focus();
    });
    inputScope({
      name: 'ficha da sala',
      level: 'modal',
      handle: (cmd) => {
        if (pressed(cmd, 'cancel')) {
          this.closed.emit();
          return true;
        }
        if (cmd.from !== 'pad') return false;
        if (pressed(cmd, 'confirm')) this.closed.emit();
        else if (cmd.type === 'dir') {
          if (cmd.y)
            this.padStat.update((i) => (i + Math.sign(cmd.y) + STAT_KEYS.length) % STAT_KEYS.length);
          else if (cmd.x) {
            const key = STAT_KEYS[this.padStat()];
            if (cmd.x > 0) this.inc(key);
            else this.dec(key);
          }
        }
        return true;
      },
    });
  }

  protected inc(key: StatKey): void {
    const a = this.agent();
    if (a.canEdit && canAddPoint(a.points, key, a.base)) this.change.emit(addPoint(a.points, key, a.base));
  }

  protected dec(key: StatKey): void {
    const a = this.agent();
    if (a.canEdit && canRemovePoint(a.points, key)) this.change.emit(removePoint(a.points, key));
  }
}
