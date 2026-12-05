/**
 * Catálogo dos modelos de personagem e a escala do tabuleiro: só dados, sem three.js, para os
 * mapas (`maps.ts`) e o servidor da partida poderem usar sem puxar o 3D. Quem carrega e anima
 * os modelos é `character-model.ts`, que reexporta tudo daqui.
 */
import { ANIMS_VERSION } from './anims-version';

/** Modelo 3D de um personagem (ver docs/esqueletos-e-movimentacao.md). */
export interface ModelDef {
  /** GLB com malha + esqueleto (sem animações). */
  url: string;
  /** GLB só com clipes, no mesmo esqueleto. */
  anims: string;
  /**
   * Altura do corpo no tabuleiro, em unidades do mundo (raio do hexágono = 1; ver `METER`).
   * Chapéu e cabelo ficam por cima disso: quem usa chapéu não encolhe.
   */
  height: number;
  /** Cor que tinge a roupa/corpo (olhos e cabelo ficam como são), para distinguir cópias do mesmo modelo. */
  tint?: number;
}

/**
 * Escala do tabuleiro: o hexágono cabe num quadrado de 1,5 m × 1,5 m, isto é, mede 1,5 m de
 * ponta a ponta (2 × raio). Com raio 1, um metro vale 2 / 1,5 ≈ 1,33 unidade do mundo.
 */
export const HEX_WIDTH_METERS = 1.5;
export const METER = 2 / HEX_WIDTH_METERS;
/**
 * Altura no tabuleiro de uma pessoa com `meters` de altura (1,70 m ≈ 2,27 unidades). Os
 * personagens ficam na escala real, a mesma do cenário (portas, paredes, árvores).
 */
export const heightOf = (meters: number): number => meters * METER;

/**
 * Biblioteca de clipes do esqueleto humanoide padrão (nomes de ossos da Quaternius UAL). O `?v=`
 * muda a cada build dos clipes: o navegador reusa o arquivo por até 10 min (GitHub Pages), e
 * código novo com clipes velhos deixaria os personagens congelados.
 */
export const HUMANOID_ANIMS = `assets/anims/humanoid-base.glb?v=${ANIMS_VERSION}`;

/** Modelo em `public/assets/characters/<id>/<id>.glb`, com a altura da pessoa em metros. */
const human = (id: string, meters: number): ModelDef => ({
  url: `assets/characters/${id}/${id}.glb`,
  anims: HUMANOID_ANIMS,
  height: heightOf(meters),
});

/**
 * Catálogo de modelos de personagem (gerados por `tools/assets`, a partir de
 * `tools/assets/characters.mjs`). Quem usa cada um fica em `maps.ts`.
 */
export const MODELS = {
  // operadores do GEF (Ibama)
  helena: human('helena', 1.7),
  davi: human('davi', 1.8),
  iara: human('iara', 1.68),
  // inimigos
  garimpeiro: human('garimpeiro', 1.72),
  garimpeiroPa: human('garimpeiro-pa', 1.74),
  piloto: human('piloto', 1.77),
} satisfies Record<string, ModelDef>;
