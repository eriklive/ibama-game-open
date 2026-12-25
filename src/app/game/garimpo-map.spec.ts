import { describe, expect, it } from 'vitest';
import { planFlee } from './enemies';
import { canBurn, exposed } from './burn';
import { hexDistance, hexKey, levelOf, reachableHexes, stepCost } from './hex';
import { blockedHexes, findMap, lowCoverHexes, playArea } from './maps';
import { canEndMission, missionVerdict, visibleObjectives } from './mission';
import { introTargets } from './mission-intro';
import { NPC_CLASSES } from './npc-dialogue';
import { TRACKS_SEEN, canReach } from './search';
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
    for (const b of map.burnables!.filter((x) => x.hiddenBy)) {
      expect(exposed(b, new Set())).toBe(false);
      expect(exposed(b, new Set([b.hiddenBy!]))).toBe(true);
    }
  });

  const p = (burned: string[], found: string[] = []) => ({ enemies: [], noticed: new Set<string>(), found: new Set(found), burned: new Set(burned) });
  const camps = ['garimpo-1', 'garimpo-2', 'garimpo-3'];

  it('a missão é só incendiar os três garimpos, e as máquinas não contam', () => {
    expect(visibleObjectives(map.objectives!, p([])).map((o) => o.text)).toEqual(['Incendiar o garimpo 1', 'Incendiar o garimpo 2', 'Incendiar o garimpo 3']);
    expect(canEndMission(map.objectives!, p(camps.slice(1)))).toBe(false);
    expect(canEndMission(map.objectives!, p(camps))).toBe(true);
    expect(missionVerdict(map.objectives!, p(camps))).toBe('success');
  });

  it('a máquina só entra na lista depois de achada, como extra', () => {
    const seen = visibleObjectives(map.objectives!, p([], ['pc-ilha']));
    expect(seen.map((o) => o.id)).toContain('queimar-ilha');
    expect(seen.map((o) => o.id)).not.toContain('queimar-grota');
  });

  it('a abertura circula os três garimpos e nada das máquinas', () => {
    const targets = introTargets(map, visibleObjectives(map.objectives!, p([])));
    expect(targets.map((t) => [t.label, t.notes.length])).toEqual([['Garimpo 1', 1], ['Garimpo 2', 1], ['Garimpo 3', 1]]);
  });

  it('o fogo de cada garimpo pega numa barraca aonde se chega', () => {
    const tents = new Set(map.cover!.filter((c) => c.kind === 'tent').map(hexKey));
    for (const b of map.burnables!.filter((x) => camps.includes(x.id))) {
      for (const h of b.hexes) expect(tents.has(hexKey(h)), hexKey(h)).toBe(true);
      expect([...reach.values()].some((n) => canBurn(n.coord, b)), b.id).toBe(true);
    }
  });

  it('as confissões entregam máquinas que existem', () => {
    const told = JSON.stringify([NPC_CLASSES.peao, NPC_CLASSES.operador, NPC_CLASSES.chefe]).match(/"notices":"[^"]+"/g)!;
    expect(new Set(told)).toEqual(new Set(['"notices":"pc-ilha"', '"notices":"pc-grota"']));
  });

  it('ninguém fala das marcas de esteira antes de a equipe pisar nelas', () => {
    for (const cls of [NPC_CLASSES.peao, NPC_CLASSES.operador, NPC_CLASSES.chefe]) {
      const about = cls.questions.filter((q) => /esteira|rastro|marca/i.test(JSON.stringify(q)));
      expect(about, cls.id).toHaveLength(1);
      expect(about[0].requires, cls.id).toBe(TRACKS_SEEN);
    }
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
