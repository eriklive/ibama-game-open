import { DatePipe } from '@angular/common';
import { Component, ElementRef, OnDestroy, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import type { DoorState } from '../../game/door';
import { DOOR_RULES, DOOR_STATE_LABEL } from '../../game/door';
import type { HexCoord } from '../../game/hex';
import { CHARACTERS, Ground, MAPS, StructureKind } from '../../game/maps';
import { MODELS } from '../../game/model-catalog';
import { SaveGames } from '../../game/save-game';
import { e2eProbe } from '../../game/e2e-probe';
import { FASES } from '../../game/fases';
import { fromGameMap } from '../../game/map-doc/convert';
import { History } from '../../game/map-doc/history';
import { modelSize } from '../../game/map-models';
import {
  DocWindow, ENEMY_TEMPLATES, GROUND_LABEL, MapDoc, PropKind, fillModelSizes, WINDOW_WIDTHS, docId, doorAt, newDoc, normalizeRot, parseDoc,
  propAt, removeDoor, removeEnemy, removeProp, removeRoom, removeWalls, removeWindow, renameDoc, resizeDoc, setDocInfo, officialId, ModelSpec, setPropModel, EnemyMove, WANDER_RADIUS, enemyMove, setEnemyMove, rotateProp,
  sameWindow, setDoor, setPropKind, setRoomKind, setWindowWidth, updateEnemy,
} from '../../game/map-doc/map-doc';
import { StoredMapInfo, deleteStoredMap, listStoredMaps, loadStoredMap, saveStoredMap } from '../../game/map-doc/map-store';
import { Hit, Selection, TOOLS, ToolController, ToolId } from '../../game/map-doc/tools';
import { DocIssue, validateDoc } from '../../game/map-doc/validate';
import { PROPS, fileLabel, modelFiles, propEntry } from '../catalog';
import { BuilderView, WallView } from './builder-view';

const GROUNDS: Ground[] = ['grass', 'dirt', 'floor', 'runway', 'apron'];
const GROUND_SWATCH: Record<Ground, string> = { grass: '#4f9a4a', dirt: '#a47b4b', floor: '#c9b48f', runway: '#4a5258', apron: '#8d9498' };
const DOOR_STATES: DoorState[] = ['encostada', 'aberta', 'trancada', 'bloqueada'];
/** Rascunho: o mapa aberto da última vez. */
const LAST_KEY = 'ibama-estudio-ultimo';

/**
 * Construtor de mapa 3D (`#/estudio/mapa`): monta o mapa como no "modo construção" de um jogo de
 * casinhas — cômodos, paredes, portas, janelas, objetos, chão, mata, personagens — e joga na hora.
 *
 * A tela só liga as peças: o documento e as regras ficam em `game/map-doc/` (puro, com spec), as
 * ferramentas em `ToolController`, o desenho 3D em `BuilderView`. Salva sozinho no navegador.
 */
@Component({
  selector: 'app-map-builder',
  imports: [DatePipe],
  templateUrl: './map-builder.html',
  styleUrl: './map-builder.css',
  host: { tabindex: '0', '(keydown)': 'onKey($event)' },
})
export class MapBuilder implements OnDestroy {
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly saves = inject(SaveGames);
  private view?: BuilderView;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Quanto a última atualização da cena levou (ms), para os testes de ponta a ponta. */
  private lastSyncMs = 0;
  private sayTimer: ReturnType<typeof setTimeout> | undefined;

  private readonly history = new History<MapDoc>(this.initialDoc());
  protected readonly doc = signal(this.history.value);
  protected readonly selection = signal<Selection | null>(null);
  protected readonly tool = signal<ToolId>('select');
  /** Muda quando as opções das ferramentas mudam (elas moram no `ToolController`). */
  protected readonly optsVersion = signal(0);
  protected readonly hover = signal<HexCoord | null>(null);
  protected readonly message = signal('');
  protected readonly saved = signal(true);
  protected readonly wallView = signal<WallView>('altas');
  protected readonly roofs = signal(false);
  protected readonly panMode = signal(false);
  protected readonly menu = signal<'abrir' | 'novo' | 'mapa' | null>(null);
  protected readonly stored = signal<StoredMapInfo[]>(listStoredMaps());
  protected readonly canUndo = signal(false);
  protected readonly canRedo = signal(false);

  protected readonly tools = TOOLS;
  protected readonly grounds = GROUNDS;
  protected readonly groundLabel = GROUND_LABEL;
  protected readonly groundSwatch = GROUND_SWATCH;
  protected readonly propGroups = ['Carga', 'Móveis', 'Missão'].map((g) => ({ name: g, items: PROPS.filter((p) => p.group === g) }));
  protected readonly windowWidths = WINDOW_WIDTHS;
  protected readonly enemyTemplates = ENEMY_TEMPLATES;
  protected readonly modelKeys = Object.keys(MODELS);
  protected readonly doorStates = DOOR_STATES;
  protected readonly doorLabel = DOOR_STATE_LABEL;
  protected readonly characters = CHARACTERS;
  protected readonly gameMaps = MAPS.filter((m) => m.available);
  protected readonly defaultLock = DOOR_RULES.lock;
  protected readonly wanderRadius = WANDER_RADIUS;
  protected readonly fileLabel = fileLabel;
  /** Os GLB de `public/assets` que dá para pôr no mapa (lidos do manifest). */
  protected readonly modelFiles = signal<string[]>([]);
  protected readonly enemyMoves: { id: EnemyMove; label: string }[] = [
    { id: 'parado', label: 'Parado' },
    { id: 'rota', label: 'Rota' },
    { id: 'vagueia', label: 'Vagueia' },
  ];

  protected readonly ctl = new ToolController({
    doc: () => this.history.value,
    commit: (doc, tag) => this.commit(doc, tag),
    seal: () => this.history.seal(),
    selection: () => this.selection(),
    select: (sel) => this.select(sel),
    say: (text) => this.say(text),
    modelSize: (url) => this.sizeOf(url),
  });

  protected readonly issues = computed<DocIssue[]>(() => validateDoc(this.doc()));
  protected readonly errors = computed(() => this.issues().filter((i) => i.level === 'erro').length);
  protected readonly toolDef = computed(() => TOOLS.find((t) => t.id === this.tool())!);
  protected readonly opts = computed(() => (this.optsVersion(), this.ctl.opts));

  /** O que está selecionado, com os dados de agora (para o inspetor). */
  protected readonly inspected = computed(() => {
    const sel = this.selection();
    const doc = this.doc();
    if (!sel) return null;
    switch (sel.type) {
      case 'prop': {
        const p = propAt(doc, sel.at);
        return p ? { type: 'prop' as const, prop: p, entry: propEntry(p.kind) } : null;
      }
      case 'door': {
        const d = doorAt(doc, sel.at);
        return d ? { type: 'door' as const, door: d } : null;
      }
      case 'window': {
        const w = doc.windows.find((x) => sameWindow(x, sel.window));
        return w ? { type: 'window' as const, window: w } : null;
      }
      case 'wall':
        return { type: 'wall' as const, run: sel.run, axis: sel.axis };
      case 'room': {
        const r = doc.rooms.find((x) => x.id === sel.id);
        return r ? { type: 'room' as const, room: r } : null;
      }
      case 'start':
        return doc.starts[sel.index] ? { type: 'start' as const, index: sel.index, at: doc.starts[sel.index] } : null;
      case 'enemy': {
        const e = doc.enemies.find((x) => x.id === sel.id);
        return e ? { type: 'enemy' as const, enemy: e, move: enemyMove(e) } : null;
      }
    }
  });

  constructor() {
    void modelFiles().then((files) => this.modelFiles.set(files));
    // testes de ponta a ponta: lê o documento e onde fica um hexágono na tela
    e2eProbe('estudio', {
      doc: () => this.history.value,
      selection: () => this.selection(),
      syncMs: () => this.lastSyncMs,
      screenOf: (col: number, row: number, dx = 0, dz = 0) => this.view?.screenOf({ col, row }, { x: dx, z: dz }),
    });
    afterNextRender(() => {
      this.view = new BuilderView(this.canvas().nativeElement, {
        down: (hit) => this.pointer('down', hit),
        move: (hit) => this.pointer('move', hit),
        up: (hit) => this.pointer('up', hit),
        hover: (hit) => this.pointer('hover', hit),
        cancel: () => {
          this.ctl.cancel();
          this.view?.setPreview(null);
        },
      });
      this.view.setDoc(this.doc());
      this.host.nativeElement.focus({ preventScroll: true });
    });
  }

  /** Abre o último mapa editado (ou um novo). */
  private initialDoc(): MapDoc {
    let last: string | null = null;
    try {
      last = localStorage.getItem(LAST_KEY);
    } catch {
      last = null;
    }
    return (last && loadStoredMap(last)) || (listStoredMaps()[0] && loadStoredMap(listStoredMaps()[0].id)) || newDoc('Meu mapa');
  }

  // ---------- documento ----------

  private commit(doc: MapDoc, tag?: string): void {
    this.history.push(doc, tag ?? null);
    this.sync();
  }

  /** Depois de qualquer mudança: redesenha, confere e agenda o salvamento. */
  private sync(): void {
    this.fillSizes();
    const doc = this.history.value;
    this.doc.set(doc);
    this.canUndo.set(this.history.canUndo);
    this.canRedo.set(this.history.canRedo);
    const t0 = performance.now();
    this.view?.setDoc(doc);
    this.view?.setSelection(this.selection());
    this.lastSyncMs = performance.now() - t0;
    this.saved.set(false);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 500);
  }

  protected save(): boolean {
    clearTimeout(this.saveTimer);
    const doc = this.history.value;
    const ok = saveStoredMap(doc);
    try {
      localStorage.setItem(LAST_KEY, doc.id);
    } catch {
      // modo privado: fica só nesta visita
    }
    this.saved.set(ok);
    this.stored.set(listStoredMaps());
    if (!ok) this.say('O navegador não deixou salvar (cheio ou modo privado). Exporte o JSON.');
    return ok;
  }

  // ---------- tamanho dos arquivos 3D ----------

  /** Tamanho medido de cada GLB (`[x, z]` em metros), para a pegada dos objetos de arquivo. */
  private readonly sizes = new Map<string, [number, number]>();
  private readonly measuring = new Set<string>();

  /** O tamanho do arquivo, se já foi medido (senão começa a medir e devolve `undefined`). */
  private sizeOf(url: string): [number, number] | undefined {
    const size = this.sizes.get(url);
    if (!size) this.measure(url);
    return size;
  }

  private measure(url: string): void {
    if (!url || this.sizes.has(url) || this.measuring.has(url)) return;
    this.measuring.add(url);
    modelSize(url).then(
      (size) => {
        this.measuring.delete(url);
        this.sizes.set(url, size);
        // um objeto deste arquivo pode estar esperando o tamanho
        if (this.history.value.props.some((p) => p.kind === 'model' && p.url === url && !p.size)) this.sync();
      },
      () => this.measuring.delete(url),
    );
  }

  /**
   * Objetos de arquivo 3D sem tamanho (postos antes da medida, ou de mapas antigos) ganham o
   * tamanho medido, sem passo no desfazer: é complemento, não gesto.
   */
  private fillSizes(): void {
    const doc = this.history.value;
    for (const p of doc.props) if (p.kind === 'model' && p.url && !p.size && !this.sizes.has(p.url)) this.measure(p.url);
    const filled = fillModelSizes(doc, this.sizes);
    if (filled !== doc) this.history.amend(filled);
  }

  private open(doc: MapDoc): void {
    this.save();
    this.history.reset(doc);
    this.selection.set(null);
    this.menu.set(null);
    this.ctl.setTool(this.tool());
    this.sync();
    this.view?.frameMap();
    this.save();
  }

  protected undo(): void {
    this.ctl.cancel();
    this.history.undo();
    this.sync();
  }

  protected redo(): void {
    this.ctl.cancel();
    this.history.redo();
    this.sync();
  }

  protected edit(fn: (doc: MapDoc) => MapDoc): void {
    this.history.seal();
    this.commit(fn(this.history.value));
  }

  // ---------- toques e ferramentas ----------

  private pointer(kind: 'down' | 'move' | 'up' | 'hover', hit: Hit | null): void {
    if (kind === 'down' && hit) this.ctl.down(hit);
    if (kind === 'move' && hit) this.ctl.move(hit);
    if (kind === 'up') this.ctl.up(hit);
    if (kind === 'hover') this.ctl.hover(hit);
    if (hit) this.hover.set(hit.hex);
    else if (kind === 'hover') this.hover.set(null);
    this.view?.setPreview(this.ctl.preview);
    if (this.ctl.preview?.message && (kind === 'move' || kind === 'hover')) this.message.set(this.ctl.preview.message);
  }

  private select(sel: Selection | null): void {
    this.selection.set(sel);
    this.view?.setSelection(sel);
  }

  protected setTool(id: ToolId): void {
    this.ctl.setTool(id);
    this.tool.set(id);
    this.view?.setPreview(null);
    this.message.set('');
  }

  /** Muda uma opção das ferramentas (ex.: o objeto da paleta) e já troca para a ferramenta dela. */
  protected setOpt<K extends keyof ToolController['opts']>(key: K, value: ToolController['opts'][K], tool?: ToolId): void {
    this.ctl.opts[key] = value;
    this.optsVersion.update((v) => v + 1);
    if (tool && this.tool() !== tool) this.setTool(tool);
  }

  protected rotate(by = 30): void {
    const sel = this.selection();
    if (sel?.type === 'prop') this.edit((d) => rotateProp(d, sel.at, by));
    else this.setOpt('rot', normalizeRot(this.ctl.opts.rot + by));
    this.ctl.hover(null);
    this.view?.setPreview(null);
  }

  private say(text: string): void {
    this.message.set(text);
    clearTimeout(this.sayTimer);
    this.sayTimer = setTimeout(() => this.message.set(''), 3500);
  }

  // ---------- inspetor ----------

  protected deleteSelection(): void {
    const sel = this.selection();
    if (!sel) return;
    if (sel.type === 'prop') this.edit((d) => removeProp(d, sel.at));
    if (sel.type === 'door') this.edit((d) => removeDoor(d, sel.at));
    if (sel.type === 'window') this.edit((d) => removeWindow(d, sel.window));
    if (sel.type === 'wall') this.edit((d) => removeWalls(d, sel.run));
    if (sel.type === 'room') this.edit((d) => removeRoom(d, sel.id));
    if (sel.type === 'enemy') this.edit((d) => removeEnemy(d, sel.id));
    if (sel.type === 'start') return this.say('Os agentes não saem do mapa: arraste para outro lugar.');
    this.select(null);
  }

  protected setPropKind(at: HexCoord, kind: Exclude<PropKind, 'model'>): void {
    this.edit((d) => setPropKind(d, at, kind));
  }

  protected setPropModel(at: HexCoord, patch: Partial<ModelSpec>): void {
    this.edit((d) => setPropModel(d, at, patch));
  }

  /** Escolhe um arquivo 3D da paleta (e pega a ferramenta Objeto). */
  protected pickModel(url: string): void {
    this.ctl.opts.model = url;
    this.measure(url);
    this.setOpt('prop', 'model', 'prop');
  }

  protected setDoorState(at: HexCoord, state: DoorState, lock?: number): void {
    this.edit((d) => setDoor(d, at, state === 'encostada' ? {} : { state, ...(state === 'trancada' ? { lock: lock ?? DOOR_RULES.lock } : {}) }));
  }

  protected openDoorGap(at: HexCoord): void {
    this.edit((d) => removeDoor(d, at, false));
    this.select(null);
  }

  protected setWindowWidth(w: DocWindow, width: number): void {
    this.edit((d) => setWindowWidth(d, w, width));
    this.select({ type: 'window', window: { ...w, width } });
  }

  protected setRoomKind(id: string, kind: StructureKind): void {
    this.edit((d) => setRoomKind(d, id, kind));
  }

  protected updateEnemy(id: string, patch: Parameters<typeof updateEnemy>[2]): void {
    this.edit((d) => updateEnemy(d, id, patch));
  }

  /** Rota: além de marcar, já pega a ferramenta Rota (é com ela que se põem os pontos). */
  protected setEnemyMove(id: string, move: EnemyMove): void {
    this.edit((d) => setEnemyMove(d, id, move));
    if (move === 'rota') {
      this.setTool('route');
      this.say('Toque no mapa para pôr os pontos da rota.');
    }
  }

  protected setFacing(id: string, at: HexCoord, dir: number): void {
    // seis vizinhos em volta, a partir do leste, no sentido horário
    const odd = at.col & 1;
    const dirs = [
      [1, odd ? 0 : -1], [1, odd ? 1 : 0], [0, 1], [-1, odd ? 1 : 0], [-1, odd ? 0 : -1], [0, -1],
    ];
    const [dc, dr] = dirs[dir];
    this.updateEnemy(id, { facing: { col: at.col + dc, row: at.row + dr } });
  }

  protected focus(at: HexCoord | undefined): void {
    if (at) this.view?.focusHex(at);
  }

  // ---------- mapa ----------

  protected rename(name: string): void {
    const trimmed = name.trim();
    if (!trimmed || trimmed === this.doc().name) return;
    this.edit((d) => renameDoc(d, trimmed));
  }

  protected setInfo(info: { subtitle?: string; phase?: number }): void {
    this.edit((d) => setDocInfo(d, info));
  }

  /** Nome do arquivo exportado: o id sem o `estudio-` (é o id que a fase oficial terá). */
  protected readonly officialFile = computed(() => `${officialId(this.doc().id)}.json`);

  protected resize(cols: number, rows: number): void {
    if (!cols || !rows) return;
    this.edit((d) => resizeDoc(d, cols, rows));
  }

  protected setMission(on: boolean): void {
    this.edit((d) => {
      if (!on) {
        const { mission: _, ...rest } = d;
        return rest;
      }
      const radius = Math.floor(Math.min(d.cols, d.rows) / 2);
      return { ...d, mission: { center: { col: Math.floor(d.cols / 2), row: Math.floor(d.rows / 2) }, radius, margin: 30 } };
    });
  }

  protected setMissionField(field: 'radius' | 'margin' | 'col' | 'row', value: number): void {
    if (!Number.isFinite(value)) return;
    this.edit((d) => {
      if (!d.mission) return d;
      const m = { ...d.mission, center: { ...d.mission.center } };
      if (field === 'radius') m.radius = Math.max(2, value);
      if (field === 'margin') m.margin = Math.max(0, value);
      if (field === 'col') m.center.col = value;
      if (field === 'row') m.center.row = value;
      return { ...d, mission: m };
    });
  }

  protected createNew(name: string, cols: number, rows: number): void {
    const base = newDoc(name.trim() || 'Mapa novo', cols || 24, rows || 18);
    this.open({ ...base, id: this.freeId(base.id) });
  }

  protected importGame(id: string): void {
    const map = MAPS.find((m) => m.id === id);
    if (!map) return;
    // fase em JSON: o documento original, sem perder nada na volta
    const fase = FASES.find((f) => f.id === id);
    const doc = fase ? { ...parseDoc(fase.doc), id: `estudio-${id}` } : fromGameMap(map);
    this.open({ ...doc, name: `${map.name} (cópia)`, id: this.freeId(doc.id) });
  }

  protected openStored(id: string): void {
    const doc = loadStoredMap(id);
    if (doc) this.open(doc);
  }

  protected deleteStored(info: StoredMapInfo): void {
    if (!confirm(`Apagar o mapa “${info.name}” deste navegador?`)) return;
    deleteStoredMap(info.id);
    this.stored.set(listStoredMaps());
    if (info.id === this.doc().id) this.open(newDoc('Meu mapa'));
  }

  protected duplicate(): void {
    const d = this.doc();
    this.open({ ...d, name: `${d.name} (cópia)`, id: this.freeId(docId(`${d.name} copia`)) });
  }

  /** Id que ainda não existe entre os guardados nem entre os mapas do jogo. */
  private freeId(id: string): string {
    const used = new Set([...listStoredMaps().map((m) => m.id), ...MAPS.map((m) => m.id)]);
    if (!used.has(id)) return id;
    let n = 2;
    while (used.has(`${id}-${n}`)) n++;
    return `${id}-${n}`;
  }

  protected exportJson(): void {
    const doc = this.doc();
    const blob = new Blob([JSON.stringify(doc, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = this.officialFile();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  protected async importJson(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const doc = parseDoc(await file.text());
      // um JSON de fase oficial tem o id do jogo: guardado aqui, ganha o `estudio-` (senão o jogo
      // abriria a fase oficial no lugar dele)
      const id = MAPS.some((m) => m.id === doc.id) ? `estudio-${doc.id}` : doc.id;
      const taken = listStoredMaps().some((m) => m.id === id) && id !== this.doc().id;
      this.open({ ...doc, id: taken ? this.freeId(id) : id });
      this.say(`Mapa “${doc.name}” importado.`);
    } catch (e) {
      this.say(`Arquivo não é um mapa: ${(e as Error).message}`);
    }
  }

  /** Salva e abre a partida neste mapa numa aba nova (o construtor continua aberto aqui). */
  protected play(): void {
    if (this.errors()) {
      this.say('Corrija os erros da conferência antes de jogar.');
      return;
    }
    this.save();
    const id = this.doc().id;
    // um save automático deste mapa seria de antes da edição
    if (this.saves.read('auto')?.mapId === id) this.saves.clear('auto');
    window.open(`${location.pathname}${location.search}#/jogo/${id}`, '_blank');
  }

  protected snapshot(): void {
    const url = this.view?.snapshot();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${this.doc().id}.png`;
    a.click();
  }

  protected setWallView(v: WallView): void {
    this.wallView.set(v);
    this.view?.setWallView(v);
  }

  protected toggleRoofs(): void {
    this.roofs.update((v) => !v);
    this.view?.setRoofs(this.roofs());
  }

  protected togglePan(): void {
    this.panMode.update((v) => !v);
    this.view?.setPanMode(this.panMode());
  }

  protected frame(): void {
    this.view?.frameMap();
  }

  protected cam(action: 'left' | 'right' | 'in' | 'out'): void {
    if (action === 'left') this.view?.rotateBy(Math.PI / 4);
    if (action === 'right') this.view?.rotateBy(-Math.PI / 4);
    if (action === 'in') this.view?.zoomBy(0.8);
    if (action === 'out') this.view?.zoomBy(1.25);
  }

  // ---------- teclado ----------

  protected onKey(ev: KeyboardEvent): void {
    const target = ev.target as HTMLElement;
    if (target.closest('input, textarea, select')) return;
    const key = ev.key.toLowerCase();
    const mod = ev.ctrlKey || ev.metaKey;
    const handled = (): void => ev.preventDefault();
    if (mod && key === 'z') return handled(), ev.shiftKey ? this.redo() : this.undo();
    if (mod && key === 'y') return handled(), this.redo();
    if (mod && key === 's') return handled(), void this.save();
    if (mod && key === 'd') return handled(), this.duplicate();
    if (mod) return;
    if (key === 'escape') {
      this.ctl.cancel();
      this.view?.setPreview(null);
      this.menu.set(null);
      return this.select(null);
    }
    if (key === 'delete' || key === 'backspace') return handled(), this.deleteSelection();
    if (key === 'r') return handled(), this.rotate(ev.shiftKey ? -30 : 30);
    if (key === 'h') return handled(), this.setWallView(this.wallView() === 'altas' ? 'baixas' : 'altas');
    if (key === '[') return handled(), this.setOpt('brush', Math.max(0, this.ctl.opts.brush - 1));
    if (key === ']') return handled(), this.setOpt('brush', Math.min(4, this.ctl.opts.brush + 1));
    const pan = 2.5;
    if (key === 'w' || key === 'arrowup') return handled(), this.view?.panBy(0, pan);
    if (key === 's' || key === 'arrowdown') return handled(), this.view?.panBy(0, -pan);
    if (key === 'a' || key === 'arrowleft') return handled(), this.view?.panBy(-pan, 0);
    if (key === 'd' || key === 'arrowright') return handled(), this.view?.panBy(pan, 0);
    if (key === 'q') return handled(), this.cam(ev.shiftKey ? 'right' : 'left');
    if (key === '+' || key === '=') return handled(), this.cam('in');
    if (key === '-') return handled(), this.cam('out');
    if (key === ' ' && !ev.repeat) return handled(), this.togglePan();
    const tool = TOOLS.find((t) => t.key === key);
    if (tool) return handled(), this.setTool(tool.id);
  }

  ngOnDestroy(): void {
    if (!this.saved()) this.save();
    clearTimeout(this.saveTimer);
    clearTimeout(this.sayTimer);
    this.view?.dispose();
  }
}
