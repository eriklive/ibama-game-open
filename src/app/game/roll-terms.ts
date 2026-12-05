/**
 * A conta da rolagem de movimento, parcela por parcela ("1 + 1 + Grupo +1 + Capitão +1"), com a
 * explicação de cada uma (o toque na parcela mostra de onde ela vem). Puro.
 */
import { MOVE_DICE } from './maps';
import { signed } from './stats';

export interface RollTerm {
  readonly key: string;
  readonly kind: 'dice' | 'bonus';
  readonly value: string;
  readonly label: string;
  readonly hint: string;
}

export interface RollTermsInput {
  /** Nome do agente da vez. */
  readonly who: string;
  readonly dice: readonly number[];
  /** Vigor da ficha (0: sem parcela). */
  readonly vigor: number;
  /** Bônus do grupo, se o agente anda agrupado (`null`: não). */
  readonly group: number | null;
  /** Liderança do Capitão no grupo (`null`: sem Capitão no grupo). */
  readonly leader: number | null;
}

export function rollTerms({ who, dice, vigor, group, leader }: RollTermsInput): RollTerm[] {
  const terms: RollTerm[] = dice.map((v, i) => ({
    key: 'd' + i,
    kind: 'dice',
    value: String(v),
    label: 'Dado',
    hint: `Dado ${i + 1}: o que saiu no d${MOVE_DICE.sides}.`,
  }));
  const bonus = (key: string, v: number, label: string, hint: string) =>
    terms.push({ key, kind: 'bonus', value: signed(v), label, hint });
  if (vigor) bonus('vigor', vigor, 'Vigor', `Vigor: o atributo de ${who} na ficha.`);
  if (group !== null) {
    bonus('grupo', group, 'Grupo', `Grupo: +${group} por andar com a equipe agrupada.`);
    if (leader !== null)
      bonus('capitao', leader, 'Capitão', `Capitão: +${leader} de Liderança, porque o Capitão está no grupo.`);
  }
  return terms;
}
