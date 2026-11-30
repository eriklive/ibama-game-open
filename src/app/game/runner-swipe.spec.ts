import { describe, expect, it } from 'vitest';
import { swipeCommand } from './runner-session';

describe('swipeCommand: o arrasto na tela', () => {
  it('longe da curva, a diagonal é pulo ou deslize (o polegar puxa torto)', () => {
    expect(swipeCommand(30, -20, false)).toBe('up');
    expect(swipeCommand(-30, 20, false)).toBe('down');
    // bem de lado ainda é lado (e não faz nada nas regras)
    expect(swipeCommand(60, -10, false)).toBe('right');
  });

  it('perto da curva, o lado vence quando o arrasto é mais para o lado', () => {
    expect(swipeCommand(30, -20, true)).toBe('right');
    expect(swipeCommand(-30, 20, true)).toBe('left');
    expect(swipeCommand(10, -30, true)).toBe('up');
  });
});
