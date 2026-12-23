# APIs do usuário: `/api/me/stats`, `/api/me/matches`, `/api/me/matches/[id]` (S6, #1100; #1310)

Contratos, validação e privacidade das rotas server-side do próprio usuário.
Implementação: `src/lib/me-stats.ts` (puro), `src/lib/db/user-stats.ts`
(consultas) e `src/app/api/me/**/route.ts`. Todos os textos de erro são em
inglês; comentários e este documento podem ficar em português.

## Regras comuns

- **Sessão obrigatória** (`requireApiBetaUser`, #1042/#1209): sem sessão →
  `401 { "error": "unauthorized", "message": "Sign in to continue." }`; conta
  nova fora do beta → `403 beta_required`. A conta vem sempre da sessão;
  `accountId`/`userId` na query são ignorados.
- **Cache**: todas as respostas (200/400/401/403/404/500) mandam
  `Cache-Control: no-store`.
- **Erros**: `400 { "error": "invalid_request", "message": "..." }` (mensagem
  em inglês), `404 { "error": "not_found" }` (inexistente, malformada ou de
  outra conta — sem distinguir os casos), `500 { "error": "internal_error" }`
  genérico (log estruturado só com `name` do erro, sem PII).
- **Temporada**: `YYYY-MM` é sempre o mês UTC gravado na partida (`season`),
  nunca calculado pela data local.
- **Privacidade** (#1310): do oponente saem só `displayName` e a Legend.
  Mão, cartas do deck e **nome do deck do oponente nunca saem**; o resumo
  `opponentDeck` tem só `legend`/`champion`. Conta apagada (sem perfil) vira
  `opponent: null`, nunca um nome inventado. Perfil existente com nome em
  branco continua caindo no fallback `"Player"`. Oponente persona (#1316) usa
  o nick público da tabela `personas` no mesmo campo `displayName`, sem marca
  nem id interno; nenhuma resposta diz que um jogador é persona. Nenhuma
  resposta traz e-mail, UUID de conta, `roomId`, deck list, mão do oponente,
  log ou intents.
- **Orçamento de consultas** (#1310): `/api/me/stats` até 3, `/api/me/matches`
  1 e `/api/me/matches/[id]` até 2, mesmo com 300 partidas na conta.

## `GET /api/me/stats`

Query validada com Zod (`src/lib/me-stats.ts`):

| Parâmetro | Valores                               | Default                | Erro 400                                                   |
| --------- | ------------------------------------- | ---------------------- | ---------------------------------------------------------- |
| `mode`    | `all`, `casual`, `ranked`             | `all`                  | `Mode must be one of: all, casual, ranked.`                |
| `season`  | `YYYY-MM` (ano `0001..9999`) ou `all` | temporada UTC corrente | `Season must be all or use YYYY-MM (for example 2026-12).` |

Parâmetros desconhecidos são ignorados. Resposta:

```json
{
  "season": "2026-12",
  "seasonEndsAt": "2026-12-31T23:59:59.999Z",
  "seasons": ["2026-12", "2026-11"],
  "totals": { "games": 3, "wins": 2, "losses": 1, "winRate": 0.6666666666666666 },
  "streak": { "kind": "loss", "length": 1 },
  "last10": ["loss", "win", "win"],
  "legends": [
    { "legend": "Annie", "games": 2, "wins": 1, "losses": 1, "lastDeckName": "Annie Casual B" }
  ],
  "ranked": {
    "season": "2026-12",
    "position": 2,
    "points": 1500,
    "peak": 1540,
    "wins": 3,
    "losses": 1,
    "games": 4,
    "final": false
  },
  "points": [
    {
      "id": "13101000-0000-4000-8000-000000000001",
      "season": "2026-12",
      "date": "2026-12-10T12:00:00.000Z",
      "before": 1484,
      "after": 1500,
      "result": "win",
      "yourLegend": "Annie",
      "opponentLegend": "Garen",
      "opponentName": "Rival O"
    }
  ],
  "previous": null
}
```

- `season`: a temporada pedida (`YYYY-MM`) ou `"all"`.
- `seasonEndsAt`: ISO UTC do último milissegundo da temporada; **presente só
  quando `season` é a temporada corrente** (omitido em temporada encerrada e
  em `all`).
- `seasons`: temporadas em que a conta jogou (qualquer modo) + a corrente,
  da mais nova para a mais antiga.
- `totals`/`streak`/`last10`/`legends`: filtrados por `mode` e `season`
  (`all` = todas as temporadas). `last10` são os até 10 resultados mais
  recentes primeiro; `legends` agrupa pela Legend do próprio jogador (jogos
  desc, vitórias desc, nome asc) com `lastDeckName` do snapshot mais recente.
- `ranked`: standing da temporada pedida (`all` usa a corrente), **não muda
  com `mode`**. `null` sem partida Ranked (sem perfil ou `games === 0`).
  `position` usa a mesma função SQL de empate do leaderboard (#1299):
  `rankedPositionSql` em `src/lib/db/leaderboard.ts` — empate de pontos divide
  a posição. `final: true` em temporada encerrada.
- `points`: um ponto por partida Ranked vinda de `ranked_matches` (vale para
  partidas antigas), ordenado por data asc; cada temporada começa em 1500 e o
  primeiro `before` é 1500. `yourLegend`/`opponentLegend` vêm do snapshot de
  `match_history` (nullable se a linha de histórico não existir);
  `opponentName` é `null` para conta apagada. Vazio com `mode=casual`. Em
  `season=all` traz todas as temporadas (o item leva `season`).
- `previous`: só aparece quando `season` é a corrente e o filtro de modo não
  tem partida nela; resumo da última temporada jogada nesse modo:
  `{ season, position, points, peak, totals, last10 }` (`position`/`points`/
  `peak` são `null` sem partida Ranked nela). Senão `null`.

## `GET /api/me/matches`

| Parâmetro | Valores                                                                                                                             | Default                                 | Erro 400                                         |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------ |
| `mode`    | `all`, `casual`, `ranked`                                                                                                           | `all`                                   | `Mode must be one of: all, casual, ranked.`      |
| `period`  | `7d`, `30d`, `season`, `all` (UTC)                                                                                                  | `all`                                   | `Period must be one of: 7d, 30d, season, all.`   |
| `season`  | `YYYY-MM` ou `all` (filtra a temporada gravada em `match_history.season`, não a data; `period=season` sem `season` usa o mês atual) | `all` (ou mês atual em `period=season`) | `Season must use YYYY-MM (for example 2026-12).` |
| `legend`  | a **sua** Legend (nome não vazio, até 120 caracteres)                                                                               | sem filtro                              | `Legend must be a non-empty value.`              |
| `limit`   | inteiro `1..100`                                                                                                                    | `20`                                    | `Limit must be a whole number from 1 to 100.`    |
| `cursor`  | cursor opaco base64url (`{v:1,t,m}`)                                                                                                | primeira página                         | `Invalid cursor.`                                |

`legend` filtra pela Legend do assento da conta na partida (não pela do
oponente). `season` filtra pela temporada gravada em `match_history.season`
(mesma regra de `/api/me/stats`, para lista e totais nunca discordarem);
`period=7d|30d` continua usando a janela por `finished_at`. Ordem e paginação
keyset continuam `finished_at DESC, match_id DESC`.

```json
{
  "items": [
    {
      "matchId": "10000000-0000-4000-8000-000000000001",
      "mode": "ranked",
      "result": "win",
      "opponent": { "displayName": "Rival Two", "legend": "Garen" },
      "yourDeck": {
        "name": "Ranked Annie",
        "legend": "Annie",
        "champion": "Annie",
        "source": "saved"
      },
      "opponentDeck": { "legend": "Garen", "champion": "Garen" },
      "durationMs": 120000,
      "startedAt": "2026-12-19T12:00:00.000Z",
      "finishedAt": "2026-12-19T12:02:00.000Z",
      "reason": "victory",
      "ratingDelta": 16,
      "season": "2026-12",
      "score": { "you": 8, "opponent": 5 },
      "turns": 9,
      "hasReplay": true
    }
  ],
  "nextCursor": null
}
```

- `opponent`: `{ displayName, legend }` ou `null` quando a conta do oponente
  não existe mais (perfil ausente). Nunca traz mão, cartas ou nome do deck.
- `score`/`turns`: gravados por `match_history` (#1282); `null` em partidas
  antigas (`details_recorded_at` vazio).
- `opponentDeck` só tem `legend` e `champion` (o nome do deck do oponente não
  sai mais, #1310).
- `hasReplay` (#1425): `true` só quando quem lê jogou a partida e existe uma
  linha em `match_replays` com `format_version` que o app lê (`1`), conferido
  por `EXISTS` na mesma consulta (sem ler jogadas). Sem a migration 0018 (tabela
  ausente) ou com formato desconhecido responde `false`, sem erro. Nada do
  replay sai na resposta; para outra conta a partida continua o mesmo `404`.

## `GET /api/me/matches/[id]`

Mesmos campos do item + `ratings` (Ranked; antes/depois dos dois jogadores) +
`details` (`null` em partidas antigas sem `details_recorded_at`):

```json
{
  "matchId": "10000000-0000-4000-8000-000000000001",
  "mode": "ranked",
  "result": "win",
  "opponent": { "displayName": "Rival Two", "legend": "Garen" },
  "yourDeck": { "name": "Ranked Annie", "legend": "Annie", "champion": "Annie", "source": "saved" },
  "opponentDeck": { "legend": "Garen", "champion": "Garen" },
  "durationMs": 120000,
  "startedAt": "2026-12-19T12:00:00.000Z",
  "finishedAt": "2026-12-19T12:02:00.000Z",
  "reason": "victory",
  "ratingDelta": 16,
  "season": "2026-12",
  "score": { "you": 8, "opponent": 5 },
  "turns": 9,
  "hasReplay": true,
  "ratings": {
    "you": { "before": 1484, "after": 1500 },
    "opponent": { "before": 1516, "after": 1500 }
  },
  "details": {
    "firstPlayer": "you",
    "battlefields": { "you": "Zaun Warrens", "opponent": "Minefield" },
    "openingHand": ["Gust", "Rebuke"],
    "mulliganCount": 1,
    "points": { "before": 1484, "after": 1500 },
    "deckExists": true
  }
}
```

- `hasReplay`: o mesmo booleano da lista (replay guardado e legível desta
  partida, #1425).
- `details.firstPlayer`: `"you"` ou `"opponent"` (perspectiva da sessão).
- `details.battlefields`: `{ you, opponent }` com o nome de cada battlefield
  (ou `null` quando ausente); nomes iguais continuam separados por dono.
- `details.openingHand`: nomes canônicos das cartas da **sua** mão inicial
  (o snapshot de `match_history` guarda nomes canônicos; o catálogo usa o nome
  como identificador). A mão do oponente nunca sai.
- `details.mulliganCount`: quantas cartas você trocou no mulligan.
- `details.points`: antes/depois dos seus pontos em partidas Ranked; `null`
  em Casual.
- `details.deckExists`: para deck `starter`/`custom` é `true`; para `saved` é
  `false` depois que o deck foi apagado do catálogo.
- ID inexistente, malformado ou de outra conta → mesmo `404 not_found`.

## Testes

- `tests/unit/stats/me.test.ts`, `tests/unit/stats/me-1310.test.ts`: parsing
  (modo, temporada, `season=all`, `legend`), projeções de temporada/modo,
  `last10`, `legends`, `points`, `previous`, detalhes, score/turnos, conta
  apagada e privacidade do oponente.
- `tests/unit/app/me-stats-route.test.ts`, `me-matches-route.test.ts`,
  `me-match-detail-route.test.ts`: 400/401/403/404/500, `no-store` e conta da
  sessão.
- `tests/db/user-stats.test.ts`, `tests/db/user-stats-1310.test.ts`: duas
  temporadas, dois modos, empate de posição igual ao leaderboard, partida
  antiga sem detalhes, conta apagada, temporada nova com `previous`, filtro
  `legend`, `deckExists` e orçamento de consultas com 300 partidas (≤3/rota).
- `tests/e2e/me-stats-1100.spec.ts`: contrato autenticado contra build +
  Postgres local com duas contas, filtros/`legend`, score/turnos/detalhes,
  privacidade e 404 de outra conta.
- `tests/e2e/you-stats.spec.ts`: tela `/you` (Cartão do jogador, #1311; sem nome do deck do
  oponente e com `Deleted player` para conta apagada).
- `tests/db/user-matches-replay-1425.test.ts`: `hasReplay` com replay,
  sem replay, formato antigo, partida de outra conta e sem a tabela
  `match_replays`; `tests/unit/app/replay-entry-1425.test.tsx` e
  `tests/e2e/replay-entry-1425.spec.ts` cobrem os botões "Watch replay".
