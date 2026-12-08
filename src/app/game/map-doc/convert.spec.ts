import { describe, expect, it } from 'vitest';
import { hexKey } from '../hex';
import { MAPS, blockedHexes, lowCoverHexes } from '../maps';
import { fromGameMap, toGameMap } from './convert';
import {
  addRoom, addWalls, checkProp, checkStand, eraseAt, fillModelSizes, moveProp, newDoc, placeDoor, placeEnemy, placeProp, placeWindow, propCovering,
  setPropModel,
} from './map-doc';
import { validateDoc } from './validate';
import { machineHexes } from '../machine';

describe('conversão documento ⇄ GameMap', () => {
  it('monta paredes, portas, janelas, móveis e inimigos do jeito do jogo', () => {
    let d = addRoom(newDoc('Casa', 16, 12), { cols: [3, 9], rows: [2, 7] });
    d = placeDoor(d, { col: 3, row: 4 }, { state: 'trancada', lock: 11 });
    d = placeWindow(d, { col: 5, row: 2 }, { col: 6, row: 2 }, 1.6);
    d = placeProp(d, { col: 5, row: 4 }, 'crates', 90);
    d = placeProp(d, { col: 6, row: 5 }, 'fuel');
    d = placeEnemy(d, { col: 7, row: 5 }, { model: 'garimpeiro', name: 'Garimpeiro', npc: 'garimpeiro' });
    const map = toGameMap(d);
    expect(map.id).toBe('estudio-casa');
    expect(map.doors).toEqual([{ col: 3, row: 4 }]);
    expect(map.doorStates).toEqual({ '3,4': { state: 'trancada', lock: 11 } });
    expect(map.structures).toEqual([{ kind: 'house', rect: { cols: [3, 9], rows: [2, 7] }, windows: [[{ col: 5, row: 2 }, { col: 6, row: 2 }, 1.6]] }]);
    expect(map.cover).toEqual([{ col: 5, row: 4, kind: 'crates', rot: 90 }]);
    expect(map.props).toEqual([{ col: 6, row: 5 }]);
    expect(map.enemies[0].model?.url).toContain('garimpeiro.glb');
    expect(blockedHexes(map).has('5,4')).toBe(true);
    expect(map.ground?.get('5,5')).toBe('floor');
  });

  it('retroescavadeira: vira máquina, bloqueia a pegada inteira, e cada ponto vira um alvo', () => {
    let d = newDoc('Garimpo', 20, 14);
    d = placeProp(d, { col: 10, row: 7 }, 'retro', 60);
    const map = toGameMap(d);
    expect(map.machines).toEqual([{ id: 'retro-10-7', kind: 'retroescavadeira', col: 10, row: 7, rot: 60 }]);
    expect(map.cover ?? []).toEqual([]);
    const hexes = machineHexes(map.machines![0]);
    for (const h of hexes) expect(blockedHexes(map).has(hexKey(h))).toBe(true);
    expect(map.burnables?.map((b) => b.id)).toEqual(['retro-10-7:cabine', 'retro-10-7:motor', 'retro-10-7:hidraulica']);
    // ida e volta: a máquina volta a ser objeto, sem duplicar os alvos
    const again = toGameMap(fromGameMap(map, map.id));
    expect(again.machines).toEqual(map.machines);
    expect(again.burnables?.map((b) => b.id)).toEqual(map.burnables?.map((b) => b.id));
    expect(validateDoc(d).filter((i) => i.level === 'erro')).toEqual([]);
  });

  it('retroescavadeira em cima de parede ou saindo do mapa: erro na conferência', () => {
    let d = addRoom(newDoc('Garimpo', 20, 14), { cols: [3, 9], rows: [2, 7] });
    // o construtor já recusa pôr assim (a pegada confere); um JSON feito à mão ainda passa pela conferência
    expect(placeProp(d, { col: 11, row: 4 }, 'retro')).toBe(d);
    d = { ...d, props: [{ col: 11, row: 4, kind: 'retro' }] };
    expect(validateDoc(d).some((i) => i.text.startsWith('Retroescavadeira em cima'))).toBe(true);
    d = { ...newDoc('Beira', 20, 14), props: [{ col: 1, row: 7, kind: 'retro' }] };
    expect(validateDoc(d).some((i) => i.text === 'Retroescavadeira saindo do mapa')).toBe(true);
  });

  for (const source of MAPS.filter((m) => m.available)) {
    it(`${source.id}: ida e volta sem perder nada que a partida usa`, () => {
      const map = toGameMap(fromGameMap(source));
      const k = (l?: { col: number; row: number }[]) => (l ?? []).map(hexKey).sort();
      expect(k(map.walls)).toEqual(k(source.walls));
      expect(k(map.doors)).toEqual(k(source.doors));
      expect(k(map.plane)).toEqual(k(source.plane));
      expect(map.doorStates ?? {}).toEqual(source.doorStates ?? {});
      expect(map.structures ?? []).toEqual(source.structures ?? []);
      expect(map.cover ?? []).toEqual(source.cover ?? []);
      expect(map.enemies).toEqual(source.enemies);
      expect(map.starts).toEqual(source.starts);
      expect(map.mission).toEqual(source.mission);
      expect(map.objectives).toEqual(source.objectives);
      expect([...blockedHexes(map)].sort()).toEqual([...blockedHexes(source)].sort());
    });

    it(`${source.id}: a cópia passa na conferência sem erros`, () => {
      expect(validateDoc(fromGameMap(source)).filter((i) => i.level === 'erro')).toEqual([]);
    });
  }
});

describe('objetos de arquivo 3D (GLB)', () => {
  it('vão para `models` do jogo e bloqueiam conforme `blocks`', () => {
    let d = newDoc('m', 12, 10);
    d = placeProp(d, { col: 2, row: 2 }, 'model', 30, { url: 'assets/props/tambor.glb', blocks: 'high' });
    d = placeProp(d, { col: 4, row: 2 }, 'model', 0, { url: 'assets/props/tambor.glb', scale: 1.5, blocks: 'low' });
    d = placeProp(d, { col: 6, row: 2 }, 'model', 0, { url: 'assets/props/tambor.glb' });
    expect(placeProp(d, { col: 8, row: 2 }, 'model')).toBe(d); // sem arquivo, não entra
    const map = toGameMap(d);
    expect(map.models).toEqual([
      { col: 2, row: 2, url: 'assets/props/tambor.glb', rot: 30, blocks: 'high' },
      { col: 4, row: 2, url: 'assets/props/tambor.glb', scale: 1.5, blocks: 'low' },
      { col: 6, row: 2, url: 'assets/props/tambor.glb' },
    ]);
    expect(map.cover).toEqual([]);
    expect(blockedHexes(map).has('2,2')).toBe(true);
    expect(lowCoverHexes(map).has('4,2')).toBe(true);
    expect(blockedHexes(map).has('6,2') || lowCoverHexes(map).has('6,2')).toBe(false);
    // decoração não impede de ficar em cima
    expect(checkStand(d, { col: 6, row: 2 })).toBeNull();
    expect(checkStand(d, { col: 4, row: 2 })).not.toBeNull();
    // ida e volta
    expect(fromGameMap(map, d.id).props).toEqual(d.props);
  });

  it('arrastar e mudar levam os dados do arquivo junto', () => {
    let d = placeProp(newDoc('m', 12, 10), { col: 2, row: 2 }, 'model', 60, { url: 'a.glb', scale: 2 });
    d = moveProp(d, { col: 2, row: 2 }, { col: 5, row: 5 });
    expect(d.props).toEqual([{ col: 5, row: 5, kind: 'model', rot: 60, url: 'a.glb', scale: 2 }]);
    d = setPropModel(d, { col: 5, row: 5 }, { blocks: 'low', scale: 1 });
    expect(d.props).toEqual([{ col: 5, row: 5, kind: 'model', rot: 60, url: 'a.glb', blocks: 'low' }]);
  });
});

describe('conferência', () => {
  it('acusa início bloqueado, porta solta e cômodo sem porta', () => {
    let d = newDoc('x', 12, 10);
    d = addRoom(d, { cols: [2, 6], rows: [1, 5] });
    d = { ...d, doors: [{ col: 9, row: 2 }], starts: [d.starts[0], { col: 2, row: 1 }, d.starts[2]] };
    const texts = validateDoc(d).map((i) => i.text);
    expect(texts).toContain('Início 2 em hexágono bloqueado');
    expect(texts).toContain('Porta fora de cômodo (não aparece no jogo)');
    expect(texts).toContain('Cômodo sem porta');
  });

  it('acusa ponto de rota fechado num cômodo sem porta e rota com vigia', () => {
    let d = addRoom(newDoc('x', 16, 12), { cols: [8, 12], rows: [2, 6] });
    d = placeEnemy(d, { col: 3, row: 8 }, { model: 'garimpeiro', name: 'G' });
    const e = d.enemies[0];
    d = { ...d, enemies: [{ ...e, patrol: [...e.patrol, { col: 10, row: 4 }, { col: 3, row: 2 }], vigia: 'cigarro' }] };
    const texts = validateDoc(d).map((i) => i.text);
    expect(texts).toContain('G não chega ao ponto 2 da rota (fica parado)');
    expect(texts.some((t) => t.includes('ponto 3'))).toBe(false);
    expect(texts).toContain('G tem rota e vigia: vigia só vale parado');
  });
});

describe('conferência do aeroporto', () => {
  it('o portão do hangar vira uma nota só', () => {
    const issues = validateDoc(fromGameMap(MAPS.find((m) => m.id === 'aeroporto')!));
    expect(issues.filter((i) => i.text.startsWith('Portão'))).toEqual([
      { level: 'nota', text: 'Portão de 12 portas lado a lado (fica sempre aberto)', at: { col: 16, row: 18 } },
    ]);
  });
});

describe('objeto de arquivo 3D grande', () => {
  const galpao = { url: 'assets/props/galpao.glb', blocks: 'high' as const, size: [6, 3] as [number, number] };

  it('o que bloqueia tranca a pegada inteira no jogo; sem tamanho, só o hexágono dele', () => {
    const d = placeProp(newDoc('g', 16, 12), { col: 6, row: 6 }, 'model', 0, galpao);
    const map = toGameMap(d);
    expect(map.models?.[0].size).toEqual([6, 3]);
    const blocked = blockedHexes(map);
    expect(blocked.has('6,6')).toBe(true);
    expect(blocked.has('5,6') && blocked.has('7,6')).toBe(true);
    expect(fromGameMap(map).props[0].size).toEqual([6, 3]);
    const old = placeProp(newDoc('g', 16, 12), { col: 6, row: 6 }, 'model', 0, { url: galpao.url, blocks: 'high' });
    expect([...blockedHexes(toGameMap(old))].filter((k) => k !== '6,6').length).toBe([...blockedHexes(toGameMap(newDoc('g', 16, 12)))].length);
  });

  it('decoração (sem bloquear) não tranca a pegada', () => {
    const d = placeProp(newDoc('g', 16, 12), { col: 6, row: 6 }, 'model', 0, { ...galpao, blocks: undefined });
    expect(blockedHexes(toGameMap(d)).has('7,6')).toBe(false);
  });

  it('o construtor confere a pegada: parede, personagem e outro objeto embaixo', () => {
    const base = newDoc('g', 16, 12);
    expect(checkProp(base, { col: 6, row: 6 }, { kind: 'model', ...galpao })).toBeNull();
    expect(checkProp(base, { col: 0, row: 6 }, { kind: 'model', ...galpao })).toBe('Objeto saindo do mapa');
    const walled = addWalls(base, [{ col: 7, row: 6 }]);
    expect(checkProp(walled, { col: 6, row: 6 }, { kind: 'model', ...galpao })).toBe('Objeto em cima de parede ou porta');
    const crate = placeProp(base, { col: 7, row: 6 }, 'crates');
    expect(checkProp(crate, { col: 6, row: 6 }, { kind: 'model', ...galpao })).toBe('Em cima de outro objeto');
    expect(placeProp(crate, { col: 6, row: 6 }, 'model', 0, galpao)).toBe(crate);
    // e o contrário: caixote dentro da pegada de um objeto já posto
    const placed = placeProp(base, { col: 6, row: 6 }, 'model', 0, galpao);
    expect(checkProp(placed, { col: 7, row: 6 }, { kind: 'crates' })).toBe('Em cima de outro objeto');
    expect(checkStand(placed, { col: 7, row: 6 })).toBe('Em cima de um objeto');
  });

  it('a borracha e a seleção pegam o objeto por qualquer hexágono da pegada', () => {
    const placed = placeProp(newDoc('g', 16, 12), { col: 6, row: 6 }, 'model', 0, galpao);
    expect(propCovering(placed, { col: 7, row: 6 })?.col).toBe(6);
    expect(eraseAt(placed, { col: 7, row: 6 }).props).toEqual([]);
  });

  it('tamanho medido entra nos objetos que não têm, e só neles', () => {
    const d = placeProp(newDoc('g', 16, 12), { col: 6, row: 6 }, 'model', 0, { url: galpao.url, blocks: 'high' });
    const sizes = new Map([[galpao.url, [6.004, 3] as [number, number]]]);
    const filled = fillModelSizes(d, sizes);
    expect(filled.props[0].size).toEqual([6, 3]);
    expect(fillModelSizes(filled, sizes)).toBe(filled);
    // trocar o arquivo esquece o tamanho do anterior; mudar a escala, não
    expect(setPropModel(filled, { col: 6, row: 6 }, { scale: 2 }).props[0].size).toEqual([6, 3]);
    expect(setPropModel(filled, { col: 6, row: 6 }, { url: 'assets/props/tambor.glb' }).props[0].size).toBeUndefined();
  });

  it('a conferência avisa objetos um em cima do outro (girar pode encavalar)', () => {
    let d = placeProp(newDoc('g', 16, 12), { col: 3, row: 6 }, 'model', 0, galpao);
    d = placeProp(d, { col: 11, row: 6 }, 'model', 0, galpao);
    expect(d.props.length).toBe(2);
    expect(validateDoc(d).some((i) => i.text === 'Objetos um em cima do outro')).toBe(false);
    d = { ...d, props: d.props.map((p) => ({ ...p, col: p.col === 11 ? 6 : p.col })) };
    expect(validateDoc(d).some((i) => i.text === 'Objetos um em cima do outro')).toBe(true);
  });
});
