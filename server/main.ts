/**
 * Sobe o servidor do jogo (ver `docs/multiplayer.md`, "Servidor").
 *
 * - Desenvolvimento: `npm run server` (recarrega ao salvar; serve o último `npm run build`).
 * - Produção / rede local: `npm run build && npm run server:start`.
 *
 * Variáveis de ambiente (todas opcionais):
 * - `PORT` (8080) e `HOST` (0.0.0.0);
 * - `STATIC_DIR`: pasta do build (`dist/ibama-game/browser`, a partir de onde o comando roda);
 * - `ALLOWED_ORIGINS`: origens aceitas no WebSocket, separadas por vírgula (`*` = qualquer);
 *   sem ela, só a mesma origem da página;
 * - `MAX_ROOMS` (200), `MAX_CONNECTIONS` (600), `MAX_CONNECTIONS_PER_IP` (20; 0 = sem limite),
 *   `ROOM_IDLE_MINUTES` (15; a sala de espera vazia fecha em 2);
 * - `TRUST_PROXY=1`: atrás do proxy do serviço que publica, o endereço vem do `X-Forwarded-For`;
 * - `DEFAULT_MAP` (aeroporto);
 * - `TEST_CASE`: só para os testes de ponta a ponta (`tools/e2e-coop.mjs`): toda partida começa
 *   nas posições de um caso de teste (`game/test-cases.ts`, `testCaseStart`), se o mapa for o dele;
 * - `TEST_SEED`: só para testes: os dados saem de um sorteio previsível com essa semente.
 */
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { DEFAULT_OPTIONS, startServer } from './server';
import { setupMatch } from '../src/app/game/engine/setup';
import { findTestCase, testCaseStart } from '../src/app/game/test-cases';
import { seededRng } from './seeded';

const env = process.env;
const num = (v: string | undefined, fallback: number): number => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** Endereços IPv4 da rede local desta máquina (para os outros abrirem). */
function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => !!i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address);
}

const options = {
  ...DEFAULT_OPTIONS,
  port: num(env['PORT'], DEFAULT_OPTIONS.port),
  host: env['HOST'] || DEFAULT_OPTIONS.host,
  staticDir: resolve(env['STATIC_DIR'] || 'dist/ibama-game/browser'),
  allowedOrigins: (env['ALLOWED_ORIGINS'] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  maxRooms: num(env['MAX_ROOMS'], DEFAULT_OPTIONS.maxRooms),
  maxConnections: num(env['MAX_CONNECTIONS'], DEFAULT_OPTIONS.maxConnections),
  idleMs: num(env['ROOM_IDLE_MINUTES'], DEFAULT_OPTIONS.idleMs / 60_000) * 60_000,
  defaultMapId: env['DEFAULT_MAP'] || DEFAULT_OPTIONS.defaultMapId,
  maxConnectionsPerIp: num(env['MAX_CONNECTIONS_PER_IP'], DEFAULT_OPTIONS.maxConnectionsPerIp),
  trustProxy: env['TRUST_PROXY'] === '1',
  setupMatch: testCaseSetup(env['TEST_CASE']),
  rng: testSeed(env['TEST_SEED']),
};

/** `TEST_SEED`: dados previsíveis (só para testes). */
function testSeed(seed: string | undefined): (() => number) | undefined {
  if (!seed) return undefined;
  console.log(`  TEST_SEED: dados previsíveis (semente ${seed})`);
  return seededRng(Number(seed) || 1);
}

/** `TEST_CASE`: a partida começa na situação do caso de teste (só para testes). */
function testCaseSetup(id: string | undefined): typeof setupMatch | undefined {
  const testCase = findTestCase(id ?? null);
  if (!testCase) return undefined;
  console.log(`  TEST_CASE: as partidas em ${testCase.mapId} começam em "${testCase.name}"`);
  return (setup) => {
    const res = setupMatch(setup);
    if ('error' in res || setup.mapId !== testCase.mapId) return res;
    return { ...res, state: testCaseStart(res.state, testCase) };
  };
}

startServer(options).then(
  (server) => {
    console.log(`Servidor do Jogo do Ibama na porta ${server.port}`);
    console.log(`  build: ${options.staticDir}`);
    console.log(`  neste computador: http://localhost:${server.port}`);
    const lan = lanAddresses();
    if (lan.length) {
      console.log('  na rede local (os outros jogadores abrem):');
      for (const ip of lan) console.log(`    http://${ip}:${server.port}`);
    }
    const stop = () => {
      console.log('Desligando...');
      void server.close().then(() => process.exit(0));
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  },
  (err: NodeJS.ErrnoException) => {
    console.error(
      err.code === 'EADDRINUSE'
        ? `A porta ${options.port} já está em uso: rode com outra, por exemplo PORT=8081 npm run server:start`
        : `Não deu para subir o servidor: ${err.message}`,
    );
    process.exit(1);
  },
);
