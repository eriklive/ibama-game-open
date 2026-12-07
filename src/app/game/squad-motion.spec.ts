import { describe, expect, it } from 'vitest';
import { MOTION, RouteRunner, bodyLean, buildRoute, gaitWeights, routeAt, squadStances } from './squad-motion';

const S = Math.sqrt(3);

/** Roda o corredor até o fim; devolve o tempo, a maior velocidade e os hexágonos na ordem. */
function run(runner: RouteRunner, dt = 1 / 60) {
  let t = 0;
  let top = 0;
  const hits: number[] = [];
  while (!runner.done && t < 30) {
    hits.push(...runner.step(dt));
    top = Math.max(top, runner.v);
    t += dt;
  }
  return { t, top, hits };
}

describe('buildRoute', () => {
  it('reta: a rota é o próprio caminho, sem teto de velocidade', () => {
    const r = buildRoute({ x: 0, z: 0 }, [{ x: 0, z: S }, { x: 0, z: 2 * S }]);
    expect(r.length).toBeCloseTo(2 * S);
    expect(r.cap.every((c) => c === 1)).toBe(true);
    expect(r.marks).toEqual([S, 2 * S].map((d) => expect.closeTo(d)));
  });

  it('curva: arredonda o canto (fica mais curta) e freia nela', () => {
    const r = buildRoute({ x: 0, z: 0 }, [{ x: 0, z: S }, { x: S, z: S }], { corner: 0.6, cornerSpeed: 0.5 });
    expect(r.length).toBeLessThan(2 * S);
    expect(Math.min(...r.cap)).toBeCloseTo(1 - 0.5 * 0.75);
    // o canto não é visitado: o arco passa por dentro
    expect(r.points.some((p) => Math.hypot(p.x, p.z - S) < 1e-6)).toBe(false);
    expect(r.marks).toHaveLength(2);
    expect(r.marks[0]).toBeLessThan(r.marks[1]);
  });

  it('desvio lateral: sai para a esquerda de quem anda e volta para as pontas', () => {
    const r = buildRoute({ x: 0, z: 0 }, [{ x: 0, z: S }], MOTION, 1, 0.5);
    expect(r.points[0]).toEqual({ x: 0, z: 0 });
    expect(r.points.at(-1)).toEqual({ x: 0, z: S });
    // andando para +Z, a esquerda é +X
    const mid = routeAt(r, r.length / 2);
    expect(mid.x).toBeCloseTo(0.5, 1);
    // quem anda ao contrário com o mesmo lado desvia para o outro lado do grupo
    const back = routeAt(buildRoute({ x: 0, z: S }, [{ x: 0, z: 0 }], MOTION, 1, 0.5), S / 2);
    expect(back.x).toBeLessThan(-0.4);
  });
});

describe('RouteRunner', () => {
  const cruise = 4;

  it('acelera, chega ao cruzeiro e para no fim, alcançando cada hexágono uma vez', () => {
    const route = buildRoute({ x: 0, z: 0 }, [1, 2, 3, 4, 5].map((i) => ({ x: 0, z: i * S })));
    const r = new RouteRunner(route, cruise, { accel: 0.4, brake: 0.5 });
    r.step(1 / 60);
    expect(r.v).toBeLessThan(cruise * 0.2);
    const { top, hits } = run(r);
    expect(top).toBeCloseTo(cruise, 1);
    expect(hits).toEqual([1, 2, 3, 4].map((i) => i - 1).concat(4));
    expect(r.s).toBe(route.length);
    expect(r.v).toBe(0);
  });

  it('mais devagar que a velocidade constante, mas não muito', () => {
    const route = buildRoute({ x: 0, z: 0 }, [1, 2, 3].map((i) => ({ x: 0, z: i * S })));
    const { t } = run(new RouteRunner(route, cruise, { accel: 0.4, brake: 0.5 }));
    const flat = route.length / cruise;
    expect(t).toBeGreaterThan(flat);
    expect(t).toBeLessThan(flat + 0.6);
  });

  it('freia antes da curva fechada', () => {
    const route = buildRoute({ x: 0, z: 0 }, [
      { x: 0, z: S },
      { x: 0, z: 2 * S },
      { x: 0, z: 3 * S },
      { x: 1.5, z: 2.5 * S },
    ], { corner: 0.6, cornerSpeed: 0.4 });
    const r = new RouteRunner(route, cruise, { accel: 0.3, brake: 0.4 });
    const arc = route.dist[route.cap.findIndex((c) => c < 1)];
    let atArc = Infinity;
    while (!r.done) {
      r.step(1 / 60);
      if (Math.abs(r.s - arc) < 0.1) atArc = Math.min(atArc, r.v);
    }
    expect(atArc).toBeLessThan(cruise * 0.75);
  });

  it('o atraso segura a largada', () => {
    const route = buildRoute({ x: 0, z: 0 }, [{ x: 0, z: S }]);
    const r = new RouteRunner(route, cruise, MOTION, 0.2);
    for (let i = 0; i < 10; i++) r.step(1 / 60);
    expect(r.s).toBe(0);
    for (let i = 0; i < 10; i++) r.step(1 / 60);
    expect(r.s).toBeGreaterThan(0);
  });
});

describe('passada', () => {
  it('parado é só parado; devagar anda; rápido corre; os pesos somam 1', () => {
    expect(gaitWeights(0)).toEqual({ idle: 1, walk: 0, run: 0 });
    const slow = gaitWeights(0.8, { walkUntil: 1, runFrom: 2 });
    expect(slow.walk).toBe(1);
    const fast = gaitWeights(3, { walkUntil: 1, runFrom: 2 });
    expect(fast.run).toBe(1);
    const mid = gaitWeights(1.5, { walkUntil: 1, runFrom: 2 });
    expect(mid.walk + mid.run + mid.idle).toBeCloseTo(1);
    expect(mid.run).toBeCloseTo(0.5);
  });

  it('o tronco vai para a frente acelerando e para trás freando', () => {
    expect(bodyLean(10, 1, 4, 10, { lean: 0.2, speedLean: 0 })).toBeCloseTo(0.2);
    expect(bodyLean(-10, 1, 4, 10, { lean: 0.2, speedLean: 0 })).toBeCloseTo(-0.2);
    expect(bodyLean(0, 4, 4, 10, { lean: 0.2, speedLean: 0.05 })).toBeCloseTo(0.05);
  });
});

describe('squadStances', () => {
  const at = (entries: [string, number, number][]) => new Map(entries.map(([id, x, z]) => [id, { x, z }]));

  it('fila reta: frente ajoelha olhando para a frente, o de trás vira, o do meio abre para o lado', () => {
    const poses = squadStances(['a', 'b', 'c'], at([['a', 0, 2 * S], ['b', 0, S], ['c', 0, 0]]));
    expect(poses.get('a')).toEqual({ role: 'alert', yaw: 0 });
    expect(poses.get('c')!.role).toBe('rear');
    expect(Math.abs(poses.get('c')!.yaw)).toBeCloseTo(Math.PI);
    expect(poses.get('b')!.role).toBe('watch');
    expect(Math.abs(poses.get('b')!.yaw)).toBeGreaterThan(0.3);
    expect(Math.abs(poses.get('b')!.yaw)).toBeLessThan(1);
  });

  it('o do meio fora do eixo abre para o lado em que está', () => {
    const right = squadStances(['a', 'b', 'c'], at([['a', 0, 2], ['b', 1, 1], ['c', 0, 0]])).get('b')!;
    const left = squadStances(['a', 'b', 'c'], at([['a', 0, 2], ['b', -1, 1], ['c', 0, 0]])).get('b')!;
    // a frente é de quem está no meio para o primeiro; abrir para +X é girar o yaw para mais
    expect(right.yaw).toBeCloseTo(Math.atan2(-1, 1) + 0.55);
    expect(left.yaw).toBeCloseTo(Math.atan2(1, 1) - 0.55);
  });

  it('dupla: frente e trás; sozinho, nada', () => {
    const two = squadStances(['a', 'b'], at([['a', 0, 1], ['b', 0, 0]]));
    expect([...two.values()].map((p) => p.role)).toEqual(['alert', 'rear']);
    expect(squadStances(['a'], at([['a', 0, 0]])).size).toBe(0);
  });
});
