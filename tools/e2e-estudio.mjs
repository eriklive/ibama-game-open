// Ponta a ponta do Estúdio: serve o build (`dist/ibama-game/browser`), abre o construtor de mapa
// num navegador de verdade e monta uma casa só com cliques e teclas (cômodo, divisória, portas,
// janela, móveis, inimigo, mata, chão). Confere o documento pelo gancho de leitura
// (`window.__ibama.estudio`, ligado por `localStorage['ibama.e2e']`), abre a partida no mapa
// montado e confere que ela começa sem erro. Também passa pelo navegador de assets.
//
// Uso: `npm run e2e:estudio` (faz o build antes). Fotos em `e2e-out/estudio-*.png`.
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// `E2E_DIST`: outro build (para não mexer no `dist` enquanto outro ponta a ponta roda)
const DIST = process.env.E2E_DIST ?? join(ROOT, 'dist/ibama-game/browser');
const OUT = join(ROOT, 'e2e-out');
mkdirSync(OUT, { recursive: true });
if (!existsSync(join(DIST, 'index.html'))) {
  console.error('Sem build: rode `npm run build` antes (ou use `npm run e2e:estudio`).');
  process.exit(1);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const server = createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = join(DIST, path === '/' ? 'index.html' : path);
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, ok));
const BASE = `http://localhost:${server.address().port}/`;

const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? '✔' : '✘'} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
// o aviso do Chrome sobre vibrar antes do primeiro toque (vibração do jogo) não é erro do código
page.on('console', (m) => m.type() === 'error' && !m.text().includes('navigator.vibrate') && errors.push(m.text()));

try {
  await page.goto(`${BASE}#/estudio/mapa`);
  await page.evaluate(() => {
    localStorage.setItem('ibama.e2e', '1');
    localStorage.setItem('ibama.analytics', 'denied');
  });
  await page.reload();
  await page.waitForFunction(() => window.__ibama?.estudio?.screenOf(0, 0), null, { timeout: 30000 });
  await page.waitForTimeout(1000);

  const probe = (fn, ...args) => page.evaluate(([fn, args]) => window.__ibama.estudio[fn](...args), [fn, args]);
  const at = (c, r, dx = 0, dz = 0) => probe('screenOf', c, r, dx, dz);
  const click = async (c, r, dx, dz) => {
    const p = await at(c, r, dx, dz);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(60);
  };
  const drag = async (a, b) => {
    const p = await at(...a);
    const q = await at(...b);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 5 });
    await page.mouse.move(q.x, q.y, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(100);
  };
  const builder = page.locator('app-map-builder');
  const key = async (k) => {
    await builder.focus();
    await page.keyboard.press(k);
    await page.waitForTimeout(40);
  };
  const prop = async (name, c, r) => {
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await click(c, r);
  };

  // mapa novo, para não depender do que o navegador já tinha
  await page.getByRole('button', { name: 'Novo' }).click();
  await page.locator('.menu input').first().fill('Teste E2E');
  await page.getByRole('button', { name: 'Criar' }).click();
  await page.waitForTimeout(500);

  await key('c');
  await drag([4, 3], [13, 9]);
  await key('p');
  await drag([8, 4], [8, 8]);
  await key('o');
  await click(8, 6);
  await click(4, 6);
  await click(11, 9);
  await key('j');
  await click(6, 3, 0.3, 0);
  await key('b');
  await prop('Cama', 6, 8);
  await prop('Armário', 6, 4);
  await prop('Mesa', 10, 6);
  await prop('Caixotes', 12, 4);
  await key('n');
  await click(11, 7);
  await key('t');
  await drag([17, 3], [21, 3]);
  await key('g');
  await drag([2, 10], [2, 16]);

  let doc = await probe('doc');
  check(doc.rooms.length === 1 && doc.rooms[0].rect.cols.join() === '4,13', 'cômodo arrastado');
  check(doc.walls.some((w) => w.col === 8 && w.row === 5), 'divisória');
  check(doc.doors.length === 3, `três portas (${doc.doors.length})`);
  check(doc.windows.length === 1, 'janela');
  check(doc.props.length === 4, `quatro objetos (${doc.props.length})`);
  check(doc.enemies.length === 1, 'inimigo');
  check(doc.trees.length >= 5, 'mata');
  check(doc.ground[12][2] === 'd', 'chão pintado');

  // rota do inimigo: ferramenta Rota, toque nele e nos pontos; depois vaguear e voltar
  await key('u');
  await click(11, 7);
  await click(12, 8);
  await click(10, 4);
  doc = await probe('doc');
  check(doc.enemies[0].patrol.length === 3, `rota com três pontos (${doc.enemies[0].patrol.length})`);
  await page.getByTestId('inimigo-vagueia').click();
  doc = await probe('doc');
  check(!!doc.enemies[0].wander && doc.enemies[0].patrol.length === 1, 'vagueia pelo cômodo');
  await page.screenshot({ path: join(OUT, 'estudio-vagueia.png') });
  await key('Control+z');
  doc = await probe('doc');
  check(doc.enemies[0].patrol.length === 3 && !doc.enemies[0].wander, 'desfazer volta a rota');
  await page.screenshot({ path: join(OUT, 'estudio-rota.png') });

  // objeto de arquivo 3D (GLB de public/assets/props): da paleta para o mapa, e bloqueando
  await key('b');
  await page.getByTestId('arquivo-tambor').click();
  await click(6, 6);
  await page.getByTestId('arquivo-bloqueia').selectOption('high');
  await page.waitForTimeout(1500);
  doc = await probe('doc');
  const drum = doc.props.find((p) => p.kind === 'model');
  check(drum?.url === 'assets/props/tambor.glb' && drum?.blocks === 'high' && drum.col === 6, 'tambor (GLB) no mapa, bloqueando');
  await page.screenshot({ path: join(OUT, 'estudio-glb.png') });

  // arrastar a parede leste do cômodo: o cômodo cresce
  await key('v');
  await drag([13, 6], [15, 6]);
  doc = await probe('doc');
  check(doc.rooms[0].rect.cols.join() === '4,15', 'arrastar a parede redimensiona o cômodo');
  await key('Control+z');
  doc = await probe('doc');
  check(doc.rooms[0].rect.cols.join() === '4,13', 'desfazer');
  const issues = await page.locator('[data-testid=construtor-conferencia] li.erro').count();
  check(issues === 0, 'conferência sem erros');
  await page.screenshot({ path: join(OUT, 'estudio-construtor.png') });

  // a partida no mapa montado
  await page.waitForTimeout(800);
  await page.goto(`${BASE}#/jogo/${doc.id}`);
  // recarregar: o mapa precisa ser achado já na abertura do app (lido do navegador)
  await page.reload();
  await page.waitForTimeout(8000);
  check(page.url().endsWith(`#/jogo/${doc.id}`), 'a partida abre no mapa do Estúdio');
  check((await page.locator('canvas').count()) > 0, 'tabuleiro desenhado');
  const models = await page.evaluate(() => window.__ibama?.jogo?.view().models);
  check(models === 1, `o tambor (GLB) aparece na partida (${models})`);
  await page.screenshot({ path: join(OUT, 'estudio-partida.png') });

  // navegador de assets
  await page.goto(`${BASE}#/estudio/assets`);
  await page.waitForTimeout(2000);
  await page.getByTestId('asset-char:helena').click();
  await page.waitForTimeout(3000);
  check((await page.locator('[data-testid=assets-clipes] li').count()) > 5, 'personagem com animações');
  await page.getByTestId('asset-proc:casa').click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, 'estudio-assets.png') });
  check(errors.length === 0, `sem erros no console${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  failures.push(String(e));
  console.error(e);
} finally {
  await browser.close();
  server.close();
}

if (failures.length) {
  console.error(`\n${failures.length} falha(s).`);
  process.exit(1);
}
console.log('\nEstúdio ok.');
