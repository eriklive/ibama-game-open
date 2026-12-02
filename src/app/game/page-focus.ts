import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/**
 * A página saiu de vista (trocou de aba, foi para outro app, bloqueou a tela) ou voltou.
 *
 * - `hidden`: saiu. A partida pausa e o som dorme.
 * - `visible`: está (ou voltou a ficar) na frente. Pode chegar repetido (`focus` com a aba já
 *   visível): quem ouve tem de aguentar mais de um seguido (o som só tenta destravar de novo).
 */
export type PageSignal = 'hidden' | 'visible';

/** Os eventos do navegador que dizem se a página está na frente. */
export const PAGE_EVENTS = ['visibilitychange', 'pagehide', 'pageshow', 'focus'] as const;

/**
 * O que um evento do navegador quer dizer (`null`: nada). `docHidden` é o `document.hidden` na
 * hora do evento.
 *
 * - `pagehide`: a página vai embora (Safari no iPhone, ao trocar de app, às vezes só manda este).
 * - `pageshow` e `focus`: voltou, a não ser que a aba ainda esteja escondida.
 */
export function pageSignal(type: string, docHidden: boolean): PageSignal | null {
  switch (type) {
    case 'visibilitychange':
      return docHidden ? 'hidden' : 'visible';
    case 'pagehide':
      return 'hidden';
    case 'pageshow':
    case 'focus':
      return docHidden ? null : 'visible';
    default:
      return null;
  }
}

/** Quem quer saber quando a página sai de vista e quando volta. */
export interface PageWatcher {
  /** Saiu de vista (uma vez por saída). */
  hidden?(): void;
  /** Voltou (ou ganhou o foco de novo): pode vir repetido. */
  shown?(): void;
}

/**
 * A visibilidade da página num lugar só: ouve `visibilitychange`, `pagehide`, `pageshow` e
 * `focus` e avisa quem pediu (`watch`, ou `onPageFocus` num componente). `visible` diz se a
 * página está na frente agora.
 */
@Injectable({ providedIn: 'root' })
export class PageFocus {
  readonly visible = signal(typeof document === 'undefined' || !document.hidden);
  private readonly watchers = new Set<PageWatcher>();

  constructor() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const on = (ev: Event) => this.handle(ev.type, document.hidden);
    document.addEventListener('visibilitychange', on);
    for (const type of PAGE_EVENTS.filter((t) => t !== 'visibilitychange')) window.addEventListener(type, on);
  }

  /** Passa a avisar `w`; devolve a função que para. */
  watch(w: PageWatcher): () => void {
    this.watchers.add(w);
    return () => this.watchers.delete(w);
  }

  /** Um evento do navegador chegou (público para os testes). */
  handle(type: string, docHidden: boolean): void {
    const s = pageSignal(type, docHidden);
    if (!s) return;
    if (s === 'hidden') {
      // `visibilitychange` e `pagehide` costumam vir juntos: avisa só a primeira saída
      if (!this.visible()) return;
      this.visible.set(false);
      for (const w of [...this.watchers]) w.hidden?.();
      return;
    }
    this.visible.set(true);
    for (const w of [...this.watchers]) w.shown?.();
  }
}

/**
 * Num componente (ou tela): avisa enquanto ele existe e para sozinho quando ele some. Chame no
 * construtor.
 */
export function onPageFocus(w: PageWatcher): void {
  const stop = inject(PageFocus).watch(w);
  inject(DestroyRef).onDestroy(stop);
}
