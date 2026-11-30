import { describe, expect, it } from 'vitest';
import { RUNNER_RULES, RunnerEvent, RunnerRace, shownDistance, tacticalIndex, TrackObstacle } from './runner';

const R = RUNNER_RULES;
/** Obstáculo a `d` fileiras da largada (o caminho dos testes começa em 0). */
const ob = (d: number, move: TrackObstacle['move'], kind = 'x'): TrackObstacle => ({ at: d, move, kind });

/** Roda em quadros de 1/60 s até `seconds` (ou até acabar), chamando `each` antes de cada quadro. */
function run(race: RunnerRace, seconds: number, each?: (t: number) => void): RunnerEvent[] {
  const ev: RunnerEvent[] = [];
  const dt = 1 / 60;
  for (let t = 0; t < seconds - 1e-9 && !race.over; t += dt) {
    each?.(t);
    ev.push(...race.step(dt));
  }
  return ev;
}
const types = (ev: RunnerEvent[]) => ev.map((e) => e.type);

describe('RunnerRace: distância e fim', () => {
  it('sem obstáculos os dois correm igual: a distância não muda e ele foge no fim do mapa', () => {
    const race = new RunnerRace({ obstacles: [], startAt: 0, length: 100, hexes: 3, rollEnemy: () => 20 });
    expect(race.distance()).toBe(3);
    run(race, 5);
    expect(race.distance()).toBe(3);
    run(race, 60);
    expect(race.over).toBe('fugiu');
  });

  it('a corrida (gás) aproxima e ele é agarrado', () => {
    const race = new RunnerRace({ obstacles: [], startAt: 0, length: 200, hexes: 2, rollEnemy: () => 20 });
    let ev: RunnerEvent[] = [];
    for (let i = 0; i < 600 && !race.over; i++) ev = ev.concat(race.step(1 / 60, 1.5));
    expect(race.over).toBe('agarrou');
    expect(types(ev)).toContain('agarrou');
  });

  it('o placar conta hexágonos: 2 fileiras por hexágono, menos a de encostar', () => {
    expect(shownDistance(R.catchRows)).toBe(0);
    expect(shownDistance(R.catchRows + R.rowsPerHex)).toBe(1);
    expect(shownDistance(R.catchRows + R.rowsPerHex + 0.1)).toBe(2);
  });
});

describe('RunnerRace: o agente e os obstáculos', () => {
  it('passar pela tora sem pular: bate, tropeça e perde 1 hexágono', () => {
    const race = new RunnerRace({ obstacles: [ob(5, 'pular')], startAt: 0, length: 100, hexes: 3, rollEnemy: () => 20 });
    const ev = run(race, 2.5);
    expect(types(ev)).toContain('bateu');
    expect(race.distance()).toBe(4);
  });

  it('pular na hora certa passa a tora; sem pular, bate', () => {
    const lead = 0.25; // s antes de chegar
    const make = () => new RunnerRace({ obstacles: [ob(4, 'pular', 'tora')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    const ok = make();
    const at = 4 / R.rowsPerSecond - lead;
    const ev = run(ok, 2, (t) => t >= at && t < at + 1 / 60 && ok.jump());
    expect(ev.some((e) => e.type === 'passou' && e.who === 'agente')).toBe(true);
    const bad = make();
    expect(types(run(bad, 2))).toContain('bateu');
  });

  it('pular cedo demais não serve: o pulo acaba antes da tora', () => {
    const race = new RunnerRace({ obstacles: [ob(10, 'pular')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    race.jump();
    expect(types(run(race, 3))).toContain('bateu');
  });

  it('deslizar passa por baixo da asa; pular não', () => {
    const at = 4 / R.rowsPerSecond - 0.3;
    const slide = new RunnerRace({ obstacles: [ob(4, 'deslizar', 'asa')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    const ev = run(slide, 2, (t) => t >= at && t < at + 1 / 60 && slide.slide());
    expect(types(ev)).not.toContain('bateu');
    const jump = new RunnerRace({ obstacles: [ob(4, 'deslizar', 'asa')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    expect(types(run(jump, 2, (t) => t >= at && t < at + 1 / 60 && jump.jump()))).toContain('bateu');
  });

  it('pular um pouco cedo ainda passa: a tora logo depois de aterrissar conta (landGrace)', () => {
    // o pulo acaba a jumpSeconds × velocidade fileiras; a tora fica 1 fileira além disso
    const land = R.jumpSeconds * R.rowsPerSecond;
    const race = new RunnerRace({ obstacles: [ob(land + 1, 'pular')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    race.jump();
    const ev = run(race, 3);
    expect(types(ev)).not.toContain('bateu');
    expect(ev.some((e) => e.type === 'passou' && e.who === 'agente')).toBe(true);
  });

  it('a folga do pulo cedo não serve para o gesto errado', () => {
    const land = R.slideSeconds * R.rowsPerSecond;
    const race = new RunnerRace({ obstacles: [ob(land + 1, 'pular')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    race.slide();
    expect(types(run(race, 3))).toContain('bateu');
  });

  it('o gesto feito tropeçando fica na fila e sai assim que ele levanta', () => {
    const race = new RunnerRace({ obstacles: [ob(2, 'pular')], startAt: 0, length: 100, hexes: 3, rollEnemy: () => 20 });
    let jumped = -1;
    const ev = run(race, 3, (t) => {
      const p = race.pose('agente');
      // tropeçou na primeira tora: pede o pulo perto do fim do tropeço
      if (jumped < 0 && p.action === 'tropeca' && p.t > 0.8) {
        expect(race.jump()).toBe(false);
        jumped = t;
      }
    });
    expect(jumped).toBeGreaterThan(0);
    expect(ev.filter((e) => e.type === 'pulo' && e.who === 'agente')).toHaveLength(1);
  });

  it('a fila vence: o gesto pedido há mais de bufferSeconds não sai', () => {
    const race = new RunnerRace({ obstacles: [ob(2, 'pular')], startAt: 0, length: 100, hexes: 3, rollEnemy: () => 20 });
    let asked = false;
    const ev = run(race, 3, () => {
      const p = race.pose('agente');
      if (!asked && p.action === 'tropeca' && p.t < 0.05) {
        race.jump();
        asked = true;
      }
    });
    expect(asked).toBe(true);
    // o tropeço dura hitRows / velocidade (~0,24 s) < bufferSeconds? então o pulo sai; senão, não
    const trip = R.hitRows / R.rowsPerSecond;
    expect(ev.some((e) => e.type === 'pulo' && e.who === 'agente')).toBe(trip < R.bufferSeconds);
  });

  it('virar um pouco antes da janela da curva fica na fila e vale', () => {
    const race = new RunnerRace({ obstacles: [], turns: [{ at: 20, side: 'esquerda' }], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    let asked = false;
    const ev = run(race, 3, () => {
      // 1 fileira antes de a janela abrir (~0,12 s)
      if (!asked && race.pose('agente').at >= 20 - R.turnWindow - 1) {
        expect(race.turn(-1)).toBe(false);
        asked = true;
      }
    });
    expect(types(ev)).toContain('virou');
    expect(types(ev)).not.toContain('bateu-curva');
  });

  it('longe das curvas, ← e → não fazem nada: não há troca de faixa', () => {
    const race = new RunnerRace({ obstacles: [], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    expect(race.turn(-1)).toBe(false);
    expect(race.turn(1)).toBe(false);
    expect(types(run(race, 1))).toEqual([]);
  });
});

describe('RunnerRace: o garimpeiro', () => {
  it('faz o gesto certo sozinho (pula a tora, desliza sob a lona)', () => {
    const race = new RunnerRace({ obstacles: [ob(20, 'pular'), ob(26, 'deslizar')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    const ev = run(race, 6);
    expect(ev.some((e) => e.type === 'pulo' && e.who === 'garimpeiro')).toBe(true);
    expect(ev.some((e) => e.type === 'deslize' && e.who === 'garimpeiro')).toBe(true);
    expect(types(ev)).not.toContain('tropecou');
  });

  it('no obstáculo de pular, rola d20 + agilidade: abaixo de 8 tropeça e o agente ganha 1', () => {
    // o agente pula a tora a tempo (a 20 fileiras), para só ele tropeçar
    const at = 20 / R.rowsPerSecond - 0.25;
    const jumpAt = (race: RunnerRace) => (t: number) => t >= at && t < at + 1 / 60 && race.jump();
    const fail = new RunnerRace({ obstacles: [ob(20, 'pular')], startAt: 0, length: 100, hexes: 3, agilidade: 0, rollEnemy: () => 7 });
    const ev = run(fail, 6, jumpAt(fail));
    const trip = ev.find((e) => e.type === 'tropecou');
    expect(trip).toMatchObject({ roll: 7, need: R.enemyDC });
    expect(fail.distance()).toBe(2);
    const agile = new RunnerRace({ obstacles: [ob(20, 'pular')], startAt: 0, length: 100, hexes: 3, agilidade: 2, rollEnemy: () => 7 });
    expect(types(run(agile, 6, jumpAt(agile)))).not.toContain('tropecou');
    expect(agile.distance()).toBe(3);
  });

});

describe('tacticalIndex: volta ao tabuleiro', () => {
  it('da largada até ele, o caminho do agente; dali ao fim, a rota de fuga', () => {
    // 3 passos até ele, 12 ao todo; ele nasceu 7 fileiras à frente; a corrida tem 100
    expect(tacticalIndex(0, 7, 100, 3, 12)).toBe(0);
    expect(tacticalIndex(7, 7, 100, 3, 12)).toBe(3);
    expect(tacticalIndex(100, 7, 100, 3, 12)).toBe(12);
    expect(tacticalIndex(53.5, 7, 100, 3, 12)).toBe(8);
    expect(tacticalIndex(500, 7, 100, 3, 12)).toBe(12);
  });
});

describe('RunnerRace: curvas', () => {
  const turn = (at: number, side: 'esquerda' | 'direita') => ({ at, side });

  it('virar para o lado certo na janela: segue sem bater', () => {
    const race = new RunnerRace({ obstacles: [], turns: [turn(10, 'esquerda')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    const ev = run(race, 4, (t) => {
      if (race.pose('agente').at >= 10 - R.turnWindow + 0.5 && t < 2.5) race.turn(-1);
    });
    expect(types(ev)).toContain('curva-perto');
    expect(types(ev)).toContain('virou');
    expect(types(ev)).not.toContain('bateu-curva');
  });

  it('não virar: bate na curva e perde 2 hexágonos', () => {
    const race = new RunnerRace({ obstacles: [], turns: [turn(10, 'direita')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    const ev = run(race, 5);
    expect(ev.find((e) => e.type === 'bateu-curva')).toMatchObject({ side: 'direita', wrong: false });
    expect(race.distance()).toBe(4);
  });

  it('a pose diz por que tropeçou: obstáculo ou parede da curva', () => {
    const until = (race: RunnerRace, type: RunnerEvent['type']) => {
      for (let i = 0; i < 600; i++) if (race.step(1 / 60).some((e) => e.type === type)) return;
    };
    const wall = new RunnerRace({ obstacles: [], turns: [turn(10, 'direita')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    until(wall, 'bateu-curva');
    expect(wall.pose('agente')).toMatchObject({ action: 'tropeca', fall: 'curva' });
    const log = new RunnerRace({ obstacles: [ob(5, 'pular')], startAt: 0, length: 100, hexes: 3, rollEnemy: () => 20 });
    until(log, 'bateu');
    expect(log.pose('agente')).toMatchObject({ action: 'tropeca', fall: 'obstaculo' });
    // correndo, não tem motivo nenhum
    expect(new RunnerRace({ obstacles: [], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 }).pose('agente').fall).toBeUndefined();
  });

  it('o tropeço do gás: ele cai e perde o tempo pedido; já caído, não soma', () => {
    const race = new RunnerRace({ obstacles: [], startAt: 0, length: 100, hexes: 4, rollEnemy: () => 20 });
    run(race, 0.5);
    const gap = race.gap();
    expect(race.trip(0.5)).toBe(true);
    expect(race.pose('agente')).toMatchObject({ action: 'tropeca', fall: 'obstaculo' });
    expect(race.trip(0.5)).toBe(false);
    run(race, 0.5);
    expect(race.pose('agente').action).toBe('corre');
    // meio segundo parado: ele abriu meio segundo de corrida
    expect(race.gap() - gap).toBeCloseTo(0.5 * R.rowsPerSecond, 1);
  });

  it('virar para o lado errado: bate na esquina', () => {
    const race = new RunnerRace({ obstacles: [], turns: [turn(10, 'direita')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    const ev = run(race, 5, () => {
      if (race.pose('agente').at >= 7) race.turn(-1);
    });
    expect(ev.find((e) => e.type === 'bateu-curva')).toMatchObject({ wrong: true });
    expect(types(ev)).not.toContain('virou');
  });

  it('virar antes da janela não conta: ainda dá para virar quando a curva chega', () => {
    const race = new RunnerRace({ obstacles: [], turns: [turn(30, 'esquerda')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    expect(race.turn(1)).toBe(false);
    const ev = run(race, 9, () => {
      if (race.pose('agente').at >= 30 - R.turnWindow + 0.5) race.turn(-1);
    });
    expect(types(ev)).toContain('virou');
    expect(types(ev)).not.toContain('bateu-curva');
  });

  it('a curva que ficou para trás da largada não conta', () => {
    const race = new RunnerRace({ obstacles: [], turns: [turn(5, 'esquerda')], startAt: 10, length: 100, hexes: 2, rollEnemy: () => 20 });
    expect(types(run(race, 3))).not.toContain('bateu-curva');
  });

  it('o agente não vira sozinho: a esquina fica presa até ele virar certo (ou bater nela)', () => {
    const ok = new RunnerRace({ obstacles: [], turns: [turn(10, 'esquerda'), turn(30, 'direita')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    expect(ok.heldTurn()).toBe(0);
    // a 8 fileiras: dentro da janela da primeira esquina
    run(ok, 8 / R.rowsPerSecond);
    ok.turn(-1);
    // virou certo: a próxima esquina é que fica presa
    expect(ok.heldTurn()).toBe(1);
    const wrong = new RunnerRace({ obstacles: [], turns: [turn(10, 'esquerda')], startAt: 0, length: 100, hexes: 2, rollEnemy: () => 20 });
    run(wrong, 8 / R.rowsPerSecond);
    wrong.turn(1);
    // virou errado: segue reto até bater na esquina; bateu, o caminho segue
    expect(wrong.heldTurn()).toBe(0);
    run(wrong, 1.5);
    expect(wrong.heldTurn()).toBe(-1);
  });
});
