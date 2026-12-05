import { describe, expect, it } from 'vitest';
import { chaseOfferSheet, chaseOfferView, targetOptions } from './chase-offer';
import { initialMatchState } from './engine';
import { findMap } from './maps';

describe('carimbo "Perseguir?"', () => {
  const state = initialMatchState(findMap('aeroporto')!);

  it('cada oferecido com o nome, os passos até ele e a chance de arrancar', () => {
    const v = chaseOfferView(state, 'Piloto', [{ agent: 'davi', path: [{ col: 1, row: 1 }, { col: 2, row: 1 }] }], 'Reforço');
    expect(v.kicker).toBe('Reforço');
    expect(v.options).toHaveLength(1);
    expect(v.options[0]).toMatchObject({ id: 'davi', name: 'Davi', steps: 2 });
    expect(v.options[0].chance).toMatch(/^\d+%$/);
  });

  it('o primeiro sai no ✕ e "Deixar fugir" no ○', () => {
    const v = chaseOfferView(
      state,
      'Piloto',
      [
        { agent: 'helena', path: [] },
        { agent: 'iara', path: [] },
      ],
      'Ele vai correr',
    );
    const sheet = chaseOfferSheet(v, '✕', '○');
    expect(sheet.map((o) => [o.id, o.button ?? null])).toEqual([
      ['helena', 'confirm'],
      ['iara', null],
      ['skip', 'cancel'],
    ]);
    expect(sheet[0].glyph).toBe('✕');
    expect(sheet[2]).toMatchObject({ name: 'Deixar fugir', rolls: false, glyph: '○' });
  });
});

describe('targetOptions', () => {
  it('dois fugindo: esquerda e direita de quem olha do agente para eles', () => {
    // o agente embaixo olhando para cima (linha menor): a coluna menor fica à esquerda
    const from = { col: 4, row: 10 };
    const got = targetOptions(from, [
      { id: 'b', name: 'B', hex: { col: 6, row: 4 } },
      { id: 'a', name: 'A', hex: { col: 2, row: 4 } },
    ]);
    expect(got.map((o) => [o.enemyId, o.label])).toEqual([
      ['a', 'esquerda'],
      ['b', 'direita'],
    ]);
  });

  it('com três, as etiquetas são números', () => {
    const got = targetOptions({ col: 4, row: 10 }, [
      { id: 'c', name: 'C', hex: { col: 7, row: 4 } },
      { id: 'a', name: 'A', hex: { col: 1, row: 4 } },
      { id: 'b', name: 'B', hex: { col: 4, row: 3 } },
    ]);
    expect(got.map((o) => o.label)).toEqual(['1', '2', '3']);
    expect(got.map((o) => o.enemyId)).toEqual(['a', 'b', 'c']);
  });
});
