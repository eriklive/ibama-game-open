import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { METER } from '../../game/model-catalog';

/** Números do objeto mostrado (medidas em metros). */
export interface ViewStats {
  width: number;
  height: number;
  depth: number;
  triangles: number;
  meshes: number;
  materials: number;
  bones: number;
}

/** Quem anima o objeto mostrado (um `CharacterRig` ou um mixer de GLB solto). */
export interface Animated {
  update(dt: number): void;
}

/**
 * Visor 3D do navegador de assets: gira em volta do objeto (arrastar), aproxima (roda/pinça),
 * mostra o chão em metros e um boneco de referência de 1,70 m ao lado, na escala do jogo.
 */
export class ModelViewer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.05, 500);
  private readonly controls: OrbitControls;
  private readonly holder = new THREE.Group();
  private readonly reference: THREE.Object3D;
  private readonly grid: THREE.GridHelper;
  private readonly clock = new THREE.Clock();
  private readonly resizeObserver: ResizeObserver;
  private animated: Animated | null = null;
  private frame = 0;
  private wire = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(0x26302a);

    this.scene.add(new THREE.HemisphereLight(0xdfeee0, 0x3a3226, 1.4));
    const sun = new THREE.DirectionalLight(0xfff2dc, 2.2);
    sun.position.set(6, 12, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = 12;
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 0.5, far: 60 });
    this.scene.add(sun);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshStandardMaterial({ color: 0x3a4a3c, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    // quadriculado de 1 m (linhas mais fortes a cada 5 m)
    this.grid = new THREE.GridHelper(40 * METER, 40, 0x6f8a72, 0x4d5f50);
    this.grid.position.y = 0.002;
    this.scene.add(this.grid);

    this.reference = this.buildReference();
    this.scene.add(this.holder, this.reference);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.495;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    this.resize();
    this.loop();
  }

  /** Boneco de 1,70 m (a altura da Helena), translúcido, para comparar tamanhos. */
  private buildReference(): THREE.Object3D {
    const h = 1.7 * METER;
    const r = 0.22 * METER;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffd23f, transparent: true, opacity: 0.35, depthWrite: false });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(r, h - 2 * r, 6, 12), mat);
    body.position.y = h / 2;
    const g = new THREE.Group().add(body);
    g.name = 'referencia-1,70m';
    return g;
  }

  /** Mostra um objeto (o anterior sai) e enquadra a câmera nele. */
  show(object: THREE.Object3D, animated: Animated | null = null): ViewStats {
    this.clear();
    object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    this.holder.add(object);
    this.animated = animated;
    this.setWireframe(this.wire);
    return this.frameObject();
  }

  clear(): void {
    for (const child of [...this.holder.children]) this.holder.remove(child);
    this.animated = null;
  }

  /** Enquadra o que está no visor; devolve as medidas. */
  frameObject(): ViewStats {
    this.holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.holder);
    if (box.isEmpty()) box.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    // o boneco fica ao lado do objeto, à esquerda de quem olha
    this.reference.position.set(box.min.x - 0.6 * METER, 0, center.z);
    const radius = Math.max(size.length() / 2, 1.2 * METER);
    const dist = radius / Math.sin((this.camera.fov * Math.PI) / 360);
    this.controls.target.copy(center);
    this.camera.position.copy(center).add(new THREE.Vector3(0.75, 0.55, 1).normalize().multiplyScalar(dist * 1.05));
    this.camera.near = dist / 100;
    this.camera.far = dist * 20;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    return { ...this.count(), width: size.x / METER, height: size.y / METER, depth: size.z / METER };
  }

  private count(): Omit<ViewStats, 'width' | 'height' | 'depth'> {
    let triangles = 0;
    let meshes = 0;
    let bones = 0;
    const materials = new Set<THREE.Material>();
    this.holder.traverse((o) => {
      if ((o as THREE.Bone).isBone) bones++;
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      meshes++;
      const g = mesh.geometry;
      const n = g.index ? g.index.count / 3 : (g.attributes['position']?.count ?? 0) / 3;
      triangles += (mesh as THREE.InstancedMesh).isInstancedMesh ? n * (mesh as THREE.InstancedMesh).count : n;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(m);
    });
    return { triangles: Math.round(triangles), meshes, materials: materials.size, bones };
  }

  setReference(visible: boolean): void {
    this.reference.visible = visible;
  }

  setGrid(visible: boolean): void {
    this.grid.visible = visible;
  }

  setWireframe(on: boolean): void {
    this.wire = on;
    this.holder.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if ('wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = on;
      }
    });
  }

  setAutoRotate(on: boolean): void {
    this.controls.autoRotate = on;
  }

  /** Foto do visor (PNG). */
  snapshot(): string {
    this.renderer.render(this.scene, this.camera);
    return this.canvas.toDataURL('image/png');
  }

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
    this.animated?.update(dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
