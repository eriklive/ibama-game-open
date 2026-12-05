/**
 * Gancho dos testes de ponta a ponta (`tools/e2e-coop.mjs`): com `localStorage['ibama.e2e']`
 * igual a `'1'`, a tela publica em `window.__ibama[nome]` umas leituras (o estado resumido, onde
 * fica um hexágono na tela). O roteiro só **lê** por aqui; os gestos são cliques e teclas de
 * verdade. Sem a chave (o jogo normal), nada é publicado.
 */
import { DestroyRef, inject } from '@angular/core';

export type E2eProbe = Readonly<Record<string, (...args: never[]) => unknown>>;

const KEY = 'ibama.e2e';

/** Liga o gancho? (lê uma vez; sem `localStorage`, como no teste, não liga). */
export function e2eEnabled(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): boolean {
  try {
    return storage?.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Publica `probe` em `window.__ibama[name]` enquanto o componente vive (chamar no construtor). */
export function e2eProbe(name: string, probe: E2eProbe): void {
  if (!e2eEnabled()) return;
  const root = ((globalThis as { __ibama?: Record<string, E2eProbe> }).__ibama ??= {});
  root[name] = probe;
  inject(DestroyRef).onDestroy(() => {
    if (root[name] === probe) delete root[name];
  });
}
