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

| ID  | Decisão                                                                                                                                                                                                        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Transporte em servidor Node WebSocket pequeno (`ws`), protocolo versionado `v: 1`, reconexão com `expectedSeq`. SSE/Realtime descartados na medição.                                                           |
| D2  | Redação na fronteira do servidor: snapshots só com `projectState`, `legal` redigido/verificado, `knownDefs` e log/eventos redigidos por assento. Nenhum `GameState`, evento cru ou intent completo no tráfego. |
| D3  | `MatchSession` autoritária e síncrona por partida: `applyIntent` strict, `resolveHandles`, `expectedSeq`, dedupe por `intentId`, assento vindo do token; nunca `trusted`.                                      |
| D4  | Retry automático só para `chooseBattlefield` em `stale_seq` enquanto o snapshot novo ainda mostra a escolha pendente; nenhum retry para prioridade, passe, decisão ou turno.                                   |
| D5  | Persistência write-through (Postgres/Drizzle) de config + log canônico + resultado; `MemoryOnlineStore` é o fallback local e a referência da guarda de `seq`.                                                  |
| D6  | Timeouts aplicam uma intenção legal normal (`chooseTimeoutIntent`), nunca `concede`; desconexão tem carência e, expirada, concede o ausente. Relógio/timers são do `RoomManager`.                              |
| D7  | Rematch exige voto dos dois assentos, cria nova partida com seed nova (`setup: "interactive"`) na mesma sala, ligada por `rematchOf`.                                                                          |
| D8  | Decks validados no servidor (`DeckChoice` → `DeckList` → `validateDeck` → `deckListToConfig`); ao oponente vai só o resumo público `{name, legend, champion}`.                                                 |
| D9  | Reuso da UI via `RemoteMatchController` + modo online da mesa (sem fork).                                                                                                                                      |
| D10 | Espectador por último (I9): `projectSpectatorState` no engine e papel somente-leitura; não conta para lotação/timeout/rematch.                                                                                 |
| D11 | Supabase Realtime não é o transporte; só adaptador futuro com canal privado + RLS/JWT por assento.                                                                                                             |
| D12 | E2E online em job próprio (`e2e-online`) com dois contextos Playwright, deck/seed fixos, scan de frames WS e reconnect/concede/rematch.                                                                        |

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
  `presence`, `queue`, `pong`, `error`.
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
- `snapshotFor(seat, context?)`: view projetada, defs conhecidas, legal, log
  redigido completo, clocks/presence/rematch do contexto ou defaults.
- `snapshotForSpectator`: reservado à I9.
- `entryFor(seat, logIndex)`: entrada redigida individual (delta `state`).
- `stateHash()`, `reconstructIntents()`: `replay(config, log, defs)` +
  `hashState` reproduz o estado final.
- `fromPersisted(record, defs)`: reaplica o log strict e compara `defsHash`
  (`hashValue(defs)`), `seq`, `status` e `finalHash`; divergência/falha de
  replay vira `ReplayDriftError` com `code: "replay_drift"`.

### Timeouts — `src/lib/sim/online/timeouts.ts`

`chooseTimeoutIntent(state, seat, defs, rules?)` olha só `legalIntents` strict
sem `conceder`; devolve `null` se a partida acabou ou só resta conceder. Ordem
determinística: `passPriority` > `passFocus` > `endTurn` > `mulligan` com
`cardIds: []` > `chooseTurnOrder` ("first" se legal) > `startGame` >
`chooseBattlefield` (menor índice legal) > `decide` (primeiro candidato) >
primeiro candidato restante. `DEFAULT_TIMEOUT_POLICY` = 120 s de ação e 90 s de
carência de desconexão.

### Store — `src/lib/sim/online/store.ts`

Tipos `RoomRecord`, `MatchRecord`, `MatchProgress`, `NewRoomRecord`,
`NewMatchRecord`, interface `OnlineStore` (com `appendIntent` guardado por
`seq`) e `MemoryOnlineStore`: `createRoom` (id/timestamps/TTL, código único),
`findRoomByCode` (expira sala e partidas em cascata), `updateRoom`,
`createMatch` (seq 0, log vazio, `playing`), `getMatch`, `appendIntent`
(síncrono dentro do async, só avança se `match.seq === expectedSeq`), `close`.
Relógio, gerador de id e TTL são injetáveis.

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
  ordem coberta em setup, prioridade/chain, showdown, decisão, mulligan,
  turnOrder, startGame e main phase.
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
