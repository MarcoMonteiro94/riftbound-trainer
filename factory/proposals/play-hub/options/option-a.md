# Opção A — Match Finder (recomendada)

**Ideia**: um único cartão central conduz o fluxo mais comum — escolher o deck, escolher Casual
ou Ranked e encontrar oponente — sem sair da página. Sala privada, entrar por código e assistir
ficam logo abaixo, como dois cartões secundários claros. No celular, os mesmos elementos se
compactam em duas colunas (tiles de modo; cartões de sala/watch) e o picker de deck vira uma lista
de uma coluna. Nada de modal no caminho; a fila transforma o próprio cartão e pode ser escondida
numa barra no fluxo.

Mockup: [`../mockups/option-a.html`](../mockups/option-a.html).

Screenshots (36 em [`../screenshots/option-a/`](../screenshots/option-a)):

- Desktop 1440×900 dark: [`home`](../screenshots/option-a/desktop-1440-dark-home.png),
  [`signed-in`](../screenshots/option-a/desktop-1440-dark-signed-in.png),
  [`deck`](../screenshots/option-a/desktop-1440-dark-deck.png),
  [`deck-invalid`](../screenshots/option-a/desktop-1440-dark-deck-invalid.png),
  [`casual-queue`](../screenshots/option-a/desktop-1440-dark-casual-queue.png),
  [`casual-hidden`](../screenshots/option-a/desktop-1440-dark-casual-hidden.png),
  [`ranked-locked`](../screenshots/option-a/desktop-1440-dark-ranked-locked.png),
  [`ranked-queue`](../screenshots/option-a/desktop-1440-dark-ranked-queue.png),
  [`private`](../screenshots/option-a/desktop-1440-dark-private.png),
  [`room`](../screenshots/option-a/desktop-1440-dark-room.png),
  [`join-error`](../screenshots/option-a/desktop-1440-dark-join-error.png),
  [`watch`](../screenshots/option-a/desktop-1440-dark-watch.png),
  [`in-match`](../screenshots/option-a/desktop-1440-dark-in-match.png),
  [`result`](../screenshots/option-a/desktop-1440-dark-result.png),
  [`error`](../screenshots/option-a/desktop-1440-dark-error.png),
  [`reconnect`](../screenshots/option-a/desktop-1440-dark-reconnect.png)
- Desktop 1440×900 light: [`home`](../screenshots/option-a/desktop-1440-light-home.png),
  [`casual-queue`](../screenshots/option-a/desktop-1440-light-casual-queue.png),
  [`ranked-locked`](../screenshots/option-a/desktop-1440-light-ranked-locked.png),
  [`result`](../screenshots/option-a/desktop-1440-light-result.png)
- Mobile 390×844 dark: [`home`](../screenshots/option-a/mobile-390-dark-home.png),
  [`deck`](../screenshots/option-a/mobile-390-dark-deck.png),
  [`deck-invalid`](../screenshots/option-a/mobile-390-dark-deck-invalid.png),
  [`casual-queue`](../screenshots/option-a/mobile-390-dark-casual-queue.png),
  [`casual-hidden`](../screenshots/option-a/mobile-390-dark-casual-hidden.png),
  [`ranked-locked`](../screenshots/option-a/mobile-390-dark-ranked-locked.png),
  [`ranked-queue`](../screenshots/option-a/mobile-390-dark-ranked-queue.png),
  [`private`](../screenshots/option-a/mobile-390-dark-private.png),
  [`room`](../screenshots/option-a/mobile-390-dark-room.png),
  [`watch`](../screenshots/option-a/mobile-390-dark-watch.png),
  [`result`](../screenshots/option-a/mobile-390-dark-result.png),
  [`reconnect`](../screenshots/option-a/mobile-390-dark-reconnect.png)
- Mobile 390×844 light: [`home`](../screenshots/option-a/mobile-390-light-home.png),
  [`casual-queue`](../screenshots/option-a/mobile-390-light-casual-queue.png)
- Paisagem 844×390 dark: [`home`](../screenshots/option-a/landscape-844-dark-home.png),
  [`casual-queue`](../screenshots/option-a/landscape-844-dark-casual-queue.png)

## Anatomia visual

- **Cromo**: `SiteShell` (sidebar 232 px no desktop; topbar + tab bar de 5 slots no mobile),
  Online dentro de Play (Play marcado como ativo). Tema dark padrão e light com os mesmos tokens
  de `src/app/tokens.css`. O rodapé institucional longo não é desenhado no mockup; é a parte
  inferior da página real, fora do fluxo do hub.
- **Cabeçalho**: kicker mono “Online”, `h1` Archivo “Play online” (34/40 px; 28/34 px no
  celular), lede curta e chip de conta à direita: guest = avatar + “Guest / Casual needs no
  account” + botão secundário “Sign in” (44 px); logado = “Marco / Ranked 1240”. No celular o
  chip quebra para a linha de baixo, sem apertar o título.
- **Cartão “Find a match”**: painel `--color-surface`, borda 1 px, raio 8 px, padding 16 px
  (12 px no celular), título mono uppercase + hint “Choose a deck, then a mode.”. Conteúdo na
  sequência:
  1. **Deck row**: arte 46×64 (40×56 no celular), eyebrow “Your deck”, nome do Legend em Archivo
     (17 px; 15 px no celular), meta “Starter deck” ou “Saved deck · Legend”, badge verde “Legal”
     e botão secundário **Change** (ícone swap + texto curto, nome acessível “Change deck”, 44 px).
  2. **Tiles de modo**: grade 2 colunas, dois `role="radio"` dentro de `role="radiogroup"`. Ícone
     34 px em quadrado (28 px no celular), título Archivo 16 px, subtítulo e nota. Selecionado:
     contorno 2 px `--color-primary` + fundo `--color-primary-soft` + ícone dourado. Hover só
     escurece a borda (`@media (hover: hover)`).
     - Casual: “Play a stranger · No rating” / “No account needed”.
     - Ranked: “Play for rating” / “Needs an account” (guest); “Play for rating · 1240” /
       “Matched near your rating” (logado).
  3. **CTA**: único botão dourado do ecrã, 44 px de altura (largura total no ≤480), ícone search
     e rótulo “Find Casual match” ou “Find Ranked match”; hint “You can cancel any time.” ao
     lado no desktop / abaixo no celular. Quando o deck está inválido (só na Opção C, já que
     aqui o picker bloqueia) o CTA fica desabilitado com `aria-describedby` das issues.
  4. **Ranked bloqueado**: o CTA é substituído por `.notice-gold` (borda
     `--color-primary-line`, fundo `--color-primary-soft`, ícone cadeado) com título “Ranked
     needs an account”, texto “Ranked uses your account and rating. Sign in to play Ranked —
     Casual works without an account.” e ações **Sign in to play Ranked** (primário dourado) +
     **Play Casual instead** (secundário). O tile Ranked aponta `aria-describedby="ranked-note"`.
  5. **Fila** (`casual-queue` / `ranked-queue`): o cartão continua o mesmo; pulso circular 38 px
     atrás do ícone search (animação curta de 1,8 s, removida em `prefers-reduced-motion`),
     título `role="status"` “Searching for a Casual opponent…” / “Searching for a Ranked
     opponent…”, subtítulo “Usually under a minute.” (Casual) ou “Near Rating 1240 · Usually
     under 2 min.” (Ranked) + chip do modo, timer mono à direita (label “Elapsed”,
     `role="timer"`, `aria-label="Elapsed 0:14"`), linha do deck em caixa `--color-fill-1` com
     arte pequena 32×45 + badge Legal, e ações neutras **Hide** + **Cancel search**. Nenhum
     botão dourado na fila: cancelar não é a ação de progresso.
  6. **Fila oculta** (`casual-hidden`): o cartão de busca dá lugar a uma barra `.queue-bar` no
     fluxo (borda `--color-primary-line`, raio 8 px), logo abaixo do cabeçalho: ícone, título
     “Searching for a Casual opponent…” vivo, subtítulo “Casual · No rating”, timer compacto e
     ações **Show** + **Cancel search**. Os cartões de sala/watch continuam clicáveis; não há
     overlay nem roubo de foco.
  7. **Reconexão** (`reconnect`): faixa `.banner` warn `role="status"` “Connection lost.
     Reconnecting… Your search is paused.”; a fila mostra “Paused while we reconnect.”, timer
     “Paused” com `aria-label="Elapsed 0:14, paused"` (o título da fila sai da região viva para
     não duplicar anúncio); ações **Try again**, **Hide**, **Cancel search**.
  8. **Erro** (`error`): cartão com deck e modos visíveis (contexto preservado), alerta
     `.alert` `role="alert"` “Could not reach the game server / Check your connection and try
     again.” e CTA dourado **Try again** + hint “Your deck and mode are kept.”.
- **Picker inline** (`deck` / `deck-invalid`): substitui o conteúdo do cartão; título Archivo
  “Choose a deck” + hint “Starters and saved decks”; lista em grade 2×2 no desktop, 1 coluna no
  celular. Cada opção é um `role="radio"` de 54 px+ com arte 32×45, nome, meta, badge Legal/Not
  legal e bolinha de rádio; selecionada ganha contorno 2 px dourado + fundo gold-soft. Em
  `deck-invalid`: bloco `.picker-issues` com borda/fundo de danger, título “This deck isn't
  legal.”, lista de issues (inclui “The Main Deck has 38 cards with the Chosen Champion; the
  minimum is 40.”) e link-botão “Fix in deck editor” (44 px); ações **Use deck** (primário,
  desabilitado com `aria-describedby`) + **Cancel** (secundário). No desktop o picker 2×2
  devolve o estado inteiro para dentro de 900 px mesmo com issues.
- **Cartões de sala e watch**: abaixo do cartão de busca, grade 2 colunas (2 colunas também no
  390; 1 coluna só abaixo de 360 px). “Private room” (h2, texto curto, form inline de Room code +
  **Join room** secundário, erro inline `role="alert"` se o código for inválido, e botão
  **Create a room** secundário que abre a view `private`) e “Watch a match” (h2, texto curto, form
  inline de Room code + **Watch** secundário, erro inline). Inputs `.input.code` têm 44 px,
  letras maiúsculas, placeholder `ABCD2345` com contraste AA.
- **Views secundárias** (`private`, `room`, `watch`, `in-match`, `result`): link “Back to play”
  (44 px, chevron) acima do cabeçalho; o chip de conta permanece no cabeçalho. `private` usa dois
  cartões (Create a room com nome + `<details>` “Room options” contendo Seed e checkbox “Practice
  room (Undo)” + **Create room** primário; Join with code com nome + Room code + **Join room**
  secundário). `room` mostra código mono dourado 24 px (`data-testid="room-code"`), **Copy invite
  link** (vira “Link copied”, status “Invite link copied. Send it to your opponent.”) + URL de
  convite quebrável, assentos Você/Oponente, deck, **Ready** primário (vira desabilitado e
  aparece **Cancel ready**), **Leave room** secundário e status `role="status"`. `watch` é um
  cartão com campo Room code + **Watch room** primário, hint read-only e status de abertura.
  `in-match` é um cartão “Casual match · Room ABCD2345”, “You vs Bia”, **Return to table**
  primário + **Leave room**. `result` é um cartão “Final score”, headline “Victory” (Archivo 32
  px dourado — momento forte permitido), “You 8 – 5 Bia”, “Casual match · No rating change”,
  **Rematch** primário (após clique: desabilitado “Waiting for Opponent…” e status “Rematch
  requested. Waiting for Bia to accept.”) + **Back to play**.

### Medidas observadas no mockup (auditadas por script)

- Desktop 1440×900: **todos os 16 estados × 3 opções cabem em 900 px** (0 scroll vertical,
  `scrollWidth === 1440`). Na Opção A o hub mede 656 px em `home`, 653 px em `casual-queue` e
  653 px em `ranked-queue`, 767 px em `deck-invalid` (hub; topbar e shell somam o resto).
- Mobile 390×844 (Opção A): home `scrollHeight 895` (51 px de rolagem), `casual-queue 897` (53 px),
  `casual-hidden` cabe, `reconnect 963` (119 px), `ranked-locked 1006` (162 px), `room 899`
  (55 px), `private 1182` (338 px — formulário longo), `deck-invalid 1138` (294 px — lista de 4
  opções + issues). Zero overflow horizontal.
- Paisagem 844×390: sem overflow horizontal; hub rola verticalmente (`home 766`, `casual-queue
763`) — altura curta de 390 px, permitido pela issue para página de hub.
- Alvos: 10–21 controles visíveis por página; **0 abaixo de 44×44** (hit area efetiva medida; a
  checkbox usa o label de 44 px). Contraste mínimo: **5.23:1 dark**, **4.51:1 light** (todos os
  textos e placeholders passam AA; 0 falhas). 0 texto cortado; 0 elemento fora da viewport em X; 0
  `data-testid` duplicado; 1 `h1` e 1 `<main>` por página; no máximo 1 botão dourado habilitado por
  página.
- Interações (Chromium headless, desktop 1440×900 + abas mobile da Opção B): 0 problemas e 0
  erros de página. Cobre deck picker/inválido, Ranked bloqueado → Sign in → fila Ranked com timer
  avançando (0:00 → 0:01 em 1,15 s), Hide/Show/Cancel com foco, reconexão/Retry, erro/Retry,
  private código inválido → válido → room, copy invite, Ready/Cancel ready, create room,
  join-error, join/watch inline, watch inválido, resultado/Rematch, in-match, e o painel “Proposal
  demo” (estados, tema, fechar). `prefers-reduced-motion` zera pulso/transições.

## Por que é a recomendada

1. **Fluxo central e óbvio**: o olhar cai no deck e nos dois modos; “Find Casual match” é o único
   dourado e resolve o caso mais frequente em 1 clique depois de escolher o modo. O deck já vem
   selecionado (Annie starter), então guest sem conta joga em 2 cliques no total (Find → fila),
   podendo trocar de deck antes.
2. **Casual guest puro e Ranked coerente**: o mesmo layout atende guest e logado; Ranked não
   desaparece nem vira tela separada — o aviso inline com Sign in e “Play Casual instead” é o
   complemento conservador que ensina sem bloquear.
3. **Sem modal e com estados de fila completos**: Hide é uma barra no fluxo, Cancel é neutro,
   timer e estimativa são explícitos, reconexão pausa e Retry reentra, erro preserva deck/modo.
4. **Cabe no desktop e é próxima de uma dobra no celular** sem esconder a sala privada nem o
   watch atrás de abas; a grade 2 colunas dos cartões de sala/watch no 390 foi o que tirou ~180 px
   de rolagem do home.
5. **Menor custo de implementação**: um cartão e uma ordem fixa de estados; os componentes
   extraídos (`OnlineDeckPicker`, `MatchModeChoice`, `QueuePanel`, `QueueBar`) servem também ao
   lobby e ao Quick match existentes.

## Aceite para a implementação futura

- `/online` passa a renderizar a Opção A (guest e logado), com os estados desta proposta e as
  ações ligadas aos clientes existentes (`connectQuickMatch`, criação/entrada de sala, watch).
- `onlineDeckOptions`/hub expõem decks salvos inválidos com `isLegal` + issues; “Fix in deck
  editor” leva ao editor do deck.
- Fila: `join`/`cancel` reais, Hide/Show locais, timer `role="timer"`, status
  `aria-live="polite"`, Cancel volta ao home com foco em Find, erro/reconexão com Retry;
  nenhum número de rating inventado (Ranked só com backend; guest vê o aviso inline).
- E2E Playwright no CI cobrindo desktop 1440×900 e mobile 390×844: fluxo casual guest (start →
  fila → cancelar), ranked bloqueado → sign in (dois contextos/servidor de teste), sala privada
  criar/copiar convite/entrar por código, join code inválido, watch, resultado/rematch,
  zero scroll horizontal, alvos ≥44 px e `aria-live` na fila. Mesa de jogo continua sem scroll.
- Tokens apenas (sem hex novo), um único primário dourado por ecrã, AA em dark+light,
  `prefers-reduced-motion` respeitado.

## Decisões e pontos em aberto

- **Estimativa**: copy estática, não um cálculo; se o protocolo um dia expuser fila/`queuedAt`,
  trocar a origem do tempo e da estimativa no mesmo componente.
- **Hide**: local ao hub (mantém a conexão); sair da rota cancela como hoje. Persistir a fila
  entre rotas seria uma mudança de protocolo/sessão, fora do escopo conservador.
- **Nome no hub**: o mockup mantém o nome só nas views de sala (Create/Join), como hoje; o hub
  usa “Guest”/conta logada. Se o produto quiser pedir nome no hub, cabe no Create room sem mexer
  no fluxo principal.
- **Rating fixture**: “1240” é valor de exemplo; produção recebe do backend e o estado
  indisponível mostra erro inline com Retry.
