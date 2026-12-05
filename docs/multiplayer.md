# Multiplayer cooperativo

O jogo vai ganhar um modo **cooperativo para até 3 jogadores**: cada jogador controla um ou
mais agentes (Helena, Davi, Iara) contra os inimigos da IA. Não haverá modo versus.

## Decisões

- **Conexão:** um servidor Node com WebSocket. Rodando no notebook de alguém, ele é o modo
  de **rede local** (os outros abrem `http://<ip-do-notebook>:<porta>`); publicado num
  serviço, é o modo **online**. O código é o mesmo.
  - **Bluetooth** está descartado: navegadores não conversam entre si por Bluetooth.
  - Na rede local, o servidor também serve o build (`dist/`): a página do GitHub Pages é
    HTTPS e o navegador bloqueia `ws://192.168…` vindo dela.
- **Quem manda é o servidor.** Ele guarda o estado da sala, confere cada ação (é a vez
  desse jogador? o movimento é válido?), **sorteia os dados** e transmite a ação já com o
  resultado. Os clientes aplicam a mesma ação no mesmo motor e só animam.
- **Primeiro calcula, depois anima.** Nenhuma regra pode depender de animação ou relógio.

## Motor (`src/app/game/engine/`)

`GameState` é o estado compartilhado (serializável em JSON) e `GameAction`, as ações que o
mudam. `validateAction` diz se a ação vale; `applyAction` aplica, sem efeito colateral. No
componente (`game-screen.ts`) tudo passa por `dispatch`, a única entrada do estado.

Um módulo por sistema, reaproveitando as regras puras que já existiam (`enemies.ts`, `hex.ts`…):

| Módulo | O que tem |
|---|---|
| `state.ts` | `GameState`, estado inicial, `World` (o mapa) e auxiliares |
| `turn.ts` | ciclo do turno: rolagem, andar, gastar movimento, passar a vez |
| `enemy-turn.ts` | inimigos: patrulha, avistar, fuga, fim da rodada |
| `group.ts` | grupo: agrupar (com o Comando), desagrupar, andar em fila, troca de vagas |
| `doors.ts` | portas: abrir, destrancar (Gazua), arrombar (com dano) e a reação do cômodo |
| `approach.ts` | abordagem: faixas do agente, prévia e o teste de fuga de cada suspeito |
| `evidence.ts` | investigação: percepção, achados (arma, GPS, rádio), a chave do avião |
| `talk.ts` | interrogatório: a conversa aberta, cada pergunta, a caderneta, pistas e comparsas |
| `fire.ts` | queima (quem vê o fogo entra em alerta) e o fim da operação |
| `chase.ts` | perseguição: a oferta ("Perseguir?"), a escolha de alvo, a iniciativa, a rota travada e o resultado da corrida; a voz de prisão |
| `enemy-step.ts` | o laço do turno inimigo (e da voz de prisão): `planEnemyStep` diz o próximo passo |
| `setup.ts` | montagem pura da partida: `GameState` inicial e `MatchWorld` a partir do mapa e da escalação |
| `intent.ts` | intenções do jogador (sem dado sorteado) e `resolveIntent`, que vira ações resolvidas |
| `index.ts` | junta tudo: `GameAction`, `validateAction`, `applyAction` |

Como já funciona:

- **Rolagem:** os dados de movimento são sorteados **antes** da animação (o `app-d4` recebe o
  valor em `value` e só cai nele). A ação leva só os dados: o motor soma vigor, grupo e
  Liderança, porque a escalação (atributos de cada agente e o Capitão) faz parte do estado.
- **Grupo:** o motor guarda quem está agrupado, a fila e quantas vezes o Comando foi usado no
  turno. Agrupar, andar com os companheiros seguindo o rastro do líder e a troca de vagas no
  começo e no fim da vez viram ações resolvidas (`planRally`, `planMove`, `planReline`), com
  o custo do Comando decidido pelo motor.
- **Portas:** o estado de cada porta e o bônus de intimidação do arrombamento estão no motor.
  A ação leva o d20 já sorteado (`planDoor`) e o resultado sai de `doorOutcome`, igual para
  todos; a tela aplica a ação na hora em que o resultado aparece (o empurrão, o "destrancou",
  o impacto do chute). No arrombamento, `planBreakIn` acha o cômodo do outro lado e rola o
  d20 de cada inimigo; a cena só mostra, um por um.
- **Abordagem:** as faixas (rendição, rolagem, fuga) saem do motor (`approachZonesFor`), com
  intimidação, grupo, Liderança e o bônus do arrombamento; a prévia do tablet é
  `approachPreview`, e `planApproach` rola o teste de fuga de cada um e decide quem se rende e
  quem corre. Quem vai correr abre a voz de prisão (`arrest`, ver **Perseguição**).
- **Investigação:** o que a equipe percebeu, quem já rolou percepção onde, o que foi achado,
  a chave do avião e quem a viu e deixou no quadro estão no motor. O d20 da percepção vem
  sorteado na ação (`planNotice`) e a ficha cai nele; pegar um achado ou a chave e deixar a
  chave no quadro são ações (`take`, `leaveKey`). As etapas da cabine do avião (chegar, abrir,
  dentro, sair) são fluxo de tela de quem entrou e ficam no componente.
- **Interrogatório:** a conversa aberta é uma sessão no estado (`talk`). Cada pergunta leva o
  d20 escondido e o sorteio da fala (`planAsk`); a resposta sai de `askResult`, igual para
  todos, e o motor guarda a memória do suspeito, as falas já usadas, a nota da caderneta, a
  pista e o esconderijo entregue. Ao encerrar (`planEndTalk`), o abalado passa e o comparsa
  entregue aparece no hexágono livre mais perto.
- **Queima e fim:** o que já queima e se a operação acabou estão no motor; `planBurn` decide
  quem vigia perto e vê as chamas. A confirmação e o relatório são tela.
- **Mapa:** o `World` que o motor recebe tem só o que é fixo no mapa (área, paredes, carga,
  estruturas, as portas do mapa e se ele tem Modo Corrida). O que muda na partida (as portas
  fechadas) sai do estado, com `sightBlockers` e `solidOf`. O telhado que esconde quem está
  dentro de uma estrutura também é regra do motor (`underRoof`, com `game/structure.ts`, sem
  three.js): debaixo dele ninguém vê o suspeito arrancar.
- **Turno inimigo:** cada inimigo que age vira **uma** ação já resolvida (`planPatrolAct`,
  `planFleeAct`): o caminho inteiro, em que passo avistou alguém e se fugiu do mapa. O cone de
  visão na tela segue o passo animado (`enemyView`), não o estado. Quem já foi avistado na
  partida (`spottedAgents`) também é do motor.
- **Laço do turno inimigo:** o turno inimigo é uma sessão no estado (`enemyTurn`: quem já agiu,
  quem já foi atrás de alguém, a escolha de alvo aberta). `planEnemyStep(state, world, rng)` diz
  o próximo passo, já resolvido: a escolha de alvo do começo, depois cada inimigo na ordem (o
  parado só olha, quem patrulha anda, quem está em alerta ganha o carimbo "Perseguir?" ou foge)
  e, no fim, `endEnemyTurn`. Quem conduz (a tela no solo, o servidor no cooperativo) só repete
  planeja → aplica → anima até o motor devolver `null`; aí ou acabou, ou ele espera um jogador
  (`waitingFor`: `alvo`, `oferta` ou `corrida`) e a resposta volta como ação (`pickTarget`,
  `pickChaser`, `chaseResult`). A tela abre o turno com `startEnemyTurn` e conduz o laço em
  `runEnemySteps`; a voz de prisão passa pelo mesmo laço.
- **Perseguição:** a perseguição aberta é uma sessão no estado (`chase`), serializável: quem
  foge, de onde veio (turno, escolha de alvo, voz de prisão), em que pé está (`oferta`,
  `iniciativa`, `corrida`, `solto`), quem vai, o d20 da iniciativa e a pista da corrida (o
  caminho do agente até ele e a rota de fuga travada). A iniciativa vem sorteada na ação
  (`chaseInitiative`, de `planInitiative`), já com a rota travada se ele arrancou. O reflexo da
  corrida (`runner*.ts`) roda **no cliente de quem corre**, com os dados dele (o gás, o tropeço
  do suspeito); só o resultado viaja: `chaseResult` com agarrou ou fugiu e onde cada um parou,
  como índice na pista. O motor confere o que dá (é a corrida aberta, as posições cabem na
  pista, quem fugiu chegou ao fim) e aplica: agarrado se rende abalado, virado para quem pegou;
  quem fugiu por uma rota que chega à borda sai do mapa. Quem já correu na rodada
  (`ranThisRound`), quem foi agarrado (`caughtThisRound`) e o fim do turno inimigo
  (`endEnemyTurn`: o abalado passa, menos para o agarrado na rodada) também são do motor.
- **Voz de prisão:** a abordagem abre a sessão `arrest` (quem abordou, onde, o alcance do grito
  e quem fugiu, o mais perto primeiro). Para cada um, `planEnemyStep` marca que ele correu,
  oferece a perseguição a quem abordou e, se ele hesitar, a cada reforço no alcance do grito
  (`arrestQueue`); ninguém foi, ele foge. No fim, `endArrest`. Enquanto uma perseguição, a voz de
  prisão ou o turno inimigo está aberto, o motor recusa as outras ações da partida.
- **Save:** o save é o estado do motor inteiro (`SaveState.core`) mais a escalação; ao carregar,
  `restoreCore` só refaz o que sai da escalação e o que é do meio de uma vez (a conversa, o turno
  inimigo, a voz de prisão e a perseguição, que nunca ficam pela metade num save). Estado novo no
  `GameState` entra no save sem mexer em nada.
- **Sorteio:** quem vagueia sorteia o destino com o `rng` da partida, e o destino viaja na ação.
- **Casos de teste:** o menu de debug monta o estado inicial do caso (`testCaseState`) em vez de
  mexer nos inimigos por fora do motor; a perseguição já correndo sai de `runningChase`.

## Ordem do trabalho

O refactor do `game-screen.ts` **é** a migração para o motor: as regras e o estado de cada
sistema vão para `engine/`, e o componente fica só com câmera, animação, som e menus. O
servidor vem depois, quando o jogo inteiro rodar no motor.

1. ~~Dados decididos antes da animação.~~
2. ~~Motor do ciclo do turno.~~
3. ~~Turno inimigo e visão.~~
4. ~~Grupo (agrupar, fila, Comando).~~
5. ~~Portas (e o `World` só com o que é fixo no mapa).~~
6. ~~Abordagem e rendição.~~
7. ~~Percepção, móveis e avião/chaves.~~
8. ~~Interrogatório.~~
9. ~~Queima e fim da operação.~~
10. ~~Perseguição (o reflexo da corrida fica no cliente de quem corre); o laço do turno inimigo
    vai inteiro para o motor.~~
11. **Servidor** (`server/`): Node + `ws`, salas com código curto, dono de cada agente (o dono
    da sala fica com os que sobrarem), reconexão, e o build servido junto. Rodando local é o
    modo de rede local; publicado, o online (`wss://`). Ver **Servidor e rede** abaixo.
12. ~~**Tela do jogo online**: o solo e o cooperativo pelo mesmo caminho (intenção → condutor →
    levas → animação), ver **Tela do jogo** abaixo.~~

## Servidor e rede

Tudo o que é regra continua no motor; o servidor só guarda a sala, confere o dono e a vez,
**sorteia** e transmite. O cliente nunca sorteia: ele manda uma **intenção** e recebe as ações já
resolvidas, que aplica com `applyAction` e anima.

| Onde | O que tem |
|---|---|
| `src/app/game/engine/intent.ts` | `GameIntent`, `resolveIntent`, `resolveEnemyStep`, `intentAgent`, `intentWaitProblem`, `intentTurnProblem`, `waitingAgent`, `moveReach`/`movePath` |
| `src/app/game/engine/setup.ts` | `setupMatch`, `buildWorld`, `initialMatchState`, `MatchWorld`, `pointsProblem` |
| `src/app/game/net/protocol.ts` | mensagens (tipos), `PROTOCOL_VERSION`, validação (`parseClientMessage`, `parseServerMessage`), `pendingAnswer` |
| `src/app/game/net/net-client.ts` | `NetClient`: cliente puro (socket, armazenamento e relógio injetados) |
| `src/app/game/net/net.service.ts` | `NetService`: casca Angular com signals (a tela do jogo online e a sala de espera) |
| `src/app/game/net/net.service.ts` | `NetService`: casca Angular com signals (usada pela sala de espera) |
| `src/app/game/coop-room.ts` | o que a sala de espera mostra (`roomModel`), para onde ir (`coopTarget`), textos de erro |
| `src/app/ui/coop-entry`, `ui/room-panel`, `ui/loadout-sheet` | "Jogar junto", cabeçalho da sala, ficha da sala |
| `src/app/game/net/server-url.ts` | `serverUrl`: a URL do WebSocket (mesma origem, ou a configurada) |
| `server/room.ts` | `Room`: sala de espera e partida, pura (mensagem entra, `Out[]` sai); conduz os passos do motor |
| `server/hub.ts` | `Hub`: as salas, o código, a validação do que chega, a expiração |
| `server/testing.ts` | só para os testes: `chaseSetup` (mapa de teste com Modo Corrida e o suspeito posto) e `maxRng` |
| `server/server.ts`, `static.ts`, `main.ts` | HTTP + WebSocket, arquivos do build, variáveis de ambiente |

`maps.ts` deixou de importar o 3D: o catálogo dos modelos (`MODELS`, `ModelDef`, `METER`) mora em
`model-catalog.ts` (o `character-model.ts` reexporta) e `CoverKind` mora em `maps.ts` (o
`scenery.ts` reexporta). O `tsc -p server/tsconfig.json` roda **sem** a biblioteca do DOM: se o
motor, o protocolo ou os mapas passarem a puxar DOM, o teste do servidor quebra.

### Montagem da partida (`setup.ts`)

```ts
setupMatch({ mapId, points?, captain? }): { state: GameState; world: MatchWorld } | { error: string }
buildWorld(map: GameMap): MatchWorld
initialMatchState(map, points = {}, captain = null): GameState
loadoutFromPoints(id, points, captain): Loadout   // base da classe + pontos (como RosterService.loadout)
pointsProblem(points, base?): string | null        // a ficha vale?
```

É o mesmo que `initialCore()`/`initialEnemies()`/`initialDoors()` do `game-screen.ts` (equipe na
ordem `TEAM` = Helena, Davi, Iara; largadas do mapa; `spawnEnemy`; `spawnDoors`). A escalação
viaja como os **pontos da ficha** de cada agente (`Stats`), não como atributos prontos: o motor
soma a base da classe, que depende do Capitão. `MatchWorld` é o `World` do motor mais o que as
intenções conferem: `mapId`, `burnables`, `hidden`, `keyPanel`, `objectives`. A tela ainda usa a
montagem dela; trocar por `setupMatch` é um passo à parte.

### Intenções (`intent.ts`)

```ts
resolveIntent(state, world: MatchWorld, intent: GameIntent, rng):
  { actions: GameAction[]; enemyTurn: boolean } | { error: string }
resolveEnemyStep(state, world, rng): IntentResult | null  // um passo do motor (voz de prisão / turno inimigo)
intentWaitProblem(state, intent): string | null           // a intenção cabe no que o motor está fazendo?
intentAgent(state, intent): string                        // o agente cujo controller pode mandá-la
intentTurnProblem(intent, rolled: boolean): string | null // antes de rolar só vale `roll`; rolar, uma vez
waitingAgent(state): string | null                        // de que agente o motor espera a resposta
CHASE_INTENT_FOR: Record<EnemyWait, 'pickChaser' | 'pickTarget' | 'chaseResult'>
```

`resolveIntent` reproduz o gesto da tela, na mesma ordem de `dispatch`, e confere cada ação no
estado em que ela vale (o servidor confere de novo ao aplicar). Não olha o dono nem a fase: isso é
`intentAgent` e `intentTurnProblem` (quem conduz guarda o `rolled`). Com `state.over`, nada vale;
com uma conversa aberta, só `ask` e `endTalk`; com o turno inimigo, a voz de prisão ou uma
perseguição aberta, só a resposta à espera (`intentWaitProblem`, ver abaixo).

| Intenção | Campos | Ações (em ordem) |
|---|---|---|
| `roll` | — | `reline` (agrupado: quem joga vai para a frente) e `roll` (2d4 sorteado aqui) |
| `move` | `to` | `spot` de quem avistou no caminho, `move` (caminho mais curto, o alcance da tela), `notice` |
| `rally` | `at` | `spot`, `rally`, `notice` |
| `ungroup` | — | `ungroup` |
| `door` | `door` (`hexKey`), `action` (`abrir`/`pick`/`arrombar`) | `door`; se o chute abriu, `breakIn`; se abriu, `spot` |
| `approach` | — | `approach`. Se alguém correu, ela abre a voz de prisão (`arrest`) e para aí: o resto vem em passos do motor, e o último (`endArrest`) traz o fim da vez. Se ninguém correu, o fim da vez vem junto |
| `startTalk` | `enemy` | `startTalk` |
| `ask` | `key` | `ask` (d20 escondido e sorteio da fala aqui) |
| `endTalk` | — | `endTalk` (com o lugar do comparsa entregue) e o `spot` de quem já o enxerga |
| `inspectPlane` | — | `noteClue` (avião trancado), se ainda não anotado; senão nada |
| `enterPlane` | — | `move` de custo 0 até a porta do avião, `spot`, `notice` da cabine |
| `take` | `item` (achado, `KEY_PANEL_ID` ou peça da cabine) | `take` |
| `leaveKey` | — | `leaveKey` |
| `burn` | `target` | `burn` e o fim da vez |
| `endTurn` | — | `reline` (quem jogou vai para o fim) e `nextAgent`, ou `enemyTurn: true` |
| `endOperation` | — | `endOperation` (só com os objetivos que liberam o fim) |
| `pickChaser` | `agent` (um dos oferecidos) ou `null` | `pickChaser` (responde ao "Perseguir?": `null` deixa ir) |
| `pickTarget` | `enemy` (um da escolha) ou `null` | `pickTarget` (o agente vem da escolha aberta) |
| `chaseResult` | `result` (`agarrou`/`fugiu`), `agentAt`, `enemyAt` | `chaseResult` (o reflexo da corrida, do cliente de quem corre) |

"O fim da vez" é o mesmo do `endTurn`. Ficaram de fora, de propósito, as ações que o jogador não
dispara: `place`/`setActive` (casos de teste), `enemyCaught`, e as que o motor mesmo resolve no
turno inimigo e na voz de prisão (`startEnemyTurn`, `enemyPatrol`, `enemyFlee`, `enemyRan`,
`chaseTargets`, `chaseOffer`, `chaseInitiative`, `endArrest`, `endEnemyTurn`).

**Passos do motor:** `resolveEnemyStep` é **um** passo de `planEnemyStep` já conferido, como
uma leva; `null` quando não há o que fazer (nenhuma sessão aberta, ou o motor espera um jogador).
Quem conduz faz o mesmo que a tela em `runEnemySteps`:

```
res = resolveIntent(...)            // aplica res.actions
loop:
  if res.enemyTurn: aplica [startEnemyTurn]
  res = resolveEnemyStep(...)       // null: acabou ou espera alguém (waitingFor)
  aplica res.actions
```

O passo que fecha a sessão traz o que a tela faz logo depois: `endArrest` vem com o fim da vez de
quem abordou (e pode devolver `enemyTurn: true`, se ele era o último da ordem); `endEnemyTurn` vem
com `nextAgent`. Tudo o que o laço precisa está no estado (as sessões `arrest`, `enemyTurn` e
`chase`): ele pode parar numa espera e retomar depois, de qualquer lugar.

**Esperas** (`waitingFor(state)` → `waitingAgent(state)` → a intenção de `CHASE_INTENT_FOR`):

| Espera | Quando | Quem responde (o controller deste agente) | Intenção |
|---|---|---|---|
| `oferta` | o carimbo "Perseguir?" (voz de prisão ou turno inimigo, nos mapas com Modo Corrida) | o oferecido mais perto do suspeito (`chase.offers[0]`); ele decide pela equipe: escolhe qualquer oferecido (inclusive o agente de outro jogador, que então corre) ou deixa ir. Na voz de prisão a oferta é de um só (quem abordou, depois cada reforço) | `pickChaser` |
| `alvo` | começo do turno inimigo: um agente no raio de dois ou mais que vão correr | o agente da escolha (`enemyTurn.target.agent`) | `pickTarget` |
| `corrida` | a iniciativa passou: a corrida roda no cliente | quem corre (`chase.agent`) | `chaseResult` |

As intenções de perseguição não dependem da vez nem da rolagem (`intentTurnProblem` devolve
`null`): no turno inimigo ninguém está na vez. A iniciativa (o d20) não é intenção: o motor sorteia
num passo (`chaseInitiative`) logo depois de `pickChaser`/`pickTarget`. O `chaseResult` é conferido
pelo motor no que dá (a corrida aberta, `0 <= agentAt < enemyAt <= fim da pista`, quem fugiu chega
ao fim); a corrida em si não dá para conferir, é a palavra do cliente de quem corre.

Diferenças conscientes em relação à tela:

- **Avistamento no caminho:** o motor confere a visão com todos dando o passo `i` juntos; a tela (que agora só anima a leva) mostra cada avistamento quando o agente chega ao passo dele. Para um agente só é igual; em grupo, pode mudar quem é visto antes.
- **Fim da vez dentro da intenção:** queimar já termina a vez (a tela faz o mesmo depois da
  animação); abordar termina com a voz de prisão (no passo `endArrest`, ou na hora se ninguém
  correu). Encerrar a conversa não termina (`INTERROGATION_RULES.endsTurn` é `false`; se mudar,
  acrescente o fim da vez em `endTalk`).

### Protocolo (`net/protocol.ts`)

JSON por WebSocket em `/ws`, um objeto por mensagem, com o tipo em `t`. `PROTOCOL_VERSION` (hoje
`1`) vai em `create`/`join`; versão diferente recebe `error` `version`. Mensagem do cliente: até
16 KiB (`MAX_CLIENT_MESSAGE`; o `ws` corta antes, com `maxPayload`), validada campo a campo e
remontada só com os campos conhecidos. Até 3 jogadores por sala (`MAX_PLAYERS`); código de 4
letras de `ROOM_CODE_ALPHABET` (sem 0/O/1/I/L; o digitado é normalizado por `normalizeRoomCode`).

Cliente → servidor:

| `t` | Campos | Quem / quando |
|---|---|---|
| `create` | `v`, `name`, `mapId?` | sem sala: cria e vira o dono |
| `join` | `v`, `code`, `name`, `token?` | sem sala: entra; com `token`, volta no lugar de antes |
| `pick` / `release` | `agent` | espera: pega um agente livre / solta um seu |
| `loadout` | `agent`, `points` (`Stats`) | espera: quem joga com o agente; a ficha tem de valer (`pointsProblem`) |
| `captain` | `agent` ou `null` | espera: dono da sala |
| `map` | `mapId` | espera: dono da sala |
| `start` | — | espera: dono da sala; os agentes sem dono ficam com ele |
| `intent` | `id`, `intent` (`GameIntent`) | partida: quem joga com o agente da vez; numa espera do motor, só a resposta, de quem joga com `waitingAgent` |
| `resync` | — | qualquer hora: devolve `snapshot` (ou `lobby` na espera) |
| `leave` | — | sai de vez (o token deixa de valer) |
| `ping` | `at` | qualquer hora: devolve `pong` com o mesmo `at` |

Servidor → cliente:

| `t` | Campos | Quando |
|---|---|---|
| `welcome` | `v`, `code`, `playerId`, `token` | entrou (ou voltou): guarde o token |
| `lobby` | `lobby` (`LobbyView`) | a sala mudou (entrou, saiu, caiu, pegou, ficha, Capitão, mapa, começou) |
| `snapshot` | `seq`, `mapId`, `state`, `rolled` | começou a partida, voltou, ou pediu `resync` |
| `actions` | `seq`, `actions`, `cause`, `rolled` | uma leva resolvida; `cause`: `{ kind: 'intent', player, id, intent }` ou `{ kind: 'enemyTurn' }` (um passo do motor: turno inimigo **ou voz de prisão**) |
| `rejected` | `reason`, `ref?`, `id?` | a mensagem (ou a intenção `id`) não valeu; a partida segue |
| `error` | `code`, `reason` | não entrou: `version`, `room-not-found`, `room-full`, `in-progress`, `server-full` |
| `presence` | `player`, `connected` | alguém caiu ou voltou |
| `closed` | `reason` | `left`, `expired`, `shutdown`, ou `replaced` (outra conexão entrou com o mesmo token) |
| `pong` | `at` | resposta ao `ping` |

`LobbyView`: `code`, `phase` (`lobby`/`playing`), `host` (quem faz as vezes de dono agora),
`mapId`, `captain`, `players` (`id`, `name`, `connected`, na ordem de entrada) e `agents` (para
`helena`, `davi`, `iara`: `owner` = quem pegou, `controller` = quem joga com ele agora, `points`).

Sequência: cada leva `actions` tem `seq` uma maior que a anterior; o `snapshot` diz em que `seq`
o estado está. Uma intenção gera uma leva (pode ser vazia: o `endTurn` do último agente). Depois
dela vêm os passos do motor, **uma leva por passo** (`cause.kind === 'enemyTurn'`), na hora e em
ordem: o começo do turno inimigo é uma leva só com `startEnemyTurn`; cada inimigo que age é uma
leva (`enemyPatrol` ou `enemyFlee`; `chaseOffer`/`chaseTargets`; `chaseInitiative`); na voz de
prisão, `enemyRan` e depois a oferta ou a fuga de cada um; o fim é `[endArrest, (reline), nextAgent]`
ou `[endEnemyTurn, nextAgent]`. Assim a tela anima leva por leva (uma fila: anima a leva, depois
a próxima), sem ter de cortar o turno inteiro. Se o motor espera um jogador, as levas param ali e
voltam depois da leva da resposta. `rolled` diz se o agente da vez já rolou (a tela usa para
saber se mostra os dados ou o movimento).

**Quem o servidor espera:** não há mensagem própria; sai do estado e da sala com
`pendingAnswer(state, lobby)` (`net/protocol.ts`, puro): `{ wait, agent, player }` ou `null`.
Quem é o `player` mostra o carimbo, a escolha de alvo ou a corrida e manda a intenção de
`CHASE_INTENT_FOR[wait]`; os outros assistem. Vale igual depois de um `snapshot` (quem volta no
meio de uma espera ou de uma corrida vê a mesma coisa: as sessões `chase`/`enemyTurn`/`arrest`
estão no `GameState`).

Regras da sala (`server/room.ts`):

- Dono da sala: quem criou. Se ele **cair**, o primeiro conectado (na ordem de entrada) faz as
  vezes até ele voltar; se ele **sair** (`leave`), o próximo vira o dono.
- Cada agente tem um dono (quem pegou). Quem cai continua dono, mas quem joga com o agente
  (`controller`) passa a ser o dono da sala; se ele também caiu, outro conectado. Ao voltar com
  o token, recebe `welcome`, `lobby` e `snapshot` e volta a jogar com os seus.
- Gente nova não entra com a partida andando (`in-progress`); só quem volta com o token.
- Depois de cada intenção a sala conduz os passos do motor (`conductIntent` em `engine/conductor.ts`: `resolveEnemyStep` em
  laço, no máximo 500 por vez) até ele parar. Numa espera, só vale a intenção esperada, de quem
  joga com `waitingAgent` agora (as outras voltam `rejected`: `esperando o "Perseguir?" de helena
  (Ana)`, `quem responde é helena (Ana)`). Se esse jogador cai, o agente passa a outro pelas regras
  acima e a espera continua valendo para o novo controller (numa `corrida`, o novo controller
  corre de novo, do começo da pista, que está no estado). Ninguém responde, a partida espera (a
  sala só fecha se todos caírem por `ROOM_IDLE_MINUTES`).
- Os testes trocam a montagem da partida (`RoomOptions.setupMatch`, também em `startServer`) e o
  sorteio (`rng`) para começar de uma cena preparada (`server/testing.ts`).
- Sala sem ninguém conectado por `ROOM_IDLE_MINUTES` (15) fecha (`closed` `expired`).

### Cliente de rede (`net/net-client.ts` e `NetService`)

```ts
const client = new NetClient({ url, socket: (url) => new WebSocket(url), storage?, clock?, random?, backoff?, pingMs? });
client.createRoom(name, mapId?); client.joinRoom(code, name); client.resume(): boolean
client.pick(agent); client.release(agent); client.setLoadout(agent, points); client.setCaptain(agent | null)
client.setMap(mapId); client.start(); client.sendIntent(intent): number; client.resync(); client.leave(); client.close()
client.on('status' | 'welcome' | 'lobby' | 'snapshot' | 'actions' | 'rejected' | 'error' | 'presence' | 'closed' | 'latency', fn): () => void
client.status   // 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed'
client.session  // { code, playerId, token, name } | null
client.seq; client.storedSession()
```

- Guarda `{ code, token, name }` em `storage['ibama.net.sessao']`; `resume()` volta para essa sala
  (depois de recarregar a página, ou depois de um `close()`). `joinRoom` na mesma sala usa o token.
- Conexão caiu sem querer: reconecta com recuo (0,5 s dobrando até 10 s, com sorteio) e entra de
  novo com o token; o servidor manda `snapshot`. O que for mandado sem conexão espera numa fila e
  sai depois do `welcome`.
- Leva repetida é ignorada; leva que pula a sequência pede `resync` e as seguintes são ignoradas
  até o `snapshot`.
- `ping` a cada 10 s (evento `latency`); três pings sem ouvir nada, derruba e reconecta.
- `error` (qualquer código) e `closed` (menos `replaced`) param a reconexão e apagam o token;
  `replaced` para sem apagar (outra aba está jogando com ele).

`NetService` (`providedIn: 'root'`): signals `status`, `session`, `lobby`, `mapId`, `state`
(o snapshot com as levas aplicadas), `rolled`, `lastRejected`, `lastError`, `latency`,
`connected`, `isHost`, `myAgents` (agentes cujo `controller` sou eu); os mesmos métodos do
cliente; `onActions(fn(msg, estadoAntes))`, `onSnapshot(fn)` e `onRejected(fn)` para a tela
animar/redesenhar/avisar; `closedReason` (por que a sala fechou, limpo no `welcome`);
`configure(url | null)` e `url()` para o servidor. URL padrão: a mesma origem da página
(`ws://<host>/ws`, ou `wss://` em HTTPS); configurada (`localStorage['ibama.servidor']` ou
`configure`) para o modo online: aceita `wss://host/ws`, `https://host` ou só `host`.

### Rodar o servidor

```sh
npm ci
npm run build          # o jogo (dist/ibama-game/browser)
npm run server:start   # empacota o servidor (dist/server/main.cjs, com esbuild) e sobe
```

O console mostra os endereços: `http://localhost:8080` neste computador e `http://<ip>:8080`
na rede local (os outros jogadores abrem esse). `npm run server` sobe com `tsx` e recarrega ao
salvar o código do servidor (serve o último build; para mexer no jogo junto, rode `npm run watch`
em outro terminal). Saúde: `GET /saude` (ou `/healthz`) devolve `{ ok, protocol, rooms, connections }`.

Variáveis: `PORT` (8080), `HOST` (0.0.0.0), `STATIC_DIR` (`dist/ibama-game/browser`, a partir de
onde o comando roda), `ALLOWED_ORIGINS` (origens aceitas no WebSocket, separadas por vírgula,
`*` = qualquer; sem ela, só a mesma origem e clientes sem `Origin`), `MAX_ROOMS` (200),
`MAX_CONNECTIONS` (600), `ROOM_IDLE_MINUTES` (15), `DEFAULT_MAP` (aeroporto), `TEST_CASE` (só
para testes: as partidas começam num caso de teste, ver **Teste de ponta a ponta**). Também há limite de
30 mensagens por segundo por conexão, heartbeat do `ws` a cada 15 s (quem não responde cai) e o
estático não sai da pasta do build (`safePath`).

Testes: `npm test` roda `npm run test:server` (o `tsc` do servidor sem DOM e os specs de
`server/` no Vitest, inclusive a integração que sobe o servidor numa porta livre e joga com três
clientes) e depois o `ng test`. Os specs do servidor ficam fora do `ng test` porque precisam do
Node (`ws`, `http`).

### Publicar online

O `Dockerfile` da raiz monta o jogo e o servidor e roda só `node dist/server/main.cjs` (porta
`PORT`, 8080). Qualquer serviço que rode um contêiner e aceite WebSocket serve (Fly.io, Render,
Railway, uma VPS…); o TLS fica com o serviço (`https://` e `wss://`). Quem abre a página pelo
próprio servidor publicado não precisa configurar nada. Para a página do GitHub Pages falar com
ele, configure o servidor no cliente (`NetService.configure('wss://<servidor>/ws')`) e libere a
origem do Pages no servidor (`ALLOWED_ORIGINS=https://<usuario>.github.io`). As salas ficam na
memória: um servidor só (sem réplicas), e reiniciar fecha as salas.

### Tela do jogo (solo e online pelo mesmo caminho)

`#/jogo/:mapId?sala=<código>` abre a tela do jogo no modo online: tudo vem do `NetService`. Sem
`sala`, é o solo. Nos dois, **um caminho só**:

```
gesto → intenção (GameIntent) → condutor → levas (Batch) → BatchPlayer → a tela anima cada ação
```

| Onde | O que tem |
|---|---|
| `engine/conductor.ts` | `conductIntent`, `driveSteps`, `commitActions`: resolve a intenção, aplica e segue os passos do motor até ele esperar alguém. A `Room` do servidor e o `LocalDriver` usam o mesmo código. |
| `game/match-driver.ts` | `MatchDriver` com dois condutores: `LocalDriver` (solo: resolve na hora com o `rng` da partida, levas num microtask) e `NetDriver` (cooperativo: `sendIntent`, levas de `onActions`, `onSnapshot`, `onRejected`). `BatchPlayer`: a fila de levas, uma animação por vez; `act(intent)` espera a leva do gesto animar (ou a recusa). |
| `game/coop.ts` | Textos puros: `turnBanner` ("Vez de Davi (Bia)", "Esperando Bia escolher o alvo"), `presenceNotices` ("Bia caiu: Davi passa para Ana", "Bia voltou"), `controllerName`. |
| `ui/turn-banner/` | O aviso de quem não está agindo (`data-testid="turn-banner"`). |
| `ui/net-status/` | A faixa "Reconectando…" (`net-reconnecting`) e o aviso de sala encerrada com o Voltar ao início (`net-closed`, `net-home`). |
| `ui/pause-menu/` | `online`: sem Saves, Recomeçar e Debug; "Sair" vira "Sair da sala" (`leave`). |

- O estado que a tela mostra (`core`) anda **atrás** do autoritativo: cada ação da leva vira
  estado (`dispatch`) na hora em que aparece na animação; o que a animação não aplicou entra no fim
  da leva (`batchLeft`). A tela não chama mais `plan*` nem sorteia: tira tudo da ação (os dados do
  `roll`, o caminho do `move`, os d20 da porta, inclusive os de quem reage ao arrombamento
  (`BreakInReaction.roll`), as rolagens do `approach`, a resposta do `ask`…).
- A partida começa por `initialMatchState`/`buildWorld` (o mesmo que o servidor monta), com os
  pontos e o Capitão da ficha. Save, `?caso=` e recomeço montam o estado e recarregam o `LocalDriver`.
- **De quem é a vez:** só quem controla o agente da vez (`NetService.myAgents`) age (`canAct`): rola,
  vê as ferramentas, o Confirmar da rolagem, os menus de ação. Os outros assistem (fase `watching`):
  a câmera segue, as levas animam igual, e o `turn-banner` diz de quem é a vez. Os retratos mostram
  o nome de quem joga com cada agente (`chip-player-<id>`).
- **Esperas do motor** (`checkWait`, depois de cada leva): se o agente esperado é meu, abre o
  carimbo do "Perseguir?" (`pickChaser`), a escolha do alvo (`pickTarget`) ou a corrida (o reflexo
  roda só aqui e manda `chaseResult`). Senão, o aviso "Esperando <nome> …" e, na corrida, a câmera
  no suspeito; a posição final chega na leva do `chaseResult`.
- **Local de cada jogador:** menus, pausa (não pausa os outros), zoom, cabine do avião, lousa das
  lições, fichas de teste e as fases da animação. O relatório final aparece para todos.
- **Conexão:** caiu, a faixa "Reconectando…" e os controles travam; voltou, o `snapshot` redesenha
  sem animar (`redraw`) e reabre a espera, se for comigo. Quem cai/volta e para quem foram os
  agentes aparece no telegrama. Sala encerrada ou erro: o aviso e volta ao início. Abrir
  `#/jogo/<mapa>?sala=X` sem sessão aberta tenta o `resume()`; sem sessão guardada dessa sala, volta
  ao início.

**Exceções e diferenças conhecidas (online):**

- A abertura da missão (o texto de briefing) não aparece online: a partida começa direto.
- Quem assiste a corrida de outro não vê o Modo Corrida, só o aviso, a câmera no suspeito e o
  resultado.
- Quem assiste o interrogatório não vê o painel da conversa: vê o aviso e as notas que entram.
- A cabine do avião é só de quem entrou; os outros veem a chegada e o item sumir quando ele pega.
- Quem assiste não pode pausar a partida dos outros (o menu de pausa é só local).
- No solo, a tela rola o dado na hora de quem joga; online, enquanto o dono de um agente não chegou,
  outro jogador joga com ele (a sala passa o agente) e pode rolar por ele.

### Teste de ponta a ponta (`tools/e2e-coop.mjs`)

```sh
npx ng build --configuration development && npm run server:build
node tools/e2e-coop.mjs        # PORT=8130, capturas em ./e2e-out (OUT=…), HEADED=1 para ver
```

Sobe o servidor com `TEST_CASE=abordagem-fuga` (variável só de teste: toda partida desse mapa
começa no caso de teste, `testCaseStart` em `game/test-cases.ts`), monta a sala por WebSocket (Ana
com Helena e Davi, Bia com a Iara), abre `#/jogo/aeroporto?sala=<código>` em dois Chromium do
Playwright (o `require` global; WebGL pelo swiftshader) e confere: mesmo estado nos dois, "Vez de
Iara (Bia)" e controles travados de quem não está na vez, a abordagem com fuga e a corrida (só na
tela da Bia; a Ana vê "Esperando Bia terminar a corrida"), o turno inimigo nas duas telas, a vez
passando para a Ana e o movimento dela animando na tela da Bia, a página recarregada no meio
voltando ao mesmo estado e, com o servidor derrubado, "Reconectando…" nos dois. Sai com código 1 se
alguma verificação falhar; as capturas ficam em `OUT`.

- O roteiro lê e aciona a tela por `ng.getComponent`, por isso precisa do build de desenvolvimento.
- Ele marca as dicas da corrida como vistas (`ibama.corrida.dicas`; na primeira vez a corrida
  congela até o gesto) e usa o perfil de render leve. Sem GPU a corrida leva minutos; o roteiro
  inteiro, uns 10.
- A iniciativa do "Perseguir?" é sorteada pelo servidor: às vezes ela decide sem corrida (o
  roteiro avisa e segue); rode de novo para ver a corrida.

### O que falta

1. **Configurar o servidor online** em algum lugar da interface (menu), chamando
   `NetService.configure`.
2. Quem assiste ainda não vê o painel do interrogatório nem a cabine do avião de quem está lá.
3. O `game-screen.ts` continua grande: a orquestração das levas (`playBatch`, `playIntent`,
   `playSteps`) e as esperas poderiam sair para um serviço próprio da tela.
4. O roteiro de ponta a ponta precisa do build de desenvolvimento; um modo com `data-testid` e
   cliques serviria para o build de produção.
### Sala de espera (ligada)

O fluxo do cooperativo, de ponta a ponta até a partida começar:

1. **Tela inicial** (`screens/start`): o botão **Jogar junto** (△ no controle) abre
   `ui/coop-entry`: o nome do jogador (lembrado em `localStorage['ibama.jogador']`), **Criar sala**
   (com a fase marcada na tela), **Entrar numa sala** (código de 4 letras, conferido por
   `parseRoomCode`, que usa `normalizeRoomCode`) e, se há sessão guardada, **Voltar para a sala**.
   Conectando, o painel diz "Conectando…" / "O servidor não responde" e deixa desistir
   (`NetService.close()`, que guarda o token). Os erros (`lastError`, `lastClosed`, recusas antes de
   entrar) aparecem em linguagem de gente (`fatalErrorText`, `closedText`, `rejectedText`).
   Embaixo, discreto, o **Servidor** (vazio = este mesmo endereço) chama `NetService.configure`.
   Se `GET /saude` na origem da página não responde como o servidor do jogo (GitHub Pages,
   `ng serve`) e nada está configurado, o painel explica o que fazer (rodar o servidor e abrir o
   endereço dele, ou escrever o endereço de um servidor publicado).
2. Chegou o `lobby`: vai para **`#/lobby/<mapa>?sala=<código>`**. Quem cria a sala marca o
   Capitão padrão do solo (Helena) logo ao entrar (o servidor começa sem Capitão).
3. **Sala de espera** (`screens/lobby` com `?sala=`): a fila 3D do lobby vira a sala.
   `ui/room-panel` mostra o código bem grande, **Copiar convite** (o endereço
   `<origem>/#/?sala=<código>`; sem área de transferência, como em `http://192.168…`, mostra o
   endereço para copiar à mão), os jogadores (dono, você, quem caiu, vagas), o mapa (só para o dono
   e só se houver mais de uma fase disponível; hoje não aparece) e **Sair da sala** (dois toques;
   `leave` e volta à tela inicial). Cada plaquinha diz quem pegou o agente ("você", o nome,
   "livre", "(caiu)"); o menu do agente tem **Pegar/Soltar**, **Ficha** (`ui/loadout-sheet`:
   editável só para quem joga com ele, ou seja o `controller`; para os outros, só leitura e
   atualiza ao vivo) e, para o dono, **Tornar Capitão**. O dono vê **Começar missão** e a nota de
   quem fica com ele ("Iara fica com você."); os outros veem "Esperando <dono> começar".
   Recusas do servidor aparecem por alguns segundos no painel.
4. **Recarregar** a sala: o lobby vê `?sala=` sem conexão e chama `resume()` se a sessão guardada é
   da mesma sala; senão (convite colado direto na sala), manda para `#/?sala=<código>`, que abre o
   "Jogar junto" com o código preenchido. Erro ao voltar (sala fechou, outra aba entrou) leva à tela
   inicial, que abre o painel com a explicação.

O que a sala mostra sai de uma função pura, `roomModel(lobby, playerId)` (`game/coop-room.ts`, com
spec), e `coopTarget(lobby, temEstado)` diz para onde ir. O guarda `resumeSave` da rota `''` não
desvia para o save automático quando há `?sala=` (convite).

**Contrato com a tela do jogo online:** ao chegar o `snapshot` (a partida começou, ou o jogador
voltou no meio dela), a sala (ou a tela inicial, no "Voltar para a sala") navega para
**`#/jogo/<mapa>?sala=<código>`**. O query param `sala` presente quer dizer modo online: a tela do
jogo lê tudo do `NetService` (`state`, `rolled`, `lobby`, `myAgents`, `onActions`, `onSnapshot`),
que já está conectado e com o `snapshot` aplicado quando ela abre. Se ela abrir sem conexão
(recarregou a página na partida), cabe a ela chamar `NetService.resume()` quando
`storedSession()?.code` é o `sala` (o servidor manda `welcome`, `lobby` e `snapshot`), ou voltar
para `#/?sala=<código>`. Sair da partida online é `NetService.leave()` e `#/`. A sala de espera não
mexe em `screens/game/`: hoje a rota com `?sala=` ainda abre a partida solo.

Acréscimos no `NetService` para a sala: `lastClosed` (o `closed` que chegou, para explicar) e
`close()` (desconecta sem sair da sala, para "Desistir" de uma conexão que não responde).

### O que falta ligar

1. ~~**Sala de espera**~~ (ver acima).
2. **Tela do jogo online:** com `NetService.state` como fonte, em vez de `dispatch` local cada gesto
   vira `sendIntent` (a tabela acima diz qual), e a animação sai das levas (`onActions`): a tela
   precisa saber animar a partir da **ação** (caminhos do `move`, `roll.dice`, `door.roll`, rolagens
   do `approach`, `ask`…), não do `plan*` que ela mesma chamou. Na vez de um agente que não é meu
   (`myAgents`), só assistir. `onSnapshot`: redesenhar tudo. O estado da tela que não é do motor
   (fases, menus, cabine do avião, zoom dos móveis) continua local de quem joga.
3. **Montagem da partida na tela:** trocar `initialCore()` por `initialMatchState`/`buildWorld`.
4. **Turno inimigo e perseguição no servidor:** quando o motor tiver o laço do turno inimigo e a
   perseguição (passo 10), trocar `provisionalEnemyTurn` e implementar o `ChaseIntent` (ver o
   ponto de extensão acima). Até lá, no multiplayer ninguém persegue: quem corre foge.
5. ~~**Configurar o servidor online**~~: o campo "Servidor" do "Jogar junto" (ver **Sala de
   espera**). Falta só um jeito de o servidor publicado ser o padrão do build do GitHub Pages
   (hoje cada jogador escreve o endereço uma vez; fica guardado).
6. **Sala de espera, depois:** o protocolo não diz quem é o dono de cada agente com nome no
   `rejected` (o texto vem pronto do servidor, só troco o id pelo nome) nem tem "expulsar"
   jogador ou "pronto" de cada um; a ficha da sala não mostra habilidades/perícias da classe
   (a ficha solo mostra). O código do convite abre a tela inicial; um QR code ajudaria no celular.

## Ideias para o cooperativo

- A ficha do agente vira a sala de espera: cada jogador pega o seu agente.
- Na vez de um agente que não é seu, você assiste (a câmera acompanha).
- Testes de percepção e pistas podem aparecer **só para quem viu**: a equipe precisa conversar.
- Interrogatório e perseguição: só o jogador envolvido joga; a reação rápida da corrida roda no
  cliente dele, que manda o resultado.
- Quem cair da partida: os agentes dele passam para o dono da sala até ele voltar.
