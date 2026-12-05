/**
 * Endereço do servidor do jogo. Padrão: a mesma origem da página (rede local: a página veio do
 * próprio servidor, `http://<ip>:<porta>`, e o WebSocket vai para `ws://<ip>:<porta>/ws`). No modo
 * online, o endereço do servidor publicado é configurado (`wss://…`), porque a página do GitHub
 * Pages não é servida por ele.
 */
import { WS_PATH } from './protocol';

/** Chave do `localStorage` com o servidor configurado (modo online). */
export const SERVER_URL_KEY = 'ibama.servidor';

/**
 * A URL do WebSocket. `configured` pode ser `wss://host/ws`, `https://host` (vira
 * `wss://host/ws`) ou só `host:porta`; vazio, usa a origem da página.
 */
export function serverUrl(
  page: { protocol: string; host: string },
  configured?: string | null,
): string {
  const raw = configured?.trim();
  if (raw) {
    if (/^wss?:\/\//i.test(raw)) return raw;
    const http = /^(https?):\/\/(.+?)\/?$/i.exec(raw);
    if (http) return `${http[1].toLowerCase() === 'https' ? 'wss' : 'ws'}://${http[2]}${WS_PATH}`;
    return `${page.protocol === 'https:' ? 'wss' : 'ws'}://${raw.replace(/\/+$/, '')}${WS_PATH}`;
  }
  return `${page.protocol === 'https:' ? 'wss' : 'ws'}://${page.host}${WS_PATH}`;
}
