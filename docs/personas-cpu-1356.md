# Personas e a cota de CPU da Fly (#1356)

## Resposta curta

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
