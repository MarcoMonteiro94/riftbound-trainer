# Starter decks da F4

Os dois decks com que a F4 valida o motor de ponta a ponta: **Annie** (Fury/Chaos) e **Garen**
(Body/Order), de Origins: Proving Grounds (set `OGS`). O código fica em
`src/lib/sim/cards/decks/starters.ts` (`STARTER_DECKS`, `starterConfig(seed)`,
`starterDefinitionMap()`), e o teste em `tests/unit/cards/starter-decks.test.ts` confere este
arquivo contra as listas.

## Fonte e diferenças da lista impressa

As listas vêm do encarte de regras do Proving Grounds (UVS, `OGS-ProvingGrounds-HowtoPlay-EN.pdf`,
pp. 20–21). O encarte usa um formato com 1 battlefield por jogador e um deck de 40 cartas que
inclui o Chosen Champion. O engine guarda o champion fora do `mainDeck` e o Duel pede 3
battlefields por jogador (487.4), então cada lista muda em exatamente três pontos:

1. Uma cópia do champion recomendado pelo encarte vira o Chosen Champion (Annie - Fiery; Garen -
   Commander).
2. Para o main deck voltar a 40, entra mais uma cópia de uma carta que já está na lista com 2 cópias
   e cuja mecânica já está na matriz: Annie, Pouty Poro 2 → 3; Garen, Petty Officer 2 → 3.
3. Dois battlefields de Origins (`OGN`) se juntam ao impresso, escolhidos pelo tema do deck e por
   usar mecânicas que a F3 já cobre.

## Listas

### Annie – Dark Child (Fury/Chaos)

- Legend: Annie - Dark Child
- Chosen Champion: Annie - Fiery
- Battlefields: Void Gate (impresso), Windswept Hillock, Grove of the God-Willow
- Runas (12): 6 Fury Rune, 6 Chaos Rune

| Qtd | Carta              | Custo |
| --: | ------------------ | ----: |
|   1 | Annie - Fiery      |     5 |
|   2 | Annie - Stubborn   |     4 |
|   3 | Pouty Poro         |     2 |
|   3 | Mystic Poro        |     2 |
|   3 | Traveling Merchant |     2 |
|   3 | Sneaky Deckhand    |     3 |
|   3 | Maddened Marauder  |     5 |
|   3 | Sai Scout          |     6 |
|   2 | Tibbers            |     8 |
|   3 | Gust               |     1 |
|   3 | Incinerate         |     2 |
|   2 | Flash              |     2 |
|   3 | Morbid Return      |     2 |
|   3 | Disintegrate       |     4 |
|   3 | Firestorm          |     6 |

Total: 40.

### Garen – Might of Demacia (Body/Order)

- Legend: Garen - Might of Demacia
- Chosen Champion: Garen - Commander
- Battlefields: Trifarian War Camp (impresso), Altar to Unity, Navori Fighting Pit
- Runas (12): 6 Body Rune, 6 Order Rune

| Qtd | Carta                | Custo |
| --: | -------------------- | ----: |
|   2 | Garen - Rugged       |     6 |
|   1 | Garen - Commander    |     6 |
|   3 | Daring Poro          |     2 |
|   3 | Crackshot Corsair    |     3 |
|   3 | First Mate           |     3 |
|   3 | Faithful Manufactor  |     3 |
|   3 | Noxian Drummer       |     3 |
|   3 | Vanguard Sergeant    |     4 |
|   2 | Dune Drake           |     5 |
|   3 | Petty Officer        |     5 |
|   3 | Vanguard Attendant   |     6 |
|   3 | Confront             |     2 |
|   3 | Back to Back         |     3 |
|   2 | Decisive Strike      |     5 |
|   3 | Recruit the Vanguard |     6 |

Total: 40.

## Matriz carta × mecânica × issue

Uma linha por carta distinta dos dois decks (legends, champion, main deck, runas e battlefields),
mais o token que elas criam.

- **Issues F3**: todas as issues da F3 (#40–#71, mais as abertas por esta matriz) de que o script
  da carta depende diretamente, já mescladas ou não. Toda carta com script depende ainda do harness
  de cenários (#70), que não se repete por linha.
- **Na main**: #40, #41, #42, #43, #44, #45, #46, #47, #48, #50 (posição de `main` em bd53719).
- **Grupo F4**: a issue de script em que a carta cai: #100 unidades sem texto e keywords de
  combate e entrada, #101 spells de dano, kill, buff e zona, #102 habilidades disparadas,
  #103 passivas, #104 tokens, replacement e restantes, #105 battlefields.
- **Main atual**: ✅ quando todas as issues F3 da linha estão em "Na main" (a carta joga hoje ou só
  falta o script dela), ⏳ quando ainda falta alguma. O teste confere essa coluna contra "Na main".
- Mecânicas: `kw` keyword, `trig` habilidade disparada, `pas` passiva, `rep` replacement,
  `alvo` escolha de alvo, `tok` token, `zona` step de zona (draw, discard, return, look/recycle),
  `rec` step de status ou recurso (ready, buff, Might no turno, channel), `dsl` resolução de spell.

| Carta                    | Deck  | Tipo        | Texto                                                                                             | Mecânicas                                                       | Issues F3                | Grupo F4 | Main atual |
| ------------------------ | ----- | ----------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------ | -------- | ---------- |
| Annie - Dark Child       | Annie | legend      | At the end of your turn, ready 2 runes.                                                           | trig (fim do turno), rec (ready runas)                          | #56, #50                 | #102     | ⏳         |
| Annie - Fiery            | Annie | unit, champ | Your spells and abilities deal 1 Bonus Damage.                                                    | pas (Bonus Damage sobre deal)                                   | #46, #68                 | #103     | ⏳         |
| Annie - Stubborn         | Annie | unit, champ | When you play me, return a spell from your trash to your hand.                                    | trig (play me), alvo (escolha no trash), zona (return to hand)  | #56, #52, #49            | #102     | ⏳         |
| Pouty Poro               | Annie | unit        | [Deflect]                                                                                         | kw (Deflect: custo extra para escolher), alvo                   | #53, #52                 | #104     | ⏳         |
| Mystic Poro              | Annie | unit        | [Vision]                                                                                          | kw disparada (Vision: look + recycle)                           | #60, #49                 | #102     | ⏳         |
| Traveling Merchant       | Annie | unit        | When I move, discard 1, then draw 1.                                                              | trig (move), zona (discard, draw)                               | #56, #49                 | #102     | ⏳         |
| Sneaky Deckhand          | Annie | unit        | You may play me to an open battlefield.                                                           | permissão de location (jogar em battlefield)                    | #64                      | #104     | ⏳         |
| Maddened Marauder        | Annie | unit        | [Tank]. When you play me, move a unit from a battlefield to its base.                             | kw (Tank), trig (play me), alvo, move                           | #68, #56, #52            | #102     | ⏳         |
| Sai Scout                | Annie | unit        | [Vision]. You may play me to an open battlefield.                                                 | kw disparada (Vision), permissão de location                    | #60, #49, #64            | #104     | ⏳         |
| Tibbers                  | Annie | unit, sig   | When you play me, deal 3 to all units at battlefields.                                            | trig (play me), deal em área                                    | #56, #68                 | #102     | ⏳         |
| Gust                     | Annie | spell       | [Reaction]. Return a unit at a battlefield with 3 Might or less to its owner's hand.              | dsl, alvo (filtro de Might e location), zona (return to hand)   | #48, #52, #49            | #101     | ⏳         |
| Incinerate               | Annie | spell       | [Action]. Deal 2 to a unit at a battlefield.                                                      | dsl, alvo, deal                                                 | #48, #52, #68            | #101     | ⏳         |
| Flash                    | Annie | spell       | [Reaction]. Move up to 2 friendly units to base.                                                  | dsl, alvo (up to), move                                         | #48, #52, #68            | #101     | ⏳         |
| Morbid Return            | Annie | spell       | [Action]. Return a unit from your trash to your hand.                                             | dsl, alvo (no trash), zona (return to hand)                     | #48, #52, #49            | #101     | ⏳         |
| Disintegrate             | Annie | spell       | [Action]. Deal 3 to a unit at a battlefield. If this kills it, draw 1.                            | dsl, alvo, deal, condição sobre o resultado (#148), zona (draw) | #48, #52, #68, #49, #148 | #101     | ⏳         |
| Firestorm                | Annie | spell       | Deal 3 to all enemy units at a battlefield.                                                       | dsl, alvo (battlefield), deal em área                           | #48, #52, #68            | #101     | ⏳         |
| Fury Rune                | Annie | rune        | (sem texto: habilidades de runa embutidas da F2)                                                  | sem texto                                                       | sem texto                | —        | ✅         |
| Chaos Rune               | Annie | rune        | (sem texto: habilidades de runa embutidas da F2)                                                  | sem texto                                                       | sem texto                | —        | ✅         |
| Void Gate                | Annie | battlefield | Spells and abilities affecting units here each deal 1 Bonus Damage.                               | pas (Bonus Damage sobre deal, por location)                     | #46, #68                 | #105     | ⏳         |
| Windswept Hillock        | Annie | battlefield | Units here have [Ganking].                                                                        | pas (concede keyword), kw (Ganking no movimento)                | #46, #68                 | #105     | ⏳         |
| Grove of the God-Willow  | Annie | battlefield | When you hold here, draw 1.                                                                       | trig (hold), zona (draw)                                        | #56, #49                 | #105     | ⏳         |
| Garen - Might of Demacia | Garen | legend      | When you conquer, if you have 4+ units at that battlefield, draw 2.                               | trig (conquer) com condição de contagem, zona (draw)            | #56, #49                 | #102     | ⏳         |
| Garen - Rugged           | Garen | unit, champ | [Assault 2], [Shield 2]                                                                           | kw de combate (Assault, Shield)                                 | #68                      | #100     | ⏳         |
| Garen - Commander        | Garen | unit, champ | Other friendly units have +1 Might here.                                                          | pas (Might por location)                                        | #46                      | #103     | ✅         |
| Daring Poro              | Garen | unit        | [Assault]                                                                                         | kw de combate (Assault)                                         | #68                      | #100     | ⏳         |
| Crackshot Corsair        | Garen | unit        | When I attack, deal 1 to an enemy unit here.                                                      | trig (attack), alvo, deal                                       | #56, #52, #68            | #102     | ⏳         |
| First Mate               | Garen | unit        | When you play me, ready another unit.                                                             | trig (play me), alvo, rec (ready)                               | #56, #52, #50            | #102     | ⏳         |
| Faithful Manufactor      | Garen | unit        | When you play me, play a 1 Might Recruit unit token here.                                         | trig (play me), tok                                             | #56, #51                 | #104     | ⏳         |
| Noxian Drummer           | Garen | unit        | When I move to a battlefield, play a 1 Might Recruit unit token here.                             | trig (move), tok                                                | #56, #51                 | #104     | ⏳         |
| Vanguard Sergeant        | Garen | unit        | (sem texto)                                                                                       | sem texto                                                       | sem texto                | #100     | ✅         |
| Dune Drake               | Garen | unit        | When I attack, give me +2 Might this turn if there is a ready enemy unit here.                    | trig (attack) com condição, rec (Might no turno)                | #56, #50                 | #102     | ⏳         |
| Petty Officer            | Garen | unit        | [Assault]                                                                                         | kw de combate (Assault)                                         | #68                      | #100     | ⏳         |
| Vanguard Attendant       | Garen | unit        | I enter ready.                                                                                    | rep (entra pronta)                                              | #59                      | #100     | ⏳         |
| Confront                 | Garen | spell       | [Action]. Units you play this turn enter ready. Draw 1.                                           | dsl, rep com duração (entram prontas no turno), zona (draw)     | #48, #59, #58, #49       | #104     | ⏳         |
| Back to Back             | Garen | spell       | [Reaction]. Give two friendly units each +2 Might this turn.                                      | dsl, alvo (2 unidades), rec (Might no turno)                    | #48, #52, #50            | #101     | ⏳         |
| Decisive Strike          | Garen | spell, sig  | [Action]. Give friendly units +2 Might this turn.                                                 | dsl, rec (Might no turno, em massa)                             | #48, #50                 | #101     | ✅         |
| Recruit the Vanguard     | Garen | spell       | [Action]. Play four 1 Might Recruit unit tokens.                                                  | dsl, tok (base ou battlefield controlado)                       | #48, #51                 | #104     | ⏳         |
| Body Rune                | Garen | rune        | (sem texto: habilidades de runa embutidas da F2)                                                  | sem texto                                                       | sem texto                | —        | ✅         |
| Order Rune               | Garen | rune        | (sem texto: habilidades de runa embutidas da F2)                                                  | sem texto                                                       | sem texto                | —        | ✅         |
| Trifarian War Camp       | Garen | battlefield | Units here have +1 Might.                                                                         | pas (Might por location)                                        | #46                      | #105     | ✅         |
| Altar to Unity           | Garen | battlefield | When you hold here, play a 1 Might Recruit unit token in your base.                               | trig (hold), tok                                                | #56, #51                 | #105     | ⏳         |
| Navori Fighting Pit      | Garen | battlefield | When you hold here, buff a unit here.                                                             | trig (hold), alvo, rec (buff)                                   | #56, #52, #50            | #105     | ⏳         |
| Recruit (token)          | Garen | unit, token | (sem texto: 1 Might, criado por Faithful Manufactor, Noxian Drummer, Recruit the Vanguard, Altar) | tok (definição)                                                 | #51                      | #104     | ⏳         |

Uma carta pedia mecânica sem issue na F3: o "If this kills it, draw 1" de Disintegrate, que lê se o
dano do próprio efeito foi letal. Ela fica na lista (é da lista oficial) e a mecânica ganhou a #148. Vanguard Sergeant não tem script; o lote #100 só confirma que ela joga.

### Dependências das issues de script

O "Depende de" de cada issue da F4 é a união da coluna "Issues F3" das cartas do grupo, mais o harness (#70); o #99 entra em todas:

| Grupo F4 | Depende de (F3)                                       |
| -------- | ----------------------------------------------------- |
| #100     | #59, #68, #70                                         |
| #101     | #48, #49, #50, #52, #68, #70, #148                    |
| #102     | #49, #50, #52, #56, #60, #68, #70                     |
| #103     | #46, #68, #70                                         |
| #104     | #48, #49, #51, #52, #53, #56, #58, #59, #60, #64, #70 |
| #105     | #46, #49, #50, #51, #52, #56, #68, #70                |
