# UI/site feature map

Mapa das telas, estados e overlays do site (fora das regras de cartas) para a verificação determinística do #1051.
O mapa de gameplay fica em [feature-map.md](./feature-map.md); o online em [feature-map-online.md](./feature-map-online.md);
as receitas humanas em `.claude/skills/verify-riftbound/features/ui-overlays.md` e `ui-site.md`.

## Matriz de viewports, temas e sessão

| Dimensão  | Valores                                                                                                                                   |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Viewports | desktop 1440×900; celular 390×844 e 360×740; paisagem 844×390                                                                             |
| Temas     | dark (padrão) e light (`html[data-theme="light"]` / `localStorage riftbound.theme`)                                                       |
| Sessão    | guest (padrão do E2E); logado Free/Premium via mock Supabase local + Postgres (`login.spec.ts`, `cosmetics-1019.spec.ts`); nunca produção |
| Dados     | seeds/decks fixos, partidas reais da mão contra o bot; `?scenario=` só para `decision-distribute`/`decision-choose-objects` de layout     |
| Medição   | DOM: `elementFromPoint`, `getBoundingClientRect`, `inert`/`aria-hidden`, `scrollWidth/Height`, foco, ARIA, alvos ≥44px — sem ler PNG      |

Rodar:

```bash
E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test \
  tests/e2e/overlay-matrix-practice.spec.ts tests/e2e/overlay-matrix-routes.spec.ts \
  --project=desktop --project=mobile
```

O projeto `mobile` usa Pixel 7 (ponteiro coarse) para 390/360/paisagem; o `desktop` mede 1440×900. Helper em
`tests/e2e/support/overlay-matrix.ts`; fixtures reais em `tests/e2e/support/overlay-fixtures.ts`.

## Overlays do board (`/practice`)

| Feature / overlay                   | Rota / estado                                                        | Como provar (seletor ou medição)                                                                                                                                     | Spec / caso                                                                                | Estado                                            |
| ----------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| Setup sheet                         | partida seed 1 bot, turno 2, Setup                                   | dialog `#practice-setup` topmost, Close setup 44px hit, header/T2/Menu inertes, foco preso, Escape devolve Menu                                                      | `overlay-matrix-practice` "Setup é sheet modal…"                                           | `fixme` #1041 (PR #1070)                          |
| Trash 5 cartas reais                | Zed seed 12: Death Mark → Blood Rush                                 | `details[data-area="trash"][open]`, título `Trash · 5 cards`, 5 imagens, lista topmost sobre cabeçalho/marcadores 0–8, scroll interno, fecha                         | `overlay-matrix-practice` "Trash com 5 cartas reais…"                                      | verde em 390/360/1440, dark/light                 |
| Trash em paisagem                   | mesmo fluxo em 844×390                                               | toast do bot e chrome não podem ficar sobre a lista                                                                                                                  | `overlay-matrix-practice` "Trash em paisagem 844x390…"                                     | `fixme` issue filha #1076 (toast sobre Trash)     |
| Main Deck revelado (hot-seat)       | `/practice?scenario=main-phase`, Setup → Reveal                      | `summary[aria-label^="Opponent: Main Deck"]`, lista `Opponent: Main Deck, top first`                                                                                 | `hot-seat.spec.ts` + receita em `ui-overlays.md`                                           | coberto pelo hot-seat; receita manual na skill    |
| Menu do celular                     | 390/360/844                                                          | `#match-menu[data-open="true"]`, itens Help/Log/Setup/Concede dentro do viewport, 44px, hit                                                                          | `overlay-matrix-practice` "Menu, Log e Help…"                                              | verde                                             |
| Log (sheet no celular)              | 390/360/844                                                          | `[data-testid="log-section"][data-open="true"]`, Close log 44px hit, sem overflow                                                                                    | idem                                                                                       | verde                                             |
| Help                                | todos os viewports, dark/light                                       | `[data-testid="help-overlay"]` dialog, callouts, Close help/Glossary/Replay tips 44px, fundo coberto, foco devolvido                                                 | idem                                                                                       | verde                                             |
| Action bar Confirm play / View card | azir seed 1, Clockwork Keeper da mão                                 | `[data-testid="play-action"]` topmost, Confirm play/Cancel 44px; View card abre preview                                                                              | `overlay-matrix-practice` "action bar…"                                                    | verde (desktop)                                   |
| Zoom de carta (mesa)                | View card em azir seed 1                                             | `[data-testid="card-preview-backdrop"]` dialog, Close preview 44px, foco preso, Esc devolve ao botão                                                                 | idem                                                                                       | verde (desktop e touch)                           |
| Preview em `/cards`                 | `/cards?q=Abandon`                                                   | dialog topmost, Close preview 44px, foco preso, Esc devolve ao Preview Abandon                                                                                       | `overlay-matrix-routes` preview                                                            | verde; scroll lock/inert `fixme` #1068 (PR #1072) |
| Assign combat damage 12             | Garen seed 5, Punch First                                            | `[data-testid="decision"]` (modal até 899px), Auto-assign/Confirm damage dentro do sheet/viewport, ≥44px, inerte; Auto-assign 12/12; Confirm aplica                  | `overlay-matrix-practice` "assign damage 12…"                                              | verde em 4 viewports dark/light                   |
| orderItems 5 itens                  | Garen seed 300, First Mate turno 4                                   | `Put the items in order.`, 5 linhas, topo/rodapé visíveis, lista rola interno, ↑/↓ reordena, Confirm avança `data-seq`                                               | `overlay-matrix-practice` "orderItems com 5 itens…"                                        | `fixme` #1050 (PR #1065)                          |
| distribute / chooseObjects          | `/practice?scenario=decision-distribute` e `decision-choose-objects` | painel contido, Confirm/Minimize 44px, fundo inerte exceto `[data-area="field"]` no chooseObjects                                                                    | `overlay-matrix-practice` "painéis de decisão…"                                            | verde                                             |
| Resultado / rematch                 | azir seed 1, Concede → Concede game                                  | `[data-testid="game-result"]` topmost, botões New game/Replay same shuffle/… 44px; New game muda `seed`                                                              | `overlay-matrix-practice` "resultado da partida…"                                          | verde                                             |
| Conceder / Leave                    | header Concede; Leave do rail                                        | guarda inline / confirmação; ver `guards.spec.ts`                                                                                                                    | `guards.spec.ts` + receita em `ui-overlays.md`                                             | coberto                                           |
| Toasts / target toast               | `[data-testid="target-toast"]`, `[data-testid="auto-play-toast"]`    | topo e alvos ≥44px                                                                                                                                                   | `board-interaction.spec.ts`, `auto-play-741.spec.ts`; `ui-overlays.md`                     | coberto (fora do helper)                          |
| Play here em battlefield lotado     | `/practice?scenario=crowded-field-1078` (intents reais, seed 7)      | `Play here: Bandle Scouts' Academy` ≥44px, topmost no centro/rótulo/borda (Recruit x4 + unidades + Facedown), clique conclui; fora do targeting some e cartas voltam | `overlay-matrix-practice` "Play here do battlefield lotado…", `crowded-field-1078.spec.ts` | verde em 4 viewports dark/light                   |

## Rotas e estados do site

| Rota            | Estados cobertos pela matriz                                             | Estados manuais / existentes                                                         |
| --------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `/`             | guest dark/light, 4 viewports, sem overflow, heading/controles nomeados  | contraste, CLS (#1035), alturas de linha do grid mobile (#1039 P2-05)                |
| `/play`         | guest, heading, sem overflow                                             | cartões de modo detalhados, CLS (#1035)                                              |
| `/cards`        | catálogo, busca, preview dialog, `/cards/<slug>`/404 via `cards.spec.ts` | filtros abertos/fechados, skeletons, CLS                                             |
| `/decks`        | guest, sem overflow, heading                                             | estado vazio/lista salva com Postgres, menu de deck salvo (#1038 resolvido no #1057) |
| `/decks/new`    | editor presente, heading, sem overflow                                   | catálogo filtrado, Art panel, disabled Save/Play, draft local                        |
| `/decks/import` | preview vazia/presente, heading, sem overflow                            | lista colada longa, erros por linha                                                  |
| `/cosmetics`    | guest, heading, sem overflow; tema                                       | Free/Premium logado (`cosmetics-1019.spec.ts`), compra local                         |
| `/online`       | hub guest, heading, sem overflow                                         | lobby efêmero + Leave, partida/watch ao vivo (`verify-online`), #1035/#1062          |
| `/login`        | tabs, heading, sem overflow                                              | validação, Google mock, sessão httpOnly (`login.spec.ts`)                            |
| `/practice`     | mulligan/pre-match, heading desktop, sem overflow                        | overlays (tabela acima)                                                              |
| `/tutorial`     | mulligan/pre-match, heading, sem overflow                                | 18 passos + coach, `tutorial.spec.ts`; H1 "Practice" (#1039 P2-04)                   |
| `/offline`      | página offline, heading, sem overflow                                    | fluxo offline real (`offline.spec.ts`)                                               |

## Lacunas do relatório #1039 e drift de skill

- **Drift `p1=local-verify` corrigido:** o driver semeia `localStorage.riftbound.localDecks`; a URL manual sem seed falha com `Unknown deck "local-verify"`. Documentado em `SKILL.md`, `features/README.md` e `features/ui-site.md`.
- **Skill/feature map só de mesa:** agora há escopo explícito mesa/regras × UI/site/overlays × online, com `ui-overlays.md` e `ui-site.md`, receitas por rota/estado, matriz de viewports/tema, guest/logado e o que permanece manual/visual.
- **Estados de carregamento/erro/vazio/disabled/hover/focus:** receitas e cobertura existentes documentadas; captura visual/contraste continua manual (P1-01 #1067, P2-03, P2-06, CLS #1035).
- **Casos adiados:** `test.fixme` com número da issue/PR e issue filha #1076 registrada; reativar no rebase após o merge de cada fix.
