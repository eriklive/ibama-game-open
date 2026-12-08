import { describe, expect, it } from 'vitest';
import { footprintHexes, modelHexes } from './footprint';
import { hexKey, hexToWorld, reachableHexes, rectArea } from './hex';

const keys = (hs: { col: number; row: number }[]) => hs.map(hexKey).sort();

describe('pegada de objeto grande', () => {
  it('objeto pequeno ocupa só o próprio hexágono (uma caixa de 1,6 m também)', () => {
    expect(keys(footprintHexes({ col: 5, row: 5 }, 0, 1.6, 1.6))).toEqual(['5,5']);
    expect(keys(footprintHexes({ col: 5, row: 5 }, 30, 1.6, 1.6))).toEqual(['5,5']);
    expect(keys(footprintHexes({ col: 5, row: 5 }, 0, 0.6, 0.6))).toEqual(['5,5']);
    expect(keys(footprintHexes({ col: 5, row: 5 }, 90, 1, 1))).toEqual(['5,5']);
  });

  it('objeto comprido cobre os vizinhos no comprimento, não dos lados', () => {
    // 6 m × 1 m ao longo de X (um muro): uma faixa sem brecha, e nada a dois hexágonos dos lados
    const hs = footprintHexes({ col: 6, row: 6 }, 0, 6, 1);
    const ks = keys(hs);
    expect(ks).toEqual(expect.arrayContaining(['4,6', '6,6', '8,6']));
    expect(ks).not.toContain('6,5');
    expect(ks).not.toContain('6,7');
    // ninguém atravessa: de um lado ao outro sem pisar na pegada não dá
    const wall = new Set(keys(footprintHexes({ col: 4, row: 6 }, 0, 12, 1)));
    const reach = reachableHexes({ col: 4, row: 3 }, 99, rectArea(9, 12), wall);
    expect(reach.has('4,9')).toBe(false);
  });

  it('cerca fina não deixa brecha em nenhum giro', () => {
    const at = { col: 10, row: 10 };
    const c = hexToWorld(at, 1);
    const nearest = (x: number, z: number) => {
      let best = at;
      let d = Infinity;
      for (let col = 0; col < 21; col++)
        for (let row = 0; row < 21; row++) {
          const w = hexToWorld({ col, row }, 1);
          const e = Math.hypot(w.x - x, w.z - z);
          if (e < d) [best, d] = [{ col, row }, e];
        }
      return best;
    };
    for (let rot = 0; rot < 360; rot += 30) {
      const wall = new Set(keys(footprintHexes(at, rot, 40, 0.3)));
      const t = (rot * Math.PI) / 180;
      // dos dois lados do muro, a 4 unidades na perpendicular (o eixo Z do objeto girado)
      const side = (k: number) => nearest(c.x + k * 4 * Math.sin(t), c.z + k * 4 * Math.cos(t));
      const reach = reachableHexes(side(1), 999, rectArea(21, 21), wall);
      expect(reach.has(hexKey(side(-1))), `giro ${rot}°`).toBe(false);
    }
  });

  it('girar 90° troca a direção da pegada', () => {
    const along = footprintHexes({ col: 6, row: 6 }, 90, 5, 1);
    expect(keys(along)).toContain('6,5');
    expect(keys(along)).toContain('6,7');
    expect(along.every((h) => h.col === 6)).toBe(true);
  });

  it('arquivo sem tamanho medido ocupa só o hexágono dele; a escala aumenta a pegada', () => {
    expect(modelHexes({ col: 3, row: 3 })).toEqual([{ col: 3, row: 3 }]);
    const small = modelHexes({ col: 6, row: 6, size: [2, 2] });
    const big = modelHexes({ col: 6, row: 6, size: [2, 2], scale: 3 });
    expect(big.length).toBeGreaterThan(small.length);
  });
});
