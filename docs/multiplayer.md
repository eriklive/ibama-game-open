# Multiplayer cooperativo

Até **3 jogadores**, cada um no próprio aparelho, controlam os agentes (Helena, Davi, Iara) contra
os inimigos da IA. Não há modo versus. O jogo solo e o cooperativo passam pelo **mesmo caminho**:
o solo é um cooperativo de um jogador só, com o "servidor" rodando dentro do navegador.

## Decisões

- **Conexão:** um servidor Node com WebSocket (`server/`). Rodando no computador de alguém, é o
  modo de **rede local** (os outros abrem `http://<ip-do-computador>:8080`); publicado num serviço,
  é o modo **online**. O código é o mesmo. Bluetooth está descartado (navegadores não conversam
  entre si por Bluetooth).
- **O servidor também serve o jogo** (`dist/ibama-game/browser`): a página do GitHub Pages é
  HTTPS e o navegador bloqueia `ws://192.168…` vindo dela.
- **Quem manda é o servidor.** Ele guarda o estado da sala, confere cada gesto (é a vez desse
  jogador? o gesto vale?), **sorteia os dados** e transmite as ações já resolvidas. Os clientes
  aplicam as mesmas ações no mesmo motor e só animam. O cliente nunca sorteia (a exceção é o
  reflexo da corrida, abaixo).
- **Primeiro calcula, depois anima.** Nenhuma regra depende de animação ou relógio.
- **Gesto novo = intenção nova no motor.** A tela anima a partir da **ação** que volta; ela nunca
  chama `plan*` e `dispatch` direto.

## Arquitetura

```
gesto na tela → intenção (GameIntent) → condutor → levas de ações (Batch) → MatchFlow → a tela anima
                                         │
                       solo: LocalDriver (no navegador, rng da partida)
                       cooperativo: NetDriver → WebSocket → Room do servidor (rng do servidor)
```

| Onde | O que tem |
|---|---|
| `src/app/game/engine/` | O motor puro: `GameState` (serializável), `GameAction`, `validateAction`/`applyAction`, os `plan*` de cada sistema (turno, grupo, portas, abordagem, percepção, interrogatório, queima, perseguição, turno inimigo). Sem Angular, sem DOM. |
| `engine/intent.ts` | `GameIntent` (o que o jogador quer, sem dado) e `resolveIntent`, que vira as ações resolvidas; `resolveEnemyStep` (um passo do turno inimigo ou da voz de prisão); quem pode mandar cada intenção (`intentAgent`, `intentWaitProblem`, `intentTurnProblem`, `waitingAgent`). |
| `engine/conductor.ts` | `conductIntent`/`driveSteps`/`commitActions`: resolve a intenção, aplica e segue os passos do motor até ele parar ou esperar um jogador, **uma leva por passo**. A sala do servidor e o `LocalDriver` usam o mesmo código. |
| `engine/setup.ts` | `setupMatch`, `buildWorld`, `initialMatchState`: a partida montada do mapa e da escalação (os pontos da ficha e o Capitão). A tela e o servidor montam igual. |
| `server/` | `room.ts` (a sala: espera e partida, pura), `hub.ts` (as salas, o código, a validação, a expiração), `server.ts` (HTTP + WebSocket, limites), `static.ts` (o build), `main.ts` (variáveis de ambiente), `testing.ts`/`seeded.ts` (só testes). |
| `src/app/game/net/` | `protocol.ts` (mensagens e validação), `net-client.ts` (`NetClient`, puro: reconexão, fila, sequência), `net.service.ts` (`NetService`, signals), `online-match.ts` (o lado de rede da tela do jogo), `server-url.ts`. |
| `game/match-driver.ts` | `MatchDriver` com dois condutores, `LocalDriver` (solo) e `NetDriver` (cooperativo), e o `BatchPlayer` (a fila: uma leva anima por vez). |
| `game/match-flow.ts` | `MatchFlow`: qual animação cada leva pede, o que vem depois (a vez passou? o motor espera alguém?) e a resposta às esperas. A tela implementa o `MatchStage` (as animações). |
| `game/coop.ts`, `game/coop-room.ts` | Textos puros: "Vez de Davi (Bia)", "Bia caiu: Davi passa para Ana", o que a sala de espera mostra. |
| `screens/start`, `screens/lobby`, `screens/game` | A tela inicial ("Jogar junto"), a sala de espera (`#/lobby/<mapa>?sala=`) e a partida (`#/jogo/<mapa>?sala=`). |
| `ui/coop-entry`, `ui/room-panel`, `ui/loadout-sheet`, `ui/turn-banner`, `ui/net-status` | "Jogar junto", o cabeçalho da sala, a ficha da sala, o aviso de vez e a faixa "Reconectando…"/sala encerrada. |

O `tsc -p server/tsconfig.json` roda **sem** a biblioteca do DOM: se o motor, o protocolo ou os
mapas passarem a puxar DOM ou three.js, o teste do servidor quebra (por isso o catálogo de
modelos mora em `model-catalog.ts` e `CoverKind` em `maps.ts`).

### Intenções

`resolveIntent(state, world, intent, rng)` reproduz o gesto e confere cada ação no estado em que
ela vale (o servidor confere de novo ao aplicar). Com `state.over`, nada vale; com uma conversa
aberta, só `ask` e `endTalk`; com o turno inimigo, a voz de prisão ou uma perseguição aberta, só a
resposta esperada. Antes de rolar só vale `roll`, e rolar, uma vez (`intentTurnProblem`).

| Intenção | Campos | Ações (em ordem) |
|---|---|---|
| `roll` | — | `reline` (agrupado: quem joga vai para a frente) e `roll` (2d4 sorteado) |
| `move` | `to` | `spot` de quem avistou no caminho, `move`, `notice` |
| `rally` | `at` | `spot`, `rally`, `notice` |
| `ungroup` | — | `ungroup` |
| `door` | `door`, `action` (`abrir`/`pick`/`arrombar`) | `door` (d20); se o chute abriu, `breakIn` (d20 de cada um do cômodo); `spot` |
| `approach` | — | `approach` (o teste de fuga de cada um). Se alguém correu, abre a voz de prisão (passos do motor); senão, o fim da vez |
| `startTalk` / `ask` / `endTalk` | `enemy` / `key` / — | `startTalk` / `ask` (d20 escondido e a fala sorteada) / `endTalk` e o `spot` do comparsa entregue |
| `inspectPlane` | — | `noteClue` (avião trancado), se ainda não anotado |
| `enterPlane` | — | `move` de custo 0 até a porta do avião, `spot`, `notice` da cabine |
| `take` | `item` | `take` (achado, chave do avião ou peça da cabine) |
| `leaveKey` | — | `leaveKey` |
| `burn` | `target` | `burn` e o fim da vez |
| `endTurn` | — | `reline` e `nextAgent`, ou o turno inimigo |
| `endOperation` | — | `endOperation` |
| `pickChaser` | `agent` ou `null` | responde ao "Perseguir?" (`null`: deixa ir) |
| `pickTarget` | `enemy` ou `null` | responde à escolha de alvo com dois fugindo |
| `chaseResult` | `result`, `agentAt`, `enemyAt` | o resultado da corrida, do cliente de quem corre |

**Passos do motor:** depois da intenção, o condutor repete `resolveEnemyStep` (cada passo é uma
leva: o começo do turno inimigo, cada inimigo que age, a oferta, a iniciativa, o fim) até ele
devolver `null`: acabou, ou ele **espera um jogador** (`waitingFor`):

| Espera | Quando | Quem responde (quem joga com este agente) | Intenção |
|---|---|---|---|
| `oferta` | o carimbo "Perseguir?" (voz de prisão ou turno inimigo, nos mapas com Modo Corrida) | o oferecido mais perto (`chase.offers[0]`); decide pela equipe | `pickChaser` |
| `alvo` | começo do turno inimigo, um agente no raio de dois que vão correr | o agente da escolha | `pickTarget` |
| `corrida` | a iniciativa passou: a corrida roda no cliente | quem corre (`chase.agent`) | `chaseResult` |

As esperas não dependem da vez: no turno inimigo ninguém está na vez. A iniciativa (d20) é
sorteada pelo motor logo depois da resposta. O **reflexo da corrida** (`runner*.ts`) roda só no
cliente de quem corre, com os dados dele; só o resultado viaja, e o motor confere o que dá
(`0 <= agentAt < enemyAt <= fim da pista`, quem fugiu chegou ao fim). A corrida em si é a palavra
do cliente.

Diferença consciente: o motor confere o avistamento no caminho com o grupo dando o passo `i` junto;
para um agente só é igual à animação.

### Protocolo (`net/protocol.ts`)

JSON por WebSocket em `/ws`, um objeto por mensagem, tipo em `t`. `PROTOCOL_VERSION` (hoje `1`)
vai em `create`/`join`; versão diferente recebe `error` `version`. Mensagem do cliente: até 16 KiB
(`MAX_CLIENT_MESSAGE`; o `ws` corta antes), validada campo a campo e remontada só com os campos
conhecidos. Sala: até 3 jogadores; código de 4 letras sem 0/O/1/I/L.

Cliente → servidor:

| `t` | Campos | Quem / quando |
|---|---|---|
| `create` | `v`, `name`, `mapId?` | sem sala: cria e vira o dono |
| `join` | `v`, `code`, `name`, `token?` | sem sala: entra; com `token`, volta no lugar de antes |
| `pick` / `release` | `agent` | espera: pega um agente livre / solta um seu |
| `loadout` | `agent`, `points` | espera: quem joga com o agente; a ficha tem de valer |
| `captain` / `map` / `start` | `agent` / `mapId` / — | espera: só o dono da sala; no `start`, os agentes sem dono ficam com ele |
| `intent` | `id`, `intent` | partida: quem joga com o agente da vez; numa espera, só a resposta, de quem joga com `waitingAgent` |
| `resync` | — | devolve `snapshot` (ou `lobby`) |
| `leave` | — | sai de vez (o token deixa de valer) |
| `ping` | `at` | devolve `pong` |

Servidor → cliente:

| `t` | Campos | Quando |
|---|---|---|
| `welcome` | `v`, `code`, `playerId`, `token` | entrou (ou voltou): o cliente guarda o token |
| `lobby` | `lobby` (`LobbyView`) | a sala mudou (entrou, caiu, saiu, pegou, ficha, Capitão, mapa, começou) |
| `snapshot` | `seq`, `mapId`, `state`, `rolled` | começou a partida, voltou, ou `resync` |
| `actions` | `seq`, `actions`, `cause`, `rolled` | uma leva; `cause`: `{ kind: 'intent', player, id, intent }` ou `{ kind: 'enemyTurn' }` (um passo do motor) |
| `rejected` | `reason`, `ref?`, `id?` | a mensagem (ou a intenção `id`) não valeu; a partida segue |
| `error` | `code`, `reason` | não entrou: `version`, `room-not-found`, `room-full`, `in-progress`, `server-full` |
| `presence` | `player`, `connected` | alguém caiu ou voltou |
| `closed` | `reason` | `left`, `expired`, `shutdown`, `replaced` (outra aba entrou com o mesmo token) |

`LobbyView`: `code`, `phase`, `host` (quem faz as vezes de dono agora), `mapId`, `captain`,
`players` (`id`, `name`, `connected`) e `agents` (`owner` = quem pegou, `controller` = quem joga
com ele agora, `points`). Cada leva tem `seq` uma maior que a anterior; leva que pula a sequência
faz o cliente pedir `resync`. Quem o servidor espera sai do estado: `pendingAnswer(state, lobby)`.

### Regras da sala (`server/room.ts`)

- Dono da sala: quem criou. Se ele **cair**, o primeiro conectado faz as vezes até ele voltar; se
  ele **sair**, o próximo vira o dono.
- Cada agente tem um dono. Quem cai continua dono, mas quem joga com o agente (`controller`) passa
  a ser o dono da sala (ou outro conectado). Ao voltar com o token, recebe `welcome`, `lobby` e
  `snapshot` e volta a jogar com os seus. Quem sai de vez deixa os agentes com o dono da sala.
- Gente nova não entra com a partida andando (`in-progress`); só quem volta com o token.
- Numa espera do motor, só vale a intenção esperada, de quem joga com `waitingAgent` agora; se esse
  jogador cai, a espera passa para o novo controller (na corrida, ele corre de novo do começo).
- O último a sair de vez fecha a sala na hora. Sala sem ninguém conectado fecha depois de
  `ROOM_IDLE_MINUTES` (15) na partida, ou 2 minutos na sala de espera.

### Cliente (`NetClient`, `NetService`)

- Guarda `{ code, token, name }` em `localStorage['ibama.net.sessao']`; `resume()` volta para a
  sala (depois de recarregar a página ou fechar a aba).
- Conexão caiu sem querer: reconecta com recuo (0,5 s dobrando até 10 s) e entra de novo com o
  token; o servidor manda `snapshot`. O que for mandado sem conexão espera e sai depois do
  `welcome`. `ping` a cada 10 s; três sem resposta, reconecta.
- `error` e `closed` (menos `replaced`) param a reconexão e apagam o token.
- `NetService` (signals): `status`, `session`, `lobby`, `state` (o snapshot com as levas
  aplicadas), `rolled`, `myAgents`, `isHost`, `lastError`, `closedReason`…; `onActions`,
  `onSnapshot`, `onRejected` para a tela; `configure(url)` para o servidor online.
- URL do servidor: a mesma origem da página (`ws://<host>/ws`, ou `wss://` em HTTPS), ou a
  configurada no campo **Servidor** do "Jogar junto" (`localStorage['ibama.servidor']`; aceita
  `wss://host/ws`, `https://host` ou só `host`).

### Telas

1. **Tela inicial** (`screens/start`): **Jogar junto** abre `ui/coop-entry`: o nome (lembrado),
   **Criar sala** (com a fase marcada), **Entrar numa sala** (código), **Voltar para a sala** (se
   há sessão guardada) e, embaixo, o campo **Servidor**. Se a página não está sendo servida pelo
   servidor do jogo (GitHub Pages, `ng serve`) e nada está configurado, o painel explica o que
   fazer. Os erros aparecem em linguagem de gente.
2. **Sala de espera** (`#/lobby/<mapa>?sala=<código>`): `ui/room-panel` com o código grande,
   **Copiar convite** (`<origem>/#/?sala=<código>`), os jogadores e **Sair da sala**; cada agente
   tem **Pegar/Soltar**, a **Ficha** (`ui/loadout-sheet`, editável só por quem joga com ele) e, para
   o dono, **Tornar Capitão**. O dono vê **Começar missão**; os outros, "Esperando <dono> começar".
3. **Partida** (`#/jogo/<mapa>?sala=<código>`): ao chegar o `snapshot`, todos vão para lá. A tela
   lê tudo do `NetService` (pelo `OnlineMatch`); aberta sem conexão (recarregou), chama `resume()`.
   - **A abertura da missão** aparece para cada um no começo; a vez começa quando ela fecha.
   - **De quem é a vez:** só quem joga com o agente da vez age (rola, anda, vê as ferramentas e os
     menus). Os outros assistem: as levas animam igual (os dados de movimento e os d20 da porta,
     da percepção e da abordagem caem nos mesmos valores), a câmera segue e o `turn-banner` diz
     "Vez de Davi (Bia)"; os retratos mostram quem joga com cada agente.
   - **Quem assiste a conversa** vê o painel do interrogatório só de leitura (a pergunta feita e a
     resposta, sem os cartões nem o Encerrar). **Cabine do avião** e **corrida** são de quem está
     lá: os outros veem "Vez de Iara (Bia): dentro do avião" ou "Esperando Bia terminar a corrida
     (Iara persegue o Piloto)", a câmera no suspeito, e o resultado quando chega.
   - **Esperas do motor:** se o agente esperado é meu, abre o "Perseguir?", a escolha de alvo ou a
     corrida; senão, o aviso "Esperando <nome> …".
   - **Local de cada um:** menus, pausa (não pausa os outros), zoom, lousa das lições, fichas de
     teste. No menu de pausa online não há Saves, Recomeçar nem Debug; "Sair" vira **Sair da sala**.
   - **Conexão:** caiu, a faixa "Reconectando…" e os controles travam; voltou, o `snapshot`
     redesenha (inclusive no meio de uma conversa). Quem cai, volta ou sai aparece no telegrama.
     Sala encerrada: o aviso com **Voltar ao início**, e a tela inicial explica o porquê.

## Jogar em rede local (passo a passo)

Precisa de um computador com [Node.js](https://nodejs.org) 22 ou mais novo e todos os aparelhos
na **mesma rede Wi-Fi**.

1. No computador, abra um terminal na pasta do jogo e rode (a primeira vez demora):
   ```sh
   npm install
   npm run build
   npm run server:start
   ```
2. O terminal mostra os endereços, por exemplo:
   ```
   Servidor do Jogo do Ibama na porta 8080
     neste computador: http://localhost:8080
     na rede local (os outros jogadores abrem):
       http://192.168.0.12:8080
   ```
3. Nos outros aparelhos (celular, tablet, outro computador), abra o endereço da rede local no
   navegador. No próprio computador, `http://localhost:8080`.
4. Todos escolhem a fase e tocam em **Jogar junto**. Um cria a sala e fala o código; os outros
   entram com ele. Cada um pega um agente; o dono toca em **Começar missão**.
5. Para parar o servidor, `Ctrl+C` no terminal (a sala fecha para todos).

Não abriu nos outros aparelhos? Confira se estão na mesma rede e se o firewall do computador
deixa o Node aceitar conexões na porta 8080. Porta ocupada: `PORT=8081 npm run server:start`.

## Publicar online

O `Dockerfile` da raiz monta o jogo e o servidor (`npm run build && npm run server:build`) e roda
só `node dist/server/main.cjs` na porta `PORT` (8080). Qualquer serviço que rode um contêiner e
aceite WebSocket serve (Fly.io, Render, Railway, uma VPS); o TLS fica com o serviço (`https://` e
`wss://`). Quem abre a página pelo próprio servidor publicado não configura nada.

Para a **página do GitHub Pages** jogar com esse servidor:

1. No servidor, libere a origem do Pages: `ALLOWED_ORIGINS=https://<usuario>.github.io`.
2. Atrás do proxy do serviço, ligue `TRUST_PROXY=1` (o limite de conexões por endereço passa a
   olhar o `X-Forwarded-For`).
3. Cada jogador, no "Jogar junto" da página do Pages, abre **Servidor** e escreve o endereço
   (`meu-servidor.exemplo`); fica guardado no aparelho.

As salas ficam na memória: um servidor só (sem réplicas), e reiniciar fecha as salas.

Variáveis do servidor: `PORT` (8080), `HOST` (0.0.0.0), `STATIC_DIR` (`dist/ibama-game/browser`),
`ALLOWED_ORIGINS` (vírgulas; `*` = qualquer; sem ela, só a mesma origem e clientes sem `Origin`),
`MAX_ROOMS` (200), `MAX_CONNECTIONS` (600), `MAX_CONNECTIONS_PER_IP` (20; 0 = sem limite),
`ROOM_IDLE_MINUTES` (15), `TRUST_PROXY`, `DEFAULT_MAP` (aeroporto). Só para testes: `TEST_CASE`
(as partidas começam num caso de teste) e `TEST_SEED` (dados previsíveis). Saúde: `GET /saude`.

Proteções: mensagem acima de 16 KiB derruba a conexão; JSON inválido, tipo desconhecido ou campo
fora do formato volta `rejected`; até 30 mensagens por segundo por conexão; heartbeat a cada 15 s;
o estático não sai da pasta do build; um erro inesperado ao tratar uma mensagem é registrado e
não derruba o servidor.

## Como testar

```sh
npm test            # tsc do servidor sem DOM + specs do servidor + ng test (o jogo)
npm run e2e:coop    # ponta a ponta: build, servidor e 2 e depois 3 navegadores (30 a 45 min)
```

- `npm run test:server`: a sala e o hub (puros), a integração (sobe o servidor numa porta livre e
  joga com três `NetClient`) e um cliente hostil (lixo, mensagem gigante, enxurrada, intenção de
  quem não pode, token alheio, erro inesperado).
- `tools/e2e-coop.mjs` (`node tools/e2e-coop.mjs` com o build pronto; `ONLY=2` ou `ONLY=3`,
  `HEADED=1`, `PORT`, `OUT`): sobe o servidor com `TEST_SEED` e joga pela interface de verdade
  (Chromium do Playwright, WebGL pelo swiftshader): tela inicial → Jogar junto → criar e entrar com
  o código → pegar os agentes → começar → a abertura em todos → cada um joga a própria vez (rolar,
  andar, passar), quem não está na vez não age, os mesmos dados em quem assiste → o turno inimigo
  em todos → recarregar a página no meio → fechar a aba (os agentes passam para outro, o aviso
  aparece) e voltar → Sair da sala (2 jogadores) / o servidor desliga e a sala fechada leva à tela
  inicial com a mensagem (3 jogadores). Os gestos são cliques nos `data-testid` e no tabuleiro; para
  conferir, a tela publica leituras em `window.__ibama.jogo` só com `localStorage['ibama.e2e']`
  igual a `'1'` (`game/e2e-probe.ts`). Sai com código ≠ 0 se algo falhar; capturas em `e2e-out/`.
  Não entra no `npm test` (precisa do Playwright e leva minutos). Sem GPU, a página fica ocupada
  com a câmera e um toque às vezes se perde: o roteiro tenta de novo onde isso já aconteceu;
  `VERBOSE=1` mostra o que estava por cima de um botão que não respondeu.

## O que ainda falta

- **Perseguição pela interface no e2e:** a abordagem, o "Perseguir?" e a corrida em rede estão
  cobertos pela integração do servidor (`server/integration.spec.ts`), mas não pelo roteiro de
  navegador (a corrida no swiftshader leva minutos). Os d20 da porta e da percepção em quem assiste
  vêm da mesma ação (spec em `match-flow.spec.ts`), mas o roteiro de navegador não passa por eles.
- **Quem assiste a corrida** não vê o Modo Corrida, só o aviso, a câmera no suspeito e o
  resultado. **A cabine do avião** é só de quem entrou.
- **Servidor padrão do build do GitHub Pages:** hoje cada jogador escreve o endereço uma vez.
- **Sala de espera:** sem "expulsar" nem "pronto"; a ficha da sala não mostra habilidades e
  perícias da classe; um QR code do convite ajudaria no celular.
- **Salas em memória:** um servidor só; reiniciar fecha as partidas.
- Online, enquanto o dono de um agente não chegou, outro jogador joga com ele e pode rolar por ele.

## Ideias para o cooperativo

- Testes de percepção e pistas **só para quem viu**: a equipe precisa conversar.
- Assistir a corrida de outro jogador ao vivo (as posições a cada passo).
