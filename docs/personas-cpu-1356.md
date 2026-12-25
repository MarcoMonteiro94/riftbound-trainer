# Personas e a cota de CPU da Fly (#1356)

## Resposta curta

Desde a #1501 o planejador só contra pessoas (`ONLINE_PERSONA_PLANNER=people`)
cabe no `shared-cpu-1x`, porque desiste quando falta CPU: ver a última seção. O
resto deste documento é a medição da #1356, sem essa queda.

No `shared-cpu-1x` atual, com a heurística e as mesas pausando enquanto uma
pessoa joga, o atraso p99 do event loop fica em **10 ms** (meta: < 50 ms). O
planejador não cabe nessa máquina: a persona que enfrenta uma pessoa sozinha já
leva o p99 a **168 ms**. Para ligá-lo, a opção medida que passa é
`performance-1x`.

## Com a pausa ligada (o que este código publica)

Cota de 6,25% sem saldo, humano a cada 4 s, 1 mesa configurada, 100 s.

| Situação                                        | p99 do loop | Resposta à jogada p50 / p99 | Jogadas de mesa |
| ----------------------------------------------- | ----------: | --------------------------: | --------------: |
| pessoa × pessoa                                 |      9,6 ms |              264 / 1.203 ms |               0 |
| pessoa × pessoa + pessoa × persona (heurística) |     10,5 ms |              241 / 1.513 ms |               0 |

A resposta p99 passa de 1 s mesmo só com pessoas: uma jogada pesada do motor,
sozinha, estoura a cota. Com saldo acumulado (a máquina folgada usa 1,5% a 3%)
ela roda a 100% e isso não aparece; o bench mede o pior caso.

## Opções e custo mensal

Preços de `iad`, máquina ligada o mês todo, da
[página de preços da Fly](https://fly.io/docs/about/pricing/) (consultada em
22/12/2026). Cotas da
[documentação de CPU](https://fly.io/docs/machines/cpu-performance/): 6,25% por
vCPU compartilhada, somadas entre as vCPUs; 100% na dedicada.

| Opção                              | Custo/mês | p99 com persona contra pessoa | Passa? |
| ---------------------------------- | --------: | ----------------------------: | :----: |
| `shared-cpu-1x` 512 MB, heurística |  US$ 3,69 |                       10,5 ms |  sim   |
| `shared-cpu-1x` 512 MB, planejador |  US$ 3,69 |                        168 ms |  não   |
| `shared-cpu-2x` 2 GB, planejador   | US$ 13,39 |                         88 ms |  não   |
| `performance-1x` 2 GB, planejador  | US$ 33,00 |                     31 ms (¹) |  sim   |

(¹) Medido com o humano a cada 0,7 s, carga mais pesada que a das outras linhas.
A página de preços não lista `shared-cpu-2x` com 512 MB.

## Outras saídas medidas

Cota em % de um núcleo, p99 em ms. "Pausadas" é sem mesa jogando.

| Cenário (+ 1 partida pessoa × pessoa)       | 6,25%, 4 s | 12,5%, 4 s | 6,25%, 0,7 s | 100%, 0,7 s |
| ------------------------------------------- | ---------: | ---------: | -----------: | ----------: |
| só pessoas                                  |        9,2 |        9,5 |           26 |          10 |
| heurística, 1 mesa sem pausa                |         11 |         10 |          321 |          13 |
| heurística, 2 mesas sem pausa               |          — |          — |          721 |          16 |
| planejador, 2 mesas sem pausa               |      1.120 |        244 |        1.201 |          34 |
| planejador, 2 mesas com orçamento 30        |          — |          — |        1.203 |          29 |
| planejador contra pessoa, 1 mesa heurística |          — |          — |          955 |          35 |
| planejador contra pessoa, mesas pausadas    |        168 |         88 |          800 |          31 |

Baixar o orçamento só nas mesas não resolve; a pausa resolve o custo das mesas,
não o da persona que enfrenta a pessoa. Para o planejador caber numa máquina
compartilhada seria preciso reduzir o orçamento dele também contra pessoas (não
medido; muda a força da persona).

## Como medir

```sh
QUOTA_US=5000 sh scripts/bench/persona-fly-quota.sh --seconds=100 --human-delay-ms=4000 \
  --tables=1 --player=heuristic --persona-matches=1
```

O bench roda empacotado (como no deploy) num container com 1 núcleo; no
`bench-ready` a cota passa ao valor pedido, sem saldo. `QUOTA_US`: 5000 =
`shared-cpu-1x`, 10000 = `shared-cpu-2x`, 80000 = núcleo inteiro. A cota do
`systemd-run --user` não serve para isso nesta máquina: o controlador `cpu` não
é delegado.

## Limites da medição

- Uma execução por cenário, num PC compartilhado (load 9 a 27), num núcleo que
  provavelmente é mais rápido que o vCPU da Fly.
- Partidas com store em memória: o custo do Postgres não entra.
- O humano virtual joga a primeira ação legal.
- As tabelas "sem pausa" foram medidas antes de a pausa entrar no código.

## Planejador só contra pessoas (#1501)

`ONLINE_PERSONA_PLANNER=people` **cabe no `shared-cpu-1x`**. Com saldo de CPU o
planejador joga todas as decisões; sem saldo ele desiste cedo e a heurística sem
erro joga, e a resposta e o event loop ficam dentro da variação entre execuções.
`=1` (mesas também) continua não cabendo pelo que está acima. A meta de p99 do
loop abaixo de 50 ms já não é cumprida sem saldo com duas pessoas contra
personas, mesmo só com a heurística (73 ms).

### Força

Decks espelhados, mesma seed nos dois assentos, orçamento 240 e teto de 2 s.

| Comparação                                         | Partidas | Vitórias | IC95%     |
| -------------------------------------------------- | -------: | -------: | --------- |
| planejador × persona de hoje (heurística com erro) |      240 |    63,3% | 58,2–68,5 |
| planejador × heurística sem erro                   |      240 |    62,1% | 57,2–67,0 |
| planejador, orçamento 480 × heurística sem erro    |      240 |    61,7% | 56,5–66,8 |
| planejador, pesos padrão × heurística sem erro     |      240 |    62,9% | 57,5–68,3 |
| heurística sem erro × persona de hoje              |      480 |    53,3% | 48,9–57,8 |

Orçamento acima de 240 não rende: o 480 joga igual. Os pesos da persona ficam.

CPU do planejador por partida, num núcleo inteiro: média 11 s, p95 22 s.
Decisão: p50 2 ms, p95 1 s, p99 1,7 s, máximo 2,8 s.

### Carga

`--planner=off|people`, humano a cada 4 s, 120 s, 1 mesa (pausada) e sempre uma
partida pessoa × pessoa ao lado. Mediana de 3 execuções; respostas em p50 / p99.
"Heurística" é a fração das decisões que caiu nela (`stalled`). Nenhuma decisão
venceu o prazo de 4 s.

Sem saldo (6,25%, `QUOTA_US=5000`):

| Cenário                    | Contra persona | Pessoa × pessoa | p99 do loop | CPU em 120 s | Heurística |
| -------------------------- | -------------: | --------------: | ----------: | -----------: | ---------: |
| 1 contra persona, sem      |  78 / 1.039 ms |   85 / 1.120 ms |        9 ms |        2,7 s |          — |
| 1 contra persona, `people` |    81 / 959 ms |  116 / 1.520 ms |       10 ms |        3,0 s |        72% |
| 1, `people`, orçamento 480 |    81 / 719 ms |  160 / 1.042 ms |        9 ms |        2,6 s |        75% |
| 2 contra persona, sem      |    80 / 958 ms |  160 / 1.279 ms |       73 ms |        3,6 s |          — |
| 2 contra persona, `people` |  83 / 1.044 ms |  239 / 1.197 ms |       80 ms |        4,3 s |        70% |

Com saldo (núcleo inteiro, `QUOTA_US=80000`):

| Cenário                    | Contra persona | Pessoa × pessoa | p99 do loop | CPU em 120 s | Heurística |
| -------------------------- | -------------: | --------------: | ----------: | -----------: | ---------: |
| 1 contra persona, sem      |      7 / 39 ms |      13 / 74 ms |        8 ms |        3,2 s |          — |
| 1 contra persona, `people` |      9 / 50 ms |      12 / 78 ms |       15 ms |       11,1 s |         0% |
| 1, `people`, orçamento 480 |      8 / 43 ms |      12 / 67 ms |       19 ms |       14,5 s |         0% |
| 2 contra persona, sem      |      6 / 35 ms |      11 / 64 ms |        9 ms |        4,2 s |          — |
| 2 contra persona, `people` |      7 / 31 ms |      11 / 62 ms |       22 ms |       19,2 s |         0% |

Saldo: a máquina acumula 6,25% do tempo (7,5 s a cada 120 s, teto de 500 s). No
bench, com o humano muito mais rápido que uma pessoa, `people` gasta do saldo
3,6 s a cada 120 s com uma partida contra persona e 11,7 s com duas: 500 s de
saldo dão mais de 4 h e cerca de 85 min seguidos. Uma partida custa 11 s de
planejador contra os 37 s que 10 minutos acumulam.

Sem worker thread: um passo da busca tem p99 de 12 ms (máximo 58 ms) e a fila já
devolve o loop a cada 8 ms.

## Teto de tempo contra pessoa (#1499)

Com saldo, a CPU da Fly é só mais lenta que a de desenvolvimento (~40%), e não freada:
`PERIOD_US=10000 QUOTA_US=4000`. Partidas persona × heurística a 40% de um núcleo, 16 por
linha, orçamento 240:

| Teto | Decisões cortadas | p95 / p99 da decisão | CPU por partida (máquina de dev) |
| ---: | ----------------: | -------------------: | -------------------------------: |
|  2 s |              8,7% |        1,9 s / 2,0 s |                            6,9 s |
|  8 s |              0,8% |        3,4 s / 5,9 s |                           13,3 s |

Pessoa × pessoa ao lado (p99, 1 partida contra persona, 3 repetições): 268, 299 e 278 ms com
o teto de 2 s; 262, 323 e 269 ms com 8 s. Nenhuma busca caiu por prazo.

Nesse bench cerca de um terço das buscas cai como `stalled`, com qualquer teto: é artefato
da cota do container, porque a regra corta quando parede menos CPU passa de 40 ms numa volta
e, a 40% de cota, um passo de ~27 ms de CPU já dá isso. Numa CPU só mais lenta todo o tempo
conta como CPU (o log de produção não tem `stalled`). A carga real é, portanto, um pouco
maior que a medida aqui.

Orçamento contra pessoa (#1499), teto de 8 s. Nas posições de fim de jogo das partidas, o
turno de ordem First Mate foi acertado em 5 de 8 sementes com 240 jogadas e em 7 de 8 com 480
e 960; 960 ainda bate no teto. Em força, 960 contra 240 deu 52,3% [47,9; 56,8] em 300 partidas
pareadas (os dois lados com o teto num relógio de CPU × 2,6), sem perda. O padrão é 480; nas
partidas a 40% de um núcleo ele custa o mesmo que 240 (12,8 contra 13,3 s de CPU por partida
na máquina de desenvolvimento; 1,4% de decisões cortadas).
