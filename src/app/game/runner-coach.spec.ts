import { describe, expect, it } from 'vitest';
import {
  COACH_RULES,
  CURVE_ARROW_KEY,
  HINTS_KEY,
  RunnerCoach,
  markHint,
  readCurveArrow,
  readHints,
  resetHints,
  writeCurveArrow,
} from './runner-coach';
import { RunnerEvent, RunnerRace, TrackObstacle } from './runner';

const ob = (at: number, move: TrackObstacle['move']): TrackObstacle => ({ at, move, kind: 'x' });
const near = (o: TrackObstacle): RunnerEvent => ({ type: 'obstaculo-perto', obstacle: o });

function memory(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  } as Storage;
}

describe('RunnerCoach: a primeira vez de cada gesto', () => {
  it('o primeiro obstáculo de pular ensina: seta para cima, a cena desacelera e o tempo para pertinho dele', () => {
    const coach = new RunnerCoach(new Set());
    const o = ob(20, 'pular');
    coach.onEvent(near(o));
    expect(coach.view()).toEqual({ kind: 'pular', dir: 'up', teach: true });
    expect(coach.teaching).toBe(true);
    expect(coach.timeScale(12, 0.4)).toBe(0.4);
    expect(coach.timeScale(20 - COACH_RULES.freezeObstacle, 0.25)).toBe(0);
  });

  it('na dica só o gesto certo passa; feito, aprende e não ensina mais', () => {
    const learned: string[] = [];
    const coach = new RunnerCoach(new Set(), (k) => learned.push(k));
    coach.onEvent(near(ob(20, 'deslizar')));
    expect(coach.allows('up')).toBe(false);
    expect(coach.allows('left')).toBe(false);
    expect(coach.allows('down')).toBe(true);
    coach.onEvent({ type: 'deslize', who: 'agente' });
    expect(coach.view()).toBeNull();
    expect(coach.timeScale(19, 1)).toBe(1);
    expect(learned).toEqual(['deslizar']);
    coach.onEvent(near(ob(40, 'deslizar')));
    expect(coach.view()).toBeNull();
  });

  it('o gesto do garimpeiro não conta', () => {
    const coach = new RunnerCoach(new Set());
    coach.onEvent(near(ob(20, 'pular')));
    coach.onEvent({ type: 'pulo', who: 'garimpeiro' });
    expect(coach.teaching).toBe(true);
  });

  it('gesto já aprendido: nada na tela', () => {
    const coach = new RunnerCoach(new Set(['pular']));
    coach.onEvent(near(ob(20, 'pular')));
    expect(coach.view()).toBeNull();
    expect(coach.allows('down')).toBe(true);
  });

  it('a curva: a primeira ensina; depois de aprendida, nada na tela (sem a opção de acessibilidade)', () => {
    const coach = new RunnerCoach(new Set());
    coach.onEvent({ type: 'curva-perto', side: 'esquerda', at: 50 });
    expect(coach.view()).toEqual({ kind: 'curva', dir: 'left', teach: true });
    coach.onEvent({ type: 'virou', side: 'esquerda' });
    coach.onEvent({ type: 'curva-perto', side: 'direita', at: 80 });
    expect(coach.view()).toBeNull();
  });

  it('com a seta nas curvas ligada, ela fica na borda até virar', () => {
    const coach = new RunnerCoach(new Set(), () => {}, true);
    coach.onEvent({ type: 'curva-perto', side: 'esquerda', at: 50 });
    expect(coach.view()).toEqual({ kind: 'curva', dir: 'left', teach: true });
    expect(coach.timeScale(50 - COACH_RULES.freezeCurve, 0.25)).toBe(0);
    coach.onEvent({ type: 'virou', side: 'esquerda' });
    expect(coach.view()).toBeNull();
    coach.onEvent({ type: 'curva-perto', side: 'direita', at: 80 });
    expect(coach.view()).toEqual({ kind: 'curva', dir: 'right', teach: false });
    expect(coach.allows('left')).toBe(true);
    coach.onEvent({ type: 'bateu-curva', side: 'direita', wrong: true });
    expect(coach.view()).toBeNull();
  });
});

describe('RunnerCoach na corrida', () => {
  it('o tempo para antes da tora; o pulo pedido ali passa por cima dela', () => {
    const coach = new RunnerCoach(new Set());
    const race = new RunnerRace({
      obstacles: [ob(20, 'pular')],
      startAt: 0,
      length: 100,
      hexes: 3,
      rollEnemy: () => 20,
    });
    const ev: RunnerEvent[] = [];
    let waited = 0;
    for (let i = 0; i < 600 && !race.over; i++) {
      const k = coach.timeScale(race.pose('agente').at, 1);
      if (k === 0 && ++waited === 30 && coach.allows('up')) race.jump();
      for (const e of race.step((1 / 60) * k)) {
        coach.onEvent(e);
        ev.push(e);
      }
      if (race.pose('agente').at > 30) break;
    }
    expect(waited).toBeGreaterThanOrEqual(30);
    expect(ev.some((e) => e.type === 'passou' && e.who === 'agente')).toBe(true);
    expect(ev.map((e) => e.type)).not.toContain('bateu');
  });
  it.each(['pular', 'deslizar'] as const)(
    'o gesto feito assim que a seta (%s) aparece fica guardado e passa por cima, sem parar o tempo',
    (move) => {
      const coach = new RunnerCoach(new Set());
      const race = new RunnerRace({ obstacles: [ob(20, move)], startAt: 0, length: 100, hexes: 3, rollEnemy: () => 20 });
      const cmd = move === 'pular' ? 'up' : 'down';
      const ev: RunnerEvent[] = [];
      let sent = false;
      let froze = false;
      for (let i = 0; i < 600 && !race.over; i++) {
        const at = race.pose('agente').at;
        const held = coach.release(at);
        if (held) (held === 'up' ? race.jump() : race.slide());
        // longe demais: a seta acabou de aparecer
        if (coach.teaching && !sent) {
          sent = true;
          expect(coach.accept(cmd, at)).toBe('hold');
          expect(coach.accept(cmd === 'up' ? 'down' : 'up', at)).toBe('drop');
        }
        const k = coach.timeScale(at, 1);
        if (k === 0) froze = true;
        for (const e of race.step((1 / 60) * k)) {
          coach.onEvent(e);
          ev.push(e);
        }
        if (race.pose('agente').at > 30) break;
      }
      expect(sent).toBe(true);
      expect(froze).toBe(false);
      expect(ev.map((e) => e.type)).not.toContain('bateu');
      expect(ev.some((e) => e.type === 'passou' && e.who === 'agente')).toBe(true);
      expect(coach.teaching).toBe(false);
    },
  );

  it('sem dica, o gesto passa direto', () => {
    const coach = new RunnerCoach(new Set(['pular']));
    coach.onEvent(near(ob(20, 'pular')));
    expect(coach.accept('up', 9)).toBe('pass');
    expect(coach.release(30)).toBeNull();
  });

  it('a curva não guarda o gesto: vira na hora (a janela dela já está aberta)', () => {
    const coach = new RunnerCoach(new Set());
    coach.onEvent({ type: 'curva-perto', side: 'direita', at: 50 });
    expect(coach.accept('right', 43)).toBe('pass');
  });
});

describe('dicas aprendidas no navegador', () => {
  it('lê, marca e esquece', () => {
    const s = memory({ [HINTS_KEY]: 'pular,foo' });
    expect([...readHints(s)]).toEqual(['pular']);
    markHint('curva', s);
    expect(readHints(s)).toEqual(new Set(['pular', 'curva']));
    resetHints(s);
    expect(readHints(s).size).toBe(0);
    expect(readHints(null).size).toBe(0);
  });

  it('a seta nas curvas começa desligada e fica guardada', () => {
    const s = memory();
    expect(readCurveArrow(s)).toBe(false);
    writeCurveArrow(true, s);
    expect(s.getItem(CURVE_ARROW_KEY)).toBe('1');
    expect(readCurveArrow(s)).toBe(true);
    writeCurveArrow(false, s);
    expect(readCurveArrow(s)).toBe(false);
  });
});
