/**
 * Conferência do documento do Estúdio: o que impede de jogar (erro) e o que vai sair diferente do
 * que se espera no jogo (aviso). Puro; o construtor mostra a lista e leva a câmera ao hexágono.
 */
import { commonDoors } from '../door';
import { HexCoord, hexKey, hexNeighbors, reachableHexes } from '../hex';
import { CHARACTERS, blockedHexes, lowCoverHexes, playArea } from '../maps';
import { toGameMap } from './convert';
import { cabDoorSpot, machineHexes } from '../machine';
import { DocProp, MapDoc, inBounds, inRect, onPerimeter, propBlocks, propHexes, roomAt } from './map-doc';

export interface DocIssue {
  /** `erro` impede de jogar; `aviso` provavelmente não é o que se quer; `nota` só informa. */
  level: 'erro' | 'aviso' | 'nota';
  text: string;
  at?: HexCoord;
}

export function validateDoc(doc: MapDoc): DocIssue[] {
  const issues: DocIssue[] = [];
  const err = (text: string, at?: HexCoord) => issues.push({ level: 'erro', text, ...(at ? { at } : {}) });
  const warn = (text: string, at?: HexCoord) => issues.push({ level: 'aviso', text, ...(at ? { at } : {}) });
  const note = (text: string, at?: HexCoord) => issues.push({ level: 'nota', text, ...(at ? { at } : {}) });

  // personagens: um início por agente, em hexágono livre e todos ligados entre si
  if (doc.starts.length < CHARACTERS.length) err(`Faltam inícios: ${doc.starts.length} de ${CHARACTERS.length} agentes`);
  const map = toGameMap(doc);
  const blocked = new Set([...blockedHexes(map), ...lowCoverHexes(map)]);
  const area = playArea(map);
  doc.starts.forEach((s, i) => {
    if (!inBounds(doc, s)) err(`Início ${i + 1} fora do mapa`, s);
    else if (blocked.has(hexKey(s))) err(`Início ${i + 1} em hexágono bloqueado`, s);
  });
  const first = doc.starts[0];
  const reach = first ? reachableHexes(first, area.hexes.length, area, blocked) : new Set<string>();
  const stuck = (h: HexCoord) => !!first && hexKey(h) !== hexKey(first) && !reach.has(hexKey(h));
  doc.starts.slice(1).forEach((s, i) => {
    if (!blocked.has(hexKey(s)) && stuck(s)) err(`Início ${i + 2} não alcança o início 1`, s);
  });
  for (const e of doc.enemies) {
    const at = e.patrol[0];
    if (!at) {
      err(`${e.name} sem posição`);
      continue;
    }
    if (blocked.has(hexKey(at))) err(`${e.name} em hexágono bloqueado`, at);
    else if (stuck(at)) warn(`${e.name} fica onde os agentes não chegam`, at);
    // rota: cada ponto livre e alcançável a partir de onde ele começa
    if (e.patrol.length > 1 && !e.wander) {
      const own = reachableHexes(at, area.hexes.length, area, blocked);
      e.patrol.slice(1).forEach((p, i) => {
        if (blocked.has(hexKey(p))) warn(`Ponto ${i + 2} da rota de ${e.name} está bloqueado`, p);
        else if (!own.has(hexKey(p))) warn(`${e.name} não chega ao ponto ${i + 2} da rota (fica parado)`, p);
      });
      if (e.vigia) warn(`${e.name} tem rota e vigia: vigia só vale parado`, at);
    }
    if (e.wander) {
      const { cols, rows } = e.wander;
      let free = 0;
      for (let col = cols[0]; col <= cols[1]; col++) for (let row = rows[0]; row <= rows[1]; row++) if (!blocked.has(`${col},${row}`)) free++;
      if (free < 2) warn(`${e.name} vagueia numa área sem espaço`, at);
    }
  }

  // portas e janelas
  const doorKeys = new Set(commonDoors(doc.doors).map(hexKey));
  for (const d of doc.doors) {
    const room = roomAt(doc, d);
    if (!room) err('Porta fora de cômodo (não aparece no jogo)', d);
    else if (doorKeys.has(hexKey(d)) && room.kind === 'hangar' && !onPerimeter(d, room.rect)) warn('Divisória do hangar não aparece no jogo', d);
  }
  // portas lado a lado viram um portão (sempre aberto): uma nota por portão
  for (const gate of clusters(doc.doors.filter((d) => !doorKeys.has(hexKey(d))))) {
    note(`Portão de ${gate.length} portas lado a lado (fica sempre aberto)`, gate[0]);
  }
  const wallKeys = new Set(doc.walls.map(hexKey));
  for (const w of doc.windows) {
    if (!wallKeys.has(hexKey(w.a)) || !wallKeys.has(hexKey(w.b))) warn('Janela fora da parede (não aparece)', w.a);
  }

  // paredes dentro de cômodos: precisam formar trecho (2+ seguidos) para serem desenhadas
  const solid = new Set([...wallKeys, ...doc.doors.map(hexKey)]);
  const has = (col: number, row: number) => solid.has(`${col},${row}`);
  for (const h of doc.walls) {
    const room = roomAt(doc, h);
    if (!room || onPerimeter(h, room.rect)) continue;
    if (room.kind === 'hangar') {
      warn('Parede dentro do hangar não aparece no jogo (só bloqueia)', h);
      continue;
    }
    const linked = has(h.col - 1, h.row) || has(h.col + 1, h.row) || has(h.col, h.row - 1) || has(h.col, h.row + 1);
    if (!linked) warn('Parede solta dentro do cômodo não aparece (só bloqueia)', h);
  }

  // cômodos: o de dentro precisa de saída
  for (const room of doc.rooms) {
    const exits = doc.doors.filter((d) => onPerimeter(d, room.rect)).length;
    const gaps = perimeterGaps(doc, room.rect);
    if (!exits && !gaps) warn('Cômodo sem porta', { col: room.rect.cols[0], row: room.rect.rows[0] });
  }

  // objetos
  for (const p of doc.props) {
    if (wallKeys.has(hexKey(p))) err('Objeto em cima de parede', p);
  }
  // objetos grandes (a retroescavadeira, o arquivo 3D que bloqueia): a pegada inteira precisa
  // estar livre, sem outro objeto que tranca por cima
  const solidKeys = new Set([...wallKeys, ...doc.doors.map(hexKey), ...doc.trees.map(hexKey)]);
  const taken = new Map<string, DocProp>();
  for (const p of doc.props.filter(propBlocks)) {
    const hexes = propHexes(p);
    const at = { col: p.col, row: p.row };
    const name = p.kind === 'retro' ? 'Retroescavadeira' : 'Objeto';
    if (hexes.some((h) => !inBounds(doc, h))) err(`${name} saindo do mapa`, at);
    if (hexes.length > 1 && hexes.some((h) => solidKeys.has(hexKey(h)))) err(`${name} em cima de parede, porta ou árvore`, at);
    for (const h of hexes) {
      const other = taken.get(hexKey(h));
      if (other && other !== p) {
        warn(p.kind === 'retro' && other.kind === 'retro' ? 'Duas retroescavadeiras uma em cima da outra' : 'Objetos um em cima do outro', at);
        break;
      }
    }
    for (const h of hexes) taken.set(hexKey(h), p);
  }
  // o que não tranca, debaixo da retroescavadeira, some dentro dela
  for (const m of map.machines ?? []) {
    const hexes = new Set(machineHexes(m).map(hexKey));
    const under = doc.props.find((p) => !propBlocks(p) && hexes.has(hexKey(p)));
    if (under) warn('Objeto debaixo da retroescavadeira', under);
    if (!cabDoorSpot(m, blocked)) warn('Ninguém chega à porta da cabine da retroescavadeira', { col: m.col, row: m.row });
  }
  for (const t of doc.trees) {
    const room = roomAt(doc, t);
    if (room && inRect(t, room.rect)) warn('Árvore dentro de cômodo', t);
  }
  return issues;
}

/** Grupos de hexágonos vizinhos entre si. */
function clusters(hexes: readonly HexCoord[]): HexCoord[][] {
  const left = new Map(hexes.map((h) => [hexKey(h), h]));
  const out: HexCoord[][] = [];
  for (const start of hexes) {
    if (!left.has(hexKey(start))) continue;
    const group: HexCoord[] = [];
    const queue = [start];
    left.delete(hexKey(start));
    while (queue.length) {
      const h = queue.shift()!;
      group.push(h);
      for (const n of hexNeighbors(h)) {
        const k = hexKey(n);
        if (left.has(k)) {
          queue.push(left.get(k)!);
          left.delete(k);
        }
      }
    }
    out.push(group);
  }
  return out;
}

/** Vãos livres no contorno (hexágono sem parede nem porta). */
function perimeterGaps(doc: MapDoc, rect: { cols: [number, number]; rows: [number, number] }): number {
  const solid = new Set([...doc.walls, ...doc.doors].map(hexKey));
  let n = 0;
  for (let col = rect.cols[0]; col <= rect.cols[1]; col++) {
    for (let row = rect.rows[0]; row <= rect.rows[1]; row++) {
      const h = { col, row };
      if (onPerimeter(h, rect) && !solid.has(hexKey(h))) n++;
    }
  }
  return n;
}
