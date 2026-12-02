import { describe, expect, it } from 'vitest';
import { hexDistance, hexKey } from './hex';
import { MAPS, blockedHexes, lowCoverHexes } from './maps';
import { INITIAL_PLANE } from './plane';
import {
  BLINK_STEADY,
  CABIN_CLUTTER,
  CABIN_GPS,
  CABIN_ITEMS,
  CABIN_RADIO,
  CabinEvent,
  CabinOrbit,
  GPS_BLINK,
  INITIAL_CABIN,
  RADIO_BLINK,
  cabinBlink,
  cabinBuilt,
  cabinClutter,
  cabinDragStep,
  cabinPitch,
  cabinSideStep,
  cabinSpan,
  cabinYaw,
  cabinItem,
  cabinItemsLeft,
  cabinStep,
  cabinSummary,
  canEnterPlane,
  planeDoorSpot,
} from './plane-cabin';

const run = (...events: CabinEvent[]) => events.reduce(cabinStep, INITIAL_CABIN);

describe('entrar no avião', () => {
  it('só entra com a chave e com o avião inteiro', () => {
    expect(canEnterPlane(INITIAL_PLANE, false)).toBe(false);
    expect(canEnterPlane({ ...INITIAL_PLANE, hasKey: true }, false)).toBe(true);
    expect(canEnterPlane({ ...INITIAL_PLANE, hasKey: true }, true)).toBe(false);
  });

  it('anda até a porta, abre, fica dentro e sai', () => {
    let s = cabinStep(INITIAL_CABIN, { type: 'enter', agent: 'helena' });
    expect(s).toMatchObject({ stage: 'approaching', agent: 'helena' });
    s = cabinStep(s, { type: 'arrived' });
    expect(s.stage).toBe('opening');
    s = cabinStep(s, { type: 'opened' });
    expect(s.stage).toBe('inside');
    s = cabinStep(s, { type: 'leave' });
    expect(s.stage).toBe('leaving');
    expect(cabinStep(s, { type: 'closed' })).toEqual(INITIAL_CABIN);
  });

  it('evento fora de hora não muda nada', () => {
    expect(run({ type: 'arrived' })).toEqual(INITIAL_CABIN);
    expect(run({ type: 'leave' })).toEqual(INITIAL_CABIN);
    const inside = run({ type: 'enter', agent: 'helena' }, { type: 'arrived' }, { type: 'opened' });
    // já dentro: outro "entrar" não troca quem está lá
    expect(cabinStep(inside, { type: 'enter', agent: 'davi' })).toBe(inside);
    // abrir de novo não pula etapas
    expect(cabinStep(run({ type: 'enter', agent: 'helena' }), { type: 'opened' }).stage).toBe('approaching');
  });

  it('o interior só é montado com alguém dentro', () => {
    expect(cabinBuilt(INITIAL_CABIN)).toBe(false);
    expect(cabinBuilt(run({ type: 'enter', agent: 'helena' }))).toBe(false);
    expect(cabinBuilt(run({ type: 'enter', agent: 'helena' }, { type: 'arrived' }))).toBe(false);
    const inside = run({ type: 'enter', agent: 'helena' }, { type: 'arrived' }, { type: 'opened' });
    expect(cabinBuilt(inside)).toBe(true);
    expect(cabinBuilt(cabinStep(inside, { type: 'leave' }))).toBe(false);
  });

  it('recomeçar zera em qualquer etapa', () => {
    expect(run({ type: 'enter', agent: 'helena' }, { type: 'reset' })).toEqual(INITIAL_CABIN);
  });
});

describe('peças da cabine', () => {
  it('GPS e rádio estão lá até serem pegos', () => {
    expect(cabinItemsLeft(new Set()).map((i) => i.id)).toEqual([CABIN_GPS, CABIN_RADIO]);
    expect(cabinItemsLeft(new Set([CABIN_GPS])).map((i) => i.id)).toEqual([CABIN_RADIO]);
    expect(cabinItemsLeft(new Set([CABIN_GPS, CABIN_RADIO]))).toEqual([]);
    expect(cabinItem(CABIN_RADIO, new Set())?.short).toBe('rádio');
    expect(cabinItem(CABIN_RADIO, new Set([CABIN_RADIO]))).toBeNull();
    expect(cabinItem('arma', new Set())).toBeNull();
  });

  it('não usam o id de outro achado do mapa', () => {
    const ids = new Set((MAPS.flatMap((m) => m.hidden ?? [])).map((h) => h.id));
    for (const i of CABIN_ITEMS) expect(ids.has(i.id)).toBe(false);
  });

  it('a ficha diz o que sobrou', () => {
    // a ficha não entrega o que tem na cabine: isso é com a percepção
    for (const found of [new Set<string>(), new Set([CABIN_GPS]), new Set([CABIN_RADIO])]) {
      expect(cabinSummary(found)).not.toContain('GPS');
      expect(cabinSummary(found)).not.toContain('rádio');
      expect(cabinSummary(found)).toContain('Deslize');
    }
    expect(cabinSummary(new Set([CABIN_GPS, CABIN_RADIO]))).toContain('vazio');
  });

  it('tocar no resto da cabine gira as frases, só com alguém dentro', () => {
    let s = run({ type: 'enter', agent: 'helena' }, { type: 'arrived' }, { type: 'opened' });
    expect(cabinClutter(s)).toBe(CABIN_CLUTTER[0]);
    s = cabinStep(s, { type: 'poke' });
    expect(cabinClutter(s)).toBe(CABIN_CLUTTER[1]);
    expect(cabinStep(INITIAL_CABIN, { type: 'poke' }).pokes).toBe(0);
  });
});

describe('porta da cabine', () => {
  const map = MAPS.find((m) => m.id === 'aeroporto')!;
  const plane = map.plane ?? [];
  const solid = new Set([...blockedHexes(map), ...lowCoverHexes(map)]);

  it('no aeroporto, fica colada no avião, do lado oeste, livre', () => {
    const spot = planeDoorSpot(plane, solid)!;
    expect(spot).not.toBeNull();
    expect(solid.has(hexKey(spot))).toBe(false);
    expect(Math.min(...plane.map((h) => hexDistance(h, spot)))).toBe(1);
    // a oeste do meio do avião (colunas 16–24)
    expect(spot.col).toBeLessThan(20);
    expect(spot).toEqual({ col: 18, row: 11 });
  });

  it('com a vaga ocupada, vai para a mais perto que sobrar', () => {
    const busy = new Set([...solid, '18,11']);
    const spot = planeDoorSpot(plane, busy)!;
    expect(spot).not.toBeNull();
    expect(hexKey(spot)).not.toBe('18,11');
    expect(busy.has(hexKey(spot))).toBe(false);
  });

  it('sem avião, sem porta', () => {
    expect(planeDoorSpot([], new Set())).toBeNull();
  });
});

describe('vista de dentro: câmera girando no eixo', () => {
  const deg = (d: number) => (d * Math.PI) / 180;
  const orbit: CabinOrbit = { front: deg(36), back: deg(-38) };

  it('entra olhando o painel e gira até o fundo, sem passar dos dois', () => {
    expect(cabinYaw(orbit, 0)).toBeCloseTo(deg(36));
    expect(cabinYaw(orbit, 1)).toBeCloseTo(deg(-38));
    expect(cabinYaw(orbit, 0.5)).toBeCloseTo(deg(-1));
    expect(cabinYaw(orbit, -1)).toBeCloseTo(deg(36));
    expect(cabinYaw(orbit, 2)).toBeCloseTo(deg(-38));
  });

  it('a inclinação acompanha o giro: reto no painel, para baixo no fundo', () => {
    const o: CabinOrbit = { ...orbit, frontPitch: 0, backPitch: deg(28) };
    expect(cabinPitch(o, 0)).toBe(0);
    expect(cabinPitch(o, 0.5)).toBeCloseTo(deg(14));
    expect(cabinPitch(o, 3)).toBeCloseTo(deg(28));
    // sem inclinação, olha reto
    expect(cabinPitch(orbit, 0.7)).toBe(0);
    expect(cabinPitch({ ...orbit, frontPitch: deg(5) }, 1)).toBeCloseTo(deg(5));
  });

  it('gira pelo lado mais curto, mesmo cruzando o ±180°', () => {
    const o: CabinOrbit = { front: deg(170), back: deg(-170) };
    expect(cabinSpan(o)).toBeCloseTo(deg(20));
    expect(cabinYaw(o, 0.5)).toBeCloseTo(deg(180));
  });

  it('o conteúdo acompanha o dedo: arrastar para a esquerda vira a câmera para a direita', () => {
    // virar para a direita é aumentar o ângulo; aqui o fundo fica à esquerda (ângulo menor)
    const left = cabinDragStep(orbit, -100, 1000, deg(60));
    expect(cabinYaw(orbit, 0.5 + left)).toBeGreaterThan(cabinYaw(orbit, 0.5));
    expect(cabinDragStep(orbit, 100, 1000, deg(60))).toBeCloseTo(-left);
    // uma tela inteira de arrasto gira uma abertura inteira da câmera
    expect(Math.abs(cabinDragStep(orbit, 1000, 1000, deg(60)) * cabinSpan(orbit))).toBeCloseTo(deg(60));
    expect(cabinDragStep({ front: 0, back: 0 }, 100, 1000, 1)).toBe(0);
    expect(cabinDragStep(orbit, 100, 0, 1)).toBe(0);
  });

  it('as setas viram a câmera para o lado pedido', () => {
    // com o fundo à esquerda, a seta para a esquerda vai para o fundo
    expect(cabinSideStep(orbit, -1)).toBeGreaterThan(0);
    expect(cabinSideStep(orbit, 1)).toBeLessThan(0);
    const mirrored: CabinOrbit = { front: orbit.back, back: orbit.front };
    expect(cabinSideStep(mirrored, 1, 0.1)).toBeCloseTo(0.1);
  });
});

describe('luzinhas piscando', () => {
  it('ficam apagadas quase o tempo todo e piscam suave', () => {
    const b = GPS_BLINK;
    expect(cabinBlink(b.phase, b)).toBeCloseTo(0);
    expect(cabinBlink(b.phase + b.flash / 2, b)).toBeCloseTo(1);
    expect(cabinBlink(b.phase + b.flash * 1.5, b)).toBe(0);
    // repete a cada período, também antes do atraso
    expect(cabinBlink(b.phase + b.period + b.flash / 2, b)).toBeCloseTo(1);
    expect(cabinBlink(b.phase - b.period + b.flash / 2, b)).toBeCloseTo(1);
    // acesa bem menos da metade do tempo: é sutil
    for (const x of [GPS_BLINK, RADIO_BLINK]) expect(x.flash / x.period).toBeLessThan(0.2);
  });

  it('GPS e rádio não piscam juntos', () => {
    const t = GPS_BLINK.phase + GPS_BLINK.flash / 2;
    expect(cabinBlink(t, RADIO_BLINK)).toBe(0);
  });

  it('com "menos movimento" não piscam: ficam acesas, fracas', () => {
    for (const s of [0, 0.1, 1, 7.3]) expect(cabinBlink(s, GPS_BLINK, true)).toBe(BLINK_STEADY);
    expect(BLINK_STEADY).toBeLessThan(1);
    expect(BLINK_STEADY).toBeGreaterThan(0);
  });
});
