/**
 * Casos de teste: situações prontas para testar uma parte do jogo sem jogar até ela. Ficam no
 * menu de pausa (Debug › Casos de teste). Cada caso diz o mapa, onde cada um está e o que começa
 * na hora: uma perseguição já em curso, ou o turno inimigo com dois fugindo (a escolha de alvo).
 */
import { EnemyStatus, facingBetween } from './enemies';
import type { HexCoord } from './hex';
import { World, applyAction, chaseAgentsOf, runningChase, validateAction } from './engine';
import { GameState, activeAgent, enemyWalls, findEnemy } from './engine/state';
import { arrestQueue } from './chase';
import { KEY_PANEL_ID } from './plane';

export interface TestCase {
  id: string;
  /** Nome no menu. */
  name: string;
  /** Uma linha explicando a situação. */
  hint: string;
  /** Mapa onde o caso roda (`GameMap.id`). */
  mapId: string;
  /** Agente da vez (`Character.id`). */
  active: string;
  /** Onde ficam os agentes; quem não aparece fica na largada do mapa. */
  agents?: Readonly<Record<string, HexCoord>>;
  /** Inimigos mexidos: posição e situação. Quem não aparece começa como no mapa. */
  enemies?: Readonly<Record<string, { hex: HexCoord; status?: EnemyStatus }>>;
  /**
   * O que começa ao carregar: `chase` é a perseguição (o Modo Corrida) já com o agente correndo
   * atrás dele;
   * `targets` abre o turno inimigo com o agente no raio de perseguição de `enemies` (em alerta),
   * que vão correr: ele escolhe qual perseguir ou deixa os dois (`decisao:alvo`).
   * `turn` só abre o turno do agente, com a cena montada.
   */
  /** A equipe já começa com a chave do avião (dá para entrar nele). */
  hasKey?: boolean;
  start:
    | { kind: 'turn'; agent: string }
    | { kind: 'chase'; agent: string; enemy: string }
    | { kind: 'targets'; agent: string; enemies: readonly string[] };
}

/**
 * O piloto vagueia pelo hangar e começa perto da porta dos fundos do oeste, onde pode fechar os
 * atalhos por cima da carga baixa. Nos casos do aeroporto ele fica longe, num canto do hangar.
 */
const PILOTO_LONGE = { piloto: { hex: { col: 20, row: 6 } } } as const;

export const TEST_CASES: readonly TestCase[] = [
  {
    id: 'fuga-aeroporto',
    name: 'Fuga pelo aeroporto',
    hint: 'Iara aborda o vigia na pista, que corre até o hangar, cruza por dentro e sai pelos fundos, pela esquerda. Começa na corrida, no mapa A (pelo hangar).',
    mapId: 'aeroporto',
    active: 'iara',
    // no meio do caminho entre a clareira da equipe e o portão do hangar, 4 hexágonos abaixo
    // da frente do portão (1 coluna à direita: bem embaixo, ele fugiria para o sul): ele sobe a
    // pista, entra pela ponta esquerda do portão, cruza o hangar por dentro, sai pela porta dos
    // fundos do oeste (trancada) e some pela trilha da esquerda
    agents: { iara: { col: 17, row: 25 } },
    enemies: { 'vigia-pista': { hex: { col: 17, row: 23 }, status: 'alert' }, ...PILOTO_LONGE },
    start: { kind: 'chase', agent: 'iara', enemy: 'vigia-pista' },
  },
  {
    id: 'abordagem-fuga',
    name: 'Abordagem com fuga',
    hint: 'Iara na pista, à vista do garimpeiro do portão: aborde e ele corre (o vigia do celular, colado nela, se rende). Abre o "Perseguir?" e a corrida, pelo caminho normal do turno.',
    mapId: 'aeroporto',
    active: 'iara',
    agents: { iara: { col: 19, row: 22 } },
    enemies: { 'vigia-pista': { hex: { col: 17, row: 23 }, status: 'alert' }, ...PILOTO_LONGE },
    start: { kind: 'turn', agent: 'iara' },
  },
  {
    id: 'fuga-aeroporto-direita',
    name: 'Fuga pela direita',
    hint: 'Iara aborda o vigia à esquerda da pista; ele cruza a pista correndo para a direita, passa pelo lado do hangar e some na mata do leste. Começa na corrida, no mapa B (pela lateral).',
    mapId: 'aeroporto',
    active: 'iara',
    // Iara chega por baixo e pela esquerda: ele foge para o outro lado
    agents: { iara: { col: 15, row: 23 } },
    enemies: { 'vigia-pista': { hex: { col: 16, row: 21 }, status: 'alert' }, ...PILOTO_LONGE },
    start: { kind: 'chase', agent: 'iara', enemy: 'vigia-pista' },
  },
  {
    id: 'fuga-aeroporto-fundos',
    name: 'Fuga pelos fundos do hangar',
    hint: 'Iara aborda o garimpeiro no posto dele, à direita do portão; ele entra no hangar e sai pela porta dos fundos do oeste. Começa na corrida, no mapa A, largando no pátio.',
    mapId: 'aeroporto',
    active: 'iara',
    // ele fica no posto de sempre (27,19); Iara chega pela direita e por baixo, então ele foge
    // para dentro do hangar (mais perto, ele pularia para a mata do leste)
    agents: { iara: { col: 30, row: 21 } },
    enemies: { garimpeiro: { hex: { col: 27, row: 19 }, status: 'alert' }, ...PILOTO_LONGE },
    start: { kind: 'chase', agent: 'iara', enemy: 'garimpeiro' },
  },
  {
    id: 'dois-fugindo-aeroporto',
    name: 'Dois fugindo',
    hint: 'Os dois garimpeiros, em alerta, vão correr no turno inimigo, e Iara, no meio da pista, está no raio dos dois: escolha qual perseguir (o do portão foge para o leste, o da pá entra no hangar e sai pelos fundos) ou deixe os dois.',
    mapId: 'aeroporto',
    active: 'iara',
    // Iara na pista, de frente para o portão; os dois a 4 hexágonos dela, à frente e pouco
    // abertos (os dois cabem na câmera da escolha). Só ela alcança os dois (Helena e Davi ficam na
    // clareira). O da pá fica na ponta do portão, já de cara para o hangar. O vigia do celular, que
    // fica na pista, vai mais para baixo para não ficar entre eles
    agents: { iara: { col: 20, row: 22 } },
    enemies: {
      garimpeiro: { hex: { col: 24, row: 20 }, status: 'alert' },
      'garimpeiro-pa': { hex: { col: 20, row: 18 }, status: 'alert' },
      'vigia-pista': { hex: { col: 21, row: 30 } },
      ...PILOTO_LONGE,
    },
    start: { kind: 'targets', agent: 'iara', enemies: ['garimpeiro', 'garimpeiro-pa'] },
  },
  {
    id: 'rendidos',
    name: 'Rendidos',
    hint: 'Os dois garimpeiros do aeroporto já rendidos e algemados, perto do hangar: um de pé e o outro ajoelhado (as duas poses de rendido).',
    mapId: 'aeroporto',
    active: 'helena',
    agents: { helena: { col: 22, row: 21 }, davi: { col: 21, row: 22 }, iara: { col: 23, row: 22 } },
    enemies: {
      'garimpeiro-pa': { hex: { col: 21, row: 18 }, status: 'surrendered' },
      garimpeiro: { hex: { col: 24, row: 19 }, status: 'surrendered' },
      // o vigia do celular fica mais abaixo na pista, fora da cena
      'vigia-pista': { hex: { col: 21, row: 30 } },
      ...PILOTO_LONGE,
    },
    start: { kind: 'turn', agent: 'helena' },
  },
  {
    id: 'quadro-chaves',
    name: 'Quadro de chaves',
    hint: 'A equipe na frente do avião, logo antes do fundo do hangar. Ande para o fundo: cada um rola percepção uma vez e, passando, o quadro de chaves ganha o contorno. Toque nele para olhar de perto e na chave do avião para pegar.',
    mapId: 'aeroporto',
    active: 'davi',
    agents: { davi: { col: 21, row: 9 }, helena: { col: 22, row: 9 }, iara: { col: 23, row: 9 } },
    enemies: { piloto: { hex: { col: 26, row: 14 } } },
    start: { kind: 'turn', agent: 'davi' },
  },
  {
    id: 'interior-aviao',
    name: 'Dentro do avião',
    hint: 'Davi colado no avião, já com a chave. Toque no avião e em "Olhar dentro": ele anda até a porta e rola percepção (passando, o GPS e o rádio aparecem destacados; falhando, ainda dá para tocar neles). Dentro, a câmera fica no painel: deslize para ver o fundo. "Sair" volta ao tabuleiro.',
    mapId: 'aeroporto',
    active: 'davi',
    agents: { davi: { col: 21, row: 10 }, helena: { col: 23, row: 15 }, iara: { col: 24, row: 15 } },
    enemies: { piloto: { hex: { col: 28, row: 6 } } },
    hasKey: true,
    start: { kind: 'turn', agent: 'davi' },
  },
  {
    id: 'armario-caseiro',
    name: 'Armário do caseiro',
    hint: 'A equipe no quarto de trás da casa, com o Caseiro Jô rendido. Ande pelo quarto: cada um rola percepção uma vez e, passando, o armário ganha o contorno. Toque nele para olhar de perto e na arma para apreender.',
    mapId: 'aeroporto',
    active: 'iara',
    agents: { iara: { col: 37, row: 29 }, helena: { col: 37, row: 28 }, davi: { col: 37, row: 30 } },
    enemies: { jo: { hex: { col: 31, row: 29 }, status: 'surrendered' }, ...PILOTO_LONGE },
    start: { kind: 'turn', agent: 'iara' },
  },
  {
    id: 'rendidos-interacao',
    name: 'Rendidos: tocar para conversar',
    hint: 'Os dois garimpeiros rendidos têm o que falar (contorno amarelo: toque para ir até eles e conversar); o vigia da pista, rendido e calado, só mostra "Nenhuma interação".',
    mapId: 'aeroporto',
    active: 'helena',
    agents: { helena: { col: 22, row: 21 }, davi: { col: 21, row: 22 }, iara: { col: 23, row: 22 } },
    enemies: {
      'garimpeiro-pa': { hex: { col: 21, row: 18 }, status: 'surrendered' },
      garimpeiro: { hex: { col: 24, row: 19 }, status: 'surrendered' },
      'vigia-pista': { hex: { col: 20, row: 21 }, status: 'surrendered' },
      ...PILOTO_LONGE,
    },
    start: { kind: 'turn', agent: 'helena' },
  },
  {
    id: 'vigias',
    name: 'Vigias do hangar',
    hint: 'Os dois vigias de fora do hangar: o do cigarro, à direita do portão, olha para a entrada; o do celular, na pista, enxerga só 2 hexágonos. Davi está a 3 dele, na frente: encerre a vez da Iara e, no turno inimigo, ele levanta o rosto e avista o Davi.',
    mapId: 'aeroporto',
    active: 'iara',
    // Davi sozinho (fora do grupo das duas, que ficam na clareira da largada)
    agents: { davi: { col: 21, row: 24 }, helena: { col: 5, row: 35 }, iara: { col: 4, row: 34 } },
    enemies: { ...PILOTO_LONGE },
    start: { kind: 'turn', agent: 'iara' },
  },
];

export const findTestCase = (id: string | null | undefined): TestCase | undefined =>
  TEST_CASES.find((c) => c.id === id);

/**
 * O estado do começo do caso: a partida nova (`fresh`) com os agentes e os inimigos mexidos. Os
 * inimigos mexidos ficam de costas para o agente do caso (em fuga, de costas para quem abordou).
 */
export function testCaseState(fresh: GameState, testCase: TestCase): GameState {
  const positions = { ...fresh.positions };
  for (const [id, hex] of Object.entries(testCase.agents ?? {})) positions[id] = { ...hex };
  const from = positions[testCase.start.agent];
  const moved = testCase.enemies ?? {};
  return {
    ...fresh,
    positions,
    enemies: fresh.enemies.map((e) => {
      const m = moved[e.id];
      if (!m) return e;
      return { ...e, hex: { ...m.hex }, ...(m.status ? { status: m.status } : {}), facing: facingBetween(from, m.hex) };
    }),
  };
}

/**
 * O estado do caso pronto para a vez começar: `testCaseState`, a vez com o agente do caso e a
 * chave do avião com a equipe, se o caso pede. A perseguição já correndo e o turno inimigo dos
 * "dois fugindo" são de quem conduz (a tela no solo); aqui a vez começa normal. O servidor usa
 * isto com `TEST_CASE` (só para os testes de ponta a ponta, ver `tools/e2e-coop.mjs`).
 */
export function testCaseStart(fresh: GameState, testCase: TestCase): GameState {
  let state = testCaseState(fresh, testCase);
  if (state.order.includes(testCase.active)) {
    state = applyAction(state, { type: 'setActive', agent: testCase.active });
  }
  if (testCase.hasKey) {
    state = applyAction(state, { type: 'take', agent: activeAgent(state), item: KEY_PANEL_ID });
  }
  return state;
}

/**
 * O caso da perseguição já correndo (`start.kind === 'chase'`): o estado com o suspeito correndo
 * e a perseguição aberta no pé da corrida (sem carimbo nem iniciativa), como o motor montaria.
 * `null` se o caso não é esse ou se não deu para montar.
 */
export function testCaseChase(state: GameState, testCase: TestCase, world: World): GameState | null {
  const start = testCase.start;
  if (start.kind !== 'chase') return null;
  const enemy = findEnemy(state, start.enemy);
  const path = enemy
    ? arrestQueue(enemy.hex, start.agent, chaseAgentsOf(state), world.area, enemyWalls(state, world)).find(
        (c) => c.id === start.agent,
      )?.path
    : undefined;
  const running = path && runningChase(state, world, start.enemy, start.agent, path);
  const ran = { type: 'enemyRan', enemy: start.enemy } as const;
  if (!running || validateAction(state, ran)) return null;
  return { ...applyAction(state, ran), chase: running };
}
