import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CharacterRig } from '../../game/character-model';
import { commonDoors, spawnDoors } from '../../game/door';
import { DoorViews } from '../../game/door-view';
import { HEX_STEP, HexCoord, hexKey, hexToWorld, worldToHex } from '../../game/hex';
import { GROUND, WALL_HEIGHT, tone } from '../../game/hex-board';
import { CHARACTERS } from '../../game/maps';
import { METER, MODELS, ModelDef } from '../../game/model-catalog';
import { DocRoom, MapDoc, groundAt, inRect, perimeter, propBlocks } from '../../game/map-doc/map-doc';
import type { Hit, Preview, Selection } from '../../game/map-doc/tools';
import { HANGAR_ROOF, HOUSE_ROOF, buildHangar, buildHouse, buildPlane } from '../../game/scenery';
import { Forest, forestFloor } from '../../game/world-stream';
import { HEX_SIZE, buildProp } from '../catalog';
import { WATER } from '../../game/water';
import { WaterSurface } from '../../game/water-view';

/** Raio visível do hexágono (o mesmo vão entre hexágonos do tabuleiro). */
const TILE_R = 0.94;
const TILE_H = 0.12;
const MAX_MARKS = 4000;

const COLORS = {
  background: 0x203026,
  wallTile: 0x3b4a50,
  coverTile: 0xa8987a,
  wall: 0x56626a,
  ok: 0xa9e4ff,
  bad: 0xff6a5a,
  selection: 0xffd23f,
  enemy: 0xc8323c,
  border: 0xffffff,
  mission: 0xffd23f,
  route: 0xff8a6e,
};

/** Quem ouve os toques do construtor (a tela, que repassa para as ferramentas). */
export interface BuilderEvents {
  down(hit: Hit): void;
  move(hit: Hit): void;
  up(hit: Hit | null): void;
  hover(hit: Hit | null): void;
  cancel(): void;
}

/** Como as paredes aparecem: inteiras ou baixas (para enxergar dentro, como no "modo construção"). */
export type WallView = 'altas' | 'baixas';

interface Pawn {
  holder: THREE.Group;
  rig?: CharacterRig;
  def?: ModelDef;
  loading?: boolean;
}

/**
 * Cena 3D do construtor de mapa: desenha o documento com as mesmas peças do jogo (casa, hangar,
 * portas, carga, mata, avião, personagens) e devolve os toques no chão como hexágonos.
 *
 * Câmera: botão direito gira, o do meio (ou dois dedos) arrasta, a roda aproxima. O botão
 * esquerdo (um dedo) é da ferramenta, a não ser no modo "mão" (`setPanMode`).
 */
export class BuilderView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 600);
  private readonly controls: OrbitControls;
  private readonly clock = new THREE.Clock();
  private readonly resizeObserver: ResizeObserver;
  private readonly sun = new THREE.DirectionalLight(0xfff2dc, 2.4);
  private frame = 0;

  private doc: MapDoc | null = null;
  private tiles: THREE.InstancedMesh | null = null;
  private tileSize = '';
  private water: WaterSurface | null = null;
  private waterSig: string | null = null;
  private pillars: THREE.InstancedMesh | null = null;
  private pillarsOf: unknown = null;
  private readonly forest = new Forest();
  private treesOf: unknown = null;
  private readonly rooms = new Map<string, { sig: string; object: THREE.Object3D }>();
  private doors: DoorViews | null = null;
  private doorsSig = '';
  private readonly props = new Map<string, { sig: string; object: THREE.Object3D }>();
  private plane: THREE.Object3D | null = null;
  private planeSig = '';
  private readonly pawns = new Map<string, Pawn>();
  private border: THREE.LineLoop | null = null;
  private mission: THREE.LineLoop | null = null;
  /** Rotas de patrulha e áreas de vaguear dos inimigos (a do selecionado mais forte). */
  private readonly routes = new THREE.Group();
  private routesSig = '';
  private selectedEnemy: string | null = null;
  private readonly world = new THREE.Group();
  private readonly structures = new THREE.Group();

  private readonly marks: THREE.InstancedMesh;
  private readonly selMarks: THREE.InstancedMesh;
  private ghost: { sig: string; object: THREE.Object3D } | null = null;
  private readonly windowGhost: THREE.Mesh;
  private wallView: WallView = 'altas';
  private roofs = false;

  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly pointers = new Map<number, PointerEvent>();
  private toolPointer: number | null = null;
  private panMode = false;
  private readonly frusta = [new THREE.Frustum()];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly events: BuilderEvents,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(COLORS.background);

    this.scene.add(new THREE.HemisphereLight(0xe4f1ff, 0x4a3f2c, 1.5));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);
    this.scene.add(this.world, this.structures, this.forest.root, this.routes);

    const hex = new THREE.CircleGeometry(TILE_R * 0.98, 6).rotateX(-Math.PI / 2);
    const markMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false });
    this.marks = new THREE.InstancedMesh(hex, markMat, MAX_MARKS);
    this.marks.count = 0;
    this.marks.renderOrder = 10;
    this.marks.frustumCulled = false;
    const selMat = new THREE.MeshBasicMaterial({ color: COLORS.selection, transparent: true, opacity: 0.5, depthWrite: false });
    this.selMarks = new THREE.InstancedMesh(hex, selMat, MAX_MARKS);
    this.selMarks.count = 0;
    this.selMarks.renderOrder = 9;
    this.selMarks.frustumCulled = false;
    this.windowGhost = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 0.4),
      new THREE.MeshBasicMaterial({ color: COLORS.ok, transparent: true, opacity: 0.5, depthWrite: false }),
    );
    this.windowGhost.visible = false;
    this.windowGhost.renderOrder = 11;
    this.scene.add(this.marks, this.selMarks, this.windowGhost);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 220;
    this.controls.maxPolarAngle = 1.4;
    this.setPanMode(false);

    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onCancel);
    canvas.addEventListener('pointerleave', this.onLeave);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    this.resize();
    this.loop();
  }

  // ---------- documento ----------

  /** Desenha o documento (só o que mudou é montado de novo). */
  setDoc(doc: MapDoc): void {
    const first = !this.doc || this.doc.id !== doc.id || this.doc.cols !== doc.cols || this.doc.rows !== doc.rows;
    this.doc = doc;
    this.syncTiles(doc);
    this.syncPillars(doc);
    this.syncTrees(doc);
    this.syncRooms(doc);
    this.syncDoors(doc);
    this.syncProps(doc);
    this.syncPlane(doc);
    this.syncPawns(doc);
    this.syncOutline(doc);
    this.syncRoutes(doc);
    if (first) this.frameMap();
  }

  private syncTiles(doc: MapDoc): void {
    const size = `${doc.cols}x${doc.rows}`;
    if (size !== this.tileSize) {
      this.tiles?.removeFromParent();
      this.tiles?.dispose();
      const geo = new THREE.CylinderGeometry(TILE_R * 0.985, TILE_R, TILE_H, 6).rotateY(Math.PI / 6).translate(0, -TILE_H / 2, 0);
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.92 }), doc.cols * doc.rows);
      mesh.receiveShadow = true;
      const m = new THREE.Matrix4();
      let i = 0;
      for (let row = 0; row < doc.rows; row++) {
        for (let col = 0; col < doc.cols; col++) {
          const c = hexToWorld({ col, row }, HEX_SIZE);
          mesh.setMatrixAt(i++, m.makeTranslation(c.x, 0, c.z));
        }
      }
      this.tiles = mesh;
      this.tileSize = size;
      this.world.add(mesh);
    }
    const tiles = this.tiles!;
    const color = new THREE.Color();
    this.syncWater(doc);
    const walls = new Set([...doc.walls, ...doc.doors].map(hexKey));
    const trees = new Set(doc.trees.map(hexKey));
    const cover = new Set(doc.props.filter(propBlocks).map(hexKey));
    let i = 0;
    for (let row = 0; row < doc.rows; row++) {
      for (let col = 0; col < doc.cols; col++) {
        const h = { col, row };
        const k = hexKey(h);
        const inRoom = doc.rooms.some((r) => inRect(h, r.rect));
        if (trees.has(k)) color.set(forestFloor(h));
        else if (walls.has(k) && !inRoom) color.set(COLORS.wallTile);
        else if (cover.has(k)) color.set(COLORS.coverTile);
        else color.set(GROUND[groundAt(doc, h)][tone(h)]);
        tiles.setColorAt(i++, color);
      }
    }
    if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
  }

  /** Água: o leito desce e a superfície (a mesma do jogo) cobre os hexágonos de água. */
  private syncWater(doc: MapDoc): void {
    const keys = new Set<string>();
    for (let row = 0; row < doc.rows; row++) for (let col = 0; col < doc.cols; col++) if (groundAt(doc, { col, row }) === 'water') keys.add(hexKey({ col, row }));
    const sig = [...keys].join(' ');
    if (sig === this.waterSig && this.tiles?.userData['water'] === this.waterSig) return;
    this.waterSig = sig;
    const tiles = this.tiles!;
    tiles.userData['water'] = sig;
    const m = new THREE.Matrix4();
    let i = 0;
    for (let row = 0; row < doc.rows; row++) {
      for (let col = 0; col < doc.cols; col++) {
        const c = hexToWorld({ col, row }, HEX_SIZE);
        tiles.setMatrixAt(i++, m.makeTranslation(c.x, keys.has(hexKey({ col, row })) ? WATER.bed : 0, c.z));
      }
    }
    tiles.instanceMatrix.needsUpdate = true;
    this.water?.dispose();
    this.water = null;
    if (!keys.size) return;
    const hexes = [...keys].map((k) => {
      const [col, row] = k.split(',').map(Number);
      return { col, row };
    });
    this.water = new WaterSurface(hexes, (h) => keys.has(hexKey(h)), HEX_SIZE);
    this.water.mesh.raycast = () => {}; // o clique atravessa até o hexágono
    this.world.add(this.water.mesh);
  }

  /** Paredes soltas (fora dos cômodos): pilares de pedra, como no tabuleiro. */
  private syncPillars(doc: MapDoc): void {
    const key = `${doc.walls.length}|${doc.rooms.length}`;
    if (this.pillarsOf === doc.walls && this.pillars?.userData['rooms'] === key) return;
    this.pillarsOf = doc.walls;
    this.pillars?.removeFromParent();
    this.pillars?.dispose();
    const free = doc.walls.filter((h) => !doc.rooms.some((r) => inRect(h, r.rect)));
    const r = TILE_R * 0.92;
    const geo = new THREE.CylinderGeometry(r * 0.9, r, WALL_HEIGHT, 6).rotateY(Math.PI / 6).translate(0, WALL_HEIGHT / 2, 0);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: COLORS.wall, roughness: 0.95 }), Math.max(1, free.length));
    mesh.count = free.length;
    mesh.castShadow = mesh.receiveShadow = true;
    const m = new THREE.Matrix4();
    free.forEach((h, i) => {
      const c = hexToWorld(h, HEX_SIZE);
      const s = 0.85 + ((h.col * 13 + h.row * 7) % 5) * 0.07;
      mesh.setMatrixAt(i, m.makeScale(1, s, 1).setPosition(c.x, 0, c.z));
    });
    mesh.userData['rooms'] = key;
    this.pillars = mesh;
    this.world.add(mesh);
  }

  private syncTrees(doc: MapDoc): void {
    if (this.treesOf === doc.trees) return;
    this.treesOf = doc.trees;
    const box = new THREE.Box3(new THREE.Vector3(-10, -1, -10), new THREE.Vector3(doc.cols * 1.5 + 10, 20, doc.rows * HEX_STEP + 10));
    this.forest.set('mapa', doc.trees, HEX_SIZE, box);
  }

  private roomSig(doc: MapDoc, room: DocRoom): string {
    const inside = (list: readonly HexCoord[]) => list.filter((h) => inRect(h, room.rect)).map(hexKey).sort().join(' ');
    const windows = doc.windows
      .filter((w) => inRect(w.a, room.rect) && inRect(w.b, room.rect))
      .map((w) => `${hexKey(w.a)}-${hexKey(w.b)}-${w.width ?? ''}`)
      .sort()
      .join(' ');
    return `${room.kind}|${room.rect.cols}|${room.rect.rows}|${inside(doc.walls)}|${inside(doc.doors)}|${windows}`;
  }

  private syncRooms(doc: MapDoc): void {
    const wallKeys = new Set(doc.walls.map(hexKey));
    const doorKeys = new Set(doc.doors.map(hexKey));
    const seen = new Set<string>();
    for (const room of doc.rooms) {
      seen.add(room.id);
      const sig = this.roomSig(doc, room);
      const old = this.rooms.get(room.id);
      if (old?.sig === sig) continue;
      if (old) this.disposeObject(old.object);
      const windows = doc.windows
        .filter((w) => inRect(w.a, room.rect) && inRect(w.b, room.rect))
        .map((w): [HexCoord, HexCoord, number?] => (w.width ? [w.a, w.b, w.width] : [w.a, w.b]));
      const object =
        room.kind === 'hangar'
          ? buildHangar(room.rect, wallKeys, HEX_SIZE)
          : buildHouse(room.rect, wallKeys, HEX_SIZE, doorKeys, windows);
      object.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
      });
      this.rooms.set(room.id, { sig, object });
      this.structures.add(object);
    }
    for (const [id, r] of this.rooms) {
      if (seen.has(id)) continue;
      this.disposeObject(r.object);
      this.rooms.delete(id);
    }
    this.applyWallView();
  }

  private syncDoors(doc: MapDoc): void {
    const doors = commonDoors(doc.doors).filter((d) => doc.rooms.some((r) => inRect(d, r.rect)));
    const sig = JSON.stringify([doors, doc.doors, doc.rooms.map((r) => r.rect), doc.walls.length]);
    if (sig === this.doorsSig) return;
    this.doorsSig = sig;
    if (this.doors) this.disposeObject(this.doors.group);
    this.doors = null;
    if (!doors.length) return;
    const solid = new Set([...doc.walls, ...doc.doors].map(hexKey));
    const views = new DoorViews(doors, doc.rooms.map((r) => r.rect), HEX_SIZE, solid);
    const specs = Object.fromEntries(doc.doors.filter((d) => d.state).map((d) => [hexKey(d), { state: d.state!, lock: d.lock }]));
    views.setStates(spawnDoors(doors, specs), true);
    this.doors = views;
    this.structures.add(views.group);
  }

  private syncProps(doc: MapDoc): void {
    const seen = new Set<string>();
    for (const p of doc.props) {
      const k = hexKey(p);
      seen.add(k);
      const sig = `${p.kind}|${p.rot ?? 0}|${p.url ?? ''}|${p.scale ?? 1}`;
      const old = this.props.get(k);
      if (old?.sig === sig) continue;
      if (old) this.disposeObject(old.object);
      const object = buildProp(p.kind, p, p.rot ?? 0, p.url ? { url: p.url, scale: p.scale } : undefined);
      const c = hexToWorld(p, HEX_SIZE);
      const holder = new THREE.Group().add(object);
      holder.position.set(c.x, 0, c.z);
      holder.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
      });
      this.props.set(k, { sig, object: holder });
      this.world.add(holder);
    }
    for (const [k, p] of this.props) {
      if (seen.has(k)) continue;
      this.disposeObject(p.object);
      this.props.delete(k);
    }
  }

  private syncPlane(doc: MapDoc): void {
    const sig = doc.plane.map(hexKey).join(' ');
    if (sig === this.planeSig) return;
    this.planeSig = sig;
    if (this.plane) this.disposeObject(this.plane);
    this.plane = null;
    if (!doc.plane.length) return;
    const box = new THREE.Box3();
    for (const h of doc.plane) {
      const c = hexToWorld(h, HEX_SIZE);
      box.expandByPoint(new THREE.Vector3(c.x, 0, c.z));
    }
    const plane = buildPlane();
    plane.scale.setScalar(2);
    plane.position.copy(box.getCenter(new THREE.Vector3()));
    plane.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
    this.plane = plane;
    this.world.add(plane);
  }

  /** Agentes (inícios) e inimigos: o modelo do jogo, parado; um pino colorido enquanto carrega. */
  private syncPawns(doc: MapDoc): void {
    const want = new Map<string, { at: HexCoord; def?: ModelDef; color: number; facing?: number; label: string }>();
    doc.starts.forEach((s, i) => {
      const c = CHARACTERS[i];
      want.set(`start:${i}`, { at: s, def: c?.model, color: c?.color ?? 0xffffff, label: `${i + 1}` });
    });
    for (const e of doc.enemies) {
      const at = e.patrol[0];
      if (!at) continue;
      const def = e.model ? (MODELS as Record<string, ModelDef>)[e.model] : undefined;
      let facing: number | undefined;
      const look = e.facing ?? e.patrol[1];
      if (look) {
        const a = hexToWorld(at, HEX_SIZE);
        const b = hexToWorld(look, HEX_SIZE);
        facing = Math.atan2(b.x - a.x, b.z - a.z);
      }
      want.set(`enemy:${e.id}`, { at, def, color: COLORS.enemy, facing, label: e.name });
    }
    for (const [key, w] of want) {
      let pawn = this.pawns.get(key);
      if (pawn && pawn.def !== w.def) {
        this.disposePawn(pawn);
        pawn = undefined;
      }
      if (!pawn) {
        pawn = this.makePawn(w.color, w.label, key.startsWith('enemy'));
        pawn.def = w.def;
        this.pawns.set(key, pawn);
        this.world.add(pawn.holder);
        if (w.def) void this.loadRig(pawn, w.def);
      }
      const c = hexToWorld(w.at, HEX_SIZE);
      pawn.holder.position.set(c.x, 0, c.z);
      pawn.holder.rotation.y = w.facing ?? 0;
    }
    for (const [key, pawn] of this.pawns) {
      if (want.has(key)) continue;
      this.disposePawn(pawn);
      this.pawns.delete(key);
    }
  }

  private makePawn(color: number, label: string, enemy: boolean): Pawn {
    const holder = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.6, 0.06, 24),
      new THREE.MeshStandardMaterial({ color, roughness: 0.6, emissive: color, emissiveIntensity: 0.25 }),
    );
    base.position.y = 0.03;
    holder.add(base);
    const pin = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 1.2, 4, 12), new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
    pin.position.y = 0.85;
    pin.castShadow = true;
    pin.name = 'pino';
    holder.add(pin);
    if (enemy) {
      // seta para onde olha
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 10).rotateX(Math.PI / 2), base.material);
      arrow.position.set(0, 0.08, 0.72);
      holder.add(arrow);
    }
    const tag = this.label(label, enemy ? '#ffb4a8' : '#ffffff');
    tag.position.y = 3.1;
    holder.add(tag);
    return { holder };
  }

  private async loadRig(pawn: Pawn, def: ModelDef): Promise<void> {
    try {
      const rig = await CharacterRig.load(def);
      if (!this.isPawnAlive(pawn) || pawn.def !== def) return rig.dispose();
      rig.play('idle', 0);
      rig.object.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = true;
      });
      pawn.rig = rig;
      pawn.holder.getObjectByName('pino')?.removeFromParent();
      pawn.holder.add(rig.object);
    } catch {
      // fica o pino
    }
  }

  private isPawnAlive(pawn: Pawn): boolean {
    return [...this.pawns.values()].includes(pawn);
  }

  private disposePawn(pawn: Pawn): void {
    pawn.rig?.dispose();
    pawn.holder.removeFromParent();
  }

  private label(text: string, color: string): THREE.Sprite {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d')!;
    ctx.font = '700 44px Nunito, system-ui, sans-serif';
    const w = Math.ceil(ctx.measureText(text).width) + 36;
    c.width = w;
    c.height = 64;
    ctx.font = '700 44px Nunito, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(10,18,22,0.78)';
    ctx.beginPath();
    ctx.roundRect(0, 0, w, 64, 20);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 18, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sprite.scale.set((w / 64) * 0.55, 0.55, 1);
    sprite.renderOrder = 20;
    return sprite;
  }

  private syncOutline(doc: MapDoc): void {
    this.border?.removeFromParent();
    const x1 = (doc.cols - 1) * 1.5 + 1;
    const z1 = (doc.rows - 0.5) * HEX_STEP + 0.1;
    const pts = [new THREE.Vector3(-1, 0.02, -HEX_STEP / 2 - 0.1), new THREE.Vector3(x1, 0.02, -HEX_STEP / 2 - 0.1), new THREE.Vector3(x1, 0.02, z1), new THREE.Vector3(-1, 0.02, z1)];
    this.border = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: COLORS.border, transparent: true, opacity: 0.35 }));
    this.scene.add(this.border);
    this.mission?.removeFromParent();
    this.mission = null;
    if (doc.mission) {
      const c = hexToWorld(doc.mission.center, HEX_SIZE);
      const r = doc.mission.radius * HEX_STEP;
      const ring = Array.from({ length: 97 }, (_, i) => new THREE.Vector3(c.x + Math.cos((i / 96) * Math.PI * 2) * r, 0.05, c.z + Math.sin((i / 96) * Math.PI * 2) * r));
      this.mission = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ring), new THREE.LineDashedMaterial({ color: COLORS.mission, dashSize: 0.8, gapSize: 0.5 }));
      this.mission.computeLineDistances();
      this.scene.add(this.mission);
    }
  }

  /**
   * Rota de cada inimigo: linha tracejada de ponto a ponto (em linha reta; no jogo ele contorna o
   * que estiver no caminho) e o número de cada ponto. Quem vagueia mostra o retângulo da área.
   */
  private syncRoutes(doc: MapDoc): void {
    const moving = doc.enemies.filter((e) => e.patrol.length > 1 || e.wander);
    const sig = JSON.stringify([this.selectedEnemy, moving.map((e) => [e.id, e.patrol, e.wander])]);
    if (sig === this.routesSig) return;
    this.routesSig = sig;
    for (const child of [...this.routes.children]) {
      child.removeFromParent();
      const o = child as THREE.Mesh | THREE.Sprite;
      // o sprite usa uma geometria só, de todos: não descartar
      if ((o as THREE.Mesh).isMesh) o.geometry.dispose();
      const m = o.material as THREE.Material & { map?: THREE.Texture | null };
      m.map?.dispose();
      m.dispose();
    }
    const at = (h: HexCoord) => {
      const c = hexToWorld(h, HEX_SIZE);
      return new THREE.Vector3(c.x, 0.09, c.z);
    };
    for (const e of moving) {
      const on = e.id === this.selectedEnemy;
      const material = new THREE.MeshBasicMaterial({ color: COLORS.route, transparent: true, opacity: on ? 0.95 : 0.4, depthTest: false });
      let pts: THREE.Vector3[];
      let closed = false;
      if (e.wander) {
        const a = at({ col: e.wander.cols[0], row: e.wander.rows[0] });
        const b = at({ col: e.wander.cols[1], row: e.wander.rows[1] });
        const x0 = a.x - 0.9;
        const x1 = b.x + 0.9;
        const z0 = a.z - HEX_STEP * 0.5;
        const z1 = b.z + HEX_STEP;
        pts = [new THREE.Vector3(x0, 0.09, z0), new THREE.Vector3(x1, 0.09, z0), new THREE.Vector3(x1, 0.09, z1), new THREE.Vector3(x0, 0.09, z1)];
        closed = true;
      } else {
        pts = e.patrol.map(at);
        if (on) {
          e.patrol.slice(1).forEach((h, i) => {
            const tag = this.label(`${i + 2}`, '#ff8a6e');
            tag.position.copy(at(h)).setY(0.9);
            this.routes.add(tag);
          });
        }
      }
      const width = on ? 0.22 : 0.14;
      // tracejado: pedaços de fita no chão (linha de 1 px some de longe)
      for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const len = a.distanceTo(b);
        const dir = b.clone().sub(a).normalize();
        const angle = Math.atan2(dir.x, dir.z);
        for (let d = 0; d < len; d += 0.9) {
          const piece = Math.min(0.55, len - d);
          const g = new THREE.PlaneGeometry(width, piece).rotateX(-Math.PI / 2);
          const mesh = new THREE.Mesh(g, material);
          mesh.position.copy(a).addScaledVector(dir, d + piece / 2);
          mesh.rotation.y = angle;
          mesh.renderOrder = 12;
          this.routes.add(mesh);
        }
      }
    }
  }

  // ---------- prévia e seleção ----------

  setPreview(p: Preview | null): void {
    const doc = this.doc;
    const hexes = p ? [...p.hexes, ...(p.rect ? perimeter(p.rect) : [])] : [];
    this.fillMarks(this.marks, hexes);
    (this.marks.material as THREE.MeshBasicMaterial).color.set(p?.ok === false ? COLORS.bad : COLORS.ok);
    // fantasma do objeto
    const ghostSig = p?.prop ? `${p.prop.kind}|${p.prop.rot}|${p.ok}|${p.prop.url ?? ''}` : '';
    if (this.ghost && this.ghost.sig !== ghostSig) {
      this.disposeObject(this.ghost.object);
      this.ghost = null;
    }
    if (p?.prop && doc) {
      if (!this.ghost) {
        const object = buildProp(p.prop.kind, p.prop.at, p.prop.rot, p.prop.url ? { url: p.prop.url } : undefined);
        const ghostly = (o: THREE.Object3D) => o.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => {
            const c = m.clone() as THREE.MeshStandardMaterial;
            c.transparent = true;
            c.opacity = 0.55;
            c.depthWrite = false;
            if (!p.ok) c.color?.set(COLORS.bad);
            return c;
          });
          mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
        });
        ghostly(object);
        // o arquivo 3D chega depois: fica fantasma também
        object.addEventListener('childadded', (e) => ghostly(e.child));
        const holder = new THREE.Group().add(object);
        this.ghost = { sig: ghostSig, object: holder };
        this.scene.add(holder);
      }
      const c = hexToWorld(p.prop.at, HEX_SIZE);
      this.ghost.object.position.set(c.x, 0, c.z);
    }
    // vão da janela
    if (p?.window) {
      const a = hexToWorld(p.window.a, HEX_SIZE);
      const b = hexToWorld(p.window.b, HEX_SIZE);
      const row = p.window.a.row === p.window.b.row;
      const width = (p.window.width ?? 0.8) * METER;
      const sill = 0.95 * METER;
      const top = 2.0 * METER;
      // nas fileiras, a parede passa na média das fileiras par e ímpar (ver `buildHouse`)
      const z = row ? hexToWorld({ col: 0, row: p.window.a.row }, HEX_SIZE).z + HEX_STEP / 4 : (a.z + b.z) / 2;
      this.windowGhost.position.set((a.x + b.x) / 2, (sill + top) / 2 * this.wallScale(), z);
      this.windowGhost.scale.set(width, (top - sill) * this.wallScale(), 1);
      this.windowGhost.rotation.y = row ? 0 : Math.PI / 2;
      (this.windowGhost.material as THREE.MeshBasicMaterial).color.set(p.ok ? COLORS.ok : COLORS.bad);
      this.windowGhost.visible = true;
    } else {
      this.windowGhost.visible = false;
    }
  }

  setSelection(sel: Selection | null): void {
    const doc = this.doc;
    let hexes: HexCoord[] = [];
    this.selectedEnemy = sel?.type === 'enemy' ? sel.id : null;
    if (doc) this.syncRoutes(doc);
    if (sel && doc) {
      if (sel.type === 'prop' || sel.type === 'door') hexes = [sel.at];
      if (sel.type === 'window') hexes = [sel.window.a, sel.window.b];
      if (sel.type === 'wall') hexes = sel.run;
      if (sel.type === 'room') {
        const r = doc.rooms.find((x) => x.id === sel.id);
        if (r) hexes = perimeter(r.rect);
      }
      if (sel.type === 'start' && doc.starts[sel.index]) hexes = [doc.starts[sel.index]];
      if (sel.type === 'enemy') {
        const e = doc.enemies.find((x) => x.id === sel.id);
        if (e) hexes = [...e.patrol, ...(e.facing ? [] : [])];
      }
    }
    this.fillMarks(this.selMarks, hexes, 0.03);
  }

  private fillMarks(mesh: THREE.InstancedMesh, hexes: readonly HexCoord[], y = 0.04): void {
    const m = new THREE.Matrix4();
    const n = Math.min(hexes.length, MAX_MARKS);
    for (let i = 0; i < n; i++) {
      const c = hexToWorld(hexes[i], HEX_SIZE);
      mesh.setMatrixAt(i, m.makeTranslation(c.x, y, c.z));
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- vista ----------

  setWallView(view: WallView): void {
    this.wallView = view;
    this.applyWallView();
  }

  setRoofs(on: boolean): void {
    this.roofs = on;
    this.applyWallView();
  }

  private wallScale(): number {
    return this.wallView === 'baixas' ? 0.32 : 1;
  }

  private applyWallView(): void {
    const s = this.wallScale();
    this.structures.scale.y = s;
    for (const { object } of this.rooms.values()) {
      for (const name of [HOUSE_ROOF, HANGAR_ROOF]) {
        const roof = object.getObjectByName(name);
        if (roof) roof.visible = this.roofs && s === 1;
      }
    }
  }

  /** Modo mão: o botão esquerdo (um dedo) arrasta a câmera em vez de usar a ferramenta. */
  setPanMode(on: boolean): void {
    this.panMode = on;
    this.controls.mouseButtons = {
      LEFT: on ? THREE.MOUSE.PAN : (null as unknown as THREE.MOUSE),
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    this.controls.touches = {
      ONE: on ? THREE.TOUCH.PAN : (null as unknown as THREE.TOUCH),
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };
  }

  /** Arrasta a câmera no chão (dx para a direita da tela, dz para a frente), em unidades do mundo. */
  panBy(dx: number, dz: number): void {
    const yaw = this.controls.getAzimuthalAngle();
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const step = right.multiplyScalar(dx).add(fwd.multiplyScalar(dz));
    this.controls.target.add(step);
    this.camera.position.add(step);
  }

  /** Gira a câmera em volta do ponto que ela olha (radianos). */
  rotateBy(angle: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    this.camera.position.copy(this.controls.target).add(offset);
  }

  zoomBy(factor: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(factor);
    const len = THREE.MathUtils.clamp(offset.length(), this.controls.minDistance, this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).add(offset.setLength(len));
  }

  /** Câmera de cima, olhando o mapa inteiro. */
  frameMap(): void {
    const doc = this.doc;
    if (!doc) return;
    const w = doc.cols * 1.5;
    const d = doc.rows * HEX_STEP;
    const center = new THREE.Vector3(w / 2, 0, d / 2);
    // a distância que cabe o mapa inteiro na altura e na largura da vista
    const fov = (this.camera.fov * Math.PI) / 180;
    const fit = Math.max(d / (2 * Math.tan(fov / 2)), w / (2 * Math.tan(fov / 2) * this.camera.aspect));
    const dist = Math.min(this.controls.maxDistance, fit * 1.15 + 4);
    this.controls.target.copy(center);
    this.camera.position.copy(center).add(new THREE.Vector3(0, dist * 0.87, dist * 0.5));
    this.controls.update();
  }

  /** Leva a câmera até o hexágono. */
  focusHex(h: HexCoord): void {
    const c = hexToWorld(h, HEX_SIZE);
    const step = new THREE.Vector3(c.x, 0, c.z).sub(this.controls.target);
    this.controls.target.add(step);
    this.camera.position.add(step);
    const offset = this.camera.position.clone().sub(this.controls.target);
    if (offset.length() > 24) this.camera.position.copy(this.controls.target).add(offset.setLength(24));
  }

  /** Onde o centro do hexágono aparece na página (px), para os testes de ponta a ponta. */
  screenOf(h: HexCoord, offset = { x: 0, z: 0 }): { x: number; y: number } {
    const c = hexToWorld(h, HEX_SIZE);
    const p = new THREE.Vector3(c.x + offset.x, 0, c.z + offset.z).project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  snapshot(): string {
    this.renderer.render(this.scene, this.camera);
    return this.canvas.toDataURL('image/png');
  }

  // ---------- toques ----------

  private hitAt(ev: PointerEvent): Hit | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, p)) return null;
    return { hex: worldToHex(p.x, p.z, HEX_SIZE), x: p.x, z: p.z, alt: ev.shiftKey || ev.altKey };
  }

  private readonly onDown = (ev: PointerEvent): void => {
    this.pointers.set(ev.pointerId, ev);
    if (this.pointers.size > 1) {
      // segundo dedo: é câmera, a ferramenta desiste
      if (this.toolPointer !== null) this.events.cancel();
      this.toolPointer = null;
      return;
    }
    if (ev.button !== 0 || this.panMode) return;
    const hit = this.hitAt(ev);
    if (!hit) return;
    this.toolPointer = ev.pointerId;
    this.canvas.setPointerCapture(ev.pointerId);
    this.events.down(hit);
  };

  private readonly onMove = (ev: PointerEvent): void => {
    if (this.pointers.has(ev.pointerId)) this.pointers.set(ev.pointerId, ev);
    const hit = this.hitAt(ev);
    if (this.toolPointer === ev.pointerId) {
      if (hit) this.events.move(hit);
    } else if (this.pointers.size === 0) {
      this.events.hover(hit);
    }
  };

  private readonly onUp = (ev: PointerEvent): void => {
    this.pointers.delete(ev.pointerId);
    if (this.toolPointer !== ev.pointerId) return;
    this.toolPointer = null;
    this.events.up(this.hitAt(ev));
  };

  private readonly onCancel = (ev: PointerEvent): void => {
    this.pointers.delete(ev.pointerId);
    if (this.toolPointer === ev.pointerId) this.events.cancel();
    this.toolPointer = null;
  };

  private readonly onLeave = (): void => {
    if (this.toolPointer === null) this.events.hover(null);
  };

  // ---------- quadro ----------

  private resize(): void {
    const el = this.canvas.parentElement ?? this.canvas;
    const w = Math.max(1, el.clientWidth);
    const h = Math.max(1, el.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = (): void => {
    this.frame = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.controls.update();
    // o sol segue o ponto que a câmera olha (sombras nítidas onde se trabalha)
    const t = this.controls.target;
    const dist = this.camera.position.distanceTo(t);
    const s = THREE.MathUtils.clamp(dist * 0.9, 14, 90);
    this.sun.position.set(t.x + 18, 40, t.z + 24);
    this.sun.target.position.copy(t);
    const cam = this.sun.shadow.camera;
    if (cam.right !== s) {
      Object.assign(cam, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 140 });
      cam.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
    this.frusta[0].setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    this.forest.cull(this.frusta, 1);
    this.doors?.update(dt);
    this.water?.update(this.clock.elapsedTime);
    for (const p of this.pawns.values()) p.rig?.update(dt);
    this.renderer.render(this.scene, this.camera);
  };

  private disposeObject(o: THREE.Object3D): void {
    o.removeFromParent();
    o.traverse((x) => {
      const mesh = x as THREE.Mesh;
      // a geometria de um arquivo 3D é de todas as cópias dele (`map-models.ts`)
      if (mesh.isMesh && !mesh.userData['shared']) mesh.geometry?.dispose();
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onCancel);
    this.canvas.removeEventListener('pointerleave', this.onLeave);
    for (const p of this.pawns.values()) p.rig?.dispose();
    this.water?.dispose();
    this.controls.dispose();
    this.forest.dispose();
    this.renderer.dispose();
  }
}
