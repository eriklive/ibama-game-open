import { describe, expect, it } from 'vitest';
import { History } from './history';

describe('History', () => {
  it('desfaz e refaz; mudança nova apaga o refazer', () => {
    const h = new History(0);
    h.push(1);
    h.push(2);
    expect(h.undo()).toBe(1);
    expect(h.redo()).toBe(2);
    h.undo();
    h.push(5);
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe(1);
  });

  it('a mesma tag junta mudanças num passo só, até selar', () => {
    const h = new History('a');
    h.push('b', 'pincel');
    h.push('c', 'pincel');
    h.seal();
    h.push('d', 'pincel');
    expect(h.undo()).toBe('c');
    expect(h.undo()).toBe('a');
    expect(h.canUndo).toBe(false);
  });

  it('guarda no máximo `limit` passos', () => {
    const h = new History(0, 2);
    for (let i = 1; i <= 5; i++) h.push(i);
    h.undo();
    h.undo();
    expect(h.canUndo).toBe(false);
    expect(h.value).toBe(3);
  });
});
