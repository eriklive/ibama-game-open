import { describe, expect, it } from 'vitest';
import { hexKey } from '../hex';
import { enemyMove, moveWaypoint, officialId, setDocInfo, setEnemyMove, toggleWaypoint, updateEnemy, wanderZoneAt } from './map-doc';
import {
  addRoom, addWalls, checkDoor, checkProp, checkWindow, doorAt, eraseAt, fillGround, groundAt, interior, isWall,
  moveEnemy, moveProp, moveRoom, moveWallRun, newDoc, paintGround, parseDoc, perimeter, placeDoor, placeEnemy, placeProp,
  placeWindow, propAt, removeDoor, removeRoom, resizeDoc, resizeRoom, rotateProp, setStart, setTrees, wallAxisAt, wallLine,
  wallRun, docId,
} from './map-doc';

const keys = (list: { col: number; row: number }[]) => list.map(hexKey).sort();
const room = (doc = newDoc('Teste', 20, 16)) => addRoom(doc, { cols: [4, 10], rows: [3, 8] });

describe('documento de mapa', () => {
  it('nasce de grama, com três inícios', () => {
    const d = newDoc('Casa da Mata', 10, 8);
    expect(d.id).toBe('estudio-casa-da-mata');
    expect(d.ground).toHaveLength(8);
    expect(groundAt(d, { col: 3, row: 3 })).toBe('grass');
    expect(d.starts).toHaveLength(3);
  });

  it('id sem acento nem espaço', () => {
    expect(docId('Fazenda São João!')).toBe('estudio-fazenda-sao-joao');
  });

  it('pinta o chão e o balde enche a mancha sem atravessar parede', () => {
    let d = newDoc('x', 6, 4);
    d = paintGround(d, [{ col: 1, row: 1 }], 'dirt');
    expect(groundAt(d, { col: 1, row: 1 })).toBe('dirt');
    d = addWalls(d, wallLine({ col: 3, row: 0 }, { col: 3, row: 3 }));
    d = fillGround(d, { col: 0, row: 0 }, 'apron');
    expect(groundAt(d, { col: 2, row: 2 })).toBe('apron');
    expect(groundAt(d, { col: 1, row: 1 })).toBe('dirt');
    expect(groundAt(d, { col: 5, row: 2 })).toBe('grass');
  });

  it('linha de parede: fileira ou coluna, pelo eixo em que o arrasto andou mais', () => {
    expect(keys(wallLine({ col: 2, row: 2 }, { col: 5, row: 3 }))).toEqual(['2,2', '3,2', '4,2', '5,2']);
    expect(keys(wallLine({ col: 2, row: 2 }, { col: 3, row: 5 }))).toEqual(['2,2', '2,3', '2,4', '2,5']);
    expect(wallLine({ col: 1, row: 1 }, { col: 1, row: 1 })).toEqual([{ col: 1, row: 1 }]);
  });

  it('parede tira árvore e objeto do lugar', () => {
    let d = setTrees(newDoc('x', 6, 6), [{ col: 1, row: 1 }], true);
    d = placeProp(d, { col: 2, row: 1 }, 'crates');
    d = addWalls(d, [{ col: 1, row: 1 }, { col: 2, row: 1 }]);
    expect(d.trees).toEqual([]);
    expect(d.props).toEqual([]);
    expect(isWall(d, { col: 2, row: 1 })).toBe(true);
  });
});

describe('cômodos', () => {
  it('contorno vira parede e o chão vira piso', () => {
    const d = room();
    expect(d.rooms).toEqual([{ id: 'comodo-1', kind: 'house', rect: { cols: [4, 10], rows: [3, 8] } }]);
    expect(keys(d.walls)).toEqual(keys(perimeter(d.rooms[0].rect)));
    expect(interior(d.rooms[0].rect).every((h) => groundAt(d, h) === 'floor')).toBe(true);
  });

  it('recusa cômodo pequeno, fora do mapa ou encostado em outro', () => {
    const d = room();
    expect(addRoom(d, { cols: [0, 1], rows: [0, 5] })).toBe(d);
    expect(addRoom(d, { cols: [18, 22], rows: [0, 5] })).toBe(d);
    expect(addRoom(d, { cols: [10, 14], rows: [5, 10] })).toBe(d);
    expect(addRoom(d, { cols: [12, 16], rows: [5, 10] }).rooms).toHaveLength(2);
  });

  it('mover leva paredes, portas, móveis e o chão; o lugar antigo fica de grama', () => {
    let d = placeDoor(room(), { col: 7, row: 8 }, { state: 'trancada', lock: 12 });
    d = placeProp(d, { col: 6, row: 5 }, 'bed', 90);
    d = moveRoom(d, 'comodo-1', 2, 1);
    expect(d.rooms[0].rect).toEqual({ cols: [6, 12], rows: [4, 9] });
    expect(doorAt(d, { col: 9, row: 9 })).toEqual({ col: 9, row: 9, state: 'trancada', lock: 12 });
    expect(propAt(d, { col: 8, row: 6 })).toEqual({ col: 8, row: 6, kind: 'bed', rot: 90 });
    expect(groundAt(d, { col: 4, row: 3 })).toBe('grass');
    expect(groundAt(d, { col: 12, row: 9 })).toBe('floor');
    expect(d.walls).toHaveLength(perimeter(d.rooms[0].rect).length - 1);
  });

  it('crescer um lado leva a porta dele junto e fecha o contorno', () => {
    let d = placeDoor(room(), { col: 10, row: 5 });
    d = placeWindow(d, { col: 6, row: 3 }, { col: 7, row: 3 }, 1.6);
    d = resizeRoom(d, 'comodo-1', { cols: [4, 13], rows: [2, 8] });
    expect(doorAt(d, { col: 13, row: 5 })).toBeTruthy();
    expect(doorAt(d, { col: 10, row: 5 })).toBeUndefined();
    expect(isWall(d, { col: 10, row: 5 })).toBe(false);
    expect(d.windows).toEqual([{ a: { col: 6, row: 2 }, b: { col: 7, row: 2 }, width: 1.6 }]);
    const solid = new Set([...d.walls, ...d.doors].map(hexKey));
    expect(perimeter(d.rooms[0].rect).every((h) => solid.has(hexKey(h)))).toBe(true);
  });

  it('arrastar o lado inteiro (moveWallRun) redimensiona o cômodo', () => {
    const d = room();
    const run = wallRun(d, { col: 7, row: 8 }, 'row');
    expect(run).toHaveLength(7);
    const out = moveWallRun(d, run, 'row', 2);
    expect(out.rooms[0].rect).toEqual({ cols: [4, 10], rows: [3, 10] });
  });

  it('divisória: anda dentro do cômodo, as pontas no contorno ficam', () => {
    let d = room();
    d = addWalls(d, wallLine({ col: 7, row: 4 }, { col: 7, row: 7 }));
    d = placeDoor(d, { col: 7, row: 5 });
    expect(wallAxisAt(d, { col: 7, row: 6 })).toBe('col');
    const run = wallRun(d, { col: 7, row: 6 }, 'col');
    expect(keys(run)).toEqual(['7,3', '7,4', '7,5', '7,6', '7,7', '7,8']);
    const out = moveWallRun(d, run, 'col', 1);
    expect(isWall(out, { col: 7, row: 6 })).toBe(false);
    expect(isWall(out, { col: 8, row: 6 })).toBe(true);
    expect(doorAt(out, { col: 8, row: 5 })).toBeTruthy();
    // o contorno continua inteiro
    expect(isWall(out, { col: 7, row: 3 }) && isWall(out, { col: 7, row: 8 })).toBe(true);
    // não sai do cômodo
    expect(moveWallRun(d, run, 'col', 4)).toBe(d);
  });

  it('tirar o cômodo derruba paredes e portas, mas deixa os móveis', () => {
    let d = placeDoor(room(), { col: 7, row: 8 });
    d = placeProp(d, { col: 6, row: 5 }, 'table');
    d = removeRoom(d, 'comodo-1');
    expect(d.rooms).toEqual([]);
    expect(d.walls).toEqual([]);
    expect(d.doors).toEqual([]);
    expect(d.props).toHaveLength(1);
  });
});

describe('portas e janelas', () => {
  it('porta só em parede de cômodo, fora dos cantos', () => {
    const d = room();
    expect(checkDoor(d, { col: 7, row: 5 })).toMatch(/parede/);
    expect(checkDoor(d, { col: 4, row: 3 })).toMatch(/canto/);
    expect(checkDoor(d, { col: 7, row: 3 })).toBeNull();
    expect(checkDoor(addWalls(newDoc('x'), [{ col: 1, row: 1 }]), { col: 1, row: 1 })).toMatch(/cômodo/);
  });

  it('porta troca a parede; tirar a porta fecha de novo (ou deixa o vão)', () => {
    let d = placeDoor(room(), { col: 7, row: 3 });
    expect(isWall(d, { col: 7, row: 3 })).toBe(false);
    expect(removeDoor(d, { col: 7, row: 3 }).walls.some((w) => w.col === 7 && w.row === 3)).toBe(true);
    d = eraseAt(d, { col: 7, row: 3 });
    expect(doorAt(d, { col: 7, row: 3 })).toBeUndefined();
    expect(isWall(d, { col: 7, row: 3 })).toBe(false);
  });

  it('janela entre dois vizinhos da mesma parede, sem repetir', () => {
    const d = room();
    expect(checkWindow(d, { col: 6, row: 3 }, { col: 7, row: 3 })).toBeNull();
    expect(checkWindow(d, { col: 4, row: 5 }, { col: 4, row: 6 })).toBeNull();
    expect(checkWindow(d, { col: 6, row: 3 }, { col: 8, row: 3 })).toMatch(/vizinhos/);
    const w = placeWindow(d, { col: 7, row: 3 }, { col: 6, row: 3 });
    expect(w.windows).toEqual([{ a: { col: 6, row: 3 }, b: { col: 7, row: 3 } }]);
    expect(checkWindow(w, { col: 6, row: 3 }, { col: 7, row: 3 })).toMatch(/Já/);
    expect(checkWindow(setRoomHangar(d), { col: 6, row: 3 }, { col: 7, row: 3 })).toMatch(/hangar/);
  });
});

const setRoomHangar = (d: ReturnType<typeof room>) => ({ ...d, rooms: d.rooms.map((r) => ({ ...r, kind: 'hangar' as const })) });

describe('objetos e personagens', () => {
  it('objeto não vai em parede; gira em passos de 30° e anda', () => {
    let d = room();
    expect(checkProp(d, { col: 4, row: 4 })).toMatch(/parede/);
    d = placeProp(d, { col: 6, row: 5 }, 'shelf');
    d = rotateProp(d, { col: 6, row: 5 });
    d = rotateProp(d, { col: 6, row: 5 }, -60);
    expect(propAt(d, { col: 6, row: 5 })?.rot).toBe(330);
    d = moveProp(d, { col: 6, row: 5 }, { col: 7, row: 6 });
    expect(propAt(d, { col: 7, row: 6 })).toEqual({ col: 7, row: 6, kind: 'shelf', rot: 330 });
    expect(rotateProp(d, { col: 7, row: 6 }, 30).props[0].rot).toBeUndefined();
  });

  it('início troca de lugar com outro início', () => {
    const d = newDoc('x', 10, 10);
    const out = setStart(d, 0, d.starts[1]);
    expect(out.starts[0]).toEqual(d.starts[1]);
    expect(out.starts[1]).toEqual(d.starts[0]);
  });

  it('inimigo: põe, anda com a rota e sai com a borracha', () => {
    let d = placeEnemy(newDoc('x', 10, 10), { col: 5, row: 5 }, { model: 'piloto', name: 'Piloto', npc: 'piloto' });
    expect(d.enemies[0]).toEqual({ id: 'piloto-1', name: 'Piloto', model: 'piloto', npc: 'piloto', patrol: [{ col: 5, row: 5 }] });
    d = { ...d, enemies: [{ ...d.enemies[0], facing: { col: 6, row: 5 } }] };
    d = moveEnemy(d, 'piloto-1', { col: 2, row: 3 });
    expect(d.enemies[0].patrol).toEqual([{ col: 2, row: 3 }]);
    expect(d.enemies[0].facing).toEqual({ col: 3, row: 3 });
    expect(eraseAt(d, { col: 2, row: 3 }).enemies).toEqual([]);
  });
});

describe('mapa', () => {
  it('redimensionar corta o que sai', () => {
    const d = resizeDoc(placeProp(room(), { col: 8, row: 5 }, 'crates'), 8, 6);
    expect([d.cols, d.rows, d.ground[0].length, d.ground.length]).toEqual([8, 6, 8, 6]);
    expect(d.rooms).toEqual([]);
    expect(d.props).toEqual([]);
  });

  it('parseDoc confere o formato e completa o que falta', () => {
    expect(() => parseDoc('{}')).toThrow();
    const d = parseDoc({ cols: 2, rows: 1, ground: ['g'], name: 'A' });
    expect(d.ground).toEqual(['gg']);
    expect(d.walls).toEqual([]);
    expect(d.id).toBe('estudio-a');
  });
});

describe('setDocInfo e officialId', () => {
  it('põe e tira subtítulo e fase', () => {
    let d = setDocInfo(newDoc('A'), { subtitle: ' Rio ', phase: 2.2 });
    expect(d.subtitle).toBe('Rio');
    expect(d.phase).toBe(2);
    expect(parseDoc(JSON.stringify(d)).phase).toBe(2);
    d = setDocInfo(d, { subtitle: '', phase: 0 });
    expect('subtitle' in d || 'phase' in d).toBe(false);
  });

  it('o id oficial é o do Estúdio sem o prefixo', () => {
    expect(officialId('estudio-sitio')).toBe('sitio');
    expect(officialId('hangar')).toBe('hangar');
  });
});

describe('jeito de andar dos inimigos', () => {
  const base = () => placeEnemy(addRoom(newDoc('t', 20, 16), { cols: [3, 9], rows: [3, 8] }), { col: 5, row: 5 }, { model: 'garimpeiro', name: 'G' });

  it('rota: pontos entram no fim, saem pelo toque, e o primeiro fica', () => {
    let d = base();
    const id = d.enemies[0].id;
    d = updateEnemy(d, id, { vigia: 'cigarro' });
    d = toggleWaypoint(d, id, { col: 12, row: 5 });
    expect(d.enemies[0].patrol).toHaveLength(2);
    expect(d.enemies[0].vigia).toBeUndefined();
    expect(enemyMove(d.enemies[0])).toBe('rota');
    expect(toggleWaypoint(d, id, { col: 5, row: 5 })).toBe(d);
    expect(toggleWaypoint(d, id, { col: 3, row: 3 })).toBe(d); // parede
    d = moveWaypoint(d, id, 1, { col: 13, row: 6 });
    expect(d.enemies[0].patrol[1]).toEqual({ col: 13, row: 6 });
    d = toggleWaypoint(d, id, { col: 13, row: 6 });
    expect(enemyMove(d.enemies[0])).toBe('parado');
  });

  it('vagueia: pelo lado de dentro do cômodo, ou em volta fora dele', () => {
    let d = base();
    const id = d.enemies[0].id;
    d = setEnemyMove(toggleWaypoint(d, id, { col: 7, row: 6 }), id, 'vagueia');
    expect(d.enemies[0].wander).toEqual({ cols: [4, 8], rows: [4, 7] });
    expect(d.enemies[0].patrol).toEqual([{ col: 5, row: 5 }]);
    expect(wanderZoneAt(d, { col: 1, row: 14 })).toEqual({ cols: [0, 5], rows: [10, 15] });
    // saindo da área, ela vem junto para o lugar novo
    d = moveEnemy(d, id, { col: 14, row: 10 });
    expect(d.enemies[0].wander).toEqual(wanderZoneAt(d, { col: 14, row: 10 }));
    d = setEnemyMove(d, id, 'parado');
    expect(d.enemies[0].wander).toBeUndefined();
  });
});
