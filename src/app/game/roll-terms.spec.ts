import { describe, expect, it } from 'vitest';
import { rollTerms } from './roll-terms';

describe('rollTerms', () => {
  it('só os dados, sem vigor nem grupo', () => {
    const t = rollTerms({ who: 'Helena', dice: [3, 1], vigor: 0, group: null, leader: null });
    expect(t.map((x) => `${x.label} ${x.value}`)).toEqual(['Dado 3', 'Dado 1']);
    expect(t[1].hint).toBe('Dado 2: o que saiu no d4.');
  });

  it('vigor, grupo e Capitão viram parcelas com sinal e explicação', () => {
    const t = rollTerms({ who: 'Davi', dice: [2, 2], vigor: 1, group: 1, leader: 1 });
    expect(t.map((x) => [x.key, x.value])).toEqual([
      ['d0', '2'],
      ['d1', '2'],
      ['vigor', '+1'],
      ['grupo', '+1'],
      ['capitao', '+1'],
    ]);
    expect(t[2].hint).toContain('Davi');
  });

  it('sem grupo, a Liderança não entra', () => {
    const t = rollTerms({ who: 'Iara', dice: [4, 4], vigor: -1, group: null, leader: 1 });
    expect(t.map((x) => x.key)).toEqual(['d0', 'd1', 'vigor']);
    expect(t[2].value).toBe('−1');
  });
});
