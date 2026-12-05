#!/usr/bin/env node
/**
 * Roteiro de ponta a ponta do cooperativo, pela interface de verdade: sobe o servidor (o build de
 * produção servido por ele) e joga com DOIS e depois TRÊS navegadores (Chromium do Playwright),
 * entrando pela tela inicial ("Jogar junto"), pegando os agentes na sala de espera e jogando a
 * partida. Ver docs/multiplayer.md, "Como testar".
 *
 *   npm run e2e:coop                    # = npm run build && npm run server:build && node tools/e2e-coop.mjs
 *   node tools/e2e-coop.mjs             # sem montar de novo (o build e o servidor já prontos)
 *
 * Variáveis: `PORT` (8130), `OUT` (pasta das capturas, ./e2e-out), `HEADED=1` (navegadores
 * visíveis), `ONLY=2` ou `ONLY=3` (um cenário só). O Playwright vem do `require` (não está no
 * package.json); o Chromium usa o swiftshader para o WebGL.
 *
 * Os gestos são cliques nos `data-testid` e no tabuleiro (o centro do hexágono, que a tela diz
 * onde fica). Para conferir o estado, a tela publica umas leituras em `window.__ibama.jogo` quando
 * `localStorage['ibama.e2e']` é `'1'` (`game/e2e-probe.ts`). O servidor sobe com `TEST_SEED`: os
 * dados são sempre os mesmos.
 *
 * Sai com código 1 se alguma conferência falhar.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8130);
const BASE = `http://localhost:${PORT}`;
const OUT = resolve(process.env.OUT || 'e2e-out');
mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, what, extra = '') => {
  console.log(`${ok ? '  ok    ' : '  FALHOU'} ${what}${!ok && extra ? `\n          ${extra}` : ''}`);
  if (!ok) failures++;
  return !!ok;
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const title = (t) => console.log(`\n== ${t}`);

// ---------- servidor ----------

let server = null;
function startServer() {
  server = spawn(process.execPath, ['dist/server/main.cjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), TEST_SEED: '7' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => process.env.VERBOSE && process.stdout.write(`[servidor] ${d}`));
  server.stderr.on('data', (d) => process.stderr.write(`[servidor] ${d}`));
  return waitHealthy();
}

async function stopServer(signal = 'SIGTERM') {
  if (!server) return;
  const s = server;
  server = null;
  const gone = new Promise((r) => s.once('exit', r));
  s.kill(signal);
  await Promise.race([gone, pause(5000)]);
}

async function waitHealthy(ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    try {
      if ((await fetch(`${BASE}/saude`)).ok) return true;
    } catch {
      /* ainda subindo */
    }
    await pause(200);
  }
  return false;
}

// ---------- um jogador (um contexto do navegador) ----------

async function openPlayer(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  await ctx.addInitScript(() => {
    localStorage.setItem('ibama.e2e', '1');
    // sem o aviso de cookies por cima
    localStorage.setItem('ibama.analytics', 'denied');
    // o perfil leve: no swiftshader (sem GPU) tudo anda devagar
    localStorage.setItem('ibama.renderMode', 'performance');
    // guarda o que a tela mostrou (o roteiro pode não estar olhando na hora)
    setInterval(() => {
      const v = window.__ibama?.jogo?.view();
      if (!v) return;
      const seen = (window.__seen ??= { notices: [], banners: [], phases: [], interrogation: false });
      if (v.notice && !seen.notices.includes(v.notice)) seen.notices.push(v.notice);
      if (v.banner && !seen.banners.includes(v.banner)) seen.banners.push(v.banner);
      if (!seen.phases.includes(v.phase)) seen.phases.push(v.phase);
      // a sequência de fases (com quem age), para entender uma falha
      const step = `${v.phase}${v.canAct ? '*' : ''}${v.intro ? '+intro' : ''}`;
      if ((seen.trail ??= []).at(-1) !== step) seen.trail.push(step);
    }, 100);
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/vibrate|WebSocket|ERR_CONNECTION_REFUSED|Failed to load resource/.test(m.text()))
      errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const p = { name, ctx, page, errors };
  p.view = () => p.page.evaluate(() => window.__ibama?.jogo?.view() ?? null).catch(() => null);
  p.seen = () => p.page.evaluate(() => window.__seen ?? { notices: [], banners: [], phases: [] }).catch(() => null);
  p.clearSeen = () => p.page.evaluate(() => (window.__seen = { notices: [], banners: [], phases: [] })).catch(() => null);
  /** Espera `fn(view)` dar verdadeiro (fechando lousa e fichas que aparecerem no caminho). */
  p.until = async (fn, ms = 30000) => {
    const t = Date.now();
    for (;;) {
      const v = await p.view();
      if (v && fn(v)) return v;
      if (v) await p.tidy(v);
      if (Date.now() - t > ms) return false;
      await pause(250);
    }
  };
  /** Fecha o que é local e só atrapalha o roteiro: a lousa das lições e as fichas de teste. */
  p.tidy = async (v) => {
    if (v.lesson) await p.tap('lousa-close', 500);
    if (v.checks.some(Boolean)) await p.tap('check-close', 500);
  };
  let fails = 0;
  p.tap = (id, timeout = 20000) =>
    p.page
      .click(`[data-testid="${id}"]`, { timeout })
      .then(() => true)
      .catch(async (e) => {
        if (timeout >= 2000) {
          await p.shot(`falha-${name}-${++fails}-${id}.png`);
          if (process.env.VERBOSE) {
            console.log(`  (${name}: ${id}: ${e.message.split('\n').slice(0, 12).join(' / ')})`);
            // o que está por cima do botão (quem pegou o toque)
            const top = await p.page
              .evaluate((sel) => {
                const el = document.querySelector(sel);
                if (!el) return 'sem o elemento';
                const r = el.getBoundingClientRect();
                const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return `${r.x | 0},${r.y | 0} ${r.width | 0}x${r.height | 0} → ${hit?.outerHTML.slice(0, 160)}`;
              }, `[data-testid="${id}"]`)
              .catch((err) => String(err));
            console.log(`  (por cima: ${top})`);
          }
        }
        return false;
      });
  p.text = (id) =>
    p.page
      .textContent(`[data-testid="${id}"]`, { timeout: 2000 })
      .then((t) => t?.trim() ?? null)
      .catch(() => null);
  p.visible = (id, timeout = 10000) =>
    p.page
      .waitForSelector(`[data-testid="${id}"]`, { timeout })
      .then(() => true)
      .catch(() => false);
  /** Onde fica o hexágono `col,row` na tela (`null`: fora dela, ou embaixo da HUD). */
  p.hexPoint = async (key) => {
    const [col, row] = key.split(',').map(Number);
    const pt = await p.page.evaluate(([c, r]) => window.__ibama?.jogo?.hexPoint(c, r), [col, row]);
    const { width, height } = p.page.viewportSize();
    return pt && pt.x > 240 && pt.x < width - 120 && pt.y > 110 && pt.y < height - 140 ? pt : null;
  };
  /** Toca no hexágono `col,row` do tabuleiro. */
  p.tapHex = async (key) => {
    const pt = await p.hexPoint(key);
    if (!pt) return false;
    await p.page.mouse.click(pt.x, pt.y);
    return true;
  };
  p.shot = (file) => p.page.screenshot({ path: resolve(OUT, file) }).catch(() => undefined);
  return p;
}

/** O estado que a tela mostra, resumido para comparar entre os jogadores. */
const summary = (v) =>
  v &&
  JSON.stringify({ turn: v.turn, active: v.active, positions: v.positions, enemies: v.enemies, over: v.over });

async function sameState(players, what) {
  // espera as filas de levas esvaziarem e confere
  let views = [];
  for (let i = 0; i < 40; i++) {
    views = await Promise.all(players.map((p) => p.view()));
    if (views.every((v) => v && !v.busy) && new Set(views.map(summary)).size === 1) break;
    await pause(500);
  }
  return check(
    new Set(views.map(summary)).size === 1,
    what,
    views.map((v, i) => `${players[i].name}: ${summary(v)}`).join('\n          '),
  );
}

// ---------- tela inicial e sala de espera ----------

async function createRoom(p) {
  await p.page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await p.tap('start-junto');
  await p.page.fill('[data-testid="coop-nome"]', p.name);
  await p.tap('coop-criar');
  if (!(await p.visible('sala-codigo'))) return null;
  return p.text('sala-codigo');
}

async function joinRoom(p, code) {
  await p.page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await p.tap('start-junto');
  await p.page.fill('[data-testid="coop-nome"]', p.name);
  await p.page.fill('[data-testid="coop-codigo"]', code);
  await p.tap('coop-entrar');
  return p.visible('sala-codigo');
}

async function pickAgent(p, agent) {
  await p.tap(`lobby-${agent}`);
  const ok = await p.tap(`sala-pegar-${agent}`);
  if (!ok) return false;
  for (let i = 0; i < 20; i++) {
    if ((await p.text(`sala-dono-${agent}`)) === 'você') return true;
    await pause(250);
  }
  return false;
}

/** Todos na sala, cada um com os seus agentes; o dono começa. Devolve o código. */
async function setupRoom(players, picks) {
  const [host, ...guests] = players;
  const code = await createRoom(host);
  check(!!code && /^[A-Z2-9]{4}$/.test(code), `${host.name} criou a sala pela tela inicial (${code})`);
  for (const g of guests) check(await joinRoom(g, code), `${g.name} entrou na sala com o código`);
  for (const g of players) {
    const shown = await g.page.locator('[data-testid^="sala-jogador-"]').count();
    check(shown === players.length, `${g.name} vê ${players.length} jogadores na sala`, `viu ${shown}`);
  }
  for (const [i, agents] of picks.entries())
    for (const a of agents) check(await pickAgent(players[i], a), `${players[i].name} pegou ${a}`);
  for (const g of guests) {
    const waiting = await g.text('sala-esperando');
    check(!!waiting && waiting.includes(host.name), `${g.name} vê "Esperando ${host.name} começar"`, waiting);
  }
  await host.shot(`${players.length}-sala-dono.png`);
  check(await host.tap('sala-comecar'), `${host.name} começou a missão`);
  for (const p of players) {
    const ok = await p.page
      .waitForURL(new RegExp(`#/jogo/aeroporto\\?sala=${code}`), { timeout: 15000 })
      .then(() => true, () => false);
    check(ok, `${p.name} caiu em #/jogo/aeroporto?sala=${code}`);
  }
  // a abertura da missão aparece para todos; cada um fecha a sua no "Iniciar missão"
  for (const p of players) {
    const intro = await p.until((v) => v.intro, 60000);
    check(!!intro, `${p.name} vê a abertura da missão`);
    // no swiftshader um toque às vezes se perde (a página ocupada com a câmera): tenta de novo
    for (let i = 0; intro && i < 3; i++) {
      await p.tap('intro-start');
      if (await p.until((v) => !v.intro, 15000)) break;
    }
  }
  for (const p of players)
    check(await p.until((v) => !v.intro && v.phase !== 'over', 60000), `${p.name}: a partida abriu`);
  return code;
}

// ---------- a vez ----------

/** Quem joga com o agente `agent` (pelo `canAct` da tela de cada um, na vez dele). */
async function whoActs(players) {
  const views = await Promise.all(players.map((p) => p.view()));
  return players.filter((p, i) => views[i]?.canAct);
}

/** A vez de quem age: espera o dado, confere em quem assiste, confirma, anda e passa. */
async function playTurn(players, actor, opts = {}) {
  const watchers = players.filter((p) => p !== actor);
  const v0 = await actor.until((v) => v.canAct && v.phase === 'rolling' && v.rolled > 0, 90000);
  if (!check(!!v0, `${actor.name} rolou o dado da vez (${v0 && v0.active})`, JSON.stringify({ view: await actor.view(), seen: await actor.seen() }))) return false;
  const agent = v0.active;
  const total = v0.rolled;
  // quem assiste vê os mesmos dados (o mesmo valor) e não age
  for (const w of watchers) {
    const seen = await w.until((v) => v.active === agent && (v.rolled > 0 || v.phase === 'watching'), 30000);
    check(!!seen && !seen.canAct, `${w.name} assiste a vez de ${agent} e não age`);
    check(!!seen && JSON.stringify(seen.dice) === JSON.stringify(v0.dice), `${w.name} vê os mesmos dados (${v0.dice})`);
    const want = `Vez de ${agent[0].toUpperCase()}${agent.slice(1)} (${actor.name})`;
    const banner = (await w.seen())?.banners.includes(want);
    check(banner, `${w.name} vê o aviso "${want}"`);
  }
  if (opts.tryOthers) {
    // quem não está na vez não age: o Passar dele está desligado e o Confirmar nem aparece
    const before = summary(await actor.view());
    for (const w of watchers) {
      await w.tap('roll-confirm', 500);
      await w.tap('pass', 500);
    }
    await pause(1200);
    check(summary(await actor.view()) === before, 'o gesto de quem não está na vez não muda a partida');
  }
  check(await actor.tap('roll-confirm'), `${actor.name} confirmou a rolagem (${total})`);
  const v1 = await actor.until((v) => v.phase === 'moving-choice' && v.destinations.length > 0, 20000);
  if (!check(!!v1, `${actor.name} escolhe o movimento`)) return false;
  // anda para o destino mais longe que der (tenta alguns: um modelo na frente pode pegar o toque)
  const from = v1.positions[agent];
  const dist = (k) => {
    const [c, r] = k.split(',').map(Number);
    return Math.abs(c - from.col) + Math.abs(r - from.row);
  };
  const options = [...v1.destinations].sort((a, b) => dist(b) - dist(a));
  let walked = false;
  let dest = null;
  for (const k of options) {
    if (!(await actor.hexPoint(k))) continue;
    await actor.tapHex(k);
    await pause(400);
    await actor.tapHex(k);
    const moved = await actor.until((v) => v.phase === 'walking' || v.busy || v.positions[agent].col !== from.col || v.positions[agent].row !== from.row, 3000);
    if (moved) {
      walked = true;
      dest = k;
      break;
    }
  }
  if (!check(walked, `${actor.name} tocou no tabuleiro e ${agent} andou (até ${dest})`)) {
    await actor.shot(`falha-${actor.name}-andar-${agent}.png`);
    return false;
  }
  const watched = await Promise.all(watchers.map((w) => w.until((v) => v.phase === 'walking' || v.busy, 15000)));
  watchers.forEach((w, i) => check(!!watched[i], `${w.name} viu ${agent} andar`));
  await actor.until((v) => !v.busy && ['moving-choice', 'rolling', 'watching', 'enemy'].includes(v.phase), 60000);
  await sameState(players, `depois do movimento de ${agent}, todos com o mesmo estado`);
  if (opts.pass === false) return true;
  const v2 = await actor.until((v) => v.phase === 'moving-choice' && !v.busy, 30000);
  if (!v2) return check(false, `${actor.name} voltou à escolha para passar`);
  // com movimento sobrando, o Passar das ferramentas; sem, o Encerrar turno
  const ended = await actor.tap((await actor.page.$('[data-testid="end-turn"]')) ? 'end-turn' : 'pass');
  check(ended, `${actor.name} passou a vez`);
  return true;
}

/** Espera a vez de outro agente (ou o turno inimigo inteiro) e devolve quem joga agora. */
async function nextActor(players, prevAgent, ms = 180000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    for (const p of players) {
      const v = await p.view();
      if (!v) continue;
      await p.tidy(v);
      if (v.canAct && v.active !== prevAgent && v.phase === 'rolling' && !v.busy) return p;
      // um "Perseguir?" ou a escolha de alvo no turno inimigo: deixa ir
      if (v.offer) await p.tap('chase-skip', 500);
      if (v.target) await p.tap('target-skip', 500);
    }
    await pause(300);
  }
  return null;
}

// ---------- cenários ----------

async function scenario(browser, names, picks) {
  const n = names.length;
  title(`${n} jogadores: ${names.join(', ')}`);
  const players = [];
  for (const name of names) players.push(await openPlayer(browser, name));
  const code = await setupRoom(players, picks);
  await sameState(players, 'todos abriram a partida com o mesmo estado');
  for (const [i, agents] of picks.entries()) {
    for (const a of agents) {
      const tag = await players[(i + 1) % n].text(`chip-player-${a}`);
      check(tag === players[i].name, `o retrato de ${a} diz ${players[i].name} na tela de ${players[(i + 1) % n].name}`, tag);
    }
  }

  // cada um joga a própria vez, até a rodada fechar (o turno inimigo anima em todos)
  let actor = (await whoActs(players))[0] ?? (await nextActor(players, null, 60000));
  const order = [];
  for (let turn = 0; turn < 3 && actor; turn++) {
    const agent = (await actor.view()).active;
    order.push(`${agent} (${actor.name})`);
    await playTurn(players, actor, { tryOthers: turn === 0 });
    actor = await nextActor(players, agent);
  }
  console.log(`  vezes jogadas: ${order.join(', ')}`);
  const sawEnemy = await Promise.all(players.map(async (p) => (await p.seen())?.phases.includes('enemy')));
  players.forEach((p, i) => check(sawEnemy[i], `${p.name} viu o turno inimigo animar`));
  check(!!actor, 'a rodada fechou e a vez voltou para um agente');
  if (actor) await sameState(players, 'depois do turno inimigo, todos com o mesmo estado');
  for (const p of players) await p.shot(`${n}-${p.name}-rodada.png`);

  // um recarrega a página no meio
  const reloader = players[n - 1];
  await reloader.page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
  check(await reloader.until((v) => !v.intro, 60000), `${reloader.name} recarregou a página e voltou à partida`);
  await sameState(players, `${reloader.name}, recarregado, vê o mesmo estado`);

  // um fecha a aba: os agentes dele passam para outro, o aviso aparece; ele volta
  const quitter = players[1];
  const others = players.filter((p) => p !== quitter);
  for (const o of others) await o.clearSeen();
  await quitter.page.close();
  const notices = await Promise.all(
    others.map(async (o) => {
      for (let i = 0; i < 60; i++) {
        const s = await o.seen();
        const hit = s?.notices.find((t) => t.startsWith(`${quitter.name} caiu`));
        if (hit) return hit;
        await pause(250);
      }
      return null;
    }),
  );
  others.forEach((o, i) => check(!!notices[i] && /passa para/.test(notices[i]), `${o.name} vê "${notices[i]}"`));
  const moved = picks[1][0];
  const hostTag = await players[0].until((v) => v.players[moved] === players[0].name, 10000);
  check(!!hostTag, `${moved} passou para ${players[0].name} (retrato)`, JSON.stringify((await players[0].view())?.players));
  // volta: nova aba no mesmo contexto (a sessão guardada), pelo "Voltar para a sala"
  quitter.page = await quitter.ctx.newPage();
  const back = await openPage(quitter);
  await back.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await quitter.tap('start-junto');
  check(await quitter.tap('coop-voltar'), `${quitter.name} tocou em "Voltar para a sala"`);
  const rejoined = await back.waitForURL(/#\/jogo\//, { timeout: 15000 }).then(() => true, () => false);
  check(rejoined, `${quitter.name} voltou para a partida`);
  check(await quitter.until((v) => !v.intro, 60000), `${quitter.name}: a partida reabriu`);
  let backNotice = null;
  for (let i = 0; i < 40 && !backNotice; i++) {
    backNotice = (await others[0].seen())?.notices.find((t) => t === `${quitter.name} voltou`) ?? null;
    await pause(250);
  }
  check(!!backNotice, `${others[0].name} vê "${quitter.name} voltou"`);
  await sameState(players, 'depois da volta, todos com o mesmo estado');
  const tagBack = await players[0].until((v) => v.players[moved] === quitter.name, 10000);
  const shown = await players[0].text(`chip-player-${moved}`);
  check(!!tagBack && shown === quitter.name, `${moved} voltou para ${quitter.name} (retrato)`, `${JSON.stringify((await players[0].view())?.players)} / ${shown}`);

  // a vez continua com quem voltou
  actor = await nextActor(players, null, 30000).then((a) => a ?? null);
  if (actor) {
    const agent = (await actor.view()).active;
    await playTurn(players, actor, { pass: false });
    console.log(`  depois da volta: ${agent} (${actor.name}) andou`);
  }

  for (const p of players) {
    const s = await p.seen();
    const refused = (s?.notices ?? []).filter((t) => t.startsWith('Não deu'));
    check(!refused.length, `nenhuma intenção recusada na tela de ${p.name}`, refused.join(' | '));
  }
  return { players, code };
}

/** Uma aba nova do jogador, com os ouvintes de erro. */
async function openPage(p) {
  const page = p.page;
  page.on('console', (m) => {
    if (m.type() === 'error' && !/vibrate|WebSocket|ERR_CONNECTION_REFUSED|Failed to load resource/.test(m.text()))
      p.errors.push(m.text());
  });
  page.on('pageerror', (e) => p.errors.push(`pageerror: ${e.message}`));
  return page;
}

async function leaveRoom(players) {
  title('Sair da sala');
  const [host, leaver] = [players[0], players[players.length - 1]];
  await host.clearSeen();
  await leaver.tap('menu-toggle');
  await leaver.tap('menu-quit');
  check(await leaver.tap('menu-quit'), `${leaver.name} tocou duas vezes em "Sair da sala"`);
  const home = await leaver.page.waitForURL((u) => /#\/?$/.test(u.hash ?? new URL(u).hash), { timeout: 10000 }).then(() => true, () => false);
  check(home, `${leaver.name} voltou à tela inicial`, leaver.page.url());
  let saw = null;
  for (let i = 0; i < 40 && !saw; i++) {
    saw = (await host.seen())?.notices.find((t) => t === `${leaver.name} saiu da sala`) ?? null;
    await pause(250);
  }
  check(!!saw, `${host.name} vê "${leaver.name} saiu da sala"`);
  const stored = await leaver.page.evaluate(() => localStorage.getItem('ibama.net.sessao'));
  check(!stored, `a sessão de ${leaver.name} foi apagada (não volta para a sala)`);
}

async function closedRoom(players) {
  title('Sala fechada (o servidor desliga)');
  await stopServer('SIGTERM');
  for (const p of players) {
    const ok = await p.visible('net-closed', 15000);
    check(ok, `${p.name} vê o aviso de sala encerrada`, await p.text('net-closed'));
  }
  const p = players[0];
  check(await p.tap('net-home'), `${p.name} tocou em "Voltar ao início"`);
  const home = await p.page.waitForURL((u) => /#\/?(\?.*)?$/.test(new URL(u).hash), { timeout: 10000 }).then(() => true, () => false);
  check(home, `${p.name} está na tela inicial`, p.page.url());
  const msg = await p.text('coop-erro');
  console.log(`  mensagem na tela inicial: ${msg ?? '(nenhuma)'}`);
}

// ---------- o roteiro ----------

async function main() {
  let browser;
  const all = [];
  try {
    browser = await chromium.launch({
      headless: !process.env.HEADED,
      args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
    });
    if (process.env.ONLY !== '3') {
      check(await startServer(), `servidor de pé em ${BASE}`);
      const { players } = await scenario(browser, ['Ana', 'Bia'], [['helena', 'davi'], ['iara']]);
      all.push(...players);
      await leaveRoom(players);
      await stopServer();
    }
    if (process.env.ONLY !== '2') {
      check(await startServer(), `servidor de pé em ${BASE}`);
      const { players } = await scenario(browser, ['Ana', 'Bia', 'Caio'], [['helena'], ['davi'], ['iara']]);
      all.push(...players);
      await closedRoom(players);
    }
    for (const p of all)
      check(!p.errors.length, `sem erros no console de ${p.name}`, p.errors.slice(0, 5).join(' | '));
  } finally {
    await browser?.close();
    await stopServer('SIGKILL');
  }
  console.log(failures ? `\n${failures} conferência(s) falharam` : '\ntudo certo');
  console.log(`capturas em ${OUT}`);
  process.exit(failures ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await stopServer('SIGKILL');
  process.exit(1);
});
