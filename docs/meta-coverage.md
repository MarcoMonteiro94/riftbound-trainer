# Meta coverage (#781)

Ranking das cartas mais jogadas do meta de Riftbound e cobertura no simulador. Coletado em **2026-12-18**.

## Fontes e método

- Ranking: [Riftbound.org — Meta cards](https://riftbound.org/meta/cards), formato **Radiance after the bans**, janela de 11 torneios e 2.666 decklists; a coluna "Play rate" é a fração dos decks que incluem a carta e "Copies" a média de cópias por deck que a inclui.
- Decklists importadas: [Riftwatch — Las Vegas Regional Championship](https://riftwatch.gg/tournaments/las-vegas-regional-championship-2026-12-11/) (11–13 dez 2026), export `deck.txt` de cada lista; o cabeçalho de runas foi normalizado para `Rune Pool:` (formato aceito pelo Import).
- Recorte: top 60 cartas do ranking (excluindo Legendas, que são o comandante do deck e não entram nas 40 do Main Deck).
- Prova em jogo real: `tests/e2e/real-play/meta-top-cards.spec.ts` joga cada carta **a partir da mão**, contra o bot, em partida de `/practice` com deck e seed fixos (`tests/e2e/real-play/meta-cases.ts`), sem `/dev/table`, `?scenario=` ou estado injetado (`pnpm check:real-play`). Cada teste lê o efeito na tela (log de turno, rótulo da unidade/Gear no Base ou o tile do Battlefield) e roda no CI nos viewports 1440x900 e 390x844.

## Ranking e cobertura

|   # | Carta                   |   Uso | Decks | Cópias | Prova E2E                                                                                                 | Status |
| --: | ----------------------- | ----: | ----: | -----: | --------------------------------------------------------------------------------------------------------- | ------ |
|   1 | Defy                    | 43.5% | 1,161 |    2.8 | `meta-top-cards.spec.ts › Defy`                                                                           | verde  |
|   2 | Discipline              | 40.8% | 1,088 |    2.9 | `meta-top-cards.spec.ts › Discipline`                                                                     | verde  |
|   3 | Vex, Apathetic          | 33.6% |   896 |    1.9 | `meta-top-cards.spec.ts › Vex, Apathetic`                                                                 | verde  |
|   4 | Star-Crossed            | 31.9% |   850 |    1.5 | `meta-top-cards.spec.ts › Star-Crossed`                                                                   | verde  |
|   5 | Gust                    | 31.7% |   845 |    1.9 | `meta-top-cards.spec.ts › Gust`                                                                           | verde  |
|   6 | Stupefy                 | 29.5% |   787 |    2.9 | `meta-top-cards.spec.ts › Stupefy`                                                                        | verde  |
|   7 | Scuttle Crab            | 26.7% |   711 |    2.5 | `meta-top-cards.spec.ts › Scuttle Crab`                                                                   | verde  |
|   8 | Charm                   | 24.6% |   655 |    1.9 | `meta-top-cards.spec.ts › Charm`                                                                          | verde  |
|   9 | Punch First             | 24.5% |   652 |    2.7 | `meta-top-cards.spec.ts › Punch First`                                                                    | verde  |
|  10 | Switcheroo              | 24.2% |   644 |    1.7 | `meta-top-cards.spec.ts › Switcheroo`                                                                     | verde  |
|  11 | Thousand-Tailed Watcher | 23.2% |   619 |    2.4 | `meta-top-cards.spec.ts › Thousand-Tailed Watcher`                                                        | verde  |
|  12 | Back Off                | 23.0% |   614 |    1.6 | `meta-top-cards.spec.ts › Back Off`                                                                       | verde  |
|  13 | Rampage                 | 22.3% |   595 |    2.1 | `meta-top-cards.spec.ts › Rampage`                                                                        | verde  |
|  14 | Tideturner              | 22.2% |   592 |    2.2 | `meta-top-cards.spec.ts › Tideturner`                                                                     | verde  |
|  15 | The Good Stuff          | 22.2% |   591 |    1.8 | `meta-top-cards.spec.ts › The Good Stuff`                                                                 | verde  |
|  16 | Rengar, Trophy Hunter   | 21.8% |   580 |    2.2 | `meta-top-cards.spec.ts › Rengar, Trophy Hunter`                                                          | verde  |
|  17 | Bedeviling Stranger     | 21.7% |   578 |    2.3 | `meta-top-cards.spec.ts › Bedeviling Stranger`                                                            | verde  |
|  18 | Falling Star            | 19.1% |   509 |    2.5 | `meta-top-cards.spec.ts › Falling Star`; segundo alvo em `falling-star.spec.ts`                           | verde  |
|  19 | Fizz, Trickster         | 18.4% |   491 |    1.7 | `meta-top-cards.spec.ts › Fizz, Trickster`                                                                | verde  |
|  20 | Seat of Power           | 18.3% |   487 |    1.0 | `meta-top-cards.spec.ts` — tile do Battlefield no tabuleiro                                               | verde  |
|  21 | The Empyrean            | 17.8% |   475 |    2.4 | `meta-top-cards.spec.ts › The Empyrean`                                                                   | verde  |
|  22 | Rockfall Path           | 17.5% |   467 |    1.0 | `meta-top-cards.spec.ts` — tile do Battlefield no tabuleiro                                               | verde  |
|  23 | Edge of Night           | 17.4% |   464 |    1.8 | `meta-top-cards.spec.ts › Edge of Night`                                                                  | verde  |
|  24 | Kai'Sa, Survivor        | 17.4% |   463 |    2.4 | `meta-top-cards.spec.ts › Kai'Sa, Survivor`                                                               | verde  |
|  25 | Boots of Swiftness      | 17.3% |   461 |    2.2 | `meta-top-cards.spec.ts › Boots of Swiftness`                                                             | verde  |
|  26 | Bellows Breath          | 17.0% |   454 |    2.1 | `meta-top-cards.spec.ts › Bellows Breath`                                                                 | verde  |
|  27 | Ravenbloom Student      | 16.8% |   449 |    2.9 | `meta-top-cards.spec.ts › Ravenbloom Student`                                                             | verde  |
|  28 | Ride the Wind           | 16.8% |   448 |    2.0 | `meta-top-cards.spec.ts › Ride the Wind`                                                                  | verde  |
|  29 | Reckless Innovator      | 16.5% |   439 |    2.5 | `meta-top-cards.spec.ts › Reckless Innovator`                                                             | verde  |
|  30 | Hush                    | 16.2% |   433 |    1.7 | `meta-top-cards.spec.ts › Hush`                                                                           | verde  |
|  31 | Noxus Hopeful           | 16.2% |   433 |    2.7 | `meta-top-cards.spec.ts › Noxus Hopeful`                                                                  | verde  |
|  32 | Vi, Peacekeeper         | 16.2% |   433 |    1.7 | `meta-top-cards.spec.ts › Vi, Peacekeeper`                                                                | verde  |
|  33 | Ferrous Forerunner      | 15.4% |   411 |    1.6 | `meta-top-cards.spec.ts › Ferrous Forerunner`                                                             | verde  |
|  34 | Sprite Fountain         | 15.3% |   408 |    2.6 | `meta-top-cards.spec.ts › Sprite Fountain`                                                                | verde  |
|  35 | Abandoned Hall          | 15.2% |   406 |    1.0 | `meta-top-cards.spec.ts` — tile do Battlefield no tabuleiro; gatilho +1 Might em `abandoned-hall.spec.ts` | verde  |
|  36 | Hidden Blade            | 15.1% |   402 |    2.0 | `meta-top-cards.spec.ts › Hidden Blade`                                                                   | verde  |
|  37 | Evelynn, Entrancing     | 14.6% |   389 |    1.6 | `meta-top-cards.spec.ts › Evelynn, Entrancing`                                                            | verde  |
|  38 | Bilgewater Tracker      | 14.4% |   385 |    2.4 | `meta-top-cards.spec.ts › Bilgewater Tracker`                                                             | verde  |
|  39 | Battle Preparations     | 14.2% |   380 |    1.9 | `meta-top-cards.spec.ts › Battle Preparations`                                                            | verde  |
|  40 | Lonely Poro             | 13.9% |   371 |    2.4 | `meta-top-cards.spec.ts › Lonely Poro`                                                                    | verde  |
|  41 | Temporal Breach         | 13.9% |   370 |    2.2 | `meta-top-cards.spec.ts › Temporal Breach`                                                                | verde  |
|  42 | Not So Fast             | 13.7% |   366 |    1.1 | `meta-top-cards.spec.ts › Not So Fast`                                                                    | verde  |
|  43 | Bandle Scouts' Academy  | 13.7% |   365 |    1.0 | `meta-top-cards.spec.ts` — tile do Battlefield no tabuleiro                                               | verde  |
|  44 | Hunters' Circle         | 13.1% |   349 |    1.0 | `meta-top-cards.spec.ts` — tile do Battlefield no tabuleiro                                               | verde  |
|  45 | Time Warp               | 12.8% |   341 |    1.6 | `meta-top-cards.spec.ts › Time Warp`                                                                      | verde  |
|  46 | First Mate              | 12.8% |   340 |    2.4 | `meta-top-cards.spec.ts › First Mate`                                                                     | verde  |
|  47 | Rebuke                  | 12.4% |   331 |    1.2 | `meta-top-cards.spec.ts › Rebuke`                                                                         | verde  |
|  48 | Astral Heron            | 12.3% |   329 |    2.7 | `meta-top-cards.spec.ts › Astral Heron`                                                                   | verde  |
|  49 | Twilight Shroud         | 12.3% |   327 |    1.1 | `meta-top-cards.spec.ts › Twilight Shroud`                                                                | verde  |
|  50 | Forbidding Waste        | 12.2% |   324 |    1.0 | `meta-top-cards.spec.ts` — tile do Battlefield no tabuleiro                                               | verde  |
|  51 | Sabotage                | 12.1% |   323 |    1.4 | `meta-top-cards.spec.ts › Sabotage`                                                                       | verde  |
|  52 | En Garde                | 12.0% |   319 |    1.8 | `meta-top-cards.spec.ts › En Garde`                                                                       | verde  |
|  53 | Pyke, Returned          | 11.9% |   317 |    2.0 | `meta-top-cards.spec.ts › Pyke, Returned`                                                                 | verde  |
|  54 | Targon's Peak           | 11.8% |   316 |    1.0 | `meta-top-cards.spec.ts` — tile do Battlefield no tabuleiro                                               | verde  |
|  55 | Trifarian Captain       | 11.6% |   310 |    2.8 | `meta-top-cards.spec.ts › Trifarian Captain`                                                              | verde  |
|  56 | Packed Amphitheater     | 11.4% |   305 |    1.0 | `meta-top-cards.spec.ts` — tile do Battlefield no tabuleiro                                               | verde  |
|  57 | Brutalizer              | 11.4% |   303 |    2.5 | `meta-top-cards.spec.ts › Brutalizer`                                                                     | verde  |
|  58 | Pit Rookie              | 11.2% |   299 |    2.7 | `meta-top-cards.spec.ts › Pit Rookie`                                                                     | verde  |
|  59 | Smoke Screen            | 11.0% |   294 |    1.4 | `meta-top-cards.spec.ts › Smoke Screen`                                                                   | verde  |
|  60 | Irelia, Fervent         | 11.0% |   293 |    1.6 | `meta-top-cards.spec.ts › Irelia, Fervent`                                                                | verde  |

Cartas de Battlefield no top 60 (Seat of Power, Rockfall Path, Abandoned Hall, Bandle Scouts' Academy, Hunters' Circle, Forbidding Waste, Targon's Peak e Packed Amphitheater): o E2E em jogo real prova o tile em jogo no tabuleiro; o gatilho/passiva de cada um é coberto pelos testes de script do engine (`tests/unit/scripts/`) e o Abandoned Hall tem também prova de gatilho em jogo real (`abandoned-hall.spec.ts`). Nenhuma carta do top 60 falhou: não houve issue de correção aberta.

## Decks do meta importados

Todos os seis importam completos pelo Import (`/decks/import`) a partir de listas reais com `Rune Pool:`: `Legal deck`, Main Deck 40/40, Runes 12/12, Battlefields 3/3, sem linhas ignoradas, avisos ou cartas sem script. Confirmação: `tests/unit/cards/meta-decks-781.test.ts` e o E2E `tests/e2e/real-play/import-rune-pool.spec.ts` ("All six meta decks import complete and legal"). As mesmas listas estão em `scripts/play/decks/meta-*.json` para o driver `pnpm play`.

| Arquivo (`tests/unit/cards/fixtures/meta-decks/`)  | Evento / colocação                           | Lista (Riftwatch)                                            | Legend                        |
| -------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------ | ----------------------------- |
| `01-kennen-heart-of-the-tempest-las-vegas-1st.txt` | Las Vegas Regional 2026 — 1º, ASC A Turtle   | https://riftwatch.gg/decks/rc-las-vegas-2026-asc-a-turtle/   | Kennen - Heart of the Tempest |
| `02-sett-the-boss-las-vegas-2nd.txt`               | Las Vegas Regional 2026 — 2º, 100T Collin K  | https://riftwatch.gg/decks/rc-las-vegas-2026-argan/          | Sett - The Boss               |
| `03-reksai-void-burrower-las-vegas-3rd.txt`        | Las Vegas Regional 2026 — 3º, DSS Ddragon999 | https://riftwatch.gg/decks/rc-las-vegas-2026-dss-ddragon999/ | Rek'sai - Void Burrower       |
| `04-azir-emperor-of-the-sands-las-vegas-4th.txt`   | Las Vegas Regional 2026 — 4º, pieisgood15    | https://riftwatch.gg/decks/rc-las-vegas-2026-pieisgood15/    | Azir - Emperor of the Sands   |
| `05-nasus-curator-of-the-sands-las-vegas-6th.txt`  | Las Vegas Regional 2026 — 6º, ASC weiseguy   | https://riftwatch.gg/decks/rc-las-vegas-2026-asc-weiseguy/   | Nasus - Curator of the Sands  |
| `06-irelia-blade-dancer-las-vegas-9th.txt`         | Las Vegas Regional 2026 — 9º, lets see lol   | https://riftwatch.gg/decks/rc-las-vegas-2026-lets-see-lol/   | Irelia - Blade Dancer         |

## Reproduzir

```bash
pnpm test:db # não é preciso banco para estes testes
pnpm build && pnpm test:e2e:real # suite real-play completa (desktop + mobile)
```
