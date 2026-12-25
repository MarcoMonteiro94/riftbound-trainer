# Melhor de 3 no servidor online e no motor (#1487)

Uma sala é `bo1` (padrão, idêntica a hoje: mensagens, linhas no banco, hash) ou `bo3`.
Regras: Core Rules 488 e Tournament Rules 403, 404, 407.4 e 410.

## Onde fica cada coisa

| Peça            | Arquivo                                                           | Papel                                                                                       |
| --------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Regras da série | `src/lib/sim/online/series.ts`                                    | Puro: estado, transições, visão por assento. Tempo e troca de cartas entram como argumento. |
| Trocas          | `src/lib/sim/cards/sideboard.ts` (`applySideboard`, #1486)        | Valida e devolve a lista do próximo jogo.                                                   |
| Motor           | `engine/config.ts`, `engine/create-game.ts`, `engine/reducers.ts` | Dois campos opcionais no config.                                                            |
| Servidor        | `src/server/online/series.ts` e `extensions/series.ts`            | Começa os jogos, prazo entre jogos, mensagens.                                              |

### Motor

- `removedBattlefields?: { p1?, p2? }`: ids que saem de `setup.options`. O deck continua com 3.
- `turnOrderChooser?: Seat`: substitui o sorteio; o assento escolhe a ordem pelo mesmo intent
  `chooseTurnOrder` de hoje (o bot, o timeout e a UI atual já sabem responder).
- Ausentes no `bo1` e no 1º jogo, então config e hash não mudam.
- Depois de um empate, o config leva `firstPlayer` (mantém quem começou, sem escolha).

## Estado e transições

```
lobby ──ready+ready──> game 1 ──fim──> between ──ready+ready ou prazo──> game n+1 ──…──> over
                          │               │                                  │
                          └─ concede series (em qualquer fase) ──────────────┴──> over
over ──rematch dos dois──> série nova (decks registrados)
```

- `game`: uma partida normal. `room.status` é `playing`.
- `between`: a partida acabou e a série não. `room.status` continua `playing` (a sala está
  ocupada: TTL ativo, persona ocupada, revanche recusada). Campos: `deadlineAt`, `ready`,
  `sideboarding`, `chooser`.
- `over`: alguém tem 2 vitórias ou desistiu. `room.status` vira `finished`; vale revanche.

Regras por transição:

- Vitória conta; empate não conta. Vence quem fizer 2.
- Depois de jogo **com vencedor**: o battlefield que cada um usou sai das opções dele; o perdedor
  escolhe a ordem do próximo; há sideboard.
- Depois de **empate**: battlefields ficam, mesmo primeiro jogador, sem sideboard (a janela existe
  só para os dois confirmarem, com prazo curto). O motor hoje não produz empate; a regra é coberta
  no módulo puro.
- Jogo concedido antes dos battlefields serem revelados não remove battlefield.
- Sideboard: trocas 1 por 1 sobre a lista do jogo anterior (acumulam na série). Quem não responde
  até o prazo segue com o deck atual. Reenviar antes do próximo jogo substitui o envio anterior.

Prazos: 180 s com sideboard (`ONLINE_SIDEBOARD_MS`), 30 s sem. Com um assento pronto e o outro
desconectado, o próximo jogo começa em no máximo 30 s (persona conta como presente); se o ausente
voltar antes, vale o prazo original.

## O que é gravado e onde

| Dado                                                                                                           | Onde                                                                             | Precisa de migration                                                   |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Estado da série (placar, jogos, battlefields usados, fase, prazo, decks registrados, listas atuais e enviadas) | chave `series` dentro do jsonb `online_rooms.seats`                              | não                                                                    |
| Cada jogo (config, listas do jogo, intents, resultado)                                                         | `online_matches`, como hoje                                                      | não                                                                    |
| Histórico e estatísticas                                                                                       | `match_history`, uma linha por jogo, como hoje                                   | não                                                                    |
| Detalhes do histórico (cartas do deck e mão inicial)                                                           | como hoje, um por jogo, **gravados só quando a série acaba**                     | não                                                                    |
| Replay                                                                                                         | `match_replays`, um por jogo, **gravado só quando a série acaba**                | não                                                                    |
| Ligação jogo → série                                                                                           | tabela nova `match_series_games`                                                 | sim, opcional: sem ela a série roda igual e só o vínculo não é gravado |
| Ranked                                                                                                         | `ranked_matches`, **uma linha por série** (id do último jogo, vencedor da série) | não                                                                    |

- `bo1` não grava a chave `series`: a linha da sala é a mesma de hoje.
- Replay e detalhes esperam o fim da série porque trazem as listas dos dois: gravados após o jogo
  2, mostrariam ao oponente as trocas antes do jogo 3. Em jogo de série, o replay sai sem o campo
  `sideboard`.
- Série abandonada (os dois saem e a sala expira): antes de a varredura apagar a sala, os jogos já
  jogados ganham replay e detalhes, e na Ranked a série conta para quem estava na frente em jogos
  (Tournament Rules 407.4); empatada, não conta, como um `bo1` abandonado hoje. Para isso a sala
  expirada com série aberta só é apagada pela varredura, não por quem tenta retomá-la.
- As trocas passam por `applySideboard` (#1486), que revalida a lista inteira do próximo jogo.
- Os decks registrados ficam na série; a revanche abre uma série nova a partir deles.

## Protocolo

O cliente valida com schema estrito e um cliente antigo descarta mensagem com campo extra; o
servidor antigo recusa campo extra no `hello`. Por isso:

- Quem sabe jogar série abre o WebSocket com `?series=1` (o servidor antigo ignora a query).
- `hello create` aceita `bestOf: 3` só de conexão com `?series=1`. Sala de treino: `bo1`.
- `queue join` aceita `bestOf: 3` (ausente = `bo1`), também só com `?series=1`; um ticket só pareia
  com ticket do mesmo modo e formato. Um servidor antigo recusa o campo.
- `ONLINE_RANKED_BO3=1` (desligado por padrão; ligar junto com a tela da #1488): todo ticket Ranked
  vira `bo3`, a página sem `?series=1` recebe "Reload the page to play Ranked" e uma sala Ranked
  `bo1` anterior à chave não faz revanche.
- Assento de sala `bo3` sem `?series=1` é recusado com `not_allowed` ("This room plays best of 3.
  Reload the page to join.").
- Ninguém assiste a uma série em aberto ("This best of 3 can be watched after it ends"): a projeção
  do espectador mostra os dois decks e mãos, o que entregaria as trocas. Quem já assistia à sala é
  solto quando um jogo de série começa.
- Nenhuma mensagem existente muda. A série vai numa mensagem nova, só para quem declarou.

Cliente → servidor:

- `seriesReady { game, swaps: [{out,in}], champion? }`: `game` é o número do próximo jogo (envio
  atrasado é recusado). Vale só em `between`; troca inválida volta `invalid_deck` com o motivo.
- `seriesUnready { game }` (#1488): volta atrás no pronto enquanto o próximo jogo não começou. A
  lista enviada fica: um novo `seriesReady` a troca, e é ela que começa se a janela fechar antes.
- `seriesConcede {}`: desiste da série, em jogo ou entre jogos. Desistir só do jogo continua sendo o
  intent `concede`.

Servidor → cliente, `series`, enviada depois de `welcome`, de cada `matchStart`, do fim de cada
jogo e de cada mudança:

| Campo                                                                                          | Assento       | Oponente vê o mesmo?                      |
| ---------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------- |
| `id`, `bestOf`, `game`, `wins`, `games[{matchId,winner,points}]`, `phase`, `winner`, `endedBy` | todos         | sim                                       |
| `usedBattlefields`                                                                             | todos         | sim (já foram revelados)                  |
| `between { deadlineAt, remainingMs, sideboarding, chooser, ready{p1,p2}, canUnready }`         | todos         | sim                                       |
| `sideboardCount {p1,p2}`                                                                       | todos         | sim: é a única coisa pública do sideboard |
| `deck` (lista do próximo jogo, com sideboard)                                                  | **só o dono** | não; espectador não recebe                |
| `previousDeck` (base das trocas, só depois de enviar uma lista diferente)                      | **só o dono** | não; espectador não recebe                |

## Queda, prazo e reinício

| Fase    | Queda                                                                             | Prazo estourado                                                                                                    | Reinício do servidor                                                                                          |
| ------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| lobby   | como hoje                                                                         | não há                                                                                                             | como hoje                                                                                                     |
| game    | carência de hoje; expirada, concede **o jogo**. Resume recebe snapshot + `series` | timeout de ação de hoje                                                                                            | partida reidratada; a série vem da sala. Se a partida já acabou e a série não registrou, registra ao carregar |
| between | nada expira além do prazo da janela                                               | começa o próximo jogo com o deck atual de quem não respondeu. No início dele, assento ausente já entra em carência | prazo vem gravado; ao carregar, sobram pelo menos 30 s                                                        |
| over    | como `finished` hoje                                                              | não há                                                                                                             | como `finished` hoje                                                                                          |

- Quem não volta perde o jogo atual e o seguinte pela mesma carência: a série termina 2 a x.
- Os dois ausentes: a sala segue a regra de partida abandonada de hoje e expira.
- Desistência de série durante um jogo: a intenção é gravada antes do `concede`; se o servidor cair
  no meio, o jogo ainda vivo descarta a intenção (dá para desistir de novo).

## Personas

Jogam a série inteira. Entre jogos confirmam depois de uma pausa de gente
(`personaRematchDelayMs`); um reinício do servidor reagenda a confirmação ao carregar a sala. A
escolha de ordem é o intent de sempre. Entre jogos continuam ocupadas. Numa fila `bo3` a persona
entra quando uma pessoa busca em `bo3`, com a mesma espera e cota do `bo1`. Mesas persona x persona
continuam `bo1`. Numa série a persona registra o sideboard do deck de torneio (a quantidade é
pública).

### Troca de sideboard (#1514)

- Os planos ficam em `src/server/online/personas/data/sideboard-plans.json`, só no servidor: um por
  deck da persona e Legend do oponente. `src/server/online/personas/sideboard.ts` escolhe.
- A persona troca depois de um jogo com vencedor, pela `seriesReady` de qualquer jogador
  (`submitSideboard` e `applySideboard`). A troca vale até o fim da série; a revanche parte da
  lista registrada.
- Entra na decisão só a Legend do oponente, que é pública. Sem troca: Legend fora dos 8 decks de
  torneio, confronto sem plano, lista registrada diferente da do torneio, plano que o validador
  recusa ou jogo empatado.
- A pessoa vê o mesmo de sempre: o pronto, na mesma hora, e a quantidade do sideboard. O log
  `persona_sideboard` tem sala, assento, id da persona, jogo e número de cartas, sem nick.

Medição (`pnpm personas:sideboard`, pareada: mesma seed com e sem a troca, seeds separadas para
escolher e confirmar). Ganho em pontos de vitória nos jogos confirmados:

| Deck da persona | Oponente | Plano     | Heurística | Planejador |
| --------------- | -------- | --------- | ---------: | ---------: |
| Kennen          | Sett     | reanimate |       +2,3 |        0,0 |
| Kennen          | Rek'Sai  | control   |       +6,3 |       +4,7 |
| Kennen          | Fiora    | control   |       +7,0 |       +1,6 |
| Kennen          | Irelia   | bodies    |       +3,1 |       +7,8 |
| Kennen          | Diana    | control   |       +0,8 |       +1,6 |
| Kennen          | Kennen   | control   |       +4,7 |       +6,3 |
| Kennen          | Nasus    | control   |       +2,3 |       +3,1 |
| Sett            | Sett     | bombs     |       +5,5 |       -1,6 |
| Sett            | Fiora    | kill-gear |       +4,7 |       +1,6 |
| Rek'Sai         | Fiora    | bodies    |       +5,5 |       +4,7 |
| Rek'Sai         | Irelia   | bodies    |       +7,0 |       +1,6 |

- Regra de entrada: o conjunto, não plano a plano, com média de pelo menos +2 e limite inferior do
  IC95% acima de 0; sai só o plano com o intervalo inteiro abaixo de 0.
- Heurística: média +2,2 ±1,3. Planejador (orçamento 240, sem teto de tempo, 64 jogos por plano):
  média +2,8, IC95% de +0,2 a +5,5. Nenhum plano ficou com o intervalo abaixo de 0.
- Cada plano sozinho tem intervalo largo (uns ±9 pontos): o número vale para o conjunto.
- Fiora e os outros confrontos não têm plano que tenha passado.
- Limites: jogos avulsos, não séries; o app joga hoje com orçamento 480 contra pessoa, e a medição
  usou 240.

## Fora desta parte

Replay de jogo 2+ aberto num site publicado antes desta mudança (o motor antigo não conhece os dois
campos).

## Cliente (#1488)

A página só recebe a série se abrir o WebSocket com `?series=1`, ligado em
`ONLINE_SERIES_ENABLED` (`src/app/online/online-session.ts`). Com a chave desligada o Play não
oferece formato e nenhum pedido leva `bestOf`.

### Formato na tela Play e na sala

- Ranked é sempre melhor de 3 ("Always in Ranked"): a página pede `bestOf: 3` na fila, com ou sem
  `ONLINE_RANKED_BO3`. A chave do servidor faz a página antiga recarregar em vez de ficar numa fila
  `bo1` que ninguém mais usa.
- Casual e sala com amigo escolhem "Best of 3" (padrão) ou "One game"; a escolha é uma só e fica em
  `riftbound.play.format`. Contra o bot vale a mesma escolha (#1498, abaixo); mesmo aparelho segue
  em um jogo.
- Sala de treino não existe em melhor de 3: com "Best of 3" o undo fica desligado ("Undo needs One
  game").
- A busca, a partida encontrada e o lobby dizem o formato. Voltar à fila depois de um oponente que
  saiu antes do começo pede o mesmo formato (`bestOf` na origem da partida e no pedido de volta).
- Quem tenta assistir a uma série em aberto vê a recusa do servidor na tela de espectador ("This
  best of 3 can be watched after it ends"); o link "Watch room" não aparece enquanto
  `room.canSpectate` é falso.

- O controller remoto guarda a última mensagem `series` (`getSeries()`); como o servidor a manda
  depois de cada `welcome` e `matchStart`, um controller recriado não herda nada. No lobby não há
  série.
- O prazo entre jogos é contado no relógio do navegador a partir de `between.remainingMs`.
- O rascunho das trocas parte de `previousDeck ?? deck` e anda uma cópia por vez
  (`moveCard`); os pares 1:1 só são derivados no envio (`changesOf`). Depois de reconectar já
  pronto, `draftOf(deck)` mostra o que foi enviado.
- A 3 s do fim da janela, quem não apertou Ready tem o último deck completo (40 e 10) enviado.
- `games[].points` é o placar de cada jogo, por assento; ausente em série gravada antes.

### Para quem abriu com `?series=1` (#1488)

Os outros recebem exatamente as mensagens de antes.

- `room` e `welcome` de uma sala de melhor de 3 trazem `room.bestOf: 3`; a mensagem `queue` de um
  ticket de série traz `bestOf: 3` (também quando foi o Ranked que o fez série).
- O `error` que recusa uma mensagem `series*` (inclusive por limite de mensagens) traz
  `about: "series"`. Só esse mexe no pedido que o cliente espera; qualquer outro segue o caminho de
  sempre.
- `between.canUnready` diz que o servidor aceita `seriesUnready`.

Publicar o servidor antes de ligar a chave: um servidor anterior não marca as recusas, e um pedido
recusado ficaria esperando até a janela fechar ou a página recarregar.

### Quem começa

Do 2º jogo em diante escolhe quem perdeu (Tournament Rules 407.4), e a escolha é feita no passo
"Determine Turn Order" do setup do próximo jogo (407.3, CR 115), depois das trocas e dos
battlefields, não na janela entre jogos (603.7.c diz o mesmo para 2v2). É o intent
`chooseTurnOrder` de sempre: o oponente vê na hora, a persona escolhe como qualquer jogador e, se o
prazo estourar, quem perdeu começa. Depois de empate não há escolha.

### Hooks

`src/lib/sim/client/react/online-series.ts`: `useSeries`, `useSeriesSecondsLeft` e
`useSideboardDraft`, sem nada de visual. `react/sideboard.ts` (`useLooseSideboard`) é o rascunho
sem a série, para uma tela que não tem WebSocket.

### Telas

Todas as de jogo recebem props e não sabem de onde a série vem (a série contra o bot usa as
mesmas):

| Tela                                  | Arquivo                                                               |
| ------------------------------------- | --------------------------------------------------------------------- |
| Formato no Play e na sala             | `src/app/play/play-screen.tsx` e `src/app/online/room/room-table.tsx` |
| Sideboard em duas colunas             | `src/app/practice/series/sideboard-screen.tsx`                        |
| Resultado do jogo e da série          | `src/app/practice/series/series-result-card.tsx`                      |
| Losangos do placar (placas e Menu)    | `src/components/series/series-marks.tsx`                              |
| Textos e ordem das linhas (puro)      | `src/app/practice/series/model.ts`                                    |
| Ligação com a série online            | `src/app/online/series/use-online-series.tsx`                         |
| "Game 2 of 3", desistir da série/jogo | `src/app/practice/match-table.tsx` e `match-lifecycle.tsx` (`series`) |

- O resultado não pergunta quem começa: só avisa quem escolhe no próximo jogo.
- No celular a mesa não muda: o placar fica no Menu, no resultado e no sideboard.
- Não há "Watch replay" entre os jogos: o replay só é gravado quando a série acaba.

## Contra o bot (#1498)

A série contra o bot roda inteira no navegador, com as regras de `series.ts` e sem prazo entre os
jogos. Não usa o servidor online nem a `ONLINE_SERIES_ENABLED`.

- `bestOf=3` no link de `/practice` define a série. Uma partida nova contra o bot (sem `seed`) ganha
  o parâmetro quando o formato lembrado em `riftbound.play.format` é "Best of 3"; link ou partida
  salva que já traz `seed` e não traz `bestOf` segue um jogo só.
- O registro fica em `localStorage` (`riftbound.practice.series`): a série em andamento, o último
  jogo terminado e se a tela de sideboard está aberta. Cada jogo é um `MatchController` próprio com
  a sua partida salva (`…:g2`), então o Undo não atravessa de um jogo para o outro. Desfazer a
  jogada final reabre o jogo e tira o ponto do placar.
- A seed do jogo 1 é a do link; a do jogo n deriva dela. Cada jogo entra no histórico com id
  `<série>-g<n>` e tem o seu replay, sem esperar a série acabar.
- O bot não troca cartas. Quando perde, escolhe a ordem no setup, como qualquer jogador.
- Sem relógio, o cartão entre os jogos não anda sozinho. Depois de uma derrota por pontos ele
  oferece "Undo", que reabre o jogo (desistência é final). Indo para o sideboard ou para o próximo
  jogo, não há volta.
- "Rematch" no fim da série começa outra com seed nova.
- Módulos: `src/lib/sim/client/local-series.ts` (registro e transições, puro fora as três funções de
  `localStorage`), `src/app/practice/series/bot-series.ts` (abre o jogo certo e guarda o registro),
  `use-bot-series.tsx` (liga às telas) e `game-summary.ts` (motivo e battlefields do resultado,
  também usado no online). Testes `tests/unit/client/local-series.test.ts`,
  `tests/unit/app/practice-series-params.test.ts`,
  `tests/unit/app/practice-series-persistence.test.ts` e `tests/e2e/series-bot-1498.spec.ts`
  (`SERIES_SHOTS=<pasta>` grava as imagens).
- E2E contra o bot que esperam um jogo fixam "One game" com `pinOneGame` (`tests/e2e/helpers.ts`).
