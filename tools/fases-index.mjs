// Gera `src/app/game/fases/index.ts`: a lista dos mapas oficiais em JSON (exportados pelo Estúdio)
// que estão na pasta `src/app/game/fases/`. O nome do arquivo é o id do mapa (`#/jogo/<id>`).
// Roda sozinho antes de `npm start`, `npm run build` e `npm test`; o arquivo gerado vai para o
// repositório (o servidor e os testes o leem sem passar por aqui), e um spec confere que ele bate
// com a pasta.
//
// Uso: `npm run fases` (ou `node tools/fases-index.mjs --check`, que só confere e sai com erro).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'src/app/game/fases');
const OUT = join(DIR, 'index.ts');

const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
const ids = files.map((f) => f.slice(0, -'.json'.length));
const bad = ids.filter((id) => !/^[a-z0-9-]+$/.test(id));
if (bad.length) {
  console.error(`Nome de fase inválido (use letras minúsculas, números e hífen): ${bad.join(', ')}`);
  process.exit(1);
}
const ident = (id) => `fase_${id.replace(/-/g, '_')}`;
const text = [
  '// Gerado por `tools/fases-index.mjs` a partir dos JSON desta pasta: não edite à mão.',
  '// Para pôr uma fase: exporte o mapa no Estúdio e salve aqui como `<id>.json`.',
  ...files.map((f, i) => `import ${ident(ids[i])} from './${f}';`),
  '',
  '/** Mapas oficiais em JSON (documentos do Estúdio), com o id tirado do nome do arquivo. */',
  'export const FASES: { id: string; doc: unknown }[] = [',
  ...ids.map((id) => `  { id: '${id}', doc: ${ident(id)} },`),
  '];',
  '',
].join('\n');

let old = '';
try {
  old = readFileSync(OUT, 'utf8');
} catch {}
if (process.argv.includes('--check')) {
  if (old !== text) {
    console.error('src/app/game/fases/index.ts está desatualizado: rode `npm run fases`.');
    process.exit(1);
  }
} else if (old !== text) {
  writeFileSync(OUT, text);
  console.log(`fases: ${ids.length} mapa(s) em src/app/game/fases/index.ts`);
}
