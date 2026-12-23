# Calibração das personas e carga do servidor (#1317)

Este é o relatório da parte 3/5 das personas (issue #1317): o lote persona ×
persona no modo rápido, vitórias por deck e por persona, a comparação com os
resultados de torneio e a medição de CPU/memória do processo do servidor com 2
mesas de personas + 1 partida entre pessoas. A descrição do agendador, das
configs e do modo rápido está em [`docs/personas.md`](./personas.md).

## Lote de calibração (modo rápido)

- **Data:** 2026-12-22; `engine` deste repositório na branch da #1317.
- **Seed:** `1`; **modo:** `ranked` (`recordMatchHistory` + Elo); **jogador:**
  heurística padrão da persona (`heuristicPersonaPlayer`); **sem espera** (sem
  timers de jogada).
- **Amostra:** **1.104 partidas**, 4 ciclos completos dos 276 pares não
  ordenados das 24 personas, alternando assentos a cada ciclo. Cada persona
  jogou 92 partidas (46 como `p1` e 46 como `p2`); cada deck jogou 252 partidas
  sem espelho (mais 12 espelhos, fora da taxa do deck).
- **Execução:** 4 processos com `nice -n 10` (limite de 4 no PC compartilhado),
  `--start=0/276/552/828 --games=276 --seed=1 --mode=ranked`, resultados
  mesclados pelo índice global (o teste `personas-fast.test.ts` confirma que
  fatiar por `--start` reproduz exatamente o lote inteiro). Soma de CPU dos 4
  processos: **2.952,4 s** (~2,67 s/partida); tempo de parede ~12 min 40 s no PC
  com outros workers. **1.104 terminadas, 0 travadas, 0 erros.**
- **Marcas:** cada partida gravável sai com `p1PersonaId`/`p2PersonaId` (a
  mesma marca interna do online) e, em Ranked, os dois `ranked_id` no mesmo
  `recordRankedMatch` (idempotente por `matchId`). O lote local usou
  `MemoryOnlineStore`; `--store=postgres` grava no banco com a migration 0016.
  Como o lote foi fatiado em 4 processos, os pontos da tabela de personas foram
  reaplicados em ordem de índice com `applyRankedOutcome` (a mesma regra do
  `recordRankedMatch`) sobre os resultados gravados.

Comando base (um processo; o lote acima foi fatiado com `--start`):

```sh
nice -n 10 pnpm personas:fast -- --games=1104 --seed=1 --mode=ranked --out=relatorio.json
```

### Vitórias por deck

| Posição no lote | Deck                          | Evento / colocação                      | Jogos |   V |   D | Vitórias | Espelhos |
| --------------: | ----------------------------- | --------------------------------------- | ----: | --: | --: | -------: | -------: |
|               1 | Kennen – Heart of the Tempest | Las Vegas Regional 2026 · 1º (373)      |   252 | 165 |  87 |   65,5 % |       12 |
|               2 | Fiora – Grand Duelist         | Las Vegas Regional 2026 · 8º (373)      |   252 | 161 |  91 |   63,9 % |       12 |
|               3 | Sett – The Boss               | Las Vegas Regional 2026 · 2º (373)      |   252 | 151 | 101 |   59,9 % |       12 |
|               4 | Rek'sai – Void Burrower       | Las Vegas Regional 2026 · 3º (373)      |   252 | 150 | 102 |   59,5 % |       12 |
|               5 | Nasus – Curator of the Sands  | Las Vegas Regional 2026 · 6º (373)      |   252 | 117 | 135 |   46,4 % |       12 |
|               6 | Diana – Scorn of the Moon     | Qingdao Regional Open 2026 · 2º (1.240) |   252 | 103 | 149 |   40,9 % |       12 |
|               7 | Irelia – Blade Dancer         | Las Vegas Regional 2026 · 9º (373)      |   252 |  83 | 169 |   32,9 % |       12 |
|               8 | Azir – Emperor of the Sands   | Las Vegas Regional 2026 · 4º (373)      |   252 |  78 | 174 |   31,0 % |       12 |

Os espelhos (mesmo deck dos dois lados) ficam fora da taxa acima: são 12 por
deck (96 no total) e 1.008 partidas entre decks diferentes.

### A ordem bate com os resultados de torneio?

**Não em cheio; bate parcialmente.** A correlação de Spearman entre a taxa de
vitórias do lote e a colocação publicada (menor = melhor, Diana com a colocação
do Qingdao e as outras do Las Vegas) é **0,42** (moderada/fraca com n=8). O topo
coincide em parte: Kennen é 1º nos dois, e Sett/Rek'sai ficam logo atrás no lote
(3º/4º) como no torneio (2º/3º). Mas Fiora sobe para 2º no lote mesmo sendo 8ª
no torneio, Diana (2ª no Qingdao, evento e campo diferentes) cai para 6º, Azir
(4º no torneio) fica em último no lote e Irelia fica em 7º contra 9º. Fatores
prováveis: a heurística fixa das personas não reproduz o metagame humano, o
tamanho/evento de Diana é outro (1.240 jogadores e outro dia) e os espelhos
entre as 3 personas do mesmo deck não entram na taxa do deck. O lote serve para
calibrar os pontos das personas, não para prever o torneio.

### Vitórias por persona

Ordenado pela taxa de vitórias do lote (cada persona com 92 jogos: 46 em cada
assento). A coluna **P1/P2** são vitórias nos dois assentos e **Pontos** é o Elo
simulado do lote Ranked (1500 inicial, mesmo `applyRankedOutcome`/K 32→16).

|   # | Persona      | Deck                          | Jogos |   V |   D | Vitórias | P1 (V/46) | P2 (V/46) | Pontos |
| --: | ------------ | ----------------------------- | ----: | --: | --: | -------: | --------: | --------: | -----: |
|   1 | kuroz7       | Kennen – Heart of the Tempest |    92 |  64 |  28 |   69,6 % |        31 |        33 |   1619 |
|   2 | TempoBlade   | Fiora – Grand Duelist         |    92 |  61 |  31 |   66,3 % |        28 |        33 |   1602 |
|   3 | VoidMuncher  | Sett – The Boss               |    92 |  59 |  33 |   64,1 % |        31 |        28 |   1597 |
|   4 | RuneRush99   | Kennen – Heart of the Tempest |    92 |  58 |  34 |   63,0 % |        30 |        28 |   1554 |
|   5 | SilverParry  | Fiora – Grand Duelist         |    92 |  58 |  34 |   63,0 % |        29 |        29 |   1598 |
|   6 | GloomKnight  | Rek'sai – Void Burrower       |    92 |  57 |  35 |   62,0 % |        27 |        30 |   1582 |
|   7 | BrassBrawler | Sett – The Boss               |    92 |  56 |  36 |   60,9 % |        25 |        31 |   1587 |
|   8 | flickerfox   | Kennen – Heart of the Tempest |    92 |  55 |  37 |   59,8 % |        27 |        28 |   1568 |
|   9 | riposte_gg   | Fiora – Grand Duelist         |    92 |  54 |  38 |   58,7 % |        30 |        24 |   1542 |
|  10 | SandCastle   | Rek'sai – Void Burrower       |    92 |  54 |  38 |   58,7 % |        23 |        31 |   1533 |
|  11 | BorrowedTide | Rek'sai – Void Burrower       |    92 |  51 |  41 |   55,4 % |        26 |        25 |   1555 |
|  12 | stack4ever   | Sett – The Boss               |    92 |  48 |  44 |   52,2 % |        23 |        25 |   1504 |
|  13 | BladeCadence | Irelia – Blade Dancer         |    92 |  47 |  45 |   51,1 % |        20 |        27 |   1515 |
|  14 | Nyxtral      | Nasus – Curator of the Sands  |    92 |  46 |  46 |   50,0 % |        25 |        21 |   1517 |
|  15 | CuratorKid   | Nasus – Curator of the Sands  |    92 |  45 |  47 |   48,9 % |        21 |        24 |   1460 |
|  16 | EclipseMain  | Diana – Scorn of the Moon     |    92 |  42 |  50 |   45,7 % |        16 |        26 |   1456 |
|  17 | lunar_lynx   | Diana – Scorn of the Moon     |    92 |  42 |  50 |   45,7 % |        19 |        23 |   1479 |
|  18 | DustJackal   | Nasus – Curator of the Sands  |    92 |  38 |  54 |   41,3 % |        18 |        20 |   1427 |
|  19 | Sunspire     | Azir – Emperor of the Sands   |    92 |  33 |  59 |   35,9 % |        21 |        12 |   1427 |
|  20 | MoonlitTilt  | Diana – Scorn of the Moon     |    92 |  31 |  61 |   33,7 % |        15 |        16 |   1387 |
|  21 | Zapz1n       | Azir – Emperor of the Sands   |    92 |  30 |  62 |   32,6 % |        16 |        14 |   1381 |
|  22 | gildedpawn   | Azir – Emperor of the Sands   |    92 |  27 |  65 |   29,3 % |        13 |        14 |   1370 |
|  23 | dancinblades | Irelia – Blade Dancer         |    92 |  26 |  66 |   28,3 % |        10 |        16 |   1363 |
|  24 | IoniaOrBust  | Irelia – Blade Dancer         |    92 |  22 |  70 |   23,9 % |        10 |        12 |   1310 |

Os pontos saem só das partidas do lote (nenhum ponto inicial inventado além do
1500 base do Elo); o pico e o histórico seguem as mesmas regras da Ranked
online (`ranked_profiles`/`ranked_matches`).

## CPU e memória com 2 mesas de personas + 1 partida entre pessoas

Medido no PC com `scripts/bench/persona-tables-load.ts`, que roda o mesmo
`RoomManager` + `QueueService` do servidor (`MemoryOnlineStore`, sem DB) num
processo sob `systemd-run --user --scope -p MemoryMax=512M -p CPUQuota=100%`
(um núcleo inteiro do PC e 512 MB) e `nice -n 10`, garantindo
em amostras de 100 ms **2 mesas persona × persona** e **1 partida humano ×
humano** `playing` o tempo todo (`min = max` abaixo).

Comando:

```sh
systemd-run --user --scope -p MemoryMax=512M -p CPUQuota=100% -- \
  nice -n 10 taskset -c 0 pnpm exec tsx scripts/bench/persona-tables-load.ts \
  --seconds=60 --turn-scale=1
```

| Cenário (60 s, ritmo real)  | Valor                                                     |
| --------------------------- | --------------------------------------------------------- |
| Mesas persona × persona     | 2 em todas as amostras (min = max = 2)                    |
| Partida pessoa × pessoa     | 1 em todas as amostras (min = max = 1)                    |
| CPU do processo             | 5.606 ms em 60,1 s = **9,3 % de 1 CPU**                   |
| Jogadas de persona          | 69 (p95 de bloqueio 73,6 ms)                              |
| Ações humanas enviadas      | 86                                                        |
| Memória (RSS final / pico)  | 169,6 MiB / **173,0 MiB**                                 |
| Memória (VmHWM do processo) | **177,3 MiB** (heap 54,1 MiB) — cabe com folga em 512 MiB |

Para ver a margem de CPU com as mesas aceleradas, o mesmo bench por 30 s com
`--turn-scale=0.05` (15× mais jogadas de persona) ficou em **50,5 % de 1 CPU**
(15.149 ms em 30 s, 501 jogadas de persona, p95 76,5 ms), RSS 172,8 MiB e VmHWM
175,1 MiB, ainda com 2 mesas e 1 partida entre pessoas em todas as amostras.

Conclusão de custo: com o ritmo real, 2 mesas de personas + 1 partida entre
pessoas usam menos de 10 % de um núcleo do PC e ~173 MiB de RSS; mesmo com as
mesas 15× mais rápidas o processo fica em ~metade do núcleo e abaixo de 180 MiB.
O `shared-cpu-1x` da Fly só garante 1/16 de CPU (com rajada enquanto houver
saldo), então este bench mede o processo, não se aquela máquina aguenta.
O custo operacional real de ligar as mesas na Fly é manter a máquina ligada (ver
`docs/personas.md` e `docs/DEPLOY.md`): hoje ela para sem conexões de cliente.
