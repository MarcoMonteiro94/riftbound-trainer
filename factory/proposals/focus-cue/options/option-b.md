# Opção B — Spotlight

**Ideia**: não criar uma faixa nova; tratar o cromo que já existe como um palco. O header ganha
um chip de estado com ícone + título + subtítulo, a placa do jogador ativo ganha halo e um pulso
curto, o lado ativo da mesa recebe uma luz baixa (gradiente), o botão primário ganha um beacon
(anel + sombra) e, no painel desktop, um bloco “Focus” maior assume o lugar do antigo
`PriorityNotice`. Tudo continua no fluxo (nada flutua sobre cartas/controles) e a altura toda do
campo é preservada.

Mockup: [`../mockups/option-b.html`](../mockups/option-b.html).

Screenshots:

- Desktop 1440×900: [`priority`](../screenshots/option-b/desktop-1440-priority.png),
  [`decision`](../screenshots/option-b/desktop-1440-decision.png),
  [`waiting`](../screenshots/option-b/desktop-1440-waiting.png),
  [`sound-settings`](../screenshots/option-b/desktop-1440-sound-settings.png)
- Mobile 390×844: [`priority`](../screenshots/option-b/mobile-390-priority.png),
  [`decision`](../screenshots/option-b/mobile-390-decision.png)
- Paisagem 844×390: [`priority`](../screenshots/option-b/landscape-844-priority.png),
  [`decision`](../screenshots/option-b/landscape-844-decision.png)

## Anatomia visual

- **Header spotlight chip** (`.spotlight-chip`): mostra os olhos do estado (`icon 15px`) +
  título em Archivo 14px + sub mono/Barlow 10.5px (`Turn 3 · Chain 1`, `Showdown · Void Gate`,
  `Turn 3 · Decision`, `Turn 3 · Bia's turn`). Em `you` usa `--color-primary-soft` +
  `--color-primary-line` e texto gold; em waiting fica neutro com ampulheta. Substitui o texto
  simples de status no header do online, então aparece no desktop e no celular.
- **Painel Focus** (desktop): `.focus-hero` (262×130 no mockup) com kicker `FOCUS`, ícone,
  título Archivo 20px, detalhe e dica acionável (“Respond, or Resolve the top item.”,
  “Play a Reaction or Pass Focus.”, “Play a card or End Turn.”). Fica no lugar do
  `PriorityNotice`; Chain/Decision/log continuam abaixo.
- **Placas**: a placa ativa ganha halo (`box-shadow` em duas camadas + `animation: spotIn` 900ms)
  e a placa carrega `.plate-task` (`Your Priority`, `Taking the turn`, `Waiting`). Em waiting a
  placa do oponente acende em gold; no seu turno a sua acende em teal.
- **Palco**: o lado ativo (`side[data-active="true"]`) recebe um gradiente bem baixo (12% do
  acento do lado) e o contorno da placa; nada de opacidade em cartas, então a leitura do campo
  não muda.
- **Ação primária**: `.action-btn` ganha beacon: borda gold + anel expandindo (`::after`,
  transform/opacity) por 1.4s na entrada do estado; o estado final mantém a borda gold. No
  decision, o `Confirm` recebe o mesmo beacon. `prefers-reduced-motion` remove as animações
  mantendo o destaque estático.
- **Waiting/oponente**: chip “Waiting for Bia” + sub “Turn 3 · Bia's turn”; hero “Waiting for
  Bia” com “You'll get Priority if Bia passes.”; placa do oponente acesa; botão primário vira o
  dock vazio “Waiting”/“Match over” (e some no decision do próprio assento).
- **Resultado/rematch**: overlay existente por cima do board congelado; o chip vira “Victory” /
  `8 – 5 · First to 8` e o cue de `rematch` toca quando o oponente vota.

### Medidas observadas no mockup

- Desktop: header 53px; chip 127×36.7 em x=139; `.focus-hero` 262×130 em x=1173 y=124; ação
  104×44; nenhum scroll; rail não existe (o board usa a altura toda).
- Mobile: header 53px; chip 127×36.7 dentro do header; ação 101×44; nenhum scroll; o detalhe
  completo fica no hero (desktop) e, no celular, o título+sub do chip + tarefa da placa + botão
  primário carregam o estado (o sheet de decisão mostra a pergunta completa).
- Paisagem: header 45px; chip 127×36.7; ação 93×44; sem scroll.
- Auditoria: alvos ≥44px, 0 cortes/out-of-bounds, 0 sobreposições novas, contraste mínimo
  5.82:1 (dark) / 4.57:1 (light). Cuidado extra: o chip no header não pode empurrar Leave/score/
  som em 320–390px. No mockup o header é `flex-wrap: nowrap`, `.header-status` tem `min-width: 0`
  e em 390px o chip ocupa 127px ao lado do Leave (67px), score (~100px) e som (44px) — medido
  sem corte. Se o nome do oponente for muito longo, o sub do chip pode truncar por ellipsis (o
  texto completo fica no hero desktop/tarefa da placa/aria-live); na implementação, encurtar o
  sub no celular é preferível a ellipsis.

## Som (Rift Motif)

- 11 cues sintetizadas; timbres de triângulo/vidro com transiente curto de ruído (pluck),
  frases de 2–3 notas:
  - `your-turn`: D4 293.66 → A4 440 → D5 587.33;
  - `your-priority`: A4 440 → E5 659.25;
  - `your-focus`: C5 523.25 + G5 783.99 (intervalo de quinta, “vidro”);
  - `your-decision`: E5 659.25, A5 880, E5 659.25 (três pulsos);
  - `opponent-pass`: 164.81 Hz + tick 900Hz; `opponent-play`: tick de papel 55ms;
  - `chain-resolve`: F4 349.23 → D4 293.66 → A3 220 (descendo);
  - `showdown-open`: 130.81 Hz (sawtooth suave) + 196 Hz;
  - `result-win`: arpejo A–C#–E–A–C#; `result-loss`: D4→Bb3→F3; `rematch`: C5→E5.
- Haptics opt-in (`riftbound.cues.haptics`, default `false`) disponível no diálogo para turn,
  priority, focus, decision, opponent-pass, resolve, showdown, result e rematch.

## Controles de som

Mesmo diálogo da A (switch, volume, status, Last cue, Test por cue, Close/Escape) com o acréscimo
do toggle **Haptics** (só aparece em B/C; desligado por padrão). Chaves separadas da música.

## Prós / contras

**Prós**: não gasta altura de layout; é o mais expressivo e “sente-se” o momento mesmo de canto
de olho; o hero do painel desktop dá instrução completa; a luz lateral reforça de quem é o turno
sem escurecer as cartas.

**Contras / riscos**: mais superfícies visuais e animações para manter (chip, hero, halo, palco,
beacon, `Confirm`); o pulso/glow pode competir com Showdown/Contested (que já usam gold) e com
o destaque de carta jogável (teal); no celular o detalhe textual completo não fica visível
(só título+sub+placa+ação) — o som e o botão primário carregam mais peso; precisa de mais testes
de reduced-motion (ainda simples) e de contraste de halo/luz; o beacon do botão é mais chamativo
que o “anel curto” da A.

## Aceite específico

- Unit: chip renderiza título/sub/ícone por estado; hero só no desktop; `data-active` propaga
  para placa/lado; classes do beacon; `prefers-reduced-motion` desliga `spotIn`, `beacon`,
  `beaconRing` e mantém borda estática; contraste do chip nos dois temas.
- E2E: em 1440×900, 390×844 e 844×390 o chip está visível e com o título certo; em
  turn/priority/focus/decision o botão primário/`Confirm` tem `data-cued` ou borda gold; nenhum
  scroll; chip/hero/placa não intersectam `.card-art`, `.hand-card`, `.bf` ou controles do header;
  no celular `decision` o sheet não cobre o chip/placa; o cue correspondente dispara e persiste
  com reload (mesmo contrato de som da A).
- Visual: contraste do chip/hero/placa ≥ AA; foco de teclado; 44px; testar que o hero não
  empurra a chain/decision para fora do painel em 900×600/1280×720 (painel nunca rola).

## Implementação sugerida

1. Um componente `SpotlightChip` no header (status slot) e `FocusHero` no topo do painel
   desktop; estado derivado compartilhado com as outras opções.
2. Classes/atributos em `PlayerPlate`/lado/`ChainAction`/`DecisionHost` para halo, palco e
   beacon; nada muda em lógica de jogo.
3. Cue store/provider com receitas “Rift Motif” e store de haptics; mesma tabela de derivação pura.
4. Testes de layout em desktop curto e mobile; `prefers-reduced-motion` cobre todas as animações.
