import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  computed,
  inject,
  effect,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { CLASS_INFO } from '../../game/agent-class';
import {
  ROOM_PARAM,
  RoomAgent,
  coopTarget,
  inviteUrl,
  rejectedText,
  roomModel,
} from '../../game/coop-room';
import { PadAction, Stick, glyphFor } from '../../game/gamepad';
import { InputAction } from '../../game/input';
import { inputScope } from '../../game/input.service';
import { GamepadService } from '../../game/gamepad.service';
import { LobbyViewer } from '../../game/lobby-viewer';
import { CHARACTERS, Character, PHASES, findMap, phaseTitle } from '../../game/maps';
import { NetService } from '../../game/net/net.service';
import { AgentId } from '../../game/net/protocol';
import { RosterService } from '../../game/roster.service';
import { SaveGames } from '../../game/save-game';
import { Stats } from '../../game/stats';
import { LoadoutSheet } from '../../ui/loadout-sheet/loadout-sheet';
import { RoomMapOption, RoomPanel } from '../../ui/room-panel/room-panel';

/** Uma opção do menu suspenso do personagem escolhido. */
interface MenuItem {
  id: 'trocar' | 'ficha' | 'voltar' | 'pegar' | 'soltar' | 'capitao';
  label: string;
  /** Bloqueada (aparece com a `note`, ou "Em breve"). */
  locked?: boolean;
  /** Linha pequena embaixo do rótulo. */
  note?: string;
  /** `data-testid` (padrão: `menu-<id>`). */
  testId?: string;
}

/** No web (a partir desta largura), o menu fica ao lado do agente, numa faixa à direita. */
const WIDE_QUERY = '(min-width: 600px)';
/** Largura dessa faixa (px): o menu e as margens dele (ver lobby-screen.css). */
const MENU_INSET = 262;

const MENU: readonly MenuItem[] = [
  { id: 'trocar', label: 'Trocar personagem', locked: true },
  { id: 'ficha', label: 'Ficha de personagem' },
  { id: 'voltar', label: 'Voltar' },
];

/** Menu do agente na sala de espera do cooperativo (o que eu posso fazer com ele). */
function onlineMenu(a: RoomAgent, isHost: boolean): MenuItem[] {
  const items: MenuItem[] = [];
  if (a.canRelease)
    items.push({ id: 'soltar', label: `Soltar ${a.name}`, testId: `sala-soltar-${a.id}` });
  else if (a.canPick)
    items.push({ id: 'pegar', label: `Pegar ${a.name}`, testId: `sala-pegar-${a.id}` });
  else if (a.ownerName)
    items.push({
      id: 'pegar',
      label: `Pegar ${a.name}`,
      locked: true,
      note: `Com ${a.ownerName}`,
      testId: `sala-pegar-${a.id}`,
    });
  items.push({ id: 'ficha', label: a.canEdit ? 'Ficha de personagem' : 'Ver ficha' });
  if (isHost && !a.captain)
    items.push({ id: 'capitao', label: 'Tornar Capitão', testId: `sala-capitao-${a.id}` });
  items.push({ id: 'voltar', label: 'Voltar' });
  return items;
}

/**
 * Lobby da fase: a equipe de pé, lado a lado, antes da missão. Tocar num agente o destaca (luz e
 * câmera da cintura para cima) e abre o menu dele à direita: trocar personagem (em breve), a ficha (atributos,
 * classe, modelo 3D) e voltar. Daqui se volta ao menu de fases ou se começa a missão.
 *
 * **Sala de espera do cooperativo** (`?sala=<código>`): a mesma fila vira a sala. O cabeçalho da
 * sala (`ui/room-panel`) mostra o código e quem está nela; o menu de cada agente pega e solta, abre
 * a ficha (`ui/loadout-sheet`: editável só para quem joga com ele) e, para o dono da sala, marca o
 * Capitão; o dono começa. O que a sala mostra sai de `roomModel` (`game/coop-room.ts`) a partir do
 * `NetService`. Ao chegar o `snapshot`, vai para a partida em `#/jogo/<mapa>?sala=<código>`.
 */
@Component({
  selector: 'app-lobby-screen',
  imports: [RoomPanel, LoadoutSheet],
  templateUrl: './lobby-screen.html',
  styleUrl: './lobby-screen.css',
})
export class LobbyScreen implements AfterViewInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly roster = inject(RosterService);
  private readonly saves = inject(SaveGames);
  private readonly gamepad = inject(GamepadService);
  private readonly net = inject(NetService);
  private readonly mapId = this.route.snapshot.paramMap.get('mapId') ?? '';
  protected readonly agents = CHARACTERS;
  protected readonly pad = this.gamepad.pad;

  // ---------- cooperativo ----------

  /** Código da sala (`?sala=`): com ele, o lobby é a sala de espera do cooperativo. */
  protected readonly roomCode = this.route.snapshot.queryParamMap.get(ROOM_PARAM);
  protected readonly online = !!this.roomCode;
  /** O que a sala mostra (`null`: ainda entrando). */
  protected readonly room = computed(() => {
    const lobby = this.net.lobby();
    return this.online && lobby ? roomModel(lobby, this.net.session()?.playerId ?? null) : null;
  });
  protected readonly reconnecting = computed(() => this.net.status() === 'reconnecting');
  protected readonly invite = computed(() =>
    inviteUrl(location, this.room()?.code ?? this.roomCode ?? ''),
  );
  /** Mapas que o dono da sala pode escolher. */
  protected readonly mapOptions: RoomMapOption[] = PHASES.filter((m) => m.available).map((m) => ({
    id: m.id,
    title: phaseTitle(m),
  }));
  /** Recusa do servidor, por alguns segundos. */
  protected readonly notice = signal<string | null>(null);
  /** Ficha aberta na sala (id do agente). */
  protected readonly sheetId = signal<AgentId | null>(null);
  protected readonly sheetAgent = computed(
    () => this.room()?.agents.find((a) => a.id === this.sheetId()) ?? null,
  );
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  /** Mapa mostrado: o da sala (o dono pode trocar) ou o da rota. */
  protected readonly map = computed(() => findMap(this.room()?.mapId ?? this.mapId));
  protected readonly title = computed(() => {
    const m = this.map();
    return m ? phaseTitle(m) : '';
  });

  /** Agente destacado (volta destacado ao sair da ficha, pelo `?agente=`). */
  protected readonly selected = signal<number | null>(this.initialSelection());
  /** Opção do menu destacada pelo controle. */
  protected readonly menuFocus = signal(1);
  protected readonly agent = computed<Character | null>(() => {
    const i = this.selected();
    return i === null ? null : CHARACTERS[i];
  });
  protected readonly classLabel = (c: Character): string =>
    this.roomAgent(c)?.className ?? CLASS_INFO[this.roster.classOf(c.id)].name;
  /** Opções do menu do agente destacado. */
  protected readonly menu = computed<readonly MenuItem[]>(() => {
    if (!this.online) return MENU;
    const c = this.agent();
    const a = c && this.roomAgent(c);
    return a ? onlineMenu(a, !!this.room()?.isHost) : [{ id: 'voltar', label: 'Voltar' }];
  });

  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  private viewer?: LobbyViewer;
  protected readonly viewerFailed = signal(false);
  /** Onde cada agente está na tela (fração da largura do palco), para as plaquinhas. */
  private readonly xs = signal<number[] | null>(null);
  protected readonly loading = signal(false);



  constructor() {
    // controle: os lados escolhem o agente, cima/baixo andam pelo menu, ✕ confirma, ○ volta, Options inicia
    // (só o controle: o teclado segue com o foco dos botões, como sempre)
    inputScope({
      name: 'lobby',
      level: 'screen',
      handle: (cmd) => {
        if (cmd.from !== 'pad') return false;
        if (cmd.type === 'dir') this.padMove(cmd);
        else this.padButton(cmd.action);
        return true;
      },
    });
    if (this.online) this.followRoom();
  }

  ngAfterViewInit(): void {
    const host = this.stage()?.nativeElement;
    if (!host) return;
    try {
      this.viewer = new LobbyViewer(host, CHARACTERS.length);
      this.viewer.onLayout = (xs) => this.xs.set(xs);
      this.viewer.select(this.selected(), this.menuInset());
      this.loading.set(true);
      this.viewer
        .load(CHARACTERS.map((c) => c.model))
        .catch(() => this.viewerFailed.set(true))
        .finally(() => this.loading.set(false));
    } catch {
      this.viewerFailed.set(true);
    }
  }

  ngOnDestroy(): void {
    this.viewer?.dispose();
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
  }

  /** Toque no palco 3D: escolhe o agente que estiver ali. */
  protected tapStage(e: MouseEvent): void {
    const i = this.viewer?.hit(e.clientX, e.clientY);
    if (i !== null && i !== undefined) this.pick(i);
  }

  /**
   * Posição da plaquinha: embaixo do agente na fila; com um em destaque (a câmera perto dele),
   * as três lado a lado no meio, para trocar de agente.
   */
  protected plateLeft(i: number): string {
    const xs = this.xs();
    if (this.selected() === null && xs) return `${(xs[i] * 100).toFixed(2)}%`;
    const center = MENU_INSET / 2;
    return `calc(50% - ${this.menuInset() ? center : 0}px + ${(i - (CHARACTERS.length - 1) / 2) * 104}px)`;
  }

  /** Faixa à direita que o menu ocupa (px): só no web, com um agente em destaque. */
  private menuInset(): number {
    const wide = globalThis.matchMedia?.(WIDE_QUERY).matches ?? false;
    return wide && this.selected() !== null ? MENU_INSET : 0;
  }

  /** Toca num agente: destaca e abre o menu dele (tocar de novo fecha). */
  protected pick(i: number): void {
    this.setSelected(this.selected() === i ? null : i);
  }

  protected choose(item: MenuItem): void {
    const agent = this.agent();
    if (item.locked || !agent) return;
    const id = agent.id as AgentId;
    if (item.id === 'voltar') this.setSelected(null);
    else if (item.id === 'ficha') {
      if (this.online) this.sheetId.set(id);
      else this.router.navigate(['/lobby', this.mapId, 'ficha', agent.id]);
    } else if (item.id === 'pegar') this.net.pick(id);
    else if (item.id === 'soltar') this.net.release(id);
    else if (item.id === 'capitao') this.net.setCaptain(id);
  }

  /** Ficha da sala: os pontos novos de um agente meu. */
  protected setPoints(points: Stats): void {
    const id = this.sheetId();
    if (id) this.net.setLoadout(id, points);
  }

  protected closeSheet(): void {
    this.sheetId.set(null);
  }

  /** Sai da sala de vez e volta para a tela inicial. */
  protected leave(): void {
    this.net.leave();
    this.router.navigate(['/']);
  }

  protected setMap(mapId: string): void {
    this.net.setMap(mapId);
  }

  /** Linha de quem pegou o agente, na plaquinha ("você", "Ana", "livre"). */
  protected plateTag(c: Character): string {
    return this.roomAgent(c)?.tag ?? '';
  }

  protected roomAgent(c: Character): RoomAgent | null {
    return this.room()?.agents.find((a) => a.id === c.id) ?? null;
  }

  /** Volta ao menu de fases. */
  protected back(): void {
    this.router.navigate(['/']);
  }

  /** Começa a missão com a escalação atual (o que foi salvo nas fichas). */
  protected start(): void {
    if (this.online) {
      // o servidor começa e manda o `snapshot`; `followRoom` leva para a partida
      if (this.room()?.isHost) this.net.start();
      return;
    }
    // partida nova: o automático da anterior não volta por cima dela
    this.saves.clear('auto');
    this.router.navigate(['/jogo', this.mapId]);
  }

  protected glyph(action: PadAction): string {
    const p = this.pad();
    return p ? glyphFor(p.kind, action) : '';
  }

  /** Cor de um agente como CSS. */
  protected css(c: Character): string {
    return `#${c.color.toString(16).padStart(6, '0')}`;
  }

  private setSelected(i: number | null): void {
    this.selected.set(i);
    this.menuFocus.set(this.online ? Math.max(0, this.menu().findIndex((m) => !m.locked)) : 1);
    this.viewer?.select(i, this.menuInset());
    // guarda no endereço, para o "voltar" da ficha (e do navegador) cair no mesmo agente
    const agente = i === null ? null : CHARACTERS[i].id;
    // (`merge`: no cooperativo, o `?sala=` fica)
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { agente },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private initialSelection(): number | null {
    const id = this.route.snapshot.queryParamMap.get('agente');
    const i = CHARACTERS.findIndex((c) => c.id === id);
    return i < 0 ? null : i;
  }

  private padMove(dir: Stick): void {
    const sel = this.selected();
    if (sel !== null && dir.y) {
      // com o menu aberto, cima/baixo anda pelas opções (pulando as bloqueadas)
      const menu = this.menu();
      const n = menu.length;
      let i = this.menuFocus();
      do i = (i + Math.sign(dir.y) + n) % n;
      while (menu[i].locked);
      this.menuFocus.set(i);
    } else if (dir.x) {
      const n = CHARACTERS.length;
      this.setSelected(sel === null ? (dir.x > 0 ? 0 : n - 1) : (sel + Math.sign(dir.x) + n) % n);
    }
  }

  private padButton(action: InputAction): void {
    const sel = this.selected();
    if (action === 'confirm') {
      if (sel === null) this.setSelected(0);
      else {
        const item = this.menu()[this.menuFocus()];
        if (item) this.choose(item);
      }
    } else if (action === 'cancel') {
      if (sel !== null) this.setSelected(null);
      else if (!this.online) this.back();
    } else if (action === 'help') this.start();
  }

  /**
   * Sala de espera: conecta (ao recarregar a página, volta para a sala guardada), segue a sala
   * (partida começou: vai para o jogo) e volta para a tela inicial se a sala acabou para mim.
   */
  private followRoom(): void {
    this.net.lastRejected.set(null);
    if (!this.net.session() && this.net.status() !== 'connecting') {
      const stored = this.net.storedSession();
      if (stored?.code === this.roomCode) this.net.resume();
      // sem a sala guardada (convite aberto direto aqui): a tela inicial pede o nome
      else this.router.navigate(['/'], { queryParams: { [ROOM_PARAM]: this.roomCode } });
    }
    effect(() => {
      const target = coopTarget(this.net.lobby(), !!this.net.state());
      if (!target) return;
      untracked(() => {
        if (target.commands[0] === '/jogo')
          this.router.navigate([...target.commands], { queryParams: { [ROOM_PARAM]: target.code } });
        else if (target.code !== this.roomCode)
          this.router.navigate([...target.commands], {
            queryParams: { [ROOM_PARAM]: target.code },
            replaceUrl: true,
          });
      });
    });
    effect(() => {
      // erro ao voltar (a sala fechou, outra aba entrou): a tela inicial explica
      const closed = this.net.lastClosed();
      if (this.net.lastError() || (closed && closed.reason !== 'left'))
        untracked(() => this.router.navigate(['/']));
    });
    effect(() => {
      const r = this.net.lastRejected();
      if (!r) return;
      untracked(() => {
        this.notice.set(rejectedText(r.reason));
        if (this.noticeTimer) clearTimeout(this.noticeTimer);
        this.noticeTimer = setTimeout(() => this.notice.set(null), 5000);
      });
    });
    // a ficha aberta fecha se o agente sumir da sala (a sala acabou)
    effect(() => {
      if (this.sheetId() && !this.sheetAgent()) untracked(() => this.sheetId.set(null));
    });
  }
}
