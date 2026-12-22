# Decks de torneio do bot (#1231)

O catálogo versionado dos decks competitivos que o bot e o jogador podem usar em
`/play` e `/practice` fica em
[`src/lib/sim/cards/decks/tournament-decks.ts`](../src/lib/sim/cards/decks/tournament-decks.ts)
(`TOURNAMENT_DECKS`), separado de `STARTER_DECKS`. Os starters continuam sendo o
Default, a landing, o login, o online e o tutorial.

Cada entrada guarda `id`, `name`, `event`, `date` (primeiro dia, ISO), `endDate`
(opcional), `placement`, `players` e `sourceUrl`, além da lista (`legend`,
`champion`, `mainDeck`, `runes`, `battlefields`). O sideboard não entra: o
simulador joga Duel com 40 do Main Deck (o Chosen Champion incluído, fora de
`mainDeck`), 12 runas e 3 battlefields.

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

## Medição da IA (#1254)

Seeds novas (`--seed 50001` e `--seed 90001`), 2 jogos por starter: cada nível
tem 32 partidas de deck de torneio × starter por seed (64 por versão somando as
duas seeds), mais 8 de torneio × torneio por seed. `main` é `origin/main` antes
do PR; `branch` é a heurística/MCTS da #1254. Todos os níveis: 0 partidas
travadas, 0 intents ilegais, 0 erros e 0 decisões acima do teto de 5 s.

| Nível             | main vs starters | branch vs starters |   branch p95 / máx | Budget de busca |
| ----------------- | ---------------: | -----------------: | -----------------: | --------------: |
| Easy (`facil`)    |    18/64 (28,1%) |      25/64 (39,1%) |     7,8 / 100,7 ms |               — |
| Normal            |    22/64 (34,4%) |      23/64 (35,9%) |      7,7 / 53,2 ms |               — |
| Hard (`dificil`)  |    26/64 (40,6%) |      23/64 (35,9%) |   399,1 / 1.861 ms |          800 ms |
| Master (`mestre`) |    21/64 (32,8%) |      20/64 (31,3%) | 1.018,1 / 3.601 ms |        1.500 ms |

Easy sobe 7 partidas em 64 e Normal fica estável; Hard e Master seguem abaixo da
metade e sem ganho sobre a main nas seeds novas (Hard −3, Master −1, dentro do
ruído). O p95 segue dentro do orçamento de cada nível (o lote rodou com até 3
processos simultâneos, o que infla o p95/máx). Uma rodada de correção voltando
`LEVEL_NOISE.dificil` de 1,5 para 4 piorou o Hard (19/64 nas mesmas seeds), então
o valor 1,5 ficou. Starter × starter (8 partidas por nível e seed, 16 por
versão; Annie × Garen): 32/32 terminaram por versão, 0 travadas/ilegais/erros;
p95 Hard 235/237 vs 200/202 ms e Master 723/846 vs 737/828 ms (branch vs main),
sem piora. Decks que seguem fracos na branch (vitórias vs starters nas duas
seeds): Irelia 3/32, Azir 7/32, Rek'sai 7/32, Nasus 12/32, Diana 13/32 e Sett
13/32. Irelia e Nasus são quase só mágicas de truque/controle, Azir é gear e
tokens que pedem sequência de vários turnos, e Diana/Rek'sai dependem de truques
de combate e reentrada de unidades; a heurística ainda não planeja essas linhas.

## Como atualizar as listas

1. **Pegue uma lista publicada de um evento recente** (Riftwatch, `deck.txt`, ou
   Runes and Drift) e nunca complete de memória. Anote evento, data, colocação,
   número de jogadores e a URL da fonte. Se a lista não estiver acessível, use
   outra lista publicada de evento grande de dezembro/2026 e registre a fonte.
2. **Converta para nomes canônicos do catálogo.** O jeito mais seguro é colar o
   texto no Import (`/decks/import`) ou chamar `previewDeckImport` num script:
   ele resolve aliases (`Rek'Sai, Void Burrower` → `Rek'sai - Void Burrower`),
   avisa linhas desconhecidas e mostra `counts` 40/12/3. No catálogo, o Champion
   fica em `champion` (não em `mainDeck`) e o `Sideboard` é descartado.
3. **Edite `TOURNAMENT_DECKS`** com a entrada nova (ou substitua a lista do
   deck). Mantenha `id` estável em kebab-case quando só a lista mudar; um deck
   novo ganha um `id` novo.
4. **Rode os testes do catálogo:**
   ```bash
   pnpm exec vitest run tests/unit/cards/tournament-decks.test.ts
   ```
   Eles exigem 8 decks (atualize a contagem se adicionar/remover), ids e lendas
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
