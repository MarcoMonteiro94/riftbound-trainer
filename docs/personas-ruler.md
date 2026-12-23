# Régua de evolução das personas — primeira medição (#1365)

Cada versão de persona joga a mesma bateria contra os quatro bots fixos: mesmas seeds, decks de torneio em rodízio para o bot e os lados trocados. Persona não é bot: os quatro bots não mudaram.

**Resumo honesto: a amostra ficou pequena e não separa as personas.** O PC estava com carga 12–25 (vários workers) e o teto de 40 min acabou com 300 das 1.536 partidas da bateria mínima com a heurística (os números por persona usam 9 a 11 partidas; VoidMuncher tem 64 por ser o controle). As médias do grupo têm margem de ±10 a ±13 pontos. Seeds e decks não foram trocados.

## Como foi medido

- Régua: `r1-92db4d7efe506807` (impressão digital dos quatro bots, dos 8 decks de torneio e das seeds). Seed base 1365, 1 par por deck: a bateria completa são 16 partidas por persona e bot.
- Personas: versão 0 (catálogo), sem banco.
- Jogador no ar: heurística. Amostra com o planejador (orçamento 120): kuroz7 e VoidMuncher.
- Tempo: cerca de 28 min a heurística (com o controle) e 10 min o planejador, 2 processos com `nice -n 10`, incluída a impressão digital da régua (uns 2 min por processo). Com essa carga, cerca de 9 s por partida e por processo na heurística.
- Partidas que não terminaram: 0. Erros: 0.
- Os bots buscam sem relógio (só o orçamento de iterações); no app, Hard e Master ainda têm teto de tempo por jogada.

Comando:

```bash
nice -n 10 pnpm personas:measure -- --pairs=1 --control=VoidMuncher --shard=0/2 --max-minutes=26 --state=<dir>   # e 1/2
pnpm personas:measure -- --pairs=1 --control=VoidMuncher --state=<dir> --replay-only --out=report.json
```

## Heurística (jogador no ar)

Média do grupo (cada persona pesa igual, por isso a taxa difere de vitórias ÷ partidas):

| Bot    | Personas | Games | Wins | Win rate | 95% CI  | Margin |
| ------ | -------- | ----- | ---- | -------- | ------- | ------ |
| Easy   | 24       | 106   | 46   | 38%      | 29%–48% | ±10 pp |
| Normal | 24       | 70    | 35   | 41%      | 29%–54% | ±12 pp |
| Hard   | 24       | 62    | 26   | 40%      | 27%–53% | ±13 pp |
| Master | 24       | 62    | 24   | 30%      | 19%–44% | ±12 pp |

Por persona (vitórias/partidas por bot; turnos médios; placar médio persona × bot):

| Persona      | Version | Easy  | Normal | Hard | Master | All (95% CI)    | Turns | Score     |
| ------------ | ------- | ----- | ------ | ---- | ------ | --------------- | ----- | --------- |
| BladeCadence | 0       | 0/4   | 1/2    | 1/2  | 0/2    | 2/10 (6%–51%)   | 14.5  | 6.3 × 7.2 |
| BorrowedTide | 0       | 0/4   | 2/3    | 0/2  | 0/2    | 2/11 (5%–48%)   | 16.2  | 6.8 × 7.6 |
| BrassBrawler | 0       | 1/4   | 3/3    | 1/2  | 1/2    | 6/11 (28%–79%)  | 15.1  | 6.7 × 6.8 |
| CuratorKid   | 0       | 1/4   | 1/2    | 0/2  | 1/2    | 3/10 (11%–60%)  | 14.1  | 6.0 × 6.9 |
| DustJackal   | 0       | 1/4   | 1/3    | 1/2  | 1/2    | 4/11 (15%–65%)  | 14.8  | 5.9 × 7.2 |
| EclipseMain  | 0       | 1/3   | 1/2    | 1/2  | 0/2    | 3/9 (12%–65%)   | 14.9  | 6.1 × 7.2 |
| GloomKnight  | 0       | 1/4   | 1/2    | 1/2  | 0/2    | 3/10 (11%–60%)  | 14.4  | 6.0 × 6.9 |
| IoniaOrBust  | 0       | 1/4   | 0/2    | 0/2  | 0/2    | 1/10 (2%–40%)   | 14.5  | 5.8 × 7.8 |
| MoonlitTilt  | 0       | 1/3   | 1/2    | 2/2  | 0/2    | 4/9 (19%–73%)   | 15.8  | 6.7 × 7.2 |
| Nyxtral      | 0       | 3/4   | 2/3    | 1/2  | 1/2    | 7/11 (35%–85%)  | 14.2  | 6.8 × 6.3 |
| RuneRush99   | 0       | 3/4   | 0/3    | 0/2  | 1/2    | 4/11 (15%–65%)  | 13.8  | 6.5 × 7.1 |
| SandCastle   | 0       | 2/4   | 1/3    | 0/2  | 0/2    | 3/11 (10%–57%)  | 15.1  | 6.8 × 7.1 |
| SilverParry  | 0       | 2/4   | 0/2    | 1/2  | 1/2    | 4/10 (17%–69%)  | 15.2  | 6.5 × 7.1 |
| Sunspire     | 0       | 1/4   | 0/3    | 0/2  | 0/2    | 1/11 (2%–38%)   | 13.7  | 4.4 × 7.6 |
| TempoBlade   | 0       | 1/4   | 1/2    | 1/2  | 1/2    | 4/10 (17%–69%)  | 15.0  | 6.3 × 6.9 |
| VoidMuncher  | 0       | 14/16 | 13/16  | 8/16 | 11/16  | 46/64 (60%–81%) | 14.6  | 7.2 × 5.3 |
| Zapz1n       | 0       | 0/4   | 0/2    | 0/2  | 0/2    | 0/10 (0%–28%)   | 14.4  | 4.4 × 8.0 |
| dancinblades | 0       | 1/4   | 0/2    | 1/2  | 0/2    | 2/10 (6%–51%)   | 14.3  | 5.5 × 7.5 |
| flickerfox   | 0       | 4/4   | 1/2    | 1/2  | 1/2    | 7/10 (40%–89%)  | 13.9  | 7.4 × 5.8 |
| gildedpawn   | 0       | 2/4   | 0/2    | 0/2  | 1/2    | 3/10 (11%–60%)  | 14.7  | 6.3 × 6.9 |
| kuroz7       | 0       | 3/4   | 3/3    | 2/2  | 1/2    | 9/11 (52%–95%)  | 15.0  | 7.7 × 6.4 |
| lunar_lynx   | 0       | 1/4   | 0/2    | 1/2  | 1/2    | 3/10 (11%–60%)  | 13.7  | 5.4 × 6.9 |
| riposte_gg   | 0       | 1/4   | 1/2    | 2/2  | 0/2    | 4/10 (17%–69%)  | 14.4  | 6.5 × 6.8 |
| stack4ever   | 0       | 1/4   | 2/2    | 1/2  | 2/2    | 6/10 (31%–83%)  | 13.5  | 7.2 × 5.8 |

## Amostra com o planejador

| Bot    | Personas | Games | Wins | Win rate | 95% CI  | Margin |
| ------ | -------- | ----- | ---- | -------- | ------- | ------ |
| Easy   | 2        | 14    | 13   | 92%      | 67%–98% | ±16 pp |
| Normal | 2        | 14    | 9    | 65%      | 39%–84% | ±23 pp |
| Hard   | 2        | 12    | 8    | 69%      | 39%–88% | ±24 pp |
| Master | 2        | 10    | 8    | 79%      | 48%–94% | ±23 pp |

| Persona     | Version | Easy | Normal | Hard | Master | All (95% CI)    | Turns | Score     |
| ----------- | ------- | ---- | ------ | ---- | ------ | --------------- | ----- | --------- |
| VoidMuncher | 0       | 8/8  | 5/8    | 5/8  | 5/6    | 23/30 (59%–88%) | 14.9  | 7.5 × 5.3 |
| kuroz7      | 0       | 5/6  | 4/6    | 3/4  | 3/4    | 15/20 (53%–89%) | 14.4  | 7.3 × 5.9 |

Não compare as duas seções linha a linha: as amostras são pequenas e cobrem partidas diferentes da bateria.

## Controle

VoidMuncher contra a cópia enfraquecida de propósito (habilidade 0 e pesos do Easy), 64 partidas pareadas na mesma seed: **46/64 contra 32/64, diferença de −22 pontos, IC95% de −35 a −8**. A régua enxerga a piora: o intervalo não inclui empate.

## Quantas partidas faltam para separar 5 pontos

Duas amostras independentes, 95% de confiança e 80% de poder: cerca de **1.545 partidas por versão** (heurística, taxa perto de 44%; o relatório JSON traz o número por bot, de 1.490 a 1.570). Hoje há de 9 a 64 por persona (12,5 em média), então faltam perto de 1.500 por persona.

- Uma persona, antes e depois: umas 3.100 partidas, cerca de 4 h em 2 processos no ritmo desta rodada.
- As 24 personas numa versão: umas 37.000 partidas, cerca de 44 h em 2 processos.

Na prática, com o PC dividido, a régua completa pede uma máquina ociosa. A comparação pareada (mesmas seeds, como no controle) pode precisar de menos, mas isso não foi estimado aqui.

## O que a medição mostrou sobre o jogador no ar

A heurística usa os pesos fixos do catálogo e a habilidade da persona. Os pesos que o aprendizado (#1318) grava numa versão nova **não mudam nenhuma jogada dela**; só a troca de deck muda. Enquanto `ONLINE_PERSONA_PLANNER` estiver desligado, a régua só vê evolução por deck.

## Banco

`persona_measurements` (migration `0019`) guarda as linhas com `--apply`, só das baterias completas. Nada foi gravado nesta rodada. Migration e gravação em produção só com o OK do Marco.
