# Jogo do Ibama: guia de arquitetura

Angular 22 (standalone, signals) + three.js. Testes com Vitest (`npm test`), build com `npm run build`.
Textos, nomes e comentários em português.

## Onde cada coisa mora

| Pasta | O que vai lá |
|---|---|
| `src/app/game/engine/` | **Regra pura** da partida: `GameState`, ações (`GameAction`), `validateAction`/`applyAction` e os `plan*`. Sem Angular, sem three.js, sem DOM. Tudo com spec. |
| `src/app/game/*.ts` | Regras e dados de cada sistema (perseguição, portas, cabine, interrogatório…) e a parte 3D (`hex-board.ts`, `*-view.ts`, `*-layer.ts`). |
| `src/app/ui/<nome>/` | **Componentes de interface** da partida: um por pasta (`.ts` + `.html` + `.css`). |
| `src/app/ui/hud/hud-base.css` | Base visual compartilhada da HUD (botões, `.paper`, `.stencil`, `.pad-glyph`, `.objective`, `.sr-only`, `fade-in`, `slap`). |
| `src/app/screens/<tela>/` | Uma tela por rota. **Orquestra**: liga estado, tabuleiro 3D e componentes de UI. |

## Regra principal: feature nova não entra inteira no `GameScreen`

`screens/game/game-screen.ts` já tem quase 5 mil linhas e é o gargalo do projeto. Ao criar ou mexer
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
   - Ações de controle/teclado que dependem do estado interno viram métodos públicos (`back()`,
     `press()`, `stepFocus()`), chamados pela tela via `viewChild`.
   - Procure elementos com `viewChild` ou `ElementRef` do próprio componente, nunca com
     `document.querySelector` (classes de CSS mudam e o seletor quebra em silêncio).
3. **Orquestração** (sequência de animação, câmera, som, `dispatch`): o que sobra na tela, o
   mais fino possível.

**Entrada (teclado e controle):** os dois viram o mesmo comando (`game/input.ts`) e passam por uma
lista só de camadas (`GameScreen.inputLayers`). Um modal, menu ou modo novo ganha **uma** camada
ali, na posição de prioridade certa; não trate tecla e botão em lugares separados.

Divisão do CSS: **quem posiciona é a tela, quem desenha é o componente.** O elemento do
componente (`<app-x class="...">`) é posicionado pelo CSS da tela, inclusive em modos da tela
(`.focus-mode`, `.break-in-cine`…); o visual interno fica no CSS do componente, com o próprio
`prefers-reduced-motion` e as próprias media queries.

Exemplos para copiar: `ui/pause-menu` (estado interno + preferências + eventos), `ui/debrief` (só
apresentação), `ui/check-cards` (lista + foco + contêiner posicionado pela tela), `ui/action-sheet`
(componente genérico usado pela porta e pelo avião, com botões do controle e medida própria). Do
lado da regra: `doorMenuOptions` em `game/door.ts` monta as fichas da porta como função pura.

## Antes de terminar

- `npm run build` sem erros e `npm test` passando.
- Mudou interface: abra o jogo (`npm start`, rotas com `#/jogo/<mapa>`) e confira no navegador.
- Mantenha os `data-testid` existentes ao mover marcação para um componente.
