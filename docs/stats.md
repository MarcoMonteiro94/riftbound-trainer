# Estatísticas puras: contratos S3 (#1047)

Módulo puro em `src/lib/stats/` (S3 do plano #1044): métricas e utilitários para
S6 (APIs/consultas do usuário), S7 (`/you`) e S8 (`/stats` global). Não importa
React, Next, banco, rede ou storage; o tempo é injetável via `now` (os testes
sempre passam um `now` fixo; só quando omitido o default é `Date.now()`, como no
leaderboard). Os tipos são estruturais e aceitam `MatchHistoryRecord`/`DeckMeta`
de `src/lib/sim/online/history.ts` sem adapter.

Todos os textos que o jogador vê (erros de validação, avisos e rótulos) são em
inglês. Comentários e este documento podem ficar em português.

## Arquivos e exports

- `types.ts`: `StatsMatchRecord`, `StatsDeckSnapshot`, `StatsMatchKey` (structural
  typing com o histórico persistido; `StatsMode = "casual" | "ranked"`).
- `order.ts`: `compareText` (code units, independente de locale),
  `compareMatchKeysNewestFirst`, `sortMatchesNewestFirst`.
- `totals.ts`: `winRate`, `summarizeTotals`, `emptyTotals`, `outcomeForAccount`,
  `summarizeAccountMatches`, `streak`, `streakForAccount`, `validateTotals`.
- `sample.ts`: `STATS_THRESHOLDS`, `STATS_MIN_GLOBAL_SAMPLE` (20),
  `STATS_LOW_SAMPLE_THRESHOLD` (5), `STATS_MIN_MATCHUP_SAMPLE` (50),
  `STATS_MIN_DISTRIBUTION_GAMES` (1), `globalWinRate`, `hasGlobalWinRateSample`,
  `isLowSample`, `withSampleThresholds`, `sampleNotice`, `lowSampleNotice`,
  `NOT_ENOUGH_GAMES_LABEL`, `LOW_SAMPLE_LABEL`.
- `period.ts`: `seasonFor` (reexportado do ranked), `defaultSeason`,
  `seasonStartMs`, `seasonEndMs`, `periodRange`, `isInPeriod`, `isValidSeason`,
  `parsePeriodQueryParams`, `statsPeriodSchema`, `statsSeasonSchema`,
  `PERIOD_VALUES`, `DEFAULT_STATS_PERIOD` (`"all"`), `DAY_MS`.
- `cursor.ts`: `encodeMatchCursor`, `decodeMatchCursor`, `parseMatchCursor`,
  `validateMatchCursor`, `isOlderThanCursor`, `cursorFromRow`,
  `paginateMatchHistory`, `parsePageLimit`, `pageLimitSchema`,
  `StatsCursorError`, `DEFAULT_PAGE_LIMIT` (20), `MAX_PAGE_LIMIT` (100).
- `decks.ts`: `deckGroupKey`, `validateDeckSnapshot`, `deckUsageEntries`,
  `groupDecksBySnapshot`, `compareDeckUsage`, `topDecks`, `topDecksForAccount`,
  `topDecksGlobal`, `DEFAULT_TOP_DECKS_LIMIT` (5),
  `DEFAULT_GLOBAL_TOP_DECKS_LIMIT` (10).
- `format.ts`: `formatWinRate`, `formatRecord`, `formatStreak`, `formatDuration`,
  `formatUtcDate`, `formatUtcDateTime`, `isoUtc`, `formatPeriodLabel`,
  `EMPTY_VALUE` (`"—"`).
- `index.ts`: barrel de tudo.

## W-L, taxa e streak

- `winRate(wins, games)` devolve fração em `[0, 1]`; com `games === 0` devolve
  `null` (nunca `NaN`/divisão por zero). Contagens não inteiras/negativas ou
  `wins > games` lançam `RangeError`.
- `summarizeTotals(outcomes)` recebe `Iterable<"win" | "loss">` e devolve
  `{ games, wins, losses, winRate }`.
- `outcomeForAccount(record, accountId)` devolve `null` se a conta não jogou e,
  caso contrário, `{ matchId, finishedAt, result, ownDeck, opponentDeck }` na
  perspectiva da conta (vitória = `winnerSeat` igual ao assento da conta).
- `summarizeAccountMatches(records, accountId)` devolve totais gerais e
  `byMode: { casual, ranked }`, ignorando partidas de outras contas.
- `streak(matches)` ordena uma cópia por `finished_at desc, match_id desc`
  (desempate determinístico pelo `matchId` maior primeiro) e conta a sequência
  consecutiva a partir da partida mais recente. Sem partidas devolve `null`;
  caso contrário `{ kind: "win" | "loss", length }`. Nunca muta a entrada.
  `streakForAccount(records, accountId)` deriva o streak de uma conta.

Regra do plano: a streak exibida é sempre da janela "All" da conta; filtros de
período/modo não recalculam a streak sem aviso.

## Temporada e período (UTC)

- Temporada = mês UTC `YYYY-MM` via `seasonFor(timestampMs)`/`defaultSeason(now)`.
  A virada acontece em `00:00:00.000Z` do dia 1; `isValidSeason` rejeita mês 00/13,
  sem zero à esquerda, formatos extras e espaços, e o ano `0000` (o PostgreSQL
  não representa o ano zero em `timestamptz`: o ano aceito é `0001..9999`).
- `seasonStartMs(season)` = `YYYY-MM-01T00:00:00.000Z`; `seasonEndMs(season)` =
  `23:59:59.999Z` do último dia do mês (inclusive em ano bissexto e virada de ano).
- `periodRange({ period, season?, now? })` devolve
  `{ period, season, startMs, endMs }` com `startMs`/`endMs` **inclusivos**:
  - `7d`: `[now - 7 dias, now]`; `30d`: `[now - 30 dias, now]`;
  - `season`: `[seasonStartMs(season), seasonEndMs(season)]`; `season` explícito
    é validado, e ausente usa o mês UTC de `now` (default `Date.now()` só quando
    `now` é omitido);
  - `all`: `startMs = endMs = null`.
  - `season` informado fora de `period=season` é validado (erro se inválido) mas
    ignorado no intervalo; `season` retornado é `null` nos períodos não-season.
- `isInPeriod(finishedAt, range)` aplica os dois limites inclusivos (`all` aceita
  qualquer timestamp finito).
- `parsePeriodQueryParams(params, now?)` lê `period` (default `all`) e `season`
  (validado sempre que presente) e devolve `.ok: true, value: PeriodRange` ou
  `.ok: false, field: "period" | "season", error` em inglês. Parâmetros
  desconhecidos (ex.: `accountId`, `userId`) são ignorados — autorização nunca
  vem da query.

SQL esperado para S8/S6 (nunca interpolar strings cruas):

```sql
-- 7d/30d/season (startMs e endMs inclusivos)
finished_at >= $startMs AND finished_at <= $endMs
-- all: sem cláusula de tempo
```

## Cursor keyset do histórico (`/api/me/matches`)

Ordem canônica: `finished_at DESC, match_id DESC` (o `match_id` é comparado como
texto; para UUIDs canônicos em minúsculas, a ordem é a mesma do tipo `uuid`).

- Cursor = par `(finishedAt ms, matchId)` codificado em base64url opaco
  (`{"v":1,"t":<ms>,"m":"<matchId>"}`). `finishedAt` precisa ser inteiro seguro
  `>= 0`; `matchId` não vazio, `<= 128` caracteres, sem caracteres de controle.
- `encodeMatchCursor` valida antes de codificar; `decodeMatchCursor` lança
  `StatsCursorError` com a mensagem genérica `"Invalid cursor."` para qualquer
  token inválido (base64, JSON, versão, campos, tipos, tamanho > 512).
- `parseMatchCursor(raw)` trata `null`/`undefined` como primeira página
  (`{ ok: true, cursor: null }`); string vazia ou inválida devolve
  `{ ok: false, error: "Invalid cursor." }`.
- `parsePageLimit(raw)` lê `limit` (default 20, inteiro 1..100) com o mesmo
  formato `{ ok, value | error }`; `pageLimitSchema` valida string.
- Próxima página: usar o cursor do **último item devolvido** e o predicado

```sql
WHERE finished_at < $t OR (finished_at = $t AND match_id < $m)
ORDER BY finished_at DESC, match_id DESC
LIMIT $limit + 1
```

Se `rows.length > limit`, devolver os `limit` primeiros e `nextCursor` do último
item da página; senão `nextCursor = null`. `isOlderThanCursor(row, cursor)`
expressa o mesmo predicado em memória, e `paginateMatchHistory(rows, { cursor,
limit })` faz o fluxo completo (ordena, filtra após o cursor, pagina e devolve
`nextCursor`/`hasMore`) para testes/stores em memória. Empates de timestamp nunca
duplicam nem pulam porque `match_id` fecha a ordem total.

Privacidade: o cursor só carrega a chave da linha que o próprio usuário pediu
(timestamp + matchId); nunca inclui `accountId`, e-mail, nome ou deck, e não é
mecanismo de autorização (a consulta continua filtrando pela conta da sessão).

## Amostra mínima e rótulos

- Win rates **globais** (legendas, campeões, top decks, meta): `n >= 20`
  (`STATS_MIN_GLOBAL_SAMPLE`). `globalWinRate(wins, games)` devolve `null` abaixo
  de 20 (ou 0 jogos); `sampleNotice(games)` devolve `"Not enough games yet"` até
  19 e `null` a partir de 20. `withSampleThresholds(totals)` devolve
  `{ ...totals, winRate (null < 20), lowSample (true < 5) }`.
- Recortes por deck/matchup no perfil: `isLowSample(games)` é `true` para
  `n < 5` (`STATS_LOW_SAMPLE_THRESHOLD`) e `lowSampleNotice(games)` devolve
  `"Low sample"`; o W-L e o número de jogos continuam visíveis.
- Constantes para fases seguintes: matchup `n >= 50`
  (`STATS_MIN_MATCHUP_SAMPLE`); distribuição de rating considera `n >= 1`
  (`STATS_MIN_DISTRIBUTION_GAMES`). Todos os limiares ficam em
  `STATS_THRESHOLDS`.
- Sempre exibir o denominador (jogos) junto de W-L e win rate; nunca mostrar
  win rate isolado sem amostra.

## Top decks por snapshot

- `deckGroupKey(deck)`: deck `saved` agrupa só por `deck_id`
  (`["saved", deckId]`); `starter`/`custom` agrupam pelo snapshot completo
  `source + name + legend + champion`. `validateDeckSnapshot` espelha as
  invariantes do histórico (`saved` exige `deckId`; os demais exigem
  `deckId: null`; nome/legenda/campeão não vazios).
- Renomear um deck salvo não quebra nem divide o grupo: `groupDecksBySnapshot`
  agrupa pelo `deckId` e usa o snapshot mais recente do grupo (maior
  `finished_at`; empate pelo maior `matchId`) para `name`/`legend`/`champion`.
  Deck apagado continua no histórico porque o snapshot está na linha da partida
  (nenhuma consulta ao catálogo de decks é feita).
- `deckUsageEntries(matches, accountId?)`: com `accountId`, uma entrada por
  partida da conta (deck próprio + resultado na perspectiva da conta); sem
  `accountId`, duas entradas por partida (um deck por assento, com vitória/derrota
  na perspectiva do assento) para agregados globais.
- `groupDecksBySnapshot(entries)` devolve
  `{ key, source, deckId, name, legend, champion, games, wins, losses, lowSample }`
  ordenado por jogos desc, vitórias desc, depois nome/legenda/campeão/origem/
  deckId/key em code units (ordem total determinística).
- `topDecks(entries, limit = 5)` (`limit >= 0`), `topDecksForAccount(matches,
accountId, limit = 5)` e `topDecksGlobal(matches, limit = 10)`.

## Formatação e ordenação

- `compareText` usa `<`/`>` (code units), nunca `localeCompare`; usado em todas
  as ordenações. `sortMatchesNewestFirst` ordena por `finished_at desc,
match_id desc` numa cópia.
- `formatWinRate(rate | null)`: `null` → `"—"`; caso contrário porcentagem
  inteira arredondada (`2/3` → `"67%"`). Fora de `[0, 1]` lança `RangeError`.
- `formatRecord({ games, wins, losses })`: `0` jogos → `"—"`; senão
  `"12–8 · 60%"` (en dash `–` e middle dot `·`).
- `formatStreak(streak | null)`: `null` → `null` (a UI não mostra streak sem
  jogos); senão `"3-win streak"` / `"2-loss streak"`.
- `formatDuration(ms)`: `"42s"`, `"4m 05s"`, `"1h 01m"`.
- `isoUtc` / `formatUtcDate` / `formatUtcDateTime`: sempre UTC
  (`"2027-01-01"`, `"2027-01-01 00:00 UTC"`), sem depender do timezone local.
- `formatPeriodLabel(period, season?)`: `"Last 7 days (UTC)"`,
  `"Last 30 days (UTC)"`, `"All time (UTC)"`, `"December 2026 (UTC)"`.

## Uso por S6–S8

- **S6 (`/api/me/matches`, `/api/me/stats`)**: valide `period`/`season` com
  `parsePeriodQueryParams`, `limit` com `parsePageLimit` e `cursor` com
  `parseMatchCursor` (400 `invalid_request` com a mensagem em inglês). Consulte
  com o predicado keyset acima; monte resumo com `summarizeTotals` e
  `streakForAccount` (contrato em `docs/me-stats-api.md`).
  `Cache-Control: no-store`.
- **S7 (`/you`, detalhe)**: use `formatRecord`, `formatWinRate`,
  `formatStreak`, `formatDuration`, `formatUtcDate`, `formatUtcDateTime`,
  `formatPeriodLabel` e `lowSampleNotice`; datas/campos ISO UTC vêm da API.
  Nunca expor lista de cartas, mãos, log ou intents.
- **S8 (`/api/stats/global`, `/stats`)**: valide filtros com
  `parsePeriodQueryParams` (e Zod de `mode` `all|casual|ranked`); agregue por
  período/modo/temporada usando `periodRange`/`isInPeriod` no SQL;
  para linhas globais (legendas/campeões/decks) use `withSampleThresholds` /
  `globalWinRate` / `sampleNotice` (n >= 20) e `topDecksGlobal` (top 10).
  Cache curto privado sem PII.

## Estatísticas globais S8 (#1102)

- `src/lib/stats/global.ts` (puro, reexportado por `src/lib/stats`):
  `parseGlobalStatsQueryParams` (`period`/`season`/`mode` com Zod e `now`
  injetável), `globalStatsSample`/`globalStatsTotals`, `ratingBucketKey`,
  `buildRankedDistribution`, `recentSeasonOptions` e constantes de cache/limite.
  Parâmetros desconhecidos (ex.: `accountId`, `userId`) são ignorados.
- `GET /api/stats/global` (`src/app/api/stats/global/route.ts`): sessão
  obrigatória (#1042; 401 `unauthorized`), 400 `invalid_request` com mensagem
  em inglês, 500 `internal_error` genérico, sucesso com
  `Cache-Control: private, max-age=30, must-revalidate` e `Vary: Cookie` (a
  resposta não depende de identidade e não mistura usuários). Chama
  `getGlobalStats` (`src/lib/db/global-stats.ts`) sob `readWithDeadline`.
- Filtros: `period=7d|30d|season|all` (default `all`), `mode=all|casual|ranked`
  (default `all`), `season=YYYY-MM` (validado sempre; default = mês UTC atual
  quando `period=season`). `season` é `null` fora de `period=season`.
- Payload público: `{ period, season, mode, currentSeason, periodLabel, totals,
byMode, legends, champions, deckPairs, topDecks, rankedDistribution }`.
  `totals` = `{ matches, activePlayers, games, wins, losses, winRate,
lowSample, notice }` onde `games = 2 * matches` (um W e um L por partida);
  `byMode` separa `casual`/`ranked` no período ignorando o filtro `mode`.
  Linhas de legendas/campeões/pares/decks = `{ ..., games, wins, losses,
winRate, lowSample, notice }` com `winRate` só em n >= 20,
  `notice: "Not enough games yet"` abaixo disso e `lowSample` em n < 5.
- Agregação no Postgres via `LATERAL VALUES` dos dois lados de cada partida,
  filtros de período/modo em `finished_at`/`mode` (índices existentes) e top
  listas (até 10) ordenadas por jogos desc, vitórias desc e texto
  `COLLATE "C"`. Decks `saved` agrupam por `deck_id` usando o snapshot mais
  recente; `starter`/`custom` agrupam pelo snapshot completo. Nunca saem
  `accountId`, UUID, e-mail, `deckId` nem lista de cartas. Todos os agregados
  saem de uma única query/round-trip com CTEs materializadas (#1111), para
  caber no `readWithDeadline` de 4 s; o pool `pg` max 10 (#1135) substituiu o
  `max: 1` do #1066/#1109.
- `rankedDistribution`: `null` em `mode=casual`; senão
  `{ season, totalPlayers, buckets }` de `ranked_profiles` da temporada
  (`period=season` usa a temporada selecionada; os demais períodos usam o mês
  UTC atual), só com `games >= 1`, buckets de 100 (`Under 1000` …
  `1500–1599`, `1600+`), incluindo zeros.
- Página `/stats` (`src/app/stats/`, tela nova do meta #1290): RSC no shell
  apenas com `requirePageUser`, gate beta, metadata e validação da URL
  (`tab/mode/period/season/legend`; sem leitura DB no SSR); `stats-screen.tsx`
  consome `/api/stats/meta` e `/api/stats/meta/legend` (contrato em
  `src/lib/stats/meta-contract.ts`, lookup em `meta-math.ts`), com abas Tier
  list / By Legend / Matchups, barra fixa de filtros Ranked/Casual/All e
  7d/30d/Season/All time na URL (`popstate` restaura), transição esmaecida sem
  pular, cache local para offline, link direto com aba/Legend e estados
  loading/slow/refreshing/empty/few/filter/one/many/long-name/old/mirror/error/
  partial/offline/expired/badlink. A API antiga `/api/stats/global` continua
  funcionando (o cliente dela não é mais a tela). Popular decks abrem no deck
  builder em `/decks/new?list=...` com a lista carregada.
- Testes: `tests/unit/stats/global.test.ts`,
  `tests/unit/stats/meta-math.test.ts`, `tests/unit/app/stats-global-route.test.ts`,
  `stats-page.test.tsx`, `stats-data.test.ts`, `stats-screen.test.tsx`,
  `stats-view.test.tsx`, `tests/db/global-stats.test.ts`,
  `tests/db/global-stats-sample.test.ts` e
  `tests/e2e/stats-meta-1290.spec.ts` e
  `tests/e2e/stats-meta-real-1290.spec.ts` (este sem mock, contra o Postgres
  semeado por `tests/support/meta-stats-seed.ts`; screenshots em
  `docs/screenshots/i1290/`). O leaderboard segue o mesmo padrão de cliente
  (`leaderboard-screen.tsx`/`leaderboard-data.ts`, #1133) em
  `tests/unit/app/leaderboard-*.test.*` e `tests/e2e/leaderboard.spec.ts`.

## APIs do meta (#1289)

Duas rotas novas alimentam a tela de Estatísticas do meta (`/stats`), com o
contrato público em `src/lib/stats/meta-contract.ts` (Zod; o mesmo arquivo é
consumido pela tela):

- `GET /api/stats/meta?period=&season=&mode=` → `metaOverviewSchema`
  (`{ period, season, mode, periodLabel, updatedAt, matches, players, legends,
cells, mirrors }`).
- `GET /api/stats/meta/legend?legend=&period=&season=&mode=` →
  `metaLegendDetailSchema` (`{ ...filtros, legend, lists, cards, battlefields,
hands, popularDecks }`).

Ambas usam a mesma sessão + gate beta (`requireApiBetaUser`, 401
`unauthorized` / 403 `beta_required`), a mesma validação de
`period`/`season`/`mode` de `/api/stats/global` (`parseGlobalStatsQueryParams`;
400 `invalid_request` com mensagem em inglês), o mesmo cache privado curto
(`Cache-Control: private, max-age=30, must-revalidate` + `Vary: Cookie`) e o
mesmo deadline de leitura (`readWithDeadline`, 4 s). `updatedAt` é o instante
UTC da resposta em ISO 8601. `legend` fora do catálogo de cartas (ou ausente na
rota de detalhe) devolve 404 `{ error: "unknown_legend", message: "Unknown
legend." }` sem tocar o banco. Erros internos devolvem 500 `internal_error`
genérico, sem detalhes. A rota global continua inalterada.

Agregação em `src/lib/db/meta-stats.ts` (`getMetaOverview`,
`getMetaLegendDetail`), uma única query por rota com CTEs materializadas,
parâmetro `db` e agregação no Postgres, no mesmo estilo de `global-stats.ts`:

- **Elegibilidade:** só partidas online entre duas contas distintas (as duas
  `*_account_id` preenchidas e diferentes). Prática, guest, treino e partidas
  com uma conta nula ficam fora de todos os números. `mode=ranked|casual|all`;
  em qualquer período, `matches` de `all` é a soma de `ranked` + `casual`.
- **Overview:** `matches` conta partidas elegíveis (inclusive espelhos);
  `players` conta contas distintas nelas. `legends` traz por Legend `games`/
  `wins` (sem espelho), `mirrors`, `players` (contas distintas, com espelho),
  `first`/`second` (só jogos não-espelho com `first_player` gravado, na
  perspectiva da Legend) e `medianTurns` (`percentile_cont(0.5)` sobre `turns`
  não nulo; `null`, nunca zero, quando não há turnos). `cells` tem uma linha por
  par ordenado de Legends diferentes na perspectiva de `legend`; `first.games`
  - `second.games <= games` e cada célula tem a inversa (`games` igual, `wins`
    complementar, `first`/`second` espelhados com vitórias complementares).
    `mirrors` tem `matches` (partidas com as duas Legends iguais), `first`
    (vitórias de quem jogou primeiro entre as partidas com ordem gravada) e
    `medianTurns` do espelho.
- **Detalhe da Legend:** `lists` = lados de partida daquela Legend com lista
  gravada em `match_history_deck_cards` (0 = "Not tracked yet"). `cards` agrega
  só a seção `main`: `lists` (lados que usam a carta), `copies` =
  `[listas com 1 cópia, com 2, com 3+]` (3 ou mais na última) e
  `totalCopies`. `battlefields` traz `{ card, lists }` à parte. `hands` conta
  mãos por assento: `tracked` = lados com alguma mão gravada, `keptAll` = mãos
  cujo `mulligan_returned` é array vazio, e `cards` = aparições na oferecida
  (`opening`), devolvida (`returned`) e mantida (`kept`), uma vez por mão
  mesmo com cópias repetidas. `popularDecks` lista até 3 listas idênticas
  (Champion + `main` + `rune` + `battlefield`, com cópias) usadas por 3 ou mais
  contas distintas, com `players` (contas distintas), `games`/`wins` (lados),
  sem nome de deck ou de jogador.
- **Partidas antigas/parciais:** sem ordem, turnos, lista ou mão, a partida
  conta no que tem (partida, Legend, célula) e fica fora dos agregados que
  dependem do dado ausente; `medianTurns` fica `null`, `lists`/`hands.tracked`
  ficam 0 e as listas vazias não inventam cartas.
- **Ordenação determinística:** Legends por `games desc, wins desc, legend`;
  células por `games desc, legend, opponent`; espelhos por `matches desc,
legend`; cartas por `lists desc, totalCopies desc, card`; battlefields por
  `lists desc, card`; mãos por `opening desc, kept desc, returned desc, card`;
  decks populares por `games desc, wins desc` (assinatura textual como
  desempate); listas de cartas de um deck popular por nome da carta. Todos os
  desempates usam `COLLATE "C"`.
- **Privacidade:** a resposta é montada só com agregados e validada pelo
  schema Zod do contrato; nenhuma conta, UUID, e-mail, nome de jogador, id ou
  nome de deck sai (a query nem seleciona `deck_name`/`p1_deck_id`).

Sem migration nesta issue: os índices existentes de `match_history`
(`finished_at`, `mode+finished_at`, `season+mode` e a PK de
`match_history_deck_cards`) bastam. Com 20 mil partidas locais, as duas rotas
ficam bem abaixo de 1 s (medição no PR; `EXPLAIN ANALYZE` usa `Bitmap Index Scan`
em `match_history_finished_idx` e `Index Scan` na PK de
`match_history_deck_cards`). Testes: `tests/unit/stats/meta-contract.test.ts`,
`tests/unit/app/meta-stats-route.test.ts`, `tests/db/meta-stats.test.ts`
(números montados à mão + invariantes e performance com 20 mil partidas via
`tests/support/meta-stats-seed.ts`).

## Testes

`tests/unit/stats/`: `totals.test.ts`, `period.test.ts`, `cursor.test.ts`,
`sample.test.ts`, `decks.test.ts`, `format.test.ts`, `contracts.test.ts`
(cobre virada de mês/ano UTC, 0 jogos, empates de timestamp, streaks de
vitórias/derrotas, decks renomeados/apagados no snapshot, bordas do cursor,
amostra mínima, formatação/ordenação determinística e compatibilidade de tipos
com `MatchHistoryRecord`).

---

# Estatísticas — operação, testes e verificação (#1044/#1046/#1048/#1049)

Runbook curto do histórico de partidas online (`match_history`), da ingestão no
servidor WS, do leaderboard Ranked e do seed/E2E isolado. Escopo do MVP: partidas
online Casual/Ranked/privadas **finalizadas com dois assentos autenticados e
distintos**; prática, guest e abandono sem resultado não entram. Nada aqui deve
ser executado contra o Supabase de produção fora das queries de verificação
agregadas e do `pnpm db:migrate` do deploy.

## Como rodar localmente

O seed/E2E de estatísticas só aceita Postgres local/CI (loopback): `localhost`,
`127.0.0.1` ou `::1`. `tests/support/stats-database.ts` aborta com erro se
`DATABASE_URL` apontar para Supabase/pooler/outro host ou se `NODE_ENV=production`;
sem `DATABASE_URL`, os specs E2E são pulados (nunca viram no-op silencioso numa
URL de produção). Nunca use a URL de produção neste fluxo.

```sh
# Unit (sem banco): guarda, fixtures e logs estruturados
pnpm test tests/unit/stats tests/unit/online/stats.test.ts

# DB: cada execução cria um banco novo, aplica supabase/migrations do zero e o descarta
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres pnpm test:db

# E2E isolado de seed/leaderboard (desktop; precisa de build + Postgres local migrado)
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres \
  pnpm exec playwright test tests/e2e/stats-seed-1049.spec.ts --project=desktop

# E2E de ingestão real (dois navegadores, sala privada casual, `match_history` + log)
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres E2E_ONLINE=1 \
  pnpm exec playwright test tests/e2e/online/stats-1049.spec.ts --project=online
```

O helper reutilizável `tests/support/stats-seed.ts` (`seedStatsData`) cria contas
de teste em `auth.users`/`profiles`, deck salvo + cartas, duas partidas em
`match_history` (casual e ranked), perfis e partida em `ranked_matches`/`ranked_profiles`
e limpa tudo por id em `cleanup()`. O E2E usa uma temporada passada aleatória
(1901–1999) para não colidir com o leaderboard atual nem com execuções paralelas;
`tests/db/stats.test.ts` cobre seed, leitura do leaderboard e limpeza no banco
efêmero.

## Queries de verificação (agregadas, sem PII)

Somente contagens/agregados; não selecione e-mail, nome, token ou `account_id`
individual em logs/relatórios. `match_history` não tem FK para salas/partidas/decks
e sobrevive ao sweep das salas (~30 s).

```sql
-- volume atual por tabela
select 'match_history' as tabela, count(*)::int as linhas from match_history
union all select 'ranked_profiles', count(*)::int from ranked_profiles
union all select 'ranked_matches', count(*)::int from ranked_matches;

-- partidas por temporada UTC e modo (últimas 24h e total)
select season, mode, count(*)::int as partidas
from match_history
group by season, mode
order by season desc, mode;

select count(*)::int as partidas_24h
from match_history
where finished_at >= now() - interval '24 hours';

-- jogadores ativos distintos por modo (sem expor contas)
select mode, count(distinct account_id)::int as jogadores
from (
  select mode, p1_account_id as account_id from match_history where p1_account_id is not null
  union all
  select mode, p2_account_id as account_id from match_history where p2_account_id is not null
) seats
group by mode;

-- motivos de fim e duração agregada
select end_reason, count(*)::int as partidas, round(avg(duration_ms))::int as duracao_media_ms
from match_history
group by end_reason;

-- distribuição de decks por origem (snapshot; sem nomes de jogadores)
select p1_deck_source as origem, count(*)::int as escolhas
from match_history
group by p1_deck_source
order by escolhas desc;

-- temporadas ranked com jogos (base do leaderboard)
select season, count(*) filter (where games > 0)::int as contas_com_jogos,
       sum(games)::int as jogos_somados
from ranked_profiles
group by season
order by season desc;

-- RLS/grants de match_history (esperado: rls = true, 0 policies)
select c.relrowsecurity as rls
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'match_history';

select count(*)::int as policies
from pg_policies where schemaname = 'public' and tablename = 'match_history';
```

## Backfill, retenção, privacidade e RLS

- **Backfill:** no-op hoje. A verificação read-only de 2026-12-20 encontrou
  `match_history` vazia (e `online_rooms`/`online_matches`/`ranked_*` zerados);
  `0009_stats.sql` só cria a tabela/índices/RLS e `online_matches.deck_meta`.
  Não há script que escreva em produção. Se um ambiente futuro tiver
  `ranked_matches` sem histórico, um backfill idempotente (por `match_id`, só
  `mode='ranked'`, decks sentinela) pode ser escrito depois; não é feito agora.
- **Retenção:** `match_history` guarda uma linha enxuta por partida finalizada e
  pode ser retida indefinidamente; não contém `intents`, log ou `deck_lists`.
  `online_rooms`/`online_matches` continuam efêmeros (TTL curto de sala finalizada
  ~30 s depois que um assento desconecta/sai, ou TTL ativo enquanto os dois seguem
  conectados no resultado, #1171; sweep a cada 10 s; cascade de `online_matches`
  não afeta `match_history`).
- **Privacidade:** a tabela guarda só UUIDs (pseudoidentificadores), motivo/duração/
  temporada e snapshot público do deck (origem, nome, legenda, campeão). Nunca
  nome/e-mail/token/listas de cartas/intents. O histórico pessoal será lido por
  sessão quando a UI/API S6/S7 existir; o leaderboard público projeta só
  `display_name` (fallback `Player`), rating/peak/jogos/W-L, sem UUID/e-mail.
  Exclusão de conta no Auth cascateia `profiles`, mas as linhas pseudônimas de
  `match_history` permanecem para integridade dos agregados; anonimização/deleção
  sob pedido fica para a fase 2 (documentada no plano #1044).
- **RLS:** `match_history` tem RLS ligada e **sem policies**; `anon`/`authenticated`
  não leem nem escrevem; grant só para `service_role` quando existe. O dono do
  banco (`postgres`) usado pelo app/WS ignora RLS, como em `ranked_*`/`online_*`.
  Autorização do app virá da sessão (`getSessionUser()`), nunca de `accountId` de
  query/body.

## Checagem pós-deploy

1. Aplique as migrations pela session pooler:
   `DIRECT_DATABASE_URL=... pnpm db:migrate`; rode as queries acima e confirme a
   tabela, os 5 índices, RLS ligada e 0 policies. Baseline costuma ser 0 linhas.
2. Em produção, faça login com **duas contas distintas** e jogue uma sala privada
   casual até o fim (ex.: um assento concede). Aguarde o sweep (~40 s).
3. Rode a contagem por 24 h/período e confirme +1 partida; se tiver o `match_id`,
   `select match_id, mode, season, end_reason, winner_seat, duration_ms from match_history where match_id = '...'`
   deve mostrar a linha (sem PII).
4. No log do servidor WS (Fly/compose, JSON por linha), procure
   `stats_ingest_recorded` com o mesmo `matchId`, `mode` e `season`; não deve
   haver `stats_ingest_failed` para ele. Nenhuma linha de log deve conter token,
   e-mail ou nome de jogador.
5. Confirme que `/api/leaderboard` segue respondendo 200 com `Cache-Control`
   privado e sem UUID/e-mail; partidas practice/guest/abandonadas não aumentam
   `match_history`. O `GET /readyz` continua 200.

## Logs estruturados `stats_ingest_*`

Emitidos por `src/server/online/extensions/stats.ts` via
`createStructuredLogger` (`src/server/online/log.ts`): uma linha JSON por evento,
campos no topo (`time`, `level`, `event`, ...), texto sensível redigido. Eventos:

| Evento                      | Nível | Campos                                      | Quando                                                                                        |
| --------------------------- | ----- | ------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `stats_ingest_recorded`     | info  | `matchId`, `mode`, `season`                 | linha gravada (ou já existente: idempotente por `match_id`)                                   |
| `stats_ingest_skipped`      | info  | `matchId`, `reason`                         | `practice`, `invalid_mode`, `not_finished`, `missing_account`, `same_account`, `missing_deck` |
| `stats_ingest_failed`       | error | `matchId`, `reason: "store_error"`, `error` | falha após 2 tentativas (retry curto de 25 ms)                                                |
| `stats_details_failed`      | warn  | `matchId`, `error`                          | falha ao derivar/gravar os detalhes da #1282; a linha base e o resultado seguem normais       |
| `stats_match_lookup_failed` | warn  | `matchId`, `error`                          | falha ao ler `online_matches`; segue com `createdAt`/decks resolvidos da sala                 |

Nunca logue token, nome de assento, e-mail, `accountId` ou nome do deck; `error` é
um resumo de uma linha redigido (sem stack). A extensão captura erros e nunca
derruba o broadcast do resultado; antes de transmitir o estado/room final, o
servidor aguarda a ingestão (`onMatchFinished` antes do broadcast) e expõe
`historyAvailable` no `RoomView` (`false` quando a linha não foi gravada, o que
omite o link "View in history"); a idempotência (`ON CONFLICT (match_id) DO NOTHING`)
permite retry sem duplicar. Para conferir após um deploy, filtre apenas linhas
com `event` iniciando em `stats_ingest_` e valide `matchId` + `reason`/`mode`.

## Smoke manual documentado

1. Suba o app e o servidor online locais com Postgres local migrado
   (`DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres`).
2. Abra `/online?seed=7` em duas janelas autenticadas com contas diferentes,
   crie uma sala privada, entre com o código, marque Ready nos dois assentos,
   avance o setup interativo e clique **Concede** → **Concede game** em um deles.
3. Resultado esperado: ambos veem o resultado (`You conceded.` / `Your opponent conceded.`),
   o log de turno mostra o concede e o `seq` final coincide.
4. Rode a query de contagem e confirme +1 linha em `match_history` com
   `mode='casual'`, `end_reason='concede'`, vencedor no assento oposto e decks
   starter/respectivos; aguarde >40 s e confirme que a linha continua após o
   sweep da sala.
5. No stdout do servidor online, confirme um `stats_ingest_recorded` JSON com o
   `matchId` da partida e nenhum `stats_ingest_failed` nem PII/token.
6. Repita um caso practice (`Practice room`) ou partida abandonada (Leave room
   antes do resultado): não deve aparecer linha nova nem `stats_ingest_recorded`
   (practice gera `stats_ingest_skipped` com `reason: "practice"`).
7. Para o seed isolado do leaderboard: rode o E2E
   `tests/e2e/stats-seed-1049.spec.ts`; ele cria os dados numa temporada passada,
   verifica `/leaderboard` e `/api/leaderboard`, apaga tudo e confirma o estado
   vazio. Sem `DATABASE_URL` local o spec é pulado; com URL de produção aborta.

Itens de UI/API de histórico pessoal (`/you`, `/stats`) e seus E2Es entram nas
issues S6/S7/S8; este runbook cobre schema/ingestão/leaderboard/seed/observabilidade.

## Detalhes por partida e mãos (#1282)

Base para a futura área de estatísticas do meta (matchup por ordem de jogada,
duração em turnos, cartas por deck e mão inicial). A migration aditiva
`0014_history_details.sql` adiciona colunas nullable em `match_history` e a
tabela `match_history_deck_cards` (PK `match_id, seat, section, card_name`,
RLS ligada sem policies e grants só de `service_role`, como `match_history`).

- Colunas em `match_history` (todas nulas em partidas antigas):
  `first_player` (`p1`/`p2`), `turns` (>= 0), `p1_score`/`p2_score` (>= 0),
  `p1_battlefield`/`p2_battlefield`, `p1_opening_hand`/`p2_opening_hand`,
  `p1_mulligan_returned`/`p2_mulligan_returned`, `p1_hand_kept`/`p2_hand_kept`
  (jsonb array de nomes canônicos) e `details_recorded_at` (marcador de
  idempotência; a escrita condicional só preenche quando ainda é null).
- `match_history_deck_cards`: snapshot consultável por carta da lista de cada
  assento — `section` em `main`/`rune`/`battlefield`, `card_name` canônico e
  `copies` (1..99); índice `(card_name, section)` para agregações por carta.
  FK para `match_history(match_id)` com `ON DELETE CASCADE` (apagar a linha
  base apaga o snapshot; o histórico em si continua desacoplado de salas/decks).
- Derivação pura em `src/lib/sim/online/history-details.ts`
  (`deriveMatchHistoryDetails`, `deckCardsFromList`,
  `validateMatchHistoryDetailsInput`): usa o estado final do servidor para
  `firstPlayer` (inclusive após `chooseTurnOrder`), turnos (`turn.number`),
  placar (`players[seat].points`) e battlefields usados (`battlefields`), as
  listas congeladas do match e reproduz só o prefixo de setup do log canônico
  (`createGame` + `applyIntent`) para capturar a mão inicial oferecida, as
  cartas devolvidas no mulligan e a mão mantida. Nada vem do cliente.
- Gravação em `src/server/online/extensions/stats.ts`: logo depois de
  `recordMatchHistory` (mesmo `onMatchFinished`, mesma idempotência por
  `matchId`) chama `recordMatchHistoryDetails`; qualquer falha é logada como
  `stats_details_failed` (sem PII/token) e nunca impede o resultado, o rating
  Ranked nem a linha atual de `match_history`/`historyAvailable`.
- Privacidade: listas e mãos são só persistência e consultas internas de
  agregação. Desde a #1310, `/api/me/matches/[id]` devolve só a **sua** mão
  inicial, primeiros turnos/battlefields/placar e `deckExists` (`details`);
  a mão, as cartas e o nome do deck do oponente nunca saem em nenhuma API
  (`/api/me/matches`, `/api/me/stats`, `/api/stats/global`,
  `/api/leaderboard`) nem tela (`/you`, `/stats`, `/leaderboard`). A tabela
  `match_history_deck_cards` continua sem leitura pública.
- Testes: `tests/unit/stats/history-details.test.ts` (com/sem mulligan,
  concede no turno 1, `chooseTurnOrder`, setup automático e concede no setup),
  `tests/unit/stats/history-details-ingest.test.ts` (gravação e falha isolada
  dos extras), `tests/db/history-details-1282.test.ts` (migration sobre linha
  antiga, nulos, RLS/grants, idempotência concorrente e consulta por carta) e
  E2E `tests/e2e/online/history-details-1282.spec.ts` (dois navegadores, setup
  completo com mulligan, um turno real, concede no turno 2 e conferência da
  linha gravada + privacidade da API).

## Personas e filtro `peopleOnly` (#1316)

Partidas com persona (marca interna `p1_persona_id`/`p2_persona_id` em
`match_history`) contam nas Estatísticas globais/meta e na Classificação desde
o primeiro dia; a API pública não expõe a marca. O parâmetro `peopleOnly=1` é
aceito só para contas da allowlist `ADMIN_EMAILS` em `/api/stats/global`,
`/api/stats/meta`, `/api/stats/meta/legend` e `/api/leaderboard`: para admin,
conta apenas partidas pessoa × pessoa; para os demais usuários é ignorado.
Leituras novas caem no caminho legado quando a migration 0016 ainda não foi
aplicada.
