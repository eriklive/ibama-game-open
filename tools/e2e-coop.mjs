#!/usr/bin/env node
/**
 * Roteiro de ponta a ponta do cooperativo: sobe o servidor, monta uma sala com dois jogadores
 * por WebSocket e abre a partida em DOIS navegadores (Chromium do Playwright), conferindo o que
 * a tela do jogo online promete (ver docs/multiplayer.md, "Teste de ponta a ponta").
 *
 * Precisa de um build de desenvolvimento (o roteiro lê a tela por `ng.getComponent`, que o build
 * de produção não expõe) e do servidor empacotado:
 *
 *   npx ng build --configuration development && npm run server:build
 *   node tools/e2e-coop.mjs            # PORT=8130, capturas em ./e2e-out
 *
 * Variáveis: `PORT` (porta do servidor que o roteiro sobe), `OUT` (pasta das capturas),
 * `HEADED=1` (navegadores visíveis). O Playwright vem do `require` global (não está no
 * package.json); o Chromium usa o swiftshader para o WebGL.
 *
 * O servidor sobe com `TEST_CASE=abordagem-fuga`: a partida começa com a Iara (da Bia) na pista,
 * à vista do garimpeiro do portão (ver `game/test-cases.ts`). O roteiro:
 *
 * 1. os dois veem o mesmo estado; só quem tem o agente da vez age, o outro vê "Vez de …";
 * 2. a Bia rola e aborda: o garimpeiro foge, ela persegue (Modo Corrida só na tela dela; a Ana vê
 *    "Esperando Bia terminar a corrida…");
 * 3. a Bia passa a vez: o turno inimigo anima nos dois e a vez passa para a Ana;
 * 4. a Ana anda: a Bia vê o movimento animar;
 * 5. a página da Bia recarrega no meio: volta no mesmo estado;
 * 6. o servidor cai: os dois mostram "Reconectando…".
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const WebSocket = require('ws');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8130);
const BASE = `http://localhost:${PORT}`;
const OUT = resolve(process.env.OUT || 'e2e-out');
const MAP = 'aeroporto';
mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FALHOU'} ${what}`);
  if (!ok) failures++;
  return ok;
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- servidor ----------

function startServer() {
  const proc = spawn(process.execPath, ['dist/server/main.cjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), TEST_CASE: 'abordagem-fuga' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout.on('data', (d) => process.env.VERBOSE && process.stdout.write(`[servidor] ${d}`));
  proc.stderr.on('data', (d) => process.stderr.write(`[servidor] ${d}`));
  return proc;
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

// ---------- sala, montada por WebSocket ----------

/** Um jogador falando direto o protocolo (`game/net/protocol.ts`). */
function wsPlayer(first) {
  return new Promise((done, fail) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
    const p = { ws, welcome: null, lobby: null, send: (m) => ws.send(JSON.stringify(m)) };
    const waiters = [];
    p.until = (fn, ms = 5000) =>
      new Promise((ok, no) => {
        if (fn(p)) return ok(true);
        const timer = setTimeout(() => no(new Error('sala: tempo esgotado')), ms);
        waiters.push(() => fn(p) && (clearTimeout(timer), ok(true)));
      });
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      if (m.t === 'welcome') p.welcome = m;
      if (m.t === 'lobby') p.lobby = m.lobby;
      if (m.t === 'error') console.error('sala:', m.reason);
      waiters.forEach((w) => w());
    });
    ws.on('open', () => {
      p.send(first);
      done(p);
    });
    ws.on('error', fail);
  });
}

async function setupRoom() {
  const ana = await wsPlayer({ t: 'create', v: 1, name: 'Ana', mapId: MAP });
  await ana.until((p) => p.welcome && p.lobby);
  const code = ana.welcome.code;
  const bia = await wsPlayer({ t: 'join', v: 1, code, name: 'Bia' });
  await bia.until((p) => p.welcome && p.lobby);
  ana.send({ t: 'pick', agent: 'helena' });
  ana.send({ t: 'pick', agent: 'davi' });
  bia.send({ t: 'pick', agent: 'iara' });
  await ana.until((p) => p.lobby.agents.iara.owner && p.lobby.agents.davi.owner);
  ana.send({ t: 'start' });
  await ana.until((p) => p.lobby.phase === 'playing');
  const sessions = {
    ana: { code, token: ana.welcome.token, name: 'Ana' },
    bia: { code, token: bia.welcome.token, name: 'Bia' },
  };
  // fecha sem `leave`: a sala guarda o lugar, e o navegador volta com o token (`resume`)
  ana.ws.close();
  bia.ws.close();
  return { code, sessions };
}

// ---------- navegadores ----------

async function openPlayer(browser, name, session, code) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // sem o aviso de cookies por cima das capturas
  await ctx.addInitScript(
    ([s]) => {
      localStorage.setItem('ibama.net.sessao', s);
      localStorage.setItem('ibama.analytics', 'denied');
      // as dicas da corrida já vistas (a primeira vez, a corrida para até o gesto)
      localStorage.setItem('ibama.corrida.dicas', 'pular,deslizar,curva');
      // o perfil leve: no swiftshader (sem GPU) a corrida já anda devagar
      localStorage.setItem('ibama.renderMode', 'performance');
      // as lições da lousa (locais de cada jogador) se fecham sozinhas
      setInterval(() => {
        const el = document.querySelector('app-game-screen');
        const c = el && window.ng ? ng.getComponent(el) : null;
        if (c?.lesson?.()) c.closeLesson();
      }, 500);
      // conta as vezes que a tela esteve no turno inimigo (o roteiro pode não estar olhando)
      setInterval(() => {
        const el = document.querySelector('app-game-screen');
        const c = el && window.ng ? ng.getComponent(el) : null;
        if (c?.phase?.() === 'enemy') window.__enemySeen = (window.__enemySeen ?? 0) + 1;
        // e guarda as recusas que a tela mostrou ("Não deu: …"): nenhuma deveria aparecer
        const n = c?.notice?.()?.text;
        if (n?.startsWith('Não deu')) (window.__refused ??= []).includes(n) || window.__refused.push(n);
      }, 100);
    },
    [JSON.stringify(session)],
  );
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/vibrate|WebSocket connection/.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(`${BASE}/#/jogo/${MAP}?sala=${code}`);
  /** Roda `fn(tela, arg)` na página, com a tela do jogo (`GameScreen`). */
  const g = (fn, arg) =>
    page.evaluate(
      ([f, a]) => {
        const el = document.querySelector('app-game-screen');
        return el ? (0, eval)(f)(ng.getComponent(el), a) : null;
      },
      [fn.toString(), arg],
    );
  const until = async (fn, ms = 30000, arg) => {
    const t = Date.now();
    for (;;) {
      const v = await g(fn, arg).catch(() => null);
      if (v) return v;
      if (Date.now() - t > ms) return false;
      await pause(250);
    }
  };
  const shot = (file) => page.screenshot({ path: resolve(OUT, file) });
  /** O estado que a tela mostra, resumido para comparar entre os dois. */
  const view = () =>
    g((c) =>
      JSON.stringify({
        round: c.core().round,
        active: c.core().order[c.core().activeIndex],
        positions: c.core().positions,
        enemies: c.core().enemies.map((e) => [e.id, e.status, e.hex]),
      }),
    );
  /** Onde a tela está, para o relato de uma falha. */
  const dump = () =>
    g((c) =>
      JSON.stringify({
        phase: c.phase(),
        active: c.active().id,
        canAct: c.canAct(),
        banner: c.banner()?.text ?? null,
        checks: c.checks().length,
        arrest: c.core().arrest,
        chase: c.core().chase ? { enemy: c.core().chase.enemy, stage: c.core().chase.stage } : null,
        enemyTurn: !!c.core().enemyTurn,
        busy: c.player?.busy,
        movesLeft: c.movesLeft(),
        runner: c.runnerOn(),
        hud: c.chaseHud(),
        notice: c.notice()?.text ?? null,
      }),
    );
  /** Fecha as fichas de teste que esperam o Continuar. */
  const closeChecks = () => g((c) => c.checks().some((k) => k.waiting) && c.closeCheck());
  /** Espera a tela voltar à escolha de movimento, fechando as fichas no caminho. */
  const settle = async (ms = 60000) => {
    const t = Date.now();
    while (Date.now() - t < ms) {
      await closeChecks();
      if (await g((c) => c.phase() === 'moving-choice' && !c.checks().length)) return true;
      await pause(300);
    }
    return false;
  };
  return { name, ctx, page, errors, g, until, shot, view, settle, closeChecks, dump };
}

// ---------- o roteiro ----------

async function main() {
  const server = startServer();
  let browser;
  try {
    check(await waitHealthy(), `servidor de pé em ${BASE}`);
    const { code, sessions } = await setupRoom();
    console.log(`sala ${code}: Ana (Helena, Davi), Bia (Iara)`);

    browser = await chromium.launch({
      headless: !process.env.HEADED,
      args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const ana = await openPlayer(browser, 'Ana', sessions.ana, code);
    const bia = await openPlayer(browser, 'Bia', sessions.bia, code);

    // 1. o mesmo estado; a vez é da Iara (Bia)
    const ready = (c) => c.board && c.core().order.length && !c.intro();
    check((await ana.until(ready)) && (await bia.until(ready)), 'as duas telas abriram a partida');
    // quem abre primeiro joga com os agentes de quem ainda não chegou (a Ana pode ter rolado pela
    // Iara antes da Bia entrar): a Bia está rolando ou já escolhendo o movimento
    check(
      await bia.until((c) => c.rolled() > 0 || c.phase() === 'moving-choice', 60000),
      'a Bia (vez da Iara) rolou o dado',
    );
    await ana.until((c) => c.phase() === 'watching', 30000);
    check((await ana.view()) === (await bia.view()), 'os dois veem o mesmo estado');
    check(await ana.until((c) => c.banner()?.text === 'Vez de Iara (Bia)'), 'a Ana vê "Vez de Iara (Bia)"');
    check(await ana.g((c) => !c.canAct()), 'a Ana não pode agir na vez da Iara');
    check(await bia.g((c) => c.canAct() && !c.banner()), 'a Bia pode agir e não vê aviso');
    check(await ana.g((c) => c.chipPlayer({ id: 'iara' }) === 'Bia'), 'o retrato da Iara diz Bia');
    await ana.shot('1-ana-assiste.png');
    await bia.shot('1-bia-vez.png');

    // quem não está na vez não age: o gesto da Ana não muda nada
    const beforeTry = await bia.view();
    await ana.g((c) => {
      c.confirmRoll();
      c.endTurn();
    });
    await pause(1500);
    check((await bia.view()) === beforeTry, 'o gesto de quem não está na vez não muda a partida');

    // 2. a Bia aborda: o vigia foge e ela persegue
    await bia.g((c) => c.confirmRoll());
    check(await bia.settle(30000), 'a Bia escolhe o movimento');
    check(await bia.g((c) => c.canApproach()), 'a Iara pode abordar o garimpeiro');
    await bia.g((c) => c.startApproach());
    await pause(800);
    await bia.g((c) => c.confirmApproach());
    let offered = false;
    let ran = false;
    let anaWaited = false;
    const t = Date.now();
    // a corrida anda no relógio da cena: sem GPU pode levar minutos
    while (Date.now() - t < 600000) {
      await bia.closeChecks();
      if (await bia.g((c) => !!c.chaseOffer())) {
        offered = true;
        await bia.shot('2-bia-perseguir.png');
        await bia.g((c) => c.pickChase('iara'));
      }
      if (!ran && (await bia.g((c) => c.runnerOn()))) {
        ran = true;
        await pause(1500);
        await bia.shot('2-bia-corrida.png');
      }
      if (ran && !anaWaited && (await ana.g((c) => /^Esperando Bia terminar a corrida/.test(c.banner()?.text ?? '')))) {
        anaWaited = true;
        await ana.shot('2-ana-espera-corrida.png');
      }
      if (ran) await bia.g((c) => c.sprint());
      if (ran && (await bia.g((c) => !c.runnerOn() && !c.chaseHud() && !c.core().chase))) break;
      // a iniciativa pode decidir sem corrida (pegou na largada, ou ele escapou): segue
      if (offered && !ran && (await bia.g((c) => !c.chaseOffer() && !c.core().chase && !c.core().arrest))) break;
      await pause(400);
    }
    check(offered, 'a Bia recebeu o "Perseguir?"');
    if (offered && !ran) {
      console.log('aviso a iniciativa decidiu sem corrida (sorteio do servidor): rode de novo para ver a corrida');
    } else {
      check(ran, 'a corrida abriu na tela da Bia');
      check(anaWaited, 'a Ana viu "Esperando Bia terminar a corrida"');
    }
    check(await ana.g((c) => !c.runnerOn()), 'a corrida não abriu na tela da Ana');
    await bia.settle(30000);
    await ana.until((c) => !c.core().chase, 30000);
    check((await ana.view()) === (await bia.view()), 'depois da corrida, o mesmo estado nos dois');

    // 3. abordar encerra a vez: o turno inimigo anima nos dois, e a vez vai para a Ana
    // (se a vez da Iara ainda estiver aberta, a Bia passa)
    if (await bia.g((c) => c.phase() === 'moving-choice')) await bia.g((c) => c.endTurn());
    let enemyAna = false;
    let enemyBia = false;
    let anaTurn = false;
    const t3 = Date.now();
    while (Date.now() - t3 < 150000) {
      for (const p of [ana, bia]) {
        await p.closeChecks();
        // no turno inimigo, outro suspeito pode correr: deixa ir (não persegue)
        await p.g((c) => {
          if (c.chaseOffer()) c.pickChase(null);
          if (c.targetPrompt()) c.targetCancel();
        });
      }
      if (!enemyAna && (await ana.g((c) => c.phase() === 'enemy'))) {
        enemyAna = true;
        await pause(1500);
        await ana.shot('3-ana-turno-inimigo.png');
      }
      if (!enemyBia && (await bia.g((c) => c.phase() === 'enemy'))) {
        enemyBia = true;
        await bia.shot('3-bia-turno-inimigo.png');
      }
      if (await ana.g((c) => c.canAct() && c.rolled() > 0 && c.phase() === 'rolling')) {
        anaTurn = true;
        break;
      }
      await pause(300);
    }
    const seen = (p) => p.page.evaluate(() => window.__enemySeen ?? 0);
    check((enemyAna || (await seen(ana)) > 0) && (enemyBia || (await seen(bia)) > 0), 'o turno inimigo anima nas duas telas');
    if (!check(anaTurn, 'a vez passou para a Ana (rolou o dado)')) {
      for (const p of [ana, bia]) console.log(`  ${p.name}:`, await p.dump());
    }
    await bia.until((c) => c.rolled() > 0 && c.banner()?.tone === 'turn', 30000);
    check(await bia.g((c) => !c.canAct() && /\(Ana\)$/.test(c.banner()?.text ?? '')), 'a Bia vê "Vez de … (Ana)" e não age');
    check((await ana.view()) === (await bia.view()), 'na vez da Ana, o mesmo estado nos dois');

    // 4. a Ana anda: anima na tela da Bia
    await ana.g((c) => c.confirmRoll());
    const dest = await ana.g((c) => {
      const ds = [...c.destinations()];
      return ds[ds.length - 1];
    });
    await ana.g((c, d) => {
      const [col, row] = d.split(',').map(Number);
      c.tapHex({ col, row });
      c.tapHex({ col, row });
    }, dest);
    const watched = await bia.until((c) => c.phase() === 'walking' || c.board.busy, 20000);
    if (watched) await bia.shot('4-bia-ve-andar.png');
    check(watched, 'a Bia viu o movimento da Ana animar');
    await ana.settle(60000);
    await pause(2000);
    check((await ana.view()) === (await bia.view()), 'depois do movimento, o mesmo estado nos dois');

    for (const p of [ana, bia]) {
      const refused = await p.page.evaluate(() => window.__refused ?? []);
      check(!refused.length, `nenhuma intenção recusada na tela de ${p.name}${refused.length ? `: ${refused.join(' | ')}` : ''}`);
    }

    // 5. a Bia recarrega a página no meio da partida
    const beforeReload = await ana.view();
    await bia.page.reload();
    check(await bia.until(ready, 30000), 'a página recarregada voltou à partida');
    await pause(2000);
    check((await bia.view()) === beforeReload, 'a página recarregada mostra o mesmo estado');
    await bia.shot('5-bia-recarregada.png');

    // 6. o servidor cai: "Reconectando…" nos dois
    server.kill('SIGKILL');
    const strip = (p) => p.page.waitForSelector('[data-testid="net-reconnecting"]', { timeout: 20000 }).then(() => true, () => false);
    const [stripAna, stripBia] = await Promise.all([strip(ana), strip(bia)]);
    check(stripAna && stripBia, 'sem servidor, os dois mostram "Reconectando…"');
    check(await ana.g((c) => !c.canAct()), 'sem servidor, os controles travam');
    await ana.shot('6-ana-reconectando.png');

    for (const p of [ana, bia]) check(!p.errors.length, `sem erros no console de ${p.name}${p.errors.length ? `: ${p.errors.join(' | ')}` : ''}`);
  } finally {
    await browser?.close();
    server.kill('SIGKILL');
  }
  console.log(failures ? `\n${failures} verificação(ões) falharam` : '\ntudo certo');
  console.log(`capturas em ${OUT}`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
