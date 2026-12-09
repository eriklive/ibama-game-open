import { describe, expect, it } from 'vitest';
import { canBurn } from './burn';
import { hexDistance, hexKey } from './hex';
import {
  MACHINE_SPECS,
  MapMachine,
  burnPointId,
  cabDoorSpot,
  canEnterCab,
  machineBurnables,
  machineDisabled,
  machineHexes,
  machinePointIds,
  pointsLeft,
} from './machine';
import { objectiveState } from './mission';

const retro = (rot = 0): MapMachine => ({ id: 'retro-1', kind: 'retroescavadeira', col: 10, row: 10, rot });

describe('máquinas do garimpo (retroescavadeira)', () => {
  it('ocupa uma faixa de hexágonos no comprimento dela, ligada e com o do meio', () => {
    for (const rot of [0, 30, 60, 90, 120, 150, 180]) {
      const hexes = machineHexes(retro(rot));
      // a PC tem 7,5 m × 3,9 m (com o braço dobrado na frente): umas três fileiras de hexágonos
      expect(hexes.length, `giro ${rot}`).toBeGreaterThanOrEqual(12);
      expect(hexes.length, `giro ${rot}`).toBeLessThanOrEqual(22);
      expect(hexes.some((h) => h.col === 10 && h.row === 10)).toBe(true);
      // cada hexágono encosta em outro (não há pedaço solto)
      for (const h of hexes) expect(hexes.some((o) => o !== h && hexDistance(o, h) === 1)).toBe(true);
      // e não passa de 3 hexágonos do meio
      for (const h of hexes) expect(hexDistance(h, retro(rot))).toBeLessThanOrEqual(3);
    }
  });

  it('virada no sentido do leste, é mais comprida no leste-oeste que no norte-sul', () => {
    const hexes = machineHexes(retro(0));
    const cols = new Set(hexes.map((h) => h.col));
    expect(cols.size).toBeGreaterThanOrEqual(4);
  });

  it('um alvo por ponto de queima, todos nos hexágonos da máquina; o da cabine só por dentro', () => {
    const targets = machineBurnables(retro());
    expect(targets.map((t) => t.id)).toEqual(['retro-1:cabine', 'retro-1:motor', 'retro-1:hidraulica']);
    expect(targets.every((t) => t.machine === 'retro-1')).toBe(true);
    expect(targets.find((t) => t.id === 'retro-1:cabine')?.inside).toBe(true);
    expect(targets.filter((t) => t.inside)).toHaveLength(1);
    // "n" + nome = "no motor da retroescavadeira"
    expect(targets[1].name).toBe('o motor da retroescavadeira');
    expect(targets[2].name).toBe('as mangueiras hidráulicas da retroescavadeira');
  });

  it('inutilizada só com todos os pontos queimados', () => {
    const m = retro();
    const burned = new Set<string>();
    expect(machineDisabled(m, burned)).toBe(false);
    burned.add(burnPointId(m.id, 'motor'));
    burned.add(burnPointId(m.id, 'hidraulica'));
    expect(pointsLeft(m, burned).map((p) => p.id)).toEqual(['cabine']);
    expect(pointsLeft(m, burned, 'outside')).toEqual([]);
    expect(machineDisabled(m, burned)).toBe(false);
    burned.add(burnPointId(m.id, 'cabine'));
    expect(machineDisabled(m, burned)).toBe(true);
  });

  it('objetivo "inutilizar a máquina": cumprido só com todos os pontos', () => {
    const m = retro();
    const o = { id: 'inutilizar', text: 'Inutilizar a retroescavadeira', burnAll: machinePointIds(m) };
    const p = (burned: string[]) => ({ enemies: [], noticed: new Set<string>(), found: new Set<string>(), burned: new Set(burned) });
    expect(objectiveState(o, p(['retro-1:motor', 'retro-1:hidraulica']))).toBe('open');
    expect(objectiveState(o, p(machinePointIds(m)))).toBe('done');
  });

  it('a cabine abre enquanto não queimou', () => {
    const m = retro();
    expect(canEnterCab(m, new Set())).toBe(true);
    expect(canEnterCab(m, new Set([burnPointId(m.id, 'cabine')]))).toBe(false);
  });

  it('a porta da cabine fica colada na máquina, ao lado da cabine, e desvia do que está tapado', () => {
    for (const rot of [0, 60, 90, 180]) {
      const m = retro(rot);
      const hexes = machineHexes(m);
      const own = new Set(hexes.map(hexKey));
      const spot = cabDoorSpot(m, new Set())!;
      expect(spot).not.toBeNull();
      expect(own.has(hexKey(spot))).toBe(false);
      // dali dá para atear fogo na máquina (colado)
      expect(canBurn(spot, { id: 'x', name: 'x', short: 'x', hexes })).toBe(true);
      // tapado esse, acha outro (a porta do outro lado)
      const other = cabDoorSpot(m, new Set([hexKey(spot)]))!;
      expect(other).not.toBeNull();
      expect(hexKey(other)).not.toBe(hexKey(spot));
    }
  });

  it('os pontos ficam dentro da caixa do modelo', () => {
    const spec = MACHINE_SPECS.retroescavadeira;
    for (const p of spec.points) {
      expect(Math.abs(p.at[0] - spec.center[0])).toBeLessThan(spec.length / 2);
      expect(Math.abs(p.at[2] - spec.center[1])).toBeLessThan(spec.width / 2);
      expect(p.at[1]).toBeGreaterThan(0.5);
    }
  });
});
