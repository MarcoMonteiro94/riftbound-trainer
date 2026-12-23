# Arquitetura Online (Fase 7) — resumo

Data: 2026-12-18. Plano completo e evidências dos protótipos ficam no documento de
fábrica `multiplayer/architecture.md` (fora do repo). Este arquivo versiona o
desenho adotado e o contrato da I1 (`#801`).

## Objetivo e peças reaproveitadas

Dois humanos jogam uma partida completa no navegador: salas por código/link,
servidor autoritativo rodando o engine puro, snapshots redigidos por assento
(sem mão/deck/facedown/Hidden/opções alheias no tráfego), prioridade/chain/
showdown pelo engine, timeouts de ação, desconexão/reconexão, concede/rematch,
decks validados no servidor, persistência por config + log de intents + hash e
replay. Tudo local primeiro; transporte isolado (`ws`) e Postgres opcional.

Reuso direto: `applyIntent` strict, `projectState`, `resolveHandles`,
`legalIntents`, `replay`, `hashState`, `starterMatchSetup`, `validateDeck`,
`deckListToConfig`, `formatEvents` e a mesa da prática (via controller remoto
na I4). O engine continua puro (sem React/DB/relógio/RNG global).

## Decisões registradas

| ID  | Decisão                                                                                                                                                                                                                                                                                                                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Transporte em servidor Node WebSocket pequeno (`ws`), protocolo versionado `v: 1`, reconexão com `expectedSeq`. SSE/Realtime descartados na medição.                                                                                                                                                                                                                          |
| D2  | Redação na fronteira do servidor: snapshots só com `projectState`, `legal` redigido/verificado, `knownDefs` e log/eventos redigidos por assento. Nenhum `GameState`, evento cru ou intent completo no tráfego.                                                                                                                                                                |
| D3  | `MatchSession` autoritária e síncrona por partida: `applyIntent` strict, `resolveHandles`, `expectedSeq`, dedupe por `intentId`, assento vindo do token; nunca `trusted`.                                                                                                                                                                                                     |
| D4  | Retry automático só para `chooseBattlefield` e `mulligan` (#1030) em `stale_seq` enquanto o snapshot novo ainda mostra a escolha pendente; nenhum retry para prioridade, passe, decisão ou turno.                                                                                                                                                                             |
| D5  | Persistência write-through (Postgres/Drizzle) de config + log canônico + resultado; `MemoryOnlineStore` é o fallback local e a referência da guarda de `seq`.                                                                                                                                                                                                                 |
| D6  | Timeouts aplicam uma intenção legal normal (`chooseTimeoutIntent`), nunca `concede`; desconexão tem carência e, expirada, concede o ausente. Relógio/timers são do `RoomManager`.                                                                                                                                                                                             |
| D7  | Rematch exige voto dos dois assentos, cria nova partida com seed nova (`setup: "interactive"`) na mesma sala, ligada por `rematchOf`.                                                                                                                                                                                                                                         |
| D8  | Decks validados no servidor (`DeckChoice` → `DeckList` → `validateDeck` → `deckListToConfig`); ao oponente vai só o resumo público `{name, legend, champion}`.                                                                                                                                                                                                                |
| D9  | Reuso da UI via `RemoteMatchController` + modo online da mesa (sem fork).                                                                                                                                                                                                                                                                                                     |
| D10 | Espectador por último (I9): `projectSpectatorState` no engine e papel somente-leitura; não conta para lotação/timeout/rematch.                                                                                                                                                                                                                                                |
| D11 | Supabase Realtime não é o transporte; só adaptador futuro com canal privado + RLS/JWT por assento.                                                                                                                                                                                                                                                                            |
| D12 | E2E online em job próprio (`e2e-online`) com dois contextos Playwright, deck/seed fixos, scan de frames WS e reconnect/concede/rematch.                                                                                                                                                                                                                                       |
| D13 | Sala `practice` (`#980`): `practice` persistido em `RoomRecord`/`RoomView` (default false), escolhido no hub ao criar; Undo/Redo do histórico compartilhado no servidor para os dois assentos, nunca em sala normal/lobby/finished; `stateSync` completo com `seq` monotônico (wire seq separado do `GameState.seq`), `undone_intents` persistido e timers/redação rearmados. |

## Módulos e contratos (I1)

### Engine — `src/lib/sim/engine/projection.ts`

`projectState` e `resolveHandles` ficam intactos. Entram, exportados por
`engine/index.ts`:

- `HIDDEN_CARD_ID = "?"`: placeholder de id de carta oculta em evento.
- `projectEvents(before, after, events, viewer)`: `switch (event.kind)`
  exaustivo (`never` garante que evento novo não compila sem regra). Visível é
  `visibleCards(before, viewer) ∪ visibleCards(after, viewer)`. Ids fora dessa
  união viram `"?"` preservando comprimento de listas (contagens de compra/
  olhar/descarte/revelação). DefIds de fonte oculta (`abilityActivated`,
  `targeted.sourceDefId`, `unitKilled.lookBack`, payloads aninhados) viram
  `HIDDEN_DEF_ID`; `cardPlayed.defId` e `revealed.defIds` são públicos por
  regra. `lookBack` perde `seenBy` e redige ids aninhados.
- `seenCardsFor(before, after, events, viewer)`: mesmo contrato de `seenCards`
  do log do cliente; só cartas visíveis em algum dos estados; after vence.
- `projectLogEntry(before, result, viewer)`: `{ intent: { type, seat },
events: projectEvents(...), seen: seenCardsFor(...) }`. O intent nunca leva
  `cardId`, `payWith`, `answer` ou `expectedSeq`.
- `ProjectedLogEntry` é o tipo comum ao `WireLogEntry` do protocolo.

### Protocolo — `src/lib/sim/online/protocol.ts`

`PROTOCOL_VERSION = 1`, `MAX_MESSAGE_BYTES = 64 * 1024`, `MAX_NAME_LENGTH = 24`.
Tipos e schemas Zod v1 completos para:

- Cliente: `hello` (create/join/resume/spectate), `deck`, `ready`, `intent`
  (`intentId`, `expectedSeq`, `intent`), `rematch`, `leave`, `queue`, `ping`.
- Servidor: `welcome`, `room`, `matchStart`, `state`, `rejected`, `rematch`,
  `presence`, `clocks`, `queue`, `pong`, `error`.
- Snapshots: `DeckChoice` (`starter`/`saved`/`list` com deck list limitado),
  `RoomView`, `SeatView`, `MatchSnapshot`, `MatchClocks`, `PresenceView`,
  `RematchView`, `WireLogEntry`.

Envelopes são `strictObject` (chave desconhecida rejeitada), com limites de
nome, código de sala, sequência, nonce, seed, listas e tamanho total em bytes.
`parseClientMessage`/`parseServerMessage` aceitam objeto ou texto JSON e
devolvem `{ ok: true, message }` ou `{ ok: false, code, message }` com
`invalid_message`, `message_too_large` ou `unsupported_version`. Códigos de
transporte e rejeição (`TransportErrorCode`/`RejectionCode`) são enums Zod; os
códigos do engine entram via `ILLEGAL_INTENT_CODES`.

### Redação — `src/lib/sim/online/redact.ts`

- `knownDefs(view, defs, seen)`: defs das cartas visíveis na projeção mais as
  dos ids que o log redigido mostrou; nunca def de carta só oculta.
- `advanceKnownDefs(previous, view, defs, seen)`: avança esse conjunto com uma
  entrada redigida e devolve o mapa acumulado mais só as defs novas (delta
  `defsAdded` do frame `state`, sem redigir o log inteiro).
- `legalForSeat(state, seat, defs, rules)`: `legalIntents` strict +
  `assertLegalRedacted`, que lança erro de servidor se algum intent legal citar
  cardId oculto ou defId exclusivo de carta oculta (invariante testada).
- `wireLogEntryFor`/`redactLog`/`seenFromLog` e `buildMatchSnapshot`, que monta
  view, defs, legal, log, clocks, presence e rematch (defaults vazios até o
  RoomManager preencher).
- `buildSpectatorSnapshot`: hook que lança erro até a I9 (espectador terá
  projeção própria).

### Sessão — `src/lib/sim/online/session.ts`

`MatchSession` (classe com `fromConfig`/`fromPersisted`):

- `apply(seat, { intentId, expectedSeq, intent })`: valida envelope; dedupe de
  `intentId` (últimos 512) devolve `{ ok: true, duplicate: true }` sem avançar;
  `game_over` antes de `stale_seq`; confere `seat` do payload (`seat_mismatch`);
  sobrescreve `seat`/`expectedSeq` com o token e o envelope; `resolveHandles`
  (`invalid_reference` para oculto/inexistente); `applyIntent` strict
  (`invalid_intent` etc.). Toda rejeição devolve `{ ok: false, code, message,
seq }` sem tocar estado, seq nem rng. Sucesso devolve `events` internos
  (nunca serializar) e `entries` redigidas por assento.
- `legalFor(seat)`: cache por estado, via `legalForSeat` (caminho strict).
- `snapshotFor(seat, context?)`: snapshot completo (`matchStart`/`welcome`/
  `resume`): view projetada, defs conhecidas, legal, log redigido completo,
  clocks/presence/rematch do contexto ou defaults.
- `snapshotForSpectator`: snapshot completo do espectador (`welcome`/
  `matchStart`), com projeção própria e log sem `seen`.
- `incrementalStateFor(seat, previousDefs, context?)`: peças do frame `state`
  por ação: projeta só o estado atual, redige só a última entrada
  (`lastEntryFor`) e devolve `defs`/`defsAdded` incrementais; não percorre o
  histórico.
- `entryFor(seat, logIndex)`, `lastEntryFor(seat)`,
  `lastEntryForSpectator()`: entradas redigidas individuais (delta `state`).
- `lastIntent()`: último intent canônico aplicado (persistência sem copiar o
  log inteiro); `reconstructIntents()`: log canônico completo.
- `stateHash()`: `replay(config, log, defs)` + `hashState` reproduz o estado
  final.
- `fromPersisted(record, defs)`: reaplica o log strict e compara `defsHash`
  (`hashValue(defs)`), `seq`, `status` e `finalHash`; divergência/falha de
  replay vira `ReplayDriftError` com `code: "replay_drift"`. Antes de falhar,
  tenta de novo com `destinationsAtResolution` (#1418): partidas gravadas quando
  o destino de Move era pedido na resolução continuam de onde pararam.

### Timeouts — `src/lib/sim/online/timeouts.ts`

`chooseTimeoutIntent(state, seat, defs, rules?)` olha só `legalIntents` strict
sem `conceder`; devolve `null` se a partida acabou ou só resta conceder. Ordem
determinística: `passPriority` > `passFocus` > `endTurn` > `mulligan` com
`cardIds: []` > `chooseTurnOrder` ("first" se legal) > `startGame` >
`chooseBattlefield` (menor índice legal) > `decide` (primeiro candidato) >
primeiro candidato restante. `DEFAULT_TIMEOUT_POLICY` = 120 s de ação e 90 s de
carência de desconexão.

### Mulligan simultâneo — `#1030`

O mulligan (117) é decidido **ao mesmo tempo** pelos dois assentos, não em
ordem de turno. O estado expõe `turn.mulliganPending` (público: quem ainda não
enviou a escolha); a escolha em si fica em `hiddenMulligan` no `GameState`
completo do servidor e é omitida de toda projeção (`projectState`,
`projectSpectatorState`). Um `mulligan` válido emite só `mulliganChosen`
(`{ kind, seat }`), sem contagem nem cartas; mão, deck e RNG ficam intactos.
Quando o segundo assento trava (ou cada pendente estoura o próprio timeout),
os dois swaps resolvem atomicamente na ordem fixa `p1`, `p2`, emitindo os dois
eventos `mulligan` com a contagem e indo para `ready` com o First Player
inalterado. O mesmo fluxo vale para prática vs Bot/hot-seat, online e
espectador (que mostra os dois pendentes sem revelar escolhas). No online,
`stale_seq` de um mulligan ainda pendente é reenviado pela extensão `retry`
com o seq novo (os dois humanos podem clicar antes de receber o estado do
outro). Os timers de ação mantêm o prazo de cada assento pendente durante a
fase de mulligan, sem reiniciá-lo quando o outro assenta.

### Store — `src/lib/sim/online/store.ts`

Tipos `RoomRecord`, `MatchRecord`, `MatchProgress`, `NewRoomRecord`,
`NewMatchRecord`, interface `OnlineStore` (com `appendIntent` guardado por
`seq`) e `MemoryOnlineStore`: `createRoom` (id/timestamps/TTL, código único),
`findRoomByCode` (expira sala e partidas em cascata), `updateRoom`,
`createMatch` (seq 0, log vazio, `playing`), `getMatch`, `appendIntent`
(síncrono dentro do async, só avança se `match.seq === expectedSeq`), `close`.
Relógio, gerador de id e TTL são injetáveis.

TTL das salas (`#946`/`#1171`/`#1175`): sala criada com TTL ativo de 24 h;
partida finalizada encurta para `finishedRoomTtlMs` (30 s) quando um assento
sai ou desconecta; partida em curso abandonada por `leave` ou queda encurta
para `abandonedRoomTtlMs` (30 s). O lobby **não** encurta em queda de
WebSocket (aba fechada/celular suspenso): mantém o TTL ativo e continua em
memória para reabrir o link e retomar o assento com o mesmo seed/nome; só o
`leave` explícito do host fecha a sala (o do convidado liberta p2). O sweep não
descarta lobby com conexão ativa (`ONLINE_FINISHED_ROOM_TTL_MS` e
`ONLINE_ABANDONED_ROOM_TTL_MS` configuram os TTLs curtos).

### Decks — `src/lib/sim/online/decks.ts`

`resolveDeckChoice(choice, options?)`:

- `starter` → `STARTER_DECKS` (`annie`/`garen`);
- `saved` → callback `getSavedDeck(id, ownerId)`; o servidor liga o lookup ao
  repositório `decks` (`createPostgresSavedDeckLookup`, ids UUID; id malformado
  ou ausente vira `invalid_deck` claro) quando há Postgres; sem DB falha com
  `invalid_deck` ("Saved decks need the database");
- `list` → `DeckList` do cliente, com limites explícitos (`MAX_DECK_LIST_*` em
  `decks.ts`, equivalentes aos do protocolo) + `deckListSchema` + `validateDeck`.

Falhas viram `DeckChoiceError` (`code: "invalid_deck"`, `issues`, mensagens em
inglês); o servidor devolve `error` com `issues` e bloqueia `ready` até um deck
válido. Sucesso monta `{ choice, name, list, config, defs, unscriptedCount,
summary }` com `publicDeckSummary` (`{ name, legend, champion }`, nunca a
lista). `deckListToConfig` converte para `DeckConfig` + defs (tokens/scripts).
No lobby, `deck`/`ready` só mudam em `lobby`; trocar de deck desmarca `ready` e
um deck inválido limpa o deck do assento. No `startMatch`, `config`, `deckLists`
e `defs` (união dos dois decks) são congelados e persistidos com `defsHash`.
Seed vem de `hello create` (ou `randomBytes(4)`), aparece no `RoomView` desde o
lobby e é público. A UI (`/online` e `/online/room/<code>`) oferece seed
opcional no hub e seletor de decks no lobby (starters + saved via
`loadDeckCatalog`), mostra o resumo público do oponente e as issues de
validação.

## Invariantes e testes

- Nenhum cardId fora de `visibleCards(state, seat)` e nenhum defId exclusivo de
  fonte oculta em `view`, `legal`, `defs` ou `log` do JSON de
  `snapshotFor(seat)`; testado em starters seed 1/7 com partida real,
  setup interativo, `decision-look-top`, `decision-choose-objects`,
  `decision-yes-no` e `concede`.
- `seen`/log redigidos formatam em `formatEvents` sem perder contagem de
  cartas; intent no fio só `{ type, seat }`.
- `legalFor(seat)` igual ao `legalIntents` strict do engine e sem vazamento.
- Rejeições (`seat_mismatch`, `stale_seq`, `invalid_reference`,
  `invalid_intent`, `game_over`) preservam estado/seq/rng; duplicata não avança;
  replay e `fromPersisted` conferem hash (`replay_drift`).
- Timeout sempre legal, nunca `concede`, `null` em partida acabada/só-conceder;
  ordem coberta em setup, prioridade/chain, showdown, decisão, mulligan
  simultâneo (cada pendente no seu prazo, #1030), turnOrder, startGame e main
  phase.
- Protocolo: round-trip de tipos, rejeição de malformados/oversize, versão;
  `MemoryOnlineStore` respeita a guarda de `seq`.
- I1 não muda UI/rotas e não tem E2E de navegador (o primeiro E2E online nasce
  na I2; o gate de leak de frames WS fecha na I2/I5).

## Roadmap das issues

| Issue       | Entrega                                                                                                        |
| ----------- | -------------------------------------------------------------------------------------------------------------- |
| I1 (`#801`) | Este núcleo: projeção de log/eventos, protocolo v1, sessão autoritativa, redação, timeouts, store port, decks. |
| I2          | Servidor WebSocket + salas por código + transporte/reconexão + E2E de transporte.                              |
| I3          | Persistência Postgres (schema/migrations, repositório, reidratação por replay/hash).                           |
| I4          | Controller remoto e reuso da mesa (modo online) + lobby inicial.                                               |
| I5          | Decks validados no servidor, partida por deck/seed fixos e E2E de cartas no CI.                                |
| I6          | Dois humanos: prioridade/chain/showdown, timeouts, desconexão/reconexão.                                       |
| I7          | Concede e rematch com voto dos dois assentos.                                                                  |
| I8          | Matchmaking simples (fila).                                                                                    |
| I9          | Espectador: projeção própria, papel somente-leitura e UI.                                                      |

Regra de paralelismo: I2+I4 e I3+I4 são os únicos pares 100% disjuntos de
arquivos de produção; depois da I4, `rooms.ts`, `online-controller.ts`,
`match-lifecycle.tsx` e specs online viram pontos compartilhados.

## 17.2 Sub-issues paralelizáveis de I6–I9 (`#864`)

O refactor `#864` quebrou os pontos de contenção em fronteiras estáveis, sem
mudança de comportamento:

- **Servidor**: `rooms.ts` é só a fachada (fila serial, sweep, erros);
  `room-runtime.ts` guarda estado/helpers; `room-match.ts` aplica intents e
  inicia partidas; `handlers/registry.ts` registra um handler por mensagem/ação
  de `hello`; `extensions/{types,index}.ts` define os hooks de sala e cada
  feature nasce como stub no-op em `extensions/`. Os handlers `rematch`,
  `leave`, `queue` e `spectate` nascem como stubs `not_allowed`.
- **Controller/hooks**: `online-controller.ts` reexporta
  `online/controller.ts` sobre `online/types.ts` e
  `online/extensions/` (`rematch` real; `retry`, `queue` stubs no-op);
  `react/online.ts` reexporta um hook por feature.
- **UI**: `slots/` isola placas/relógios, avisos de presença/prioridade,
  ações de resultado/rematch/leave, link/watch e entradas do hub; `slots/online-room-slots.tsx`
  é a composição única. `online-lobby.tsx`/`online-room-panel.tsx` e
  `match-lifecycle.tsx` só consomem props de slot estáveis.

Arquivos-base do refactor ficam congelados (não editar em paralelo; uma
necessidade nova vira slot/extensão): `src/server/online/{rooms,room-types,room-runtime,room-match,room-support,extensions/index,extensions/types,handlers/registry}.ts`,
`src/lib/sim/client/{online-controller,online/controller,online/types,online/extensions/index}.ts`,
`src/lib/sim/client/react/{online,online-remote-read}.ts`, `src/app/online/{online-table,online-lobby,online-room-panel,online-hub,slots/online-room-slots}.tsx`,
`src/app/practice/{match-table,match-lifecycle}.tsx` (`online-room.tsx` fica exclusivo da I7a). Cada sub-issue abaixo lista
arquivos exclusivos (produção + testes); o E2E online roda em
`tests/e2e/online/*.spec.ts` no job `e2e-online` da I5 (`#805`).

| Sub-issue                       | Escopo                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Arquivos exclusivos (além dos testes/specs citados)                                                                                                                                                                                                                                                                                                                                                                                                      | Depende de                               | Critérios de aceite verificáveis                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **I6a** timers (#871)           | Timeout de ação: deadline por assento conectado com ação legal, intenção determinística via `chooseTimeoutIntent` (nunca `concede`), `MatchClocks.actionDeadlineAt`, pausa do ausente, cancela no fim/rematch, reagenda no resume. `ONLINE_ACTION_TIMEOUT_MS` já chega em `main.ts`.                                                                                                                                                                                    | `src/server/online/extensions/action-timers.ts`, `src/lib/sim/online/timeouts.ts`, `src/lib/sim/client/react/online-clocks.ts`, `src/app/online/slots/online-plates.ts`, `tests/unit/online/timeouts.test.ts`, `tests/unit/online/rooms-timers.test.ts`, `tests/e2e/online/timeouts.spec.ts`                                                                                                                                                             | `#805` (I5), `#864`                      | Unit (fake clock): deadline armado no snapshot para cada assento com ação legal; expiração aplica intent legal e o replay mantém o hash; pausa/retoma com desconexão; cancela no finished/rematch. E2E `timeouts.spec.ts`: servidor com timeout curto, um contexto para de agir, o outro vê o estado/log avançarem; frames sem leak.                                                                                                                                           |
| **I6b** grace (#872)            | Desconexão/graça/reconexão: `presence` connected + `MatchClocks.disconnectDeadlineAt`, carência antes de `concede` do ausente, resume dentro da graça devolve snapshot seq atual e cancela; retry restrito D4 (`chooseBattlefield` em `stale_seq` enquanto a escolha do viewer está pendente; nunca prioridade/passe/decisão/turno); backoff/heartbeat completo e banner de espera.                                                                                     | `src/server/online/extensions/disconnect-grace.ts`, `src/lib/sim/online/connection.ts`, `src/lib/sim/client/online/extensions/retry.ts`, `src/lib/sim/client/react/online-connection.ts`, `src/lib/sim/client/react/online-presence.ts`, `src/app/online/slots/presence-notice.tsx`, `tests/unit/online/connection.test.ts`, `tests/unit/online/rooms-grace.test.ts`, `tests/unit/online/controller-retry.test.ts`, `tests/e2e/online/reconnect.spec.ts` | `#805` (I5), `#864`                      | Unit (fake clock): queda marca `connected: false` e deadline; resume dentro da graça cancela e devolve snapshot atual; expiração concede do ausente (`finished`, `reason: "concede"`, vencedor o outro); socket substituído fecha `4001` sem reconectar; retry D4 só para `chooseBattlefield` pendente. E2E `reconnect.spec.ts`: contexto fecha/reabre e retoma o mesmo `seq`/estado; graça curta gera resultado; banner de presença; frames sem leak.                         |
| **I6c** chain UX (#873)         | UX de prioridade/chain/showdown para dois humanos: status de quem tem prioridade/foco/decisão, espera pelo oponente, dica de ação legal, sem ler a view do outro assento; avisos nos estados de espera/resultado do lifecycle.                                                                                                                                                                                                                                          | `src/app/online/slots/priority-notice.tsx`, `src/app/online/slots/lifecycle-notice.tsx`, `src/lib/sim/client/online/priority-state.ts`, `tests/unit/app/online-priority.test.tsx`, `tests/e2e/online/priority-chain-showdown.spec.ts`                                                                                                                                                                                                                    | `#805` (I5), `#864` (paralelo a I6a/I6b) | Unit: derivação pura de prioridade/foco/decisão a partir da view projetada + intents legais (nunca `getView` remoto); componentes mostram espera/dica nos estados certos. E2E `priority-chain-showdown.spec.ts`: dois contextos jogam spell/chain, ambos passam prioridade e veem o status; showdown com foco/passFocus; decisão espera o decididor; frames sem leak.                                                                                                          |
| **I7a** concede (#874)          | Concede e saída de sala: resultado "You conceded."/"Your opponent conceded." com log redigido; handler `leave` desliga o socket sem destruir token (preserva resume/rematch), broadcast de presença/sala; slots de sair no resultado e no painel; fluxo de Leave room envia `leave`.                                                                                                                                                                                    | `src/server/online/handlers/leave.ts`, `src/app/online/slots/result-concede.tsx`, `src/app/online/slots/room-leave-button.tsx`, `src/app/online/room/online-room.tsx`, `tests/unit/online/leave.test.ts`, `tests/e2e/online/concede.spec.ts`                                                                                                                                                                                                             | `#805` (I5), `#864`                      | Unit: `leave` remove conexão/presença sem apagar token; retomada por token continua válida; concede encerra a partida pelo caminho normal. E2E `concede.spec.ts`: um contexto clica Concede→confirma, ambos veem o resultado e o log redigido; Leave room volta a `/online` e o token não vaza; frames sem leak.                                                                                                                                                               |
| **I7b** rematch (#875)          | Rematch com voto dos dois assentos: `rematch` idempotente só em `finished` (nunca espectador), broadcast `rematch`/`room`, dois votos criam nova partida na mesma sala/decks/tokens com seed nova e `rematchOf`, broadcast `matchStart` (seq 0), cancela timers antigos; UI de voto/hint/Starting rematch e painel.                                                                                                                                                     | `src/server/online/handlers/rematch.ts`, `src/server/online/extensions/rematch.ts`, `src/lib/sim/client/online/extensions/rematch.ts`, `src/lib/sim/client/react/online-rematch.ts`, `src/app/online/slots/result-rematch.tsx`, `src/app/online/slots/room-rematch-button.tsx`, `tests/unit/online/rematch.test.ts`, `tests/e2e/online/rematch.spec.ts`                                                                                                  | `#805`, `#864`, I7a, I6a                 | Unit: voto duplicado não muda; voto durante `playing`/espectador → `not_allowed`; dois votos criam partida com seed diferente, mesmos decks/tokens e `rematchOf` persistido; partida antiga intacta no store; timers antigos cancelados. E2E `rematch.spec.ts`: após concede, A vota e o botão desabilita "Waiting for Opponent…"; B vota e ambos caem no setup do novo match com seed diferente; um voto só não inicia; frames sem leak.                                      |
| **I8a** matchmaker (#867)       | Matchmaker puro em memória: fila FIFO por modalidade casual, um ticket por conexão com `name`/`DeckChoice`/validação injetada, `cancel`/close/timeout removem, pareamento atômico de dois (nunca o mesmo socket), porta de criação de sala/partida e relógio injetado; sem UI/rede.                                                                                                                                                                                     | `src/server/online/matchmaker.ts`, `tests/unit/online/matchmaker.test.ts`                                                                                                                                                                                                                                                                                                                                                                                | `#805` (I5), `#864` (paralelo a tudo)    | Unit (relógio fake): FIFO; pareia dois; três entradas pareiam dois e deixam um `waiting`; cancel/close/timeout removem; mesmo socket não pareia consigo; deck inválido nunca entra; callback de criação recebe decks/assentos corretos. E2E coberto por `matchmaking.spec.ts` da I8b (sem UI própria).                                                                                                                                                                         |
| **I8b** queue UI (#876)         | Wiring + UI da fila: handler `queue` (join/cancel), servidor aceita `queue` sem `hello`, ligação ao matchmaker cria sala/partida e responde `queue matched` com `roomCode`/`seat`/`token`, cleanup no close/shutdown; hub "Quick match" com espera/cancelar/erro e navegação para a sala.                                                                                                                                                                               | `src/server/online/handlers/queue.ts`, `src/server/online/extensions/queue.ts`, `src/server/online/server.ts`, `src/server/online/queue-service.ts`, `src/lib/sim/client/online/extensions/queue.ts`, `src/app/online/slots/quick-match-entry.tsx`, `tests/unit/online/queue.test.ts`, `tests/e2e/online/matchmaking.spec.ts`                                                                                                                            | `#805`, `#864`, I8a                      | Unit (integração com store real em memória): dois clientes `queue join` recebem mesmo `roomCode`/assentos opostos e caem no snapshot seq 0 sem vazar decks/defs do outro; cancel/close/timeout; terceiro não pareia. E2E `matchmaking.spec.ts`: dois contextos clicam Quick match, são pareados e veem o setup; cancelar durante espera volta ao hub; terceiro fica fora; frames sem leak.                                                                                     |
| **I9a** spectator engine (#866) | `projectSpectatorState(state)` no engine puro: mãos e baralhos abertos ao espectador (decisão do Marco para a fase inicial, #929), collections removidas, facedown oculto, setup options/picks ocultos, `pendingDecision.options` `null`, `seenBy` privado invisível, `abilityUses`/`turnCounters.abilityPlayed` vazios, `rng`/`nextInstance` zerados, `hiddenFinalizedCards` omitido; projeção de eventos do espectador também aberta nas mãos/baralhos.               | `src/lib/sim/engine/projection.ts`, `src/lib/sim/engine/index.ts`, `tests/unit/engine/projection-spectator.test.ts`                                                                                                                                                                                                                                                                                                                                      | `#864` (paralelo a I6–I8)                | Unit engine: mãos/decks reais visíveis e preservados; facedown/collections/opções privadas fora do JSON; log do espectador aberto nas mãos/baralhos e sem `seen`/respostas privadas; `resolveHandles`/`projectState` intactos. E2E coberto por `spectator.spec.ts` da I9c.                                                                                                                                                                                                     |
| **I9b** spectator server (#877) | Wiring do espectador no servidor: `hello action:"spectate"` sem token, registo/limite de sockets, `snapshotForSpectator` com `projectSpectatorState`, defs das cartas visíveis (mãos/baralhos abertos), `legal: []`, log com `seen: {}`, broadcasts `state`/`matchStart`/`room`/`rematch`, `canSpectate`/`spectatorCount`/presença `spectators`, rejeitar intent/deck/ready/rematch/leave/queue de espectador com `not_allowed`, não conta lotação/graça/timeout/votos. | `src/server/online/handlers/spectate.ts`, `src/server/online/extensions/spectator.ts`, `src/server/online/spectator-hub.ts`, `src/lib/sim/online/redact.ts`, `src/lib/sim/online/session.ts`, `src/lib/sim/online/protocol.ts` (só se necessário), `tests/unit/online/spectator.test.ts`                                                                                                                                                                 | `#805`, `#864`, I9a                      | Unit: frames de espectador em partida real trazem mãos/baralhos abertos e nunca contêm facedown/collections nem opções privadas; intent/deck/ready/rematch/leave/queue de espectador → `not_allowed` sem mudar estado/seq/contagem; jogadores/timeout/votos não mudam; reconnect de espectador recebe snapshot atual; rematch manda novo `matchStart`. E2E coberto por `spectator.spec.ts` da I9c.                                                                             |
| **I9c** watch page (#878)       | Página `/online/watch/[code]` + `OnlineWatch` somente-leitura reutilizando board/log, nomes neutros "Player 1"/"Player 2", mãos dos dois jogadores abertas (fase inicial), sem controles/Concede/Setup/Undo/Rematch, "Match not started yet" em lobby, resultado final visível, link de assistir no lobby/painel/resultado/hub; usa `hello action:"spectate"` já aceito pelo protocolo/connection.                                                                      | `src/app/online/watch/[code]/page.tsx`, `src/app/online/online-watch.tsx`, `src/lib/sim/client/online/spectator-controller.ts`, `src/lib/sim/client/react/online-spectate.ts`, `src/app/online/slots/watch-entry.tsx`, `src/app/online/slots/watch-link.tsx`, `tests/unit/online/spectator-controller.test.ts`, `tests/e2e/online/spectator.spec.ts`                                                                                                     | `#805`, `#864`, I9b                      | Unit: controller de espectador é somente leitura (`legal: []`, dispatch/undo/redo falsos, sem view de assento). E2E `spectator.spec.ts`: dois contextos jogam via UI, terceiro abre `/online/watch/<code>` e vê o tabuleiro, as duas mãos abertas, as artes dos battlefields e a carta jogada em tempo real, sem botões de ação; frames WS do terceiro com mãos abertas e sem tokens ocultos; tentar agir não muda `data-seq`; queda de jogador não é afetada pelo espectador. |

Grupos que podem começar já em paralelo (depois de `#864` + `#805`): **I6a,
I6b, I6c, I7a, I8a, I9a**. Em seguida: **I7b** (após I7a/I6a), **I8b** (após
I8a), **I9b** (após I9a) e **I9c** (após I9b).

## Practice room: Undo/Redo online (#980)

Decisões conservadoras desta entrega:

- **Flag e persistência**: `RoomRecord.practice` (coluna `online_rooms.practice`,
  default `false`) e `RoomView.practice`; `hello create` aceita `practice?: boolean`
  e o hub `/online` oferece o checkbox "Practice room (Undo)" (default desligado).
  Quick match e salas existentes continuam normais. A flag acompanha a sala no
  rematch e na reidratação; salas normais rejeitam `undo`/`redo` com
  `not_allowed`.
- **Protocolo**: novas mensagens cliente `undo`/`redo` (`intentId`, `expectedSeq`)
  e mensagem servidor `stateSync` com o `MatchSnapshot` completo (view, defs,
  legal, log, clocks, presence, rematch, `practice`, `history`). Toast `state`
  incremental ganhou `history?`; `MatchSnapshot` carrega `practice` e `history`
  (`canUndo`, `canRedo`, `position`, `total`). `stateSync` e `state` repetem o
  guard de `seq` monotônico no `connection.ts`, no controller remoto e no
  controller de espectador.
- **Semântica**: o histórico é compartilhado (estilo prática local): cada intent
  aplicado é um passo; qualquer assento da sala `practice` pode desfazer o
  último passo ou refazer o próximo quando o servidor diz que há o que fazer.
  Um intent novo depois de um undo descarta o ramo de redo. O baseline de
  cenários e a revelação dos battlefields secretos (`battlefieldsRevealed`)
  ficam travados, como na prática local, para não virar leak/re-pick do
  oponente.
- **Determinismo e `seq`**: `MatchSession` guarda o histórico de intents e
  entradas redigidas; undo rebobina do início (`createGame` + prefixo) e redo
  reaplica o próximo intent pelo caminho strict — o `hashState`/`replay` do
  estado atual continua coerente. O `seq` do fio é um contador monotônico
  próprio (`session.seq`): nunca é reutilizado no undo/redo, enquanto
  `GameState.seq` volta ao índice do prefixo para manter decisões/replay
  determinísticos. `expectedSeq` de clientes compara com o `seq` do fio; o
  intent entregue ao engine usa o `state.seq` atual.
- **Coerência**: decisões/chain/showdown são estados determinísticos do prefixo
  reaplicado (não há decisão fantasma; legal é recalculado); a extensão de
  action timers observa `onStateSynced` e rearma deadlines com o novo `seq`;
  a graça de desconexão usa o `seq` do fio; `room-match` persiste o novo log
  aplicado + `undone_intents` com guarda `seq` (rollback em `storage_error`).
  Finish cancela/desabilita undo/redo (preserva o log aplicado e o hash final);
  rematch cria partida nova com histórico vazio; restart/reidratação do
  Postgres restaura o estado atual e o redo stack (`MatchSession.fromPersisted`).
- **Redação**: snapshots e `stateSync` continuam por assento via `projectState`
  e `projectLogEntry`; entries de redo são cacheadas com a mesma redação e o
  log aplicado/seen é reconstruído do prefixo (sem defs/cartas ocultas novas).
  Espectador recebe `stateSync` da própria projeção (`projectSpectatorState`,
  `legal: []`, log sem `seen`); ele nunca envia undo/redo (`not_allowed`).
- **UI**: `OnlineTable` passa `undoEnabled={room.practice === true}` para a
  mesma `MatchTable`/`UndoRedoControls` da prática (pills/atalhos no desktop e
  rail no celular) e o controller remoto expõe `canUndo/canRedo/undo/redo`
  (o popover de timeline local fica oculto no online, que só oferece passos
  sequenciais). Salas normais mantêm os controles ausentes. Lobby mostra o
  modo (`online-lobby-mode`, `data-practice`).
- **Testes**: `tests/unit/online/practice-undo.test.ts` cobre sessão, replay/hash,
  `seq` monotônico, decisão/battlefield lock, persistência/rollback/reidratação
  e timers; `tests/unit/app/online-practice-undo.test.tsx` cobre controles/
  mensagens/stateSync; `tests/e2e/online/practice-undo.spec.ts` cobre dois
  contextos desktop/mobile + espectador, reconnect, sala normal sem Undo,
  frames sem leak e ausência de scroll/quebra.

## Respond dialog online (#992, Opção A de #989)

Exceção deliberada ao "no modal in the way" para a janela de resposta: o
jogador com Priority sobre a ação do oponente e com uma resposta legal/jogável
vê um modal central (scrim; 620px em desktop/paisagem, 374px no celular) com a
carta/ação do oponente, as respostas legais (mini-arte, nome, timing, custo,
resumo e chip "Payable"), o primário dourado "Respond with …" e um Pass neutro
por extenso ("Pass — let … resolve" + hint). O antigo Resolve/Pass do painel
vira um "Respond…" neutro que só reabre o modal; o único jeito de passar é
dentro dele.

- **Derivação pura**: `src/lib/sim/client/online/response-window.ts`
  (`deriveResponseWindow`, `responseWindowKey` e helpers de rótulo) lê só a view
  projetada do próprio assento e os `legalIntents` dele. Devolve null fora de
  `playing`, com `pendingDecision`, Chain vazia, sem Priority, com o topo sendo
  ação do próprio assento, ou quando não há `playCard`/`hide`/`activateAbility`
  legal (só `passPriority`/`concede` etc.). Nunca recalcula custo/regra: agrupa
  os intents legais por carta/habilidade e despacha o intent canônico do engine.
  `responseWindowKey` = assento + item do topo + Priority + conjunto de respostas.
- **Superfície**: `src/app/online/slots/response-modal.tsx` +
  `response-modal.module.css`. `OnlineResponseProvider` envolve a mesa em
  `OnlineTable` (só no modo online; espectador nunca monta), fornece contexto ao
  `ChainAction` e ao `PriorityNotice`, renderiza o diálogo num portal para
  `document.body` com a mesa `inert`/`aria-hidden` e, ao minimizar, o slot do
  pill no fluxo (logo abaixo do header, não overlay). Foco inicial na resposta
  selecionada (nunca no Pass), focus trap, `aria-modal`, Escape minimiza (nunca
  passa), scrim não fecha. Reconnect mantém o diálogo com faixa `role="status"`
  e ações desabilitadas/timer "Paused"; sem `actionDeadlineAt` mostra "No timer";
  a expiração é sempre do servidor. Undo/Redo da sala Practice fecha/reabre
  pela própria derivação (chave que some limpa o minimizado; Ctrl+Z global segue
  ativo com o modal aberto); rematch/finished fecha; decisão pendente espera o
  DecisionHost existente depois de "Respond with …".
- **Anti-fadiga**: a chave minimizada vive em memória de sessão por controller
  (`WeakMap`, sem storage): re-render/resync/reconnect mantêm o modal
  minimizado para a mesma janela; nova ação do oponente (novo item/chave) abre
  de novo; janela que some limpa a chave; nunca autopassa.
- **Zoom nas cartas**: clicar/tocar na carta do oponente e em cada resposta legal
  (botão de ampliar com a mini-arte, `aria-label="Zoom <carta>"`, ou Enter/Space)
  abre o mesmo diálogo grande de `CardPreview` (#241/#981) com arte + nome/tipo +
  `rulesText`; fechar (Esc, ✕ ou fora) volta ao Respond dialog com a mesma
  seleção e não despacha ação. O backdrop do card preview fica acima da camada
  do respond (`z-index 90 > 80`) e o handler do respond ignora Esc/Tab enquanto o
  zoom está aberto.
- **Coexistência com Spotlight (#988) e PriorityNotice**: o Spotlight segue como
  estado ambiente atrás do scrim; o Respond dialog é a superfície da janela de
  resposta. Com o modal aberto a live region do PriorityNotice fica
  `aria-live="off"` (sem anúncio duplicado); durante a janela a dica vira
  "Respond to <ação> or Pass." e o CTA antigo não é o "Resolve". Cues/som não são
  duplicados: o modal não depende de som para ser notado.
- **Testes**: `tests/unit/client/online-response-window.test.ts` (derivação pura
  e chaves), `tests/unit/app/online-response-modal.test.tsx` (foco/teclado,
  Esc/minimizar/pill, Respond/Pass, zoom, reconnect, timer, PriorityNotice) e
  `tests/e2e/online/response-modal-992.spec.ts` (jogo real desktop 1440x900,
  celular 390x844 e paisagem 844x390: modal, Respond com Flash, Pass, zoom,
  minimizar/Escape, spectador sem modal, reconnect, Undo/Redo, sem scroll e
  alvos ≥44px).

## Casual/Ranked, Elo e temporada mensal (#1008)

A fila foi estendida com `mode: "casual" | "ranked"` (ausente = casual,
compatível com Quick match/clientes antigos). Casual aceita guest/conta e mantém
FIFO sem rating; Ranked exige `accountId` verificado no servidor (access token
Supabase via verifier injetável, ou HMAC local só no E2E com
`ONLINE_TEST_AUTH_SECRET`), recusa sem conta com `account_required`/`unauthorized`,
tem um ticket por conta e pareia por Elo com janela que cresce com a espera do
ticket mais antigo (base 100 + 25/s, menor diferença, timer `nextPairAt`, sem
starvation). O rating é aplicado uma vez por partida ranked finalizada
(`ranked_matches.match_id` PK + advisory lock/`FOR UPDATE`), em temporada mensal
UTC (`YYYY-MM`, reset 1500, temporadas anteriores preservadas; #1178); casual nunca
altera rating. Persistência em `ranked_profiles`/`ranked_matches` com RLS ligada
sem policies para terceiros, fallback `MemoryOnlineStore` e
`PostgresOnlineStore`. Protocolo: `mode`, `position` (1-based em `waiting`),
`rating` só do próprio jogador (view sem `accountId`), `mode` em `RoomView` e
`MatchSnapshot`, código `account_required`; `GET /ranked/me?season=YYYY-MM` exige
Bearer e devolve o próprio perfil (CORS pela allowlist do #995). O cliente ganhou
`queueJoinMessage`, `fetchOwnRankedProfile` e `useRankedProfile`, e `/online?mode=ranked`
seleciona o modo sem redesenhar o hub (#1005). Rate limit por conta em ações de
fila e mensagens autenticadas complementa o por IP/conexão do #995. Detalhes,
decisões de rating e limitações em [docs/ranked.md](./ranked.md).
