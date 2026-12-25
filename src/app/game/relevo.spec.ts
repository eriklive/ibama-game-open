import { describe, expect, it } from 'vitest';
import { lineOfSight, visionHexes } from './enemies';
import { HexCoord, cutPath, hexKey, pathCost, reachableHexes, rectArea, stepCost, withLevels } from './hex';

/** Faixa de 9 × 5: colunas 0–3 na cota `a`, 4–8 na cota `b`. */
const slope = (a: number, b: number) => {
  const flat = rectArea(9, 5);
  return withLevels(flat, new Map(flat.hexes.map((h) => [hexKey(h), h.col < 4 ? a : b])));
};
const h = (col: number, row = 2): HexCoord => ({ col, row });

describe('relevo: andar', () => {
  it('subir um degrau custa um a mais; descer custa só o passo', () => {
    const area = slope(0, 1);
    expect(stepCost(area, h(3), h(4))).toBe(2);
    expect(stepCost(area, h(4), h(3))).toBe(1);
    expect(stepCost(area, h(1), h(2))).toBe(1);
  });

  it('barranco de dois degraus não se sobe nem se desce', () => {
    const area = slope(0, 2);
    expect(stepCost(area, h(3), h(4))).toBeNull();
    expect(stepCost(area, h(4), h(3))).toBeNull();
    expect([...reachableHexes(h(0), 99, area, new Set()).values()].every((n) => n.coord.col < 4)).toBe(true);
  });

  it('o alcance e o corte do caminho contam a subida', () => {
    const area = slope(0, 1);
    const path = [h(2), h(3), h(4), h(5)];
    expect(pathCost(area, h(1), path)).toBe(5);
    expect(cutPath(area, h(1), path, 3)).toEqual([h(2), h(3)]);
    expect(reachableHexes(h(3), 1, area, new Set()).has('4,2')).toBe(false);
    expect(reachableHexes(h(4), 1, area, new Set()).has('3,2')).toBe(true);
  });

  it('sem cotas, tudo custa um passo', () => {
    const area = rectArea(9, 5);
    expect(pathCost(area, h(1), [h(2), h(3), h(4)])).toBe(3);
  });
});

describe('relevo: enxergar', () => {
  it('um morro no meio tapa a vista de quem está dos dois lados', () => {
    const flat = rectArea(9, 5);
    const hill = withLevels(flat, new Map(flat.hexes.map((x) => [hexKey(x), x.col === 4 ? 3 : 0])));
    expect(lineOfSight(h(1), h(7), new Set(), flat)).toBe(true);
    expect(lineOfSight(h(1), h(7), new Set(), hill)).toBe(false);
  });

  it('quem está no alto vê um hexágono mais longe para baixo', () => {
    const far = (area: ReturnType<typeof slope>) =>
      Math.max(...visionHexes({ hex: h(4), facing: Math.PI } as never, area, new Set()).map((x) => 4 - x.col));
    expect(far(slope(0, 1))).toBeGreaterThan(far(slope(1, 1)));
  });
});
