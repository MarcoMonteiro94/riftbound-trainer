# Níveis de IA e arena (#602)

Os bots de prática (`src/lib/sim/ai/levels.ts`) são calibrados em decks legais
gerados do catálogo (`--deck-pool=catalog`), não só nos decks sintéticos:

| nível     | heurístico / busca (`createBot`)                  |
| --------- | ------------------------------------------------- |
| `facil`   | `EASY_WEIGHTS` + ruído 20                         |
| `normal`  | pesos padrão + ruído 8                            |
| `dificil` | pesos padrão + ruído 4 + MCTS com teto de 800 ms  |
| `mestre`  | pesos padrão + ruído 0 + MCTS com teto de 1500 ms |

`createBot` é a escada que a régua das personas mede. O Play vs Bot usa
`createPracticeBot` (#1500), que troca só o Master:

| nível no jogo      | o que joga                                              |
| ------------------ | ------------------------------------------------------- |
| Easy, Normal, Hard | os de `createBot`                                       |
| Master             | planejador de turno, orçamento 240 jogadas, teto de 2 s |

O Master soma ao planejador a força medida da seção "Força medida (#1499)".

Nas arenas (`createArenaBot`, `level:` de `pnpm ai:arena` e `--levels` do
torneio) os nomes são os do jogo; `mestre-classic` é o Master anterior.

### Medição do #1500 (Master)

Decks de torneio, deck espelhado, assentos trocados na mesma seed, seeds que
não serviram para ajustar, IC95% pareado:

| par                                      | partidas | vitórias do primeiro |
| ---------------------------------------- | -------- | -------------------- |
| Master × `mestre-classic` (seed 9100000) | 400      | 57,8% [53,5; 62,0]   |
| Normal × Easy (seed 8300000)             | 400      | 52,5% [48,3; 56,7]   |

Por deck, o Master novo vai de 48% (Irelia, Kennen) a 68% (Azir, Sett), sem
perda além do intervalo.

Em decks de torneio o Normal não chega a 60% sobre o Easy; o ajuste do Easy
fica para um PR próprio.

Tempo por jogada do Master pelo caminho do worker (`createBotWorkerHost`, 8
partidas entre decks diferentes, decisões com mais de uma opção):

| processador   | média  | p95   | máximo |
| ------------- | ------ | ----- | ------ |
| normal        | 128 ms | 0,9 s | 2,0 s  |
| 4x mais lento | 215 ms | 1,6 s | 2,0 s  |

O "4x mais lento" é o processo preso a um núcleo dividido com três laços
ocupados.

No navegador (Chromium no build de produção, do pedido à resposta do worker,
3 partidas, 93 jogadas), com o Chromium preso do mesmo jeito: p50 0,18 s, p95
2,1 s, máximo 2,2 s, nenhuma jogada sem resposta.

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

## Planejador de turno (#1329)

`src/lib/sim/ai/turn-planner.ts` (`createTurnPlanner`) é um `Bot` que lê só o
`BotInput` (projeção e intents legais), determiniza o próprio mundo com o pool
público e planeja o turno inteiro antes de agir. Joga o Master do Play vs Bot
(#1500), as personas quando `ONLINE_PERSONA_PLANNER` liga e as arenas.

- **Turno próprio, chain vazia:** feixe os melhores K candidatos do heurístico
  (3 por padrão, feixe 4), mais `endTurn`/`passFocus`/`passPriority`, até
  `endTurn`; depois das jogadas de Main, decisões/chain/showdown descem pelo
  heurístico no estado sorteado. Sequências que chegam ao mesmo estado contam
  uma vez. A nota de fim de turno usa pontos, campos controlados (próximo
  Hold), unidades que sobrevivem à melhor resposta visível, cartas na mão e
  energia não gasta (`DEFAULT_TURN_PLANNER_WEIGHTS`: 5, 4, 0.5, 0.05 e 0.25).
  Os 2 melhores planos + a linha gulosa do heurístico têm o turno do oponente
  simulado com o heurístico sobre a mão sorteada; a linha gulosa funciona como
  piso e a troca da primeira jogada exige `switchMargin` 1.
- **Fora do turno próprio (com intents legais), chain aberta e showdown:**
  opções comparadas com a mesma nota enquanto o estado resolve; a opção que
  falha na simulação é pulada e vale a melhor das outras; empate, nenhuma opção
  simulável ou falta de orçamento caem no heurístico. Mulligan/setup e toda
  decisão pendente (`pendingDecision`) ficam sempre com o heurístico, porque a
  projeção não traz o `resume`; comparar escolhas pendentes com a mesma nota é
  limite conhecido para a #1318.
- **Orçamento por jogadas simuladas, não relógio:** `budget` é o limite; cada
  `applyIntent` é um yield do gerador `search`, então o host online pode
  pausar entre jogadas. Quem precisa de prazo (o worker do Play vs Bot) passa
  `now` e `timeLimitMs`. O plano é reaproveitado quando a projeção do estado
  bate com a prevista (ids de instância novos são traduzidos pelo caminho
  público); se mudou, replaneja.
- **Determinismo e segredo:** seed e entrada iguais dão a mesma escolha; trocar
  a mão/deck ocultos do oponente não muda a escolha (o planejador só lê a
  projeção). Testes: `tests/unit/ai/turn-planner.test.ts` (tática, replay,
  pausa, orçamento, informação oculta e trava dos bots atuais).

### Força medida (#1499)

`PLANNER_STRENGTH` (`src/lib/sim/ai/levels.ts`) vale no Master do Play vs Bot e
nas personas contra pessoas; mesas só de personas não mudam. São quatro peças; as
três do #1499 valem juntas, e a do `[Empower]` veio depois (#1529):

- **Ataques extras** (`attackMoves`): a cada campo que não controlamos, entram no
  feixe o movimento com mais Might e o menor grupo da Base que supera os
  defensores, que o engine não lista.
- **Nota aprendida** (`src/lib/sim/ai/value.ts`, peso 0,5 sobre os pesos à mão):
  um modelo pequeno estima a chance de vencer a partir do que o assento vê (do
  oponente, só contagens). Traços incluem runa pronta, gear solto e anexado,
  Equipment pagável na mão e Reaction na mão que as runas prontas ainda pagam.
  Pesos em `src/lib/sim/ai/value-weights.ts`, treinados com 196.212 posições de
  4.500 partidas de auto-jogo do heurístico (`pnpm ai:value gen` e `train`).
- **Desconto de Equipment parado** (`idleGear: 8`): cada Equipment da mão que as
  runas prontas ainda pagam no fim do turno desconta da nota (#822).

- **`[Empower]`** (`empowerCandidates`, #1529): a heurística nota a ativação
  abaixo do fim do turno, então todo `[Empower]` legal vira candidato, e o feixe
  guarda, além da largura, a melhor linha que o usou. Sem essa vaga a linha saía
  pela nota parcial, antes de o turno terminar.

**O treino sozinho não resolveu o Equipment parado.** Com os traços de
Equipment e de runa no modelo, o peso aprendido de Equipment pagável parado saiu
positivo, e o planejador guardava a carta: em 60 seeds Azir × Ivern, 18 turnos 2
e 38 turnos 4 terminaram com Equipment pagável na mão, sem nenhum anexado (sem a
nota: 3 e 0). Por isso o desconto é à mão; com 4 ainda sobrava um caso em 60.
Com 8 não sobra nenhum nas 60 seeds de Azir × Ivern, Fiora e Sett, e o spec de
jogo real do #822 passa com a mesma seed.

No banco de posições, o Master passou a guardar o gear de Deploy enquanto o
único campo para usá-lo é do oponente; o plano de dois turnos segue pendente.

Força contra o que estava no ar (planejador sem as três peças, orçamento 480),
8 decks de torneio, deck espelhado, assentos trocados na mesma seed, teto de
8 s num relógio de CPU × 2,6, IC95% pareado:

| medição                                          | partidas | vitórias           |
| ------------------------------------------------ | -------- | ------------------ |
| triagem, nota sem os ataques (seed 9900000)      | 402      | 61,2% [56,7; 65,7] |
| triagem, as três peças (seed 9900000)            | 402      | 67,2% [62,9; 71,4] |
| confirmação, as três peças (seed nova, 10000000) | 600      | 62,7% [59,5; 65,8] |

Na confirmação os 4 decks fortes (Kennen, Sett, Fiora, Rek'Sai) somam 62,3%
[57,7; 66,9]. Fiora ficou em 50,0% [41,5; 58,5] nas 74 partidas dela nessa
confirmação; medida depois só no espelho (#1522, seed nova 13000000, 300
partidas, o mesmo par de planejadores), fez 61,3% [56,7; 66,0]: tem o ganho dos
outros decks, e os 50,0% eram amostra pequena. CPU por
partida: 11,0 s contra 10,0 s. Decisão no relógio do servidor, sob carga: p95
2,1 s, p99 5,4 s, máximo 9,5 s (prazo da fila contra pessoas: 12 s).

Para o ganho não ser só saber vencer a versão anterior, os dois também jogaram
contra o heurístico (mesma seed 11000000, 204 partidas cada): com as três peças,
82,4% [77,7; 87,0]; o que estava no ar, 61,8% [56,1; 67,4]; diferença nas mesmas
partidas +20,6 [14,0; 27,2].

Ataques sozinhos (sem a nota nem o desconto), contra o que estava no ar, ficaram
em 53,0% [49,8; 56,2] em 900 partidas e não entraram antes por isso.

O `[Empower]` foi medido à parte (#1529): a força com ele contra a força sem ele,
espelho de Fiora, Sett e Vex, seed nova 14000000, 600 partidas pareadas: 53,7%
[50,1; 57,2], sem erros (Fiora 51,0% [44,6; 57,4]; Sett 54,5% [48,1; 60,9]; Vex
55,5% [49,8; 61,2]). Ativações da força com e sem: Fiora 164 e 112, Sett 95 e 53,
Vex 69 e 5. CPU por partida e por lado: 9,0 s contra 8,8 s.

A arena repete a comparação com o Master anterior sem a força:

```sh
pnpm ai:arena --deck-pool=tournament --mirror --alternate --p1=level:mestre --p2=planner:240
```

### Mulligan da mão inicial (#1536, não ligado)

O planejador contra pessoas não olha o mulligan: usa a regra da heurística
(guarda unidade de custo até 2 e devolve até duas das outras, no sorteio).
Foi medida uma regra própria: devolver primeiro as cartas de custo 7+, depois as
magias de custo até 3, no máximo duas. Em 599 mãos iniciais jogadas com cada
devolução possível e continuadas pela heurística, ela ganhava cerca de 3 pontos
por mão. Triagem contra a força atual, espelho de Vex, Kennen, Sett e Fiora, seed
24000000, 200 partidas pareadas: **48,0% [41,3; 54,7]**, sem erros (Fiora 36%,
Kennen 50%, Sett 64%, Vex 42%; 50 cada). É inconclusivo: o ganho previsto é
pequeno demais para 200 partidas verem. A confirmação de 600 não rodou e a regra
não entrou; a posição das duas cartas caras da Fiora segue pendente.

### Medição na arena (seeds de confirmação, não usadas no ajuste)

`tools/ai-arena.ts --p1=planner:120 --p2=level:<normal|dificil|mestre>
--deck-pool=tournament --mirror --alternate`: mesmos decks nos dois lados,
assentos alternados, decks de torneio versionados, seed base `2200000` (48
partidas contra Normal e Master; 160 contra Hard, seeds `2200000..2200159`).
Todas as partidas terminaram; 0 intents ilegais, 0 erros.

| Adversário        | Vitórias |  Taxa | IC95% (Wilson) |
| ----------------- | -------: | ----: | -------------: |
| Normal            |    35/48 | 72,9% |     59,0–83,4% |
| Hard (`dificil`)  |  101/160 | 63,1% |     55,4–70,2% |
| Master (`mestre`) |    35/48 | 72,9% |     59,0–83,4% |

Meta (`Hard` > 55%, IC todo acima de 50%) atingida. O intervalo do Hard fica
inteiro acima de 55%.

### Tempo e jogadas simuladas nos três orçamentos

Arena contra Normal, 16 partidas por orçamento (seed base `2300000`,
`--alternate`, mesmo deck dos dois lados), com 3 processos concorrentes na
máquina compartilhada (tempos inflados pelo compartilhamento):

| Orçamento (`TURN_PLANNER_BUDGETS`) | Jogadas simuladas/decisão (média; p95) | Tempo/decisão (média; p95) | Vitórias |
| ---------------------------------- | -------------------------------------: | -------------------------: | -------: |
| 120 (`small`)                      |                               13,0; 96 |       165,9 ms; 1.173,3 ms |    11/16 |
| 240 (`medium`)                     |                              15,9; 139 |       179,8 ms; 1.258,1 ms |    13/16 |
| 480 (`large`)                      |                              17,2; 137 |       196,6 ms; 1.213,0 ms |    12/16 |

Escolha para o servidor: **120 jogadas simuladas (`small`)** — menor tempo e
jogadas por decisão, com força equivalente nas amostras (240/480 não ganharam
força consistente pelo custo); `p50` de tempo fica ~2 ms porque a maior parte
das decisões reaproveita o plano ou cai no heurístico sem busca, incluindo
mulligan/setup e decisões pendentes (`pendingDecision`, limite conhecido para a
#1318).

### Três turnos de exemplo (confirmação contra Hard, planner venceu)

1. Seed `2200032` (Kennen, planner p1), T4: `move Kennen - Keeper of Balance
-> bf1`, `passFocus`, `play Tideturner@bf1`, `decide` (alvo/ordem),
   `play Traveling Merchant@bf1`, `endTurn` — a sequência inteira foi planejada
   em um turno: contestou bf1, passou o Focus, encheu o campo e pontuou 1.
2. Seed `2200035` (Azir, planner p2), T7: `play Deathgrip` (duas cópias),
   `play Brutalizer`, `play Eye of the Herald`, equipou `Brutalizer` e
   `Soul Sword` no mesmo turno (mais `endTurn`); o plano encadeou compras,
   equipamentos e equipes que uma busca de 1–2 jogadas não alcança.
3. Seed `2200036` (Nasus, planner p1), T8: `play Thousand-Tailed Watcher`,
   `passPriority`, `move Steel Paws->bf0`, `passFocus`, `play Lonely Poro@bf0`,
   `endTurn` — conjugou a habilidade/carta, o movimento e a unidade extra em
   bf0 para segurar o campo e pontuar.
