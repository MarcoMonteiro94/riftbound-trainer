# Casual e Ranked: filas, Elo/MMR e temporada mensal (#1008)

Contrato e decisões da Fase 8 (item 658). O hub novo (Match Finder, #1005) e as
contas reais (#1003) consomem este backend; a fila existente de Quick match
virou o modo **casual** compatível com clientes antigos.

## Modos e compatibilidade

- `MatchMode = "casual" | "ranked"` (`src/lib/sim/online/protocol.ts`).
- Cliente antigo/Quick match: `queue join` sem `mode` é **casual**. O servidor
  grava `mode: "casual"` em `RoomRecord`, `RoomView` e `MatchSnapshot`; salas
  privadas e practice são sempre casuais.
- **Casual**: aceita guest (token de assento atual) e conta autenticada; não
  altera rating; pareamento FIFO de hoje; cancelar, sair/fechar socket, timeout
  do ticket e reconexão do assento continuam iguais ao fluxo do Quick match;
  `DeckChoice` (`starter`/`saved`/`list`) é validado como antes.
- **Ranked**: exige conta verificada **no servidor** (`connection.accountId`,
  obtido do access token; o cliente nunca envia `accountId`). Sem conta =>
  `error { code: "account_required", message: "Sign in to play Ranked" }` sem
  enfileirar. Token inválido/ausente com `authToken` enviado =>
  `unauthorized` (`"Invalid account token"`); servidor sem verifier configurado
  => `unauthorized` (`"Account sign-in is not configured on this server"`). A
  fila/partida exige dois `accountId` distintos; nunca pareia a mesma conta
  consigo. `accountId` é persistido em `online_rooms.seats` para sobreviver a
  reconexão/restart e é usado no fechamento do resultado.
- `queue cancel` devolve `cancelada` com o mesmo `mode`; fechar o socket remove
  ticket/timer; o TTL do ticket continua `DEFAULT_TICKET_TTL_MS` (60 s).

## Identidade e rate limits

- `src/server/online/identity.ts`: `AccessTokenVerifier` injetável. Quando
  `NEXT_PUBLIC_SUPABASE_URL`/`SUPABASE_URL` + chave pública estão configurados,
  valida o token no GoTrue (`GET /auth/v1/user`, `apikey` + `Bearer`) sem logar
  nem ecoar o token. Sem Supabase, `ONLINE_TEST_AUTH_SECRET` habilita tokens
  HMAC locais (`signTestAccountToken`) **apenas para E2E hermético**; nunca
  configure esse segredo em produção e nunca use credenciais reais no CI.
- Rate limits do #995 continuam: por conexão, por IP em `create`/`join`/`queue`,
  limites de conexões/salas. Além disso:
  - `QueueService` limita ações de fila **por conta** (`SlidingWindowLimiter`),
    então abrir conexões novas não reinicia o limite;
  - o servidor limita mensagens **por conta** nas conexões autenticadas
    (`accountRateLimit`, default igual ao `rateLimit`);
  - uma conta tem no máximo um ticket de fila por vez (`not_allowed` em outra
    conexão).
- Nenhum frame leva `accountId`, `authToken` nem token de assento alheio; o
  `rating` enviado é sempre o do próprio jogador (view pública sem `accountId`).

## Pareamento

- Casual: FIFO determinístico por ordem de entrada, sem aleatoriedade; nunca o
  mesmo socket (e nunca a mesma conta, se ambos autenticados).
- Ranked: Elo com janela expansível e determinística (`src/server/online/matchmaker.ts`):
  - base `RANKED_BASE_WINDOW = 100` pontos;
  - cresce `RANKED_WINDOW_GROWTH_PER_SECOND = 25` pontos por segundo de espera
    do ticket mais antigo do par;
  - entre todos os pares elegíveis do mesmo modo, escolhe o de menor diferença
    de rating; empate desempata por ordem de entrada (determinístico);
  - `nextPairAt()` calcula o próximo instante em que um par ranked passa a caber
    na janela; o `QueueService` agenda um timer e reavalia sem depender de um
    novo jogador entrar, evitando starvation. Se o par só ficaria elegível
    depois do TTL, não agenda.
- Posição: `position` (1-based, entre tickets ativos do mesmo modo) vai no
  evento `queue waiting`. Não há estimativa de tempo inventada: o servidor não
  envia número de espera estimado.

## Elo/MMR e temporada

Implementação pura em `src/lib/sim/online/ranked.ts`:

- Rating inicial (pontos) `BASE_RATING = 1500` (#1178), mínimo `MIN_RATING = 100`.
- Média esperada Elo: `E = 1 / (1 + 10^((Rb - Ra) / 400))`.
- K = 32 nas primeiras `PROVISIONAL_GAMES = 10` partidas **da temporada** e
  K = 16 depois (`kFactorFor(games)`); cada jogador usa o próprio K. O K é só
  convergência: não há mais colocações nem selo/nota "Provisional" na UI ou na
  API pública (#1178).
- Vitória vale `S = 1`, derrota `S = 0`; `rating' = max(100, round(rating + K * (S - E)))`
  (`Math.round`). O engine não tem resultado de empate (`GameEndReason` é
  `"concede" | "victory"` e o resultado tem `winner: Seat`); `ratingAfter` aceita
  `score` em `[0, 1]` caso um empate exista no futuro.
- **Temporada = mês UTC** (`seasonFor(now) => "YYYY-MM"`). Ao virar o mês, a
  conta começa com uma linha nova de perfil em 1500 pontos (reset claro,
  **sem carryover**); a linha da temporada anterior fica preservada em
  `ranked_profiles`/`ranked_matches` para histórico e leaderboard. Não há
  posicionamento nem bônus de temporada.
- **Rank visível (#1178)**: o rank é só um rótulo derivado dos pontos por
  `src/lib/sim/online/ranks.ts` (`rankFor`, `rankChange`), nunca guardado.
  Faixas: Rookie `< 1300`, Iron `1300–1399`, Bronze `1400–1499`, Silver
  `1500–1599` (todo mundo começa aqui), Gold `1600–1699`, Platinum
  `1700–1799`, Emerald `1800–1899`, Diamond `1900–1999`, Master `>= 2000`.
  A barra de progresso mostra quanto falta para a próxima faixa.
- **Migração da base (#1178)**: `0012_ranked_1500.sql` muda os defaults para
  1500 e desloca +300 os ratings (perfis e partidas) da temporada UTC corrente,
  para ninguém perder a posição; o SQL de reversão está comentado na própria
  migração e em `docs/ranked.md`.
- O resultado é aplicado server-side **uma única vez** por partida ranked
  finalizada, na extensão `src/server/online/extensions/ranked.ts`
  (`onMatchFinished`), cobrindo vitória/derrota, conceder, timeout que termine
  e desconexão que concede. Salas casuais/privadas/practice nunca tocam o
  rating. `ranked_matches.match_id` é chave primária e a transação usa advisory
  lock pelo `match_id` + `FOR UPDATE` nos perfis, então reconexão,
  double-finalize e finalizações concorrentes são idempotentes; um rematch cria
  uma partida nova e conta como outra partida, sem duplicar a anterior.
- O instante de término e a temporada UTC são capturados **uma única vez** no
  runtime no início de `notifyMatchFinished` e reutilizados pelas extensões
  `ranked` e `stats` (#1116): uma escrita ranked que cruze `00:00 UTC` do dia 1
  não diverge de `match_history` para o mesmo `match_id`.

## Persistência e RLS

Schema Drizzle em `src/lib/db/schema.ts`, repositório em `src/lib/db/ranked.ts`,
migração em `supabase/migrations/` (`online_rooms.mode` + tabelas novas):

- `ranked_profiles`: PK `(account_id, season)`, `rating`, `peak_rating`,
  `games`, `wins`, `losses`, timestamps; checks de season `YYYY-MM`, rating
  100..1000000, `peak_rating >= rating`, `games = wins + losses`; índice
  `(season, rating)`.
- `ranked_matches`: PK `match_id`, `season`, `account_p1`, `account_p2`,
  `winner_seat`, `winner_account_id`, `reason`, ratings antes/depois dos dois
  lados e `created_at`; checks de season, seat/vencedor coerentes, contas
  diferentes, motivo e faixa de rating; índices por temporada/created_at e por
  conta.
- **RLS**: ligada nas duas tabelas, sem policies para `anon`/`authenticated`
  (revoke condicional se os roles existirem) e grant só para `service_role`
  quando presente. O servidor usa a conexão owner/service role; terceiros não
  leem nem escrevem. A API pública de leaderboard não é exposta: o repositório
  (`listRankedLeaderboard`, `listRankedMatches`) alimenta o uso server-side e o
  futuro UI; só o próprio perfil sai por `GET /ranked/me`.
- `MemoryOnlineStore` implementa o mesmo contrato (perfis por
  `account_id+season`, partidas idempotentes por `match_id`, leaderboard e
  histórico) para testes/fallback local. `PostgresOnlineStore` delega ao
  repositório. `online_rooms.mode` (`casual`/`ranked`, default `casual`) e
  `seats.accountId` opcional ficam no jsonb de assentos.

## Protocolo e HTTP

- Cliente `queue`: `mode?: "casual" | "ranked"` (ausente = casual) e
  `authToken?: string` (1..4096; schema estrito). `hello` também aceita
  `authToken?` para contas em salas privadas.
- Servidor `queue`: ganhou `mode` (default `casual` no parse para compatibilidade),
  `position?` (inteiro >= 1, só em `waiting`) e `rating?: RankedProfileView` (só
  o próprio perfil, quando autenticado, em `waiting`). `RankedProfileView` =
  `{ season, rating, peakRating, games, wins, losses }` (schema estrito; nunca
  `accountId`).
- `RoomView.mode` e `MatchSnapshot.mode` (`casual`/`ranked`) vão em `welcome`,
  `room`, `matchStart`, `stateSync` e snapshots de espectador; o parse tolera
  ausência como `casual`.
- `TRANSPORT_ERROR_CODES` ganhou `account_required` (também em
  `RejectionCode`/schemas de erro).
- `GET /ranked/me?season=YYYY-MM` no servidor HTTP: exige
  `Authorization: Bearer <accessToken>` (401 `unauthorized`/`not_configured`),
  valida `season` (400 `invalid_request`) e devolve `RankedProfileView` do
  próprio usuário (perfil fresco 1500 se ainda não jogou na temporada); sem
  `season`, usa o mês UTC atual. `Cache-Control: no-store`; CORS reflete o
  `Origin` permitido (allowlist do #995) e responde `OPTIONS` com
  `Access-Control-Allow-Headers: authorization, content-type` para o hook no
  navegador. Erro de banco vira 500 genérico, sem detalhe/token no corpo ou log.
- Logs do servidor continuam estruturados e redigidos; o token nunca é logado.
  `accountsConfigured: boolean` é logado no start, sem valor do segredo.

## Contrato para o cliente / UI (#1005)

- `src/lib/sim/client/online/extensions/queue.ts`: `queueJoinMessage({ name, deck,
mode, authToken })` monta o `queue join` (omite `mode` no casual e
  `authToken` vazio; `connectQuickMatch` e o cancelar continuam os mesmos).
- `src/lib/sim/client/online/ranked-client.ts`: `fetchOwnRankedProfile({
baseUrl, authToken, season?, fetchImpl?, signal? })` chama `GET /ranked/me`
  com Bearer (nunca na URL), valida com `rankedProfileViewSchema` e devolve
  `{ ok: true, profile }` ou `{ ok: false, code, message }` com códigos
  `unauthorized | not_configured | invalid_request | server_error |
invalid_response | network | aborted`.
- `src/lib/sim/client/react/online-ranked.ts` (reexportado em
  `react/online.ts`): `useRankedProfile({ baseUrl, authToken?, season?,
fetchImpl? })` expõe `{ status: "guest" | "loading" | "ready" | "error",
profile, error, code, refresh() }`; sem token fica `guest` e não busca.
- Hub atual (sem redesenho; o Match Finder vem da #1005): `/online?mode=ranked`
  seleciona o modo sem mudar o layout; `QuickMatchEntry` aceita `mode` e, para
  E2E/harness, lê o token do override de runtime
  `window.__RIFTBOUND_ONLINE_AUTH_TOKEN__` (`online-session.ts`), no mesmo padrão
  do `__RIFTBOUND_ONLINE_WS_URL__`. `onlineHttpUrl()` deriva a origem HTTP do
  servidor online para o hook. A integração real do token Supabase da #1003
  deve alimentar `authToken` (não usar o override em produção).
- Erros de UI: mostrar `message` do servidor (ex.: `"Sign in to play Ranked"`)
  no alerta existente; `ok:false` do hook mostra `message`/código.

## Leaderboard público (#1048, #1299)

`GET /api/leaderboard?season=YYYY-MM&limit=N` (sessão obrigatória; sem usuário
=> 401) devolve a classificação pública Ranked de uma temporada UTC:

- `season`, `currentSeason`, `seasons` (seletor), `entries` e `me`.
- Cada linha (`entries[]` e `me`) tem `rank`, `displayName`, `rating`,
  `peakRating`, `games`, `wins`, `losses`, `legend` e `lastMatchAt`.
  - `rank` é derivado só de `rating` (empate de pontos divide a posição:
    1, 2, 2, 4). A ordem das linhas não muda: rating desc, jogos desc,
    `account_id` asc (o id só desempata e nunca sai na resposta).
  - `legend`: Legend mais usada pelo jogador nas partidas **Ranked daquela
    temporada** em `match_history` (`mode = 'ranked'`, assento p1 ou p2).
    Empate de usos escolhe a usada mais recentemente; sem registro é `null`.
  - `lastMatchAt`: `finished_at` da última partida Ranked da temporada em
    ISO 8601 UTC (`...Z`), ou `null` sem registro.
- `players`: contas com pelo menos uma partida Ranked na temporada (linhas da
  temporada com `games > 0` em `ranked_profiles`).
- `ahead`: linha imediatamente acima de `me` na temporada inteira, mesmo fora
  do limite pedido; `null` se o viewer é o primeiro ou não tem partidas.

`limit` padrão 50, máximo 500 (a tela busca e filtra por Legend; 0, 501 ou
inválido => 400). Temporada inválida => 400. Tudo sai de uma única query
(`getRankedLeaderboard` em `src/lib/db/leaderboard.ts`) dentro de
`readWithDeadline`, sem migration. A query usa os índices existentes
(`ranked_profiles_season_rating_idx`, `match_history_season_mode_idx` e os de
`ranked_matches`); o `EXPLAIN ANALYZE` com 500 jogadores e 10 mil partidas está
registrado no PR da #1299. A projeção é explícita: nunca saem UUID, e-mail nem
nome de deck.

### Tela `/leaderboard` (#1300)

Pódio dos três primeiros com a arte da Legend, o seu cartão (posição, pontos,
quanto falta para o próximo rank e quem é o próximo a passar) e a lista do 4º ao
100º com detalhes ao toque. Regras que a tela aplica sobre o payload:

- % de vitórias só a partir de 10 partidas (antes disso, "–");
- com filtro de Legend as posições são dentro dela; na busca o pódio some e a
  posição é a real;
- temporada e Legend ficam na URL (`?season=`, `?legend=`); a busca não;
- você fora dos 100 primeiros aparece no fim da lista;
- temporada passada sem nenhum jogador, ou link com temporada inválida, mostra
  "That season doesn’t exist".

A tela pede `limit=500`. Com mais de 500 jogadores na temporada, a busca e o
filtro cobrem só os 500 primeiros e o rodapé diz isso.

Onde a tela difere do protótipo aprovado (opção B):

- a medalha do pódio usa a posição real (empate repete o número);
- temporada passada sem partida sua mostra "You didn’t play Ranked that season";
- a sessão expirada mantém o redirecionamento automático (#1169);
- Legends com o mesmo nome curto ganham o epíteto, e há singular ("1 player");
- `?limit=` da página é ignorado e o link "Your profile" saiu;
- esqueleto e cabeçalho foram ajustados para a tela não pular (quem ainda não
  jogou tem um cartão mais baixo, e a lista sobe quando os dados chegam);
- o título desse cartão quebra equilibrado, e o hover na sua linha clareia o
  texto apagado para manter o contraste AA.

## Testes

- `tests/unit/online/ranked.test.ts`: Elo (esperado, K, piso, arredondamento,
  peak), temporada UTC e view sem conta.
- `tests/unit/online/matchmaker-modes.test.ts`: modos, `account_required`,
  mesma conta, janela expansível, sem starvation, posição, determinismo.
- `tests/unit/online/queue-modes.test.ts`: fila casual/ranked, rating aplicado
  uma vez (concede, double-finalize, desconexão que concede), casual sem rating,
  cancelar/timeout/close, rate limit por conta, sem leak de identidade/token.
- `tests/unit/online/ranked-auth.test.ts`: verifiers Supabase (fetch fake) e
  HMAC E2E, tokens em hello/queue, `GET /ranked/me`, CORS e rate limit de
  mensagens por conta.
- `tests/unit/client/online-ranked.test.ts` e
  `tests/unit/client/online-ranked-hook.test.tsx`: builder, fetch/erros e hook.
- `tests/unit/online/protocol.test.ts`: round-trip/validação dos campos novos.
- `tests/db/ranked.test.ts`: persistência, idempotência concorrente, virada de
  temporada, leaderboard, `PostgresOnlineStore`, RLS sem acesso de terceiros.
- `tests/e2e/online/ranked-1008.spec.ts`: dois contextos reais cobrindo casual
  guest (cancelar, parear, setup, resultado), ranked guest rejeitado, ranked com
  contas de teste (parear, setup, reconnect, conceder, rating atualizado lido no
  `/ranked/me`, frames sem leak de token/conta) e cancelar ranked.

## Limitações conhecidas

- Sem UI Match Finder (#1005) e sem login real (#1003) nesta entrega; o hub
  atual só ganhou `?mode=ranked` e o token do harness.
- Sem estimativa de tempo de fila (não inventamos números).
- Sem bloqueio de repetição imediata de oponente, sem placement/carryover e sem
  suporte a empate no engine atual.
- O segredo `ONLINE_TEST_AUTH_SECRET` existe só para E2E hermético; produção usa
  o verifier Supabase.

## Migração 0012 (base 1500, #1178)

`supabase/migrations/0012_ranked_1500.sql` aplica:

```sql
ALTER TABLE "ranked_profiles" ALTER COLUMN "rating" SET DEFAULT 1500;
ALTER TABLE "ranked_profiles" ALTER COLUMN "peak_rating" SET DEFAULT 1500;
UPDATE "ranked_profiles"
SET "rating" = "rating" + 300, "peak_rating" = "peak_rating" + 300
WHERE "season" = to_char(now() at time zone 'utc', 'YYYY-MM');
UPDATE "ranked_matches"
SET "p1_rating_before" = "p1_rating_before" + 300,
    "p1_rating_after" = "p1_rating_after" + 300,
    "p2_rating_before" = "p2_rating_before" + 300,
    "p2_rating_after" = "p2_rating_after" + 300
WHERE "season" = to_char(now() at time zone 'utc', 'YYYY-MM');
```

Reversão (com a temporada em que a migração foi aplicada no lugar de
`'YYYY-MM'`): subtrair 300 das mesmas colunas das duas tabelas e restaurar os
defaults para 1200. O statement reverso está comentado no fim do arquivo SQL.
