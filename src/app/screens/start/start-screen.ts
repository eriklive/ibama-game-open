import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
  PLAYER_NAME_KEY,
  ROOM_PARAM,
  closedText,
  coopTarget,
  fatalErrorText,
  isGameServerHealth,
  rejectedText,
} from '../../game/coop-room';
import { Stick, glyphFor } from '../../game/gamepad';
import { InputAction } from '../../game/input';
import { inputScope } from '../../game/input.service';
import { GamepadService } from '../../game/gamepad.service';
import { GameMap, PHASES, findMap, phaseTitle } from '../../game/maps';
import { isAgent } from '../../game/net/protocol';
import { NetService } from '../../game/net/net.service';
import { SERVER_URL_KEY } from '../../game/net/server-url';
import { DEFAULT_CAPTAIN } from '../../game/roster.service';
import { SaveGames, SaveId, savesToContinue } from '../../game/save-game';
import { ContinueOption, ContinueSave } from '../../ui/continue-save/continue-save';
import { CoopEntry, CoopEntryStatus } from '../../ui/coop-entry/coop-entry';

/** Lê do `localStorage` sem quebrar no modo privado. */
function readLocal(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

/**
 * Tela inicial: continua um save, escolhe a fase e inicia (solo) ou abre o "Jogar junto" (cooperativo), que cria ou
 * entra numa sala e leva para a sala de espera (`/lobby/<mapa>?sala=<código>`).
 */
@Component({
  selector: 'app-start-screen',
  imports: [ContinueSave, CoopEntry],
  templateUrl: './start-screen.html',
  styleUrl: './start-screen.css',
})
export class StartScreen {
  private readonly router = inject(Router);
  private readonly gamepad = inject(GamepadService);
  private readonly net = inject(NetService);
  protected readonly maps = PHASES;
  protected readonly phaseTitle = phaseTitle;
  /** Já vem com a primeira fase disponível marcada. */
  protected readonly selectedId = signal<string | null>(PHASES.find((m) => m.available)?.id ?? null);
  protected readonly pad = this.gamepad.pad;

  // ---------- continuar um save ----------

  private readonly saves = inject(SaveGames);
  protected readonly continueOptions = computed<ContinueOption[]>(() =>
    savesToContinue(this.saves.summaries(), (id) => !!findMap(id)).map((save) => ({
      save,
      title: phaseTitle(findMap(save.mapId)!),
    })),
  );
  /** Começar uma missão nova apaga o automático (ver `LobbyScreen.start`). */
  protected readonly replacesAuto = computed(() => this.continueOptions()[0]?.save.id === 'auto');
  /** Save destacado pelo controle; `null` com o destaque numa fase. */
  protected readonly padSave = signal<SaveId | null>(this.continueOptions()[0]?.save.id ?? null);

  // ---------- cooperativo ----------

  /** Código do convite (`#/?sala=ABCD`). */
  protected readonly inviteCode =
    inject(ActivatedRoute).snapshot.queryParamMap.get(ROOM_PARAM) ?? '';
  /** Sala guardada (para "Voltar para a sala"). */
  protected readonly stored = signal(this.net.storedSession());
  protected readonly playerName = signal(readLocal(PLAYER_NAME_KEY));
  protected readonly serverSetting = signal(readLocal(SERVER_URL_KEY));
  /** A página veio do servidor do jogo (`null`: ainda não sei). */
  private readonly servedByGame = signal<boolean | null>(null);
  /** O jogador pediu para conectar aqui (criar, entrar, voltar): ao chegar a sala, vamos para ela. */
  private readonly attempting = signal(false);
  /** Código da última tentativa de entrar (para o texto do erro). */
  private attemptCode: string | null = this.stored()?.code ?? null;
  /** Acabou de criar a sala: o Capitão começa como no jogo solo. */
  private justCreated = false;

  protected readonly coopStatus = computed<CoopEntryStatus>(() => {
    if (!this.attempting()) return 'idle';
    const s = this.net.status();
    return s === 'reconnecting'
      ? 'reconnecting'
      : s === 'connecting' || s === 'open'
        ? 'connecting'
        : 'idle';
  });
  protected readonly coopError = computed<string | null>(() => {
    const err = this.net.lastError();
    if (err) return fatalErrorText(err.code, this.attemptCode);
    const closed = this.net.lastClosed();
    const why = closed && closedText(closed.reason);
    if (why) return why;
    const rejected = this.net.lastRejected();
    return rejected && !this.net.session() ? rejectedText(rejected.reason) : null;
  });
  /** Painel "Jogar junto" aberto (já abre com convite, ou com um erro da sala para explicar). */
  protected readonly coopOpen = signal(!!this.inviteCode || !!this.coopError());
  protected readonly serverNotice = computed<string | null>(() =>
    this.servedByGame() === false && !this.serverSetting()
      ? 'Esta página não veio do servidor do jogo, então aqui não há sala para entrar. Na rede ' +
        'local, alguém roda o servidor (npm run server:start) e todos abrem o endereço que ele ' +
        'mostra, como http://192.168.0.10:8080. Para jogar online, escreva abaixo o endereço de ' +
        'um servidor publicado.'
      : null,
  );

  constructor() {
    // controle: direcional/analógico escolhe o save ou a fase, ✕ (ou Options) continua ou inicia, △ joga junto
    // (só o controle: o teclado segue com o foco dos botões, como sempre)
    inputScope({
      name: 'início',
      level: 'screen',
      handle: (cmd) => {
        if (cmd.from !== 'pad') return false;
        if (cmd.type === 'dir') this.padMove(cmd);
        else this.padButton(cmd.action);
        return true;
      },
    });
    if (this.coopOpen()) this.checkServer();
    // a sala chegou (ou a partida, ao voltar no meio dela): vai para lá
    effect(() => {
      const target = coopTarget(this.net.lobby(), !!this.net.state());
      if (!target || !this.attempting()) return;
      untracked(() => {
        const captain = DEFAULT_CAPTAIN;
        if (this.justCreated && this.net.isHost() && this.net.lobby()?.captain === null && isAgent(captain)) {
          this.net.setCaptain(captain);
        }
        this.justCreated = false;
        this.attempting.set(false);
        this.router.navigate([...target.commands], { queryParams: { [ROOM_PARAM]: target.code } });
      });
    });
    // deu erro (ou a sala fechou): para de esperar e mostra
    effect(() => {
      if (this.net.lastError() || this.net.lastClosed()) {
        untracked(() => {
          this.attempting.set(false);
          this.stored.set(this.net.storedSession());
        });
      }
    });
  }

  protected choose(map: GameMap): void {
    if (!map.available) return;
    this.selectedId.set(map.id);
    this.padSave.set(null);
  }

  /** Volta para a partida guardada, sem passar pelo lobby (a equipe vem no save). */
  protected resumeSave(id: SaveId): void {
    const save = this.saves.read(id);
    if (save) this.router.navigate(['/jogo', save.mapId], { queryParams: { save: id } });
  }

  protected start(): void {
    const id = this.selectedId();
    // antes da partida, o lobby com a equipe
    if (id) this.router.navigate(['/lobby', id]);
  }

  protected glyph(action: 'confirm' | 'cancel' | 'endTurn'): string {
    const p = this.pad();
    return p ? glyphFor(p.kind, action) : '';
  }

  // ---------- cooperativo ----------

  protected openCoop(): void {
    this.stored.set(this.net.storedSession());
    this.coopOpen.set(true);
    this.checkServer();
  }

  protected closeCoop(): void {
    this.clearMessages();
    this.coopOpen.set(false);
  }

  protected createRoom(name: string): void {
    this.remember(name);
    this.attemptCode = null;
    this.justCreated = true;
    this.attempting.set(true);
    this.net.createRoom(name, this.selectedId() ?? undefined);
  }

  protected joinRoom(e: { code: string; name: string }): void {
    this.remember(e.name);
    this.attemptCode = e.code;
    this.attempting.set(true);
    this.net.joinRoom(e.code, e.name);
  }

  protected resumeRoom(): void {
    this.clearMessages();
    this.attemptCode = this.stored()?.code ?? null;
    this.attempting.set(true);
    // ainda conectado (voltou para cá pelo navegador): o efeito só leva de volta para a sala
    if (this.net.lobby()) return;
    if (!this.net.resume()) this.attempting.set(false);
  }

  protected cancelConnect(): void {
    this.attempting.set(false);
    this.net.close();
    this.stored.set(this.net.storedSession());
  }

  protected setServer(url: string): void {
    this.net.configure(url || null);
    this.serverSetting.set(url);
    this.checkServer();
  }

  private remember(name: string): void {
    this.clearMessages();
    this.playerName.set(name);
    try {
      localStorage.setItem(PLAYER_NAME_KEY, name);
    } catch {
      // sem armazenamento: vale só nesta visita
    }
  }

  private clearMessages(): void {
    this.net.lastError.set(null);
    this.net.lastClosed.set(null);
    this.net.lastRejected.set(null);
  }

  /** A página veio do servidor do jogo? (a saúde dele responde no mesmo endereço) */
  private checkServer(): void {
    if (this.servedByGame() !== null) return;
    fetch(`${location.origin}/saude`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => this.servedByGame.set(isGameServerHealth(body)))
      .catch(() => this.servedByGame.set(false));
  }

  private padMove(dir: Stick): void {
    const step = dir.y || dir.x;
    if (!step) return;
    // uma lista só, como na tela: os saves e, embaixo, as fases
    const items = [
      ...this.continueOptions().map((o) => ({ save: o.save.id, map: null })),
      ...PHASES.filter((m) => m.available).map((m) => ({ save: null, map: m.id })),
    ];
    const save = this.padSave();
    const i = items.findIndex((it) => (save !== null ? it.save === save : it.map === this.selectedId()));
    const next = items[i < 0 ? (step > 0 ? 0 : items.length - 1) : (i + Math.sign(step) + items.length) % items.length];
    if (!next) return;
    this.padSave.set(next.save);
    if (next.map) this.selectedId.set(next.map);
  }

  private padButton(action: InputAction): void {
    if (action === 'endTurn') {
      this.openCoop();
      return;
    }
    if (action !== 'confirm' && action !== 'help') return;
    const save = this.padSave();
    if (save !== null) this.resumeSave(save);
    else if (this.selectedId()) this.start();
    else this.selectedId.set(PHASES.find((m) => m.available)?.id ?? null);
  }
}
