# Estilos das personas: quanto mudam o jogo (#1476)

Medições de 24/12/2026 no PC compartilhado, no máximo 4 processos com
`nice -n 15` e `NODE_ENV=production`. Os resultados são determinísticos por
seed. A persona medida joga com o planejador (orçamento 120, sem erro) contra a
heurística padrão; "padrão" é a mesma persona com
`DEFAULT_TURN_PLANNER_WEIGHTS`, na mesma seed, deck e assento. Decks medidos:
Kennen, Sett, Rek'sai e Fiora, contra Rek'sai, Nasus, Fiora e Diana.

## Antes: que peso mudava alguma jogada

Cada peso no extremo da faixa sobre o padrão, na `main` de antes (`5ac67fdd`):
176 decisões buscadas em 8 partidas; conta quando a primeira jogada escolhida
muda.

| Peso trocado                               |   Decisões mudadas |
| ------------------------------------------ | -----------------: |
| `pressure` 1,5 (e o estilo `rusher`)       |            32%–33% |
| `response` 0,2 / 1,6                       |         12% / 2,3% |
| `unit` 0,2 / 0,95                          |        4,5% / 4,5% |
| `hand` 0 / 0,5                             |        2,8% / 3,4% |
| `point`, `hold`, `unusedEnergy` (extremos) |                 0% |
| estilos `holder` / `saver` / `gambler`     | 3,4% / 4,5% / 5,7% |

`unusedEnergy` quase nunca vale: ele lê o que sobra no Rune Pool no fim do
turno, e o pagamento só gera o que gasta.

Estilo inteiro contra o padrão, 160 partidas cada:

| Estilo antigo | Partidas com log diferente | Vitórias (padrão 66,2%) |
| ------------- | -------------------------: | ----------------------: |
| rusher        |                        82% |                   73,8% |
| holder        |                        28% |                   66,9% |
| saver         |                        42% |                   65,6% |
| gambler       |                        34% |                   68,1% |

`holder`, `saver` e `gambler` jogavam quase como o padrão: turno do primeiro
ataque 3,94–3,96 contra 3,91, Runes prontas por turno 1,58–1,79 contra 1,69.

## Depois: 200 partidas por deck

Diferença pareada de vitórias contra o padrão, IC 95%.

| Estilo  | Kennen            | Sett              | Rek'sai             | Fiora              | Os quatro (800)   | Log diferente |
| ------- | ----------------- | ----------------- | ------------------- | ------------------ | ----------------- | ------------: |
| rusher  | +1,5 [−3,4; +6,4] | −1,5 [−6,4; +3,4] | +10,0 [+3,9; +16,1] | +3,0 [−3,7; +9,7]  | +3,2 [+0,4; +6,1] |           82% |
| holder  | −1,0 [−5,4; +3,4] | −2,5 [−7,6; +2,6] | −1,0 [−6,0; +4,0]   | −3,0 [−8,4; +2,4]  | −1,9 [−4,4; +0,6] |           69% |
| saver   | −1,0 [−7,2; +5,2] | −4,5 [−9,9; +0,9] | −2,0 [−7,7; +3,7]   | −4,0 [−10,6; +2,6] | −2,9 [−5,9; +0,1] |           84% |
| gambler | +2,0 [−3,2; +7,2] | +1,0 [−4,0; +6,0] | +8,0 [+2,7; +13,3]  | +0,0 [−6,1; +6,1]  | +2,8 [+0,0; +5,5] |           80% |

O que se vê na partida (média das 800 partidas; o padrão é o das mesmas seeds):

| Medida                               | padrão | rusher | holder | saver | gambler |
| ------------------------------------ | -----: | -----: | -----: | ----: | ------: |
| Turno do primeiro ataque             |   3,94 |   4,00 |   3,97 |  4,21 |    4,01 |
| Ataques por turno                    |   0,31 |   0,42 |   0,29 |  0,30 |    0,43 |
| Runes prontas no fim do turno        |   1,61 |   1,47 |   1,71 |  1,91 |    1,50 |
| Turnos que terminam com Rune pronta  |    47% |    45% |    48% |   53% |     45% |
| Unidades nos campos no fim do turno  |   3,13 |   3,05 |   3,24 |  3,04 |    2,96 |
| Unidades na Base no fim do turno     |   0,99 |   0,74 |   1,00 |  1,04 |    0,71 |
| Jogadas no turno do oponente/partida |   0,78 |   0,66 |   0,80 |  1,04 |    0,67 |

`rusher` e `gambler` atacam cerca de 35%–40% mais e deixam menos unidade em
casa; `saver` segura Runes e responde mais no turno do oponente; `holder` é o
mais discreto (mais unidades nos campos, 14% mais reforços de campo medidos em
160 partidas).

O turno do primeiro ataque, `rusher` contra `saver` em 300 seeds, está em
[`personas-learning-1354.md`](./personas-learning-1354.md).

## Padrão igual ao da `main`

Os termos novos valem 0 por padrão e a heurística não mudou. Com os pesos
padrão, o log de 80 partidas (10 em cada um dos 8 decks de torneio) e de outras
160 (40 em cada deck medido) tem o mesmo hash na `main` e neste código.
