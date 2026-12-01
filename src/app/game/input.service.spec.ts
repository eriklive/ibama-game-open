// @vitest-environment jsdom
import { Injector } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PadButton, Stick } from './gamepad';
import { GamepadService, PadHandlers } from './gamepad.service';
import { InputCmd } from './input';
import { InputScope, InputService } from './input.service';

/** Controle de mentira: guarda quem escuta e deixa o teste apertar botões. */
class FakePad {
  listener: PadHandlers | null = null;
  listen(h: PadHandlers): () => void {
    this.listener = h;
    return () => (this.listener = null);
  }
  press(b: PadButton): void {
    this.listener?.button?.(b);
  }
  move(dir: Stick): void {
    this.listener?.move?.(dir);
  }
}

const key = (k: string): KeyboardEvent => {
  const ev = new KeyboardEvent('keydown', { key: k, cancelable: true });
  document.dispatchEvent(ev);
  return ev;
};

describe('InputService', () => {
  let pad: FakePad;
  let input: InputService;
  let log: string[];

  /** Escopo que anota o que recebeu e usa só as ações de `uses`. */
  const scope = (name: string, level: InputScope['level'], uses: string[], extra: Partial<InputScope> = {}): InputScope => ({
    name,
    level,
    handle: (cmd: InputCmd) => {
      const what = cmd.type === 'press' ? cmd.action : 'dir';
      if (!uses.includes(what)) return false;
      log.push(`${name}:${what}:${cmd.from}`);
      return true;
    },
    ...extra,
  });

  let stops: (() => void)[];

  beforeEach(() => {
    pad = new FakePad();
    log = [];
    stops = [];
    const service = Injector.create({
      providers: [{ provide: GamepadService, useValue: pad }, { provide: InputService }],
    }).get(InputService);
    // cada teste sai sem escopo nenhum (senão o teclado do próximo cai aqui)
    input = {
      register: (s: InputScope) => {
        const stop = service.register(s);
        stops.push(stop);
        return stop;
      },
    } as InputService;
  });

  afterEach(() => stops.forEach((stop) => stop()));

  it('teclado e controle chegam como o mesmo comando', () => {
    input.register(scope('tela', 'screen', ['cancel', 'dir']));
    pad.press('circle');
    key('Escape');
    pad.move({ x: 1, y: 0 });
    key('ArrowRight');
    expect(log).toEqual(['tela:cancel:pad', 'tela:cancel:key', 'tela:dir:pad', 'tela:dir:key']);
  });

  it('o nível decide quem ouve primeiro; no mesmo nível, o mais novo', () => {
    input.register(scope('menu', 'overlay', ['cancel']));
    input.register(scope('tela', 'screen', ['cancel']));
    input.register(scope('lousa', 'modal', ['cancel']));
    pad.press('circle');
    expect(log).toEqual(['menu:cancel:pad']);
  });

  it('um painel segura o que não usa; quem deixa passar, não', () => {
    input.register(scope('tela', 'screen', ['approach', 'confirm']));
    const stopPanel = input.register(scope('painel', 'modal', ['cancel']));
    pad.press('square');
    expect(log).toEqual([]);
    stopPanel();
    input.register(scope('corrida', 'modal', ['confirm'], { passThrough: true }));
    pad.press('square');
    pad.press('cross');
    expect(log).toEqual(['tela:approach:pad', 'corrida:confirm:pad']);
  });

  it('escopo inativo fica de fora', () => {
    let open = false;
    input.register(scope('tela', 'screen', ['cancel']));
    input.register(scope('painel', 'modal', ['cancel'], { active: () => open }));
    pad.press('circle');
    open = true;
    pad.press('circle');
    expect(log).toEqual(['tela:cancel:pad', 'painel:cancel:pad']);
  });

  it('Enter com um botão em foco fica com o botão, menos para quem é dono do Enter', () => {
    const button = document.createElement('button');
    document.body.append(button);
    button.focus();
    const stop = input.register(scope('tela', 'screen', ['confirm']));
    const ev = key('Enter');
    expect(log).toEqual([]);
    expect(ev.defaultPrevented).toBe(false);
    stop();
    input.register(scope('lousa', 'modal', ['confirm'], { ownsEnter: true }));
    expect(key('Enter').defaultPrevented).toBe(true);
    expect(log).toEqual(['lousa:confirm:key']);
    button.remove();
  });

  it('só escuta enquanto há escopo registrado', () => {
    const stop = input.register(scope('tela', 'screen', ['cancel']));
    expect(pad.listener).not.toBeNull();
    stop();
    expect(pad.listener).toBeNull();
    key('Escape');
    expect(log).toEqual([]);
  });
});
