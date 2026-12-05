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
 * - `MAX_ROOMS` (200), `MAX_CONNECTIONS` (600), `ROOM_IDLE_MINUTES` (15);
 * - `DEFAULT_MAP` (aeroporto).
 */
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { DEFAULT_OPTIONS, startServer } from './server';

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
};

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
