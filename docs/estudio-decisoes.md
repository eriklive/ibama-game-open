# Estúdio: decisões tomadas sem você (para revisar)

Cada item diz o que foi decidido, por quê e como desfazer se não gostar. Em ordem de chegada.

## 1. Fases oficiais em JSON

1. **Pasta `src/app/game/fases/`, um `<id>.json` por fase.** O nome do arquivo é o id do mapa
   (`#/jogo/<id>`) e manda sobre o `id` de dentro do JSON. Assim renomear o arquivo basta.
2. **Índice gerado e versionado** (`fases/index.ts`, por `tools/fases-index.mjs`). Roda sozinho
   antes de `npm start`, `npm run build` e `npm test`; também dá para rodar com `npm run fases`.
   Fica no repositório porque o servidor (`tsx`/`esbuild`) e o `ng test` leem sem passar pelo npm.
   Alternativa descartada: `import.meta.glob` (não existe no build do Angular).
3. **Fase em JSON substitui a "Em breve" do mesmo número.** Um JSON com `"phase": 2` toma o lugar
   do Garimpo de mentira; um JSON com o id de um mapa do código (`hangar.json`) toma o lugar
   dele. Uma fase jogável do código **não** sai só porque um JSON usou o mesmo número (o spec
   acusa número repetido). Ver `mergeMaps` em `maps.ts`.
4. **Exemplo sem número de fase** (`exemplo-sitio.json`): joga em `#/jogo/exemplo-sitio`, aparece
   em "Copiar um mapa do jogo" no construtor, mas não no menu inicial. Apague quando tiver uma
   fase de verdade em JSON (o spec só exige que a pasta não fique vazia; troque isso também).
5. **Exportar baixa `<id sem estudio->.json`.** Um mapa do construtor tem id `estudio-sitio`; o
   arquivo sai `sitio.json`, pronto para a pasta. Copiar uma fase oficial no construtor e
   exportar devolve o mesmo nome de arquivo (é assim que se edita uma fase).
6. **Copiar uma fase em JSON abre o documento original** (sem passar por `GameMap`), então nada
   se perde na volta. A cópia leva o número da fase; os mapas do navegador nunca entram no menu.
7. **Ids guardados nunca batem com os do jogo.** Importar um JSON com id oficial guarda como
   `estudio-<id>` (senão o jogo abriria a fase oficial no lugar). Mapa novo e duplicado também
   desviam dos ids de `MAPS`.
8. **Subtítulo e número da fase no menu "Mapa"** do construtor. Sem subtítulo, o jogo mostra
   "Mapa do Estúdio".
9. **Fase em JSON com defeito quebra a abertura do app**, de propósito (melhor que sumir em
   silêncio); `fases.spec.ts` confere cada JSON (lê, converte e passa na conferência sem erro).
10. **Custo:** o formato do mapa (`map-doc.ts`, `convert.ts`) agora entra no pacote inicial,
    porque `MAPS` precisa dele: cerca de +20 kB (1,96 → 1,98 MB sem compressão).
11. O cooperativo acha as fases em JSON (o servidor usa o mesmo `findMap`): conferido com o
    `esbuild` do servidor e o `npm run e2e:coop`.

## 2. Rotas de patrulha e vaguear

1. **Ferramenta Rota, tecla U.** Tocar num inimigo escolhe de quem é a rota; cada toque no chão
   põe um ponto no fim; tocar num ponto tira; arrastar um ponto muda de lugar. O primeiro ponto
   é onde ele começa e só anda com o inimigo inteiro (Selecionar). Escolhi "pontos no fim"
   (não inserir no meio) por ser o gesto mais simples; inserir no meio fica para depois.
2. **Três jeitos de andar no inspetor: Parado, Rota, Vagueia.** É o que o jogo já sabia fazer
   (`patrol`, `wander`); nada mudou na regra do jogo. Escolher "Rota" já pega a ferramenta.
3. **Vagueia pelo cômodo.** A área é o lado de dentro do cômodo onde o inimigo está (sem as
   paredes); fora de cômodo, um quadrado de 4 passos em volta (`WANDER_RADIUS`). Não há editor
   de área: arrastar o inimigo para fora dela refaz a área no lugar novo; dentro dela, a área
   fica. Um retângulo desenhado à mão (como as duas metades do hangar no Aeroporto) continua
   valendo se vier do mapa original.
4. **Vigia só vale parado.** Pôr rota ou vaguear tira o vigia, e o seletor de vigia fica
   desligado fora de "Parado" (o jogo já ignorava vigia em quem anda).
5. **Desenho da rota em linha reta**, tracejada no chão, com o número de cada ponto no inimigo
   selecionado (os outros ficam apagados). No jogo ele contorna obstáculos pelo caminho mais
   curto; desenhar o caminho de verdade ficou de fora para não confundir quando ele muda com as
   portas.
6. **Conferência:** avisa ponto de rota bloqueado, ponto que o inimigo não alcança (no jogo ele
   para ali), rota com vigia e área de vaguear sem espaço. São avisos, não erros: o mapa joga.

## 3. Objetos de arquivo 3D (GLB)

1. **Um GLB no mapa é um "objeto" como os outros** (`kind: 'model'` com `url`, `scale` e
   `blocks`), não uma lista separada. Assim arrastar, girar (R), apagar, mover o cômodo e mudar o
   tamanho do mapa valem para ele sem código novo. No jogo vira `GameMap.models` (`MapModel`).
2. **O arquivo é em metros** (a unidade do glTF), assentado no chão e centrado no hexágono pela
   caixa do modelo, qualquer que seja a origem do arquivo. A escala (0,1 a 10) fica no inspetor.
3. **Bloqueio escolhido no inspetor:** decoração (padrão, passa por cima), baixa (como caixote
   baixo: bloqueia passagem e esconde quem está colado) ou alta (como caixotes: passagem e
   visão). Começa como decoração porque um arquivo novo não diz o que é; quem põe decide.
4. **Paleta "Arquivos 3D"** com os GLB de `public/assets` lidos do `manifest.json`, menos
   `characters/` e `anims/` (são personagens, não objetos). Basta pôr o GLB em
   `public/assets/props/` e recarregar (o manifest se refaz no `npm start`).
5. **Carregamento sem esperar:** o tabuleiro reserva o lugar e o modelo entra quando o arquivo
   chega (um carregamento por arquivo, cópias para cada hexágono). Se não carregar, o jogo segue
   sem ele (aviso no console) e o construtor mostra uma caixa vermelha de arame. O bloqueio vale
   mesmo sem o modelo (é regra, não desenho).
6. **Exemplo:** `public/assets/props/tambor.glb`, um tambor de óleo feito por código
   (`tools/assets/build-props.mjs`, listado em `LICENSES.md`), só para ter um arquivo de teste;
   troque por modelos de verdade quando tiver.
7. **Gancho de teste:** `HexBoard.modelsLoaded` e `models` no `__ibama.jogo.view()`, para o
   ponta a ponta conferir que o GLB apareceu na partida. É a única linha nova no `GameScreen`.
8. **Ficou de fora:** objeto que ocupa mais de um hexágono (o modelo pode passar do hexágono,
   mas só aquele bloqueia), colisão pelo formato do modelo e GLB animado parado no mapa (toca
   nada: aparece na pose do arquivo).

## Achado pelo caminho (não é do Estúdio)

- **`npm run e2e:coop` falha na parte de 3 jogadores** (rolar o dado logo depois de um jogador
  cair e voltar: "Não deu: já rolou nesta vez"; e daí o turno inimigo não anima). Falha igual
  no commit de antes do Estúdio (`7d38f52`), então já estava assim; a parte de 2 jogadores
  passa inteira. Não mexi: vale olhar à parte.
