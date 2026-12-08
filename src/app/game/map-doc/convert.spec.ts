import { describe, expect, it } from 'vitest';
import { hexKey } from '../hex';
import { MAPS, blockedHexes } from '../maps';
import { fromGameMap, toGameMap } from './convert';
import { addRoom, newDoc, placeDoor, placeEnemy, placeProp, placeWindow } from './map-doc';
import { validateDoc } from './validate';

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
});

describe('conferência do aeroporto', () => {
  it('o portão do hangar vira uma nota só', () => {
    const issues = validateDoc(fromGameMap(MAPS.find((m) => m.id === 'aeroporto')!));
    expect(issues.filter((i) => i.text.startsWith('Portão'))).toEqual([
      { level: 'nota', text: 'Portão de 12 portas lado a lado (fica sempre aberto)', at: { col: 16, row: 18 } },
    ]);
  });
});
