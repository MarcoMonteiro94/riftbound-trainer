# APIs do usuário: `/api/me/stats`, `/api/me/matches`, `/api/me/matches/[id]` (S6, #1100)

Contratos, validação e privacidade das rotas server-side do próprio usuário.
Implementação: `src/lib/me-stats.ts` (puro), `src/lib/db/user-stats.ts`
(consultas) e `src/app/api/me/**/route.ts`. Todos os textos de erro são em
inglês; comentários e este documento podem ficar em português.

## Regras comuns

- **Sessão obrigatória** (`getSessionUser()` via `requireApiUser`, #1042): sem
  sessão → `401 { "error": "unauthorized", "message": "Sign in to continue." }`.
  A conta vem sempre da sessão; `accountId`/`userId` na query são ignorados.
- **Cache**: todas as respostas (200/400/401/404/500) mandam
  `Cache-Control: no-store`.
- **Erros**: `400 { "error": "invalid_request", "message": "..." }` (mensagem
  em inglês), `404 { "error": "not_found" }` (inexistente, malformada ou de
  outra conta — sem distinguir os casos), `500 { "error": "internal_error" }`
  genérico (log estruturado só com `name` do erro, sem PII).
- **Privacidade**: nenhuma resposta traz e-mail, `accountId`, UUID de conta,
  `roomId`, deck list/cartas, mãos, log ou intents. O nome do oponente vem de
  `profiles.display_name` com fallback `"Player"` (trim; perfil ausente ou em
  branco também cai no fallback). Datas saem em ISO UTC.
- Consultas usam os índices existentes de `match_history`
  (`(p1_account_id, finished_at, match_id)` / `(p2_account_id, finished_at,
match_id)`), join `ranked_matches` por `match_id` para delta/ratings e
  `profiles.display_name` para o oponente. Sem migrations.

## `GET /api/me/stats`

Resumo pessoal **all-time** (sem filtros de query; parâmetros desconhecidos são
ignorados). A streak é sempre da janela completa da conta. `winRate` é fração
em `[0, 1]` ou `null` quando `games === 0`.

```json
{
  "games": 6,
  "wins": 4,
  "losses": 2,
  "winRate": 0.6666666666666666,
  "streak": { "kind": "win", "length": 2 },
  "byMode": {
    "casual": { "games": 2, "wins": 1, "losses": 1, "winRate": 0.5 },
    "ranked": { "games": 4, "wins": 3, "losses": 1, "winRate": 0.75 }
  },
  "ranked": {
    "season": "2026-12",
    "rating": 1320,
    "peakRating": 1340,
    "games": 4,
    "wins": 3,
    "losses": 1,
    "rank": 2
  },
  "topDecks": [
    {
      "deckSource": "saved",
      "deckId": "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      "deckName": "Ranked Annie",
      "legend": "Annie",
      "champion": "Annie",
      "games": 4,
      "wins": 3,
      "losses": 1,
      "lowSample": true
    }
  ]
}
```

- `ranked`: `null` quando não há linha em `ranked_profiles` para a temporada
  UTC corrente (`YYYY-MM`); `rank` usa a mesma ordem do leaderboard (rating
  desc, jogos desc, account id asc) e é `null` com `games === 0`. O rank
  visível (Rookie..Master) é derivado dos pontos no cliente via
  `src/lib/sim/online/ranks.ts`; não existe campo `provisional` desde a #1178.
- `topDecks`: até 5 decks por snapshot (`topDecksForAccount`): deck salvo
  agrupa por `deckId` e exibe o snapshot mais recente (rename/delete não
  quebram); starter/custom agrupam pelo snapshot completo. `lowSample` =
  `games < 5`. `deckId` é o id do deck **do próprio usuário** (nunca do
  oponente).
- Conta sem partidas: `games/wins/losses = 0`, `winRate = null`, `streak = null`,
  `byMode` zerado, `ranked = null`, `topDecks = []`.

## `GET /api/me/matches`

Query validada com Zod (`src/lib/me-stats.ts` + `src/lib/stats`):

| Parâmetro | Valores                                                                              | Default         | Erro 400                                         |
| --------- | ------------------------------------------------------------------------------------ | --------------- | ------------------------------------------------ |
| `mode`    | `all`, `casual`, `ranked`                                                            | `all`           | `Mode must be one of: all, casual, ranked.`      |
| `period`  | `7d`, `30d`, `season`, `all` (UTC)                                                   | `all`           | `Period must be one of: 7d, 30d, season, all.`   |
| `season`  | `YYYY-MM`, ano `0001..9999` (ano `0000` é rejeitado; aplicado só em `period=season`) | mês UTC atual   | `Season must use YYYY-MM (for example 2026-12).` |
| `limit`   | inteiro `1..100`                                                                     | `20`            | `Limit must be a whole number from 1 to 100.`    |
| `cursor`  | cursor opaco base64url (`{v:1,t,m}`)                                                 | primeira página | `Invalid cursor.`                                |

`period=7d/30d` usa janela móvel terminando em `now`; `period=season` usa
início/fim do mês UTC, ambos inclusivos (`finished_at >= start AND <= end`).
Cursor válido com `matchId` fora de UUID ou timestamp fora do intervalo
representável (ano `0001..9999`, ou seja `finishedAt > 253402300799999`) também
devolve `400 Invalid cursor.` (a coluna é `uuid` e o Postgres rejeita ano >=
10000; evita cast/faixa inválida virar 500) sem consultar o banco.

Ordem e paginação keyset: `finished_at DESC, match_id DESC`. O `nextCursor` é
o cursor do último item da página quando ainda há mais linhas (senão `null`);
empates de `finished_at` nunca duplicam nem pulam porque `match_id` fecha a
ordem total.

```json
{
  "items": [
    {
      "matchId": "10000000-0000-4000-8000-000000000001",
      "mode": "ranked",
      "result": "win",
      "opponent": { "displayName": "Rival Two" },
      "yourDeck": {
        "name": "Ranked Annie",
        "legend": "Annie",
        "champion": "Annie",
        "source": "saved"
      },
      "opponentDeck": { "name": "Garen Starter", "legend": "Garen", "champion": "Garen" },
      "durationMs": 120000,
      "startedAt": "2026-12-19T12:00:00.000Z",
      "finishedAt": "2026-12-19T12:02:00.000Z",
      "reason": "victory",
      "ratingDelta": 16,
      "season": "2026-12"
    }
  ],
  "nextCursor": null
}
```

- `result`/`yourDeck`/`opponentDeck` são na perspectiva da conta da sessão.
- `yourDeck` é resumo (`name`, `legend`, `champion`) + `source`
  (`starter|saved|custom`); `opponentDeck` é só `name`, `legend`, `champion`.
  Nenhum `deckId` sai na lista/detalhe de partida (o snapshot sobrevive a
  rename/delete sem consultar o catálogo de decks).
- `ratingDelta` é `after - before` do assento da conta em `ranked_matches`
  quando `mode = ranked` (e `null` se casual ou se a linha ranked não existir).

## `GET /api/me/matches/[id]`

Detalhe participante-only: mesmos campos do item da lista + `ratings` quando
Ranked (antes/depois dos dois jogadores, na perspectiva `you`/`opponent`):

```json
{
  "matchId": "10000000-0000-4000-8000-000000000001",
  "mode": "ranked",
  "result": "win",
  "opponent": { "displayName": "Rival Two" },
  "yourDeck": { "name": "Ranked Annie", "legend": "Annie", "champion": "Annie", "source": "saved" },
  "opponentDeck": { "name": "Garen Starter", "legend": "Garen", "champion": "Garen" },
  "durationMs": 120000,
  "startedAt": "2026-12-19T12:00:00.000Z",
  "finishedAt": "2026-12-19T12:02:00.000Z",
  "reason": "victory",
  "ratingDelta": 16,
  "season": "2026-12",
  "ratings": {
    "you": { "before": 1200, "after": 1216 },
    "opponent": { "before": 1200, "after": 1184 }
  }
}
```

- Casual: `ratings: null` e `ratingDelta: null`.
- ID inexistente, malformado (não UUID) ou partida de outra conta → mesmo
  `404 { "error": "not_found" }`; a consulta filtra por participante
  (`p1_account_id`/`p2_account_id = sessão`), então a existência de partida
  alheia não é revelada.

## Testes

- `tests/unit/stats/me.test.ts`: parsing Zod/modo/período/temporada/limite/
  cursor (inclui cursor com `matchId` não-UUID e `accountId` ignorado),
  projeções (perspectiva p1/p2, delta/ratings, fallback `"Player"`, snapshot
  salvo renomeado/apagado, sem chaves internas/PII).
- `tests/unit/app/me-stats-route.test.ts`, `me-matches-route.test.ts`,
  `me-match-detail-route.test.ts`: 401/400/404/500, `no-store`, conta só da
  sessão, logs sem segredo/e-mail/id.
- `tests/db/user-stats.test.ts` (banco efêmero): totais por modo/streak/top
  decks por snapshot, ranking com desempates, isolamento entre contas,
  paginação em empates sem duplicar/pular, filtros e limites inclusivos,
  perfil ausente/em branco → `"Player"`, deck apagado/renomeado, `404` de
  outra conta/match inexistente, ausência de UUID de conta/e-mail/deck list.
- `tests/e2e/me-stats-1100.spec.ts`: contrato autenticado contra o build de
  produção + mock Supabase + Postgres local (nunca produção): 401 guest, 200
  da sessão, cursor sobre empate, filtros, detalhe/404 e isolamento entre duas
  contas.
