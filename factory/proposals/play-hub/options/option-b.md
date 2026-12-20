# Opção B — Two Lanes

**Ideia**: dividir o hub em duas raias no desktop — a principal (“Find a match”) e a lateral
“With a friend” (Private room + Watch). No celular e na paisagem (< 980 px), um seletor
segmentado **Play / Private / Watch** mostra uma raia por vez, deixando o home e a fila curtos
(0 px de rolagem no 390×844). É a opção mais compacta no desktop, mas dá o mesmo peso visual a
“jogar com estranho” e “jogar com amigo”.

Mockup: [`../mockups/option-b.html`](../mockups/option-b.html).

Screenshots (36 em [`../screenshots/option-b/`](../screenshots/option-b)):

- Desktop 1440×900 dark: [`home`](../screenshots/option-b/desktop-1440-dark-home.png),
  [`signed-in`](../screenshots/option-b/desktop-1440-dark-signed-in.png),
  [`deck`](../screenshots/option-b/desktop-1440-dark-deck.png),
  [`deck-invalid`](../screenshots/option-b/desktop-1440-dark-deck-invalid.png),
  [`casual-queue`](../screenshots/option-b/desktop-1440-dark-casual-queue.png),
  [`casual-hidden`](../screenshots/option-b/desktop-1440-dark-casual-hidden.png),
  [`ranked-locked`](../screenshots/option-b/desktop-1440-dark-ranked-locked.png),
  [`ranked-queue`](../screenshots/option-b/desktop-1440-dark-ranked-queue.png),
  [`private`](../screenshots/option-b/desktop-1440-dark-private.png),
  [`room`](../screenshots/option-b/desktop-1440-dark-room.png),
  [`join-error`](../screenshots/option-b/desktop-1440-dark-join-error.png),
  [`watch`](../screenshots/option-b/desktop-1440-dark-watch.png),
  [`in-match`](../screenshots/option-b/desktop-1440-dark-in-match.png),
  [`result`](../screenshots/option-b/desktop-1440-dark-result.png),
  [`error`](../screenshots/option-b/desktop-1440-dark-error.png),
  [`reconnect`](../screenshots/option-b/desktop-1440-dark-reconnect.png)
- Desktop light: [`home`](../screenshots/option-b/desktop-1440-light-home.png),
  [`casual-queue`](../screenshots/option-b/desktop-1440-light-casual-queue.png),
  [`ranked-locked`](../screenshots/option-b/desktop-1440-light-ranked-locked.png),
  [`result`](../screenshots/option-b/desktop-1440-light-result.png)
- Mobile 390×844 dark: [`home`](../screenshots/option-b/mobile-390-dark-home.png),
  [`deck`](../screenshots/option-b/mobile-390-dark-deck.png),
  [`deck-invalid`](../screenshots/option-b/mobile-390-dark-deck-invalid.png),
  [`casual-queue`](../screenshots/option-b/mobile-390-dark-casual-queue.png),
  [`casual-hidden`](../screenshots/option-b/mobile-390-dark-casual-hidden.png),
  [`ranked-locked`](../screenshots/option-b/mobile-390-dark-ranked-locked.png),
  [`ranked-queue`](../screenshots/option-b/mobile-390-dark-ranked-queue.png),
  [`private`](../screenshots/option-b/mobile-390-dark-private.png),
  [`room`](../screenshots/option-b/mobile-390-dark-room.png),
  [`watch`](../screenshots/option-b/mobile-390-dark-watch.png),
  [`result`](../screenshots/option-b/mobile-390-dark-result.png),
  [`reconnect`](../screenshots/option-b/mobile-390-dark-reconnect.png)
- Mobile light: [`home`](../screenshots/option-b/mobile-390-light-home.png),
  [`casual-queue`](../screenshots/option-b/mobile-390-light-casual-queue.png)
- Paisagem 844×390 dark: [`home`](../screenshots/option-b/landscape-844-dark-home.png),
  [`casual-queue`](../screenshots/option-b/landscape-844-dark-casual-queue.png)

## Anatomia e comportamento

- **Cabeçalho, conta, deck row, tiles Casual/Ranked, picker, fila, barra oculta, ranked
  bloqueado, erro e reconexão**: exatamente os mesmos componentes e regras da Opção A
  (`OnlineDeckPicker`, `MatchModeChoice`, `QueuePanel`, `QueueBar`), só que a raia de busca fica
  à esquerda. A fila continua substituindo o conteúdo do cartão de busca; o estado oculto troca
  a raia Play por um aviso “Search hidden” (“Your search keeps running in the bar above. Show it
  to see the timer, or cancel it there.”) e mantém a barra no topo do fluxo.
- **Raia lateral “With a friend”** (desktop ≥ 980 px): cartão com título mono “With a friend”,
  seções separadas por divisória:
  - “Private room” (h3): texto curto, botão secundário **Create a room** (abre a view `private`
    com o formulário completo), form inline de Room code + **Join room** secundário, erro inline.
  - “Watch a match” (h3): texto curto, form inline de Room code + **Watch** secundário, erro
    inline.
- **Abas no mobile/paisagem (< 980 px)**: `.lane-tabs` é um `tablist` segmentado de 3 botões
  (44 px) **Play / Private / Watch**, com `aria-selected` e borda dourada no ativo. A raia Play
  (cartão de busca/fila) só aparece na aba Play; a raia lateral mostra a seção Private ou Watch
  conforme a aba. A aba Play é o padrão. O clique nas abas preserva o foco no botão da aba.
  Teste de interação cobre: Private → mostra Create/Join e esconde Find; Watch → mostra o form
  de watch e esconde Private; Play → volta ao Find.
- **Views secundárias** (`private`, `room`, `join-error`, `watch`, `in-match`, `result`): as
  mesmas da Opção A, com o mesmo contrato de foco/ARIA e os mesmos componentes.

## Medidas observadas

- Desktop 1440×900: 0 scroll vertical em todos os 16 estados; hub da Opção B é o mais curto
  (`home` 523 px; `deck-invalid` 558 px). Contraste mínimo 5.23:1 dark / 4.51:1 light;
  0 alvos < 44 px; 0 overflow horizontal; 0 texto cortado.
- Mobile 390×844: `home`, `casual-queue`, `ranked-locked` e `reconnect` cabem em **844 px
  (0 px de rolagem)** graças às abas; `deck-invalid` rola 67 px; `private`/`room` iguais à
  Opção A (338/55 px). Sem overflow horizontal.
- Paisagem 844×390: a opção mais curta (home 601 px, fila 598 px; 211/208 px de rolagem, sem
  overflow horizontal).

## Prós, contras e quando escolher

- **Prós**: melhor uso da largura de desktop; sala privada e watch ficam visíveis sem rolar;
  abas mobile deixam cada objetivo curto e reduzem o scroll; poucos componentes novos em relação
  à A.
- **Contras**: duas raias de peso parecido diluem o fluxo central (“escolher deck e entrar em
  Casual/Ranked”); no mobile private/watch ganham um toque extra e um estado de aba a mais
  (mais combinções para E2E); o estado oculto da fila deixa um aviso na raia Play para explicar
  onde a fila está.
- **Esforço**: médio (grade de duas raias + abas por lane + encaixe da view privada).
- **Escolher se**: o time quiser priorizar o desktop e tratar “sala privada” como caminho tão
  importante quanto matchmaking, aceitando abas no mobile. Pela issue (clareza do fluxo central
  de encontrar jogo), a Opção A continua à frente.

## Aceite se for escolhida

- Grade 1.5fr/1fr em ≥ 980 px; `tablist` Play/Private/Watch em < 980 px com `aria-selected`,
  foco preservado e só a lane ativa visível.
- Estados compartilhados com a Opção A (mesmos testids/semântica de fila, erro, reconexão, deck,
  ranked bloqueado); barra da fila permanece visível ao trocar de aba/lane enquanto oculta.
- Sem overflow horizontal, alvos ≥ 44 px, AA dark/light, desktop sem scroll vertical no 1440×900.
- E2E cobre abas mobile (Play/Private/Watch), além dos fluxos de fila/sala/código/rematch.
