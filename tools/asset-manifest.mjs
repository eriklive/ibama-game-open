// Gera public/assets/manifest.json: a lista de todos os arquivos de public/assets (caminho,
// tamanho, tipo). O navegador de assets do Estúdio (#/estudio/assets) lê esta lista, então basta
// soltar um GLB, imagem ou som na pasta para ele aparecer lá. Roda sozinho antes de `npm start`
// e `npm run build` (scripts prestart/prebuild); o arquivo gerado não vai para o git.
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/assets', import.meta.url));
const TYPES = {
  '.glb': 'model', '.gltf': 'model', '.fbx': 'model', '.obj': 'model',
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.svg': 'image',
  '.mp3': 'sound', '.ogg': 'sound', '.wav': 'sound', '.m4a': 'sound',
  '.json': 'data', '.md': 'doc',
};

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return walk(full);
    const path = relative(root, full).split(sep).join('/');
    if (path === 'manifest.json') return [];
    return [{ path: `assets/${path}`, size: statSync(full).size, type: TYPES[extname(e.name).toLowerCase()] ?? 'other' }];
  });
}

const files = walk(root).sort((a, b) => a.path.localeCompare(b.path));
writeFileSync(join(root, 'manifest.json'), JSON.stringify({ files }, null, 1) + '\n');
console.log(`manifest de assets: ${files.length} arquivos`);
