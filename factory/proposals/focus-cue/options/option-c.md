# Opção C — Quiet Ledger (+ Haptics)

**Ideia**: nada de pulso, halo ou animação decorativa. A informação de foco vira um ledger curto e
legível: o header mostra ícone + estado, cada placa diz sua tarefa, o painel desktop troca o
bloco de prioridade por duas linhas `You`/`Bia` com estado e detalhe, a decisão ganha um alerta
persistente (`role="alert"`) no cartão/sheet, e o botão primário tem borda 2px estática. O som é
o mais suave (madeira + vidro) e, no celular, **haptics opt-in** funcionam como canal extra.

Mockup: [`../mockups/option-c.html`](../mockups/option-c.html).

Screenshots:

- Desktop 1440×900: [`priority`](../screenshots/option-c/desktop-1440-priority.png),
  [`decision`](../screenshots/option-c/desktop-1440-decision.png),
  [`waiting`](../screenshots/option-c/desktop-1440-waiting.png),
  [`sound-settings`](../screenshots/option-c/desktop-1440-sound-settings.png)
- Mobile 390×844: [`priority`](../screenshots/option-c/mobile-390-priority.png),
  [`decision`](../screenshots/option-c/mobile-390-decision.png)
- Paisagem 844×390: [`priority`](../screenshots/option-c/landscape-844-priority.png),
  [`decision`](../screenshots/option-c/landscape-844-decision.png)

## Anatomia visual

- **Header ledger** (`.ledger-status`): caixa pequena com ícone + título Archivo 13px + sub
  Barlow 10.5px (`Your Priority · Turn 3 · Chain 1`, `Waiting for Bia · Turn 3 · Bia's turn`,
  `Your decision · Turn 3 · Decision`). Estados `you` têm borda `--color-primary` e
  `--color-primary-soft`; os demais ficam neutros com ícone de ampulheta. Não depende de glow.
- **Placas**: a placa ativa usa borda `--color-text` + outline de 2px (sem `box-shadow` colorido)
  e mostra a tarefa (`Your Priority`, `Your decision`, `Taking the turn`, `Waiting`). O contraste
  vem de outline forte + texto; a barra lateral existente continua.
- **Painel Focus ledger** (desktop): duas linhas estáticas `You` / `Bia` com estado e detalhe
  (`Your Priority — Respond, or Resolve the top item.` / `Waiting — Waiting for you.`). A linha
  ativa tem fundo `--color-primary-soft` e o `who` em gold. Substitui o antigo `PriorityNotice`
  com mais texto e zero animação.
- **Decisão**: além do ledger/header/placa, o cartão desktop e o sheet mobile ganham
  `.decision-alert` (`role="alert"`) “Your decision — answer to continue.”, persistente até a
  resposta, com borda e texto gold. É o sinal que não depende de olhar para o canto nem de som.
- **Ação primária**: borda 2px `--color-primary-line` sempre no estado de ação; no `if cued` só
  reforça a cor de borda (sem animação). `Confirm` do decision é o primário gold (padrão).
- **Waiting/oponente**: título “Waiting for Bia” + detalhe “Bia has the turn. The table updates
  when Bia acts.”; linha `You` diz `Waiting`, linha `Bia` diz `Taking the turn`; placa do
  oponente com outline forte; nenhum som é disparado só por esperar.
- **Resultado/rematch**: overlay existente; ledger mostra `Victory` / `8 – 5 · First to 8`; cue de
  rematch quando o oponente vota.
- **Haptics**: `navigator.vibrate` com padrões curtos por cue (ex.: decision `[30,60,30,60,30]`,
  priority `[18,60,18]`, turn `[24,70,24]`), só quando o toggle opt-in está ligado e o dispositivo
  suporta; quando não suporta (iOS Safari, desktop), o som continua sendo o fallback e o diálogo
  mostra o switch mesmo assim? Proposta: esconder o toggle quando `navigator.vibrate` não existe
  ou mostrá-lo com nota “Not available on this device”. No mockup o switch aparece em B/C para
  revisão; a implementação deve consultar `typeof navigator.vibrate === "function"`.

### Medidas observadas no mockup

- Desktop: header 53px; ledger status 188×21 em x=139; `.ledger-panel` 262×110 em x=1173 y=124;
  `.decision-alert` 238×25 dentro do decision card; ação 104×44; nenhum scroll.
- Mobile: header 53px; ledger status 158×33.5 (duas linhas, sem corte) dentro do header; ação
  103×44; alerta 366×25 no sheet; sheet acima do rail nav; sem scroll.
- Paisagem: header 45px; ledger status 188×21; ação 95×44; sheet modal sobre o campo (comportamento
  existente), sem scroll; nenhum controle do header/rail coberto.
- Auditoria: alvos ≥44px, 0 cortes/out-of-bounds, 0 sobreposições novas, contraste mínimo
  5.71:1 (dark) / 4.57:1 (light).

## Som (Wood & Glass)

- 11 cues sintetizadas, mais “secas” e curtas: ruído de madeira em band-pass (30–60ms) como
  transiente + senoide suave de ping (0.16–0.4s). Nada de acorde longo.
  - `your-turn`: tick 2200 Hz + D5 523.25; `your-priority`: tick 2400 + E5 698.46;
  - `your-focus`: tick 2600 + G5 783.99; `your-decision`: dois ticks + E5 659.25;
  - `opponent-pass`: tick grave 700 Hz (sem nota); `opponent-play`: tick 1000 Hz;
  - `chain-resolve`: A4 440 caindo + tick 1800; `showdown-open`: thump 420 Hz + 196 Hz longo;
  - `result-win`: três pares tick+nota (C5, E5, G5); `result-loss`: tick grave + B3 246.94;
    `rematch`: tick 2300 + D5 587.33.
- Haptics opt-in; padrões em [`../sound-plan.md`](../sound-plan.md). Em mobile a vibração é um
  canal de primeira classe quando ligada; o som continua disponível e independente.

## Controles de som

Mesmo diálogo (switch, volume, status, Last cue, Test por cue, Close/Escape) + switch
**Haptics** (`riftbound.cues.haptics`, default `false`), separado da música. O botão de som no
header permanece 44×44 com ícone/estado. A lista de cues no diálogo é a mesma; `Test` toca e
atualiza “Last cue”.

## Prós / contras

**Prós**: o mais acessível e calmo; texto primeiro; zero dependência de animação; o alerta
persistente de decisão é o sinal mais robusto para quem tem dificuldade com som/visão periférica;
o ledger dá detalhe completo também no painel desktop; haptics cobre o celular sem som.

**Contras / riscos**: sem som/haptic, é o mais discreto dos três — se a pessoa não estiver
olhando para o header/placa, pode demorar mais para notar a troca; `navigator.vibrate` não é
universal (iOS Safari); o ledger desktop tem mais linhas de texto (mas cabe sem scroll no mockup);
o outline de 2px nas placas é menos “premium” que o halo, porém mais honesto e AA.

## Aceite específico

- Unit: DOM do ledger/status/panel por estado; alerta `role="alert"` visível só em decision e
  persistente; `prefers-reduced-motion` não muda nada visual (não há animação a desligar);
  contraste do outline/placa e do alerta nos dois temas; switch de haptics grava boolean e
  chama `navigator.vibrate` só quando habilitado/suportado (mock injetado).
- Unit player: quando `navigator.vibrate` não existe, não lança e o som continua; quando existe e
  o toggle está ligado, cada cue importante chama o padrão; `Test` de cue também vibra se ligado.
- E2E: em 1440×900, 390×844 e 844×390 o ledger/status/placa/action têm estado correto; em decision
  o alerta está visível no cartão/sheet e o sheet não cobre o controle de som/rail; sem scroll;
  bbox do ledger não intersecta cartas/controles; toggle/volume/haptics persistem após reload;
  `data-last-cue`/evento de cue nos mesmos momentos da A; foco/Escape/teclado no diálogo.
- Visual: contraste AA; alvos 44px; sem texto cortado no ledger mobile em 390 e 360px (testar
  320–390; o sub quebra ou encurta, nunca ellipsis em texto essencial).

## Implementação sugerida

1. Derivador puro compartilhado + componente `FocusLedger` (header status + painel `You/Bia`);
   `PlayerPlate` ganha `.plate-task`/outline estático; `DecisionHost`/sheet ganham o alerta
   `role="alert"`.
2. `ChainAction`/`Confirm`: borda 2px estática sem nova animação.
3. Cue store/provider “Wood & Glass” + preferência de haptics em store separado (mesmo padrão de
   subscribe/storage), com feature detection e padrões registrados por cue.
4. Testes de 320–390px e paisagem para o header/ledger e para o alerta da decisão.
