/**
 * Ferramentas do construtor de mapa: o que cada gesto (apertar, arrastar, soltar num hexágono)
 * faz no documento. Sem Angular nem three.js: a tela do construtor só repassa os toques e
 * desenha a prévia e a seleção que saem daqui.
 *
 * Para uma ferramenta nova: uma linha em `TOOLS` e um `case` em `down`/`move`/`up` (e, se tiver
 * prévia, em `hover`).
 */
import { HexCoord, hexDistance, hexKey, hexToWorld } from '../hex';
import type { Ground, HexRect, StructureKind } from '../maps';
import {
  DocWindow, ENEMY_TEMPLATES, MapDoc, ModelSpec, PropDraft, PropKind, addRoom, addWalls, checkDoor, checkProp, checkRoom, checkStand, checkWindow,
  doorAt, enemyAt, eraseAt, fillGround, inBounds, isWall, moveEnemy, moveProp, moveRoom, moveWallRun, paintGround,
  moveWaypoint, placeDoor, placeEnemy, placeProp, placeWindow, propAt, propCovering, draftHexes, rectBetween, roomAt, setStart, setTrees, startAt,
  toggleWaypoint, wallAxisAt, wallLine, wallRun, windowsAt,
} from './map-doc';

export type ToolId = 'select' | 'ground' | 'fill' | 'tree' | 'wall' | 'room' | 'door' | 'window' | 'prop' | 'start' | 'enemy' | 'route' | 'erase';

export interface ToolDef {
  id: ToolId;
  label: string;
  /** Tecla de atalho. */
  key: string;
  /** Ícone (um caractere). */
  icon: string;
  hint: string;
}

/** As ferramentas, na ordem da barra. */
export const TOOLS: ToolDef[] = [
  { id: 'select', label: 'Selecionar', key: 'v', icon: '➤', hint: 'Toque para selecionar; arraste para mudar de lugar (objeto, personagem, cômodo, parede).' },
  { id: 'room', label: 'Cômodo', key: 'c', icon: '▭', hint: 'Arraste um retângulo: paredes em volta e piso dentro.' },
  { id: 'wall', label: 'Parede', key: 'p', icon: '▬', hint: 'Arraste uma linha reta (fileira ou coluna). Dentro de um cômodo vira divisória.' },
  { id: 'door', label: 'Porta', key: 'o', icon: '🚪', hint: 'Toque numa parede de cômodo para abrir uma porta.' },
  { id: 'window', label: 'Janela', key: 'j', icon: '⊞', hint: 'Toque numa parede de casa: a janela fica no lado mais perto do toque.' },
  { id: 'prop', label: 'Objeto', key: 'b', icon: '▣', hint: 'Toque para pôr o objeto escolhido. R gira.' },
  { id: 'ground', label: 'Chão', key: 'g', icon: '◩', hint: 'Arraste para pintar o chão (o pincel pode ser maior).' },
  { id: 'fill', label: 'Balde', key: 'f', icon: '◉', hint: 'Toque para pintar a mancha inteira de mesmo chão.' },
  { id: 'tree', label: 'Mata', key: 't', icon: '♣', hint: 'Arraste para plantar árvores (Shift corta).' },
  { id: 'start', label: 'Início', key: 'i', icon: '★', hint: 'Toque onde o agente escolhido começa.' },
  { id: 'enemy', label: 'Inimigo', key: 'n', icon: '☗', hint: 'Toque para pôr um inimigo parado (vigia).' },
  { id: 'route', label: 'Rota', key: 'u', icon: '⤳', hint: 'Toque no inimigo e depois nos pontos da rota (ida e volta). Toque num ponto para tirar; arraste para mudar.' },
  { id: 'erase', label: 'Borracha', key: 'e', icon: '⌫', hint: 'Arraste para apagar o que estiver por cima.' },
];

export interface ToolOptions {
  ground: Ground;
  /** Raio do pincel (0 = um hexágono). */
  brush: number;
  prop: PropKind;
  /** Arquivo 3D do próximo objeto, quando `prop` é `model` (`assets/props/tambor.glb`). */
  model: string;
  /** Giro do próximo objeto (graus). */
  rot: number;
  roomKind: StructureKind;
  /** Largura da próxima janela (metros). */
  windowWidth: number;
  /** Índice em `ENEMY_TEMPLATES`. */
  enemy: number;
  /** Qual agente a ferramenta de início põe (0, 1, 2). */
  start: number;
}

export const DEFAULT_OPTIONS: ToolOptions = {
  ground: 'dirt',
  brush: 0,
  prop: 'crates',
  model: '',
  rot: 0,
  roomKind: 'house',
  windowWidth: 1.6,
  enemy: 0,
  start: 0,
};

/** O que está selecionado (o inspetor mostra e edita). */
export type Selection =
  | { type: 'prop'; at: HexCoord }
  | { type: 'door'; at: HexCoord }
  | { type: 'window'; window: DocWindow }
  | { type: 'wall'; run: HexCoord[]; axis: 'row' | 'col' }
  | { type: 'room'; id: string }
  | { type: 'start'; index: number }
  | { type: 'enemy'; id: string };

/** Onde o toque caiu: o hexágono e o ponto exato no chão (unidades do mundo, raio 1). */
export interface Hit {
  hex: HexCoord;
  x: number;
  z: number;
  /** Shift/Alt apertado (inverte a ferramenta: cortar árvore, por exemplo). */
  alt?: boolean;
}

/** O que a tela desenha por cima do mapa antes de confirmar. */
export interface Preview {
  /** Hexágonos destacados. */
  hexes: HexCoord[];
  ok: boolean;
  /** Retângulo do cômodo sendo arrastado. */
  rect?: HexRect;
  /** Fantasma do objeto. */
  prop?: { kind: PropKind; rot: number; at: HexCoord; url?: string };
  /** Janela que entraria. */
  window?: DocWindow;
  /** Explicação (por que não dá, ou o tamanho). */
  message?: string;
}

/** Quem guarda o documento e a seleção (a tela do construtor). */
export interface ToolHost {
  doc(): MapDoc;
  /** Novo documento. Mesma `tag` seguida = um passo só no desfazer (arrasto). */
  commit(doc: MapDoc, tag?: string): void;
  /** Fecha o passo do desfazer (fim do arrasto). */
  seal(): void;
  selection(): Selection | null;
  select(sel: Selection | null): void;
  /** Recado curto para a barra de status. */
  say(text: string): void;
  /** Tamanho medido do arquivo 3D (`[x, z]` em metros), se já se sabe (para a pegada do objeto). */
  modelSize?(url: string): [number, number] | undefined;
}

/** Hexágonos do pincel em volta de `h`. */
export function brushHexes(doc: MapDoc, h: HexCoord, radius: number): HexCoord[] {
  const out: HexCoord[] = [];
  for (let col = h.col - radius; col <= h.col + radius; col++) {
    for (let row = h.row - radius - 1; row <= h.row + radius + 1; row++) {
      const x = { col, row };
      if (inBounds(doc, x) && hexDistance(h, x) <= radius) out.push(x);
    }
  }
  return out;
}

/** Janela que o toque escolhe: no hexágono de parede, para o lado do vizinho mais perto do ponto. */
export function windowAt(doc: MapDoc, hit: Hit): DocWindow | null {
  if (!isWall(doc, hit.hex)) return null;
  const c = hexToWorld(hit.hex, 1);
  const axis = wallAxisAt(doc, hit.hex);
  const step = axis === 'row' ? (hit.x >= c.x ? 1 : -1) : hit.z >= c.z ? 1 : -1;
  const other = axis === 'row' ? { col: hit.hex.col + step, row: hit.hex.row } : { col: hit.hex.col, row: hit.hex.row + step };
  const [a, b] = step > 0 ? [hit.hex, other] : [other, hit.hex];
  return { a: { ...a }, b: { ...b } };
}

/** O que há para selecionar no toque (de cima para baixo). */
export function pick(doc: MapDoc, hit: Hit): Selection | null {
  const h = hit.hex;
  const e = enemyAt(doc, h);
  if (e) return { type: 'enemy', id: e.id };
  const s = startAt(doc, h);
  if (s >= 0) return { type: 'start', index: s };
  // objeto grande: qualquer hexágono da pegada escolhe o objeto (pelo hexágono do meio)
  const p = propCovering(doc, h);
  if (p) return { type: 'prop', at: { col: p.col, row: p.row } };
  const w = windowAt(doc, hit);
  const existing = w && windowsAt(doc, h).find((x) => hexKey(x.a) === hexKey(w.a) && hexKey(x.b) === hexKey(w.b));
  if (existing) return { type: 'window', window: existing };
  if (doorAt(doc, h)) return { type: 'door', at: { ...h } };
  if (isWall(doc, h)) {
    const axis = wallAxisAt(doc, h);
    return { type: 'wall', run: wallRun(doc, h, axis), axis };
  }
  const room = roomAt(doc, h);
  if (room) return { type: 'room', id: room.id };
  return null;
}

export class ToolController {
  tool: ToolId = 'select';
  readonly opts: ToolOptions = { ...DEFAULT_OPTIONS };
  preview: Preview | null = null;
  private drag: {
    from: Hit;
    last: HexCoord;
    base: MapDoc;
    tag: string;
    sel: Selection | null;
    /** Ponto da rota sendo arrastado (ferramenta Rota). */
    waypoint?: { id: string; index: number; moved: boolean };
  } | null = null;
  private seq = 0;

  constructor(private readonly host: ToolHost) {}

  get dragging(): boolean {
    return !!this.drag;
  }

  setTool(tool: ToolId): void {
    this.cancel();
    this.tool = tool;
  }

  /** Ponteiro passando (sem apertar): prévia da ferramenta. */
  hover(hit: Hit | null): void {
    if (this.drag) return;
    this.preview = hit ? this.hoverPreview(hit) : null;
  }

  /** O arquivo 3D do próximo objeto, com o tamanho medido quando já se sabe. */
  private modelSpec(): ModelSpec {
    const size = this.opts.model ? this.host.modelSize?.(this.opts.model) : undefined;
    return { url: this.opts.model, ...(size ? { size } : {}) };
  }

  /** O objeto que o toque vai pôr (para conferir a pegada). */
  private propDraft(): PropDraft {
    return { kind: this.opts.prop, rot: this.opts.rot, ...(this.opts.prop === 'model' ? this.modelSpec() : {}) };
  }

  private hoverPreview(hit: Hit): Preview | null {
    const doc = this.host.doc();
    const h = hit.hex;
    const why = (msg: string | null, hexes = [h]): Preview => ({ hexes, ok: !msg, ...(msg ? { message: msg } : {}) });
    switch (this.tool) {
      case 'select':
        return { hexes: [h], ok: true };
      case 'ground':
      case 'tree':
      case 'erase':
        return { hexes: brushHexes(doc, h, this.tool === 'erase' ? 0 : this.opts.brush), ok: true };
      case 'fill':
        return { hexes: [h], ok: true };
      case 'wall':
        return why(inBounds(doc, h) ? null : 'Fora do mapa');
      case 'room':
        return why(inBounds(doc, h) ? null : 'Fora do mapa');
      case 'door':
        return why(checkDoor(doc, h));
      case 'window': {
        const w = windowAt(doc, hit);
        const msg = w ? checkWindow(doc, w.a, w.b) : 'Janela vai numa parede';
        return { ...why(msg, w ? [w.a, w.b] : [h]), ...(w ? { window: { ...w, width: this.opts.windowWidth } } : {}) };
      }
      case 'prop': {
        const draft = this.propDraft();
        const hexes = draftHexes(h, draft);
        return {
          ...why(checkProp(doc, h, draft) ?? (this.opts.prop === 'model' && !this.opts.model ? 'Escolha um arquivo na paleta' : null), hexes),
          prop: { kind: this.opts.prop, rot: this.opts.rot, at: h, ...(this.opts.prop === 'model' ? { url: this.opts.model } : {}) },
        };
      }
      case 'start':
      case 'enemy':
        return why(checkStand(doc, h) ?? (enemyAt(doc, h) ? 'Já há alguém aqui' : null));
      case 'route': {
        if (enemyAt(doc, h)) return { hexes: [h], ok: true };
        const e = this.routeEnemy();
        if (!e) return why('Toque num inimigo primeiro');
        const i = e.patrol.findIndex((p) => hexKey(p) === hexKey(h));
        if (i > 0) return { hexes: [h], ok: true, message: `Tirar o ponto ${i + 1} (ou arrastar)` };
        const blocked = checkStand(doc, h);
        return blocked ? why(blocked) : { hexes: [h], ok: true, message: `Ponto ${e.patrol.length + 1} da rota de ${e.name}` };
      }
    }
  }

  /** O inimigo selecionado (a ferramenta Rota edita a rota dele). */
  private routeEnemy() {
    const sel = this.host.selection();
    return sel?.type === 'enemy' ? this.host.doc().enemies.find((e) => e.id === sel.id) : undefined;
  }

  down(hit: Hit): void {
    const doc = this.host.doc();
    const tag = `${this.tool}-${++this.seq}`;
    this.drag = { from: hit, last: hit.hex, base: doc, tag, sel: null };
    const h = hit.hex;
    switch (this.tool) {
      case 'select': {
        const sel = pick(doc, hit);
        this.host.select(sel);
        this.drag.sel = sel;
        break;
      }
      case 'ground':
      case 'tree':
      case 'erase':
        this.stroke(hit);
        break;
      case 'fill':
        this.host.commit(fillGround(doc, h, this.opts.ground));
        break;
      case 'wall':
      case 'room':
        this.move(hit);
        break;
      case 'door': {
        if (doorAt(doc, h)) {
          this.host.select({ type: 'door', at: { ...h } });
          break;
        }
        const why = checkDoor(doc, h);
        if (why) {
          this.host.say(why);
          break;
        }
        this.host.commit(placeDoor(doc, h));
        this.host.select({ type: 'door', at: { ...h } });
        break;
      }
      case 'window': {
        const w = windowAt(doc, hit);
        const why = w ? checkWindow(doc, w.a, w.b) : 'Janela vai numa parede';
        if (why || !w) {
          this.host.say(why ?? '');
          break;
        }
        const out = placeWindow(doc, w.a, w.b, this.opts.windowWidth);
        this.host.commit(out);
        this.host.select({ type: 'window', window: out.windows[out.windows.length - 1] });
        break;
      }
      case 'prop': {
        const draft = this.propDraft();
        const why = checkProp(doc, h, draft);
        if (why) {
          this.host.say(why);
          break;
        }
        const model = this.opts.prop === 'model' ? this.modelSpec() : undefined;
        const out = placeProp(doc, h, this.opts.prop, this.opts.rot, model);
        if (out === doc) {
          this.host.say('Escolha um arquivo na paleta');
          break;
        }
        this.host.commit(out);
        this.host.select({ type: 'prop', at: { ...h } });
        break;
      }
      case 'start': {
        const out = setStart(doc, this.opts.start, h);
        if (out === doc) {
          this.host.say(checkStand(doc, h) ?? 'Hexágono ocupado');
          break;
        }
        this.host.commit(out);
        this.host.select({ type: 'start', index: this.opts.start });
        this.opts.start = (this.opts.start + 1) % Math.max(1, doc.starts.length);
        break;
      }
      case 'enemy': {
        const out = placeEnemy(doc, h, ENEMY_TEMPLATES[this.opts.enemy] ?? ENEMY_TEMPLATES[0]);
        if (out === doc) {
          this.host.say(checkStand(doc, h) ?? 'Hexágono ocupado');
          break;
        }
        this.host.commit(out);
        this.host.select({ type: 'enemy', id: out.enemies[out.enemies.length - 1].id });
        break;
      }
      case 'route': {
        const other = enemyAt(doc, h);
        if (other) {
          this.host.select({ type: 'enemy', id: other.id });
          break;
        }
        const e = this.routeEnemy();
        if (!e) {
          this.host.say('Toque num inimigo primeiro: a rota é dele.');
          break;
        }
        const i = e.patrol.findIndex((p) => hexKey(p) === hexKey(h));
        if (i > 0) {
          // tirar ou arrastar: decide no soltar
          this.drag.waypoint = { id: e.id, index: i, moved: false };
          break;
        }
        const out = toggleWaypoint(doc, e.id, h);
        if (out === doc) this.host.say(checkStand(doc, h) ?? 'Não dá para pôr o ponto aqui');
        else this.host.commit(out, tag);
        break;
      }
    }
  }

  move(hit: Hit): void {
    const d = this.drag;
    if (!d) return;
    const h = hit.hex;
    const changed = hexKey(h) !== hexKey(d.last);
    d.last = h;
    switch (this.tool) {
      case 'ground':
      case 'tree':
      case 'erase':
        if (changed) this.stroke(hit);
        break;
      case 'wall': {
        const line = wallLine(d.from.hex, h).filter((x) => inBounds(d.base, x));
        this.preview = { hexes: line, ok: line.length > 0, message: `${line.length} hexágono${line.length === 1 ? '' : 's'} de parede` };
        break;
      }
      case 'room': {
        const rect = rectBetween(d.from.hex, h);
        const why = checkRoom(d.base, rect);
        const size = `${rect.cols[1] - rect.cols[0] + 1} × ${rect.rows[1] - rect.rows[0] + 1}`;
        this.preview = { hexes: [], rect, ok: !why, message: why ? `${size} · ${why}` : size };
        break;
      }
      case 'select':
        if (changed) this.dragSelection(h);
        break;
      case 'route': {
        const w = d.waypoint;
        if (!w || !changed) break;
        w.moved = true;
        this.host.commit(moveWaypoint(d.base, w.id, w.index, h), d.tag);
        break;
      }
      default:
        break;
    }
  }

  up(hit: Hit | null): void {
    const d = this.drag;
    if (!d) return;
    if (hit) this.move(hit);
    if (this.tool === 'wall' && this.preview?.hexes.length) {
      this.host.commit(addWalls(d.base, this.preview.hexes));
      const h = this.preview.hexes[0];
      if (isWall(this.host.doc(), h)) this.host.select({ type: 'wall', run: wallRun(this.host.doc(), h, wallAxisAt(this.host.doc(), h)), axis: wallAxisAt(this.host.doc(), h) });
    }
    if (this.tool === 'room' && this.preview?.rect) {
      if (this.preview.ok) {
        const out = addRoom(d.base, this.preview.rect, this.opts.roomKind);
        this.host.commit(out);
        this.host.select({ type: 'room', id: out.rooms[out.rooms.length - 1].id });
      } else if (this.preview.message) {
        this.host.say(this.preview.message);
      }
    }
    if (this.tool === 'route' && d.waypoint && !d.waypoint.moved) {
      this.host.commit(toggleWaypoint(d.base, d.waypoint.id, d.base.enemies.find((e) => e.id === d.waypoint!.id)!.patrol[d.waypoint.index]));
    }
    this.drag = null;
    this.preview = null;
    this.host.seal();
    if (hit) this.hover(hit);
  }

  cancel(): void {
    if (this.drag && (this.tool === 'select' || this.drag.waypoint) && this.host.doc() !== this.drag.base) this.host.commit(this.drag.base, this.drag.tag);
    this.drag = null;
    this.preview = null;
    this.host.seal();
  }

  /** Pincel: chão, mata ou borracha no hexágono (e em volta, pelo raio). */
  private stroke(hit: Hit): void {
    const d = this.drag!;
    const doc = this.host.doc();
    const hexes = brushHexes(doc, hit.hex, this.tool === 'erase' ? 0 : this.opts.brush);
    let out = doc;
    if (this.tool === 'ground') out = paintGround(doc, hexes, this.opts.ground);
    if (this.tool === 'tree') out = setTrees(doc, hexes, !hit.alt);
    if (this.tool === 'erase') out = hexes.reduce((acc, x) => eraseAt(acc, x), doc);
    if (out !== doc) this.host.commit(out, d.tag);
  }

  /**
   * Arrastando com a seleção: o resultado é sempre recalculado a partir do documento do começo
   * do arrasto (`base`), então voltar o ponteiro desfaz no meio do caminho.
   */
  private dragSelection(h: HexCoord): void {
    const d = this.drag!;
    const sel = d.sel;
    if (!sel) return;
    const from = d.from.hex;
    let out = d.base;
    let next: Selection | null = sel;
    switch (sel.type) {
      case 'prop':
        out = moveProp(d.base, sel.at, h);
        if (out !== d.base) next = { type: 'prop', at: { ...h } };
        break;
      case 'start':
        out = setStart(d.base, sel.index, h);
        break;
      case 'enemy':
        out = moveEnemy(d.base, sel.id, h);
        break;
      case 'room':
        out = moveRoom(d.base, sel.id, h.col - from.col, h.row - from.row);
        break;
      case 'wall': {
        const delta = sel.axis === 'row' ? h.row - from.row : h.col - from.col;
        out = moveWallRun(d.base, sel.run, sel.axis, delta);
        if (out !== d.base) {
          const moved = sel.run.map((x) => (sel.axis === 'row' ? { col: x.col, row: x.row + delta } : { col: x.col + delta, row: x.row }));
          const probe = moved.find((x) => isWall(out, x) || doorAt(out, x)) ?? moved[0];
          next = { type: 'wall', run: wallRun(out, probe, sel.axis), axis: sel.axis };
        }
        break;
      }
      default:
        return;
    }
    this.host.commit(out, d.tag);
    // voltou ao começo (ou o lugar não serve): a seleção volta a ser a do começo
    this.host.select(out !== d.base ? next : sel);
  }
}
