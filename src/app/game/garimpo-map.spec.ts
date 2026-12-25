import { describe, expect, it } from 'vitest';
import { planFlee } from './enemies';
import { exposed } from './burn';
import { hexDistance, hexKey, levelOf, reachableHexes, stepCost } from './hex';
import { blockedHexes, findMap, lowCoverHexes, playArea } from './maps';
import { canEndMission, visibleObjectives } from './mission';
import { NPC_CLASSES } from './npc-dialogue';
import { canReach } from './search';
import { fromGameMap, toGameMap } from './map-doc/convert';
import { parseDoc } from './map-doc/map-doc';

const map = findMap('garimpo')!;
const area = playArea(map);
const blocked = new Set([...blockedHexes(map), ...lowCoverHexes(map)]);
const reach = reachableHexes(map.starts[0], 9999, area, blocked);
const ilha = map.hidden!.find((h) => h.id === 'pc-ilha')!;
const grota = map.hidden!.find((h) => h.id === 'pc-grota')!;
const start = (id: string) => map.enemies.find((e) => e.id === id)!.patrol[0];

describe('garimpo', () => {
  it('sobe: a locação 1 fica abaixo da 2, que fica abaixo da 3', () => {
    const [l1, l2, l3] = ['l1-bomba', 'l2-operador', 'chefe'].map((id) => levelOf(area, start(id)));
    expect(l1).toBeLessThan(l2);
    expect(l2).toBeLessThan(l3);
    // 1 e 3 à esquerda do barro, 2 à direita
    expect([start('l1-bomba').col < 11, start('l2-operador').col > 19, start('chefe').col < 11]).toEqual([true, true, true]);
  });

  it('as máquinas ficam em desnível, e dá para chegar colado nas duas', () => {
    expect(levelOf(area, ilha.spot)).toBeLessThan(levelOf(area, start('l2-operador')));
    expect(levelOf(area, grota.spot)).toBeLessThan(levelOf(area, start('chefe')));
    for (const m of [ilha, grota]) expect([...reach.values()].some((n) => canReach(n.coord, m))).toBe(true);
  });

  it('os rastros são contínuos, passam por onde se anda e terminam nas clareiras', () => {
    for (const track of map.tracks!) {
      track.slice(1).forEach((h, i) => {
        expect(hexDistance(track[i], h), hexKey(h)).toBe(1);
        expect(stepCost(area, track[i], h), hexKey(h)).not.toBeNull();
      });
      for (const h of track) expect(blocked.has(hexKey(h)), hexKey(h)).toBe(false);
    }
    const ends = map.tracks!.flat();
    for (const m of [ilha, grota]) expect(ends.some((h) => canReach(h, m)) || ends.some((h) => hexDistance(h, m.spot) === 2)).toBe(true);
  });

  it('a cava alagada não se atravessa', () => {
    const pond = [...map.ground!].filter(([, g]) => g === 'pond').map(([k]) => k);
    expect(pond.length).toBeGreaterThan(0);
    for (const k of pond) expect(reach.has(k), k).toBe(false);
  });

  it('cada suspeito tem por onde fugir: alcança a borda do mapa', () => {
    const edge = (c: number, r: number) => c === 0 || r === 0 || c === map.cols - 1 || r === map.rows - 1;
    for (const e of map.enemies) {
      const own = reachableHexes(e.patrol[0], 14, area, blocked);
      expect([...own.values()].some((n) => edge(n.coord.col, n.coord.row)), e.id).toBe(true);
    }
  });

  it('quem foge chega à borda em poucos turnos, sem atravessar barranco', () => {
    for (const e of map.enemies) {
      let at = e.patrol[0];
      let turns = 0;
      for (; turns < 5; turns++) {
        const plan = planFlee(at, 6, area, blocked);
        plan.path.forEach((h, i) => expect(stepCost(area, i ? plan.path[i - 1] : at, h), e.id).not.toBeNull());
        at = plan.path.at(-1) ?? at;
        if (plan.escapes) break;
      }
      expect(turns, e.id).toBeLessThan(5);
    }
  });

  it('máquina camuflada não se queima até alguém tirar a folhagem', () => {
    for (const b of map.burnables!) {
      expect(exposed(b, new Set())).toBe(false);
      expect(exposed(b, new Set([b.hiddenBy!]))).toBe(true);
    }
  });

  it('a operação só se encerra com as duas máquinas queimadas; o passo de queimar aparece ao achar', () => {
    const p = (burned: string[], found: string[] = []) => ({ enemies: [], noticed: new Set<string>(), found: new Set(found), burned: new Set(burned) });
    expect(canEndMission(map.objectives!, p(['queima-ilha']))).toBe(false);
    expect(canEndMission(map.objectives!, p(['queima-ilha', 'queima-grota']))).toBe(true);
    const ids = (found: string[]) => visibleObjectives(map.objectives!, p([], found)).map((o) => o.id);
    expect(ids([])).not.toContain('queimar-ilha');
    expect(ids(['pc-ilha'])).toContain('queimar-ilha');
  });

  it('as confissões entregam máquinas que existem', () => {
    const told = JSON.stringify([NPC_CLASSES.peao, NPC_CLASSES.operador, NPC_CLASSES.chefe]).match(/"notices":"[^"]+"/g)!;
    expect(new Set(told)).toEqual(new Set(['"notices":"pc-ilha"', '"notices":"pc-grota"']));
  });

  it('vai e volta pelo Estúdio com relevo, máquinas e rastros', () => {
    const copy = toGameMap(parseDoc(JSON.stringify(fromGameMap(map))));
    expect(copy.levels).toEqual(map.levels);
    expect(copy.ground).toEqual(map.ground);
    expect(blockedHexes(copy)).toEqual(blockedHexes(map));
    expect(copy.tracks).toEqual(map.tracks);
    expect(copy.world?.radius).toBe(map.world?.radius);
  });
});
