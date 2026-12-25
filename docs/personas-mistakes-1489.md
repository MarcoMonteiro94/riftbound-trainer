# Erro plausível e Equip do Azir (#1489)

A issue nasceu de uma partida Ranked contra uma persona de Azir: recusa de um Equipment
grátis pelo Weaponmaster, Defy na própria Discipline, três Equips pagos reciclando runas
numa Sand Soldier parada na Base e o Arise! esquecido na mão.

## O que mudou (`src/lib/sim/ai/heuristic.ts`)

- **Ruído:** só sorteia entre jogadas plausíveis (`plausibleMistake`, `PLAUSIBLE_SHARE`
  0,4). `MAX_PERSONA_NOISE` (20) não mudou.
- **Anular o que é próprio:** o counter passa a olhar o alvo que o filtro deixa, não o topo
  da Chain, e sem alvo inimigo vale −10, o bastante para o +Might do Riposte não pagar a
  jogada.
- **Equip pago:** não é jogado se a runa reciclada tira do próximo turno uma carta da mão, ou
  se só há unidade exausta na Base que já carrega um Equipment.
- **Onde equipar:** entre as unidades da Base, a pronta vem antes da exausta.
- **Arise!:** vale pelas Sand Soldiers que cria; sem Equipment na mesa, fica na mão.

## Como foi medido

Persona (heurística, com os pesos e a habilidade dela) contra o bot padrão da main sem
ruído, nos 8 decks de torneio, assentos alternados, mesma seed para cada variante
(comparação pareada, IC95%). 200 partidas por deck e variante, 6.400 no total. As seeds
saem de `1489-final2:<deck>:<i>`; o ajuste usou `1489-tune`, e a primeira rodada
(`1489-final`) achou as duas anulações do Riposte que foram corrigidas antes desta.

"Antes" é a heurística da main em 701bdafb (os commits que a main ganhou depois não tocam
em `src/lib/sim/ai`).

### Erros absurdos

| Variante          | Recusas no Weaponmaster | Anulações da própria carta |
| ----------------- | ----------------------: | -------------------------: |
| antes, com ruído  |               156 / 985 |                   75 / 132 |
| antes, sem ruído  |                 0 / 891 |                    6 / 116 |
| depois, com ruído |                 0 / 847 |                    0 / 162 |
| depois, sem ruído |                 0 / 839 |                    0 / 160 |

### Força por habilidade (pontos de vitória)

| Grupo           |    n | depois − antes (com ruído) | depois: ruído − sem ruído | antes: ruído − sem ruído |
| --------------- | ---: | -------------------------: | ------------------------: | -----------------------: |
| todas           | 1600 |            +4,6 [2,0; 7,1] |         −2,8 [−5,4; −0,2] |        −6,9 [−9,7; −4,1] |
| habilidade 39   |   66 |          +16,7 [1,7; 31,7] |       −13,6 [−26,3; −1,0] |      −22,7 [−37,3; −8,2] |
| habilidade < 45 |  264 |          +10,6 [4,0; 17,2] |        −7,2 [−14,0; −0,4] |      −15,9 [−23,2; −8,6] |
| habilidade ≥ 80 |  340 |           +7,1 [2,0; 12,2] |          −1,8 [−7,7; 4,2] |       −8,2 [−14,0; −2,5] |

As personas fortes ficam a menos de 3 pontos da heurística sem ruído; a mais fraca
continua perdendo de forma clara.

Fração das decisões em que a persona faz outra coisa que a heurística sem ruído faria (16
partidas por persona): de 13–24% antes para 8–17% depois. A diferença entre habilidades
está mais no tamanho do erro do que na frequência.

### Por deck (% de vitória)

| Deck    | Com ruído: antes → depois |         Diferença | Sem ruído: antes → depois |        Diferença |
| ------- | ------------------------: | ----------------: | ------------------------: | ---------------: |
| Azir    |               41,5 → 50,5 |  +9,0 [1,4; 16,6] |               52,5 → 55,5 | +3,0 [−2,4; 8,4] |
| Diana   |               29,0 → 31,0 |  +2,0 [−5,5; 9,5] |               32,5 → 33,0 | +0,5 [−0,5; 1,5] |
| Fiora   |               53,0 → 61,5 |  +8,5 [1,6; 15,4] |               59,0 → 60,5 | +1,5 [−1,1; 4,1] |
| Irelia  |               30,5 → 40,5 | +10,0 [2,3; 17,7] |               47,5 → 47,0 | −0,5 [−2,2; 1,2] |
| Kennen  |               57,5 → 56,5 |  −1,0 [−8,1; 6,1] |               59,5 → 59,5 |              0,0 |
| Nasus   |               34,0 → 38,5 | +4,5 [−1,6; 10,6] |               40,5 → 40,0 | −0,5 [−1,5; 0,5] |
| Rek'Sai |               44,5 → 54,0 |  +9,5 [2,3; 16,7] |               52,0 → 52,0 |              0,0 |
| Sett    |               53,0 → 47,0 | −6,0 [−12,9; 0,9] |               54,5 → 54,5 |              0,0 |

Dois números ficaram inconclusivos com 200 e foram ampliados para 800 na mesma faixa:

- Sett com ruído: 57,9 → 56,0, −1,9 [−5,2; 1,4]. Sem perda significativa.
- Azir sem ruído: 53,2 → 54,5, +1,2 [−1,0; 3,5]. Somando as 200 da primeira rodada, +2,2
  [0,1; 4,3] em 1.000.

O ganho do Azir que se vê em jogo vem principalmente do ruído; o conserto de Equip e Arise!
sozinho vale pouco (cerca de 2 pontos).

## Níveis do Play vs Bot

`pnpm ai:arena --deck-pool=catalog --seed=1 --alternate`, o nível de cima em `--p1`, na
main e nesta mudança, mesmas seeds (vitórias do nível de cima, IC95% de Wilson):

| Par           | Partidas |              main |             #1489 |
| ------------- | -------: | ----------------: | ----------------: |
| Normal × Easy |     1000 | 62,3% [59,3–65,3] | 53,5% [50,4–56,6] |
| Hard × Normal |      200 | 48,5% [41,7–55,4] | 50,5% [43,6–57,4] |
| Master × Hard |      200 | 53,5% [46,6–60,3] | 55,0% [48,1–61,7] |

- A ordem Easy < Normal continua, mas a distância caiu: o Easy, com ruído 20, ganhava
  mais erros absurdos para tirar do que o Normal.
- Hard × Normal e Master × Hard já estavam perto de 50% na main; não pioraram.
- A meta de 60% de [`docs/ai-levels.md`](./ai-levels.md) não é atingida em nenhum par
  aqui (só Normal × Easy a atingia na main). O Hard é tratado na #1500.
- Testado e deixado de fora: corte de erro 0 só no Easy (erra entre todas as jogadas que
  rendem) dá Normal × Easy 57,6% [54,5–60,6] em 1000 partidas.

## Custo por decisão

Main e #1489 decidindo as mesmas 17.631 posições, em ordem alternada, no mesmo processo:
237 µs → 247 µs por decisão (+4%).

## O que muda fora das personas

- `facil` e `normal` usam ruído, então passam a errar só entre jogadas plausíveis.
- `mestre` (sem ruído) e a busca de `dificil` mudam só onde a heurística mudou: Equip,
  Arise! e counter.
- `BOTS_IMPROVED_AT` não foi alterado.
