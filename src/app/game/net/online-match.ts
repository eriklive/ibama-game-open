/**
 * O lado de rede da tela do jogo (`#/jogo/<mapa>?sala=<código>`): quem conduz a partida (o
 * servidor, pelo `NetDriver`, ou o "servidor local" no solo), os avisos de vez, de presença e de
 * sala encerrada, o nome de quem joga com cada agente e a entrada na sala ao abrir a tela. A tela
 * só lê daqui; sem `sala`, tudo responde como no solo.
 */
import { Signal, computed, effect, signal } from '@angular/core';
import type { GameState } from '../engine';
import { TurnBanner, controllerName, presenceNotices, turnBanner } from '../coop';
import { MatchDriver, NetDriver } from '../match-driver';
import type { LobbyView } from './protocol';
import { NetService } from './net.service';

export class OnlineMatch {
  readonly online: boolean;
  /** Quem resolve cada gesto (ver `game/match-driver.ts`). */
  readonly driver: MatchDriver;
  private readonly leaving = signal(false);

  constructor(
    private readonly net: NetService,
    readonly roomCode: string | null,
    local: () => MatchDriver,
  ) {
    this.online = roomCode !== null;
    this.driver = this.online
      ? new NetDriver({
          sendIntent: (i) => net.sendIntent(i),
          onActions: (fn) => net.onActions(fn),
          onSnapshot: (fn) => net.onSnapshot(fn),
          onRejected: (fn) => net.onRejected(fn),
          myAgents: () => net.myAgents(),
          playerId: () => this.me(),
        })
      : local();
  }

  private me(): string | null {
    return this.net.session()?.playerId ?? null;
  }

  /** Eu jogo com o agente agora? Sem conexão, ninguém age (no solo, sempre). */
  controls(agent: string): boolean {
    return this.driver.controls(agent) && (!this.online || this.net.connected());
  }

  /** De quem é a vez, ou quem o servidor espera (ver `game/coop.ts`); `null` no solo. */
  banner(state: GameState, doing: string | null = null): TurnBanner | null {
    return this.online ? turnBanner(state, this.net.lobby(), this.me(), doing) : null;
  }

  /** A conexão (`reconnecting` mostra a faixa); no solo, sempre aberta. */
  readonly status = computed(() => (this.online ? this.net.status() : 'open'));

  /** Por que a sala acabou (o aviso com o Voltar ao início), ou `null`. */
  readonly closed: Signal<string | null> = computed(() => {
    if (!this.online || this.leaving()) return null;
    const err = this.net.lastError();
    if (err) return err.reason;
    const why = this.net.closedReason();
    if (why) return why === 'replaced' ? 'A partida foi aberta em outra aba.' : 'A sala foi encerrada.';
    return null;
  });

  /** Quem joga com o agente (o nome no retrato), ou `null` no solo. */
  playerOf(agent: string): string | null {
    return this.online ? controllerName(this.net.lobby(), agent) : null;
  }

  /** O agente da vez já rolou (o servidor sabe; o snapshot traz). */
  rolled(): boolean {
    return this.net.rolled();
  }

  /** Quem caiu, voltou ou saiu vira aviso (chame no construtor da tela). */
  watchPresence(say: (text: string) => void): void {
    if (!this.online) return;
    let lobby: LobbyView | null = this.net.lobby();
    effect(() => {
      const next = this.net.lobby();
      for (const text of presenceNotices(lobby, next)) say(text);
      lobby = next;
    });
  }

  /**
   * Abre a partida da sala: com a sessão ativa e o estado já aqui, `redraw`; senão tenta voltar
   * para a sala guardada (`resume`), e o snapshot redesenha quando chegar. Sem sala, `home`.
   */
  join(redraw: (state: GameState, rolled: boolean) => void, home: () => void): void {
    const state = this.net.state();
    if (state && this.net.session()?.code === this.roomCode) return redraw(state, this.net.rolled());
    if (this.net.storedSession()?.code !== this.roomCode || !this.net.resume()) home();
  }

  /** Sai da sala de vez (o `closed` que volta não vira aviso). */
  leave(): void {
    if (!this.online) return;
    this.leaving.set(true);
    this.net.leave();
  }
}
