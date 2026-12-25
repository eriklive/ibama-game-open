/**
 * Fase 2: o **garimpo**. Mapa de comprido (30 × 56) que sobe do sul para o norte em degraus de
 * terreno (as cotas, ver `LEVEL_RULES`): a equipe entra por baixo, à direita, e no meio desce o
 * corrimento largo de barro, com a água barrenta. Mata nas bordas.
 *
 * - **Locação 1** (cota 1) e **locação 3** (cota 6) à esquerda; **locação 2** (cota 3) à direita.
 * - **Ilha**: de frente para a locação 2, um morro de mata com uma cava no meio (três degraus
 *   abaixo). Lá dentro, uma retroescavadeira sob a folhagem.
 * - **Grota**: de frente para a locação 3, uma descida entre as árvores até a outra máquina. A
 *   trilha segue mata abaixo, cruza o barro e chega à ilha.
 *
 * A missão é incendiar os três garimpos (`CAMPS`). As máquinas são extras que ela não anuncia.
 *
 * As marcas de esteira (`tracks`) todo mundo vê: levam às duas máquinas. Entrar na clareira rola
 * a percepção de sempre; reparando no monte de folhagem, toca-se nele, tira-se a camuflagem e a
 * máquina pode ser queimada (`Burnable.hiddenBy`). Um rendido também pode contar.
 *
 * O garimpo não tem casa nem hangar: estruturas só existem em terreno plano (ver `GameMap.levels`).
 */
import { HexCoord, hexKey, hexNeighbors } from './hex';
import type { GameMap, HexRect, Machine, parseLayout } from './maps';
import { MODELS } from './model-catalog';
import { surroundWorld } from './world';

const LAYOUT = [
  'TTTTTTTTTTT,,,,w,,,,,TTTTTTTTT',
  'TTTTTT.TTTT,,,,ww,,,,TTTTTTTTT',
  'TTTTT.TTT.T.,,,,ww,,,.TTTTTTTT',
  'TTTTTTTTTTTT,,,,www,,...T..TTT',
  'TTTTT~~~T.T.,,,,,w,w,TTTTTTTTT',
  'TTT~~~V~~~TT,,,,,ww,w~TT.TTTTT',
  'TT~~~~V~V~~.,,,,,ww,TT~~T.TTTT',
  'TT~~d~V~~d~~,,,,,w,,.TT~TTTTTT',
  '~~~~~~~~~~~,,,,,,w,,T~~~~~.TTT',
  'TT~~~~~~~~cc,,,,ww,T.~~~~~TTT.',
  'TT~~V~~~~~~,,,,ww,,.T~~~~~TTTT',
  'TTT.V~~~~T,,,,,w,,wT.T~~~TTTT.',
  'TTTTT.~TT.,,,,ww,w,..TT~TTTTTT',
  'TTTTT...TT,,,,w,w,,.TTT~TTTTT.',
  'TTT..T.TTT,,,www,,,T.T~TT.TTTT',
  'TTTTT.TTTT,,,w,w,,,TTT~T....TT',
  'TTTTTT.TTT,,www,,,,TT~~TTT.TTT',
  'TTTTTTTTTTT,ww,,,,,,T~TT.TTTTT',
  'TTTT.TTTTTT,,w,,,,,,~TTTTTTTTT',
  'TTT.TT.T.TT,,w,,,,,,~TTTT.TTTT',
  'TT.TTT.T.TTT,ww,,,,,,TT...TTTT',
  'TTT.T.TT.TT~,ww,,,,,,.TTTT.TT.',
  'TTTTTTTTT~~T,www,,,,,TT.TTTTTT',
  'TTT..TTT~TTT,w,ww,,,,TT~~~TTTT',
  'TTTTT..~~TTT,,w,w,,,,~~~d~~~TT',
  'TTTTT~~~~~T.,,w,ww,,,~~~~~V~~T',
  'TTT.T~~~~~T,,,w,,w,,,~~~~~V~~T',
  'TTTT.~~~~~T,,,w,,ww,cc~~~~~~~~',
  'TTTTTT~~~T~,,,w,,ww,~~~~~~~~~T',
  'TTT.T.TTTT,,,,w,,ww,~~~p~~V~~T',
  'TTTTTTTT.T,,,,w,,w,TTT~~~d~TTT',
  'TTTTTT.TTT,,,,w,ww,TTTT~~TTTTT',
  'TTTT.TTTTT,,,,w,w,,T.TT~~T..TT',
  'TTTTTTTTTT,,,,www,,TTTT~~..TTT',
  'TTTTTTTTTT,,,www,,,TTT~.~TTTTT',
  'TTTTTTTT.TT,,ww,,,,TTT~T~TTTTT',
  'TT.TTTTT.T.,,ww,,,,TTT~T~TTTTT',
  'TTTTTTTTTT.,,w,,,,,T.TT~~T.TTT',
  '.TT.T~~~TT.T,w,,,,,,TTT~~TTTTT',
  'TTT~~~~~~~TTwww,,,,,TTT~~.TTTT',
  'TT~~o~~~V~~Twww,,,,,,..T~TTTTT',
  'TT~~oo~~V~~~,w,w,,,,,TTT~.TTTT',
  '~~~~d~~~~~~~,ww,w,,,,T.T~TTTTT',
  'TT~~~V~~~~p~,,w,w,,,,TT~~TTTTT',
  'TT~~~V~d~~~,,,ww,w,,,.T~~TTTTT',
  'TTTT~~~~~TT,,,,w,,w,,T.~~T.TTT',
  'TTTTTT~TTTT,,,,ww,,w,.~T~T.TT.',
  'TTT.TT.TTT,,,,,,ww,w,T~T~TTTTT',
  'T.TTT.TTTT,,,,,,ww,,TT~T~T.TTT',
  'TTTTT.T.TT,,,,,,,w,,..T~~..TTT',
  'TTT..TTTTT,,,,,,,ww,T~~~~~TTTT',
  'TTT..TTTTT,,,,,,,wwTT~~~~~TTTT',
  'TTTTTTTTTT,,,,,,,w,T.~~~~~TTTT',
  'TTTTT..TT.T,,,,,wwwTT.~~~TT.TT',
  '.TTTTTTTTTT,,,,,ww,TTTTTTTTTTT',
  'TTTTTTTTTTT,,,,ww,,TTT.TT.TTTT',
];

/** Cota de cada hexágono, no mesmo desenho (`-`: o fundo da cava alagada, um degrau abaixo de 0). */
const LEVELS = [
  '666666666666666666666666666666',
  '666666666666666666666666666666',
  '666666666666666666666666666666',
  '666666666666666666666666666666',
  '666666666666666666666666666666',
  '666666666666666666666666666666',
  '666666666666666666666655666666',
  '666666666666666666666664666666',
  '666666666666666666666444446666',
  '666666666666666666666444446666',
  '666666666666666666666444446666',
  '666666666655555555566644466666',
  '666666666655555555566664666666',
  '555555555555555555566664666666',
  '555555555555555555566646666666',
  '555555555555555555566646666666',
  '555555555555555555544444444444',
  '555555555554444444444444444444',
  '555555555554444444444444444444',
  '555555555554444444444444444444',
  '555555555555444444444444444444',
  '555555555554444444444444444444',
  '555555555345444444444444444444',
  '555555553555444444444333333333',
  '555555522555333333333333333333',
  '555552222255333333333333333333',
  '555552222253333333333333333333',
  '555552222253333333333333333333',
  '555555222533333333333333333333',
  '555555555533333333333333333333',
  '555555555533333333333333333333',
  '555555555533333333333333333333',
  '555555555522222222233333333333',
  '222222222222222222222222222222',
  '222222222222222222222222222222',
  '222222222222222222222222222222',
  '222222222222222222222222222222',
  '111111111112222222222222222222',
  '111111111111111111111111111111',
  '111111111111111111111111111111',
  '1111-1111111111111111111111111',
  '1111--111111111111111111111111',
  '111111111111111111111111111111',
  '111111111111111111111111111111',
  '111111111111111111111111111111',
  '111111111111111111111111111111',
  '111111111110000000000000000000',
  '111111111100000000000000000000',
  '000000000000000000000000000000',
  '000000000000000000000000000000',
  '000000000000000000000000000000',
  '000000000000000000000000000000',
  '000000000000000000000000000000',
  '000000000000000000000000000000',
  '000000000000000000000000000000',
  '000000000000000000000000000000',
];

/** Rastros de esteira (`coluna,fileira` em ordem): da locação 3 à grota, dela à ilha, e da ilha ao barro. */
const TRACKS = [
  '20,5 21,5 22,6 23,6 23,7',
  '23,11 23,12 23,13 22,14 22,15 22,16 21,16 21,17 20,18 19,18 18,19 17,19 16,20 15,20 14,21 13,21 12,21',
  '12,21 11,21 10,22 9,22 8,23 8,24',
  '7,28 8,28 9,27 10,28 11,28 12,29 13,29',
];

const parseTrack = (line: string): HexCoord[] =>
  line.split(' ').map((p) => {
    const [col, row] = p.split(',').map(Number);
    return { col, row };
  });

/** Lê as linhas de cota (um dígito por hexágono; `-` vale −1). */
export function parseLevels(rows: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  rows.forEach((line, row) => [...line].forEach((ch, col) => out.set(hexKey({ col, row }), ch === '-' ? -1 : Number(ch) || 0)));
  return out;
}

/** O contrário de `parseLevels`. */
export const levelRows = (levels: ReadonlyMap<string, number>, cols: number, rows: number): string[] =>
  Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) => {
      const n = levels.get(hexKey({ col, row })) ?? 0;
      return n < 0 ? '-' : String(Math.min(9, n));
    }).join(''),
  );

const machine = (id: string, center: HexCoord, rot: number): Machine => ({ id, center, rot, hexes: [center, ...hexNeighbors(center)] });

const ILHA = machine('pc-ilha', { col: 7, row: 26 }, 20);
const GROTA = machine('pc-grota', { col: 23, row: 9 }, -15);

const CAMOUFLAGE = {
  name: 'retroescavadeira',
  furniture: 'monte de folhagem',
  title: 'Monte de folhagem',
  at: 'no monte de folhagem',
  clutter: 'Galhos cortados e palha de palmeira, ainda verdes.',
  seized: 'Máquina descoberta: já dá para queimar!',
  uncover: { hint: 'Toque nos galhos para tirar.', button: 'Tirar', item: 'a folhagem' },
};

/**
 * Os três garimpos: é o que a abertura circula e o que a missão manda incendiar. O fogo pega na
 * barraca principal (`tent`, uma coluna de `V` do esboço).
 */
const CAMPS: { id: string; label: string; rect: HexRect; tent: HexCoord[] }[] = [
  { id: 'garimpo-1', label: 'Garimpo 1', rect: { cols: [3, 9], rows: [39, 45] }, tent: [{ col: 5, row: 43 }, { col: 5, row: 44 }] },
  { id: 'garimpo-2', label: 'Garimpo 2', rect: { cols: [21, 27], rows: [24, 30] }, tent: [{ col: 26, row: 25 }, { col: 26, row: 26 }] },
  { id: 'garimpo-3', label: 'Garimpo 3', rect: { cols: [3, 9], rows: [5, 11] }, tent: [{ col: 6, row: 5 }, { col: 6, row: 6 }, { col: 6, row: 7 }] },
];

/** Monta a fase (o leitor de esboço vem de `maps.ts`, que importa este arquivo). */
export const garimpoMap = (parse: typeof parseLayout): GameMap => ({
  ...surroundWorld({ ...parse(LAYOUT), levels: parseLevels(LEVELS) }, 58),
  id: 'garimpo',
  name: 'Garimpo',
  subtitle: 'Barro morro abaixo',
  phase: 2,
  available: true,
  starts: [{ col: 23, row: 51 }, { col: 22, row: 52 }, { col: 24, row: 52 }],
  // o mapa é comprido: são uns 60 de movimento da entrada até a locação 3
  deadline: { turns: 12, text: 'chega reforço deles' },
  machines: [ILHA, GROTA],
  tracks: TRACKS.map(parseTrack),
  hidden: [
    {
      ...CAMOUFLAGE,
      id: ILHA.id,
      glimpse: 'Debaixo dos galhos, uma lataria amarela.',
      spot: ILHA.center,
      hexes: ILHA.hexes,
      room: { cols: [4, 10], rows: [23, 29] },
    },
    {
      ...CAMOUFLAGE,
      id: GROTA.id,
      glimpse: 'Entre as folhas aparece uma esteira suja de barro.',
      spot: GROTA.center,
      hexes: GROTA.hexes,
      room: { cols: [21, 26], rows: [6, 12] },
    },
  ],
  sites: CAMPS.map(({ label, rect }) => ({ label, rect })),
  burnables: [
    ...CAMPS.map((c) => ({ id: c.id, name: `o ${c.label.toLowerCase()}`, short: 'garimpo', hexes: c.tent })),
    { id: 'queima-ilha', name: 'a retroescavadeira da ilha', short: 'máquina', hexes: ILHA.hexes, hiddenBy: ILHA.id },
    { id: 'queima-grota', name: 'a retroescavadeira da grota', short: 'máquina', hexes: GROTA.hexes, hiddenBy: GROTA.id },
  ],
  // só os três garimpos são anunciados; as máquinas aparecem na lista depois de achadas
  objectives: [
    ...CAMPS.map((c) => ({ id: `incendiar-${c.id}`, text: `Incendiar o ${c.label.toLowerCase()}`, burn: c.id, primary: true, unlocksEnd: true })),
    { id: 'queimar-ilha', text: 'Extra: queimar a máquina da ilha', burn: 'queima-ilha', whenFound: ILHA.id },
    { id: 'queimar-grota', text: 'Extra: queimar a máquina da grota', burn: 'queima-grota', whenFound: GROTA.id },
  ],
  enemies: [
    // locação 1: a primeira que a equipe encontra
    {
      id: 'l1-bomba',
      name: 'Zé da bomba',
      model: MODELS.garimpeiro,
      npc: 'peao',
      patrol: [{ col: 9, row: 42 }],
      facing: { col: 13, row: 44 },
      vigia: 'cigarro',
    },
    {
      id: 'l1-pa',
      name: 'Garimpeiro da pá',
      model: MODELS.garimpeiroPa,
      npc: 'peao',
      patrol: [{ col: 7, row: 42 }, { col: 9, row: 39 }],
      agilidade: -1,
    },
    // locação 2: de frente para a ilha
    {
      id: 'l2-operador',
      name: 'Operador',
      model: MODELS.garimpeiro,
      npc: 'operador',
      patrol: [{ col: 23, row: 26 }],
      facing: { col: 19, row: 27 },
      vigia: 'celular',
      agilidade: 1,
    },
    {
      id: 'l2-calha',
      name: 'Garimpeiro da calha',
      model: MODELS.garimpeiroPa,
      npc: 'peao',
      patrol: [{ col: 22, row: 29 }, { col: 22, row: 25 }],
    },
    // locação 3: o alto do garimpo, com o chefe
    {
      id: 'chefe',
      name: 'Chefe do garimpo',
      model: MODELS.garimpeiro,
      npc: 'chefe',
      patrol: [{ col: 8, row: 9 }],
      facing: { col: 13, row: 11 },
      vigia: 'celular',
      agilidade: 1,
    },
    {
      id: 'l3-ronda',
      name: 'Vigia do alto',
      model: MODELS.garimpeiro,
      npc: 'seguranca',
      patrol: [{ col: 10, row: 8 }, { col: 8, row: 11 }],
      agilidade: 2,
    },
    {
      id: 'l3-pa',
      name: 'Garimpeiro do alto',
      model: MODELS.garimpeiroPa,
      npc: 'peao',
      patrol: [{ col: 6, row: 10 }],
      wander: { cols: [2, 9], rows: [6, 12] },
    },
  ],
});
