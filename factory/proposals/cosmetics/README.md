# #1015 — Cosméticos premium: alt art oficial no deck, playmat e card back (proposta + pack de assets)

Estudo de craft (exploração de design). **Nenhum código de produção foi alterado neste PR:** só
documentos, mockups HTML estáticos, pack de assets SVG original, ferramenta de captura, auditoria
e evidências dentro de `factory/proposals/cosmetics/`.

- Galeria navegável: [`mockups/index.html`](./mockups/index.html)
- Opção A — Wardrobe na conta (recomendada): [`mockups/option-a.html`](./mockups/option-a.html)
- Opção B — Deck-first Art Studio: [`mockups/option-b.html`](./mockups/option-b.html)
- Opção C — Live preview drawer: [`mockups/option-c.html`](./mockups/option-c.html)
- Detalhe por opção: [`options/option-a.md`](./options/option-a.md),
  [`options/option-b.md`](./options/option-b.md), [`options/option-c.md`](./options/option-c.md)
- Regras visuais de alt art oficial: [`alt-art-rules.md`](./alt-art-rules.md)
- Auditoria do código atual (onde plugar): [`audit.md`](./audit.md) e
  [`audit/catalog-stats.json`](./audit/catalog-stats.json)
- Pack de assets "nosso": [`assets/manifest.json`](./assets/manifest.json),
  [`assets/README.md`](./assets/README.md), 7 playmats (dark+light = 14 SVGs) em
  [`assets/playmats/`](./assets/playmats/) e 7 card backs em
  [`assets/cardbacks/`](./assets/cardbacks/)
- Evidências de craft (texto): [`evidence.md`](./evidence.md); dados brutos em
  [`evidence/audit.json`](./evidence/audit.json) e
  [`evidence/summary.json`](./evidence/summary.json); 108 snapshots ARIA em
  [`evidence/aria/`](./evidence/aria/)
- Screenshots (108 PNGs, 36 por opção): [`screenshots/`](./screenshots/) — desktop 1440×900
  dark+light, mobile 390×844 dark+light, paisagem 844×390 dark
- Ferramentas reproduzíveis: [`tools/build-assets.mjs`](./tools/build-assets.mjs),
  [`tools/catalog-audit.mjs`](./tools/catalog-audit.mjs) e
  [`tools/capture.mjs`](./tools/capture.mjs)

Dentro de um mockup, o botão **“Proposal demo”** troca entre os 16 estados, opção (A/B/C) e tema
claro/escuro. `?state=<state>&theme=light&capture=1` abre um estado direto sem controles de
revisão. “Sign in”, “Get Premium” e o botão “Art” de cartas sem alternativa são inertes/simulados
neste estudo: **não há auth nem pagamento**; o flag `premium` é o contrato do #1003.

## Recomendação curta

**Opção A — Wardrobe na conta**, com escolhas conservadoras:

1. **Onde ficam os cosméticos**: numa entrada **Cosmetics** no menu de conta/perfil (no mockup,
   `You › Cosmetics`). A base atual já tem as contas do #1003/#1006: `src/lib/auth/profile.ts`
   (`premium` de `profiles.premium`, flag manual), o chip/badge de conta no `SiteShell`
   (`src/components/shell/SiteShell.tsx`) e a `AccountScreen` em `/login`
   (`src/app/login/account-screen.tsx`); a implementação adiciona a entrada Cosmetics ao lado
   dessa conta (rota nova ou seção na `AccountScreen`, linkada do `SiteShell`/tab “You”), sem
   criar outro chrome. O resumo
   mostra os três blocos (Playmat, Card back, Alt art in decks) com thumbnails reais, chip
   `Premium`, preview “On the table” com mini mesa e **Reset cosmetics**. **Alt art mora no
   editor de deck**: cada linha do deck ganha uma ação **Art** (`Card art for <nome>`) que abre
   um painel com as impressões oficiais da carta (preview grande, zoom/comparar, “Use default
   printing”, “Reset alt arts”, estado “No alternate art” para carta de impressão única).
2. **Bloqueio claro para guest/free**: guest vê “Cosmetics are a Premium feature” com CTA
   primário **Sign in** (→ `/login` em produção) + aviso de que prática/decks/casual funcionam
   sem conta; conta free vê “Premium isn't active on this account” com **Get Premium** e a nota
   de que durante o preview o Premium é habilitado manualmente (sem billing; o clique só mostra
   um status inline, nunca um checkout falso). Os três blocos aparecem como previews bloqueados
   (sem controles selecionáveis) para o valor ficar visível.
3. **Salvar, resetar e feedback**: pickers guardam uma seleção em draft; **Save changes** (ou
   **Save deck** no fluxo da Opção B) é a única ação dourada do ecrã e aplica de forma atômica;
   “Unsaved” aparece enquanto draft ≠ salvo; “Reset to default” seleciona Archive Gold no draft;
   o perfil tem **Reset cosmetics** num dialog de confirmação (playmat + card back, sem tocar em
   alt arts) e o editor tem **Reset alt arts** (volta todas as cartas do deck à impressão
   principal, preservando loadout). Feedback de salvo é `role="status"` (“Cosmetics saved.” /
   “Deck saved.”); falha de save mantém a seleção, mostra `role="alert"` e **Try again**.
4. **Alt art é full card oficial, sem recorte**: no catálogo cada carta tem uma `imageUrl`
   principal (#884) e impressões oficiais em `prints`; a implementação precisa resolver a arte
   de cada impressão (hoje não existe URL por impressão — ver [`audit.md`](./audit.md)). A
   carta do editor/preview/mesa usa a impressão escolhida do deck (5:7, full card) e mantém os
   overlays de custo/Might/dano exatamente como estão; nome/custo/Might impressos não são
   redesenhados nem cobertos por scrim. Biblioteca e detalhe seguem com a impressão principal
   como default; a escolha não altera legalidade, nomes, export/import nem o texto do deck.
   Regras completas em [`alt-art-rules.md`](./alt-art-rules.md).
5. **Coerência online**: o playmat é camada de fundo **do lado do assento** (o seu no seu lado,
   o do oponente no lado dele; no spectator os dois); o card back é a textura do deck/pilhas,
   facedown e mãos ocultas do dono. O oponente e o espectador veem os cosméticos por assento
   (playmat e textura do verso), **nunca a identidade de carta oculta**: o verso é só
   textura/verso geométrico, sem pista da carta; cartas ocultas continuam com label genérico
   (“Hidden card”) e `HIDDEN_DEF_ID`. O **espectador segue open-hand** (decisão #929: as duas
   mãos abertas; ver `spectator-table.tsx`/`session.ts`), então no estado `board-spectator` ele vê
   as mãos abertas de Player 1/Player 2, os dois playmats e os versos das pilhas/facedown — sem
   mudar a privacidade nem os testes de frames. Os cosméticos viajam no protocolo como enum
   fechado **por assento** (`p1`/`p2` → `playmat`, `cardback`), nunca por carta; fallback Archive
   Gold; `redact.ts` continua sem `config`/`deckLists`/defIds ocultos.
6. **Reuso antes de componente novo**: o mockup usa os tokens reais de `src/app/tokens.css`
   (copiados verbatim; nada de hex no componente), o cromo do `SiteShell` (sidebar 232 px, topbar
   54 px, tab bar 64 px no mobile, conta no rodapé), a arte oficial local do fixture
   `scripts/play/art/` (só na proposta) e a linguagem existente de `.btn`, `.chip`/`.badge`,
   `.card`, `CardImage`/`CardPreview` (5:7, landscape 7:5, `sizes` dobrado, fallback textual).
   Na implementação, extrair/estender: `CosmeticsSummary` + `CosmeticTile`, picker com
   `role="radiogroup"` e preview sticky, `CardArtPanel` (impressões + zoom dialog) e tokens de
   assento para mesa (`SeatCosmetics`, CSS custom props do playmat/card back). Nada de tema
   paralelo.

A Opção A cabe inteira em 1440×900 em todos os estados de perfil/pickers (0 scroll) e a mesa não
rola em 1440×900, 390×844 nem 844×390 (0 scroll em todos os boards, dark e light). O editor de
deck é uma página de trabalho longa (rola no desktop e no celular, como o editor real). No
celular o perfil/pickers/editor rolam verticalmente sem overflow horizontal; alvos ≥ 44 px,
contraste AA, foco dourado `:focus-visible`, `prefers-reduced-motion` desliga transições.

## Design brief (do `DESIGN.md`, arquivo local fora do git)

- **Público**: jogadores de Riftbound de aprendendo a competitivo, notebook e celular com o
  mesmo peso; a tarefa aqui é personalizar a mesa e o deck sem atrapalhar a leitura do jogo.
- **Voz**: UI em inglês com o vocabulário oficial (Battlefield, Base, Rune, Channel, Showdown,
  Focus, Might, Conquer, Hold; Deck, Legend, Chosen Champion, Printings, Alternate Art, Premium,
  Sign in, Card back, Playmat). Frases curtas, números em dígitos.
- **Mood**: ferramenta limpa com as cartas como estrela; toque temático só nos momentos fortes.
  Nunca SaaS genérico, slot-machine, neon gamer ou marca/UI oficial da Riot. Playmats e card backs
  são arte geométrica nossa, inspirada na identidade “Archive Workspace” e nos domínios
  Fury/Calm/Mind/Body/Chaos/Order + neutro, sem copiar arte ou símbolos de terceiros.
- **Tokens**: “Rune gold” (`--color-primary` #d6a446 dark / #875a13 light) sobre petróleo
  (`--color-bg` #0f171c dark / papel quente #f5f1e8 light); Archivo (display), Barlow (texto),
  JetBrains Mono (números/ids); domínios são tokens semânticos separados do acento.
- **Regras de interação**: um único primário dourado por ecrã; selecionado = outline 2 px
  `--color-primary` + tint; hover só escurece a borda (e só em `@media (hover: hover)`);
  pressionado um passo mais escuro; desabilitado com `--color-text-disabled`; foco dourado só em
  `:focus-visible`; sombra só em peças flutuantes (`--shadow`/`--shadow-strong`); alvo mínimo
  44 px; AA; motion curto, pulável, nunca bloqueia a jogada.
- **Layout**: páginas de conta/editor rolam; **mesa de jogo nunca rola** (desktop 1440×900,
  mobile 390×844, paisagem 844×390). O canvas de desktop mantém a proporção 1178×890 à esquerda
  do painel de 280 px; no mobile os rails (ferramentas no topo, pills na base; verticais em
  paisagem) ficam fora do fluxo de cartas.

## As três opções

|                    | **A · Wardrobe na conta** (recomendada)                                                                                                             | **B · Deck-first Art Studio**                                                                                       | **C · Live preview drawer**                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Onde ficam         | Cosméticos em `You › Cosmetics`; alt art em painel **Art** dentro do editor de deck.                                                                | Tudo no editor de deck, em abas **Cards / Art / Table**; perfil só resume e aponta para o editor.                   | Drawer lateral (bottom sheet no celular) aberto por cima do perfil/editor, com preview ao vivo.                            |
| Picker             | Preview sticky grande à esquerda + grade de 4 opções à direita; ações num cartão abaixo.                                                            | Seção da tab **Table** do editor; “Save deck” aplica playmat + card back + alt art juntos.                          | Drawer de 560 px (100vw/88dvh no celular) com preview + grade de 3 colunas; scrim fecha.                                   |
| Alt art            | Painel direito do editor com radios de impressões, preview grande, Zoom/Reset/Done; 1 primário (Save deck).                                         | Aba **Art** do editor com o mesmo painel e ações no cabeçalho do deck.                                              | Drawer de Art por cima do editor; modal de zoom/reset por cima.                                                            |
| Desktop 1440×900   | Perfil, playmats, cardbacks, saved/error e todos os boards: **0 scroll**. Editor: 1459 px (rola).                                                   | Idem; editor/pickers na página do deck.                                                                             | Idem; drawer não empurra o layout, scrim cobre o fundo (inert).                                                            |
| Mobile 390×844     | Sem overflow X; perfil/pickers/editor rolam na vertical; boards **0 scroll**.                                                                       | Idem.                                                                                                               | Drawer vira bottom sheet (max 88dvh); boards 0 scroll.                                                                     |
| Paisagem 844×390   | Boards 0 scroll; playmats rola na vertical (permitido fora da mesa).                                                                                | Idem.                                                                                                               | Idem.                                                                                                                      |
| Prós               | Fluxo mais curto e previsível; loadout é da conta (vale para qualquer deck); alt art junto do deck onde faz sentido; sem overlay no caminho normal. | Identidade por deck/“estúdio de arte”; trocar loadout junto do deck que vai jogar.                                  | Escolhe olhando um preview vivo sem sair do contexto; bom para quem edita e testa seguido.                                 |
| Contras / riscos   | Duas superfícies (conta para loadout, editor para alt art) que precisam de linguagem consistente.                                                   | Loadout por deck exige schema/“override” extra e deixa mais lento trocar de deck; salvar tudo junto pode confundir. | Overlay cobre a página, mais próximo de modal (o DESIGN.md evita modais no caminho); no celular compete com a altura útil. |
| Esforço (produção) | Baixo–médio (rota/área de conta + painel no editor + tokens de mesa).                                                                               | Médio (migração de schema do deck + UI de abas + protocolo por deck).                                               | Médio–alto (drawer acessível com foco/Esc + preview + padrão em duas telas).                                               |
| Contraste (mockup) | Dark+light: mínimo **4.53:1** — AA.                                                                                                                 | Idem (mesmos tokens).                                                                                               | Mínimo **4.82:1** — AA.                                                                                                    |
| Alvos / overflow   | 0 alvos < 44 px; 0 overflow X; 0 texto cortado; 0 erros de página.                                                                                  | Idem.                                                                                                               | Idem.                                                                                                                      |

### Opção A — Wardrobe na conta (recomendada)

Mockup: [`mockups/option-a.html`](../mockups/option-a.html). Screenshots (36 em
[`screenshots/option-a/`](./screenshots/option-a/)):

- Desktop 1440×900 dark: [`profile-guest`](./screenshots/option-a/desktop-1440-dark-profile-guest.png),
  [`profile-free`](./screenshots/option-a/desktop-1440-dark-profile-free.png),
  [`profile-premium`](./screenshots/option-a/desktop-1440-dark-profile-premium.png),
  [`playmats`](./screenshots/option-a/desktop-1440-dark-playmats.png),
  [`cardbacks`](./screenshots/option-a/desktop-1440-dark-cardbacks.png),
  [`deck-editor`](./screenshots/option-a/desktop-1440-dark-deck-editor.png),
  [`altart-select`](./screenshots/option-a/desktop-1440-dark-altart-select.png),
  [`altart-no-alt`](./screenshots/option-a/desktop-1440-dark-altart-no-alt.png),
  [`altart-zoom`](./screenshots/option-a/desktop-1440-dark-altart-zoom.png),
  [`altart-reset`](./screenshots/option-a/desktop-1440-dark-altart-reset.png),
  [`reset-loadout`](./screenshots/option-a/desktop-1440-dark-reset-loadout.png),
  [`saved`](./screenshots/option-a/desktop-1440-dark-saved.png),
  [`save-error`](./screenshots/option-a/desktop-1440-dark-save-error.png),
  [`board-practice`](./screenshots/option-a/desktop-1440-dark-board-practice.png),
  [`board-online`](./screenshots/option-a/desktop-1440-dark-board-online.png),
  [`board-spectator`](./screenshots/option-a/desktop-1440-dark-board-spectator.png)
- Desktop 1440×900 light: [`profile-premium`](./screenshots/option-a/desktop-1440-light-profile-premium.png),
  [`playmats`](./screenshots/option-a/desktop-1440-light-playmats.png),
  [`cardbacks`](./screenshots/option-a/desktop-1440-light-cardbacks.png),
  [`altart-select`](./screenshots/option-a/desktop-1440-light-altart-select.png),
  [`board-practice`](./screenshots/option-a/desktop-1440-light-board-practice.png),
  [`board-online`](./screenshots/option-a/desktop-1440-light-board-online.png)
- Mobile 390×844 dark: [`profile-guest`](./screenshots/option-a/mobile-390-dark-profile-guest.png),
  [`profile-premium`](./screenshots/option-a/mobile-390-dark-profile-premium.png),
  [`playmats`](./screenshots/option-a/mobile-390-dark-playmats.png),
  [`altart-select`](./screenshots/option-a/mobile-390-dark-altart-select.png),
  [`altart-no-alt`](./screenshots/option-a/mobile-390-dark-altart-no-alt.png),
  [`altart-reset`](./screenshots/option-a/mobile-390-dark-altart-reset.png),
  [`board-practice`](./screenshots/option-a/mobile-390-dark-board-practice.png),
  [`board-online`](./screenshots/option-a/mobile-390-dark-board-online.png)
- Mobile 390×844 light: [`profile-premium`](./screenshots/option-a/mobile-390-light-profile-premium.png),
  [`altart-select`](./screenshots/option-a/mobile-390-light-altart-select.png),
  [`board-practice`](./screenshots/option-a/mobile-390-light-board-practice.png)
- Paisagem 844×390 dark: [`playmats`](./screenshots/option-a/landscape-844-dark-playmats.png),
  [`board-practice`](./screenshots/option-a/landscape-844-dark-board-practice.png),
  [`board-online`](./screenshots/option-a/landscape-844-dark-board-online.png)

Anatomia, estados e aceite: [`options/option-a.md`](./options/option-a.md).

### Opção B — Deck-first Art Studio

Mockup: [`mockups/option-b.html`](../mockups/option-b.html). Mesmos 16 estados, mas perfil,
pickers e alt art vivem no editor de deck (`Edit deck` com abas `Cards / Art / Table`):
escolher playmat/card back é a tab **Table**, escolher arte é a tab **Art**, e o primário **Save
deck** grava o conjunto (playmat, card back, alt art) de uma vez. O perfil free/guest continua
com o bloqueio e os CTAs, e o perfil premium tem um callout “alt art e table style são editados
no editor de deck”. Prós: uma única superfície e loadout por deck; contras: exige override por
deck e mais passos para trocar de deck. Detalhes:
[`options/option-b.md`](./options/option-b.md).

### Opção C — Live preview drawer

Mockup: [`mockups/option-c.html`](../mockups/option-c.html). O perfil ganha o primário
**Customize cosmetics**; clicar abre um **drawer** (`role="dialog" aria-modal="true"`, 560 px no
desktop, bottom sheet de até 88dvh no celular) com preview + grade de opções e ações **Save
changes** / **Reset to default** / **Close**. No editor, a ação **Art** abre o mesmo drawer com
o seletor de impressões e um primário **Save deck**. O fundo fica inerte e sem testids
duplicados; Esc fecha, scrim fecha; foco vai para o diálogo. Prós: preview ao vivo e contexto
preservado; contras: overlay no caminho normal e mais cuidado de foco/altura no celular.
Detalhes: [`options/option-c.md`](./options/option-c.md).

## Estados cobertos (16) e mapa para o contrato

| Estado            | O que mostra                                                                                                                                                                                                                                                                   | ARIA / foco / ação principal                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profile-guest`   | Conta Guest; aviso “Cosmetics are a Premium feature”; CTA **Sign in**; 3 previews bloqueados (Playmat, Card back, Alt art).                                                                                                                                                    | `h1` Cosmetics; `account-chip[data-account=guest]`; CTA primário único; previews não interativos com chips “Premium” e `aria-label="Locked"`.                           |
| `profile-free`    | Conta Marco free; aviso “Premium isn't active on this account”; CTA **Get Premium** + nota de habilitação manual; clique mostra status inline (sem billing).                                                                                                                   | `account-chip[data-account=free]`; status `role="status"` após clique; CTA `aria-describedby`.                                                                          |
| `profile-premium` | Chip Premium; resumo com tiles Playmat/Card back/Alt art in decks; preview “On the table” (mat + verso); Reset cosmetics; ações Change/Customize/Open deck editor.                                                                                                             | `account-chip[data-account=premium]`; 0 ou 1 primário (só C tem Customize); mini preview `role="img"` com nome dos cosméticos.                                          |
| `playmats`        | Picker com preview grande sticky (mini mesa) + 7 opções em `role="radiogroup"` (Archive Gold default → Fury/Calm/Mind/Body/Chaos/Order), chip Unsaved/Saved; Save changes / Reset to default / Back.                                                                           | Options `role="radio" aria-checked`; seleção por botão/Enter/Espaço; foco visível; Save primário único (em B é Save deck).                                              |
| `cardbacks`       | Picker de verso com preview grande (verso 5:7 + leque de versos) + 7 opções; texto de privacidade (“texture only”).                                                                                                                                                            | `role="radiogroup" aria-label="Card back"`; mesmos estados de dirty/saved/reset.                                                                                        |
| `deck-editor`     | Editor de deck (Spellstorm Control) com cabeçalho, chip Legal, badge “1 alternate art”, abas Cards/Art/Table (A/B), lista de cartas com ação **Art**, painel “Card art” resumido, Save deck primário.                                                                          | `h1` Edit deck; `role="tablist"`; linhas com `data-selected`; botão Art com nome acessível “Card art for <carta>”; Save deck único primário.                            |
| `altart-select`   | Painel **Card art — Vi - Destructive** com 2 impressões oficiais: Default printing (OGN 036) e Alternate art (PR 036a · Promo), preview grande + fatos, Zoom / Use default printing / Reset alt arts / Done; linha selecionada; chip “Alternate art”.                          | `role="radiogroup"` de impressões; `aria-checked`; preview `role="img"` com nome+impressão; painel 2 colunas no desktop/1 no celular; 1 primário (Save deck).           |
| `altart-no-alt`   | Painel **Card art — Traveling Merchant** com preview e bloco “No alternate art”: uma única impressão oficial (OGN 185), sempre default; sem radios.                                                                                                                            | `no-alt-note` textual; nenhum option de impressão; Done/Close em 44 px.                                                                                                 |
| `altart-zoom`     | Dialog de comparação full card lado a lado (Default OGN 036 × Alternate art PR 036a), zoom −/+ com nível `role="status" aria-live="polite"` (80–140%), “Full card · 5:7”, Close + **Use alternate art** primário.                                                              | `role="dialog" aria-modal="true"`; Close com autofoco; Esc fecha; fundo inert; 1 primário no diálogo; sem recorte (full card 5:7).                                      |
| `altart-reset`    | Dialog “Reset alternate arts?”: todas as cartas do deck voltam à impressão default; playmat/card back não mudam; Cancel + **Reset alt arts** (danger, não dourado).                                                                                                            | Dialog modal; Cancel com autofoco; Esc/Cancel fecham; confirmação mostra status `role="status"` e remove o badge de contagem.                                           |
| `reset-loadout`   | Dialog “Reset cosmetics to defaults?”: playmat e card back voltam a Archive Gold; alt art não muda; Cancel + **Reset cosmetics** (danger).                                                                                                                                     | Dialog modal; Cancel autofoco; confirmação volta ao perfil com `saved-status` “Cosmetics reset to defaults.” e tiles Archive Gold.                                      |
| `saved`           | Perfil premium após salvar: banner `saved-status` “Cosmetics saved.” (ou reset), tiles atualizados para Calm Tide/Mind Lattice.                                                                                                                                                | Status `role="status"`; foco não preso; primário ausente ou único.                                                                                                      |
| `save-error`      | Picker de playmat com a seleção preservada, alerta `role="alert"` “Couldn't save your selection. Check your connection and try again.” e **Try again** primário.                                                                                                               | Alerta `role="alert"`; botão “Try again”; em B o Save deck do cabeçalho é o retry (1 primário).                                                                         |
| `board-practice`  | Mesa de prática contra Bot com playmat Fury Ember no seu lado, Archive Gold no lado do Bot, card back Chaos Prism no seu deck, verso default na mão oculta do bot, facedown como verso, mão sua aberta com 5 cartas, 3 battlefields, painel de log (desktop) / rails (mobile). | `main` + `h1` sr-only; regiões por assento; playmats/versos `role="img"` com labels genéricos; cartas ocultas sem nome; 1 primário End Turn (rail no mobile); 0 scroll. |
| `board-online`    | Mesa online contra Bia: seu playmat Fury + verso Chaos no seu lado/deck; playmat Calm Tide + verso Mind Lattice no lado dela e na mão oculta/deck dela; log com Bia; sem Undo/Redo.                                                                                            | Mesmos invariantes; oponente e cosméticos por assento; `data-playmat`/`data-cardback` nos elementos; 1 primário End Turn; 0 scroll.                                     |
| `board-spectator` | Espectador (open-hand #929): Player 1/Player 2 com as duas mãos abertas, os dois playmats (Fury/Calm), versos Chaos/Mind nas pilhas/facedown, “Watching · Read-only”, sem End Turn/Undo.                                                                                       | `h1` sr-only; regiões “Player 1 side”/“Player 2 side”; ambos os playmats e mãos visíveis; facedown só como verso; 0 primário; 0 scroll.                                 |

### Teclado, foco e acessibilidade

- Tudo é botão/radio/link nativo; pickers usam `role="radiogroup"` com `role="radio"` +
  `aria-checked`; dialogs usam `role="dialog" aria-modal="true"`, `aria-labelledby`, autofoco no
  Cancel/Close, fundo `inert` (nas Opções A/B/C) e Esc fecha. Drawer da Opção C tem `inert` no
  fundo, scrim clicável, foco no diálogo e fechamento por Close/Esc; no celular vira bottom
  sheet de até 88dvh.
- O anel dourado `--color-focus` aparece só em `:focus-visible`. Todos os alvos medem ≥ 44×44 px
  (incluindo ícones de 44 px, botões Art, opções de picker, botões de zoom, rails e cartas da
  mão; cards de mesa não interativos são `role="img"`).
- Regiões vivas: `saved-status`, `deck-status`, `premium-info` e `zoom-level` são
  `role="status"`/`aria-live="polite"`; `save-error` é `role="alert"`. `prefers-reduced-motion`
  desliga transições (verificado em `evidence/audit.json`).
- Cores só por tokens; `[data-theme="light"] .chip-gold/.badge-gold` usa
  `--color-primary-pressed` (#6d4910) para manter AA sobre o tint dourado claro (4.53:1 mínimo
  medido em A/B, 4.82:1 em C).

## Pack de assets "nossos"

`assets/manifest.json` (version 1, issue 1015) define ids estáveis, nome, descrição, domínio,
`default` e arquivos (relativos a `assets/`):

- **Playmats** (7, cada um com variante dark + light, viewBox 1178×890):
  `playmat-archive-gold` (neutro/default), `playmat-fury`, `playmat-calm`, `playmat-mind`,
  `playmat-body`, `playmat-chaos`, `playmat-order`. Nomes: Archive Gold, Fury Ember, Calm Tide,
  Mind Lattice, Body Grove, Chaos Prism, Order Ledger Playmat.
- **Card backs** (7, viewBox 500×700): `cardback-archive-gold` (default), `cardback-fury`,
  `cardback-calm`, `cardback-mind`, `cardback-body`, `cardback-chaos`, `cardback-order`.
  Nomes: Archive Gold, Fury Ember, Calm Tide, Mind Lattice, Body Grove, Chaos Prism, Order
  Ledger Card Back.
- **Direitos**: arte geométrica original gerada por
  `factory/proposals/cosmetics/tools/build-assets.mjs`; nenhum logo, símbolo ou arte de
  terceiros; sem personagens/texto de carta; o card back é textura pura (não identifica carta).
- **Uso nos mockups**: todos os 14 playmats e 7 card backs aparecem nos pickers/previews e as
  telas de mesa usam `playmat-fury`, `playmat-calm`, `playmat-archive-gold`, `cardback-chaos`,
  `cardback-mind`, `cardback-archive-gold` via `background-image: url('../assets/...svg')`.
- **Regras de exibição**: playmat sempre como fundo do lado do assento (`background-size: cover`,
  sem animação, com overlay de contraste do tema para manter as cartas legíveis nos dois temas);
  card back sempre 5:7 (`aspect-ratio: 5 / 7`), no verso de pilhas/facedown/mãos ocultas do
  dono; em tema claro usa-se a variante `-light.svg` do playmat. Detalhes em
  [`assets/README.md`](./assets/README.md).

As artes oficiais de exemplo nos mockups (Vi - Destructive base e promo, Traveling Merchant,
etc.) vêm do fixture local já versionado em `scripts/play/art/` (usado pelos E2E real-play);
não são copiadas para o pack nem para a produção. As regras para exibir alt art oficial sem
quebrar custo/Might/nome estão em [`alt-art-rules.md`](./alt-art-rules.md).

## Evidências de craft (texto; nenhum PNG foi aberto)

`node factory/proposals/cosmetics/tools/capture.mjs` gerou 108 páginas (3 opções × 36) em
108 PNGs e 108 snapshots ARIA, com `evidence/summary.json.problems = []`:

- 0 alvos < 44 px em todas as 108 páginas; 0 texto cortado; 0 overflow horizontal; 0 erros de
  página; 0 overflow de board (`scrollNeededY = 0` em todos os boards 1440×900, 390×844,
  844×390, dark+light); todas as zonas-chave do board (`board-stage`, `board-canvas`,
  `opponent-side`, `battlefields`, `your-side`, `your-hand`, painel/rails/ferramentas) dentro do
  viewport.
- Contraste AA em todos os textos: mínimo **4.53:1** (A/B) e **4.82:1** (C).
- Interações verificadas nas 3 opções: demo (16 estados, troca de tema), free→Get Premium,
  guest bloqueado, playmat/cardback picker + reset default + save + status, save-error com
  retry mantendo seleção, reset cosmetics (cancelar/confirmar), deck editor → Art panel →
  selecionar default/alt, zoom −/+/Escape/fechar, Use alternate art, close/reopen, carta sem
  alternativa, reset alt arts, e anel de foco visível no Tab.
- Reduced motion: 0 elementos com animação/transição ativa com `prefers-reduced-motion`.
- Privacidade: em todos os boards, elementos `[data-hidden-card]` têm label genérico (“Hidden
  card”/“Facedown card”), nenhum contém nome de carta, e o `backgroundImage` de cada um usa o
  card back esperado do assento; `board-online` mostra o playmat/verso do oponente no lado
  dele, e `board-spectator` mostra mãos abertas + os dois playmats + versos.
- Medições e snapshots: [`evidence.md`](./evidence.md),
  [`evidence/audit.json`](./evidence/audit.json), [`evidence/summary.json`](./evidence/summary.json),
  [`evidence/aria/`](./evidence/aria/).

## Como reproduzir

```bash
# 1. gerar o pack de assets + manifesto
node factory/proposals/cosmetics/tools/build-assets.mjs

# 2. auditoria de catálogo (impressões, alternateArt, imagem por impressão)
node factory/proposals/cosmetics/tools/catalog-audit.mjs

# 3. mockups + 108 screenshots + 108 ARIA snapshots + audit/summary + interações
node factory/proposals/cosmetics/tools/capture.mjs

# abrir a galeria localmente (ou usar um servidor estático)
#   mockups/index.html
#   mockups/option-a.html?state=playmats&theme=light&capture=1
```

`capture.mjs` sai com código 0 quando `evidence/summary.json.problems` está vazio. Os PNGs são
para revisão humana; nenhum foi lido pelo modelo (a avaliação usou `ariaSnapshot`,
`getComputedStyle`, `getBoundingClientRect`, cálculo de contraste WCAG e cliques/teclado reais
no Chromium headless). A prova visual final fica para o review humano e o E2E Playwright na
implementação.

## Fora de escopo deste PR / próximos passos

- **Sem código de produção**: este PR entrega só `factory/proposals/cosmetics/` (docs, mockups,
  assets, ferramentas, evidências). A implementação vem em outro PR, com teste E2E Playwright no
  CI (perfil/pickers/alt art em 1440×900 e 390×844, mesa prática/online sem scroll, alvos 44 px,
  card back em carta oculta sem vazar nome, reset/zoom/teclado).
- **Auth/billing/premium**: as contas e o `profiles.premium` já existem na base (#1003/#1006:
  `src/lib/auth/profile.ts`, `src/lib/db/profiles.ts`, migration 0005); continuam sendo flag
  manual, sem billing. Este PR não toca auth/pagamento: os estados guest/free/premium são
  contrato de UI consumindo `viewer.premium` na implementação.
- **Arte por impressão**: o catálogo atual não guarda URL de arte por `CardPrint`; a
  implementação precisa adicionar isso (importador/schema) ou um resolvedor oficial, além de
  escolher quais impressões têm arte distinta (a flag `alternateArt` sozinha não cobre 222
  cartas com múltiplas impressões; ex.: Vi - Destructive promo).
- **Persistência de alt art e cosméticos**: schema/DB (`deck_cards`/`decks` ou mapa no
  `DeckList`), actions, draft local e protocolo online por assento; offline/PWA caching da arte
  escolhida.
- **Espectador open-hand (#929)**: preservado como está; o estudo só cobre como os cosméticos
  aparecem sem mudar a privacidade.
- **Assets licenciados**: o pack é geométrico original; nada de copiar arte/UI da Riot ou
  assets de terceiros.
