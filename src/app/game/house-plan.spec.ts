import { describe, expect, it } from 'vitest';
import { HexCoord, hexKey } from './hex';
import { doorOpening, houseInterior, wallFloor, wallFloorShape } from './house-plan';
import { MAPS, structureRect } from './maps';

const map = MAPS.find((m) => m.id === 'aeroporto')!;
const rect = structureRect(map, 'house')!;
const walls = new Set(map.walls.map(hexKey));
const h = (col: number, row: number): HexCoord => ({ col, row });
const inside = (hex: HexCoord) => wallFloorShape(hex, rect).fraction;

describe('piso dos hexágonos de parede da casa (paredes retas)', () => {
  it('laterais: meio a meio (a parede passa pelo centro da coluna)', () => {
    for (const row of [27, 28, 30, 31]) {
      expect(inside(h(29, row))).toBeCloseTo(0.5, 5);
      expect(inside(h(41, row))).toBeCloseTo(0.5, 5);
    }
  });

  it('fundo e frente: faixas de 1/4 e 3/4 alternando entre colunas pares e ímpares', () => {
    // fundo: a coluna par fica mais para fora (pouco piso), a ímpar mais para dentro
    const back = [inside(h(32, 26)), inside(h(33, 26))];
    const front = [inside(h(32, 32)), inside(h(33, 32))];
    expect(back[0]).toBeLessThan(0.5);
    expect(back[1]).toBeGreaterThan(0.5);
    expect(front[0]).toBeGreaterThan(0.5);
    expect(front[1]).toBeLessThan(0.5);
    // os dois padrões se completam (o mesmo recorte, espelhado)
    expect(back[0] + back[1]).toBeCloseTo(1, 5);
    expect(front[0]).toBeCloseTo(back[1], 5);
  });

  it('quinas: só um canto do hexágono é de dentro', () => {
    for (const corner of [h(29, 26), h(41, 26), h(29, 32), h(41, 32)]) {
      expect(walls.has(hexKey(corner))).toBe(true);
      expect(inside(corner)).toBeGreaterThan(0);
      expect(inside(corner)).toBeLessThan(0.5);
    }
  });

  it('divisória e cômodos: todo de dentro; fora da casa: nada', () => {
    expect(inside(h(35, 28))).toBeCloseTo(1, 5);
    expect(inside(h(38, 29))).toBeCloseTo(1, 5);
    expect(inside(h(27, 29))).toBe(0);
  });

  it('as janelas ficam entre dois hexágonos vizinhos da mesma parede', () => {
    const house = map.structures!.find((s) => s.kind === 'house')!;
    expect(house.windows?.length).toBe(2);
    for (const [a, b] of house.windows!) {
      expect(walls.has(hexKey(a)) && walls.has(hexKey(b))).toBe(true);
      expect(a.col === b.col || a.row === b.row).toBe(true);
    }
  });
});

describe('piso meio a meio das estruturas (casa e hangar, a mesma regra)', () => {
  const hangar = structureRect(map, 'hangar')!;
  const groundAt = (hex: HexCoord) => map.ground?.get(hexKey(hex));
  const doors = new Set((map.doors ?? []).map(hexKey));
  const plan = (hex: HexCoord, r = rect) => wallFloor(hex, r, { groundAt, door: doors.has(hexKey(hex)) });

  it('casa: parede lateral com grama por baixo e o piso de dentro por cima', () => {
    const p = plan(h(41, 28));
    expect(p.ground).toBe('grass');
    expect(p.inner.length).toBeGreaterThanOrEqual(3);
  });

  it('hangar: as paredes também ficam meio a meio, com o chão de fora por baixo', () => {
    // lateral oeste (coluna 11) e leste (32): o mesmo recorte de meio hexágono da casa
    expect(wallFloorShape(h(11, 10), hangar).fraction).toBeCloseTo(0.5, 5);
    expect(wallFloorShape(h(32, 10), hangar).fraction).toBeCloseTo(0.5, 5);
    for (const wall of [h(11, 10), h(32, 10), h(20, 4), h(30, 18)]) {
      expect(walls.has(hexKey(wall))).toBe(true);
      const p = plan(wall, hangar);
      expect(p.ground).not.toBe('floor');
      expect(p.inner.length).toBeGreaterThanOrEqual(3);
    }
    // o hangar fica na mata: por fora, grama
    expect(plan(h(11, 10), hangar).ground).toBe('grass');
  });

  it('portas e divisórias ficam inteiras de piso; o chão de fora nunca é piso', () => {
    expect(plan(h(29, 29))).toEqual({ ground: 'floor', inner: [] });
    expect(plan(h(14, 4), hangar)).toEqual({ ground: 'floor', inner: [] });
    expect(plan(h(35, 28))).toEqual({ ground: 'floor', inner: [] });
    // sem mapa de chão: grama
    expect(wallFloor(h(41, 28), rect).ground).toBe('grass');
  });
});

describe('vão das portas (a parede continua por cima dele)', () => {
  const hangar = structureRect(map, 'hangar')!;

  it('porta na lateral da casa: vão no sentido Z, na linha da parede, de um hexágono inteiro', () => {
    const o = doorOpening(h(29, 29), rect);
    expect(o.horizontal).toBe(false);
    expect(o.wall).toBe('col 29');
    expect(o.x).toBeCloseTo(houseInterior(rect).x0, 5);
    expect(o.width).toBeCloseTo(Math.sqrt(3), 5);
  });

  it('porta dos fundos do hangar: vão no sentido X, na linha da parede do fundo', () => {
    const o = doorOpening(h(14, 4), hangar);
    expect(o.horizontal).toBe(true);
    expect(o.wall).toBe('row 4');
    expect(o.z).toBeCloseTo(houseInterior(hangar).z0, 5);
    expect(o.width).toBeCloseTo(1.5, 5);
  });
});
