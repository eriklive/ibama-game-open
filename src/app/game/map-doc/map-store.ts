/**
 * Mapas do Estúdio guardados no navegador (`localStorage`): o construtor salva aqui, e a abertura
 * do app (`registerStudioMaps`) põe cada um em `findMap`, para `#/jogo/<id>` abrir a partida.
 * Sem `localStorage` (servidor, modo privado), tudo vira lista vazia.
 */
import { registerMap, unregisterMap } from '../maps';
import { toGameMap } from './convert';
import { MapDoc, parseDoc } from './map-doc';

/** Lista dos mapas guardados (`app.config.ts` olha esta chave antes de baixar este código). */
const INDEX_KEY = 'ibama-estudio-mapas';
const docKey = (id: string) => `ibama-estudio-mapa:${id}`;

/** Resumo de um mapa guardado (para a lista de "Abrir"). */
export interface StoredMapInfo {
  id: string;
  name: string;
  cols: number;
  rows: number;
  savedAt: number;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function listStoredMaps(): StoredMapInfo[] {
  try {
    const raw = storage()?.getItem(INDEX_KEY);
    const list = raw ? (JSON.parse(raw) as StoredMapInfo[]) : [];
    return Array.isArray(list) ? list.sort((a, b) => b.savedAt - a.savedAt) : [];
  } catch {
    return [];
  }
}

export function loadStoredMap(id: string): MapDoc | null {
  try {
    const raw = storage()?.getItem(docKey(id));
    return raw ? parseDoc(raw) : null;
  } catch {
    return null;
  }
}

/** Guarda (e já deixa jogável). Devolve falso se o navegador recusou (cheio, privado). */
export function saveStoredMap(doc: MapDoc, now = Date.now()): boolean {
  const s = storage();
  if (!s) return false;
  try {
    s.setItem(docKey(doc.id), JSON.stringify(doc));
    const list = listStoredMaps().filter((m) => m.id !== doc.id);
    list.push({ id: doc.id, name: doc.name, cols: doc.cols, rows: doc.rows, savedAt: now });
    s.setItem(INDEX_KEY, JSON.stringify(list));
  } catch {
    return false;
  }
  registerDoc(doc);
  return true;
}

export function deleteStoredMap(id: string): void {
  const s = storage();
  if (!s) return;
  try {
    s.removeItem(docKey(id));
    s.setItem(INDEX_KEY, JSON.stringify(listStoredMaps().filter((m) => m.id !== id)));
  } catch {
    // nada a fazer
  }
  unregisterMap(id);
}

/** Deixa o documento jogável em `#/jogo/<id>` (sem guardar). */
export function registerDoc(doc: MapDoc): void {
  try {
    registerMap(toGameMap(doc));
  } catch {
    // mapa quebrado não derruba o app: só não fica jogável
  }
}

/** Na abertura do app: todos os mapas guardados ficam jogáveis. */
export function registerStudioMaps(): void {
  for (const info of listStoredMaps()) {
    const doc = loadStoredMap(info.id);
    if (doc) registerDoc(doc);
  }
}
