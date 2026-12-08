# Estúdio: assets e construtor de mapa

O Estúdio (`#/estudio`, link no canto da tela inicial) junta as ferramentas de criação do jogo,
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
| Objeto | B | Escolha na paleta e toque. R gira em passos de 30°. |
| Chão | G | Pincel de chão (grama, terra, piso, asfalto, pátio). `[` e `]` mudam o raio. |
| Balde | F | Pinta a mancha inteira do mesmo chão. |
| Mata | T | Pincel de árvores (Shift corta). |
| Início | I | Onde cada agente começa (1, 2, 3). |
| Inimigo | N | Põe um inimigo parado; no inspetor, nome, modelo, conversa, vigia e para onde olha. |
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
- **▶ Jogar** abre a partida no mapa numa aba nova (`#/jogo/<id>`). Os mapas do Estúdio valem só
  no solo: o servidor do cooperativo não os conhece.
- **Exportar** baixa o mapa em JSON; **Importar** abre um JSON (de outro navegador, de outra
  pessoa). Para um mapa virar fase oficial, hoje é preciso trazer o JSON para o código (ver
  "Próximos passos").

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
| `map-doc/map-store.ts` | Guarda no navegador e registra os mapas em `findMap` (`registerMap`, em `maps.ts`). |
| `src/app/studio/catalog.ts` | O catálogo: objetos da paleta (`PROPS`), peças montadas (`PROCEDURAL`), personagens. |
| `src/app/studio/map/` | A tela do construtor (`MapBuilder`) e a cena 3D (`BuilderView`). |
| `src/app/studio/assets/` | O navegador de assets e o visor (`ModelViewer`). |
| `tools/e2e-estudio.mjs` | Ponta a ponta: monta uma casa com cliques de verdade e joga nela (`npm run e2e:estudio`). |

### Receitas

- **Objeto novo no jogo e no construtor**: o tipo em `CoverKind` e `COVER_HEIGHT` (`maps.ts`), o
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

## Próximos passos

- **Fases oficiais em JSON**: ler mapas exportados de `src/app/game/maps/*.json` direto em `MAPS`,
  para um mapa do Estúdio virar fase sem reescrever em TypeScript (e valer no cooperativo).
- **Objetos de arquivo (GLB)**: pôr no mapa um GLB qualquer de `public/assets` (hoje a paleta é a
  carga e os móveis feitos por código).
- **Rotas de patrulha, objetivos e itens escondidos** editáveis no inspetor (hoje vêm do mapa
  original intactos, em `extras`, e os inimigos novos ficam parados).
- **Comportamento**: para mudar regras e roteiros sem mexer no código, o caminho é descrever o que
  hoje é código (diálogos, objetivos, reações) como dados com um formato fechado, como foi feito
  com o mapa, e só depois dar a eles um editor.
