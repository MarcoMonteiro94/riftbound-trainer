# Evidências de craft e auditoria (texto) — #996

Conforme a restrição do ambiente, **nenhum PNG foi aberto/lido** nesta tarefa (o modelo não
aceita imagens). A revisão de craft dos mockups e a auditoria do hub atual foram feitas com
Chromium headless via Playwright, medindo `getBoundingClientRect`, `getComputedStyle`, contraste
WCAG calculado (texto + placeholder), overflow/scroll, clipping, alvos efetivos de toque,
`ariaSnapshot`, regiões vivas e um teste de interação real dos fluxos. Os PNGs em
`screenshots/` e em `audit/` existem para o review humano.

Este PR é só de craft: **nenhum código de produção foi alterado**. A prova em jogo real de
bug/regra/efeito não se aplica aqui; o baseline abaixo roda o `/online` real no Next dev server
(guest, sem banco) e os mockups são HTML estático com os tokens reais de `src/app/tokens.css` e a
arte real de `scripts/play/art/`.

## Como reproduzir

```bash
# 1) Mockups: gera 108 screenshots, 108 snapshots ARIA, audit.json e summary.json
node factory/proposals/play-hub/tools/capture.mjs

# 2) Baseline do /online real (num servidor local)
pnpm dev --port 3210
CURRENT_BASE_URL=http://localhost:3210 node factory/proposals/play-hub/tools/audit-current.mjs
```

`capture.mjs` sai com código 0 quando `evidence/summary.json.problems` está vazio. Cada problema
lista `opção/viewport/tema/estado: motivo`.

## 1. Auditoria do hub `/online` atual (baseline real)

Fonte: [`audit/current-audit.json`](./audit/current-audit.json) e 9 PNGs em [`audit/`](./audit/)
(`desktop-1440`, `mobile-390`, `landscape-844` × dark/light, mais `*-quickmatch.png` após clicar
em Quick match). Renderizado no `/online` real (guest sem conta, `loadDeckCatalog` sem banco → só
starters), dark+light, com o `SiteShell` completo (sidebar, topbar, rodapé, tab bar mobile).

### Números medidos

| Viewport      | Tema  | `scrollWidth` | `scrollHeight` / viewport | Hub (`main`) | Quick match top | Quick match abaixo da dobra? | Regiões vivas iniciais |
| ------------- | ----- | ------------- | ------------------------- | ------------ | --------------- | ---------------------------- | ---------------------- |
| desktop-1440  | dark  | 1440          | 1237 / 900                | 900          | 639             | não                          | 0                      |
| desktop-1440  | light | 1440          | 1237 / 900                | 900          | 639             | não                          | 0                      |
| mobile-390    | dark  | 390           | 1993 / 844                | 1123         | 972             | **sim**                      | 0                      |
| mobile-390    | light | 390           | 1993 / 844                | 1123         | 972             | **sim**                      | 0                      |
| landscape-844 | dark  | 844           | 1563 / 390                | 723          | 643             | **sim**                      | 0                      |
| landscape-844 | light | 844           | 1563 / 390                | 723          | 643             | **sim**                      | 0                      |

- Sem overflow horizontal em nenhum viewport (o problema é hierarquia/altura, não overflow).
- Headings visíveis no hub: apenas `Online 1v1`, `Create room`, `Join with code`; a seção
  “More ways to play” é só `aria-label` (sem heading visível). O rodapé do shell empurra a página
  para 1237 px no desktop (hub acaba em 900, footer começa em ~954).
- Após clicar em Quick match sem servidor: aparece `Lost the connection to the game server.`
  inline; `hasTimer=false`, sem Cancel (o estado de espera nem chegou a existir), sem Retry.
  Nenhuma menção a `ranked`, rating ou conta dentro do hub (só o “Guest / Sign in” do shell).
- Alvo medido: `input[data-testid="online-practice"]` (checkbox) tem 20×20 px brutos; o label
  `.checkField` tem `min-height: 44px` e é a hit area real. Não é um bloqueio, mas o input
  aparenta ser pequeno.

### Achados (hierarquia, cliques, estados vazios/erro, mobile)

- **Hierarquia**: o único botão dourado é **Create room**, o caminho menos frequente; os dois
  formulários de sala dominam o topo e o `Quick match` é um fragmento (select nativo + botão
  secundário) no fim da página, dentro de `.coming` sem título visível. `WatchEntry` também é só
  formulário. `h1` “Online 1v1” não diz o que fazer.
- **Cliques até jogar**: desktop create room = nome/seed/practice + Create → esperar no lobby →
  copiar link só depois de entrar; join = nome + código + Join; quick match = rolar, abrir o
  select de deck (sem arte/legalidade), clicar Quick match. Não há escolha Casual/Ranked, nem
  deck inválido, nem estado de rating. No mobile o Quick match está em `y=972` (abaixo de 844).
- **Estados vazios/erro**: fila só com “Searching for an opponent…” + Cancel (sem tempo
  decorrido/estimativa, sem Hide, sem reconexão); erro “Lost the connection…” sem Retry nem
  orientação; erro de seed é um banner no topo da página, longe do campo; watch/join repetem a
  mensagem de código sem feedback de cópia/foco; a queda de conexão/sala não tem pista de
  “Reconnecting / Paused” no hub.
- **Conta**: o hub não explica que Casual funciona sem conta nem que Ranked depende de
  conta+rating; `Ranked` não existe em nenhuma superfície; o `/online` não marca Play como ativo
  na sidebar/tab bar (o `isActivePath` de `/online` não bate em `/play`), então a navegação não
  indica onde a pessoa está além do breadcrumb “Online”.
- **Mobile**: 1993 px de página, 1123 px de hub, dois formulários empilhados; Quick match abaixo
  da dobra; alvos em geral 44 px (botões/inputs do `.primary/.secondary`), tab bar fixa cobre a
  parte de baixo e exige o padding; o cartão de convite só aparece dentro do lobby.

## 2. Matriz do mockup e resultado do audit

`capture.mjs` gera **108 PNGs** (36 por opção) e **108 snapshots ARIA** (um por página auditada)
em `evidence/aria/`:

| Viewport                | Tema  | Estados capturados/auditados                                                                                                                                                                                     | Páginas (3 opções) |
| ----------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -----------------: |
| desktop-1440 (1440×900) | dark  | todos os 16: `home`, `signed-in`, `deck`, `deck-invalid`, `casual-queue`, `casual-hidden`, `ranked-locked`, `ranked-queue`, `private`, `room`, `join-error`, `watch`, `in-match`, `result`, `error`, `reconnect` |                 48 |
| desktop-1440 (1440×900) | light | `home`, `casual-queue`, `ranked-locked`, `result`                                                                                                                                                                |                 12 |
| mobile-390 (390×844)    | dark  | `home`, `deck`, `deck-invalid`, `casual-queue`, `casual-hidden`, `ranked-locked`, `ranked-queue`, `private`, `room`, `watch`, `result`, `reconnect`                                                              |                 36 |
| mobile-390 (390×844)    | light | `home`, `casual-queue`                                                                                                                                                                                           |                  6 |
| landscape-844 (844×390) | dark  | `home`, `casual-queue`                                                                                                                                                                                           |                  6 |

Total: **108 screenshots**, **108 páginas auditadas**, **3 opções × 16 estados**, **108 snapshots
ARIA**, 0 problemas em [`evidence/summary.json`](./evidence/summary.json).

```json
{
  "screenshots": 108,
  "auditedPages": 108,
  "options": 3,
  "states": 16,
  "problems": [],
  "interactions": {
    "a": { "problems": 0, "errors": 0 },
    "b": { "problems": 0, "errors": 0 },
    "c": { "problems": 0, "errors": 0 },
    "b-mobile-tabs": { "problems": 0, "errors": 0 }
  }
}
```

### Layout e scroll (por viewport/tema)

| Grupo              | Páginas | Maior `scrollNeeded` | Observação                                                                             | Contraste mínimo |
| ------------------ | ------: | -------------------: | -------------------------------------------------------------------------------------- | ---------------: |
| desktop-1440 dark  |      48 |                **0** | Todos os 16 estados × 3 opções cabem em 900 px (`scrollHeight === 900`)                |           5.23:1 |
| desktop-1440 light |      12 |                **0** | Idem para os 4 estados light                                                           |           4.51:1 |
| mobile-390 dark    |      36 |               338 px | home/fila cabem ou rolam pouco; maior rolagem é `private` (formulário longo, 3 opções) |           5.23:1 |
| mobile-390 light   |       6 |               103 px | `home` da Opção C (103 px); `home` A 51 px; `casual-queue` A 53 px; B 0 px             |           4.51:1 |
| landscape-844 dark |       6 |               378 px | Hub rola na altura curta (permitido); sem overflow horizontal                          |           5.34:1 |

Detalhe mobile dark (390×844) para home/fila/estados-chave (`scrollNeeded`):

| Estado          | Opção A | Opção B | Opção C |
| --------------- | ------: | ------: | ------: |
| `home`          |   51 px |    0 px |  103 px |
| `casual-queue`  |   53 px |    0 px |    0 px |
| `ranked-queue`  |   67 px |    0 px |    0 px |
| `ranked-locked` |  162 px |    0 px |  222 px |
| `reconnect`     |  119 px |    0 px |    0 px |
| `deck-invalid`  |  294 px |   67 px |  220 px |
| `private`       |  338 px |  338 px |  338 px |
| `room`          |   55 px |   55 px |   55 px |

Nenhuma página tem overflow horizontal (`scrollWidth === innerWidth`), nenhum elemento passa de
`x < -1`/`x > innerWidth + 1` (checado em todos os descendentes do `.shell`).

### Contraste, alvos, clipping e semântica

- **Contraste AA**: todos os textos visíveis + placeholders foram calculados por composição de
  fundos (alpha composta até a raiz), excluindo apenas texto de controles desabilitados/inert.
  **0 falhas** em todas as 108 páginas; mínimo dark **5.23:1**, light **4.51:1**, paisagem
  **5.34:1**. (O menor valor light é texto muted/já legível sobre superfície tintada; o
  “Selected” do badge gold na Opção C foi corrigido de 4.27:1 para `--color-text`, ver craft
  critique abaixo.)
- **Alvos**: 10–21 controles interativos visíveis por página; **0 abaixo de 44×44** na hit area
  efetiva (checkbox/radio usam o `<label>` inteiro; inputs/botões/links/summary/tabs ≥44).
- **Texto cortado**: 0 elementos com texto próprio e `scrollWidth/Height > clientWidth/Height`
  sob `overflow: hidden/clip` em todas as páginas.
- **Um primário dourado**: 0–1 botão `.btn-primary:not(:disabled)` visível por página
  (ex.: home 1 = Find; fila 0; ranked bloqueado 1 = Sign in; private 1 = Create; room 1 = Ready;
  watch 1 = Watch room; result 1 = Rematch; error 1 = Try again; deck-invalid 0).
- **Semântica**: exatamente 1 `h1` e 1 `<main>` por página; 0 `data-testid` duplicado; controles
  de revisão (`proposal-demo`) ausentes em `?capture=1`. Regiões vivas conferidas por estado:
  - fila casual/ranked: `queue-status` com `role="status"`, `aria-live="polite"`,
    `aria-atomic="true"` e texto “Searching for a Casual/Ranked opponent…”; timer
    `role="timer"` com `aria-label="Elapsed m:ss"` fora da região viva;
  - fila oculta: barra com `queue-status` vivo + `Show`/`Cancel search` + timer;
  - `ranked-locked`: aviso “Ranked needs an account” com o texto completo, `Sign in to play
Ranked` primário, `Play Casual instead`, sem Find; tile Ranked com `aria-checked="true"`;
  - `join-error`: `join-code` com `aria-invalid="true"`, valor `ABC`, erro `role="alert"` com o
    texto “Enter a room code (4–16 uppercase letters and digits).”;
  - `error`: alerta `role="alert"` “Could not reach the game server…” + Retry, sem status de fila;
  - `reconnect`: banner `role="status"` “Connection lost. Reconnecting…” + timer
    `aria-label="Elapsed 0:14, paused"` (`data-paused="true"`) + Try again/Hide/Cancel; o título
    da fila não é região viva nesse estado (evita anúncio duplicado);
  - `room`/`result`/`watch`: status de cópia, ready e rematch com `role="status"`;
    `in-match`/`result` títulos `h1` “Match in progress”/“Match result”, headline “Victory”.
- **`prefers-reduced-motion`**: com `reducedMotion: "reduce"`, `.queue-pulse` tem
  `animationName: "none"`, `transitionDuration: 0s`; `.btn`/`.mode-tile` com transição 0 s (as
  três opções).

### Interações reais testadas no Chromium headless

Todas as opções A/B/C (desktop 1440×900, `?capture=1`) + abas mobile da B: **0 problemas, 0 erros
de página**. Cada fluxo verifica DOM, texto, atributos, foco e disabled:

- **Deck**: A/B abrem `Change` → picker com 4 opções → selecionar “Budget Aggro” mostra
  `deck-issues` (38 cards), desabilita `Use deck` → selecionar Garen habilita `Use deck` → usar
  troca `selected-deck-name` e fecha o picker. C clica `deck-card-saved-budget` → issues +
  `find-match` desabilitado; clicar Garen limpa issues, marca `aria-checked` e reabilita Find.
- **Ranked bloqueado → conta**: guest clica Ranked → `ranked-locked` visível, `find-match`
  ausente, foco permanece em `mode-ranked`; “Play Casual instead” volta ao Casual; Ranked →
  “Sign in to play Ranked” → chip `signed-in`, label “Find Ranked match”, foco em `find-match`;
  clicar inicia fila “Searching for a Ranked opponent…”, timer `role="timer"` avançando
  (aria-label 0:14 → 0:15 em 1,15 s), foco em `queue-cancel`.
- **Fila**: Hide → barra com `queue-show` focado + `queue-hide` ausente; Show → painel com
  `queue-hide` focado; Cancel → `find-match` focado + `hub-notice` “Search cancelled.”;
  `casual-hidden` (demo state) mostra barra e Cancel volta ao home; `reconnect` mostra banner,
  timer pausado e Retry limpa o banner; `error` mostra alerta e Retry inicia a fila.
- **Sala privada / código**: `private` → `join-code` vazio; digitar `abc` virou `ABC`; submit
  → `join-error` `role="alert"` com o texto, `aria-invalid="true"`, foco em `join-code`; digitar
  `abcd2345` → `room-code` `ABCD2345`, `copy-invite` focado; Copy → botão “Link copied” +
  status “Invite link copied”; Ready → status “You're ready”, Cancel ready focado; Cancel ready
  → Ready habilitado/focado; Leave room → home. Create room → room `ABCD2345` → leave; static
  `join-error` (valor `ABC`, `aria-invalid=true`); join inline do home (A/B) com erro e depois
  código válido → room.
- **Watch**: (A/B) watch inline do home válido → view `watch` com status “Opening room
  ABCD2345…”; `watch` → `watch-room` focado; código inválido `z` → `watch-error` `role="alert"`
  e foco em `watch-code`. C: “Private room”/“Watch a match” abrem as views e “Back to play” volta.
- **Resultado / em partida**: `result` → Rematch vira desabilitado “Waiting for Opponent…” e
  `rematch-status` “Rematch requested…”; Back to play → home. `in-match` → Return to table →
  status “Opening the table…”; Leave room → home.
- **Demo**: sem `capture=1`, “Proposal demo” abre o painel, 16 botões de estado alternam
  (`casual-queue` mostra a fila), o botão de tema troca `data-theme` para light e Close fecha.
- **Abas mobile (Opção B)**: 390×844 → `btab-private` mostra “Create a room” e esconde o
  `find-panel`; `btab-watch` mostra o form de watch e esconde o private; `btab-play` volta ao
  Find. 0 problemas/erros.

## 3. Craft critique (sem ler imagens) — problemas encontrados e corrigidos

A revisão foi feita na matriz acima com Playwright (snapshot de acessibilidade,
`getComputedStyle`, bounding boxes, contraste e interações), sem abrir nenhum PNG. Achados e
correções durante o estudo:

1. **Contraste do chip “Selected” na Opção C (light)**: o badge `.badge-gold` com
   `color: var(--color-primary)` sobre `--color-primary-soft` composto com o card selecionado
   dava **4.27:1** (< 4.5 AA para 11 px). Corrigido `.badge-gold`/`.chip-gold` para
   `color: var(--color-text)` mantendo borda/fundo gold; o contorno dourado de 2 px e o chip
   continuam diferenciando o selecionado. Resultado: 0 falhas de contraste em 108 páginas.
2. **Deck row da Opção A quebrava em duas linhas no celular**: o botão “Change deck” com ícone
   - `flex-basis: 160px` jogava o botão para a linha de baixo (`deck-row` 118 px de altura).
     Trocado o rótulo visível para “Change” (nome acessível “Change deck”), `flex-basis: 100px`,
     arte 40×56 e nome 15 px no ≤480: o deck row vira uma linha só e o home mobile A caiu de 113 px
     para **51 px** de rolagem.
3. **Opção A `deck-invalid` passava 47 px do viewport desktop**: o picker em 1 coluna deixava o
   hub em 893 px. Picker em grade 2×2 no desktop (1 coluna só no ≤720) → **0 scroll** no
   desktop em todos os estados.
4. **Cartões Private/Watch empilhados no 390**: ocupavam ~400 px; em 2 colunas (1 coluna só
   < 360) e textos curtos (“Join with a code or create a room.” / “Enter a room code to watch.”)
   economizaram ~180 px, levando `casual-queue` A para 53 px e B para 0 px de rolagem.
5. **Anúncio duplicado na reconexão**: banner `role="status"` + título da fila
   `role="status"` anunciavam duas frases. Na reconexão, só o banner é região viva; o título da
   fila continua visível mas fora de `aria-live` (timer pausado com `aria-label` “…, paused”).
6. **Landmark e heading**: o hub do mockup era um `<div class="hub">`; virou
   `<main class="hub" id="main-content">`. O `h1` da home virou “Play online” e o cartão tem
   `h2` “Find a match”, eliminando título duplicado; a seção “More ways to play” tem título
   visível (na Opção C), corrigindo a ausência de heading do hub atual.
7. **Controles de revisão**: os botões do painel “Proposal demo” foram elevados para 44 px e o
   painel é escondido por completo em `?capture=1`, então não interferem nas medições de
   alvos/overflow/contraste dos screenshots.
8. **Placeholders**: o audit passou a medir também o contraste do `::placeholder`; com os tokens
   atuais (#8fa2a7 dark / #596468 light) todos passam AA; nenhum placeholder ficou fora.
9. **Testes de foco/ordem**: o primeiro teste revelou que o foco perdia o alvo após
   Hide/Show/Cancel/erro de código; `render(focusId)` passou a devolver o foco ao controle
   correspondente (Show, Hide, Find, campo com erro, Copy invite, Cancel ready, etc.), tudo
   conferido nas interações.

## 4. Limitações e o que fica para a implementação

- Os mockups são estáticos (sem Next/React, sem WebSocket real): “Sign in”, copiar convite,
  criar/entrar em sala, rematch e watch simulam a transição de estado; a validação de código,
  o uppercase automático, os erros e o foco seguem o contrato real (`ONLINE_ROOM_CODE`,
  `CopyInviteButton`, `OnlineResultRematch`, `connectQuickMatch`).
- O tempo decorrido da fila é local e atualiza a cada 1 s (testado 0:14 → 0:15); a estimativa é
  copy estática, não uma promessa. Não há persistência de fila entre rotas/reload.
- Rating “1240” é fixture visual; em produção só aparece com backend de conta+rating. Enquanto
  não existir, Ranked mostra o aviso de guest/Sign in e um erro inline com Retry se o serviço
  não estiver disponível, sem inventar número.
- O rodapé institucional do `SiteShell` não é desenhado no mockup; a página real continua com
  ele (fora do fluxo do hub).
- O PR é só de docs/mockups/proposta: **não há mudança visível de UI de produção**, logo não há
  spec E2E de app neste PR. A implementação futura deve trazer E2E Playwright no CI (dois
  contextos de browser, seed/decks fixos, fila/sala/convite/rematch, 1440×900 e 390×844, zero
  scroll horizontal, alvos 44 px, `aria-live` na fila); o `tools/capture.mjs` já exercita esses
  mesmos fluxos nos mockups e serve de base para os seletores/testids propostos.
- Nenhuma alteração em `DESIGN.md` (arquivo local fora do git) foi feita neste PR; as decisões
  de craft estão registradas aqui e no README.
