import type { Burnable } from './burn';
import { ModelDef, MODELS } from './model-catalog';
import type { DoorSpec } from './door';
import type { KeyPanel } from './plane';
import { EnemySpawn } from './enemies';
import type { Objective } from './mission';
import type { HiddenItem } from './search';
import { HexArea, HexCoord, circleArea, hexDistance, hexKey, rectArea, withLevels } from './hex';
import { garimpoMap } from './garimpo-map';
import { Terrain, openWorld } from './world';
import { inStructure, wallAxis } from './structure';
import { FASES } from './fases';
import { toGameMap } from './map-doc/convert';
import { parseDoc } from './map-doc/map-doc';

/** Carga e móveis que servem de cobertura (o desenho de cada um fica em `scenery.ts`). */
export type CoverKind =
  | 'crates'
  | 'lowCrate'
  | 'boxes'
  | 'sacks'
  | 'cages'
  | 'table'
  | 'shelf'
  | 'supplies'
  | 'keys'
  | 'bed'
  | 'nightstand'
  | 'shelves'
  | 'tv'
  | 'tent' | 'drums' | 'sluice' | 'pump';

/** Tipo de chão de um hexágono (só muda a aparência; quem bloqueia são paredes e árvores). */
export type Ground = 'grass' | 'runway' | 'apron' | 'floor' | 'dirt' | 'mud' | 'stream' | 'pond';

/** Retângulo de hexágonos (colunas e fileiras, inclusive): a planta de uma estrutura. */
export interface HexRect {
  cols: [number, number];
  rows: [number, number];
}

/** Aparência de uma estrutura: as regras (telhado, portas, interior) são as mesmas para todas. */
export type StructureKind = 'hangar' | 'house';

/**
 * Estrutura coberta sobre um retângulo de hexágonos (colunas e fileiras, inclusive).
 * `hangar`: paredes de chapa reta e telhado em arco. `house`: paredes de tábua e telhado de
 * duas águas; paredes de dentro (divisórias) são colunas inteiras de `#` dentro do retângulo.
 * O piso dos hexágonos de parede da casa fica dividido pela parede (ver `wallFloorShape`).
 */
export interface Structure {
  kind: StructureKind;
  rect: HexRect;
  /**
   * Janelas da casa (só aparência: a parede continua bloqueando passagem e visão). Cada uma
   * fica no meio do caminho entre os centros de dois hexágonos de parede da mesma parede
   * (vizinhos, no fundo e na frente, para cair na linha da parede). O terceiro valor, se houver,
   * é a largura em metros (sem ele, 80 cm).
   */
  windows?: [HexCoord, HexCoord, number?][];
  /**
   * Cômodos cheios de névoa (só aparência): a névoa tapa o que há dentro até alguém abrir a
   * porta `door` (ou um agente já estar lá dentro) e então se desfaz de vez.
   */
  fog?: { room: HexRect; door: HexCoord }[];
}

/**
 * Objeto de arquivo 3D no mapa: um GLB qualquer de `public/assets`, em metros (a unidade do
 * glTF), em pé no meio do hexágono. Bloqueia como a carga: `high` passagem e visão, `low` só
 * passagem (e esconde quem está colado); sem `blocks`, é só decoração.
 */
export interface MapModel extends HexCoord {
  /** Caminho a partir da raiz do site (`assets/props/tambor.glb`). */
  url: string;
  /** Giro em graus. */
  rot?: number;
  /** Escala (1 = o tamanho do arquivo). */
  scale?: number;
  blocks?: 'high' | 'low';
}

/**
 * Máquina pesada (retroescavadeira) sob uma camuflagem de folhagem: ocupa o hexágono `center` e
 * os seis em volta, bloqueando passagem e visão. `id` é o do item em `hidden` que tira a folhagem.
 */
export interface Machine {
  id: string;
  center: HexCoord;
  /** Giro em graus. */
  rot: number;
  hexes: HexCoord[];
}

export interface GameMap {
  id: string;
  name: string;
  subtitle: string;
  cols: number;
  rows: number;
  /** Disponível para jogar agora. */
  available: boolean;
  /**
   * Número da fase no menu inicial ("Fase 1: Hangar"). Sem ele, o mapa não aparece no menu
   * (o campo de teste continua jogável pelo endereço `#/jogo/teste-12x12`).
   */
  phase?: number;
  /** Posições iniciais, uma por personagem (na ordem de `CHARACTERS`). */
  starts: { col: number; row: number }[];
  /** Hexágonos com parede: bloqueiam passagem e visão. */
  walls: { col: number; row: number }[];
  /** Hexágonos de porta (`D` no esboço): passagens nas paredes das estruturas. */
  doors?: HexCoord[];
  /**
   * Como começa cada porta comum (`D` sozinho; chave de `hexKey`). Sem entrada aqui, a porta
   * começa encostada. Fileiras de `D` são portões e ficam sempre abertas (ver `door.ts`).
   */
  doorStates?: Readonly<Record<string, DoorSpec>>;
  /** Hexágonos com árvores: bloqueiam passagem e visão, como as paredes. */
  trees?: HexCoord[];
  /** Chão de cada hexágono (chave de `hexKey`); sem isso, o tabuleiro azul de teste. */
  ground?: ReadonlyMap<string, Ground>;
  /**
   * Relevo: a cota de cada hexágono, em degraus (chave de `hexKey`; sem entrada, 0). Um degrau
   * é uma subida que gasta movimento; dois ou mais, um barranco que ninguém passa (ver
   * `LEVEL_RULES`). Estruturas, paredes e portas só ficam em terreno de cota 0.
   */
  levels?: ReadonlyMap<string, number>;
  /**
   * Carga empilhada que serve de cobertura (ver `COVER_HEIGHT`): a alta bloqueia passagem e
   * visão, como parede; a baixa só bloqueia passagem e esconde quem está colado nela.
   */
  cover?: (HexCoord & { kind: CoverKind; rot?: number })[];
  /** Hexágonos com decoração solta (galões, botijão): não bloqueiam nada. */
  props?: (HexCoord & { rot?: number })[];
  /** Hexágonos ocupados pelo avião estacionado: bloqueiam passagem e visão. */
  plane?: HexCoord[];
  /** Objetos de arquivo 3D (GLB de `public/assets`), postos pelo Estúdio (ver `MapModel`). */
  models?: MapModel[];
  /**
   * Estruturas cobertas (hangar, casa…). Toda estrutura com telhado segue as mesmas regras
   * (ver `structureView`): o telhado some com um agente dentro ou perto de uma das portas
   * **abertas** (`D` dentro do retângulo dela; porta fechada não revela nada), e o que se passa
   * lá dentro fica escondido enquanto o telhado estiver no lugar.
   */
  structures?: Structure[];
  /** Coisas escondidas: a percepção ao entrar no cômodo destaca o móvel; tocar nele aproxima a câmera e a peça se pega com um toque. */
  hidden?: HiddenItem[];
  /**
   * Quadro de chaves com a chave do avião (hexágono `K` do esboço, colado na parede). Só fica
   * tocável depois que alguém repara nele (percepção no fundo do hangar) ou o piloto conta; tocar
   * aproxima a câmera, com a chave destacada. Sem a chave o avião fica trancado (ver `plane.ts`).
   */
  keyPanel?: KeyPanel;
  /** Lugares ao ar livre que a abertura da missão circula, como faz com as estruturas (ver `introTargets`). */
  sites?: { label: string; rect: HexRect }[];
  /** Máquinas camufladas (ver `Machine`). */
  machines?: Machine[];
  /** Rastros de esteira no chão: cada um, os hexágonos por onde a máquina passou, em ordem. */
  tracks?: HexCoord[][];
  /** O que a equipe pode queimar (o avião, os suprimentos do garimpo). */
  burnables?: Burnable[];
  /** Prazo mostrado na ficha: passou dele, a operação está atrasada (sem isto, 5 turnos). */
  deadline?: { turns: number; text: string };
  /** Objetivos da missão (aparecem numa ficha na tela). */
  objectives?: Objective[];
  /** Inimigos e suas rotas de patrulha. */
  enemies: EnemySpawn[];
  /**
   * Área da missão: um círculo de `radius` passos em volta de `center`. Só se joga dentro
   * dele; sem isso, o retângulo `cols` × `rows` inteiro é jogável.
   */
  mission?: { center: HexCoord; radius: number };
  /** Mundo de cenário em volta, até `radius` passos do centro (ver `worldCenter`). */
  world?: { radius: number; terrain: (h: HexCoord) => Terrain };
}

export interface Character {
  id: string;
  name: string;
  /** Letra exibida no retrato da interface. */
  initial: string;
  /** Cor do corpo da peça no tabuleiro e do retrato (hex RGB). */
  color: number;
  /** Modelo 3D do personagem; sem ele, o tabuleiro mostra a peça simples. */
  model?: ModelDef;
}

/** Os agentes jogáveis (operadores do GEF), na ordem dos turnos. */
export const CHARACTERS: Character[] = [
  { id: 'helena', name: 'Helena', initial: 'H', color: 0xf2b630, model: MODELS.helena },
  { id: 'davi', name: 'Davi', initial: 'D', color: 0xd2453a, model: MODELS.davi },
  { id: 'iara', name: 'Iara', initial: 'I', color: 0x1f9aa8, model: MODELS.iara },
];

/**
 * Monta as partes "desenháveis" de um mapa a partir de um esboço em texto: uma string
 * por linha, um caractere por coluna (lembrando que as colunas ímpares ficam meio
 * hexágono mais abaixo).
 *
 * `.` grama · `T` árvores · `#` parede · `_` piso interno · `D` porta (piso, passa)
 * `=` pista de asfalto · `:` pátio · `~` terra batida · `A` avião estacionado (piso, não passa)
 *
 * Carga no piso (cobertura, ver `COVER_HEIGHT`): `B` caixotes de madeira e `M` caixas de
 * papelão (altas) · `S` sacos no palete e `G` gaiolas vazias (baixas) · `b` caixote de meia
 * altura (baixo) · `f` galões e botijão (só decoração, passa).
 *
 * Móveis: `m` mesa (baixa, como os sacos; uma coluna de `m` seguidos vira uma mesa comprida) ·
 * `P` armário encostado na parede do fundo (alto) · `E` prateleiras abertas encostadas na parede
 * do fundo (altas) · `L` cama de solteiro com a cabeceira na parede da frente (baixa) · `n`
 * mesinha de cabeceira com abajur (baixa) · `t` rack da TV encostado na divisória a leste (baixo)
 *
 * `R` suprimentos do garimpo (pilha alta de caixas, galões e mangueiras: dá para queimar)
 *
 * `K` quadro de chaves (alto, encostado na parede do fundo; ver `keyPanel`)
 *
 * Garimpo: `,` barro · `w` água barrenta (passa) · `o` cava alagada (o relevo é que impede de
 * entrar, ver `levels`) · `V` barraca de lona (alta; uma coluna de `V` vira uma barraca comprida) ·
 * `d` tambores · `c` calha de lavagem · `p` motobomba (baixos)
 */
export function parseLayout(
  layout: readonly string[],
): Pick<GameMap, 'cols' | 'rows' | 'walls' | 'doors' | 'trees' | 'ground' | 'plane' | 'cover' | 'props'> {
  const cols = layout[0].length;
  const walls: HexCoord[] = [];
  const doors: HexCoord[] = [];
  const trees: HexCoord[] = [];
  const plane: HexCoord[] = [];
  const cover: (HexCoord & { kind: CoverKind })[] = [];
  const props: HexCoord[] = [];
  const ground = new Map<string, Ground>();
  const kinds: Record<string, Ground> = {
    '.': 'grass', T: 'grass', '#': 'floor', _: 'floor', D: 'floor', A: 'floor', '=': 'runway', ':': 'apron', '~': 'dirt',
    B: 'floor', b: 'floor', M: 'floor', S: 'floor', G: 'floor', f: 'floor', m: 'floor', P: 'floor', R: 'floor', K: 'floor',
    L: 'floor', n: 'floor', E: 'floor', t: 'floor',
    ',': 'mud', w: 'stream', o: 'pond', V: 'dirt', d: 'dirt', p: 'dirt', c: 'mud',
  };
  const coverKinds: Record<string, CoverKind> = {
    B: 'crates', b: 'lowCrate', M: 'boxes', S: 'sacks', G: 'cages', m: 'table', P: 'shelf', R: 'supplies', K: 'keys',
    L: 'bed', n: 'nightstand', E: 'shelves', t: 'tv', V: 'tent', d: 'drums', c: 'sluice', p: 'pump',
  };
  layout.forEach((line, row) => {
    if (line.length !== cols) throw new Error(`Linha ${row} do mapa tem ${line.length} colunas (esperado: ${cols})`);
    [...line].forEach((ch, col) => {
      const kind = kinds[ch];
      if (!kind) throw new Error(`Caractere "${ch}" desconhecido no mapa (${col},${row})`);
      const h = { col, row };
      ground.set(hexKey(h), kind);
      if (ch === '#') walls.push(h);
      if (ch === 'D') doors.push(h);
      if (ch === 'T') trees.push(h);
      if (ch === 'A') plane.push(h);
      if (ch === 'f') props.push(h);
      if (coverKinds[ch]) cover.push({ ...h, kind: coverKinds[ch] });
    });
  });
  return { cols, rows: layout.length, walls, doors, trees, ground, plane, cover, props };
}

/**
 * Altura de cada tipo de carga. **Alta**: ninguém passa e ninguém enxerga através (como
 * parede). **Baixa**: ninguém passa, mas o inimigo enxerga por cima — só não vê o agente
 * que está colado nela, do lado de lá (ver `visionHexes`).
 */
export const COVER_HEIGHT: Record<CoverKind, 'high' | 'low'> = {
  crates: 'high',
  lowCrate: 'low',
  boxes: 'high',
  sacks: 'low',
  cages: 'low',
  table: 'low',
  shelf: 'high',
  supplies: 'high',
  keys: 'high',
  bed: 'low',
  nightstand: 'low',
  shelves: 'high',
  tv: 'low',
  tent: 'high',
  drums: 'low',
  sluice: 'low',
  pump: 'low',
};

const coverOf = (map: GameMap, height: 'high' | 'low'): HexCoord[] => [
  ...(map.cover ?? []).filter((c) => COVER_HEIGHT[c.kind] === height),
  ...(map.models ?? []).filter((m) => m.blocks === height),
];

const areas = new WeakMap<GameMap, HexArea>();

/** As cotas do mapa; fora do desenho (cenário), a do hexágono da borda mais perto. */
const edgeLevels = (map: GameMap): Pick<ReadonlyMap<string, number>, 'get'> => {
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
  return {
    get: (key) => {
      const own = map.levels!.get(key);
      if (own !== undefined) return own;
      const [col, row] = key.split(',').map(Number);
      return map.levels!.get(hexKey({ col: clamp(col, map.cols - 1), row: clamp(row, map.rows - 1) }));
    },
  };
};

/** Região jogável do mapa: o círculo da missão ou, sem missão, o retângulo inteiro. */
export function playArea(map: GameMap): HexArea {
  let area = areas.get(map);
  if (!area) {
    area = map.mission ? circleArea(map.mission.center, map.mission.radius) : rectArea(map.cols, map.rows);
    if (map.levels) area = withLevels(area, edgeLevels(map));
    areas.set(map, area);
  }
  return area;
}

/** Hexágonos em que ninguém entra e através dos quais ninguém enxerga: paredes, árvores, o avião, as máquinas e a carga alta. */
export const blockedHexes = (map: GameMap): Set<string> =>
  new Set([...map.walls, ...(map.trees ?? []), ...(map.plane ?? []), ...(map.machines ?? []).flatMap((x) => x.hexes), ...coverOf(map, 'high')].map(hexKey));

/** Carga baixa: ninguém entra, mas não bloqueia a visão (só esconde quem está colado nela). */
export const lowCoverHexes = (map: GameMap): Set<string> => new Set(coverOf(map, 'low').map(hexKey));

/**
 * Aeroporto clandestino: o hangar fica ao norte, com um portão largo (12 hexágonos) e duas
 * portas nos fundos. A pista é um rastro de terra de 6 hexágonos de largura que sai do meio
 * do portão e corta a mata de sul a norte, até a borda do mapa. O avião é grande (escala
 * dobrada, cabe num retângulo de 8 colunas × 6 fileiras) e só bloqueia os hexágonos que ficam
 * debaixo dele de fato (fuselagem, asa e empenagem); os cantos do retângulo são piso livre,
 * colados no avião. Há um só, no lado oeste. A carga
 * empilhada (cobertura) faz duas fileiras com vãos a oeste, um "L" a leste e um canto de gaiolas
 * junto ao portão; os vãos são passagens e janelas de visão. O resto é
 * mata fechada, cortada por trilhas e clareiras: a equipe parte de uma clareira no canto sudoeste.
 *
 * A leste da pista, numa clareira, fica a **casa** dos garimpeiros (colunas 29–41, fileiras
 * 26–32): dois cômodos de 5 × 5 separados por uma divisória com porta. Entra-se pela porta
 * do oeste, que dá para a pista. No cômodo 1 (a sala) o caseiro Jô come de costas para a
 * entrada, na mesa comprida (`m`, no meio da sala), olhando para a TV (`t`, num rack encostado
 * na divisória, com um aviãozinho de brinquedo e um quadro de avião); há uma janela larga na
 * parede da frente. O cômodo 2 é o quarto, tomado pela névoa até alguém abrir a porta da
 * divisória: o armário do caseiro (`P`), na parede do fundo, entre duas prateleiras (`E`),
 * esconde uma arma; a cama (`L`) e a mesinha com o abajur (`n`) ficam na parede da frente, e
 * a janela larga, na parede do leste.
 *
 * O avião fica **trancado**; a chave está no quadro de chaves (`K`), na parede do fundo.
 *
 * O caminho para os fundos do hangar é cheio de cobertura **baixa** (sacos, gaiolas): na fuga o
 * garimpeiro dá a volta nelas. Junto da parede do fundo, entre a porta dos fundos e o quadro de
 * chaves, sobrou só um par de gaiolas (o corredor fica livre).
 *
 * A missão principal é queimar o **avião** e a pilha de **suprimentos do garimpo** (`R`), no
 * fundo do hangar, à direita de quem entra pelo portão.
 */
const AEROPORTO_LAYOUT = parseLayout([
  'TTTTTTTTTTTTT..TTTTTTTTTTTTTTT..TTTTTTTTTTTT',
  'TTTTTTTTTT.TTT.TTTTTTT..TTTTT...T.TTTTTTTTTT',
  'TTTTTTTTT........................G..TTTTTTTT',
  'TTTTTTTTT.T......................T..TTTTTTTT',
  'TTTTTTTTT..###D##############D###T..TTTTTTTT',
  'TTTTTTTTT..#________K___________#T...T.TTTTT',
  'TTTTTT.....#____________________#T......TTTT',
  'TTTT....T..#____GG______________#T.......TTT',
  'TTTTT...T..#_S_________RRR_____f#T..T...TTTT',
  'TTTTT..TT..#B_B___AAA_________B_#T...T..TTTT',
  'TTTTTT.....#_______AA_________M_#T..TT..T...',
  'TT....TTT..#_____A_AAA_A______Sf#T.TT.......',
  'TTT.T.TT...#____AAAAAAAA______S_#T...G.....T',
  'TTTT......T#_SSSA_AAA_A_fMBSS___#T...T...TTT',
  'TTTTT..T..T#__B____AA___________#T..TT.B..TT',
  'TTTTTTTT...#____________________#T.....BB.TT',
  'TTTTTTTT..T#__________________GG#T........TT',
  'TTTTTTTT...#f_________________GG#T..TT....TT',
  'TTTTT..TT..##T##DDDDDDDDDDDD#####...TT...TTT',
  'TTTT....T....TT....~~~~~~..........BTT..TTTT',
  'TTT..S.............~~~~~~..........BB...T..T',
  '.....S.............~~~~~~..................T',
  '.....STT..TTTT..TT.~~~~~~..T..TTT.TT..TTTT.T',
  'TT...TTT...TTTT.T..~~~~~~.TT.TTTT..TTT.TTTTT',
  'TT.T..TT..TTTTT..T.~~~~~~.TT..T...T.T...T.TT',
  'TT.....T..TTTTT....~~~~~~...................',
  'TTTTTTTT..TTTTTTT..~~~~~~....#############..',
  'TTTTTTTT..TT..T....~~~~~~.TT.#_____#E_P_E#..',
  'TTTT.............T.~~~~~~.T..#__m_t#_____#..',
  'TTTTT.T........TTT.~~~~~~....D__m__D_____#..',
  'TT........T..TTTTT.~~~~~~....#__m__#_____#..',
  'T........TTT...TT..~~~~~~.TTB#_____#__Ln_#..',
  '..........TTT....T.~~~~~~.TTB#############..',
  '.........TTTT...TT.~~~~~~.T.................',
  '.........TTT..T.TT.~~~~~~..T...T............',
  '........TTT...TTT..~~~~~~.TTTTTT..TT.T.T.T.T',
  'T.......TTTT.T.T.T.~~~~~~.TTTTT...TTTTTTTTTT',
  'TT.....TTTTTT..TTT.~~~~~~.TTTTT..TTTTTTTTTTT',
]);

/**
 * Mundo semiaberto: a missão é um círculo de 26 passos centrado no meio do desenho (pega o
 * hangar, a pista e a clareira da equipe; só as pontas dos cantos do desenho ficam de fora, como cenário).
 * Em volta, 100 passos de mata para a câmera passear — a pista e as trilhas continuam por ela.
 */
const AEROPORTO = openWorld(AEROPORTO_LAYOUT, { center: { col: 22, row: 19 }, radius: 26 }, 100);

/** Mapas escritos em TypeScript. `MAPS` junta a eles os oficiais em JSON (`game/fases/`). */
const CODE_MAPS: GameMap[] = [
  {
    id: 'teste-12x12',
    name: 'Campo de teste',
    subtitle: 'Mapa 12×12 · teste de movimentação',
    cols: 12,
    rows: 12,
    available: true,
    starts: [{ col: 5, row: 6 }, { col: 4, row: 7 }, { col: 6, row: 7 }],
    walls: [
      // muro ao norte, entre o piloto e os agentes
      { col: 4, row: 3 }, { col: 5, row: 4 }, { col: 6, row: 3 }, { col: 7, row: 4 },
      // pedras a oeste
      { col: 2, row: 6 }, { col: 2, row: 7 },
      // barreira a leste
      { col: 8, row: 6 }, { col: 8, row: 7 }, { col: 9, row: 8 },
      // tronco ao sul
      { col: 4, row: 9 }, { col: 5, row: 10 },
    ],
    enemies: [
      { id: 'piloto', name: 'Piloto', model: MODELS.piloto, npc: 'piloto', patrol: [{ col: 2, row: 2 }, { col: 9, row: 2 }] },
      {
        id: 'garimpeiro',
        name: 'Garimpeiro',
        model: MODELS.garimpeiro,
        npc: 'garimpeiro',
        patrol: [{ col: 10, row: 4 }, { col: 10, row: 9 }],
      },
      {
        id: 'garimpeiro-pa',
        name: 'Garimpeiro da pá',
        model: MODELS.garimpeiroPa,
        npc: 'garimpeiro',
        patrol: [{ col: 8, row: 10 }, { col: 2, row: 10 }, { col: 1, row: 8 }],
      },
    ],
  },
  {
    id: 'aeroporto',
    // o aeroporto inteiro é a fase do hangar
    name: 'Hangar',
    phase: 1,
    subtitle: 'Aeroporto · pista de terra, hangar e mata',
    ...AEROPORTO,
    // a casa: a entrada está só encostada; a divisória, trancada. No hangar, a porta dos
    // fundos do oeste está trancada (fechadura mais fácil) e a do leste, bloqueada
    doorStates: {
      '29,29': { state: 'encostada' },
      '35,29': { state: 'trancada', lock: 12 },
      '14,4': { state: 'trancada', lock: 10 },
      '29,4': { state: 'bloqueada' },
    },
    structures: [
      { kind: 'hangar', rect: { cols: [11, 32], rows: [4, 18] } },
      {
        kind: 'house',
        rect: { cols: [29, 41], rows: [26, 32] },
        // janelas largas, de uns dois hexágonos (três vãos de 80 cm)
        windows: [
          // quarto: no fundo (parede do leste), no meio dela
          [{ col: 41, row: 28 }, { col: 41, row: 30 }, 2.4],
          // sala: na parede da frente (sul)
          [{ col: 31, row: 32 }, { col: 32, row: 32 }, 2.4],
        ],
        // o quarto fica tomado pela névoa até alguém abrir a porta da divisória
        fog: [{ room: { cols: [36, 40], rows: [27, 31] }, door: { col: 35, row: 29 } }],
      },
    ],
    // o quadro de chaves, no fundo do hangar (parede norte), com a chave do avião
    // (percepção: quem anda pelo fundo do hangar, até a frente do avião, repara nele)
    keyPanel: { spot: { col: 20, row: 5 }, room: { cols: [12, 31], rows: [5, 8] } },
    hidden: [
      {
        id: 'arma',
        name: 'arma',
        furniture: 'armário',
        title: 'Armário do caseiro',
        at: 'no armário',
        clutter: 'Potes, latas, roupa dobrada e uma capa de chuva.',
        glimpse: 'Uma coronha de madeira, ao lado da capa de chuva.',
        spot: { col: 38, row: 27 },
        seized: 'Arma apreendida!',
        room: { cols: [36, 40], rows: [27, 31] },
      },
    ],
    burnables: [
      // trancado: o menu de inspecionar (olhar dentro / queimar) em vez do botão de queimar
      { id: 'aviao', name: 'o avião', short: 'avião', hexes: AEROPORTO.plane ?? [], inspect: true },
      {
        id: 'suprimentos',
        name: 'os suprimentos do garimpo',
        short: 'suprimentos',
        hexes: (AEROPORTO.cover ?? []).filter((c) => c.kind === 'supplies').map(({ col, row }) => ({ col, row })),
      },
    ],
    objectives: [
      { id: 'queimar-aviao', text: 'Queimar o avião', burn: 'aviao', primary: true, unlocksEnd: true },
      { id: 'queimar-suprimentos', text: 'Queimar os suprimentos do garimpo', burn: 'suprimentos', primary: true },
      { id: 'render-jo', text: 'Render o Caseiro Jô', surrender: 'jo' },
      // a casa vem primeiro; perceber a arma no armário (percepção) abre o passo seguinte
      { id: 'investigar-casa', text: 'Investigar a casa', notice: 'arma' },
      { id: 'apreender-arma', text: 'Apreender a arma escondida', find: 'arma', after: 'investigar-casa' },
    ],
    available: true,
    starts: [{ col: 4, row: 34 }, { col: 3, row: 35 }, { col: 5, row: 35 }],
    enemies: [
      // vigia da entrada: fumando à direita do portão do hangar, olhando para a esquerda (a
      // frente do portão)
      {
        id: 'garimpeiro',
        name: 'Garimpeiro',
        model: MODELS.garimpeiro,
        npc: 'garimpeiro',
        patrol: [{ col: 27, row: 19 }],
        facing: { col: 24, row: 19 },
        vigia: 'cigarro',
      },
      // dentro do hangar, vagueando: um na metade de oeste, outro na de leste
      {
        id: 'piloto',
        name: 'Piloto',
        model: MODELS.piloto,
        npc: 'piloto',
        patrol: [{ col: 14, row: 6 }],
        wander: { cols: [12, 21], rows: [5, 17] },
        // acostumado a sair correndo pela pista
        agilidade: 2,
      },
      {
        id: 'garimpeiro-pa',
        name: 'Garimpeiro da pá',
        model: MODELS.garimpeiroPa,
        npc: 'garimpeiro',
        patrol: [{ col: 28, row: 15 }],
        wander: { cols: [22, 31], rows: [5, 17] },
        // corre carregando a pá
        agilidade: -1,
      },
      // vigia da frente: parado na pista, diante do hangar, mexendo no celular (de cabeça
      // baixa enxerga pouco; na vez dele, levanta o rosto)
      {
        id: 'vigia-pista',
        name: 'Vigia da pista',
        model: MODELS.garimpeiro,
        // segurança: rende-se, mas é calado (sem diálogo: ação bloqueada e aura apagada)
        npc: 'seguranca',
        patrol: [{ col: 21, row: 21 }],
        facing: { col: 21, row: 25 },
        vigia: 'celular',
        // jovem, de olho na pista, pronto para correr
        agilidade: 2,
      },
      // na casa: parado, comendo na mesa, de costas para a porta
      {
        id: 'jo',
        name: 'Caseiro Jô',
        model: MODELS.garimpeiro,
        // mora na casa e cuida dela
        npc: 'caseiro',
        patrol: [{ col: 31, row: 29 }],
        facing: { col: 33, row: 29 },
        // mais velho, pego no meio da refeição
        agilidade: -2,
      },
    ],
  },
  garimpoMap(parseLayout),
  {
    id: 'zona-de-dragagem',
    name: 'Zona de dragagem',
    subtitle: 'Em breve',
    phase: 3,
    cols: 27,
    rows: 11,
    available: false,
    starts: [{ col: 2, row: 6 }, { col: 1, row: 5 }, { col: 1, row: 7 }],
    walls: [],
    enemies: [],
  },
];

/**
 * Junta os mapas do código com os oficiais em JSON (`game/fases/*.json`, exportados pelo
 * Estúdio). Uma fase em JSON com o mesmo número de uma fase "Em breve" do código toma o lugar
 * dela; um JSON com o id de um mapa do código também o substitui. Mapa em JSON com defeito
 * derruba a abertura (o spec das fases pega antes).
 */
export function mergeMaps(code: readonly GameMap[], json: readonly GameMap[]): GameMap[] {
  const replaced = (m: GameMap) =>
    json.some((j) => j.id === m.id || (!m.available && m.phase !== undefined && j.phase === m.phase));
  return [...code.filter((m) => !replaced(m)), ...json];
}

/** Os mapas oficiais em JSON, já como `GameMap`. */
export const JSON_MAPS: GameMap[] = FASES.map(({ id, doc }) => toGameMap({ ...parseDoc(doc), id }));

export const MAPS: GameMap[] = mergeMaps(CODE_MAPS, JSON_MAPS);

/** As fases do menu inicial, em ordem (as bloqueadas aparecem, mas não abrem). */
export const PHASES: GameMap[] = MAPS.filter((m) => m.phase).sort((a, b) => a.phase! - b.phase!);

/** Título da fase no menu e no lobby ("Fase 1: Hangar"); mapas fora do menu usam só o nome. */
export const phaseTitle = (map: GameMap): string => (map.phase ? `Fase ${map.phase}: ${map.name}` : map.name);

// as regras do telhado e do interior ficam num módulo sem three.js (o motor também usa)
export { DOOR_REVEAL, STRUCTURE_SIGHT, inStructure, stepsToStructure, structureView, wallAxis } from './structure';

/** Retângulo da primeira estrutura de um tipo no mapa. */
export const structureRect = (map: GameMap, kind: StructureKind): HexRect | undefined =>
  map.structures?.find((s) => s.kind === kind)?.rect;

/** Portas do mapa que ficam na planta da estrutura. */
export const doorsOf = (map: GameMap, rect: HexRect): HexCoord[] =>
  (map.doors ?? []).filter((d) => inStructure(d, rect));

/**
 * Trecho reto da parede que contém a porta: ela e os hexágonos de parede (ou porta) seguidos na
 * mesma linha, dentro da planta da estrutura, até a esquina. As paredes de fundo e de frente
 * correm numa fileira; as laterais e as divisórias, numa coluna (como em `DoorViews`). A
 * divisória para antes das paredes de fora (senão quem passa atrás da casa também contaria).
 */
export function doorWall(map: GameMap, door: HexCoord): HexCoord[] {
  const run = [door];
  const rect = map.structures?.find((st) => inStructure(door, st.rect))?.rect;
  if (!rect) return run;
  const solid = new Set([...map.walls, ...(map.doors ?? [])].map(hexKey));
  const { col, row } = door;
  const horizontal = wallAxis(door, rect, solid) === 'row';
  const outer = row === rect.rows[0] || row === rect.rows[1] || col === rect.cols[0] || col === rect.cols[1];
  for (const dir of [-1, 1]) {
    for (let i = 1; ; i++) {
      const h = horizontal ? { col: col + dir * i, row } : { col, row: row + dir * i };
      if (!inStructure(h, rect) || !solid.has(hexKey(h))) break;
      const edge = horizontal ? h.col === rect.cols[0] || h.col === rect.cols[1] : h.row === rect.rows[0] || h.row === rect.rows[1];
      if (!outer && edge) break;
      run.push(h);
    }
  }
  return run;
}

/**
 * Mapas montados fora do código (os do Estúdio, ver `map-doc/`): entram aqui na abertura do app
 * e quando o construtor salva, e `findMap` os acha como acha os de `MAPS`. Só valem no solo
 * (o servidor do cooperativo não os conhece).
 */
const extraMaps = new Map<string, GameMap>();

/** Põe (ou troca) um mapa montado fora do código. */
export function registerMap(map: GameMap): void {
  extraMaps.set(map.id, map);
}

/** Tira um mapa montado fora do código. */
export function unregisterMap(id: string): void {
  extraMaps.delete(id);
}

export const findMap = (id: string | null | undefined): GameMap | undefined =>
  MAPS.find((m) => m.id === id && m.available) ?? (id ? extraMaps.get(id) : undefined);

/** Regras de movimento: no início de cada turno o personagem rola 2d4 e anda a soma. */
export const MOVE_DICE = { count: 2, sides: 4 } as const;
