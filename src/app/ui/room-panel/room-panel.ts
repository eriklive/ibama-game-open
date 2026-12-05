import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import type { RoomModel } from '../../game/coop-room';
import { pressed } from '../../game/input';
import { inputScope } from '../../game/input.service';

/** Uma opção de mapa para o dono da sala. */
export interface RoomMapOption {
  readonly id: string;
  readonly title: string;
}

/** Quanto tempo o "toque de novo para sair" fica armado (ms). */
const ARM_MS = 3500;

/**
 * Cabeçalho da sala de espera do cooperativo: o código bem grande (para ditar), copiar o convite,
 * quem está na sala (dono, você, quem caiu), o mapa (o dono escolhe, se houver mais de um) e
 * "Sair da sala". Só apresentação: recebe o `RoomModel` (`game/coop-room.ts`) e avisa por `output`.
 *
 * Fica aqui dentro: o "copiado!" e o "toque de novo para sair".
 *
 * Entrada: escopo `screen` que deixa passar o resto: no controle, △ copia o convite e
 * Share/Select sai da sala (duas vezes).
 */
@Component({
  selector: 'app-room-panel',
  templateUrl: './room-panel.html',
  styleUrl: './room-panel.css',
})
export class RoomPanel {
  readonly room = input.required<RoomModel>();
  /** Endereço do convite (abre a tela inicial com o código preenchido). */
  readonly invite = input('');
  /** A conexão caiu e está voltando. */
  readonly reconnecting = input(false);
  /** Aviso curto do servidor (uma recusa), já em linguagem de gente. */
  readonly notice = input<string | null>(null);
  readonly maps = input<readonly RoomMapOption[]>([]);
  /** Símbolos do controle (vazios sem controle). */
  readonly copyGlyph = input('');
  readonly leaveGlyph = input('');

  readonly leave = output<void>();
  readonly mapChange = output<string>();

  protected readonly copied = signal<'ok' | 'manual' | null>(null);
  protected readonly armed = signal(false);
  /** O código soletrado para o leitor de tela ("A B C D"). */
  protected readonly spelled = computed(() => [...this.room().code].join(' '));
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.timers.forEach((t) => clearTimeout(t)));
    inputScope({
      name: 'sala',
      level: 'screen',
      passThrough: true,
      handle: (cmd) => {
        if (cmd.from !== 'pad') return false;
        if (pressed(cmd, 'endTurn')) {
          this.copy();
          return true;
        }
        if (pressed(cmd, 'group')) {
          this.tapLeave();
          return true;
        }
        return false;
      },
    });
  }

  protected copy(): void {
    const text = this.invite();
    const done = (how: 'ok' | 'manual') => {
      this.copied.set(how);
      this.later('copy', () => this.copied.set(null), how === 'ok' ? 2500 : 12000);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => done('ok'),
        () => done('manual'),
      );
    } else done('manual');
  }

  protected tapLeave(): void {
    if (this.armed()) {
      this.armed.set(false);
      this.leave.emit();
      return;
    }
    this.armed.set(true);
    this.later('leave', () => this.armed.set(false), ARM_MS);
  }

  protected pickMap(id: string): void {
    if (id !== this.room().mapId) this.mapChange.emit(id);
  }

  private later(key: string, fn: () => void, ms: number): void {
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        fn();
      }, ms),
    );
  }
}
