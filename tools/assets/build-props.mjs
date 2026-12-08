// Gera os objetos de cenário feitos por código em public/assets/props/ (GLB, em metros), para o
// construtor do Estúdio pôr no mapa. Hoje: o tambor de óleo de 200 L (0,58 m × 0,88 m).
// Uso: `node tools/assets/build-props.mjs`. O GLTFExporter quer um FileReader (não há no Node).
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const THREE = await import('three');
const { GLTFExporter } = await import(pathToFileURL(require.resolve('three/examples/jsm/exporters/GLTFExporter.js')).href);
globalThis.FileReader = class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((b) => { this.result = b; this.onloadend?.(); this.onload?.(); }); }
  readAsDataURL(blob) { blob.arrayBuffer().then((b) => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(b).toString('base64'); this.onloadend?.(); this.onload?.(); }); }
};
const r = 0.29, h = 0.88;
const blue = new THREE.MeshStandardMaterial({ color: 0x2f5d8a, roughness: 0.55, metalness: 0.35, name: 'pintura' });
const rust = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.9, metalness: 0.2, name: 'ferrugem' });
const lid = new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.4, metalness: 0.7, name: 'tampa' });
const g = new THREE.Group();
g.name = 'tambor';
const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 28), blue);
body.position.y = h / 2;
g.add(body);
for (const y of [0.02, h / 3, (2 * h) / 3, h - 0.02]) {
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(r + 0.004, 0.012, 6, 28).rotateX(Math.PI / 2), y < 0.1 ? rust : blue);
  hoop.position.y = y;
  g.add(hoop);
}
const top = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.01, r - 0.01, 0.01, 28), lid);
top.position.y = h + 0.005;
g.add(top);
const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.025, 10), lid);
cap.position.set(0.15, h + 0.02, 0.05);
g.add(cap);
const scene = new THREE.Scene().add(g);
const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
writeFileSync(fileURLToPath(new URL('../../public/assets/props/tambor.glb', import.meta.url)), Buffer.from(glb));
console.log('ok', glb.byteLength);
