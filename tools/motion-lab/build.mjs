// Monta o laboratório de movimento em tools/motion-lab/dist: a página, o script (com three.js e
// o código do jogo empacotados) e os modelos dos três agentes. Uso: ver README.md.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.join(here, 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const assets = [
  'assets/anims/humanoid-base.glb',
  ...['helena', 'davi', 'iara'].map((id) => `assets/characters/${id}/${id}.glb`),
];
// os modelos entram no script em base64 (o servidor do artefato só entrega páginas, scripts e imagens)
const generated = path.join(here, 'models.generated.ts');
fs.writeFileSync(
  generated,
  `export const EMBEDDED: Record<string, string> = ${JSON.stringify(
    Object.fromEntries(assets.map((a) => [a, fs.readFileSync(path.join(root, 'public', a)).toString('base64')])),
  )};\n`,
);

await build({
  entryPoints: [path.join(here, 'lab.ts')],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  outfile: path.join(out, 'lab.js'),
  tsconfig: path.join(root, 'tsconfig.json'),
  logLevel: 'warning',
});
fs.copyFileSync(path.join(here, 'index.html'), path.join(out, 'index.html'));

fs.rmSync(generated);
console.log(`laboratório em ${path.relative(root, out)}`);
