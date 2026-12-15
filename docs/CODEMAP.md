# CODEMAP

Mapa curto do repo para quem chega sem contexto. Detalhes das regras de arquitetura: `CLAUDE.md`.
Um teste (`tests/unit/docs/codemap.test.ts`) falha se este arquivo citar um caminho inexistente:
ao mover ou apagar um arquivo, atualize o mapa.

## Camadas

As dependências só descem: `client`/`online` → `ai` → `scripts`/`cards` → `engine`.

| Camada                | Pasta                     | Papel                                                               |
| --------------------- | ------------------------- | ------------------------------------------------------------------- |
| engine                | `src/lib/sim/engine/`     | Regras do jogo, TypeScript puro, `(state, intent) => state`         |
| dsl (parte do engine) | `src/lib/sim/engine/dsl/` | AST e interpretador dos card scripts                                |
| scripts               | `src/lib/sim/scripts/`    | Schemas Zod da DSL, validação semântica e um script por carta       |
| cards                 | `src/lib/sim/cards/`      | Catálogo impresso (Riftcodex), decks, adapter para `CardDefinition` |
| ai                    | `src/lib/sim/ai/`         | Bots e runner bot × bot                                             |
| client                | `src/lib/sim/client/`     | Controller da partida, modelos de leitura e hooks React             |
| online                | `src/lib/sim/online/`     | Transporte/persistência Supabase (ainda vazio)                      |
| app                   | `src/app/`                | Rotas Next.js (App Router) e telas                                  |
| components            | `src/components/`         | Componentes React de UI (mesa)                                      |
| db                    | `src/lib/db/`             | Drizzle: schema (`schema.ts`), só servidor                          |

## Engine (`src/lib/sim/engine/`)

Entrada pública: `src/lib/sim/engine/index.ts` (reexporta tudo).

Núcleo

- `types.ts`: modelo de dados (`GameState`, zonas, cartas, eventos); tudo serializável.
- `intents.ts`: schemas Zod dos intents, única forma de mudar o estado.
- `apply-intent.ts`: porta única: valida o intent e roda o reducer (Immer). `{ trusted: true }` (#126) é o caminho rápido para intents do próprio engine (sem Zod, sem conservação por candidato, sem freeze; o dry run do `checkIntent` não faz o settle).
- `reducers.ts`: um reducer por intent; valida com `reject` antes de mutar.
- `errors.ts`: falhas esperadas (intent ilegal) com mensagem em inglês para a UI.
- `rules.ts`: `EngineRules`, as partes plugáveis das regras, passadas a cada chamada.
- `legal-intents.ts`: intents que um assento pode enviar agora (UI e bots): decide, mulligan, jogar, hide, activateAbility (uma por habilidade e custo-base), runas e movimento. Aceita `{ trusted: true }` para os rollouts do bot: a mesma lista na mesma ordem, bem mais barata.
- `projection.ts`: visão por assento (`projectState`); esconde informação oculta.
- `replay.ts`, `hash.ts`: replay determinista (config + log de intents) e hash canônico.
- `rng.ts`: PRNG seedado como funções puras sobre `GameState.rng`.
- `config.ts`, `create-game.ts`, `deck.ts`: config da partida, Setup Process, compra/recycle.
- `conservation.ts`: invariante de conservação de cartas (usada em testes).

Turno, chain e combate

- `turn.ts`: máquina de estados do turno (o Channel Phase lê o teto `channelLimit` via `channelPhaseLimit` em `restrictions.ts`); `cleanup.ts`: Cleanups e Tasks; `extra-turns.ts`: fila de Additional Turns (734–738), lida pelo `turnStart` e por `turnWindowEnd`.
- `chain.ts`, `play.ts`, `costs.ts`, `card-cost.ts`, `payment.ts`, `finalize.ts`: Chain/Priority, jogar cartas, custos (modificadores dinâmicos e custo impresso `costOfCard`; `modifyCost` lê alvos escolhidos, tipo de efeito e desconto `either` com escolha de componente em `chooseCostComponent`), pagamento e finalização.
- `play-from.ts`: jogar do Trash/Banishment (420.1.a): Flow (829: custo do Flow, `playedVia: "flow"`, o spell é banido ao sair da chain por `chainExitZone` em `chain.ts`, inclusive se Countered) e `permission.fromZone` (366.1: "play me from your trash for [X]", `playedVia: "permission"`); `playSourceOf` é lido por `play.ts` e `legal-intents.ts`; a permissão de jogar a própria carta de outra zona concedida pelo próprio efeito durante a resolução (`grantPlayFrom`) sobrevive à passagem da Chain para a zona como novo objeto (#412).
- `hide.ts`: Hide e Hidden (811): paga [A] e põe a carta na Facedown Zone; jogar dela (ignorando o custo base) é do `playCard`.
- `optional-keywords.ts`: Accelerate, Repeat e Show Off (escolha yesNo no passo 2, custo adicional opcional, entrada pronta, nova execução, binding `showedOff`).
- `additional-costs.ts`: custos adicionais impressos não-keyword (`CardScript.additionalCosts`: Energy/Power, descartar, matar/exaurir/reciclar, devolver gear, gastar XP/buff), com escolha yesNo por custo opcional no passo 2, cobrança em 356.2 antes de increase e Deflect, modificadores `paid` (ignore/desconto, inclusive pelo custo impresso do objeto pago), binding `paidAdditional` + condição `paidAdditional`/`ifYouDid additional` e pagamento no passo 4.
- `runes.ts`, `rune-abilities.ts`: runas, Rune Pool, habilidades Add.
- `showdown.ts`, `combat.ts`, `combat-assignment.ts`, `combat-damage.ts`, `combat-resolution.ts`: Showdown e Combat; o empate do Combat Resolution Step é o evento substituível `combatTie` (recall de todas as unidades em Symbol of the Solari, #367).
- `movement.ts`, `standard-move.ts`, `battlefields.ts`, `scoring.ts`, `points.ts`: movimento, battlefields, pontos e fim de jogo.
- `zones.ts`, `query.ts`, `damage.ts`: zonas, consultas puras, Deal/Heal/Kill. `locatorOf` (`zones.ts`) é o `locateCard` com uma passada só; `readable.ts` lê um draft sem proxies (#126). `src/lib/sim/engine/dsl/steps/zones.ts` ganhou (E8, #300) `chooseFromLooked`/`moveLooked` (escolher e mover cartas olhadas com privacidade por `seenBy` e ordem do dono 417.5.a), `putOnDeck` (topo/fundo, posição escolhida pelo dono) e `revealUntil` (revela até um filtro; restante `recycle`/`shuffle`/`trash`/`leave`); o play de carta olhada com custo reduzido/ignorado usa `playCardFrom`.
- `layers.ts`, `keywords.ts`, `replacement.ts`: efeitos contínuos (Might), registro de keywords, interceptores (inclui o kind `prevent`, 438). `copies.ts` restaura o `defId` snapshotado quando um `copyTraits` com duração termina (inclusive `whileSourceAttached` ao desanexar); `replacement.ts` também roteia `playToken` (o modificador `modifyPlayToken` duplica tokens, Zilean). Com mais de uma replacement aplicável ao mesmo evento, o jogador afetado (`affectedSeat`) escolhe qual vai primeiro (372): `chooseOrder` no `replacementRuntime`, perguntado por `apply-intent.ts` como `chooseMode` com `replacementOrder` e reexecutado com a resposta, igual ao "may". Assault/Shield entram no Might como provider em `src/lib/sim/engine/dsl/passives.ts`; Tank/Backline ordenam a atribuição em `combat-damage.ts`; Ganking é uma regra de `standard-move.ts`; Bonus Damage é o efeito `bonusDamage` lido por `bonusDamageOf` (do jogador) e `bonusDamageOnUnit` (concedido à unidade, Void Gate) em `damage.ts`.
- `restrictions.ts`: consultas puras sobre restrições e regras condicionais de combate/proteção (E3): proibições de jogador/carta (`playCard`, `playSpell`, `playUnitToBattlefield`, `move`, `moveToBase`, `ready`, `score`, `heal`, `dealDamage`, `counter`), `untargetable` condicional, `ignoreTank`, `assignedLast`, `anyDamageKills` e `channelPhaseLimit` (`channelLimit`), lidas por `legal-intents`, `play`, `standard-move`, `combat-damage`, `scoring`, `cleanup`, `damage` e `turn`.
- `decisions.ts`, `decision-kinds.ts`: decisões pendentes (o engine para e pergunta a um jogador); `choosePlayer` escolhe um assento (E5), `chooseObjects`/`chooseMode` cobrem alvos e modos.
- `src/lib/sim/engine/dsl/steps/hidden.ts`: informação oculta (E5, #297): `choosePlayer` (relativo ou decisão), `revealHand` + `chooseFromHand` (só entre cartas reveladas), `seeFacedown` (o assento autorizado vê Facedown do oponente na projeção; some no fim do turno) e `reveal`/`look` privados por `seenBy`. Eventos `revealed`/`discarded`/`banished` seguem os movimentos por `moveCard` (novo objeto em 124).
- `src/lib/sim/engine/dsl/steps/board.ts`: `move` aceita `"base"`, `"here"`, `{ bound }`, filtro de battlefield, `{ locationOf: { bound } }`, `baseOf`, `boundLocation`, `eventLocation` e `"chosen"` (`chooseLocation`: Base ou battlefield na resolução); `src/lib/sim/engine/dsl/steps/status.ts`: `giveMight` com `min`/`max`, `swapMight` (troca o Might de duas unidades com duração), `buffBonus` (Buffs valem +N) e `anyNumberOfBuffs` no `CardDefinition`; `hasTriggeredAbilities` reconhece `grantKeyword` de Temporary/Deploy; `TriggerCondition.playedTo` lê a Location escolhida no `cardPlayed`. A op contínua `suppressTrigger` (em `passives.ts`/`restrictions.ts`, lida por `triggers.ts` e pelo hook de Deathknell) impede gatilhos derivados de keyword (`derivedKeywordOf`) de um jogador num local (`at: "here"`, LeBlanc - Everywhere At Once).

DSL (`src/lib/sim/engine/dsl/`)

- `interpreter.ts`: executor de steps (máquina de pilha, estado em dados puros).
- `step.ts`, `src/lib/sim/engine/dsl/steps/`: tipos e handlers dos steps (chain, resources, status, zones, tokens, board); `token.ts`: nomes e ids dos tokens e keywords dados ao token. `src/lib/sim/engine/dsl/steps/turns.ts`: `takeExtraTurn`. `src/lib/sim/engine/dsl/steps/board.ts` é a ponte DSL ↔ F2: `deal` (com `bindLethal`: as unidades cujo dano deste Deal ficou letal, lido pela condição `dealtLethal`, "If this kills it"), `prevent`, `move`, `gainControl` (com `duration`, guarda um efeito `control` que `layers.ts` desfaz ao expirar), `gainPoint` (`kill`, `heal`, `recall` ficam em `src/lib/sim/engine/dsl/steps/status.ts`).
- `effect.ts`, `effect-ops.ts`, `amount.ts`, `condition.ts`, `filter.ts`, `cost.ts`, `object-costs.ts`, `duration.ts`: partes da AST e custos de objeto pagos pelo `costPayer`; `filter.atLocationOf` restringe a um local já escolhido ("no mesmo local"), `occupiedByUnits` restringe battlefields às unidades de um lado, `inShowdown` lê a fonte no Showdown em curso e `playedTo` lê a Location escolhida no replacement de entrada, `atEventBattlefield` lê o battlefield do evento também nos efeitos, `condition.phase`/`unitDiedThisTurn.during` leem a fase e as mortes na Beginning Phase, `condition.boundEmpowered` lê o estado Empowered de um objeto vinculado ("If it's [Empowered]"), `effect-ops.ts` tem o `channelLimit` ("players only channel 1 rune"), `banishSelf` é custo de "Banish this", e `linkSource` amarra o Effect Text atrelado ao conjunto de Linked Abilities (394–398) do equipamento.
- `ability.ts`, `activated.ts`, `trigger.ts`, `triggers.ts`, `keyword-triggers.ts` (Deathknell, Vision, Temporary, Deploy, Hunt, Disarm; `triggers.ts` also reads `fromHere`/`from` on `unitMoved`, `targeted` with `sourceType`, `abilityActivated` with `abilityCost`, per-player limits, `eventPlayer` and `queueConquerEffects`), `passives.ts`, `granted.ts` (habilidades concedidas por `grantAbility`), `reflexive.ts`, `delayed.ts`, `replacements.ts`, `modes.ts`, `targets.ts`: tipos de habilidade e seus runtimes.

- `equipment.ts`, `src/lib/sim/engine/dsl/steps/attachments.ts`: Equip, Quick-Draw, Weaponmaster e ações de Attachment; os anexos acompanham a unidade em `moveUnits` e no recall (`moveAttachmentsWith`, `src/lib/sim/engine/zones.ts`).
- `evaluate.ts`: avalia amounts/condições/filtros.

## Scripts, cards, ai

- `src/lib/sim/scripts/schema/`: schemas Zod da DSL (espelham `src/lib/sim/engine/dsl/`); `card-script.ts` é o schema de uma carta.
- `src/lib/sim/scripts/validate.ts`: checagens semânticas que o Zod não expressa (bindings, inclusive `cost:<kind>` dos objetos pagos como custo de habilidade ativada).
- `src/lib/sim/scripts/cards/`: um módulo por carta; `index.ts` monta `CARD_SCRIPTS`; guia em `src/lib/sim/scripts/cards/README.md`.
- `src/lib/sim/cards/data/catalog.json`: snapshot da Riftcodex (não edite à mão; `pnpm cards:import`); `imageUrl` é a URL da arte oficial (CDN `cmsassets.rgpub.io`, liberado em `next.config.ts`; nunca baixada para o repo).
- `src/lib/sim/cards/tokens.ts`: definições dos tokens (`TOKEN_DEFINITIONS`), escritas à mão; `withTokenDefinitions(defs)` as junta ao mapa de uma partida (`starterDefinitionMap` já o faz). Um teste cruza com o catálogo; o Shadow Clone leva a habilidade de ataque. Os steps de token aceitam `copyFrom` para jogar/criar o token já como cópia (446), `copyTraits` para transformar uma unidade já no board em cópia de outra (`playToken.bind` leva o id do token da Chain para o board numa Reflexive Trigger), `location: "chosen"` (o jogador escolhe, token a token, a Base ou um battlefield que controla), `location: "eventBattlefield"` (o battlefield do evento que disparou o efeito) e `location: { eventLocation: "from" | "to" }` (a origem/destino do `unitMoved`, `src/lib/sim/engine/dsl/steps/tokens.ts`).
- `src/lib/sim/cards/data/overrides.json`: ajustes manuais (`powerCost`, `textSource`, `rulesText`).
- `src/lib/sim/cards/catalog.ts`, `catalog-schema.ts`: catálogo validado (`CatalogSummary` é o subconjunto lógico); `catalog-index.ts` codifica o índice compacto (inclui suporte de regras) enviado às páginas cliente; `catalog-page.ts` corta páginas e filtros no servidor (`src/app/api/cards/route.ts`, `src/app/api/cards/details/route.ts`, `src/app/api/decks/catalog/route.ts`); `to-card-definition.ts`: catálogo → `CardDefinition`; `rules-support.ts`: fonte única de cobertura de regras (`cardRulesSupport`, `unsupportedCards`) usada por biblioteca, editor, import e prática (#271).
- `src/lib/sim/cards/deck-list-to-config.ts`: converte listas salvas legais em configuração e definições da partida, com contagem de cartas sem script.
- `src/lib/sim/cards/deck-text.ts`: lista de deck em texto (`formatDeckText`, `formatPiltoverArchiveText` no formato do Piltover Archive, `parseDeckText` tolerante que lê os dois formatos, sugestão de nome parecido e avisos com número de linha; sem legalidade); fixtures em `tests/unit/cards/fixtures/deck-text/` e `tests/unit/cards/fixtures/viktor-deck.json`.
- `src/lib/sim/cards/deck-import.ts`: `previewDeckImport` (texto → lista + avisos + legalidade, para a tela Import list) e `deckFileName` (nome do .txt do export).
- `src/lib/sim/cards/deck-list.ts`: `validateDeck` (regras de construção); `src/lib/sim/cards/decks/starters.ts`: decks iniciais (Annie, Garen); `src/lib/sim/cards/decks/starter-defs.ts`: `starterDefinitions()`, `starterScripts()` e `starterMatchSetup(seed)` (config, defs e regras prontas para o client e o bot).
- `src/lib/sim/ai/bot.ts`: contrato do bot (`BotInput`); `random-bot.ts`: bot aleatório; `play-match.ts`: bot × bot.
- `src/lib/sim/ai/determinize.ts`: `determinize(view, seat, defs, pool, rng)` sorteia um `GameState` completo coerente com a projeção (handles → cartas do pool; deck próprio embaralhado; Facedown do oponente com Hidden); `poolFromConfig` monta o pool exato. Testes em `tests/unit/ai/determinize.test.ts`.
- `src/lib/sim/ai/mcts.ts`: bot v2 `mctsBot({ iterations, pool, defs, rolloutBot, rolloutDepth, exploration })`: ISMCTS (nós = sequência de intents do bot; oponente amostrado pelo `rolloutBot` na determinização; UCB1 com disponibilidade; avaliação `evaluate` por pontos/battlefields/Might; as simulações internas usam o caminho confiável de `legalIntents`/`applyIntent`). Decisão pendente e mulligan na raiz caem na heurística. Testes em `tests/unit/ai/mcts.test.ts`; força (500 iterações × 50 partidas ≥ 60%) em `tests/unit/ai/mcts-arena.test.ts` (só com `MCTS_ARENA=1`; não entra no CI por custo, ver #246).
- `src/lib/sim/ai/heuristic.ts`: bot guloso com pesos configuráveis (com ruído opcional em `createHeuristicBot`); `src/lib/sim/ai/levels.ts`: `createBot(level, seed, options)` com os quatro níveis (`facil`, `normal`, `dificil`, `mestre`), orçamentos de MCTS documentados e pool público opcional para os níveis de busca; testes em `tests/unit/ai/levels.test.ts` e `src/lib/sim/ai/levels-tactics.test.ts`; força (50 partidas por par ≥ 55%) em `tests/unit/ai/levels-arena.test.ts` (só com `LEVELS_ARENA=1`). `tools/ai-arena.ts`: arena CLI com decks sintéticos e `--p1 level:<nível>`.

## Client (`src/lib/sim/client/`)

- `match-controller.ts`: única porta da UI/bot/prática para o engine; guarda config + histórico de intents (log aplicado + passos futuros para redo/timeline, respeitando a baseline de cenário).
- `bot-runner.ts` (`createBotRunner`: Web Worker com fallback síncrono), `bot-worker.ts` + `bot-worker-host.ts` (lado do worker, com o pool público e o orçamento de cada nível), `bot-protocol.ts` (mensagens serializáveis, `BotLevel` de `src/lib/sim/ai/levels.ts`); o controller usa `attachBot(seat, runner)`.
- `src/lib/sim/client/react/match-context.tsx`: provider e hooks (`useSyncExternalStore`) sobre o controller.
- `table-view.ts`, `combat.ts`, `derive.ts`, `decision.ts`: modelos de leitura planos a partir da projeção e dos intents legais (`decision.ts`: textos e resposta das decisões pendentes).
- `paced-runner.ts`: `createPacedRunner`, a pausa entre as ações do bot na prática ("Skip animation" a tira).
- `auto-pay.ts`: escolhe como pagar um custo sem perguntar ao jogador.
- `log.ts`: eventos do engine → linhas de log em inglês.
- `feedback.ts`: modelo puro do feedback da mesa (#269) — eventos do último intent viram camadas curtas em cartas/battlefields, pulso de pontuação e avisos transitórios ("Your turn", "Showdown at …", "You scored", resultado).
- `hot-seat.ts`, `practice-decks.ts`: modo prática (dois assentos na mesma tela, decks por lado; os starters Annie × Garen são o padrão via `practiceMatchSetup`).
- `onboarding-tips.ts`, `onboarding-store.ts`: dicas contextuais da primeira partida (#268) — `tipContext`/`activeTip`/`tipContent` puros e a persistência em localStorage das dicas já vistas (`markTipSeen`, `replayTips`).
- `scenarios.ts`: cenários nomeados (`?scenario=<id>`) para testes e E2E.
- `src/lib/sim/client/fixtures/`: decks sintéticos e previews da mesa; `scripted-decks.ts`: os mesmos decks com cartas de script fake (draw, buff, trigger, ativada) para o smoke test.

## App e componentes

- `src/app/page.tsx`, `src/app/landing-model.ts`, `src/app/layout.tsx`, `src/app/globals.css`, `src/app/tokens.css`: landing (`/`) com dados reais do catálogo/starters (destaque rotativo determinístico por dia UTC, procura que vai à rota de cartas com o termo em `q`), layout raiz, tokens da Proposta C (Archivo/Barlow/JetBrains Mono) e regras de interação.
- `src/app/primitives.css`: primitivas globais da Proposta C (botões, chips, domain badges, panel, card tile, inputs/selects, filter bar); tokens apenas.
- `src/app/login/`: ecrã /login full-bleed (sem shell) com arte de cartas reais e formulário; `login-validation.ts` valida os campos e `login-screen.tsx` mostra o aviso honesto de que contas ainda não estão ligadas, com CTA para /play.
- `src/app/not-found.tsx`, `src/app/error.tsx`, `src/app/global-error.tsx`, `src/app/loading.tsx` e os `loading.tsx` das rotas cards, decks, editor de deck e practice: estados de exceção e esqueletos de carregamento. Componentes em `src/components/states/` (`StateScreen.tsx`: 404/erro com foco no heading e links; `NotFoundScreen.tsx`; `ErrorScreen.tsx`; `Skeletons.tsx`: esqueletos com dimensões das páginas, `aria-busy` e `role=status`). `src/app/boundary-test/page.tsx` (só com `NEXT_PUBLIC_E2E=1`) força um erro de renderização para o E2E do boundary.
- `src/components/shell/`: shell global (`SiteShell.tsx`, `ThemeToggle.tsx`, `nav.ts`, `theme.ts`): sidebar fixa 232px + topbar 54px, footer, tab bar mobile de 5 itens com Play elevado, tema persistido; fora das rotas de prática (focus mode), login e previews.
- `src/app/play/`: hub "Choose your mode" (`page.tsx` carrega starters e decks salvos; `play-hub.tsx` mostra os modos, o deck equipado e o bloco de tutorial; `equipped-deck.ts` guarda o deck em localStorage e monta os links; `tutorial.ts` lembra a primeira partida concluída e monta o link do tutorial contra o bot Easy; `play-decks.ts` monta as views); a mesa fica em `src/app/practice/`.
- `src/app/tokens.css`: design tokens (CSS variables); contrato testado em `tests/unit/design/design-tokens.test.ts`.
- `src/app/cards/`: rota de cartas (`library-skeleton.tsx`: esqueleto art-first do Suspense e do loading; `catalog-browser.tsx`: biblioteca art-first da Proposta C, toolbar sticky, filtros na URL, recolhíveis no celular atrás do botão "Filters (N)", paginação "Show more"; `add-to-deck.tsx` + `editable-decks.ts`: chooser "Add to deck…" da prévia, com os decks editáveis compatíveis, motivo dos bloqueados e "Build a deck with this card"/"New deck with this Legend"; a página SSR manda só a primeira página e o cliente busca filtros/páginas em `src/app/api/cards/route.ts`; a primeira linha de artes é eager/LCP); filtros puros em `src/lib/sim/cards/catalog-filter.ts`, texto de regras em `rules-text.ts`, nomes dos sets em `set-names.ts`; `src/components/cards/` (`LibraryCard` (tile art-first da biblioteca: arte, nome, custo, tipo/set e chips de domínio), `CardTile` (tile de texto do editor), `CardImage` (arte oficial: `priority` eager na primeira linha, lazy com dimensões explícitas no resto, fallback para o texto), `RulesText`, `glyphs.tsx`: ícones SVG de domínios e símbolos), reutilizável pelo editor. `src/components/cards/CardPreview.tsx`: `useCardPreview`, a prévia grande da carta (hover no desktop, clique/teclado ou toque longo no celular) usada pela mesa e pelo catálogo; nunca para carta oculta ou Facedown. `PlayerArea.tsx` oferece todas as cartas públicas do Trash em uma seção recolhível.
- `src/app/decks/`: `page.tsx` (lista, Legal/Draft, Play direto por deck legal, estados de indisponibilidade e rascunhos locais), `src/app/decks/new/page.tsx`, `src/app/decks/[id]/page.tsx` (editor, recebe o índice compacto do catálogo), `src/app/decks/local/[id]/page.tsx` (rascunho local), `src/app/decks/import/page.tsx` + `import-deck.tsx` (Import list: texto colado, preview com avisos por linha e legalidade, salvar), `deck-export.tsx` (Copy list / Copy for Piltover Archive / Download .txt no editor), `deck-editor.tsx` (editor cliente: Legend/Chosen Champion, catálogo filtrado pela identidade e paginado por `src/app/api/decks/catalog/route.ts`, painel de legalidade ao vivo, salvar/apagar pelas actions e fallback de rascunho local; guarda de saída com `dirty` e rascunho de edição em `deck-draft.ts`, por deck ou `new`, com Restore/Discard e limpo ao salvar), `local-deck.ts` (drafts em localStorage), `local-deck-loader.tsx`, `local-deck-list.tsx`, `persistence-notice.tsx` (aviso de banco indisponível com Retry e nota de README/.env.example), `messages.ts`, `deck-handlers.ts` (mapeia validação, not_found e unavailable). Regras de adição (limite de cópias, identidade, contadores, curva) puras em `src/lib/sim/cards/deck-editor.ts`.

- `src/app/practice/`: rota de prática: `practice-session.tsx` (sessão), `match-table.tsx` (confirmação inline antes de trocar deck/oponente, reiniciar ou sair com partida viva, via `src/components/use-leave-guard.ts`: link, back do browser e `beforeunload`), `match-lifecycle.tsx`, `practice-controls.tsx`, `practice-params.ts` (query params, `?vs=bot|hotseat&level=facil|normal|dificil|mestre`, nível salvo em `localStorage`), `bot-status.tsx` ("Bot is thinking…" e a última ação), `turn-log.tsx` e `turn-log-model.ts` (log por turno com turnos antigos recolhidos, filtro `Key events`, `Copy log`, destaque de cartas e passo atual `aria-current="step"`), `log-toast.tsx` (última ação do bot no celular), `match-feedback.tsx` (feedback e avisos transitórios com região viva `aria-live="polite"`), `undo-redo.tsx` (botões, posição `n / total` e timeline de passos, atalhos Ctrl/Cmd+Z; `enabled={false}` fora do modo prática).
- `src/components/table/`: mesa (`Table.tsx`, `PlayTable.tsx`, `highlight.tsx` (destaque do log), `feedback.tsx` (contexto do feedback de jogada), `PlayerArea.tsx`, `Battlefield.tsx`, `Card.tsx`, `ChainPanel.tsx`, `CombatDamagePanel.tsx`, `DecisionHost.tsx` com os painéis de decisão por kind, `pick-interaction.tsx` com a seleção no board do `chooseObjects`; `rune-interaction.tsx` com o contexto das runas: activateRune fora do jogar carta e a escolha manual de runas; `PlayFromZones.tsx`: faixa "Playable from Trash/Banishment" com as cartas jogáveis fora da mão, pelo mesmo fluxo da mão, cenário `flow-from-trash`); `index.ts` reexporta. `src/components/table/help/` é a camada de ajuda contextual (#268): `OnboardingTip.tsx` (dica descartável por fase), `CardDetail.tsx` (superfície da carta não jogável com prévia, motivo e próximo passo; texto em `unplayable-help.ts`), `HelpDrawer.tsx` (glossário e fluxo do turno no header, Esc/foco devolvido).

- `src/lib/db/`: `schema.ts` (Drizzle: `decks`, `deck_cards`), `decks.ts` (repositório CRUD, recebe o `db`) e `index.ts`; server actions em `src/app/decks/actions.ts` (lógica em `deck-handlers.ts`); migrations em `supabase/migrations/`; testes de banco em `tests/db/` (`pnpm test:db`, precisa de `DATABASE_URL`).

## Testes, fixtures, cenários

- `tests/unit/`: Vitest, espelha as camadas, uma pasta por camada em `tests/unit/` (`tests/unit/engine/`, `tests/unit/scripts/`, `tests/unit/cards/`, `tests/unit/client/`, `tests/unit/ai/`, `tests/unit/app/`, `tests/unit/design/`, `tests/unit/docs/`). DOM só com `// @vitest-environment jsdom`.
- `tests/unit/engine/extra-turns.test.ts`: "take a turn after this" (fila, ordem, fases, 487.7) com intents reais.
- `tests/unit/engine/replacement-order.test.ts`: ordem das replacements escolhida pelo jogador afetado (372), com intents reais, replay e projeção.
- `tests/unit/engine/shadow-clone.test.ts`: o Shadow Clone atacando, com intents reais.
- `tests/unit/engine/optional-keywords.test.ts`, `tests/unit/scripts/deserts-call.test.ts`: Accelerate, Repeat (Desert's Call) e Show Off com os intents reais (usam `tests/unit/scripts/harness.ts`).
- `tests/unit/engine/additional-costs.test.ts`, `tests/unit/scripts/additional-costs-schema.test.ts`: custos adicionais impressos e `paidAdditional` (E1) com cartas reais (Atakhan, Brazen Buccaneer, Call to Glory, Conscription, Ruthless Strike, Sacrifice), incluindo pagamento/não pagamento, opção indisponível, carta obrigatória ilegal, bindings, conservação e replay determinista.
- `tests/unit/engine/play-from.test.ts`: Flow e permissão de jogar do Trash/Banishment (#67) com intents reais, legal intents e projeção.
- `tests/bench/legal-intents.bench.ts`: `pnpm bench:legal`, benchmark do `legalIntents`/`applyIntent` (normal × trusted) contra `tests/bench/legal-intents.baseline.json`; os estados fixos vêm de `tests/unit/engine/fixtures/rollout.ts` (partidas `randomBot` × `randomBot` e `rolloutStates`). `tests/unit/engine/legal-intents-trusted.test.ts` confere que o caminho rápido dá a mesma lista e o mesmo `hashState`.
- `tests/unit/engine/smoke-scripted.test.ts`: smoke de 10 turnos com os decks scriptados (hash final fixado).
- `tests/unit/engine/fixtures.ts`, `tests/unit/engine/fixtures/build-state.ts`, `tests/unit/engine/fixtures/decks.ts`: montam estados e decks de teste do engine.
- `tests/unit/scripts/fixtures.ts`: scripts de exemplo para os schemas.
- `tests/unit/cards/fixtures/riftcodex-page.json`: resposta gravada da API; testes nunca acessam a rede.
- `src/lib/sim/client/scenarios.ts`: cenários compartilhados com o E2E, incluindo `incinerate` com os starters reais.
- `tests/e2e/`: Playwright contra o build de produção (porta 3100); `decks-unavailable.spec.ts` roda no projeto `no-db` (porta 3101, sem `DATABASE_URL`); `performance-budget.spec.ts` mede documento, payload RSC e LCP das rotas de cartas e de deck novo em desktop e mobile; config em `playwright.config.ts`.
- `tools/import-riftcodex.ts`: único código que acessa a rede (`pnpm cards:import`).
- `tools/dsl-coverage.ts`: gera `docs/dsl-coverage.md` com `pnpm cards:coverage`.
- `tests/unit/scripts/starter-combat-keywords.test.ts`: lote #100 (Garen - Rugged, Daring Poro, Petty Officer, Vanguard Attendant, Vanguard Sergeant): Assault/Shield no Combat Damage Step e "I enter ready" com intents reais.
- `tests/unit/scripts/starter-passives.test.ts`: lote #103 (Annie - Fiery, Garen - Commander): Might "here" em camada e Bonus Damage em spell/ability (não em Combat Damage), ligando e desligando com a carta no board.
- `tests/unit/scripts/deal-lethal.test.ts`: "Deal 3 … If this kills it, draw 1" (Disintegrate) com intents reais: `bindLethal` + `dealtLethal`.
- `tests/unit/scripts/starter-triggers.test.ts`: lote #102 (Annie - Dark Child, Annie - Stubborn, Mystic Poro, Traveling Merchant, Maddened Marauder, Tibbers, Garen - Might of Demacia, Crackshot Corsair, First Mate, Dune Drake): habilidades disparadas com intents reais.
- `tests/unit/scripts/starter-battlefields.test.ts`: lote #105 (os 6 battlefields dos starters): passivas de local (Trifarian War Camp, Windswept Hillock, Void Gate) e Hold Triggers (Grove, Altar to Unity, Navori Fighting Pit) com intents reais.
- `tests/unit/scripts/starter-spells.test.ts`: lote #101 (Incinerate, Disintegrate, Firestorm, Gust, Flash, Morbid Return, Back to Back, Decisive Strike): alvos legais e ilegais, dano e morte no Cleanup, Might "this turn" e timing [Action]/[Reaction] com intents reais.
- `tests/unit/scripts/dsl-bridge-pending.test.ts`, `tests/unit/scripts/late-designation.test.ts`: pendências da ponte DSL ↔ F2 (#209): controle temporário, teto de alvos do split com Bonus Damage, `damagePrevented`, Attack Trigger tardio (`unitDesignated`) e Tank + Backline.
- `tests/unit/cards/starter-matches.test.ts`, `tests/unit/cards/support/starter-match.ts`: 20 partidas completas Annie × Garen com o bot aleatório (conservação, todo intent legal aceito, replay de 3 seeds com hash fixado, cobertura de cartas jogadas); `tests/unit/cards/starter-coverage.test.ts` roda mais 20 partidas com o bot heurístico; `tests/unit/cards/support/starter-coverage.ts` enumera as lacunas de cobertura e `docs/starter-decks.md` guarda o relatório.
- `tests/unit/scripts/harness.ts`: cenários da Main Phase por carta, com intents reais e scripts validados.
- `tests/unit/scripts/lot-393/`: Irelia - Graceful (desconto em custo escolhendo componente), Switcheroo (`swapMight`) e Symbol of the Solari (empate de combate com recall de todas as unidades, #367), com intents reais, alvos inválidos e determinismo.
- `tests/unit/scripts/starter-tokens.test.ts`: lote #104 (Recruit the Vanguard, Faithful Manufactor, Noxian Drummer, Confront, Pouty Poro, Sneaky Deckhand, Sai Scout): tokens com escolha de Location, Confront (replacement com janela do turno), Deflect e jogar num battlefield aberto (permissão `openOnly`, `src/lib/sim/engine/locations.ts`), com intents reais.
- `tests/unit/scripts/copy.test.ts`: cópias 446 de Reflection (#211): `copyFrom` na criação, `copyTraits` numa unidade já no board (inclusive via Reflexive Trigger com `playToken.bind`), identidade de token, status e keywords concedidas preservados, determinismo.
- `.github/workflows/ci.yml`: format, lint, typecheck, test, build e E2E.

## Regras de arquitetura já decididas

- Engine puro: sem React, Next, DB, `Math.random`, `Date`, `fetch`, storage. O ESLint (`eslint.config.mjs`) impõe; não use `eslint-disable`.
- Aleatoriedade só pelo RNG seedado em `GameState.rng`; bot usa seed própria (da partida, assento e `seq`).
- `EngineRules` (`src/lib/sim/engine/rules.ts`) em vez de registries globais: o resultado de um intent depende só do estado, do intent e desse contexto, nunca de ordem de import.
- Projeção por jogador: UI e bots só veem `projectState` do assento e os intents legais calculados pelo host, nunca o `GameState` completo.
- Carta nova = script novo na DSL (dado), não `if` novo no engine; o engine não importa `scripts`.
- Dependências só descem (ver Camadas); `engine`, `scripts`, `cards` não importam `ai`.
- Todo texto que o jogador vê (UI, log, erros, validação) é em inglês, com o vocabulário oficial do jogo em `DESIGN.md`. Comentários e docs internos podem ser em português.
- `DESIGN.md` é local e fica fora do git (`.git/info/exclude`): não o cite como se estivesse no repo nem o comite.
- Commits com mensagem de uma linha; antes de entregar: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`.
