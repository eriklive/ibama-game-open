/**
 * Arquivos estáticos do build do jogo (`dist/ibama-game/browser`), servidos no mesmo HTTP do
 * WebSocket: na rede local, os outros abrem `http://<ip>:<porta>` e o jogo fala com o servidor
 * na mesma origem (a página HTTPS do GitHub Pages não pode abrir `ws://192.168…`).
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, normalize, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * O arquivo dentro de `root` para o caminho da URL, ou `null` se o caminho tenta sair dele
 * (`..`, barra invertida, byte nulo, codificação inválida).
 */
export function safePath(root: string, urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const base = resolve(root);
  const full = resolve(base, '.' + normalize('/' + decoded));
  return full === base || full.startsWith(base + sep) ? full : null;
}

const isFile = async (path: string): Promise<{ size: number } | null> => {
  try {
    const s = await stat(path);
    return s.isFile() ? { size: s.size } : null;
  } catch {
    return null;
  }
};

/**
 * Serve `req` a partir de `root`. Caminho sem arquivo e sem extensão cai no `index.html` (as
 * rotas do jogo são `#/…`, mas um recarregar em outro caminho não quebra).
 */
export async function serveStatic(
  root: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }
  const path = safePath(root, req.url ?? '/');
  if (!path) {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('caminho inválido');
    return;
  }
  let file = path;
  let info = await isFile(file);
  if (!info && !extname(file)) {
    file = resolve(root, 'index.html');
    info = await isFile(file);
  }
  if (!info) {
    const hasBuild = await isFile(resolve(root, 'index.html'));
    res
      .writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      .end(
        hasBuild
          ? 'não encontrado'
          : 'build do jogo não encontrado: rode "npm run build" antes de subir o servidor',
      );
    return;
  }
  const ext = extname(file).toLowerCase();
  // os arquivos com hash no nome (main-ABC123.js) não mudam; o index.html sempre é conferido
  const hashed = /-[A-Z0-9]{8,}\.(js|css)$/.test(file);
  res.writeHead(200, {
    'content-type': TYPES[ext] ?? 'application/octet-stream',
    'content-length': info.size,
    'cache-control': hashed
      ? 'public, max-age=31536000, immutable'
      : ext === '.html'
        ? 'no-cache'
        : 'public, max-age=600',
    'x-content-type-options': 'nosniff',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res);
}
