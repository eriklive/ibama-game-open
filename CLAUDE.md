# Jogo do Ibama: guia de arquitetura

Angular 22 (standalone, signals) + three.js. Testes com Vitest (`npm test`), build com `npm run build`.
Textos, nomes e comentários em português.

## Onde cada coisa mora

| Pasta | O que vai lá |
|---|---|
| `src/app/game/engine/` | **Regra pura** da partida: `GameState`, ações (`GameAction`), `validateAction`/`applyAction` e os `plan*`. Sem Angular, sem three.js, sem DOM. Tudo com spec. |
| `engine/intent.ts`, `engine/conductor.ts` | O gesto do jogador como **intenção** (`GameIntent`, sem dado) e `resolveIntent`; o condutor resolve, aplica e segue os passos do motor em levas. Usado pelo solo e pelo servidor. |
| `src/app/game/match-driver.ts`, `match-flow.ts` | Quem conduz (`LocalDriver` no solo, `NetDriver` no cooperativo), a fila de levas e o roteiro de cada leva (`MatchFlow`; a tela implementa as animações em `MatchStage`). |
| `src/app/game/net/` | Cooperativo no cliente: protocolo, `NetClient`, `NetService`, `OnlineMatch` (o lado de rede da tela do jogo). |
| `server/` | Servidor Node + WebSocket do cooperativo: salas (`room.ts`, pura), `hub.ts`, HTTP/estático. Roda sem DOM (`tsc -p server/tsconfig.json`). |
| `src/app/game/*.ts` | Regras e dados de cada sistema (perseguição, portas, cabine, interrogatório…) e a parte 3D (`hex-board.ts`, `*-view.ts`, `*-layer.ts`). |
| `src/app/ui/<nome>/` | **Componentes de interface** da partida: um por pasta (`.ts` + `.html` + `.css`). |
| `src/app/ui/hud/hud-base.css` | Base visual compartilhada da HUD (botões, `.paper`, `.stencil`, `.pad-glyph`, `.objective`, `.sr-only`, `fade-in`, `slap`). |
| `src/app/screens/<tela>/` | Uma tela por rota. **Orquestra**: liga estado, tabuleiro 3D e componentes de UI. |
| `src/app/game/map-doc/` | O mapa como dados (`MapDoc`, JSON) e as ferramentas do construtor: operações puras, conversão para `GameMap`, conferência, desfazer. Tudo com spec. |
| `src/app/game/garimpo-map.ts`, `garimpo-models.ts` | A fase 2: o esboço, as cotas, os rastros, as máquinas camufladas; e os objetos 3D do garimpo. |
| `src/app/game/fases/` | Fases oficiais em JSON (exportadas do Estúdio; o nome do arquivo é o id). O `index.ts` é gerado (`npm run fases`). |
| `src/app/studio/` | **Estúdio** (`#/estudio`, carregado só quando aberto): construtor de mapa 3D e navegador de assets. Catálogo do que se põe no mapa em `studio/catalog.ts`. Ver `docs/estudio.md`. |

## Regra principal: feature nova não entra inteira no `GameScreen`

`screens/game/game-screen.ts` passa de 4,7 mil linhas e é o gargalo do projeto. Ao criar ou mexer
numa feature, separe as partes:

1. **Regra** (o que pode, o que acontece, quanto custa): em `game/engine/` como ação + `plan*`,
   ou num módulo puro em `game/`. Com spec.
2. **Interface** (painel, ficha, menu, carimbo, overlay): componente novo em `src/app/ui/<nome>/`.
   - Só apresentação: recebe dados por `input()` e avisa por `output()`. Quem decide é a tela.
   - Estado que só importa à interface (página aberta, "toque de novo para confirmar", foco) fica
     **dentro** do componente.
   - Preferências do jogador (som, vibração, render, acessibilidade) o componente pode ler e gravar
     direto pelo serviço (`Sound`, `Haptics`, `RenderSettings`…).
   - `styleUrls: ['../hud/hud-base.css', './<nome>.css']`. As cores e fontes vêm por herança das
     variáveis do `:host` da tela do jogo; não as redefina.
   - Símbolos do controle chegam prontos como `input` de texto (`confirmGlyph`, `backGlyph`…).
     Quando o componente lista ações, cada uma diz o seu `button: PadAction`, e a tela acha a ação
     do botão apertado por `ACTION_BUTTON` (`game/gamepad.ts`): uma fonte só para o símbolo
     mostrado e para o botão que aciona.
   - Se a tela precisa saber o tamanho do componente (câmera, outro elemento desviando), o
     componente se mede e avisa por `output()` (ver `ActionSheet.space`); não repita a fórmula
     do CSS em TypeScript.
   - Dois menus com a mesma cara são **um** componente com dados diferentes, não marcação copiada.
   - Teclado e controle: o componente registra o próprio escopo de entrada (ver **Entrada** abaixo).
   - Procure elementos com `viewChild` ou `ElementRef` do próprio componente, nunca com
     `document.querySelector` (classes de CSS mudam e o seletor quebra em silêncio).
3. **Orquestração** (sequência de animação, câmera, som, `dispatch`): o que sobra na tela, o
   mais fino possível.

**Gesto novo = intenção nova no motor.** A tela manda `act({ type: ... })` e anima a partir da
**ação** que volta na leva (os dados, o caminho, os d20 já vêm nela); nunca `plan*` + `dispatch`
direto na tela. Assim o mesmo gesto funciona no solo e no cooperativo (ver `docs/multiplayer.md`).

**Entrada (teclado e controle):** os controles só emitem. O `InputService`
(`game/input.service.ts`) lê teclado e controle, traduz para o mesmo comando (`game/input.ts`) e
entrega a quem está na tela. Quem quer ouvir registra um escopo com `inputScope({...})` no
construtor; ele sai sozinho quando o componente some.

- Nível do escopo: `overlay` (menu de pausa), `modal` (um painel aberto: lousa, abertura,
  relatório, fichas de ação), `screen` (a tela da rota). No mesmo nível, o mais novo ouve primeiro.
- Por padrão o escopo segura o que não usa; `passThrough` deixa passar. `ownsEnter` responde ao
  Enter/Espaço mesmo com um botão em foco (senão o botão é que responde).
- Um painel que é componente trata a própria entrada no próprio escopo (não exponha `back()` e
  afins para a tela chamar). Os modos da partida que não são componentes ficam em
  `GameScreen.inputLayers`, que é um escopo só.
- Nunca use `document:keydown` nem `GamepadService.listen` direto numa tela ou componente.

Divisão do CSS: **quem posiciona é a tela, quem desenha é o componente.** O elemento do
componente (`<app-x class="...">`) é posicionado pelo CSS da tela, inclusive em modos da tela
(`.focus-mode`, `.break-in-cine`…); o visual interno fica no CSS do componente, com o próprio
`prefers-reduced-motion` e as próprias media queries.

Exemplos para copiar: `ui/pause-menu` (estado interno + preferências + eventos), `ui/debrief` (só
apresentação), `ui/check-cards` (lista + foco + contêiner posicionado pela tela), `ui/action-sheet`
(componente genérico usado pela porta, pelo avião e pelo "Perseguir?", com botões do controle e
medida própria), `ui/back-button` (o Voltar vermelho, nas fichas e dentro do avião).

Ao mover o CSS de uma classe para um componente, procure **todos** os usos dela no HTML das telas
(`grep -rn 'nome-da-classe' src/app`): marcação que ficou para trás perde o estilo em silêncio. Do
lado da regra: `doorMenuOptions` em `game/door.ts` monta as fichas da porta como função pura.

## Desníveis (relevo)

Um mapa com `GameMap.levels` tem cotas em degraus. Regra em `game/hex.ts` (`LEVEL_RULES`):
subir um degrau custa +1, descer só o passo, dois ou mais degraus são um **barranco** (ninguém
passa). O terreno tapa a visão e quem está no alto enxerga 1 hexágono mais longe para baixo.

- Custo de caminho é `pathCost`/`reachableHexes`, nunca `path.length`; cortar um caminho pelo
  movimento é `cutPath`. `lineOfSight` recebe a área.
- No 3D, a altura de um hexágono é `elevation(area, h)` (`world.ts`); nada de supor `y = 0`: use
  `worldOf`, `groundAt` ou `terrainAt` do `HexBoard`.
- Estruturas, paredes e portas só em cota 0. O construtor do Estúdio preserva as cotas de um mapa
  copiado, mas ainda não as pinta.
- Máquina escondida: `machines` (o modelo e os hexágonos) + `hidden` com `hexes`/`uncover` (a
  folhagem) + `burnables` com `hiddenBy` (só queima depois de achada).

## Antes de terminar

- `npm run build` sem erros e `npm test` passando.
- Mudou interface: abra o jogo (`npm start`, rotas com `#/jogo/<mapa>`) e confira no navegador.
  Abrir a página numa fase do menu cai na tela inicial (`startAtMenu` em `app.routes.ts`); mapas
  fora do menu (`#/jogo/teste-12x12`) e `?caso=<id>` abrem direto.
- Mexeu no Estúdio ou no desenho das casas/portas/objetos: `npm run e2e:estudio` (monta uma casa no
  construtor com cliques de verdade e joga nela).
- Mexeu no cooperativo (sala, rede, tela online): `npm run e2e:coop` (ponta a ponta em 2 e 3
  navegadores, lento, fora do `npm test`).
- Mantenha os `data-testid` existentes ao mover marcação para um componente.
