import { describe, expect, it } from 'vitest';
import { GameMap, JSON_MAPS, MAPS, PHASES, findMap, mergeMaps } from '../maps';
import { parseDoc } from '../map-doc/map-doc';
import { validateDoc } from '../map-doc/validate';
import { FASES } from './index';

const map = (id: string, extra: Partial<GameMap> = {}): GameMap => ({
  id,
  name: id,
  subtitle: '',
  cols: 4,
  rows: 4,
  available: true,
  starts: [],
  walls: [],
  enemies: [],
  ...extra,
});

describe('fases oficiais em JSON', () => {
  it('cada JSON da pasta é um mapa jogável (sem erro na conferência)', () => {
    expect(FASES.length).toBeGreaterThan(0);
    for (const { id, doc } of FASES) {
      const d = parseDoc(doc);
      const errors = validateDoc({ ...d, id }).filter((i) => i.level === 'erro');
      expect(errors, id).toEqual([]);
    }
  });

  it('o id vem do nome do arquivo e o mapa entra em MAPS e em findMap', () => {
    for (const { id } of FASES) {
      expect(JSON_MAPS.some((m) => m.id === id)).toBe(true);
      expect(findMap(id)?.id).toBe(id);
    }
  });

  it('ids sem repetição em MAPS', () => {
    const ids = MAPS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('números de fase sem repetição', () => {
    const phases = PHASES.map((m) => m.phase);
    expect(new Set(phases).size).toBe(phases.length);
  });

  it('o exemplo fica fora do menu e guarda o subtítulo', () => {
    const ex = findMap('exemplo-sitio')!;
    expect(ex.phase).toBeUndefined();
    expect(ex.subtitle).toBe('Fase de exemplo montada no Estúdio');
    expect(PHASES.some((m) => m.id === 'exemplo-sitio')).toBe(false);
  });
});

describe('mergeMaps', () => {
  const code = [map('hangar', { phase: 1 }), map('garimpo', { phase: 2, available: false }), map('teste')];

  it('fase em JSON toma o lugar da fase "Em breve" com o mesmo número', () => {
    const out = mergeMaps(code, [map('rio', { phase: 2 })]);
    expect(out.map((m) => m.id)).toEqual(['hangar', 'teste', 'rio']);
  });

  it('não tira uma fase jogável do código pelo número (só pelo id)', () => {
    expect(mergeMaps(code, [map('outro', { phase: 1 })]).map((m) => m.id)).toEqual(['hangar', 'garimpo', 'teste', 'outro']);
    expect(mergeMaps(code, [map('hangar', { phase: 1 })]).map((m) => m.id)).toEqual(['garimpo', 'teste', 'hangar']);
  });

  it('sem JSON, fica tudo como está', () => {
    expect(mergeMaps(code, [])).toEqual(code);
  });
});
