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
  sem zero à esquerda, formatos extras e espaços.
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
  com o predicado keyset acima; monte resumo com `summarizeAccountMatches`,
  `streakForAccount` e `topDecksForAccount`. `Cache-Control: no-store`.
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

## Testes

`tests/unit/stats/`: `totals.test.ts`, `period.test.ts`, `cursor.test.ts`,
`sample.test.ts`, `decks.test.ts`, `format.test.ts`, `contracts.test.ts`
(cobre virada de mês/ano UTC, 0 jogos, empates de timestamp, streaks de
vitórias/derrotas, decks renomeados/apagados no snapshot, bordas do cursor,
amostra mínima, formatação/ordenação determinística e compatibilidade de tipos
com `MatchHistoryRecord`).
