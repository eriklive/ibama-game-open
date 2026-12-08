import { describe, expect, it } from 'vitest';
import { hexKey, hexToWorld } from './hex';
import { GameMap, blockedHexes, lowCoverHexes } from './maps';
import {
  RIVER_WAVES,
  VESSELS,
  WATER,
  floatPose,
  isWater,
  maxWaveAmp,
  settleFloat,
  shoreDistance,
  swimmerY,
  vesselHexes,
  waterHexes,
  waveHeight,
  waveSlope,
  wavesGlsl,
} from './water';

const map = (extra: Partial<GameMap> = {}): GameMap => ({
  id: 't',
  name: 't',
  subtitle: '',
  cols: 10,
  rows: 10,
  available: true,
  starts: [],
  walls: [],
  enemies: [],
  ...extra,
});

describe('ondas', () => {
  it('ficam em volta do nível, dentro da soma das alturas', () => {
    const amp = maxWaveAmp();
    for (let i = 0; i < 200; i++) {
      const h = waveHeight(i * 0.37, i * 0.71, i * 0.13);
      expect(Math.abs(h - WATER.level)).toBeLessThanOrEqual(amp + 1e-9);
    }
  });

  it('a superfície fica abaixo da margem seca (0) e acima do leito', () => {
    expect(WATER.level + maxWaveAmp()).toBeLessThan(0);
    expect(WATER.level - maxWaveAmp()).toBeGreaterThan(WATER.bed);
  });

  it('a inclinação é a derivada da altura', () => {
    const e = 1e-4;
    for (const [x, z, t] of [[0.3, 1.2, 0.5], [4, -2, 3.3], [10, 7, 12]]) {
      const s = waveSlope(x, z, t);
      expect(s.dx).toBeCloseTo((waveHeight(x + e, z, t) - waveHeight(x - e, z, t)) / (2 * e), 4);
      expect(s.dz).toBeCloseTo((waveHeight(x, z + e, t) - waveHeight(x, z - e, t)) / (2 * e), 4);
    }
  });

  it('o GLSL leva as mesmas ondas (uma linha por onda, nas duas funções)', () => {
    const src = wavesGlsl();
    expect(src).toContain('float waterHeight(vec2 p, float t)');
    expect(src).toContain('vec2 waterSlope(vec2 p, float t)');
    expect(src.match(/h \+= /g)).toHaveLength(RIVER_WAVES.length);
    expect(src.match(/s \+= /g)).toHaveLength(RIVER_WAVES.length);
    expect(src).not.toMatch(/NaN|Infinity/);
  });

  it('a mesma conta do GLSL, rodada em JS, dá a mesma altura', () => {
    const src = wavesGlsl();
    const body = src.slice(src.indexOf('{') + 1, src.indexOf('return h;'));
    const js = body
      .replace(/float /g, 'let ')
      .replace(/vec2\(([^,]+), ([^)]+)\)/g, '[$1, $2]')
      .replace(/dot\(p, (\[[^\]]+\])\)/g, '(p[0] * $1[0] + p[1] * $1[1])')
      .replace(/sin/g, 'Math.sin');
    const height = new Function('p', 't', `${js}; return h;`) as (p: number[], t: number) => number;
    for (const [x, z, t] of [[0, 0, 0], [2.5, -1, 4], [13, 9, 30]]) {
      expect(height([x, z], t)).toBeCloseTo(waveHeight(x, z, t), 5);
    }
  });
});

describe('flutuação', () => {
  it('em água parada, o casco fica na linha do calado, reto', () => {
    const pose = floatPose(VESSELS.bote.hull, 3, 4, 0, 0, []);
    expect(pose.y).toBeCloseTo(WATER.level - VESSELS.bote.hull.draft);
    expect(pose.pitch).toBeCloseTo(0);
    expect(pose.roll).toBeCloseTo(0);
  });

  it('onda subindo para a proa levanta a proa; para bombordo, inclina para bombordo', () => {
    const ramp = [{ dir: Math.PI / 2, length: 40, amp: 0.2, speed: 0, phase: 0 }]; // sobe em +Z perto da origem
    expect(floatPose(VESSELS.bote.hull, 0, 0, 0, 0, ramp).pitch).toBeGreaterThan(0); // proa em +Z
    expect(floatPose(VESSELS.bote.hull, 0, 0, Math.PI, 0, ramp).pitch).toBeLessThan(0); // proa em −Z
    // com a proa para −X, bombordo (esquerda) fica em +Z
    expect(floatPose(VESSELS.bote.hull, 0, 0, -Math.PI / 2, 0, ramp).roll).toBeGreaterThan(0);
  });

  it('a draga balança menos que o bote (casco maior alisa as ondas)', () => {
    let bote = 0;
    let draga = 0;
    for (let i = 0; i < 300; i++) {
      const t = i * 0.05;
      bote = Math.max(bote, Math.abs(floatPose(VESSELS.bote.hull, 5, 5, 0.4, t).pitch));
      draga = Math.max(draga, Math.abs(floatPose(VESSELS.draga.hull, 5, 5, 0.4, t).pitch));
    }
    expect(draga).toBeLessThan(bote);
  });

  it('settleFloat chega perto do alvo sem passar dele', () => {
    let pose = { y: 0, pitch: 0, roll: 0 };
    const goal = { y: -0.3, pitch: 0.1, roll: -0.05 };
    for (let i = 0; i < 120; i++) pose = settleFloat(pose, goal, 1 / 60, 4);
    expect(pose.y).toBeCloseTo(goal.y, 2);
    expect(pose.y).toBeGreaterThanOrEqual(goal.y);
    expect(pose.pitch).toBeLessThanOrEqual(goal.pitch);
  });

  it('o nadador afunda até o peito e acompanha a onda', () => {
    expect(swimmerY(1, 2, 3)).toBeCloseTo(waveHeight(1, 2, 3) - WATER.swimSink);
  });
});

describe('margem', () => {
  // rio na coluna 5 (e só nela)
  const river = (h: { col: number; row: number }) => h.col === 5;

  it('zero em cima da margem e cresce para o meio do rio', () => {
    const c = hexToWorld({ col: 5, row: 4 }, 1);
    const left = hexToWorld({ col: 4, row: 4 }, 1);
    const mid = shoreDistance(c.x, c.z, river);
    const edge = shoreDistance((c.x + left.x) / 2, (c.z + left.z) / 2, river);
    expect(edge).toBeCloseTo(0, 5);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThanOrEqual(Math.sqrt(3) / 2 + 1e-6);
  });

  it('é contínua (sem degrau entre um hexágono e o vizinho)', () => {
    const lake = (h: { col: number; row: number }) => h.col >= 2 && h.col <= 8 && h.row >= 2 && h.row <= 8;
    const a = hexToWorld({ col: 4, row: 5 }, 1);
    const b = hexToWorld({ col: 5, row: 5 }, 1);
    let prev = shoreDistance(a.x, a.z, lake);
    for (let i = 1; i <= 50; i++) {
      const k = i / 50;
      const d = shoreDistance(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k, lake);
      expect(Math.abs(d - prev)).toBeLessThan(0.05);
      prev = d;
    }
  });

  it('é cortada no máximo pedido', () => {
    const all = () => true;
    expect(shoreDistance(0, 0, all, 1, 2.5)).toBe(2.5);
  });
});

describe('água no mapa', () => {
  const ground = new Map([
    [hexKey({ col: 1, row: 1 }), 'water' as const],
    [hexKey({ col: 2, row: 1 }), 'grass' as const],
  ]);

  it('acha os hexágonos de água', () => {
    expect([...waterHexes({ ground })]).toEqual(['1,1']);
    expect(isWater({ ground }, { col: 1, row: 1 })).toBe(true);
    expect(isWater({ ground }, { col: 2, row: 1 })).toBe(false);
    expect(isWater({}, { col: 1, row: 1 })).toBe(false);
  });

  it('água sozinha não bloqueia ninguém (quem entra nada)', () => {
    expect(blockedHexes(map({ ground })).has('1,1')).toBe(false);
  });
});

describe('embarcações', () => {
  it('o bote ocupa o hexágono e os vizinhos; a draga, dois anéis', () => {
    expect(vesselHexes({ col: 4, row: 4, kind: 'bote' })).toHaveLength(7);
    expect(vesselHexes({ col: 4, row: 4, kind: 'draga' })).toHaveLength(19);
  });

  it('a draga bloqueia passagem e visão; o bote só passagem', () => {
    const m = map({ vessels: [{ col: 2, row: 2, kind: 'draga' }, { col: 7, row: 7, kind: 'bote' }] });
    const blocked = blockedHexes(m);
    const low = lowCoverHexes(m);
    expect(blocked.has('2,2')).toBe(true);
    expect(blocked.has('3,2')).toBe(true);
    expect(low.has('7,7')).toBe(true);
    expect(blocked.has('7,7')).toBe(false);
  });
});
