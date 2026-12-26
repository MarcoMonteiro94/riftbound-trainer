# Decks de torneio do bot (#1231)

O catálogo versionado dos decks competitivos que o bot e o jogador podem usar em
`/play` e `/practice` fica em
[`src/lib/sim/cards/decks/tournament-decks.ts`](../src/lib/sim/cards/decks/tournament-decks.ts)
(`TOURNAMENT_DECKS`), separado de `STARTER_DECKS`. Os starters continuam sendo o
Default, a landing, o login, o online e o tutorial.

Cada entrada guarda `id`, `name`, `event`, `date` (primeiro dia, ISO), `endDate`
(opcional), `placement`, `players` e `sourceUrl`, além da lista (`legend`,
`champion`, `mainDeck`, `runes`, `battlefields`, `sideboard`). O sideboard (10
cartas nas nove listas, #1486) veio do `deck.txt` do Riftwatch e da lista do
Runes and Drift; o primeiro jogo continua jogando Duel só com o Main Deck de 40
(o Chosen Champion incluído, fora de `mainDeck`), 12 runas e 3 battlefields.

## Listas atuais

| Deck                          | Evento                               | Data          | Colocação | Jogadores | Fonte                                                                |
| ----------------------------- | ------------------------------------ | ------------- | --------: | --------: | -------------------------------------------------------------------- |
| Kennen – Heart of the Tempest | Las Vegas Regional Championship 2026 | 11–13/12/2026 |        1º |       373 | https://riftwatch.gg/decks/rc-las-vegas-2026-asc-a-turtle/           |
| Sett – The Boss               | Las Vegas Regional Championship 2026 | 11–13/12/2026 |        2º |       373 | https://riftwatch.gg/decks/rc-las-vegas-2026-argan/                  |
| Rek'sai – Void Burrower       | Las Vegas Regional Championship 2026 | 11–13/12/2026 |        3º |       373 | https://riftwatch.gg/decks/rc-las-vegas-2026-dss-ddragon999/         |
| Azir – Emperor of the Sands   | Las Vegas Regional Championship 2026 | 11–13/12/2026 |        4º |       373 | https://riftwatch.gg/decks/rc-las-vegas-2026-pieisgood15/            |
| Nasus – Curator of the Sands  | Las Vegas Regional Championship 2026 | 11–13/12/2026 |        6º |       373 | https://riftwatch.gg/decks/rc-las-vegas-2026-asc-weiseguy/           |
| Fiora – Grand Duelist         | Las Vegas Regional Championship 2026 | 11–13/12/2026 |        8º |       373 | https://riftwatch.gg/decks/rc-las-vegas-2026-asiptofu/               |
| Irelia – Blade Dancer         | Las Vegas Regional Championship 2026 | 11–13/12/2026 |        9º |       373 | https://riftwatch.gg/decks/rc-las-vegas-2026-lets-see-lol/           |
| Vex – Gloomist                | Las Vegas Regional Championship 2026 | 11–13/12/2026 |       31º |       373 | https://riftwatch.gg/decks/rc-las-vegas-2026-tcr-ch0b1/              |
| Diana – Scorn of the Moon     | Qingdao Regional Open 2026           | 05–06/12/2026 |        2º |     1.240 | https://runesandrift.com/qingdao-riftbound-regional-top-8-decklists/ |

As seis primeiras listas de Las Vegas (Kennen, Sett, Rek'sai, Azir, Nasus e
Irelia) já existiam como fixture da #781; agora vivem só no catálogo, e os testes
leem dele. O E2E de importação monta o texto com `formatDeckText(deck)` em vez
de guardar outra cópia das listas.

## Lote de referência (2026-12-21)

Rodado com seeds fixas (`--seed 1`): Easy/Normal com 2 jogos por starter e Hard/Master
com 1 jogo por starter (mais 8 partidas de torneio × torneio por nível). Todos os
níveis: 0 partidas travadas, 0 intents ilegais, 0 erros; nenhuma decisão perto do
teto de 5 s do worker.

| Nível             | Vitórias vs starters | p95 / máx por decisão | Budget de busca |
| ----------------- | -------------------: | --------------------: | --------------: |
| Easy (`facil`)    |                 7/32 |         2,6 / 46,7 ms |               — |
| Normal            |                12/32 |        5,9 / 130,5 ms |               — |
| Hard (`dificil`)  |                 4/16 |    496,6 / 1.845,6 ms |          800 ms |
| Master (`mestre`) |                 5/16 |    989,8 / 1.979,8 ms |        1.500 ms |

Cartas do Main Deck que nenhum bot jogou no lote (todas de 1 cópia): Blood Rush,
Not So Fast, Portable Portal, Repulse, Soulgorger e Time Warp. Não é falha de
script: são cartas situacionais ou não compradas nessas seeds (Portable Portal,
por exemplo, é jogado quando está na mão inicial). Repita o lote depois de mudar
listas ou heurística e compare.

## Medição da IA (#1254): ablação em mudanças isoladas

Baseline: `main` em `8e3df480`. A comparação pareada usa as mesmas seeds e
assentos nos dois lados (`tools/tournament-arena.ts --outcomes --matchups=starters`);
`b` é perdeu→ganhou e `c` é ganhou→perdeu, com McNemar exato e IC95% aproximado
do ganho pareado. Seeds de ajuste: `--seed 100000 --games 13` (208 partidas por
nível). Seeds de confirmação: `--seed 500000`.

### Erros de pilotagem em 20 logs de derrota da main

12 derrotas em Normal (`--seed 50001`) e 8 em Hard (`--seed 50001`; 27 e 14
partidas rodadas até juntar as derrotas), com decks de torneio contra Annie/Garen:

| Erro                                                                        | Ocorrências |  Logs |
| --------------------------------------------------------------------------- | ----------: | ----: |
| Devolveu à própria mão (Rebuke/Gust no próprio unit, sem alvo inimigo útil) |    6 turnos |  6/20 |
| Terminou turno com ação legal disponível (jogar/ativar/esconder)            |   22 turnos | 12/20 |
| — habilidade auto-custo da lenda não ativada (Kennen: disempower/exhaust)   |   13 turnos |  9/20 |
| — cartas [Hidden] como gear (Edge of Night) não escondidas                  |    4 turnos |  3/20 |
| — outro `playCard` legal recusado no fim do turno                           |    8 turnos |     — |
| Buff em unit inimigo (Call to Glory em Crackshot Corsair, sem unit próprio) |     1 turno |  1/20 |
| Rampage em troca perdedora (unit próprio morre e o campo cai)               |   2 jogadas |  2/20 |

No lote diagnóstico completo (27 Normal + 14 Hard), 15 units de custo 2–3
entraram no mulligan (ruído de 4–8 contra margem 1). O PR #1279 foi lido apenas
como fonte de ideias.

### Mudanças isoladas nas seeds de ajuste (Normal, 208 pares)

| Mudança                                                                              | main | candidato |           ganho (IC95%) |   b/c | p McNemar |
| ------------------------------------------------------------------------------------ | ---: | --------: | ----------------------: | ----: | --------: |
| #1 Não deixar ruído escolher jogada inválida/negativa (`null` em vez de −1)          |   72 |        69 | −1,44 pp (−5,76; +2,87) |  9/12 |     0,664 |
| #2 Só valorizar alvo útil (devolver à mão/buff/keyword/dano exigem inimigo/próprio)  |   72 |        69 | −1,44 pp (−3,93; +1,04) |   2/5 |     0,453 |
| #3 Contestar campo inimigo sem a penalidade −hold (troca/chipe com +0,25+0,15·kills) |   72 |        78 | +2,88 pp (−2,43; +8,20) | 19/13 |     0,377 |
| #4 Permitir custo auto `disempowerSelf`/`banishSelf` em habilidade ativada           |   72 |        72 |    0,00 pp (0,00; 0,00) |   0/0 |     1,000 |

#1, #2 e #4 foram descartadas. #3 foi a única com estimativa positiva e foi
para confirmação.

### Confirmação (seeds 500000, #3 contra a main)

| Nível             | Pares |       main |         #3 |            ganho (IC95%) |   b/c | p McNemar | p95 decisão (main → #3) |
| ----------------- | ----: | ---------: | ---------: | -----------------------: | ----: | --------: | ----------------------- |
| Easy (`facil`)    |   208 | 69 (33,2%) | 74 (35,6%) |  +2,40 pp (−3,91; +8,72) | 25/20 |     0,552 | 3,45 → 2,17 ms          |
| Normal            |   208 | 81 (38,9%) | 85 (40,9%) |  +1,92 pp (−3,40; +7,25) | 18/14 |     0,597 | 5,72 → 2,42 ms          |
| Hard (`dificil`)  |   128 | 55 (43,0%) | 54 (42,2%) |  −0,78 pp (−6,30; +4,74) |   6/7 |     1,000 | 295,6 → 266,6 ms        |
| Master (`mestre`) |    32 | 12 (37,5%) | 14 (43,8%) | +6,25 pp (−2,14; +14,64) |   2/0 |     0,500 | 804,5 → 764,3 ms        |

Hard usou `--games 8` (~29 min por lado) e Master `--games 2` (~16,5 min por
lado), os maiores lotes que couberam nas 4 h totais após a contenção da máquina
(o limite por nível era 60 min); 0 travadas, 0 intents ilegais, 0 erros em todos
os lotes. Starter × starter (Annie × Garen, 8 partidas por nível e versão):
32/32 terminaram nas duas versões, 0 ilegais/erros; p95 principal → #3: Easy
2,27 → 2,27 ms, Normal 1,95 → 1,84 ms, Hard 256,9 → 217,9 ms, Master 926,1 →
879,0 ms. Normal não tem IC95% acima de zero na confirmação, então **nenhum PR
foi aberto** (#1254 segue aberta); o ganho observado é compatível com ruído.

## Como atualizar as listas

1. **Pegue uma lista publicada de um evento recente** (Riftwatch, `deck.txt`, ou
   Runes and Drift) e nunca complete de memória. Anote evento, data, colocação,
   número de jogadores e a URL da fonte. Se a lista não estiver acessível, use
   outra lista publicada de evento grande de dezembro/2026 e registre a fonte.
2. **Converta para nomes canônicos do catálogo.** O jeito mais seguro é colar o
   texto no Import (`/decks/import`) ou chamar `previewDeckImport` num script:
   ele resolve aliases (`Rek'Sai, Void Burrower` → `Rek'sai - Void Burrower`),
   avisa linhas desconhecidas e mostra `counts` 40/12/3. No catálogo, o Champion
   fica em `champion` (não em `mainDeck`) e o `Sideboard` vai para `sideboard`.
3. **Edite `TOURNAMENT_DECKS`** com a entrada nova (ou substitua a lista do
   deck). Mantenha `id` estável em kebab-case quando só a lista mudar; um deck
   novo ganha um `id` novo.
4. **Rode os testes do catálogo:**
   ```bash
   pnpm exec vitest run tests/unit/cards/tournament-decks.test.ts
   ```
   Eles exigem 9 decks (atualize a contagem se adicionar/remover), ids e lendas
   únicos, metadados preenchidos, `validateDeck` sem problemas, 40/12/3,
   `unsupportedCards` vazio e `createGame` chegando ao mulligan.
5. **Se a lista for usada por E2E de carta real** (`tests/e2e/real-play/`),
   adicione/ajuste o mapa `META_TEMPLATE_IDS` em
   `tests/e2e/real-play/decks.ts`. Toda carta de deck de real-play precisa de
   arte local em `scripts/play/art/` (`pnpm exec vitest run
tests/unit/play/art-fixtures.test.ts` aponta o que falta; com
   `RECORD_ART=1` o driver baixa o que falta ao rodar o E2E).
6. **Rode o lote bot × bot** (no WSL, no máximo 2 processos em paralelo):
   ```bash
   pnpm ai:tournament -- --levels=facil,normal --games=2
   pnpm ai:tournament -- --levels=dificil,mestre --games=1
   ```
   (`--json` devolve o relatório estruturado.) O lote mede o tempo por decisão
   com o mesmo teto dos níveis de busca, confere que todo intent escolhido é
   legal, conta vitórias contra Annie/Garen e lista cartas que nenhum bot jogou.
   Ajustes pequenos de heurística entram no PR; o que for maior vira issue
   separada.
7. **Valide a UI e o pacote offline** quando o deck entra em `/play`:
   ```bash
   pnpm exec vitest run tests/unit/app/tournament-play-hub-1231.test.tsx \
     tests/unit/app/tournament-decks-1231.test.tsx \
     tests/unit/app/offline-pack-route.test.ts
   ```
   E, antes do PR: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test
&& pnpm build` (o E2E `tests/e2e/play-tournament-deck-1231.spec.ts` cobre
   desktop e celular).
