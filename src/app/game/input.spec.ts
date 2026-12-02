import { describe, expect, it } from 'vitest';
import { ACTION_BUTTON } from './gamepad';
import { keyCmd, padCmd, padDirCmd, pressed, sideways, upDown } from './input';

describe('entrada unificada', () => {
  it('cada botão do controle vira a ação que mostra o símbolo dele', () => {
    for (const [action, button] of Object.entries(ACTION_BUTTON)) {
      expect(padCmd(button)).toEqual({ type: 'press', action, from: 'pad' });
    }
  });

  it('touchpad e R3 voltam para quem está na vez; PS e gatilhos não são ação', () => {
    expect(padCmd('touchpad')).toMatchObject({ action: 'recenter' });
    expect(padCmd('r3')).toMatchObject({ action: 'recenter' });
    expect(padCmd('ps')).toBeNull();
    expect(padCmd('l2')).toBeNull();
  });

  it('teclado: P pausa', () => {
    expect(keyCmd('p')).toEqual({ type: 'press', action: 'pause', from: 'key' });
    expect(keyCmd('P')).toMatchObject({ action: 'pause' });
  });

  it('teclado: Enter e Espaço confirmam, Esc cancela, C é o □', () => {
    expect(keyCmd('Enter')).toEqual({ type: 'press', action: 'confirm', from: 'key' });
    expect(keyCmd(' ')).toMatchObject({ action: 'confirm' });
    expect(keyCmd('Escape')).toMatchObject({ action: 'cancel' });
    expect(keyCmd('C')).toMatchObject({ action: 'approach' });
    expect(keyCmd('Tab')).toBeNull();
  });

  it('setas e WASD são direções (para cima é y negativo)', () => {
    expect(keyCmd('ArrowUp')).toEqual({ type: 'dir', x: 0, y: -1, from: 'key' });
    expect(keyCmd('s')).toMatchObject({ x: 0, y: 1 });
    expect(keyCmd('A')).toMatchObject({ x: -1, y: 0 });
  });

  it('o eixo que manda: lado e cima/baixo', () => {
    expect(sideways(padDirCmd({ x: 0.9, y: 0.3 }))).toBe(1);
    expect(sideways(padDirCmd({ x: 0.3, y: 0.9 }))).toBe(0);
    expect(upDown(padDirCmd({ x: 0.3, y: -0.9 }))).toBe(-1);
    // empate fica com cima/baixo
    expect(upDown(padDirCmd({ x: 0.5, y: 0.5 }))).toBe(1);
    expect(sideways(padDirCmd({ x: 0.5, y: 0.5 }))).toBe(0);
    expect(pressed(keyCmd('Escape')!, 'cancel')).toBe(true);
    expect(sideways(keyCmd('Escape')!)).toBe(0);
  });
});
