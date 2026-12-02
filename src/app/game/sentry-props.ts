import * as THREE from 'three';
import type { Vigia } from './enemies';
import { MOVING_SHADOW_LAYER } from './static-shadow';
import { CIGARETTE, smokeAt } from './sentry-poses';

/**
 * O que o vigia parado tem na mão (ver `EnemySpawn.vigia`): o celular, com a tela acesa, ou o
 * cigarro, com a brasa que acende na tragada e a fumaça (um fiozinho da ponta e a baforada
 * depois da tragada). Preso ao osso da mão direita do modelo; a fumaça sobe no espaço do
 * personagem. O ritmo vem do clipe `smoke` (`smokeAt`).
 */

/** Medidas em metros (o osso da mão está na escala do modelo original). */
const PHONE = { w: 0.08, h: 0.16, d: 0.012 };
const CIG = { r: 0.0045, len: CIGARETTE.length };

const PHONE_BODY = new THREE.BoxGeometry(PHONE.w, PHONE.h, PHONE.d);
const PHONE_SCREEN = new THREE.PlaneGeometry(PHONE.w * 0.86, PHONE.h * 0.88);
const CIG_BODY = new THREE.CylinderGeometry(CIG.r, CIG.r, CIG.len, 8);
const CIG_FILTER = new THREE.CylinderGeometry(CIG.r * 1.05, CIG.r * 1.05, CIG.len * 0.3, 8);
const CIG_EMBER = new THREE.SphereGeometry(CIG.r * 1.25, 8, 6);
const PUFF_COUNT = 14;

const MATS = {
  phone: new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.4, metalness: 0.3 }),
  screen: new THREE.MeshBasicMaterial({ color: 0x9cc8ff }),
  paper: new THREE.MeshStandardMaterial({ color: 0xf1ece0, roughness: 0.8 }),
  filter: new THREE.MeshStandardMaterial({ color: 0xc98a3c, roughness: 0.8 }),
};

let puffTexture: THREE.Texture | null = null;
/** Mancha redonda e macia da fumaça (feita uma vez). */
function puffMap(): THREE.Texture | null {
  if (puffTexture || typeof document === 'undefined') return puffTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  puffTexture = new THREE.CanvasTexture(c);
  return puffTexture;
}

interface Puff {
  sprite: THREE.Sprite;
  age: number;
  life: number;
  /** Deriva por segundo, no espaço do personagem. */
  drift: THREE.Vector3;
  size: number;
  opacity: number;
}

export class SentryProps {
  private readonly held: THREE.Object3D;
  private readonly ember: THREE.MeshBasicMaterial | null = null;
  private readonly emberMesh: THREE.Mesh | null = null;
  private readonly puffs: Puff[] = [];
  private wispTimer = 0;
  private exhaled = false;
  private visible = true;
  private readonly tmp = new THREE.Vector3();

  constructor(
    /** Raiz do personagem (`CharacterRig.object`): a fumaça vive aqui. */
    private readonly root: THREE.Object3D,
    hand: THREE.Object3D,
    private readonly head: THREE.Object3D | null,
    readonly kind: Vigia,
  ) {
    this.held = new THREE.Group();
    if (kind === 'celular') {
      const body = new THREE.Mesh(PHONE_BODY, MATS.phone);
      const screen = new THREE.Mesh(PHONE_SCREEN, MATS.screen);
      screen.position.z = PHONE.d / 2 + 0.0005;
      body.add(screen);
      body.layers.enable(MOVING_SHADOW_LAYER);
      this.held.add(body);
    } else {
      const stick = new THREE.Group();
      const paper = new THREE.Mesh(CIG_BODY, MATS.paper);
      const filter = new THREE.Mesh(CIG_FILTER, MATS.filter);
      filter.position.y = -CIG.len / 2 + (CIG.len * 0.3) / 2;
      this.ember = new THREE.MeshBasicMaterial({ color: 0xff5a1a });
      this.emberMesh = new THREE.Mesh(CIG_EMBER, this.ember);
      this.emberMesh.position.y = CIG.len / 2;
      stick.add(paper, filter, this.emberMesh);
      this.held.add(stick);
      const map = puffMap();
      for (let i = 0; i < PUFF_COUNT; i++) {
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({ map, color: 0xd9d6d0, transparent: true, depthWrite: false, opacity: 0 }),
        );
        sprite.visible = false;
        sprite.renderOrder = 5;
        root.add(sprite);
        this.puffs.push({ sprite, age: 0, life: 1, drift: new THREE.Vector3(), size: 0.2, opacity: 0 });
      }
    }
    hand.add(this.held);
    this.place();
  }

  /**
   * Posição na mão. Eixos do osso da mão direita (medidos no `idle` da biblioteca): +Y segue os
   * dedos, +Z sai pelo lado do polegar e a palma fica em −X. O celular sai do punho para cima
   * (lado do polegar), com o topo inclinado para a frente e a tela virada para o rosto; o cigarro
   * passa entre os dedos, perto da ponta, com o filtro do lado da palma (o que vai à boca) e a
   * brasa para fora, nas costas da mão.
   */
  private place(): void {
    if (this.kind === 'celular') {
      // o topo inclina para a frente (+Y): a tela olha para trás (−Y) e para cima, para os olhos
      const lean = 0.6;
      const long = new THREE.Vector3(0, Math.sin(lean), Math.cos(lean));
      const screen = new THREE.Vector3(0, -Math.cos(lean), Math.sin(lean));
      const side = new THREE.Vector3().crossVectors(long, screen);
      this.held.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, long, screen));
      this.held.position.set(-0.01, 0.05, 0.02).addScaledVector(long, PHONE.h * 0.32);
    } else {
      // deitado no eixo X: o filtro (−Y do cilindro) para a palma (−X), a brasa para fora
      this.held.rotation.set(0, 0, -Math.PI / 2);
      this.held.position.copy(CIGARETTE.center);
    }
  }

  /** Mostra ou esconde o que ele tem na mão (em alerta ou rendido, larga). */
  setVisible(on: boolean): void {
    this.visible = on;
    this.held.visible = on;
    if (!on) for (const p of this.puffs) p.sprite.visible = false;
  }

  /**
   * Um quadro: a brasa e a fumaça seguem o ciclo do cigarro (`phase`, de 0 a 1, ou `null` fora
   * do clipe). `calm`: menos movimento (sem a fumaça).
   */
  update(dt: number, phase: number | null, calm = false): void {
    if (!this.ember || !this.visible) return;
    const s = phase === null ? { lift: 0, drag: 0, exhale: 0 } : smokeAt(phase);
    // brasa: brilha forte na tragada, quase apagada em repouso
    const glow = 0.35 + 0.65 * s.drag;
    this.ember.color.setRGB(1, 0.25 + 0.4 * s.drag, 0.08 * s.drag).multiplyScalar(0.55 + 0.45 * glow);
    this.emberMesh!.scale.setScalar(1 + 0.4 * s.drag);
    for (const p of this.puffs) this.agePuff(p, dt);
    if (calm) return;
    // um fiozinho da ponta, sempre
    this.wispTimer -= dt;
    if (this.wispTimer <= 0) {
      this.wispTimer = 0.32;
      this.emberMesh!.getWorldPosition(this.tmp);
      this.spawn(this.root.worldToLocal(this.tmp), 0.06, 0.28, 1.8, 0.05);
    }
    // a baforada: algumas nuvens saindo da boca, para a frente e para cima
    if (s.exhale > 0.5 && !this.exhaled && this.head) {
      this.exhaled = true;
      this.head.getWorldPosition(this.tmp);
      const mouth = this.root.worldToLocal(this.tmp).add(new THREE.Vector3(0, 0.02, 0.22));
      for (let i = 0; i < 4; i++) this.spawn(mouth.clone(), 0.14 + i * 0.03, 0.55, 2.2 + i * 0.2, 0.35 + i * 0.12);
    } else if (s.exhale < 0.1) this.exhaled = false;
  }

  /** Solta uma nuvem em `at` (espaço do personagem, que olha para +Z). */
  private spawn(at: THREE.Vector3, size: number, opacity: number, life: number, push: number): void {
    const p = this.puffs.find((q) => !q.sprite.visible) ?? this.puffs.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b));
    p.sprite.position.copy(at);
    p.sprite.visible = true;
    p.age = 0;
    p.life = life;
    p.size = size;
    p.opacity = opacity;
    p.drift.set((Math.random() - 0.5) * 0.08, 0.32 + Math.random() * 0.12, push + Math.random() * 0.05);
  }

  private agePuff(p: Puff, dt: number): void {
    if (!p.sprite.visible) return;
    p.age += dt;
    const k = p.age / p.life;
    if (k >= 1) {
      p.sprite.visible = false;
      return;
    }
    // a baforada perde o impulso para a frente e sobe devagar
    p.sprite.position.addScaledVector(p.drift, dt);
    p.drift.z *= Math.exp(-dt * 1.6);
    p.sprite.scale.setScalar(p.size * (1 + k * 2.2));
    (p.sprite.material as THREE.SpriteMaterial).opacity = p.opacity * Math.min(1, k * 6) * (1 - k);
  }

  dispose(): void {
    this.held.removeFromParent();
    this.ember?.dispose();
    for (const p of this.puffs) {
      p.sprite.removeFromParent();
      p.sprite.material.dispose();
    }
  }
}
