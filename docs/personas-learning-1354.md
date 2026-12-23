# Aprendizado e estilo das personas (#1354)

Medições de 22 e 23/12/2026, no PC compartilhado com outros workers (load entre
11 e 15), com `nice -n 10`, no máximo 2 processos e sem `NODE_ENV=production`
(#1359). Os tempos variam com a carga; os resultados são determinísticos por
seed.

## Estilo: o rusher ataca antes do saver

`kuroz7` com os pesos da versão 0 de `rusher` e de `saver` (mesmo id, mesma
heurística, mesmo deck Kennen, sem erro), turno do primeiro ataque até o turno 10. Ataque é o primeiro Standard Move para um campo que a persona não controla.
Teste de sinal: só contam as seeds em que os turnos diferem.

| Oponente     | Seeds | Rusher antes | Saver antes | Empate | IC95% de "rusher antes" |
| ------------ | ----: | -----------: | ----------: | -----: | ----------------------- |
| BrassBrawler |   400 |           13 |           1 |    386 | 68,5%–98,7%             |
| SandCastle   |   400 |           24 |           3 |    373 | 71,9%–96,1%             |
| Os dois      |   800 |           37 |           4 |    759 | 77,5%–96,1%             |

```sh
nice -n 10 pnpm personas:learn -- --style-check=400
```

**O efeito é claro na direção e raro na frequência:** só 5% das seeds diferem.
Neste deck o turno do primeiro ataque é quase sempre fixado por quando a primeira
unidade pode entrar, e os dois estilos atacam assim que podem.

O tamanho da amostra foi fixado em 400 por oponente depois de uma primeira
olhada em cerca de 150 seeds de BrassBrawler (4 a 1), que não era conclusiva.

O que o termo `pressure` faz: paga, por Might, a unidade posta em jogo no turno e
a movida para um campo não controlado. Só com o movimento, a seed 8 continuava
com o rusher atacando depois, porque ele tinha baixado um Gear no lugar da
unidade. Um mulligan guiado pelo mesmo peso foi testado em 24 seeds por
oponente, não mostrou ganho e não entrou.

## Controles da regra de aceite

Em `tests/unit/online/personas-learning-1354.test.ts`:

- **Positivo:** no motor real, uma versão que desiste da vez em 90% das chances é
  vencida e a troca é aceita, no ajuste e na confirmação.
- **Nulo:** 200 rodadas simuladas com cada partida decidida por cara ou coroa
  ficam abaixo de 5% de aceitação; uma variação que não muda escolha nenhuma é
  descartada sem jogar.

## Rodada real

**Nenhuma variação foi aceita.** Foram testadas 18: 17 descartadas sem jogar e 1
interrompida pelo limite de tempo. Não há ganho confirmado em seeds novas, e a
regra não foi afrouxada.

```sh
for p in kuroz7 VoidMuncher TempoBlade; do
  nice -n 10 pnpm personas:learn -- --personas=$p --rounds=8 --seed=1354 \
    --state=<dir> --max-minutes=12 --out=<dir>/report-$p.json
done
```

| Persona (estilo)     | Variações | Descartadas | Escolhas mudadas (de 80) | Jogadas          |
| -------------------- | --------: | ----------: | ------------------------ | ---------------- |
| kuroz7 (rusher)      |         2 |           1 | 0 e 9                    | 14, interrompida |
| VoidMuncher (holder) |         8 |           8 | 0 a 2                    | nenhuma          |
| TempoBlade (saver)   |         8 |           8 | 0 ou 1                   | nenhuma          |

A única que passou do descarte foi `pressure` 1 → 0,5 com `response` 0,75 → 0,5
(9 de 80). Nos 7 pares jogados, 2 diferiram, e a variação perdeu os dois.

**Quantas partidas faltariam.** Para essa variação, mantida a taxa de 2 pares
diferentes em 7, chegar ao mínimo de 30 pede uns 105 pares, ou 210 partidas no
ajuste e 210 na confirmação (420, das quais 14 jogadas), e isso só a aceitaria se
ela passasse a vencer a maioria deles, o contrário do observado; por isso o
relatório JSON traz `gamesMissing: null`. São poucos pares para prever a taxa.
Para `holder` e `saver` não há número: nenhuma variação mudou 5% das escolhas.

**Leitura.** Mesmo com meia faixa de passo, os pesos de `holder` e `saver` quase
não mudam decisões: o planejador só troca a primeira jogada da heurística quando
ganha por mais de 1 ponto de nota (`switchMargin`) e só avalia os melhores
candidatos dela. Mexer nisso ficou fora desta issue.

Uma rodada anterior, com o mesmo comando, foi descartada: as posições gravadas
incluíam momentos em que só dava para passar ou ativar runa (29 de 40 numa
amostra), que nenhum peso muda, e as 24 variações foram descartadas. Agora cada
posição tem pelo menos duas jogadas reais.
