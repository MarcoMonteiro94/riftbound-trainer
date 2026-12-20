# Opção C — Deck First

**Ideia**: começar pelo deck. A vitrine “Choose your deck” é o herói da página: cards com a arte
real do Legend, nome, meta, badge Legal/Not legal e chip “Selected”. Escolher o deck é 1 toque na
própria vitrine (sem botão “Change deck” nem picker separado); abaixo ficam “Match mode”
(Casual/Ranked) e o CTA, e “More ways to play” resume sala privada e watch em dois botões
secundários. É a opção mais “cartas como estrela”, ao custo de um passo extra para quem joga
sempre com o mesmo deck e de mais altura no celular.

Mockup: [`../mockups/option-c.html`](../mockups/option-c.html).

Screenshots (36 em [`../screenshots/option-c/`](../screenshots/option-c)):

- Desktop 1440×900 dark: [`home`](../screenshots/option-c/desktop-1440-dark-home.png),
  [`signed-in`](../screenshots/option-c/desktop-1440-dark-signed-in.png),
  [`deck`](../screenshots/option-c/desktop-1440-dark-deck.png),
  [`deck-invalid`](../screenshots/option-c/desktop-1440-dark-deck-invalid.png),
  [`casual-queue`](../screenshots/option-c/desktop-1440-dark-casual-queue.png),
  [`casual-hidden`](../screenshots/option-c/desktop-1440-dark-casual-hidden.png),
  [`ranked-locked`](../screenshots/option-c/desktop-1440-dark-ranked-locked.png),
  [`ranked-queue`](../screenshots/option-c/desktop-1440-dark-ranked-queue.png),
  [`private`](../screenshots/option-c/desktop-1440-dark-private.png),
  [`room`](../screenshots/option-c/desktop-1440-dark-room.png),
  [`join-error`](../screenshots/option-c/desktop-1440-dark-join-error.png),
  [`watch`](../screenshots/option-c/desktop-1440-dark-watch.png),
  [`in-match`](../screenshots/option-c/desktop-1440-dark-in-match.png),
  [`result`](../screenshots/option-c/desktop-1440-dark-result.png),
  [`error`](../screenshots/option-c/desktop-1440-dark-error.png),
  [`reconnect`](../screenshots/option-c/desktop-1440-dark-reconnect.png)
- Desktop light: [`home`](../screenshots/option-c/desktop-1440-light-home.png),
  [`casual-queue`](../screenshots/option-c/desktop-1440-light-casual-queue.png),
  [`ranked-locked`](../screenshots/option-c/desktop-1440-light-ranked-locked.png),
  [`result`](../screenshots/option-c/desktop-1440-light-result.png)
- Mobile 390×844 dark: [`home`](../screenshots/option-c/mobile-390-dark-home.png),
  [`deck`](../screenshots/option-c/mobile-390-dark-deck.png),
  [`deck-invalid`](../screenshots/option-c/mobile-390-dark-deck-invalid.png),
  [`casual-queue`](../screenshots/option-c/mobile-390-dark-casual-queue.png),
  [`casual-hidden`](../screenshots/option-c/mobile-390-dark-casual-hidden.png),
  [`ranked-locked`](../screenshots/option-c/mobile-390-dark-ranked-locked.png),
  [`ranked-queue`](../screenshots/option-c/mobile-390-dark-ranked-queue.png),
  [`private`](../screenshots/option-c/mobile-390-dark-private.png),
  [`room`](../screenshots/option-c/mobile-390-dark-room.png),
  [`watch`](../screenshots/option-c/mobile-390-dark-watch.png),
  [`result`](../screenshots/option-c/mobile-390-dark-result.png),
  [`reconnect`](../screenshots/option-c/mobile-390-dark-reconnect.png)
- Mobile light: [`home`](../screenshots/option-c/mobile-390-light-home.png),
  [`casual-queue`](../screenshots/option-c/mobile-390-light-casual-queue.png)
- Paisagem 844×390 dark: [`home`](../screenshots/option-c/landscape-844-dark-home.png),
  [`casual-queue`](../screenshots/option-c/landscape-844-dark-casual-queue.png)

## Anatomia e comportamento

- **Vitrine “Choose your deck”** (painel com título mono + hint “Starters and saved decks”; no
  estado `deck` o hint vira “Select a deck for your match.”): 4 `role="radio"` em
  `role="radiogroup"`, grade 4 colunas no desktop e 2×2 no celular (card vira linha compacta com
  arte 34×47). Cada card tem arte 52×72 no desktop, nome em Archivo, meta “Starter deck”/“Saved
  deck · Legend”, badge Legal/Not legal e chip **Selected** (contorno 2 px dourado + fundo
  gold-soft + chip, então o selecionado não depende só de cor). Hover só escurece borda.
- **Deck inválido**: selecionar “Budget Aggro” mostra o badge vermelho “Not legal”, o card fica
  selecionado e o bloco `.picker-issues` aparece sob a vitrine (“This deck isn't legal.”, lista
  com “The Main Deck has 38 cards with the Chosen Champion; the minimum is 40.”, “Fix in deck
  editor”); o CTA “Find Casual match” fica desabilitado (“Fix this deck before playing.”) com
  `aria-describedby="deck-issues"`. Escolher um card legal esconde as issues e reabilita o CTA.
- **Painel “Match mode”**: os mesmos tiles Casual/Ranked (radios, contorno dourado, contas
  guest/logado) da Opção A. No desktop os tiles e a coluna do CTA ficam lado a lado
  (`.play-row`); no celular empilham com o CTA dourado em largura total. Estado `ranked-locked`
  (guest): tiles + aviso `.notice-gold` “Ranked needs an account” com **Sign in to play Ranked**
  primário + **Play Casual instead**, sem botão Find.
- **“More ways to play”**: painel curto com título visível (corrige o `aria-label` sem título do
  hub atual) e dois botões secundários **Private room** e **Watch a match** que abrem as views
  completas de `private`/`watch`. Não há formulário inline no home; o join por código fica na
  view `private` (2 cliques para entrar por código).
- **Fila**: quando há busca ativa, a vitrine dá lugar ao painel “Find a match” com o mesmo
  `QueuePanel`/`QueueBar` da Opção A (status vivo, timer, Hide, Cancel, reconexão, erro com
  Retry). No estado oculto a página fica só com a barra da fila + “More ways to play”.
- **Views secundárias** (`private`, `room`, `join-error`, `watch`, `in-match`, `result`): iguais
  às da Opção A (mesmos testids, foco, ARIA e estados).

## Medidas observadas

- Desktop 1440×900: 0 scroll vertical em todos os 16 estados (`home` hub 639 px; `deck-invalid`
  757 px; `ranked-locked` 763 px). Contraste mínimo 5.23:1 dark / 4.51:1 light; 0 alvos < 44 px;
  0 overflow horizontal; 0 texto cortado; 1 dourado por página.
- Mobile 390×844: `home`/`deck` 947 px (103 px de rolagem), `casual-queue`/`ranked-queue` e
  `reconnect` cabem em **844 px (0 px)**; `deck-invalid` 1064 (220 px), `ranked-locked` 1066
  (222 px), `private` 1182 (338 px), `room` 899 (55 px). Sem overflow horizontal.
- Paisagem 844×390: home 768 (378 px de rolagem), fila 651 (261 px); sem overflow horizontal.

## Prós, contras e quando escolher

- **Prós**: arte dos Legends em destaque (cards como estrela); trocar de deck é 1 toque e o
  estado inválido é imediato e explicado na própria vitrine; “More ways to play” tem título
  visível e poucos botões; a fila oculta limpa a página.
- **Contras**: adiciona um passo a quem sempre joga com o mesmo deck (o deck já está selecionado,
  mas a vitrine ocupa o topo); o hub do celular rola ~103 px no home e ~220 px no ranked
  bloqueado/deck inválido; entrar por código exige abrir a view private; a vitrine 2×2 cresce
  quando houver muitos decks salvos (precisa de paginação/limite ou scroll interno na implementação).
- **Esforço**: médio (vitrine responsiva, estado inválido inline, encaixe do picker do lobby
  reusando os mesmos cards).
- **Escolher se**: o produto quiser destacar a coleção/arte e o deck como ponto de partida, com
  poucos decks salvos por pessoa. Para “encontrar jogo rápido”, a Opção A continua mais direta.

## Aceite se for escolhida

- Vitrine com `role="radiogroup"`, cards selecionáveis por clique/teclado, contorno 2 px +
  chip Selected; grade 4 colunas no desktop e 2×2 no celular; limite/paginação definido se a
  lista de decks salvos passar de 4–6 cards.
- Deck inválido: issues visíveis + “Fix in deck editor” + CTA desabilitado com
  `aria-describedby`; trocar para deck legal limpa issues e habilita o CTA.
- Fila/erro/reconexão/ranked bloqueado/room/result com o mesmo contrato de ARIA, foco e
  testids da Opção A.
- Sem overflow horizontal, alvos ≥ 44 px, AA dark/light, 0 scroll vertical no desktop 1440×900;
  E2E cobre vitrine (legal → inválido → legal), ranked bloqueado, fila e sala por código.
