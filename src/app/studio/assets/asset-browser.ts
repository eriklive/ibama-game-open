import { Component, ElementRef, OnDestroy, WritableSignal, afterNextRender, computed, signal, viewChild } from '@angular/core';
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CharacterRig, ClipName, METER, gltfLoader } from '../../game/character-model';
import { CHARACTER_MODELS, PROCEDURAL, PROPS, buildProp } from '../catalog';
import { Animated, ModelViewer, ViewStats } from './model-viewer';

/** Um item da lista do navegador. */
interface AssetItem {
  id: string;
  name: string;
  group: string;
  /** Linha pequena embaixo do nome (arquivo, altura, tamanho). */
  detail: string;
  kind: 'character' | 'prop' | 'procedural' | 'model' | 'sound' | 'image' | 'file';
  url?: string;
  /** Arquivo arrastado do computador (só nesta visita). */
  local?: File;
}

interface ManifestFile {
  path: string;
  size: number;
  type: string;
}

const GROUP_ORDER = ['Do computador', 'Personagens', 'Objetos', 'Peças montadas', 'Arquivos 3D', 'Sons', 'Imagens', 'Outros arquivos'];

const fmtSize = (bytes: number): string =>
  bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : bytes > 1e3 ? `${Math.round(bytes / 1e3)} kB` : `${bytes} B`;

/**
 * Navegador de assets (`#/estudio/assets`): tudo o que o jogo tem para mostrar — personagens com
 * as animações, objetos de cenário, peças montadas por código e os arquivos de `public/assets` —
 * num visor 3D na escala do jogo. Dá para arrastar um GLB do computador e olhar na hora.
 */
@Component({
  selector: 'app-asset-browser',
  templateUrl: './asset-browser.html',
  styleUrl: './asset-browser.css',
  host: {
    '(dragover)': 'onDragOver($event)',
    '(dragleave)': 'dragging.set(false)',
    '(drop)': 'onDrop($event)',
  },
})
export class AssetBrowser implements OnDestroy {
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private viewer?: ModelViewer;
  private loadSeq = 0;
  private mixer: THREE.AnimationMixer | null = null;
  private rig: CharacterRig | null = null;
  private localUrls: string[] = [];

  protected readonly items = signal<AssetItem[]>(this.builtIn());
  protected readonly query = signal('');
  protected readonly selected = signal<AssetItem | null>(null);
  protected readonly stats = signal<ViewStats | null>(null);
  protected readonly clips = signal<{ name: string; duration: number }[]>([]);
  protected readonly clip = signal<string | null>(null);
  protected readonly speed = signal(1);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly dragging = signal(false);
  protected readonly showReference = signal(true);
  protected readonly showGrid = signal(true);
  protected readonly wireframe = signal(false);
  protected readonly autoRotate = signal(false);

  protected readonly groups = computed(() => {
    const q = this.query().trim().toLowerCase();
    const list = this.items().filter((i) => !q || `${i.name} ${i.detail} ${i.group}`.toLowerCase().includes(q));
    const by = new Map<string, AssetItem[]>();
    for (const item of list) by.set(item.group, [...(by.get(item.group) ?? []), item]);
    return GROUP_ORDER.filter((g) => by.has(g)).map((g) => ({ name: g, items: by.get(g)! }));
  });

  protected readonly shows3d = computed(() => {
    const k = this.selected()?.kind;
    return !k || k === 'character' || k === 'prop' || k === 'procedural' || k === 'model';
  });

  constructor() {
    afterNextRender(() => {
      this.viewer = new ModelViewer(this.canvas().nativeElement);
      this.select(this.items()[0]);
      void this.loadManifest();
    });
  }

  /** O que o jogo já conhece por código (personagens, objetos, peças montadas). */
  private builtIn(): AssetItem[] {
    return [
      ...CHARACTER_MODELS.map(({ id, def }) => ({
        id: `char:${id}`,
        name: id,
        group: 'Personagens',
        detail: `${(def.height / (2 / 1.5)).toFixed(2)} m · ${def.url.split('/').pop()}`,
        kind: 'character' as const,
        url: def.url,
      })),
      ...PROPS.map((p) => ({
        id: `prop:${p.kind}`,
        name: p.name,
        group: 'Objetos',
        detail: `${p.kind} · ${p.height}${p.wall ? ` · encosta no ${p.wall}` : ''}`,
        kind: 'prop' as const,
      })),
      ...PROCEDURAL.map((p) => ({ id: `proc:${p.id}`, name: p.name, group: 'Peças montadas', detail: p.note, kind: 'procedural' as const })),
    ];
  }

  /** Os arquivos de `public/assets` (lista gerada por `tools/asset-manifest.mjs`). */
  private async loadManifest(): Promise<void> {
    try {
      const res = await fetch('assets/manifest.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const { files } = (await res.json()) as { files: ManifestFile[] };
      const used = new Set(CHARACTER_MODELS.map((c) => c.def.url));
      const group: Record<string, string> = { model: 'Arquivos 3D', sound: 'Sons', image: 'Imagens' };
      const extra: AssetItem[] = files
        .filter((f) => !used.has(f.path))
        .map((f) => ({
          id: `file:${f.path}`,
          name: f.path.replace(/^assets\//, ''),
          group: group[f.type] ?? 'Outros arquivos',
          detail: fmtSize(f.size),
          kind: (f.type === 'model' ? 'model' : f.type === 'sound' ? 'sound' : f.type === 'image' ? 'image' : 'file') as AssetItem['kind'],
          url: f.path,
        }));
      this.items.update((list) => [...list, ...extra]);
    } catch {
      // sem a lista (rodou sem `npm start`/`build`): fica só o que vem do código
    }
  }

  protected async select(item: AssetItem | undefined): Promise<void> {
    if (!item) return;
    this.selected.set(item);
    this.error.set(null);
    this.clips.set([]);
    this.clip.set(null);
    this.stats.set(null);
    this.mixer = null;
    this.rig = null;
    const viewer = this.viewer;
    if (!viewer || !this.shows3d()) return;
    const seq = ++this.loadSeq;
    this.loading.set(true);
    try {
      if (item.kind === 'prop') {
        const kind = item.id.slice('prop:'.length) as (typeof PROPS)[number]['kind'];
        this.stats.set(viewer.show(buildProp(kind)));
      } else if (item.kind === 'procedural') {
        const entry = PROCEDURAL.find((p) => `proc:${p.id}` === item.id)!;
        this.stats.set(viewer.show(entry.build()));
      } else if (item.kind === 'character') {
        const def = CHARACTER_MODELS.find((c) => `char:${c.id}` === item.id)!.def;
        const rig = await CharacterRig.load(def);
        if (seq !== this.loadSeq) return rig.dispose();
        this.rig = rig;
        rig.setSpeed(this.speed());
        this.stats.set(viewer.show(rig.object, rig));
        this.clips.set(rig.clipNames.map((name) => ({ name, duration: rig.clipDuration(name) })));
        this.playClip(rig.clipNames.includes('idle') ? 'idle' : rig.clipNames[0]);
      } else if (item.kind === 'model') {
        const gltf = item.local
          ? await gltfLoader.parseAsync(await item.local.arrayBuffer(), '')
          : await gltfLoader.loadAsync(item.url!);
        if (seq !== this.loadSeq) return;
        this.showGltf(gltf);
      }
    } catch (e) {
      if (seq === this.loadSeq) this.error.set(`Não deu para abrir: ${(e as Error).message ?? e}`);
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }

  /** GLB solto: mostra a cena (ou o esqueleto, se só houver clipes) e os clipes que ele tiver. */
  private showGltf(gltf: GLTF): void {
    const root = gltf.scene;
    // o glTF é em metros; o visor (boneco de 1,70 m, medidas) está em unidades do mundo
    root.scale.multiplyScalar(METER);
    let meshes = 0;
    root.traverse((o) => ((o as THREE.Mesh).isMesh ? meshes++ : 0));
    if (!meshes) root.add(new THREE.SkeletonHelper(root));
    const mixer = new THREE.AnimationMixer(root);
    this.mixer = mixer;
    const animated: Animated = { update: (dt) => mixer.update(dt) };
    mixer.timeScale = this.speed();
    this.stats.set(this.viewer!.show(root, animated));
    this.clips.set(gltf.animations.map((c) => ({ name: c.name, duration: c.duration })));
    this.gltfClips = gltf.animations;
    if (gltf.animations[0]) this.playClip(gltf.animations[0].name);
  }
  private gltfClips: THREE.AnimationClip[] = [];

  protected playClip(name: string): void {
    this.clip.set(name);
    if (this.rig) {
      this.rig.play(name as ClipName, 0.2);
    } else if (this.mixer) {
      this.mixer.stopAllAction();
      const clip = this.gltfClips.find((c) => c.name === name);
      if (clip) this.mixer.clipAction(clip).reset().play();
    }
  }

  protected setSpeed(v: number): void {
    this.speed.set(v);
    this.rig?.setSpeed(v);
    if (this.mixer) this.mixer.timeScale = v;
  }

  protected toggle(which: 'reference' | 'grid' | 'wire' | 'rotate'): void {
    if (which === 'reference') this.viewer?.setReference(this.flip(this.showReference));
    if (which === 'grid') this.viewer?.setGrid(this.flip(this.showGrid));
    if (which === 'wire') this.viewer?.setWireframe(this.flip(this.wireframe));
    if (which === 'rotate') this.viewer?.setAutoRotate(this.flip(this.autoRotate));
  }

  private flip(s: WritableSignal<boolean>): boolean {
    s.update((v) => !v);
    return s();
  }

  protected reframe(): void {
    const s = this.viewer?.frameObject();
    if (s) this.stats.set(s);
  }

  protected snapshot(): void {
    const url = this.viewer?.snapshot();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${this.selected()?.name.replace(/[^\w-]+/g, '_') ?? 'asset'}.png`;
    a.click();
  }

  protected copy(text: string): void {
    void navigator.clipboard?.writeText(text);
  }

  // ---------- arrastar arquivo do computador ----------

  protected onDragOver(ev: DragEvent): void {
    if (!ev.dataTransfer?.types.includes('Files')) return;
    ev.preventDefault();
    this.dragging.set(true);
  }

  protected onDrop(ev: DragEvent): void {
    ev.preventDefault();
    this.dragging.set(false);
    this.addFiles([...(ev.dataTransfer?.files ?? [])]);
  }

  protected onPick(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    this.addFiles([...(input.files ?? [])]);
    input.value = '';
  }

  private addFiles(files: File[]): void {
    const added: AssetItem[] = [];
    for (const f of files) {
      const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
      const kind: AssetItem['kind'] = ['glb', 'gltf'].includes(ext)
        ? 'model'
        : ['mp3', 'ogg', 'wav', 'm4a'].includes(ext)
          ? 'sound'
          : ['png', 'jpg', 'jpeg', 'webp', 'svg'].includes(ext)
            ? 'image'
            : 'file';
      const url = URL.createObjectURL(f);
      this.localUrls.push(url);
      added.push({ id: `local:${f.name}:${f.size}:${Date.now()}`, name: f.name, group: 'Do computador', detail: `${fmtSize(f.size)} · só nesta visita`, kind, url, local: f });
    }
    if (!added.length) return;
    this.items.update((list) => [...added, ...list]);
    void this.select(added[0]);
  }

  ngOnDestroy(): void {
    this.rig?.dispose();
    this.viewer?.dispose();
    for (const url of this.localUrls) URL.revokeObjectURL(url);
  }
}
