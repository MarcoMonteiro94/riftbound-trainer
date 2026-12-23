# Aprendizado, estilo e carga das personas (#1318)

Medições de 22/12/2026, no PC compartilhado com outros workers. Os tempos
absolutos variam com a carga da máquina; as comparações válidas são as feitas nas
mesmas condições.

## Resumo

- **Nenhuma variação foi aceita.** Foram 19 rodadas (13 variações distintas, 379
  partidas) e nenhuma chegou à confirmação, então não há ganho confirmado em seeds
  novas. A regra de aceitação não foi afrouxada.
- **Com este tamanho de amostra, nenhuma das variações testadas podia passar** (ver
  "Por que nada passou"). A rodada mostra que o processo funciona, não que as
  personas melhoraram.
- **O efeito dos pesos sozinhos é pequeno.** Na mesma persona, os pesos de
  `rusher` e de `saver` mudam poucas partidas e não mudam o turno do primeiro
  ataque. Fazer o estilo atacar cedo de verdade ficou na issue #1354.
- **Atraso do event loop:** p99 abaixo de 50 ms com o orçamento 120. Isso não
  mede se a máquina da Fly aguenta a carga (ver "Carga no servidor").

## Rodada de aprendizado

Os números desta rodada são do commit `a0568bda`. Depois dele mudaram o sorteio
do erro (antes vinha em rajada), as seeds do aprendizado (agora incluem os pesos
atuais) e a amostra mínima do `--apply`; repetir o comando não joga as mesmas
partidas.

Três processos, um por persona, `nice -n 10`, limite de 36 minutos:

```sh
nice -n 10 pnpm personas:learn -- --personas=kuroz7,VoidMuncher,TempoBlade \
  --rounds=12 --tune-games=40 --confirm-games=40 --seed=1318 --shard=<i>/3 \
  --state=<dir> --max-minutes=36 --out=<dir>/report-<i>.json
```

Regra: a variação só é aceita se o limite inferior do IC95% (Wilson) das vitórias
passar de 50% nas seeds de ajuste **e** de novo em seeds de confirmação. A amostra
foi de 40 + 40 partidas em vez do padrão 200 + 200, para caber no tempo.

| Persona (estilo, deck)     | Peso         | De → para     | Vezes | Resultado                                            |
| -------------------------- | ------------ | ------------- | ----: | ---------------------------------------------------- |
| kuroz7 (rusher, Kennen)    | hand         | 0,04 → 0,06   |     2 | nenhuma jogada mudou                                 |
|                            | point        | 6,75 → 7,375  |     2 | nenhuma jogada mudou                                 |
|                            | hold         | 4 → 4,5       |     1 | nenhuma jogada mudou                                 |
|                            | response     | 0,75 → 0,875  |     1 | interrompida pelo tempo (7/14, 5 pares idênticos)    |
| VoidMuncher (holder, Sett) | unusedEnergy | 0,275 → 0,338 |     2 | nenhuma jogada mudou                                 |
|                            | unit         | 0,65 → 0,75   |     4 | nenhuma jogada mudou                                 |
|                            | hold         | 5,75 → 5,125  |     1 | nenhuma jogada mudou                                 |
|                            | response     | 1,15 → 1,025  |     1 | nenhuma jogada mudou                                 |
|                            | unit         | 0,65 → 0,55   |     1 | recusada no ajuste (19/40, 18 de 20 pares idênticos) |
| TempoBlade (saver, Fiora)  | hand         | 0,325 → 0,413 |     1 | recusada no ajuste (19/40, 17 de 20 pares idênticos) |
|                            | response     | 1,3 → 1,45    |     1 | recusada no ajuste (20/40, 18 de 20 pares idênticos) |
|                            | unusedEnergy | 0,11 → 0,065  |     1 | nenhuma jogada mudou                                 |
|                            | unit         | 0,75 → 0,65   |     1 | interrompida pelo tempo (11/21, 8 pares idênticos)   |

Totais: 19 rodadas, 0 aceitas, 3 recusadas no ajuste, 14 sem mudança de jogada, 2
interrompidas. 6 das 19 repetiram uma variação já recusada; o sorteio foi
corrigido depois da rodada para não repetir enquanto os pesos não mudam.

"Nenhuma jogada mudou" quer dizer 8 pares seguidos com os dois jogos idênticos
(16 partidas). É uma parada antecipada que só recusa: uma variação que mudasse 10%
dos pares ainda cairia nela em cerca de 43% das vezes.

### Por que nada passou

Cada par usa a mesma seed e troca o lado da variação. Um par com jogos idênticos
dá exatamente 1 vitória em 2 e puxa a taxa para 50%. Para o limite inferior passar
de 50%:

| Partidas | Vitórias mínimas | Pares que precisam diferir e ir para a variação |
| -------: | ---------------: | ----------------------------------------------: |
|       40 |       27 (67,5%) |                                   7 de 20 (35%) |
|      200 |        114 (57%) |                                 14 de 100 (14%) |
|      400 |        220 (55%) |                                 20 de 200 (10%) |
|     1000 |      531 (53,1%) |                                  31 de 500 (6%) |

Nas variações que chegaram a diferir, só 2 ou 3 de cada 20 pares foram diferentes.
Nenhuma podia passar com 40 partidas, e com o padrão de 200 continua improvável.
A conclusão não é que as variações são ruins: um passo de 25% da faixa muda
poucas jogadas. Controle positivo: uma mudança extrema de pesos alterou 4 de 4
pares, então os pesos chegam ao planejador.

Propostas, não feitas aqui:

1. passo maior (hoje 25% da faixa) ou dois pesos por variação (issue #1354);
2. rodar o padrão 200 + 200 numa máquina livre (cerca de 17 s por partida por
   processo aqui, quase 2 h por variação que vá até a confirmação);
3. testar só os pares que diferem (teste de sinal, issue #1354). Muda a leitura
   da regra de aceitação, então depende de decisão do Marco.

## Estilo

A mesma persona (kuroz7, mesmo id e mesmos pesos de heurística) com os pesos do
planejador da versão 0 de `rusher` e de `saver`, sem erro, deck Kennen contra
BrassBrawler, seeds 1 a 24, até o primeiro ataque ou o turno 10:

| Medida                                       | Resultado                     |
| -------------------------------------------- | ----------------------------- |
| Seeds em que as jogadas diferem              | 6 de 24 (2, 5, 7, 10, 15, 18) |
| Seeds com turno do primeiro ataque diferente | 0 de 24                       |

Só o id da persona já muda o sorteio da heurística, então comparar duas personas
diferentes não mede o estilo. O efeito dos pesos sozinhos é pequeno. A avaliação
do planejador (#1329) não tem um termo de pressão ou ataque; isso e o "turno do
primeiro ataque" estão na issue #1354. O teste cobre o que a versão 0 garante:
jogadas diferentes nas seeds 2, 5 e 7, com controle negativo (pesos iguais, log
igual).

## Carga no servidor

`scripts/bench/persona-tables-load.ts`: 2 mesas de personas + 1 partida entre
pessoas no mesmo processo, ritmo real, sob
`systemd-run --user --scope -p MemoryMax=512M -p CPUQuota=100%`, `taskset -c 0`,
`NODE_ENV=production`. O atraso do event loop inclui os 5 ms de amostragem.

| Medida (90 s, mesmas condições)           |   Planejador 120 | Heurística (controle) |
| ----------------------------------------- | ---------------: | --------------------: |
| CPU (% de 1 CPU)                          |             26,1 |                  14,4 |
| Pico de RSS (MiB)                         |            189,2 |                 174,1 |
| Atraso do event loop p99 (ms)             |             33,4 |                  33,9 |
| Maior atraso do event loop (ms)           |            242,7 |                 235,9 |
| Jogadas das personas                      |               96 |                    68 |
| Busca por jogada p50 / p95 / máx (ms)     | 2,2 / 852 / 1342 |                     — |
| Fatia mais longa por busca p95 / máx (ms) |     51,4 / 108,7 |                     — |

Uma segunda execução de 120 s com o planejador, com a máquina mais carregada
(load ~14), deu 18,5% de CPU, p99 de 27,1 ms, máximo de 411 ms e pico de
184,2 MiB (sem controle nessa carga). Na #1317 o mesmo cenário usava 9,3% de CPU
e 173 MiB.

Meta de p99 < 50 ms: **atendida com o orçamento 120** neste bench. O maior atraso
é parecido com e sem o planejador, então os picos vêm do resto do servidor ou da
máquina.

`CPUQuota=100%` é um núcleo inteiro deste PC, não o `shared-cpu-1x` da Fly: a
cota garantida dele é 1/16 de CPU (6,25%), com rajada enquanto houver saldo
([documentação](https://fly.io/docs/machines/cpu-performance/)). O bench mede o
atraso do event loop, não se a máquina aguenta; o uso medido neste PC (26% com o
planejador, 14% com a heurística)
fica acima da cota garantida. Medir com a cota real fica para outra issue.

### Fatias

A meta é ~8 ms por fatia, mas um passo do gerador não é interrompido. Antes de o
planejador pausar dentro da geração de intents legais, o passo chegava a p99 de
88 ms e máximo de 416 ms (decisões pendentes com 13 candidatos de 20–70 ms
cada). Com `pauseInLegal`: p50 0,3 ms, p95 7 ms, p99 19 ms, máximo 134 ms. As
jogadas escolhidas são as mesmas.

## Limites conhecidos

- Decisões pendentes e o setup continuam com a heurística (limite do planejador,
  #1329).
- A rodada de aprendizado não melhorou nenhuma persona (ver acima).
- A migration 0017 e o servidor novo não foram aplicados em produção; aguardam o
  OK do Marco.
