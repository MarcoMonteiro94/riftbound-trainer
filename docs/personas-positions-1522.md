# Personas: contagens e posições do #1522

Os decks que hoje enfrentam pessoas são Fiora, Vex, Kennen e Sett (o Rek'Sai saiu
do grupo com a entrada da Vex, #1524). Este documento guarda o que o planejador
faz com eles e as posições do banco que saíram disso. Correções entram depois,
uma por PR.

## Como foi contado

400 partidas planejador × planejador, os dois lados com `PLANNER_STRENGTH` e
orçamento 480, sem relógio, seeds `12000000..12000399`, listas reais dos dois
decks como pool. Cada deck soma 200 assentos: 50 contra cada um dos quatro,
contando o espelho. As contagens saem do replay do log de intents. Nenhuma
partida teve erro e nenhuma busca caiu no heurístico por falha.

Vitórias nos 200 assentos: Fiora 120 (60%), Vex 109 (54,5%), Kennen 98 (49%),
Sett 73 (36,5%).

## Guia da Fiora

| Checagem                                                        | Contagem                 |
| --------------------------------------------------------------- | ------------------------ |
| Turnos próprios com a Legend pronta e Rune Deck com runas       | 1187 de 1429             |
| ... sem nenhuma unidade passar a 5 de Might                     | 907 (76%)                |
| ... em que havia como fazer uma passar e não fez                | 349 (29% dos 1187)       |
| ...... por unidade, gear ou habilidade (ganho que fica)         | 201                      |
| ...... só com magia de combate (guardar pode ser certo)         | 148                      |
| Gatilho da Grand Duelist recusado com runa no Rune Deck         | 26 de 376                |
| Legend usada antes de a unidade ficar Mighty                    | impossível: é só gatilho |
| Rift Herald sacrificado com um movimento ainda disponível       | 4 de 43                  |
| Rift Herald + Sacrifice + Elder Dragon possível e não feito     | 4 de 17                  |
| Mão inicial com carta de custo 5+ e nenhuma unidade de custo ≤2 | 50 de 200 (25%)          |
| ... em que dava para devolver a carta cara                      | 49                       |
| `[Empower]` do Kayle - Justified usado nos turnos em que valia  | 57 de 364 (16%)          |
| ... turnos que acabaram com o `[Empower]` ainda pagável         | 49                       |
| ...... desses, sem magia na mão para guardar as runas           | 32                       |

"Havia como" é uma jogada legal num momento de mesa aberta que, resolvida com
alguma sequência de escolhas, leva uma unidade que já estava no tabuleiro de
menos de 5 para 5 ou mais (a mesma regra do motor: unidade que entra já com 5
não dispara).

## Vex

| `[Empower]` | Turnos em que era legal | Turnos em que usou | Acabou ainda pagável (sem magia na mão) |
| ----------- | ----------------------- | ------------------ | --------------------------------------- |
| Steel Paws  | 212                     | 8                  | 5 (3)                                   |
| Kharox      | 77                      | 0                  | 2 (1)                                   |

Causa: a heurística procura a habilidade ativada só em `def.abilities`, e o
`[Empower]` é uma habilidade de keyword. A ativação leva nota -1, fica abaixo de
`endTurn` e não entra entre os 3 candidatos do planejador quando há outras
jogadas. O mesmo vale para o Kayle - Justified (Fiora e Sett). Dar nota positiva
fixa não bastou para resolver as posições: a correção precisa também garantir o
`[Empower]` entre os candidatos.

Corrigido no #1529 (`empowerCandidates`, números em `docs/ai-levels.md`). As
contagens acima são de antes da correção. Depois dela, ao repetir as 58 partidas
da Vex em que houve ativação, o Steel Paws foi ativado 62 vezes e o Kharox 3.

Nem todo turno sem uso é erro: o `[Empower]` custa 7 de energia no Steel Paws e
6 mais 2 de chaos no Kharox, quase todas as runas do turno. Na maior parte das
vezes elas foram para outra coisa (só 5 e 2 turnos acabaram com a ativação ainda
pagável na Vex). No Sett, o Kayle - Justified foi usado em 27 de 218 turnos e 44
acabaram com ela pagável, 20 sem magia na mão.

## Kennen e as três lições

| Checagem                                                              | Contagem                 |
| --------------------------------------------------------------------- | ------------------------ |
| Troca do Tideturner oferecida e aceita                                | 1 de 111                 |
| The Harrowing jogado                                                  | 76                       |
| ... com 3 pontos ou menos                                             | 20                       |
| ... em turno em que pontuou                                           | 31                       |
| ... em turno que acabou com 6 pontos ou mais, ou em vitória           | 29                       |
| Rebuke na unidade em que o oponente mais investiu (havendo 2 ou mais) | 47 de 51 (Vex: 35 de 41) |

A troca do Tideturner é uma decisão pendente, e decisão pendente é sempre da
heurística, que responde que não troca.

Gastar tudo quando o oponente não pode responder (nenhuma runa pronta e nenhum
Facedown): os turnos que acabaram com uma unidade ainda jogável são raros (Fiora
6 de 823, Kennen 6 de 861, Vex 18 de 814, Sett 5 de 862). Runas prontas que
sobram no fim do turno, em média, quando o oponente pode e quando não pode
responder: Fiora 1,69 e 0,93; Sett 1,74 e 0,79; Vex 1,00 e 0,57; Kennen 0,92 e
0,56.

## Banco de posições

`tests/unit/ai/positions-1522.ts` (tabuleiros e linhas) e
`tests/unit/ai/positions-1522.test.ts`. Cada posição tem 4 variações das cartas
que o bot não vê ou que não importam, e a linha certa e a errada são jogadas no
motor em todas. O planejador contra pessoas joga a posição; a que ele ainda não
acerta fica marcada em `pending` e roda como falha esperada.

| Posição                                                       | Planejador |
| ------------------------------------------------------------- | ---------- |
| Letal: forçar o Facedown e conquistar os dois campos na ordem | erra       |
| Defender com Tideturner e Switcheroo                          | acerta     |
| Gastar as 7 runas com o oponente sem nenhuma, e conquistar    | acerta     |
| Devolver as duas cartas caras da mão inicial da Fiora         | erra       |
| Aceitar a troca do Tideturner                                 | erra       |
| `[Empower]` do Kayle para canalizar com a Grand Duelist       | acerta     |
| `[Empower]` do Steel Paws para tomar o campo                  | acerta     |

O Kharox não tem posição: com ele no tabuleiro, ativar e jogar as unidades da mão
disputam as mesmas runas, e nada no motor separa a jogada certa.

No letal o p2 do teste é o melhor defensor (revela o Facedown e troca), porque a
heurística recusa a troca.
