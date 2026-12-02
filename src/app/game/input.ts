/**
 * Entrada unificada: teclado e controle viram o mesmo comando. Quem lê as teclas e os botões e
 * entrega o comando a quem está na tela é o `InputService` (`input.service.ts`); aqui ficam só as
 * traduções, puras.
 *
 * - `press`: uma ação (as mesmas do controle: ✕ `confirm`, ○ `cancel`, □ `approach`…).
 * - `dir`: uma direção (setas, WASD, direcional ou analógico). `y` negativo é para cima.
 *
 * `from` diz de onde veio: algumas camadas tratam teclado e controle de jeitos diferentes de
 * propósito (os atalhos das fichas só valem no controle, por exemplo).
 */
import { ACTION_BUTTON, PadAction, PadButton, Stick } from './gamepad';

export type InputSource = 'key' | 'pad';
/**
 * As ações do controle, mais "voltar para quem está na vez" (touchpad/R3) e "pausar" (P no
 * teclado; no controle, o Options pausa a corrida, ver `GameScreen.inputLayers`).
 */
export type InputAction = PadAction | 'recenter' | 'pause';

export type InputCmd =
  | {
      readonly type: 'press';
      readonly action: InputAction;
      readonly from: InputSource;
      /** Teclado: havia um botão (ou campo) em foco, que responde sozinho ao Enter/Espaço. */
      readonly focused?: boolean;
    }
  | { readonly type: 'dir'; readonly x: number; readonly y: number; readonly from: InputSource };

/** Botão → ação (o inverso de `ACTION_BUTTON`), mais os que voltam a câmera para quem joga. */
const BUTTON_ACTION: Partial<Record<PadButton, InputAction>> = {
  ...Object.fromEntries(Object.entries(ACTION_BUTTON).map(([action, button]) => [button, action])),
  touchpad: 'recenter',
  r3: 'recenter',
};

/**
 * Teclas de ação: Enter/Espaço confirmam, Esc cancela, C dá o gás na perseguição (o □), P abre
 * (e fecha) o menu de pausa.
 */
export const KEY_ACTIONS: Readonly<Record<string, InputAction>> = {
  Enter: 'confirm',
  ' ': 'confirm',
  Escape: 'cancel',
  c: 'approach',
  C: 'approach',
  p: 'pause',
  P: 'pause',
};

/** Teclas de direção: setas e WASD. */
export const KEY_DIRS: Readonly<Record<string, Stick>> = {
  ArrowLeft: { x: -1, y: 0 }, a: { x: -1, y: 0 }, A: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }, d: { x: 1, y: 0 }, D: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 }, w: { x: 0, y: -1 }, W: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 }, s: { x: 0, y: 1 }, S: { x: 0, y: 1 },
};

/** Um botão do controle como comando (`null`: botão sem ação, como o PS ou os gatilhos). */
export function padCmd(button: PadButton): InputCmd | null {
  const action = BUTTON_ACTION[button];
  return action ? { type: 'press', action, from: 'pad' } : null;
}

/** O direcional (ou o analógico, já com a repetição) como comando. */
export const padDirCmd = (dir: Stick): InputCmd => ({ type: 'dir', x: dir.x, y: dir.y, from: 'pad' });

/** Uma tecla como comando (`null`: tecla que o jogo não usa, como o Tab). */
export function keyCmd(key: string): InputCmd | null {
  const action = KEY_ACTIONS[key];
  if (action) return { type: 'press', action, from: 'key' };
  const dir = KEY_DIRS[key];
  return dir ? { type: 'dir', x: dir.x, y: dir.y, from: 'key' } : null;
}

/** Enter/Espaço com um botão em foco: é do botão (o navegador clica nele), não do jogo. */
export const nativeConfirm = (cmd: InputCmd): boolean =>
  cmd.type === 'press' && cmd.action === 'confirm' && cmd.from === 'key' && !!cmd.focused;

/** É esta ação? */
export const pressed = (cmd: InputCmd, action: InputAction): boolean =>
  cmd.type === 'press' && cmd.action === action;

/** Lado de uma direção mais horizontal que vertical (`0`: vertical ou parada). */
export const sideways = (cmd: InputCmd): -1 | 0 | 1 =>
  cmd.type === 'dir' && Math.abs(cmd.x) > Math.abs(cmd.y) ? (cmd.x < 0 ? -1 : 1) : 0;

/** Sentido de uma direção ao menos tão vertical quanto horizontal (`0`: horizontal ou parada). */
export const upDown = (cmd: InputCmd): -1 | 0 | 1 =>
  cmd.type === 'dir' && cmd.y && Math.abs(cmd.y) >= Math.abs(cmd.x) ? (cmd.y < 0 ? -1 : 1) : 0;
