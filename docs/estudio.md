# Estúdio: assets e construtor de mapa

O Estúdio (`#/estudio`, sem link no jogo: abre pelo endereço) junta as ferramentas de criação do jogo,
fora da partida. Hoje tem duas abas:

- **Construtor de mapa** (`#/estudio/mapa`): monta mapas em 3D, no estilo do "modo construção" de
  um jogo de casinhas, e joga na hora.
- **Assets** (`#/estudio/assets`): olha personagens (com as animações), objetos, peças montadas por
  código e todos os arquivos de `public/assets`, na escala do jogo.

As duas carregam só quando abertas (rotas preguiçosas, em `src/app/studio/estudio.routes.ts`).

## Construtor de mapa

O que se vê é o que o jogo desenha: as casas, o hangar, as portas, a carga e os móveis saem das
mesmas funções do tabuleiro (`buildHouse`, `buildHangar`, `DoorViews`, `buildCover`…).

| Ferramenta | Tecla | O que faz |
|---|---|---|
| Selecionar | V | Toque seleciona (o inspetor à direita edita). Arrastar muda de lugar: objeto, agente, inimigo, cômodo inteiro (pelo chão) ou parede. Arrastar o lado inteiro de um cômodo cresce ou encolhe o cômodo; uma divisória anda dentro dele. |
| Cômodo | C | Arraste um retângulo (mínimo 3 × 3): parede em volta, piso dentro. Casa (tábua, janelas, divisórias) ou hangar (chapa). |
| Parede | P | Arraste uma linha reta, numa fileira ou numa coluna. Dentro de um cômodo vira divisória; fora, muro de pedra. |
| Porta | O | Toque numa parede de cômodo. No inspetor: encostada, aberta, trancada (com a fechadura) ou bloqueada. |
| Janela | J | Toque numa parede de casa; a janela fica do lado mais perto do toque. Largura de 0,8, 1,6 ou 2,4 m. |
| Objeto | B | Escolha na paleta e toque. R gira em passos de 30°. A paleta tem também os **Arquivos 3D** (GLB de `public/assets`): no inspetor, escala e se bloqueia (decoração, baixa ou alta). O construtor mede o arquivo (`size`, em metros) e o que bloqueia tranca todos os hexágonos que cobre, conforme o giro e a escala; tocar em qualquer um deles escolhe o objeto. |
| Chão | G | Pincel de chão (grama, terra, piso, asfalto, pátio). `[` e `]` mudam o raio. |
| Balde | F | Pinta a mancha inteira do mesmo chão. |
| Mata | T | Pincel de árvores (Shift corta). |
| Início | I | Onde cada agente começa (1, 2, 3). |
| Inimigo | N | Põe um inimigo parado; no inspetor, nome, modelo, conversa, vigia, para onde olha e como anda (parado, rota ou vagueia pelo cômodo). |
| Rota | U | Toque no inimigo, depois nos pontos da rota (ida e volta). Toque num ponto para tirar, arraste para mudar. |
| Borracha | E | Apaga o que estiver por cima (inimigo, objeto, janela, porta, parede, árvore, avião). |

Câmera: botão direito gira, o do meio (ou dois dedos) arrasta, a roda aproxima. WASD ou setas
andam, Q gira (Shift+Q para o outro lado), + e − aproximam, Espaço liga o modo mão (arrastar com
o botão esquerdo move a câmera). **Paredes baixas** (H) abaixa as paredes para enxergar dentro.

Outros atalhos: Ctrl+Z / Ctrl+Shift+Z desfazem e refazem, Delete apaga a seleção, Esc solta,
Ctrl+S salva, Ctrl+D duplica o mapa.

**Conferência** (à direita) lista o que impede de jogar (erro: início bloqueado, agente que não
alcança os outros…) e o que vai sair diferente no jogo (aviso: porta fora de cômodo, parede solta
que não aparece…). Tocar num item leva a câmera até ele. O **▶ Jogar** só libera sem erros.

### Salvar, jogar e compartilhar

- O mapa se salva sozinho no navegador (`localStorage`) a cada mudança. **Abrir** lista os mapas
  guardados e copia um mapa do jogo (o Hangar inteiro, com inimigos e objetivos) para editar.
- **▶ Jogar** abre a partida no mapa numa aba nova (`#/jogo/<id>`). Os mapas guardados no
  navegador valem só no solo: o servidor do cooperativo não os conhece.
- **Exportar** baixa o mapa em JSON; **Importar** abre um JSON (de outro navegador, de outra
  pessoa).

### Virar fase oficial

1. No menu **Mapa**, dê o subtítulo e, se for para o menu inicial, o número da fase.
2. **Exportar**: o arquivo sai com o id da fase (`sitio.json` para o mapa `estudio-sitio`).
3. Ponha o arquivo em `src/app/game/fases/`. Pronto: `npm start` (ou `npm run fases`) refaz o
   índice, e a fase vale no solo e no cooperativo.

Uma fase em JSON com o número de uma fase "Em breve" toma o lugar dela; com o id de um mapa do
código (`hangar.json`), substitui o mapa. Para editar uma fase em JSON: **Abrir → Copiar um mapa
do jogo**, mexer e exportar de novo (sai com o mesmo nome de arquivo). `fases.spec.ts` confere
que cada JSON da pasta abre e passa na conferência sem erro.

## Navegador de assets

- **Personagens**: os de `MODELS` (`model-catalog.ts`), com todas as animações (as do arquivo e as
  poses montadas por código), velocidade ajustável e as medidas na escala do jogo.
- **Objetos**: a carga e os móveis que o construtor oferece.
- **Peças montadas**: casa, hangar e avião, gerados por código.
- **Arquivos 3D, sons, imagens**: tudo o que está em `public/assets` (a lista sai de
  `tools/asset-manifest.mjs`, que roda sozinho antes de `npm start` e `npm run build`).
- Arrastar um GLB, imagem ou som do computador para a janela (ou **Abrir…**) mostra o arquivo na
  hora, sem copiar nada para o projeto.

O visor tem a régua de 1,70 m (o tamanho de uma pessoa), grade de 1 m, arame, giro automático e
foto em PNG.

## Como o Estúdio está organizado (para mexer no código)

| Onde | O que |
|---|---|
| `src/app/game/map-doc/map-doc.ts` | O mapa como dados (`MapDoc`, JSON) e as operações puras: paredes, cômodos, portas, janelas, objetos, chão, mata, personagens. Cada operação devolve um documento novo. |
| `map-doc/tools.ts` | As ferramentas: o que apertar, arrastar e soltar num hexágono fazem (`ToolController`, `TOOLS`). Sem Angular nem three.js. |
| `map-doc/convert.ts` | `MapDoc` ⇄ `GameMap` (`toGameMap`, `fromGameMap`). |
| `map-doc/validate.ts` | A conferência (erros e avisos). |
| `map-doc/history.ts` | Desfazer/refazer (um arrasto vira um passo só). |
| `src/app/game/fases/` | As fases oficiais em JSON e o índice gerado (`tools/fases-index.mjs`); `mergeMaps` (`maps.ts`) as junta a `MAPS`. |
| `map-doc/map-store.ts` | Guarda no navegador e registra os mapas em `findMap` (`registerMap`, em `maps.ts`). |
| `src/app/studio/catalog.ts` | O catálogo: objetos da paleta (`PROPS`), peças montadas (`PROCEDURAL`), personagens. |
| `src/app/studio/map/` | A tela do construtor (`MapBuilder`) e a cena 3D (`BuilderView`). |
| `src/app/studio/assets/` | O navegador de assets e o visor (`ModelViewer`). |
| `tools/e2e-estudio.mjs` | Ponta a ponta: monta uma casa com cliques de verdade e joga nela (`npm run e2e:estudio`). |

### Receitas

- **Objeto novo sem código**: ponha o GLB (em metros) em `public/assets/props/` e liste em
  `public/assets/LICENSES.md`. Ele aparece na paleta em "Arquivos 3D"; no mapa vira
  `GameMap.models` (desenho em `game/map-models.ts`, bloqueio em `blockedHexes`/`lowCoverHexes`).
- **Máquina do garimpo** (a retroescavadeira, paleta "Missão"; o modelo é a "PC" de esteiras, gerada por
  `tools/assets/build-props.mjs`, com a cabine e a porta do lado +Z): ocupa vários hexágonos em volta do
  hexágono do meio (`machineHexes`, em `game/machine.ts`), vira `GameMap.machines` e cada ponto de queima
  dela entra em `burnables` (`retro-<col>-<row>:cabine`, `:motor`, `:hidraulica`). Na partida, tocar
  nela abre a ficha: subir na cabine (o interior é `buildRetroCabin`) e queimar o painel lá dentro,
  ou queimar o motor e a hidráulica por fora. Inutilizada com os três; objetivo `burnAll`
  (`machinePointIds`). A conferência acusa a máquina em cima de parede, porta, árvore ou fora do mapa.
- **Objeto novo no jogo e no construtor** (com regra própria, feito por código): o tipo em `CoverKind` e `COVER_HEIGHT` (`maps.ts`), o
  modelo em `buildCover` (`scenery.ts`) e uma linha em `PROPS` (`studio/catalog.ts`).
- **Ferramenta nova**: uma linha em `TOOLS` e os `case` em `ToolController` (`map-doc/tools.ts`),
  com spec em `tools.spec.ts`. A tela pega a ferramenta da lista sozinha.
- **Personagem novo**: entra em `MODELS` e aparece nos assets e no inspetor dos inimigos.
- **Aba nova no Estúdio**: um componente em `src/app/studio/<nome>/`, uma rota em
  `estudio.routes.ts` e uma linha em `STUDIO_TOOLS` (`shell/studio-shell.ts`).

### O que mudou no jogo para o Estúdio

- Divisórias da casa podem correr numa fileira e parar no meio do cômodo (antes, só colunas
  inteiras). O sentido da parede de uma porta sai de `wallAxis` (`structure.ts`), usado pelo
  desenho da porta (`DoorViews`) e pela regra (`doorWall`).
- Carga e decoração aceitam giro (`rot`, em graus) no mapa.
- `findMap` acha também os mapas registrados por `registerMap` (os do Estúdio).
- `MAPS` inclui as fases em JSON de `game/fases/` (`mergeMaps`).
- `GameMap.models`: objetos de arquivo 3D, desenhados pelo tabuleiro e bloqueando como a carga. A pegada (`modelHexes` em `game/footprint.ts`) conta o hexágono com 20% da área coberta; sem `size`, só o hexágono do objeto.

## Próximos passos

As decisões tomadas pelo caminho estão em `docs/estudio-decisoes.md`.

- **Objetivos e itens escondidos** editáveis no inspetor (hoje vêm do mapa original intactos, em
  `extras`). Na rota: inserir ponto no meio e mostrar o caminho que o inimigo faz de verdade.
- **Comportamento**: para mudar regras e roteiros sem mexer no código, o caminho é descrever o que
  hoje é código (diálogos, objetivos, reações) como dados com um formato fechado, como foi feito
  com o mapa, e só depois dar a eles um editor.
