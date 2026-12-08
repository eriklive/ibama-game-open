# Água

> Status: **base pronta** (dezembro de 2026). Já existe: chão de água no mapa e no Estúdio,
> superfície com ondas, bote e draga boiando, agentes nadando (só no visual). Ainda falta: as
> regras de nado e o barco pilotável. O plano para eles está no fim.

## O que existe

| Peça | Onde | O que faz |
|---|---|---|
| Chão `water` | `maps.ts` (`Ground`), `map-doc.ts` (letra `w`) | Hexágono de rio ou lago. Pinta-se no Estúdio com o pincel **Chão → Água**. Não bloqueia ninguém: quem entra nada. |
| Regra pura | `game/water.ts` (com spec) | Ondas (`waveHeight`, `waveSlope`), GLSL das mesmas ondas (`wavesGlsl`), flutuação (`floatPose`, `settleFloat`), altura do nadador (`swimmerY`), distância até a margem (`shoreDistance`), embarcações (`VESSELS`, `vesselHexes`, `vesselBlocks`). |
| Superfície e frota | `game/water-view.ts` | `WaterSurface`: malha contínua por cima dos hexágonos de água, com shader de onda, cor por profundidade e espuma na margem. `VesselFleet`: põe os barcos e, a cada quadro, faz a pose deles seguir a onda. |
| Modelos | `game/vessel-models.ts` | Bote de alumínio de 4 m com motor de popa e draga de 6 m × 4,5 m (tambores, lona azul, calha e tubo de sucção), montados por código. |
| Tabuleiro | `hex-board.ts` (`buildWater`, `inWater`) | O leito desce até `WATER.bed`, a superfície e a frota entram na cena e o personagem num hexágono de água afunda até o peito e sobe e desce com a onda. |
| Estúdio | `studio/catalog.ts`, `builder-view.ts` | Grupo **Água** na paleta (Bote, Draga), mesma superfície animada no construtor, conferência avisando barco fora da água. |
| Mapa de teste | `game/fases/rio-garimpo.json` | `#/jogo/rio-garimpo`: rio de norte a sul, draga no meio, dois botes. Sem `phase`, então não aparece no menu. |

### A ideia central: uma fonte só para a onda

Os projetos de água do three.js seguem dois caminhos:

- **Superfície plana com mapa de normais** (`Water.js` do exemplo `webgl_shaders_ocean`,
  `Water2` do `webgl_water`). É bonita e barata, mas a superfície não sobe nem desce, então não há
  onda para o barco seguir.
- **Vértices deslocados por uma soma de ondas** (as ondas de Gerstner, como no exemplo de oceano
  com barco boiando). O processador refaz a mesma conta para saber a altura debaixo do casco.

Usamos o segundo, simplificado: uma soma de senos direcionais. `RIVER_WAVES` é a fonte, e
`wavesGlsl()` escreve o GLSL a partir dela. O spec confere que a conta do GLSL dá a mesma altura
que a do processador, então o casco nunca atravessa a onda desenhada. Para mudar o clima do rio
(rio calmo, temporal), basta trocar a lista de ondas.

A flutuação amostra a onda na proa, na popa e nos dois bordos. Um casco comprido "alisa" as ondas
curtas: a draga quase não balança e o bote sacode. `settleFloat` dá peso ao barco, que segue a
onda com atraso.

### Escala

Raio do hexágono = 1 e um metro = `METER` ≈ 1,33 (ver `model-catalog.ts`). Os barcos têm medida
real e ocupam mais de um hexágono: o bote, o hexágono e os vizinhos (7); a draga, dois anéis (19).
A draga bloqueia passagem e visão. O bote só bloqueia passagem: quem nada colado nele fica
escondido, como atrás de carga baixa.

### Números que dá para ajustar

Ficam em `WATER` (`water.ts`): o nível da água (abaixo da margem seca), o leito, quanto o nadador
afunda, a largura da faixa rasa e a da espuma. As cores ficam em `WATER_COLORS` (`water-view.ts`).

## Próximos passos

Seguem a regra do projeto: regra no motor, com intenção, para funcionar no solo e no
cooperativo (ver `docs/multiplayer.md`).

### 1. Nado com regra

- **Custo:** cada hexágono de água custa 2 de movimento. Hoje `reachableHexes` conta 1 por
  passo. Criar uma variante com custo por hexágono (Dijkstra pequeno) em `hex.ts` e usar nos
  `plan*` de movimento, com `isWater` como função de custo.
- **Limites de quem nada:** não usa arma nem abordagem, não carrega item grande, a percepção cai.
  Criar `swimRules` em `water.ts` e conferir no `validateAction`.
- **Furtividade:** nadador colado no bote ou na draga não é visto (já sai de `lowCoverHexes`).
- **Inimigos:** hoje um inimigo na água ficaria de pé no leito. Ou a rota dele evita água, ou ele
  ganha o mesmo `swimmerY` em `hex-board`.
- **Visual:** falta uma animação de nado (hoje o personagem caminha afundado) e um anel de
  marola em volta de quem nada (decal na superfície, mesmo `waveHeight`).

### 2. Barco pilotável

Estado no motor (JSON, ver `engine/state.ts`):

```ts
interface VesselState {
  id: string;           // 'bote-1'
  kind: VesselKind;
  at: HexCoord;         // centro
  heading: number;      // 0..5 (direção de hexágono)
  pilot: string | null; // id do agente
  passengers: string[];
}
// GameState.vessels: readonly VesselState[]
```

- **Intenções novas** (`engine/intent.ts`): `board` (do hexágono vizinho ao barco, ou nadando),
  `leave` (para um hexágono livre colado), `pilot` (o piloto escolhe o destino).
- **Movimento do barco:** só por água, com o espaço do casco livre em todo o caminho
  (`vesselHexes` em cada passo). O barco anda mais que o agente (por exemplo, 2× os dados), mas
  virar custa: cada 60° de mudança de `heading` gasta 1 passo. Plano puro `planVesselMove` com spec.
- **Quem está a bordo** anda junto: as posições dos passageiros acompanham o barco, que leva a
  tela a mostrá-los sentados (pontos de assento no modelo, como os do avião em `plane-cabin.ts`).
- **Animação:** `VesselFleet` ganha `sail(id, path)`, que interpola a posição e o rumo pelo
  caminho que vem na ação, com a flutuação por cima. Esteira atrás do motor, só visual.
- **Câmera:** a câmera de perseguição (`setChaseCamera`) serve de base para seguir o barco.

### 3. Draga como objetivo

A draga é o alvo típico de uma operação do Ibama. Ela pode entrar como `Burnable` (já existe a
queima) e como lugar de busca (o ouro e o mercúrio escondidos na casinha). A abordagem a partir do
bote usa as mesmas regras da abordagem a pé.

### 4. Acabamento

- Margem com barranco (o prisma seco mostra a lateral; dá para trocar por uma borda de terra).
- Mata ciliar no mundo de fora: hoje um rio que encosta na borda da missão vira mata na
  `continuation` de `world.ts`. Dá para continuar o rio para fora.
- Com `prefers-reduced-motion`, ondas mais lentas (multiplicar o tempo passado a `update`).
