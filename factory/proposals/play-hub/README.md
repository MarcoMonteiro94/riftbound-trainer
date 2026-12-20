# #996 — Play hub (`/online`): encontrar jogo com a clareza do oplaytcg no nosso design system

Proposta de craft (exploração de design). **Nenhuma mudança de produção foi feita neste PR**:
só documentos, mockups HTML estáticos, screenshots de revisão, ferramenta de captura e evidências
dentro de `factory/proposals/play-hub/`.

- Galeria navegável: [`mockups/index.html`](./mockups/index.html)
- Opção A — Match Finder (recomendada): [`mockups/option-a.html`](./mockups/option-a.html)
- Opção B — Two Lanes: [`mockups/option-b.html`](./mockups/option-b.html)
- Opção C — Deck First: [`mockups/option-c.html`](./mockups/option-c.html)
- Detalhe por opção: [`options/option-a.md`](./options/option-a.md),
  [`options/option-b.md`](./options/option-b.md), [`options/option-c.md`](./options/option-c.md)
- Evidências de craft e auditoria (texto): [`evidence.md`](./evidence.md)
- Dados brutos: [`evidence/audit.json`](./evidence/audit.json),
  [`evidence/summary.json`](./evidence/summary.json), 108 snapshots ARIA em
  [`evidence/aria/`](./evidence/aria/)
- Screenshots (108 PNGs): [`screenshots/`](./screenshots/) — 36 por opção (desktop 1440×900
  dark+light, mobile 390×844 dark+light, paisagem 844×390 dark)
- Auditoria do hub atual (baseline): [`audit/current-audit.json`](./audit/current-audit.json) e
  [`audit/`](./audit/) (9 PNGs em desktop/mobile/paisagem × dark/light + erro do Quick match)
- Ferramentas reproduzíveis: [`tools/capture.mjs`](./tools/capture.mjs) (mockups + audit) e
  [`tools/audit-current.mjs`](./tools/audit-current.mjs) (baseline do `/online` real)

Dentro de um mockup, o botão **“Proposal demo”** troca entre 16 estados, opção (A/B/C) e tema
claro/escuro. A conta “Sign in” do demo simula a conta logada (em produção o CTA leva a
`/login`); o copiar convite é simulado. Use `?capture=1` para esconder os controles de revisão;
`?state=<state>&theme=light&capture=1` abre um estado direto.

## Recomendação curta

**Opção A — Match Finder**, com dois complementos conservadores:

1. **conta só onde ela é necessária**: o guest continua jogando Casual sem conta; Ranked nunca
   some nem vira beco — o tile continua visível e, ao selecioná-lo como guest, mostra um aviso
   inline “Ranked uses your account and rating. Sign in to play Ranked — Casual works without an
   account.” com **“Sign in to play Ranked”** (primário dourado) e **“Play Casual instead”**
   (secundário). Com conta, o mesmo tile vira “Play for rating · 1240” e o header mostra o chip
   `Marco / Ranked 1240`. Não existe rating falso em produção até o backend existir.
2. **fila que não prende nem mente**: o painel da fila mostra estado (`Searching for a Casual
opponent…`), chip do modo, deck selecionado, tempo decorrido (`role="timer"`), uma estimativa
   estática em texto (“Usually under a minute.” / “Near Rating 1240 · Usually under 2 min.”) que
   **não é promessa nem calculada**, **Hide** (colapsa numa barra no fluxo, sem overlay, mantendo a
   busca) e **Cancel search** neutro (sem dourado, já que cancelar não é a ação de progresso).
   Nada de modal no caminho; o `aria-live="polite"` fica só no texto de estado, o timer corre fora
   da região viva.
3. **reuso antes de componente novo**: o mockup usa os tokens reais de `src/app/tokens.css`, o
   cromo do `SiteShell`, a arte real de `scripts/play/art/` e a mesma linguagem de
   `.btn/.btn-primary/.btn-secondary`, `.input`, `.card` e `OnlineLobby`/`CopyInviteButton`. Na
   implementação, extrair um `OnlineDeckPicker`/`MatchModeChoice`/`QueuePanel`/`QueueBar`
   compartilhados em vez de duplicar `QuickMatchEntry` e o `<select>` do lobby; estender o cliente
   `connectQuickMatch` existente.

A Opção A resolve o que a issue pede: o fluxo central e óbvio do oplaytcg (escolher deck → Casual
ou Ranked → fila com estado/tempo/cancelar), com sala privada, código, convite, watch e
rematch como caminhos secundários claros, sem copiar o visual do oplaytcg. No desktop ela cabe
inteira em 1440×900 em todos os 16 estados (0 scroll); no celular o home fica em ~51 px de rolagem
e a fila em ~53 px, e o hub pode rolar como a issue permite.

## O problema hoje (código atual)

Arquivos auditados: `src/app/online/online-hub.tsx`, `online.module.css`, `online-lobby.tsx`,
`online-room-panel.tsx`, `slots/quick-match-entry.tsx`, `slots/watch-entry.tsx`,
`online-decks.ts`, `copy-invite-button.tsx`, e o `SiteShell` (`src/components/shell/`).
O baseline foi renderizado no servidor local sem banco (`/online` guest, dark+light, desktop
1440×900, mobile 390×844, paisagem 844×390): ver [`audit/current-audit.json`](./audit/current-audit.json)
e [`audit/`](./audit/).

- **Hierarquia invertida**: o `h1` é “Online 1v1”; o primeiro conteúdo são dois formulários
  grandes, “Create room” (com o único botão dourado primário da página) e “Join with code”. O
  objetivo mais comum — encontrar um jogo — é o `QuickMatchEntry`, que vive no rodapé da página
  dentro de uma `<section class="coming" aria-label="More ways to play">` **sem título visível**,
  como um `<select>` nativo + botão secundário. O `WatchEntry` também só tem formulário, sem
  hierarquia de terceiro caminho.
- **Cliques e distância até jogar**: no mobile o `Quick match` começa em `y=972` num viewport de
  844 px (abaixo da dobra); o hub atual tem 1123 px e a página 1993 px de altura. No desktop a
  página tem 1237 px (viewport 900) e o hub só começa a mostrar o Quick match em `y=639`, depois
  dos dois formulários.
- **Estados vazios/erro do Quick match**: o botão só mostra “Searching for an opponent…” + Cancel.
  Não há tempo decorrido nem estimativa, não há “Hide” para seguir navegando, não há estado de
  reconexão. Ao clicar no Quick match sem servidor, o erro é só “Lost the connection to the game
  server.”, inline abaixo do botão, sem Retry nem orientação; não existe timer (`hasTimer=false`)
  nem região viva na tela inicial (0 `aria-live`/`status`/`alert`; a mensagem de erro só aparece
  depois do clique). O erro de seed é um banner no topo da página, longe do campo que o causou.
- **Conta e Ranqueada**: o hub não fala de conta nem de rating; a única menção a conta é o
  “Guest / Sign in” do `SiteShell`. Não existe Casual vs Ranked, fila ranqueada, rating nem estado
  “precisa de conta”. O `/online` também não marca nenhum item da sidebar como ativo (o
  `isActivePath("/online", "/play")` é falso), então a pessoa não se localiza na navegação.
- **Escolha de deck escondida**: o deck é um `<select>` sem arte, sem status de legalidade e sem
  estado inválido; `onlineDeckOptions(..., { legalOnly: true })` filtra os decks inválidos, então
  nem existe como mostrar “este deck salvo não é legal, corrija antes de jogar” no hub.
- **Mobile e alvos**: o layout é uma coluna longa de formulários; o checkbox de Practice room é um
  `<input>` de 20×20 dentro de um label de 44 px de altura (a hit area é o label, mas o input
  aparenta ser pequeno), e o fluxo de convite só oferece "Copy invite link" depois de entrar na
  sala (`OnlineLobby`), longe da decisão de criar sala.
- **Pós-partida**: o resultado/rematch já existe na mesa (`OnlineResultRematch` com “Rematch” /
  “Waiting for Opponent…”), mas o hub não tem superfície própria para “partida em andamento”
  (voltar para a mesa) nem “resultado/rematch”, então quem volta ao `/online` perde o fio.

## Design brief (do `DESIGN.md`)

- **Público**: jogadores de Riftbound de aprendendo a competitivo, notebook e celular com o mesmo
  peso; o problema veio de encontrar partida online (casual ou com amigo) com poucos cliques.
- **Voz**: UI em inglês, vocabulário oficial (Room, Room code, Ready, Deck, Legend, Chosen
  Champion, Practice room (Undo), Watch, Rematch, Rating; novos rótulos de modo: Casual, Ranked).
  Frases curtas e diretas; números e pontos em dígitos.
- **Mood**: ferramenta limpa com as cartas como estrela; a arte real dos Legend decks é a âncora
  visual do deck. Nada de SaaS genérico, slot-machine, neon gamer ou marca da Riot; o estudo não
  copia o layout/visual do oplaytcg, só a clareza do fluxo.
- **Tokens**: “Rune gold” (`--color-primary` #d6a446 dark / #875a13 light) sobre petróleo
  (`--color-bg` #0f171c); dark padrão e light coerente; Archivo (display), Barlow (texto),
  JetBrains Mono (números/ids); tokens de domínio ficam separados do acento.
- **Regras de interação**: um único botão primário dourado por ecrã; selecionado/legal ganha
  contorno de 2 px `--color-primary`; hover em peça com borda só escurece a borda (e só em
  `@media (hover: hover)`); pressionado um passo mais escuro; desabilitado usa
  `--color-text-disabled` e não tem hover; anel de foco dourado só em `:focus-visible`; sombra só
  em peças flutuantes (`--shadow`/`--shadow-strong`); toque mínimo 44 px; AA; motion curto,
  pulável e nunca bloqueia a jogada (`prefers-reduced-motion` desliga tudo).
- **Layout**: página de hub **pode rolar**, mesa de jogo não (a mesa não é tocada aqui). O hub
  deve rolar o mínimo possível; no desktop 1440×900 todos os estados cabem sem scroll, no celular
  o home/fila ficam perto de uma dobra e formulários longos rolam.

Os tokens foram copiados verbatim de `src/app/tokens.css` para `mockup.css`; o cromo do
`SiteShell` foi reproduzido em HTML/CSS estático (sem o rodapé institucional longo, que fica
abaixo da dobra e não é parte do fluxo do hub). Screenshots usam a arte real dos decks em
`scripts/play/art/`.

## As três opções

|                    | **A · Match Finder** (recomendada)                                                                                                                                                                               | **B · Two Lanes**                                                                                                                                                          | **C · Deck First**                                                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fluxo              | Um cartão central: deck (arte + Legal + Change) → tiles Casual/Ranked → primário dourado “Find Casual/Ranked match” → fila no mesmo lugar. Sala privada e Watch em dois cartões abaixo.                          | Duas raias de peso parecido: esquerda “Find a match”; direita “With a friend” (criar sala, entrar por código, watch). No celular, abas segmentadas Play / Private / Watch. | Vitrine de decks com arte como herói (4 cards, selecionado com contorno dourado + chip Selected); abaixo “Match mode” + CTA; “More ways to play” em dois botões secundários.   |
| Desktop 1440×900   | Home 1 coluna ~656 px de hub; todos os estados cabem sem scroll (0 px).                                                                                                                                          | As duas raias cabem em ~523 px de hub; é a opção mais curta no desktop.                                                                                                    | Vitrine em 4 colunas + modo/CTA em linha; home 639 px de hub; cabe sem scroll.                                                                                                 |
| Mobile 390×844     | Tiles Casual/Ranked lado a lado; cartões de sala/watch em 2 colunas; home ~51 px de rolagem, fila ~53 px; picker em 1 coluna.                                                                                    | Abas Play/Private/Watch escondem as raias não ativas: home e fila **0 px** de rolagem; Private/Watch a 1 toque extra.                                                      | Vitrine vira grade 2×2 de mini-cards; home ~103 px de rolagem; fila 0 px. Cada deck é selecionado direto na vitrine.                                                           |
| Estados            | 16 estados cobertos: guest, logado, deck, deck inválido, fila casual, fila oculta, ranked bloqueado, fila ranked, privado, sala/convite, código inválido, watch, em partida, resultado/rematch, erro, reconexão. | Os mesmos 16 estados + abas de lane no mobile (testadas).                                                                                                                  | Os mesmos 16 estados; “deck” e “deck inválido” acontecem na própria vitrine (sem picker).                                                                                      |
| Prós               | Fluxo central mais óbvio (deck → modo → fila); pouca decisão de layout; ótimo para uma conta guest; escala bem para ranked; textos claros; E2E simples.                                                          | Aproveita a largura do desktop e mostra sala privada/watch sem rolar; no mobile as abas deixam cada modo curto.                                                            | “Cartas são a estrela”: a arte do Legend aparece grande e trocar de deck é 1 toque; bom para quem tem muitos decks salvos.                                                     |
| Contras / riscos   | Precisa de um picker inline (sem modal) para não empurrar a fila; no celular ainda há um pouco de rolagem no home/ranked bloqueado.                                                                              | Dá peso igual a “jogar com estranho” e “jogar com amigo”, contrariando a ideia de fluxo central; no mobile as abas escondem o watch/private até tocar.                     | Adiciona um passo a quem só quer “jogar de novo com o mesmo deck”; a vitrine consome altura no mobile (~103 px de rolagem) e o deck inválido exige ler a mensagem sob a grade. |
| Esforço (produção) | Baixo–médio (extrair picker/modes/queue + estender QuickMatch).                                                                                                                                                  | Médio (duas colunas + abas mobile por lane + encaixe do lobby).                                                                                                            | Médio (vitrine responsiva + picker de deck virando grade + estados de deck inválido).                                                                                          |
| Contraste (mockup) | Dark mínimo **5.23:1**; light **4.51:1** — AA.                                                                                                                                                                   | Idem (mesmos tokens).                                                                                                                                                      | Idem (mesmos tokens).                                                                                                                                                          |
| Alvos / overflow   | 0 alvos < 44 px; 0 overflow horizontal; 0 texto cortado; 0 erros de página.                                                                                                                                      | Idem.                                                                                                                                                                      | Idem.                                                                                                                                                                          |

### Opção A — Match Finder (recomendada)

Screenshots: [`desktop home`](./screenshots/option-a/desktop-1440-dark-home.png),
[`desktop casual queue`](./screenshots/option-a/desktop-1440-dark-casual-queue.png),
[`desktop ranked queue`](./screenshots/option-a/desktop-1440-dark-ranked-queue.png),
[`desktop ranked locked`](./screenshots/option-a/desktop-1440-dark-ranked-locked.png),
[`desktop room`](./screenshots/option-a/desktop-1440-dark-room.png),
[`mobile home`](./screenshots/option-a/mobile-390-dark-home.png),
[`mobile casual queue`](./screenshots/option-a/mobile-390-dark-casual-queue.png),
[`mobile light home`](./screenshots/option-a/mobile-390-light-home.png),
[`landscape home`](./screenshots/option-a/landscape-844-dark-home.png).
Mais detalhes, medidas e aceite: [`options/option-a.md`](./options/option-a.md).

O cartão “Find a match” mostra o deck com arte 46×64 (40×56 no celular), nome do Legend, “Starter
deck”/“Saved deck · …”, badge Legal e botão secundário **Change** (nome acessível “Change deck”);
no estado `deck`/`deck-invalid` o picker inline substitui o conteúdo do cartão (4 opções em
grade 2×2 no desktop, 1 coluna no celular) com radios (`role="radiogroup"`), contorno dourado de
2 px + bolinha + “Legal/Not legal”, bloco de problemas `.picker-issues` com
“This deck isn't legal.”, a lista de issues (ex.: “The Main Deck has 38 cards with the Chosen
Champion; the minimum is 40.”) e “Fix in deck editor”, e ações “Use deck” (primário, desabilitado
se inválido) + “Cancel”. Os dois tiles de modo são radios reais: **Casual** (“Play a stranger ·
No rating” / “No account needed”) e **Ranked** (“Play for rating” / “Needs an account” no guest;
“Play for rating · 1240” / “Matched near your rating” logado). O CTA dourado diz o modo
(“Find Casual match” / “Find Ranked match”) e o hint “You can cancel any time.”.

A fila substitui o mesmo cartão: ícone com pulso curto (desligado em `prefers-reduced-motion`),
título `role="status" aria-live="polite" aria-atomic="true"` (“Searching for a Casual
opponent…” / “Searching for a Ranked opponent…”), subtítulo + chip do modo (Casual / Ranked),
timer mono grande `role="timer"` com `aria-label="Elapsed 0:14"` (fora da região viva; pausa em
reconexão com `aria-label="Elapsed 0:14, paused"` e rótulo “Paused”), linha do deck (arte pequena,
nome, meta, Legal), ações neutras **Hide** e **Cancel search** e o hint “Cancel search to change
your deck or mode.” No estado `casual-hidden` o cartão de busca dá lugar à barra `.queue-bar` no
fluxo (`role="status"` no texto, timer, **Show** e **Cancel search**), mantendo os cartões de sala e
watch navegáveis. Reconexão mostra uma faixa `role="status"` “Connection lost. Reconnecting… Your
search is paused.” e botões **Try again**, **Hide**, **Cancel search**. Erro mostra um
`role="alert"` “Could not reach the game server / Check your connection and try again.” e o
primário **Try again** mantendo deck e modo.

Ranked bloqueado (guest) troca o CTA por um aviso `.notice-gold` (ícone cadeado, título “Ranked
needs an account”, texto completo e ações **Sign in to play Ranked** primário + **Play Casual
instead** secundário); o tile Ranked fica marcado com `aria-describedby` para o aviso. Sem conta,
`Find Casual match` continua a 1 clique.

### Opção B — Two Lanes

Screenshots: [`desktop home`](./screenshots/option-b/desktop-1440-dark-home.png),
[`desktop casual queue`](./screenshots/option-b/desktop-1440-dark-casual-queue.png),
[`mobile home`](./screenshots/option-b/mobile-390-dark-home.png),
[`mobile light home`](./screenshots/option-b/mobile-390-light-home.png).

No desktop, `Find a match` ocupa a raia principal (1.5fr) e a raia lateral (1fr) é um cartão
“With a friend” com seções “Private room” (Create a room + form de código) e “Watch a match”. No
mobile (< 980 px) um `tablist` segmentado **Play / Private / Watch** mostra só a raia ativa;
`Play` é o padrão, então o home e a fila cabem em 0 px de rolagem. O estado oculto da fila troca o
conteúdo da raia Play por um aviso “Search hidden” enquanto a barra da fila continua acima. É a
opção mais compacta no desktop, mas dá o mesmo peso visual a jogar com estranho e com amigo; no
mobile esconde private/watch atrás de abas. Mais detalhes: [`options/option-b.md`](./options/option-b.md).

### Opção C — Deck First

Screenshots: [`desktop home`](./screenshots/option-c/desktop-1440-dark-home.png),
[`desktop invalid deck`](./screenshots/option-c/desktop-1440-dark-deck-invalid.png),
[`mobile deck`](./screenshots/option-c/mobile-390-dark-deck.png),
[`mobile home`](./screenshots/option-c/mobile-390-dark-home.png).

A vitrine “Choose your deck” é o herói: 4 cards com arte, nome, meta, badge Legal/Not legal e chip
“Selected” (o contorno dourado não depende só de cor). Selecionar um card troca o deck para o
match; um deck inválido mostra o bloco de issues abaixo da vitrine e desabilita o primário
(“Fix this deck before playing.”) até escolher um deck legal ou “Fix in deck editor”. Abaixo,
“Match mode” com os mesmos tiles e CTA, e “More ways to play” num cartão curto com dois botões
secundários (**Private room**, **Watch a match**). É a opção mais “cartas como estrela” e a que
troca de deck em 1 toque, ao custo de um passo extra para quem joga sempre com o mesmo deck e de
mais altura no celular. Mais detalhes: [`options/option-c.md`](./options/option-c.md).

## Contrato de interação, componentes e estados

### Componentes e reuso (produção)

Reusar, não forkar:

- **Tokens e cromo**: `src/app/tokens.css` (papéis apenas; nada de hex no componente novo), o
  `SiteShell` existente e as classes de `src/app/online/online.module.css` (`.hub`, `.card`,
  `.input`, `.select`, `.primary`, `.secondary`, `.error`, `.banner`, `.seat`, `.roomCode`,
  `.copyRow`). No mockup o cromo do shell é estático e o rodapé institucional fica fora do frame
  (é a parte de baixo da página real, não do hub).
- **Shell**: marcar o item **Play** da sidebar e a tab **Play** do mobile como ativos também em
  `/online` (`aria-current="page"`) — hoje nenhum item fica ativo; o breadcrumb continua “Online”.
  O mockup já mostra Play ativo.
- **Decks**: `OnlineDeckOption`, `deckOptionKey`, `deckChoiceOf` (`src/app/online/online-decks.ts`)
  e a seleção de `OnlineLobby`/`QuickMatchEntry`. Extrair um `OnlineDeckPicker` (lista de radios
  com arte/nome/meta/badge/status e ações Use/Cancel) usado pelo hub e pelo lobby, e um
  `MatchModeChoice` (radios Casual/Ranked). O contrato pede que o hub receba também os **decks
  salvos inválidos** (`legalOnly: false` ou um parâmetro de hub) com `isLegal` e `issues`; hoje
  `onlineDeckOptions(..., { legalOnly: true })` os filtra e não expõe issues. Fallback
  conservador enquanto `issues` não existir: mostrar “This deck isn't legal.” + link para o deck
  editor, sem lista. O servidor continua sendo a autoridade final de legalidade ao entrar na
  fila/sala.
- **Fila**: estender `connectQuickMatch` / `QuickMatchClient` (`src/lib/sim/client/online/extensions/queue.ts`)
  e reutilizar a mensagem `queue` (`join`/`cancel`) e `DeckChoice`. O hub passa a ser o dono do
  estado visual da fila (painel + barra oculta); o cliente continua a navegar para
  `/online/room/<code>` em `matched` e a gravar a sessão. Não inventar campos de servidor.
- **Sala/código/convite/watch/resultado**: reusar `CopyInviteButton` (mesmo rótulo “Copy invite
  link” → “Link copied”, fallback da URL), a validação de `ONLINE_ROOM_CODE`
  (`/^[A-Z2-9]{4,16}$/`) e a mensagem existente “Enter a room code (4–16 uppercase letters and
  digits).”, `WatchEntry`, `OnlineLobby` (código, assentos, deck, Ready/Cancel ready, Leave) e
  `OnlineResultRematch` (rótulos “Rematch” / “Waiting for Opponent…” e status “Rematch
  requested…”). O `OnlineResultRematch` só aparece quando o estado do rematch permite; o botão
  fica `disabled` após o voto e o status vira `role="status"`.
- **Conta**: o chip do header (`renderAccount` no mockup) é a única fonte visual de guest/logado
  no hub; a sidebar do `SiteShell` espelha o mesmo estado. Hoje a app só tem “Guest / Not signed
  in” + Sign in → `/login`; o estado logado/rating é contrato para quando existir auth + rating.

### UI pura vs. contas + rating

| Área                                    | Hoje / natureza                                                                                             | Como a UI fica coerente                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Casual com guest**                    | UI pura, sem conta nem rating; starters e decks salvos legais; fila `join`/`cancel` já no protocolo online. | Funciona sem login; deck local/starter; fila com estado, timer local, Hide local, Cancel, reconexão/erro inline.                                                                                                                                                                                                                                                                                                                          |
| **Ranked**                              | Depende de conta + rating (backend ainda não existe).                                                       | O tile Ranked é sempre visível e selecionável; como guest, mostra o aviso inline com **Sign in to play Ranked** (primário) e **Play Casual instead**; logado mostra “Rating 1240” no chip/queue copy. Nenhum número de rating é inventado: o mockup usa `1240` como fixture; em produção o rating vem do backend, e se a fila ranked não estiver disponível o erro do servidor aparece no mesmo `role="alert"` com Retry — nunca um beco. |
| **Sala privada / código / watch**       | UI pura hoje (código de 4–16 caracteres, link de convite, sala, espectador read-only).                      | Mesmos campos, validação e mensagens de hoje; sem conta. Create/Join/Code/Watch funcionam iguais com ou sem login.                                                                                                                                                                                                                                                                                                                        |
| **Deck selecionado**                    | Starters sempre; salvos dependem do banco local; inválidos hoje são filtrados.                              | Guest e logado usam o mesmo picker; deck inválido bloqueia Find/Use e oferece “Fix in deck editor”; a fila desabilita troca de deck/modo até Cancelar.                                                                                                                                                                                                                                                                                    |
| **Erro / reconexão / partida em curso** | UI pura, derivada do estado do cliente WS/sala.                                                             | Erro de rede: alert inline + Try again. Queda durante a fila: banner “Reconnecting…”, timer “Paused”, Try again + Cancel. Em partida: painel “Match in progress” com Return to table primário + Leave room. Resultado: Vitória/score + Rematch primário (vira “Waiting for Opponent…” desabilitado) + Back to play.                                                                                                                       |

### Estados cobertos (16) e mapa para a proposta

| Estado                  | O que mostra (A; B/C usam o mesmo conteúdo nos seus layouts)                                                                                                                                           | ARIA / foco / ação principal                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `home` (guest)          | Chip `Guest / Casual needs no account` + Sign in; deck; Casual selecionado; “Find Casual match” primário; Private room + Watch abaixo.                                                                 | 1 `h1` (“Play online”), 1 `main`, no máximo 1 botão dourado habilitado; foco visível dourado em tudo.                                                                |
| `signed-in`             | Chip `Marco / Ranked 1240`; sem botão Sign in; Ranked habilitado (“Play for rating · 1240”).                                                                                                           | O mesmo layout, só muda a conta; nada de layout paralelo.                                                                                                            |
| `deck`                  | Picker inline com 4 opções (starters + salvos), Annie selecionada; **Use deck** primário + Cancel. (C: vitrine com “Select a deck for your match.”)                                                    | `role="radiogroup"`, `aria-checked`, foco preservado na opção; Enter/seleção nativa de botão.                                                                        |
| `deck-invalid`          | Budget Aggro selecionado; badge “Not legal”; bloco “This deck isn't legal.” com issue de 38 cartas e “Fix in deck editor”; **Use deck** desabilitado. (C: vitrine + “Find Casual match” desabilitado.) | `aria-describedby` no CTA/ação ligando ao bloco de issues; foco em “Use deck”/card; inválido nunca inicia fila.                                                      |
| `casual-queue`          | Painel “Searching for a Casual opponent…”, chip Casual, “Usually under a minute.”, timer mono `0:14`, deck Legal, **Hide**, **Cancel search**.                                                         | Status `role="status" aria-live="polite" aria-atomic="true"`; timer `role="timer"` fora da região viva; foco vai para Cancel search ao iniciar.                      |
| `casual-hidden`         | Barra no fluxo “Searching for a Casual opponent…”, “Casual · No rating”, timer, **Show** + **Cancel search**; cartões de sala/watch navegáveis.                                                        | Status vivo só no título; foco vai para **Show**; o cartão de busca dá lugar à barra (sem overlay).                                                                  |
| `ranked-locked` (guest) | Tile Ranked selecionado + aviso “Ranked needs an account” com **Sign in to play Ranked** primário + **Play Casual instead**; sem Find.                                                                 | `aria-describedby` do tile para o aviso; foco fica no tile; 1 dourado (Sign in).                                                                                     |
| `ranked-queue`          | Painel “Searching for a Ranked opponent…”, chip Ranked, “Near Rating 1240 · Usually under 2 min.”, timer, deck, Hide/Cancel; chip da conta 1240.                                                       | Mesma fila e semântica do casual; texto de rating vem do backend.                                                                                                    |
| `private`               | Cartões “Create a room” (nome; `<details>` Room options com Seed e Practice room (Undo); **Create room** primário) e “Join with code” (nome, código, **Join room** secundário).                        | Campos rotulados, `<details>` 44 px, submit por Enter; foco vai para Copy invite ao entrar na sala.                                                                  |
| `room` (copy invite)    | Código `ABCD2345` em mono dourado, **Copy invite link** → “Link copied”, URL de convite, assentos Você/Oponente, deck, **Ready** primário, **Leave room**.                                             | `role="status"` no feedback de cópia; Ready vira desabilitado e aparece **Cancel ready**; foco mantido em Copy/Ready/Cancel ready.                                   |
| `join-error`            | Mesmo form de private com código `ABC`; **Join room**; erro “Enter a room code (4–16 uppercase letters and digits).”.                                                                                  | `aria-invalid="true"`, `aria-describedby`, erro `role="alert"`; foco no campo de código.                                                                             |
| `watch`                 | Form “Room code” + **Watch room** primário; hint “Opens the table read-only. You can leave at any time.”; status “Opening room …” ao enviar.                                                           | Validação e erro `role="alert"` iguais; foco no campo em erro; mesma régua de código.                                                                                |
| `in-match`              | Cartão “Casual match · Room ABCD2345”, “You vs Bia”, **Return to table** primário + **Leave room** secundário; status “Opening the table…”.                                                            | Ação de retomada clara; hub não prende: Leave room volta ao home.                                                                                                    |
| `result`                | “Victory”, “You 8 – 5 Bia”, “Casual match · No rating change”, **Rematch** primário + **Back to play**, status “Rematch requested…”.                                                                   | Rematch vira desabilitado “Waiting for Opponent…” e o status `role="status"` anuncia o pedido; foco em Back to play.                                                 |
| `error`                 | Alerta “Could not reach the game server / Check your connection and try again.” + **Try again** primário mantendo deck e modo.                                                                         | `role="alert"`, foco no Retry ao reabrir; Retry inicia a fila.                                                                                                       |
| `reconnect`             | Faixa “Connection lost. Reconnecting… Your search is paused.” + fila com “Paused”, timer `0:14` pausado, **Try again**, **Hide**, **Cancel search**.                                                   | Banner `role="status"` (única região viva durante reconexão), timer `role="timer" aria-label="Elapsed 0:14, paused"` atualizado sem ticks; Try again volta a buscar. |

### Teclado, foco e acessibilidade

- Tudo é botão/radio/link/input nativo; nenhum modal no hub (o picker é inline; a única
  superfície `role="dialog"` é o “Proposal demo”, de revisão, escondido em `?capture=1`).
- Foco inicial e movimento de foco testados: iniciar fila → **Cancel search**; **Hide** → **Show**;
  **Show** → **Hide**; **Cancel search** → **Find Casual/Ranked match**; erro de código → campo;
  entrar na sala → **Copy invite link**; **Ready** → **Cancel ready**; **Sign in to play Ranked** →
  **Find Ranked match**; tiles preservam o foco no próprio tile; “Play Casual instead” → tile
  Casual. O anel dourado `--color-focus` só aparece em `:focus-visible`.
- Regiões vivas: `queue-status` é `role="status" aria-live="polite" aria-atomic="true"`; o
  `role="timer"` é separado e **não** anuncia a cada segundo (aria-label “Elapsed m:ss” /
  “, paused”); erro de fila/código é `role="alert"`; cópia do convite, status da sala, rematch e
  watch usam `role="status"`. Na reconexão o texto de estado da fila sai da região viva para não
  duplicar o anúncio do banner.
- Todo alvo interativo mede ≥ 44×44 px de área de clique; a checkbox de Practice room usa o
  label inteiro de 44 px como hit area (o `<input>` nativo pode ser 20×20 por dentro, como hoje).
- Contraste AA em todos os textos (inclusive placeholders) em dark e light; nenhum texto cortado;
  nenhum overflow horizontal; `prefers-reduced-motion` desliga o pulso e as transições.

### Mobile, desktop e não-rolagem

- **Desktop 1440×900**: todos os 48 estados (16 × 3 opções) cabem exatamente em 900 px de altura
  (0 scroll vertical), sem scroll horizontal.
- **Mobile 390×844**: sem overflow horizontal em nenhum estado. Na Opção A: home 51 px de rolagem,
  fila casual 53 px, ranked bloqueado 162 px, reconexão 119 px, deck inválido 294 px (lista longa);
  sala 55 px; formulários Private/Join 338 px (página de formulário pode rolar). Na Opção B:
  home/fila/reconnect **0 px**; deck inválido 67 px; private/room iguais. Na Opção C: home/deck
  103 px, fila 0 px, ranked bloqueado 222 px, deck inválido 220 px. O hub nunca prende a rolagem
  horizontal e os cartões de sala/watch em 2 colunas no 390 deixam o home perto de uma dobra.
- **Paisagem 844×390**: o hub rola verticalmente (altura curta; permitido pela issue), sem
  overflow horizontal; a Opção B é a mais curta (211–208 px de rolagem) por usar abas.
- A mesa de jogo (`/practice`, `/online/room`, `/online/watch` board) não entra nesta proposta e
  continua sem scroll; nenhum CSS de produção foi alterado.

### Fora de escopo deste PR / próximos passos

- **Sem código de produção**: implementar a Opção A (ou a escolhida) em outro PR, com E2E
  Playwright no CI (dois contextos de browser para fila/sala/convite/rematch, seed e decks fixos;
  mobile 390×844 e desktop 1440×900; zero scroll horizontal; alvos 44 px; aria-live na fila).
- **Conta + rating**: autenticação e fila ranqueada dependem de backend; a UI já tem os estados
  guest/logado/bloqueado definidos. Até existir, o CTA de Sign in leva a `/login` e um ranked
  indisponível responde com erro inline + Retry, sem número inventado.
- **Protocolo**: estimativa é copy estática (“Usually under a minute.” / “Usually under 2 min.”),
  não um cálculo; o tempo decorrido é local desde o `join` aceito (se um dia o servidor expuser
  `queuedAt`, a UI só troca a origem do número). Esconder a fila é local (mantém o WS); sair da
  página cancela a busca como hoje (sem persistência nova de fila).
- **`onlineDeckOptions`**: expor decks salvos inválidos + issues para habilitar o estado
  `deck-invalid` com mensagens reais; `loadDeckCatalog` já carrega os salvos, falta o mapeamento
  de legalidade/issues para o hub.
- **Shell**: marcar Play ativo em `/online` e alinhar o breadcrumb “Online” (pequeno ajuste de
  `nav.ts`/`SiteShell`).

## Como reproduzir

```bash
# mockups + screenshots + snapshots ARIA + audit + summary (108 páginas)
node factory/proposals/play-hub/tools/capture.mjs

# baseline do /online atual (com um servidor local rodando)
pnpm dev --port 3210
CURRENT_BASE_URL=http://localhost:3210 node factory/proposals/play-hub/tools/audit-current.mjs
```

`capture.mjs` sai com código 0 quando `evidence/summary.json.problems` está vazio; ele gera
108 PNGs em `screenshots/option-{a,b,c}/`, 108 snapshots ARIA em `evidence/aria/`, e
`evidence/audit.json` (métricas por página + resultados das interações + reduced motion).
Nenhum PNG foi aberto/lido durante a revisão (o modelo não aceita imagens): a avaliação de craft
usou `ariaSnapshot`, `getComputedStyle`, `getBoundingClientRect`, cálculo de contraste WCAG e um
teste de interação real dos fluxos no Chromium headless. A prova visual fica para o review humano
e o CI/E2E na implementação.
