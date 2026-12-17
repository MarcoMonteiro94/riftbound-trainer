# Níveis de IA e arena (#602)

Os bots de prática (`src/lib/sim/ai/levels.ts`) são calibrados em decks legais
gerados do catálogo (`--deck-pool=catalog`), não só nos decks sintéticos:

| nível     | heurístico / busca                                |
| --------- | ------------------------------------------------- |
| `facil`   | `EASY_WEIGHTS` + ruído 20                         |
| `normal`  | pesos padrão + ruído 8                            |
| `dificil` | pesos padrão + ruído 4 + MCTS com teto de 800 ms  |
| `mestre`  | pesos padrão + ruído 0 + MCTS com teto de 1500 ms |

## Meta de força

Cada nível vence o anterior em ≥ 60% de 40 partidas alternando assentos
(`pnpm ai:arena`, seed 1, pool do catálogo):

```sh
pnpm ai:arena --deck-pool=catalog --p1=level:normal --p2=level:facil --games=40 --seed=1 --alternate
pnpm ai:arena --deck-pool=catalog --p1=level:dificil --p2=level:normal --games=40 --seed=1 --alternate
pnpm ai:arena --deck-pool=catalog --p1=level:mestre --p2=level:dificil --games=40 --seed=1 --alternate
```

Medição local da #602 nesse comando (seed 1, 40 partidas):

- `normal` sobre `facil`: 30/40 (75%)
- `dificil` sobre `normal`: 27/40 (67,5%)
- `mestre` sobre `dificil`: 31/40 (77,5%)

## Tempo por jogada

A busca recebe um teto de tempo via `now` do host (worker/arena): para no
teto e, no modo conservador, mantém o primeiro candidato do heurístico (o
preferido) a menos que outro candidato tenha média claramente melhor com
amostra mínima. Meta: p95 por jogada ≤ 1,5 s em `dificil` e ≤ 3 s em `mestre`
em decks reais, medida no worker por `tests/unit/ai/levels-time-real.test.ts`.

## Fallback sem travamento

`createBotRunner` tem teto de 5 s por decisão (`DEFAULT_BOT_TIMEOUT_MS`). Se o
worker não responder, ele é encerrado e a jogada resolve com o melhor
candidato do `heuristicBot`; a UI mostra "Bot is thinking…" com contagem até o
prazo (`BotStatus`, `getBotDeadline()`). `tests/unit/ai/real-decks-smoke.test.ts`
joga 24 decks reais (12 partidas) até o fim com `maxSteps`.
