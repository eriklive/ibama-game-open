import { Injector } from '@angular/core';
import { describe, expect, it } from 'vitest';
import { PageFocus, pageSignal } from './page-focus';

describe('pageSignal', () => {
  it('visibilitychange segue o document.hidden', () => {
    expect(pageSignal('visibilitychange', true)).toBe('hidden');
    expect(pageSignal('visibilitychange', false)).toBe('visible');
  });

  it('pagehide é sempre saída', () => {
    expect(pageSignal('pagehide', false)).toBe('hidden');
    expect(pageSignal('pagehide', true)).toBe('hidden');
  });

  it('pageshow e focus só contam com a aba visível', () => {
    expect(pageSignal('pageshow', false)).toBe('visible');
    expect(pageSignal('focus', false)).toBe('visible');
    expect(pageSignal('pageshow', true)).toBeNull();
    expect(pageSignal('focus', true)).toBeNull();
  });

  it('outros eventos não dizem nada', () => {
    expect(pageSignal('blur', false)).toBeNull();
    expect(pageSignal('resize', true)).toBeNull();
  });
});

describe('PageFocus', () => {
  const make = () => Injector.create({ providers: [{ provide: PageFocus }] }).get(PageFocus);

  it('avisa a saída uma vez só, mesmo com visibilitychange e pagehide juntos', () => {
    const page = make();
    const log: string[] = [];
    page.watch({ hidden: () => log.push('saiu'), shown: () => log.push('voltou') });
    page.handle('visibilitychange', true);
    page.handle('pagehide', true);
    expect(log).toEqual(['saiu']);
    expect(page.visible()).toBe(false);
  });

  it('avisa a volta, e de novo no foco (o som tenta destravar outra vez)', () => {
    const page = make();
    const log: string[] = [];
    page.watch({ hidden: () => log.push('saiu'), shown: () => log.push('voltou') });
    page.handle('visibilitychange', true);
    page.handle('visibilitychange', false);
    page.handle('focus', false);
    expect(log).toEqual(['saiu', 'voltou', 'voltou']);
    expect(page.visible()).toBe(true);
  });

  it('para de avisar quem saiu', () => {
    const page = make();
    const log: string[] = [];
    const stop = page.watch({ hidden: () => log.push('saiu') });
    stop();
    page.handle('pagehide', false);
    expect(log).toEqual([]);
  });

  it('depois de voltar, a próxima saída avisa de novo', () => {
    const page = make();
    let saidas = 0;
    page.watch({ hidden: () => saidas++ });
    page.handle('pagehide', false);
    page.handle('pageshow', false);
    page.handle('visibilitychange', true);
    expect(saidas).toBe(2);
  });
});
