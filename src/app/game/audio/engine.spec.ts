import { describe, expect, it } from 'vitest';
import { needsResume } from './engine';

describe('needsResume', () => {
  it('acorda o contexto suspenso e o interrompido (Safari no iPhone)', () => {
    expect(needsResume('suspended')).toBe(true);
    expect(needsResume('interrupted')).toBe(true);
  });

  it('deixa quieto o que já toca, o fechado e o que nem existe', () => {
    expect(needsResume('running')).toBe(false);
    expect(needsResume('closed')).toBe(false);
    expect(needsResume(undefined)).toBe(false);
  });
});
