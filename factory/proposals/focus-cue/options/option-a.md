# Opção A — Focus Rail (recomendada)

**Ideia**: uma faixa de foco persistente e fina, logo abaixo do header, presente em todas as
larguras (desktop 1440×900, celular 390×844 e paisagem 844×390). Ela é uma linha do layout — não
um toast, não um overlay — então nunca cobre cartas/controles e não cria scroll. O som de “table
bell” é o canal principal; o rail, a placa ativa e um anel curto na ação primária confirmam o que
mudou.

Mockup: [`../mockups/option-a.html`](../mockups/option-a.html) (estados via
`?state=turn|priority|focus|decision|waiting|opponent|result`, `?theme=light`, `?capture=1`).

Screenshots:

- Desktop 1440×900: [`priority`](../screenshots/option-a/desktop-1440-priority.png),
  [`decision`](../screenshots/option-a/desktop-1440-decision.png),
  [`waiting`](../screenshots/option-a/desktop-1440-waiting.png),
  [`sound-settings`](../screenshots/option-a/desktop-1440-sound-settings.png)
- Mobile 390×844: [`priority`](../screenshots/option-a/mobile-390-priority.png),
  [`decision`](../screenshots/option-a/mobile-390-decision.png)
- Paisagem 844×390: [`priority`](../screenshots/option-a/landscape-844-priority.png),
  [`decision`](../screenshots/option-a/landscape-844-decision.png)

## Anatomia visual

- **Rail** (`.focus-rail`): grid `ícone | título + detalhe | chip`.
  - Estados `you` (turn/priority/focus/decision): fundo `--color-primary-soft` misturado ao bg,
    borda inferior `--color-primary-line`, ícone e título em `--color-primary`; título em Archivo
    15px (14px no celular), detalhe Barlow 11.5px, chip mono 10px uppercase.
  - `waiting`/`opponent`: superfície neutra, ícone de ampulheta, título em `--color-text`,
    detalhe “Bia has the turn. The table updates when Bia acts.”; a placa do oponente é a ativa.
  - `decision`: ícone de alerta, título “Your decision”, detalhe “You have a decision to make.
    Answer the decision to continue.”, chip `Decision`; o `DecisionHost`/sheet existentes continuam
    sendo a ação. Recomendação híbrida: aplicar aqui também o alerta persistente da Opção C no
    cartão/sheet de decisão.
  - `result`: título “Victory/Defeat”, chip `Match complete`; o overlay de resultado existente
    permanece por cima da mesa congelada (o rail não o substitui).
- **Chip**: `Main phase`, `Chain 1`, `Showdown`, `Decision`, `Waiting`, `Match complete`. É
  redundante de propósito com o texto (não depende de cor nem de posição).
- **Mesa**: a placa ativa mantém o realce existente (`border`/barra/`box-shadow`); a ação primária
  (`End Turn`/`Resolve`/`Pass Focus`, e `Confirm` no decision host) recebe um anel de 1.1s na troca
  de estado (`box-shadow` animado; sem mover layout). `prefers-reduced-motion` remove a animação e
  deixa o estado estático.
- **Painel desktop**: o `PriorityNotice` do painel é substituído pelo rail (não duplica); o painel
  fica com Turn, Chain, Decision e Turn log. No celular/paisagem o painel já era escondido, então o
  rail é o primeiro elemento abaixo do header e resolve o buraco atual.
- **Header**: status compacto continua (`Turn 3 · Your Priority · Chain 1`), placar e Room/Seed
  ficam; o botão de som (44×44) abre o diálogo proposto.

### Medidas observadas no mockup (audit)

- Desktop 1440×900: header 53px; rail 1440×40 em y=53; ação 104×44; placa ativa 148×54.
- Mobile 390×844: header 53px; rail 390×55.3 em y=53 (título/detalhe quebram em duas linhas,
  sem corte); ação 101×44; rail nav de 49px embaixo; nenhum scroll.
- Paisagem 844×390: header 45px; rail 844×36 em y=45; ação 93×44; nenhum scroll.
- Em `decision` no celular, o sheet modal existente fica acima do rail nav (bottom 48px) e o campo
  reserva a altura do sheet; no paisagem o sheet é modal sobre o campo (comportamento existente),
  mas o botão de ação some porque a decisão o substitui. O rail/placa nunca são cobertos.
- Auditoria: alvos interativos todos ≥44px (3–7 por página), 0 textos cortados/out-of-bounds,
  0 sobreposições novas com cartas/controles, contraste mínimo 5.82:1 (dark) / 4.79:1 (light).

## Som (Table Bell)

- 11 cues sintetizadas em WebAudio (sem arquivos): senoides/triângulos curtos para notas
  (attack ~8ms, decay 0.16–0.5s), ruído de papel curto para `opponent-play`, D maior pentatônico
  (D4 293.66, A4 440, D5 587.33, E5 659.25, A5 880 etc.) para as notas soarem coesas e
  nunca estridentes.
- `your-turn`: 293.66 → 440 Hz (duas notas subindo, ~0.34s cada).
- `your-priority`: 587.33 Hz com parcial suave em 880 Hz.
- `your-focus`: 659.25 Hz com brilho curto em 987.77 Hz.
- `your-decision`: pulso duplo 440 → 659.25 Hz (mais “urgente” sem ser alarme).
- `opponent-pass`: tick grave 196 Hz; `opponent-play`: ruído de papel 45ms; `chain-resolve`:
  392 → 293.66 Hz; `showdown-open`: 146.83 Hz + 220 Hz; `result-win`: arpejo curto
  D–F#–A–D; `result-loss`: 329.63 → 220 Hz; `rematch`: 440 → 587.33 Hz.
- Master = `volume * 0.55`; default de volume `0.4`. O resto (unlock, persistência, precedência,
  Test/Last cue, haptics opcional) está em [`../sound-plan.md`](../sound-plan.md).

## Controles de som

Botão de alto-falante 44×44 no header com `aria-label` (“Sound cues on”/“Sound cues muted”) e
`aria-haspopup="dialog"`; diálogo nativo/modal com:

- switch “Sound cues” (`role="switch"`, `aria-checked`) — chave `riftbound.cues.enabled` (default
  `true`; independente de `riftbound.music.*`, que segue desligada pela #848);
- range de volume com label + `<output>` (`riftbound.cues.volume`, default 0.4, clamp 0–1);
- status “Audio locked/ready” e “Last cue: …”;
- lista de cues com descrição e botão `Test` 44px cada;
- Close 44px, Escape fecha, foco/aria-expanded volta ao botão.

Sem haptics na A pura (fica como complemento recomendado vindo da C, opt-in).

## Prós / contras

**Prós**: sempre visível em todos os viewports; previsível; não é overlay; uma única linha de
layout; o estado é legível de relance (ícone + frase + chip); fácil de implementar e testar
(`data-testid="focus-rail"`, texto estável); mantém a mesa como protagonista; o `PriorityNotice`
antigo sai do painel desktop sem perda.

**Contras / riscos**: consome 36–55px de altura (o campo reflui; em telas muito baixas já é o caso
do header); o detalhe longo precisa quebrar em duas linhas no celular (aceito e auditado sem
corte); se o Marco preferir que o gold apareça menos na tela, a variante `you` pode usar apenas
borda + ícone gold (mas a legibilidade atual é boa).

## Aceite específico

- Unit: snapshot/DOM de `.focus-rail` para turn/priority/focus/decision/waiting/result; classes
  `data-you`/`data-state`; `role="status"` + `aria-live="polite"`; texto de waiting nomeia o
  oponente; `prefers-reduced-motion` desliga `railCue`.
- Unit/E2E: em 1440×900, 390×844 e 844×390 o rail está visível (não some como o `PriorityNotice`
  atual), dentro do viewport; `scrollWidth/scrollHeight` do documento iguais ao viewport; bbox do
  rail não intersecta `.card-art`, `.hand-card`, `.battlefield`, `.plate`, botão primário ou
  header; no celular `decision` o alerta fica visível no sheet e o sheet não cobre o rail nem o
  rail nav.
- E2E de jogo real (reusar `tests/e2e/online/priority-chain-showdown.spec.ts`): o texto do rail
  acompanha cada transição (Your Turn → Your Priority → Resolve → Your Focus → Pass Focus →
  Waiting for Bia); o cue correspondente aparece em `data-last-cue`/`riftbound:cue` e no
  “Last cue” do diálogo; toggle/volume persistem após reload.
- Visual: contraste AA nos dois temas; foco de teclado visível no botão de som e nos controles do
  diálogo; nenhum alvo <44px.

## Implementação sugerida

1. Componente `FocusRail` alimentado por um estado derivado (reutilizar `derivePriorityState` +
   metadados de turn/chain/decision) e renderizado no slot novo/`banners` acima do body do
   `MatchTable` (somente quando `online` ou quando o derivador estiver habilitado).
2. Remover/condicionar `PriorityNotice` no painel desktop para não duplicar; manter os
   `data-testid`s de chain/decision existentes intactos.
3. Cue store/provider + `deriveFocusCues` (ver `sound-plan.md`), com `data-last-cue` na mesa e
   `riftbound:cue`.
4. Adicionar o alerta persistente `role="alert"` da C ao `DecisionHost`/sheet; adicionar toggle de
   haptics opt-in vindo da C se o Marco aceitar o complemento.
