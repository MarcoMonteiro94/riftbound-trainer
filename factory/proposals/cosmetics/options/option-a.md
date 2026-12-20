# Opção A — Wardrobe na conta (recomendada)

**Ideia**: a personalização vive em **dois lugares que já existem no produto**, cada um no
contexto em que faz sentido. Playmat e card back são preferências da **conta** (valem para
qualquer deck e qualquer partida), então ficam em `You › Cosmetics`, com um resumo dos três
blocos, preview “On the table” e ações claras. **Alt art é por carta do deck**, então mora no
**editor de deck**: cada linha tem a ação **Art**, que abre um painel com as impressões oficiais
da carta, preview grande, zoom/comparar, default e reset. Nenhum modal no caminho normal: o
painel de alt art é uma coluna do editor e os pickers são uma página com preview sticky + grade
de opções; dialogs ficam só para confirmação de reset e para o zoom de comparação.

Mockup: [`../mockups/option-a.html`](../mockups/option-a.html). Screenshots (36 em
[`../screenshots/option-a/`](../screenshots/option-a)) listados no
[`README`](../README.md#opção-a--wardrobe-na-conta-recomendada).

## Anatomia visual

- **Cromo**: `SiteShell` (sidebar 232 px com Workspace + Account/Cosmetics; topbar 54 px com
  breadcrumb; tab bar de 5 slots com “You” ativo no mobile). A conta fica no rodapé da sidebar e
  no chip do cabeçalho da página (`Guest / Not signed in`, `Marco / Free account`, `Marco /
Premium active` + badge dourado `Premium`).
- **Cabeçalho da página**: kicker mono “You”, `h1` Archivo “Cosmetics” (34/40 px; 28/34 px no
  celular), lede curta e chip de conta à direita; no celular o chip quebra para a linha de
  baixo.
- **Bloqueio guest**: cartão `.notice-gold` com ícone de cadeado, título “Cosmetics are a
  Premium feature”, texto completo (“Sign in to check whether Premium is active on your
  account. Practice, decks and casual online play work without an account.”), primário **Sign
  in** e secundário **Back to profile**. Abaixo, `Premium cosmetics preview`: 3 tiles
  tracejados (Playmat, Card back, Alt art in decks) com miniaturas reais e chip de cadeado,
  sem controles selecionáveis — o valor aparece antes do CTA.
- **Bloqueio free**: mesmo cartão, título “Premium isn't active on this account”, texto “Cosmetics
  unlock with Premium. During preview, Premium is enabled manually on an account — billing isn't
  available yet.”, primário **Get Premium** (`aria-describedby` para a nota “Premium is checked
  from your account profile. No purchase is made from this screen.”) e secundário Back to
  profile. Clicar em Get Premium mostra abaixo um `role="status"` “Premium billing isn't
  available yet. Premium is enabled manually on your account during preview.” — nunca um
  checkout ou promessa falsa. Previews bloqueados iguais.
- **Perfil premium**: hero em duas colunas (`cosmetics-hero`). Esquerda, `.cosmetics-summary`:
  cabeçalho “Your table” + badge Premium; banner de salvamento (`saved-status`, `role="status"`)
  quando aplicável; `cosmetics-tiles` com Playmat (swatch 1178:890 + nome + descrição + botão
  **Change playmat**), Card back (swatch 5:7 + nome + descrição + **Change card back**) e Alt
  art in decks (ocupando a linha, chip “1 custom”, thumb do Vi alternate, texto “1 card uses
  alternate art in Spellstorm Control.” + **Open deck editor**); linha final **Reset cosmetics**
  (abre dialog) + hint “Playmat and card back save to your account. Alt art saves with its
  deck.” Direita, `.conversion-card`: “On the table” + preview da mini mesa com o playmat
  aplicado (duas linhas: You / Opponent · hidden hand) e o card back no deck/mão oculta, mais o
  hint de coerência online (o oponente vê o playmat no seu lado e só a textura do verso).
- **Picker de playmat** (`playmats`): voltar “Cosmetics” (44 px), cabeçalho “Playmat” +
  lede; `.picker-layout` em duas colunas. Esquerda, `.preview-panel` sticky: chip “Preview ·
  pending save” + nome da seleção, `.preview-stage.playmat-stage` com o SVG aplicado e uma
  mini mesa por cima (Opponent / Your side com 2 cartas + deck back), chips de domínio/“Dark +
  light” e descrição. Direita, `.picker-card`: `role="radiogroup"` com 7 tiles em 4 colunas no
  desktop (2 no celular); cada tile é `role="radio"` com `aria-checked`, thumb do playmat,
  nome, “Default ·” quando Archive Gold, e check dourado + outline 2 px no selecionado. Abaixo
  do layout, cartão de ações: **Save changes** (primário único), **Reset to default**
  (secundário, escolhe Archive Gold no draft) e slot de status/erro; hint “Saving keeps your
  previous selection until you confirm. The default is Archive Gold.”
- **Picker de card back** (`cardbacks`): mesma anatomia; thumb em mini-caixa escura (5:7) e
  preview grande com `.big-back` + leque de 3 versos; chip “Texture only” e texto “All hidden
  cards use the same texture. Nothing on the back identifies the card, its owner's hand or the
  deck order.”
- **Editor de deck** (`deck-editor`): back “Decks”, `h1` Edit deck, chip de conta, `.deck-head`
  com nome “Spellstorm Control”, meta “Annie - Dark Child”, badge Legal, badge dourado “1
  alternate art”, **Save deck** primário único e **Play** secundário; abas `Cards / Art /
Table` (`role="tablist"`, Art selecionada quando o painel está aberto). Layout em duas
  colunas: esquerda `.deck-contents` (Main Deck, Runes, Battlefields; cada linha com thumb da
  arte escolhida, nome, badge “Alternate art”/“Default printing”/“1 printing”, contagem e botão
  **Art** de 44 px com nome acessível “Card art for <carta>”); direita, o painel de arte.
  Fechado, mostra o resumo “Card art” com thumb do Vi alternate, chips Alternate art/PR 036a,
  contagem e **Edit Vi - Destructive art** + **Reset alt arts** (quando há alt art).
- **Painel de alt art** (`altart-select`): `.art-panel` com título “Card art — Vi -
  Destructive”, subtipo “Unit · Fury · 2 Energy · 3 Might”, botão X de fechar (44 px),
  `role="radiogroup"` de duas opções em cartões (`.art-option`): **Default printing** (OGN 036 ·
  Rare, badge Default) e **Alternate art** (PR 036a · Promo, badge dourado Alt art), cada uma
  com a arte full card 5:7; selecionada ganha outline 2 px + check. Abaixo, `.art-preview-big`
  com a arte selecionada em ~196 px, chips de impressão/5:7 e o texto “Full official card
  image: name, cost and Might stay in their printed places; the table overlays stay unchanged.”
  Ações: **Zoom**, **Use default printing** (desabilitado se já está no default), **Reset alt
  arts** e **Done** (todos 44 px; nenhum dourado — o primário da página continua Save deck).
- **Sem alternativa** (`altart-no-alt`): mesmo painel para “Traveling Merchant”, com bloco
  tracejado `no-alt`: preview full card, badge “No alternate art” e “Traveling Merchant has one
  official printing (OGN 185 · Common). It always uses the default printing.” Sem radios; só
  **Done**/X.
- **Zoom** (`altart-zoom`): dialog `role="dialog" aria-modal="true"` (720 px no desktop; no
  celular empilha as colunas), fundo `inert`. Duas colunas “Default · OGN 036” e “Alternate
  art · PR 036a” com viewport de 260 px e cartas full card 5:7 controladas por `--zoom-w`
  (80–140%, passo 15). Controles − / nível (`role="status" aria-live="polite"`, ex. “115%”) /
  - / chip “Full card · 5:7”; ações **Close** (autofoco) e **Use alternate art** (primário
    único). Esc/Close fecham; Use alternate art aplica a impressão ao deck e mostra
    `deck-status` “Alternate art saved to deck.”.
- **Reset de alt art** (`altart-reset`): dialog “Reset alternate arts?” explicando que toda
  carta de Spellstorm Control volta à impressão principal e que playmat/card back não mudam;
  Cancel (autofoco) + **Reset alt arts** em estilo danger (não dourado). Confirmar mostra
  `deck-status` “Alt arts reset to default printing.”, remove o badge de contagem e as linhas
  viram “Default printing”.
- **Reset de cosméticos** (`reset-loadout`): dialog “Reset cosmetics to defaults?” com “Your
  playmat and card back return to Archive Gold. Alternate art in decks is not changed.”; Cancel
  - **Reset cosmetics** danger; confirmar volta ao perfil com `saved-status` “Cosmetics reset
    to defaults.” e tiles Archive Gold.
- **Salvo / erro** (`saved` / `save-error`): `saved` é o perfil premium com o banner de status
  e os tiles atualizados (Calm Tide / Mind Lattice); `save-error` é o picker de playmat com a
  seleção preservada, alerta `role="alert"` “Couldn't save your selection. Check your
  connection and try again.” e **Try again** primário.
- **Mesa** (`board-practice`, `board-online`, `board-spectator`): sem cromo de app no desktop
  (canvas + painel de 280 px), rails no mobile/paisagem. Playmat como camada de fundo de cada
  lado (`.side .mat`), com Véu do tema para leitura; labels de playmat “Your playmat” /
  “Bot playmat” / “Bia playmat” / “Player 1 playmat”. Card back nos `.pile-back` (Main Deck e
  Rune Deck), nos `.hand-back` ocultos (mão do oponente nas partidas normais) e no facedown
  (`role="img" aria-label="Facedown card"`), todos com label genérico e sem nome de carta. Mesa
  de prática mostra seu Fury/Chaos e o Bot default Archive Gold; online mostra Fury/Chaos no seu
  lado e Calm/Mind no lado da Bia (log com Bia); spectator mostra Player 1/Player 2, as duas
  mãos abertas (#929), os dois playmats e os versos das pilhas/facedown, sem primário e sem
  controles de ação. End Turn é o único primário em prática/online; Undo/Redo existem só em
  prática; rail mobile e painel desktop usam botões de 44 px com `aria-label`.

## Estados e critérios de aceite

Os 16 estados estão tabelados no [`README`](../README.md#estados-cobertos-16-e-mapa-para-o-contrato).
Para a Opção A, o aceite verificado por `tools/capture.mjs` em 36 páginas (1440×900 dark+light,
390×844 dark+light, 844×390 dark) foi:

- um `h1`, um `main`, no máximo um `.btn-primary` visível; nenhum controle de demo em `?capture=1`;
  0 erros de página; 0 testids duplicados;
- 0 alvos interativos < 44 px; 0 texto cortado; 0 overflow horizontal; contraste mínimo **4.53:1**
  (AA); 0 scroll vertical/horizontal nos boards nos três viewports; todas as zonas do board
  dentro do viewport;
- interações reais no Chromium: demo/tema, free→Get Premium status, guest bloqueado, pickers
  (seleção, preview, reset default, salvar, status), save-error→retry, reset cosmetics
  (cancelar/confirmar), editor→Art→default/alt→preview→zoom 100→115→100→Escape→Art panel
  preservado→Save deck→Use alternate art→status→close→no-alt→fechar, reset alt arts, e foco
  visível dourado no Tab; reduced motion sem transições.

## Contrato de implementação (produção)

- **Reusar**: tokens de `src/app/tokens.css`, cromo do `SiteShell`, `.btn/.chip/.badge/.card`,
  `CardImage` e `CardPreview` (5:7/7:5, `sizes` dobrado, fallback textual), `DomainGlyph`.
  Extrair `CosmeticsSummary`/`CosmeticTile`, `CosmeticPicker` (preview sticky + radiogroup),
  `CardArtPanel` (impressões + zoom/comparar) e um `ConfirmResetDialog` compartilhado. Nada de
  tema paralelo.
- **Dados**: `DeckList` ganha override opcional de impressão por carta (ou tabela/coluna jsonb
  no deck salvo), validado contra as impressões oficiais da carta; perfil ganha `playmat`/
  `cardback` (enum do manifesto) e gate `premium` do #1003. `validateDeck`, export/import e o
  texto do deck continuam por nome e não mudam.
- **Mesa**: `TableViewOptions` aceita `cosmetics` por assento e um resolvedor de arte por
  impressão (`cardName → artUrl`); `CardView.imageUrl`/`RuneView`/`RuneDeckView`/preview usam a
  arte resolvida. `Table`/`PlayerArea` recebem cosméticos do assento (playmat como background do
  lado, `.cardBack`/`.back`/facedown com `--cardback-tex` do dono). Carta oculta continua sem
  metadata de carta; o protocolo online leva cosméticos por assento (enums validados no
  servidor), com fallback Archive Gold.
- **Offline**: se o deck usar alt art, o pack PWA deve cachear a URL escolhida ou cair para a
  arte principal; playmat/card back SVGs entram no precache.
- **Testes da implementação**: unitários de seleção/validação/default #884, componente de
  picker/radiogroup/reset/zoom, `TableView` com resolvedor de arte/cosméticos, protocolo/reduct
  sem vazar; E2E Playwright em 1440×900 e 390×844 (perfil bloqueado/desbloqueado, picker salva
  e mostra status, alt art troca arte na linha/preview, zoom/reset, mesa prática e online sem
  scroll, 44 px, card back em oculta sem nome, spectator open-hand).
