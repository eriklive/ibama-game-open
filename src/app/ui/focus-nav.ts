/**
 * Andar com o foco pelo controle (direcional) dentro de um painel: o próximo (ou o anterior)
 * botão/campo habilitado dentro de `root`, dando a volta. Usado pelos painéis fora da partida
 * (entrada do cooperativo, sala de espera), em que o teclado já anda com Tab.
 */
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]';

export function moveFocus(root: HTMLElement, step: number): void {
  const all = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
  if (!all.length) return;
  const i = all.indexOf(document.activeElement as HTMLElement);
  const next = i < 0 ? (step > 0 ? 0 : all.length - 1) : (i + Math.sign(step) + all.length) % all.length;
  all[next].focus();
}

/** ✕ do controle: aperta o que está em foco dentro de `root` (se houver). */
export function clickFocused(root: HTMLElement): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el || !root.contains(el) || el.tagName === 'INPUT') return false;
  el.click();
  return true;
}
