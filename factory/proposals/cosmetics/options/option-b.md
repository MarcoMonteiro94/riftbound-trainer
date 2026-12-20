# Opção B — Deck-first Art Studio

**Ideia**: um único lugar para tudo — o **editor de deck**. O perfil continua mostrando o
resumo e o CTA de bloqueio (guest/free), mas o trabalho de personalizar acontece nas abas do
editor: **Cards** (conteúdo), **Art** (alt art por carta, com preview/zoom/reset) e **Table**
(playmat + card back). O primário **Save deck** grava o conjunto (deck + alt art + table style),
o que dá identidade por deck (“meu deck de torneio usa X”) ao custo de um loadout por deck e de
mais passos para trocar de deck.

Mockup: [`../mockups/option-b.html`](../mockups/option-b.html). Screenshots (36 em
[`../screenshots/option-b/`](../screenshots/option-b)).

## Anatomia e diferenças

- **Cromo igual à Opção A** (tokens, `SiteShell`, tipografia, contas) — a diferença é o mapa de
  navegação. No perfil premium, um callout “Alt art and table style are edited in the deck
  editor, ready for the next match.” + **Open deck editor** (e o card “Alt art in decks” aponta
  para o editor). Guest/free mantêm o mesmo cartão de bloqueio e previews.
- **Editor de deck como estúdio**: cabeçalho com `h1` Edit deck, deck “Spellstorm Control”,
  Legal, badge “1 alternate art”, **Save deck** primário único, **Play** secundário e abas
  `Cards | Art | Table` (`role="tablist"`, `aria-selected`).
  - **Cards** (`deck-editor`): lista de cartas com ação **Art** por linha; à direita o resumo
    “Card art” com thumb Alternate art/PR 036a, contagem e **Edit Vi - Destructive art**.
  - **Art** (`altart-select`, `altart-no-alt`, `altart-zoom`, `altart-reset`): o painel de arte
    ocupa a coluna direita do layout do editor (mesma anatomia da Opção A: radios de impressão,
    preview grande, Zoom/Use default/Reset alt arts/Done, estado sem alternativa, dialogs de
    zoom e reset com fundo `inert`). A linha selecionada fica destacada; o salvamento é o mesmo
    **Save deck** do cabeçalho (status `role="status"` “Deck saved.”).
  - **Table** (`playmats`, `cardbacks`, `save-error`): o picker vira o conteúdo da aba, com
    sub-abas `Playmat | Card back` no topo do cartão de opções, preview sticky e grade de 7
    tiles. Sem “Save changes” próprio: o **Save deck** do cabeçalho aplica playmat + card back +
    alt art juntos; **Reset to default** escolhe Archive Gold no draft; em `save-error` o alerta
    fica no corpo e o Save deck do cabeçalho funciona como retry (limpa o erro, salva a seleção
    preservada e mostra “Deck saved.”).
- **Mesa**: idêntica à Opção A nos boards de prática, online e espectador (mesmos cosméticos,
  labels genéricos, open-hand do espectador, 0 scroll).
- **Estados**: mesmos 16; `saved` continua sendo o perfil com “Cosmetics saved.”; os pickers da
  Opção B mostram “Deck saved.” no cabeçalho e “Saved” no preview.

## Trade-offs

- **Prós**: uma superfície só; alt art e mesa do deck salvam juntos (útil para quem tem vários
  decks com identidades diferentes); menos rotas novas na conta.
- **Contras**: o loadout passa a depender do deck (schema/migração e “usar default da conta”
  necessários); trocar de deck fica mais lento; o usuário precisa entender que “Save deck”
  também salva cosméticos; a aba Table exige um sub-picker para duas listas.
- **Recomendação**: não é a escolhida porque a issue pede playmat/card back + alt art no deck;
  a Opção A mantém loadout na conta (vale para qualquer deck) e alt art no editor, sem acoplar
  o schema de cosméticos ao de deck. A Opção B é a alternativa se o produto decidir que cada
  deck deve ter playmat/verso próprios.

## Medições e aceite

Mesmo crivo da Opção A via `tools/capture.mjs`: 36 páginas, 0 problemas, 0 alvos < 44 px, 0
texto cortado, 0 overflow X, contraste mínimo **4.53:1** (AA), boards com **0 scroll** em
1440×900/390×844/844×390, interações (incluindo abas Cards/Art/Table, salvar com Save deck,
retry) verificadas sem erros, reduced motion desligado e privacidade das ocultas sem vazamento.
