# Régua de evolução das personas — primeira medição (#1365)

Cada versão de persona joga a mesma bateria contra os quatro bots fixos: mesmas seeds, decks de torneio em rodízio para o bot e os lados trocados. Persona não é bot: os quatro bots não mudaram.

**Resumo honesto: a amostra ficou pequena e não separa as personas.** São 509 das 1.536 partidas da bateria mínima com a heurística (de 10 a 27 partidas por persona; VoidMuncher tem 64 por ser o controle). Os 8 decks dos bots entraram nos quatro níveis, mas não por igual: os decks 0 (Kennen) e 1 (Sett) têm 192 e 86 partidas de persona, os outros de 32 a 44.

**Correção.** A primeira versão deste relatório usou uma ordem de fila que, cortada pelo tempo, cobria só 1 ou 2 dos 8 decks (38% contra Easy, como se as personas perdessem dele). Seeds, decks e partidas da bateria não mudaram; mudou a ordem em que são jogadas, e o relatório passou a dizer quantos decks cada média cobre. Com cada deck pesando igual, as personas vencem o Easy (65%) e ficam perto de 50% contra Normal, Hard e Master. O IC95% só cobre o sorteio, não o desequilíbrio de decks.

## Como foi medido

- Régua: `r1-92db4d7efe506807` (impressão digital dos quatro bots, dos 8 decks de torneio e das seeds). Seed base 1365, 1 par por deck: a bateria completa são 16 partidas por persona e bot.
- Personas: versão 0 (catálogo), sem banco.
- Jogador no ar: heurística. Amostra com o planejador (orçamento 120): kuroz7 e VoidMuncher.
- Tempo: cerca de 28 min a heurística na primeira rodada (com o controle), 10 min o planejador e mais 10 min a heurística com a ordem nova (aproveitando o cache), sempre 2 processos com `nice -n 10`, incluída a impressão digital da régua (uns 2 min por processo). São uns 48 min no total, acima do teto de 40 min da issue por causa da correção. Com carga 12–25, cerca de 9 s por partida e por processo na heurística.
- Partidas que não terminaram: 0. Erros: 0.
- Os bots buscam sem relógio (só o orçamento de iterações); no app, Hard e Master ainda têm teto de tempo por jogada.

Comando:

```bash
nice -n 10 pnpm personas:measure -- --pairs=1 --control=VoidMuncher --shard=0/2 --max-minutes=9 --state=<dir>   # e 1/2
pnpm personas:measure -- --pairs=1 --control=VoidMuncher --state=<dir> --replay-only --out=report.json
```

## Heurística (jogador no ar)

Média do grupo. "Média por persona" é a do JSON (cada persona pesa igual). "Média por deck" dá o mesmo peso a cada um dos 8 decks do bot e é a leitura menos enviesada enquanto a bateria está incompleta (calculada do cache; não está no JSON).

| Bot    | Personas | Decks do bot | Partidas | Vitórias | Média por persona | IC95%   | Margem | Média por deck |
| ------ | -------- | ------------ | -------- | -------- | ----------------- | ------- | ------ | -------------- |
| Easy   | 24       | 8/8          | 152      | 78       | 47%               | 39%–55% | ±8 pp  | 65%            |
| Normal | 24       | 8/8          | 124      | 58       | 42%               | 33%–52% | ±9 pp  | 51%            |
| Hard   | 24       | 8/8          | 117      | 56       | 48%               | 38%–57% | ±9 pp  | 52%            |
| Master | 24       | 8/8          | 116      | 49       | 36%               | 27%–46% | ±9 pp  | 50%            |

Por persona (vitórias/partidas por bot; turnos médios; placar médio persona × bot):

| Persona      | Version | Easy  | Normal | Hard | Master | All (95% CI)    | Turns | Score     |
| ------------ | ------- | ----- | ------ | ---- | ------ | --------------- | ----- | --------- |
| BladeCadence | 0       | 0/6   | 1/4    | 1/4  | 0/4    | 2/18 (3%–33%)   | 14.4  | 5.4 × 7.6 |
| BorrowedTide | 0       | 0/4   | 3/4    | 0/3  | 0/3    | 3/14 (8%–48%)   | 16.1  | 6.8 × 7.5 |
| BrassBrawler | 0       | 5/8   | 5/7    | 4/6  | 3/6    | 17/27 (44%–78%) | 13.9  | 7.1 × 5.3 |
| CuratorKid   | 0       | 2/6   | 1/4    | 1/4  | 1/4    | 5/18 (12%–51%)  | 13.9  | 5.8 × 6.8 |
| DustJackal   | 0       | 3/6   | 2/5    | 2/4  | 1/4    | 8/19 (23%–64%)  | 14.5  | 5.4 × 6.5 |
| EclipseMain  | 0       | 3/5   | 2/4    | 2/4  | 0/4    | 7/17 (22%–64%)  | 17.3  | 6.3 × 7.2 |
| GloomKnight  | 0       | 3/6   | 2/4    | 3/4  | 2/4    | 10/18 (34%–75%) | 14.7  | 6.7 × 4.9 |
| IoniaOrBust  | 0       | 2/6   | 1/4    | 0/4  | 1/4    | 4/18 (9%–45%)   | 14.5  | 5.9 × 7.2 |
| MoonlitTilt  | 0       | 2/5   | 1/4    | 2/4  | 0/4    | 5/17 (13%–53%)  | 15.7  | 5.8 × 7.5 |
| Nyxtral      | 0       | 4/6   | 3/5    | 2/4  | 2/4    | 11/19 (36%–77%) | 14.1  | 6.6 × 6.0 |
| RuneRush99   | 0       | 7/8   | 3/7    | 4/6  | 5/6    | 19/27 (52%–84%) | 14.3  | 7.2 × 6.3 |
| SandCastle   | 0       | 4/8   | 3/7    | 4/6  | 2/5    | 13/26 (32%–68%) | 15.5  | 6.9 × 5.8 |
| SilverParry  | 0       | 2/4   | 1/4    | 2/4  | 2/4    | 7/16 (23%–67%)  | 15.6  | 6.4 × 7.1 |
| Sunspire     | 0       | 2/7   | 0/6    | 2/5  | 1/5    | 5/23 (10%–42%)  | 14.6  | 5.0 × 7.5 |
| TempoBlade   | 0       | 3/6   | 2/4    | 2/4  | 3/4    | 10/18 (34%–75%) | 15.9  | 6.8 × 5.8 |
| VoidMuncher  | 0       | 14/16 | 13/16  | 8/16 | 11/16  | 46/64 (60%–81%) | 14.6  | 7.2 × 5.3 |
| Zapz1n       | 0       | 0/5   | 0/5    | 0/5  | 0/5    | 0/20 (0%–16%)   | 15.5  | 5.0 × 8.0 |
| dancinblades | 0       | 2/6   | 1/4    | 3/4  | 0/4    | 6/18 (16%–56%)  | 15.5  | 6.3 × 6.7 |
| flickerfox   | 0       | 6/6   | 4/6    | 4/6  | 4/6    | 18/24 (55%–88%) | 14.2  | 7.4 × 5.8 |
| gildedpawn   | 0       | 3/6   | 0/4    | 0/4  | 3/4    | 6/18 (16%–56%)  | 15.6  | 6.2 × 6.4 |
| kuroz7       | 0       | 3/4   | 3/4    | 4/4  | 1/4    | 11/16 (44%–86%) | 15.3  | 7.5 × 6.6 |
| lunar_lynx   | 0       | 2/6   | 1/4    | 2/4  | 2/4    | 7/18 (20%–61%)  | 15.4  | 5.9 × 6.4 |
| riposte_gg   | 0       | 1/4   | 1/2    | 2/2  | 0/2    | 4/10 (17%–69%)  | 14.4  | 6.5 × 6.8 |
| stack4ever   | 0       | 5/8   | 5/6    | 2/6  | 5/6    | 17/26 (46%–81%) | 13.8  | 7.3 × 5.3 |

## Amostra com o planejador

Só kuroz7 e VoidMuncher, na ordem antiga: **3 a 4 dos 8 decks**, então estes números não representam a força do planejador contra o bot.

| Bot    | Personas | Decks do bot     | Partidas | Vitórias | Média por persona | IC95%   | Margem |
| ------ | -------- | ---------------- | -------- | -------- | ----------------- | ------- | ------ |
| Easy   | 2        | 4/8 (incompleto) | 14       | 13       | 92%               | 67%–98% | ±16 pp |
| Normal | 2        | 4/8 (incompleto) | 14       | 9        | 65%               | 39%–84% | ±23 pp |
| Hard   | 2        | 4/8 (incompleto) | 12       | 8        | 69%               | 39%–88% | ±24 pp |
| Master | 2        | 3/8 (incompleto) | 10       | 8        | 79%               | 48%–94% | ±23 pp |

| Persona     | Version | Easy | Normal | Hard | Master | All (95% CI)    | Turns | Score     |
| ----------- | ------- | ---- | ------ | ---- | ------ | --------------- | ----- | --------- |
| VoidMuncher | 0       | 8/8  | 5/8    | 5/8  | 5/6    | 23/30 (59%–88%) | 14.9  | 7.5 × 5.3 |
| kuroz7      | 0       | 5/6  | 4/6    | 3/4  | 3/4    | 15/20 (53%–89%) | 14.4  | 7.3 × 5.9 |

Não compare as duas seções linha a linha: as amostras são pequenas e cobrem partidas diferentes da bateria.

## Controle

VoidMuncher contra a cópia enfraquecida de propósito (habilidade 0 e pesos do Easy), 64 partidas pareadas na mesma seed, **com os 8 decks**: **46/64 contra 32/64, diferença de −22 pontos, IC95% de −35 a −8**. A régua enxerga a piora: o intervalo não inclui empate.

## Quantas partidas faltam para separar 5 pontos

Duas amostras independentes, 95% de confiança e 80% de poder: cerca de **1.545 partidas por versão** (heurística, taxa perto de 47%; o relatório JSON traz o número por bot, de 1.530 a 1.570). Hoje há 21 em média por persona, então faltam perto de 1.540 por persona.

- Uma persona, antes e depois: umas 3.100 partidas, cerca de 4 h em 2 processos no ritmo desta rodada.
- As 24 personas numa versão: umas 37.000 partidas, cerca de 44 h em 2 processos.

Na prática, com o PC dividido, a régua completa pede uma máquina ociosa. A comparação pareada (mesmas seeds, como no controle) pode precisar de menos, mas isso não foi estimado aqui.

## O que a medição mostrou sobre o jogador no ar

A heurística usa os pesos fixos do catálogo e a habilidade da persona. Os pesos que o aprendizado (#1318) grava numa versão nova **não mudam nenhuma jogada dela**; só a troca de deck muda. Enquanto `ONLINE_PERSONA_PLANNER` estiver desligado, a régua só vê evolução por deck.

## Banco

`persona_measurements` (migration `0019`) guarda as linhas com `--apply`, só das baterias completas. Nada foi gravado nesta rodada. Migration e gravação em produção só com o OK do Marco.

- Na mesma régua, use sempre o mesmo `--pairs`; um valor maior regrava a linha das versões que não mudaram e as tira do ponto antigo.
