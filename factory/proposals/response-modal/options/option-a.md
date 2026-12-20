# Opção A — Respond dialog (recomendada)

**Ideia**: um único modal central, com scrim escuro e foco na resposta legal, que só aparece
quando o oponente agiu na Chain e o viewer tem resposta jogável. Mostra a carta/ação do oponente,
as respostas legais com custo “Payable”, um primário dourado **“Respond with Defy”** e um Pass
claramente secundário **“Pass — let Gust resolve”**. Minimizar devolve o tabuleiro sem passar.

Mockup: [`../mockups/option-a.html`](../mockups/option-a.html).

Screenshots:

- Desktop 1440×900: [`response`](../screenshots/option-a/desktop-1440-response.png),
  [`response-light`](../screenshots/option-a/desktop-1440-response-light.png),
  [`response-notimer`](../screenshots/option-a/desktop-1440-response-notimer.png),
  [`minimized`](../screenshots/option-a/desktop-1440-minimized.png),
  [`reconnect`](../screenshots/option-a/desktop-1440-reconnect.png),
  [`no-response`](../screenshots/option-a/desktop-1440-no-response.png),
  [`own-action`](../screenshots/option-a/desktop-1440-own-action.png)
- Mobile 390×844: [`response`](../screenshots/option-a/mobile-390-response.png),
  [`minimized`](../screenshots/option-a/mobile-390-minimized.png),
  [`no-response`](../screenshots/option-a/mobile-390-no-response.png),
  [`own-action`](../screenshots/option-a/mobile-390-own-action.png)
- Paisagem 844×390: [`response`](../screenshots/option-a/landscape-844-response.png),
  [`minimized`](../screenshots/option-a/landscape-844-minimized.png),
  [`no-response`](../screenshots/option-a/landscape-844-no-response.png),
  [`own-action`](../screenshots/option-a/landscape-844-own-action.png)

## Anatomia visual

- **Camada** `.response-layer`: `position: fixed; inset: 0; z-index: 80` sobre
  `--color-overlay`; centraliza o diálogo com `12px` de margem (8px no celular). O scrim não tem
  clique de fechar/passar — clicar fora não faz nada. Enquanto o modal está aberto, `#match-root`
  fica `inert` + `aria-hidden="true"`.
- **Diálogo** `.response-dialog`: 620px (374px no celular; 620px no paisagem), borda
  `--color-primary-line`, raio 8px, fundo `--color-surface`, sombra `--shadow-strong`. Alturas
  medidas: **392px** no desktop, **324px** no celular, **254px** no paisagem — sempre dentro do
  viewport, sem scroll interno.
- **Cabeçalho** `.response-head`: kicker mono dourado “Respond to Bia's spell”; título Archivo
  “Gust”; sub “Chaos · Spell · 1 Energy · Bia has the Chain”; chip de timer (`0:18`, “No timer” ou
  “Paused” no reconnect, `role="timer"` com `aria-label`); botão neutro “View board” (44px, ícone
  olho) que minimiza sem passar.
- **Corpo** `.response-body` em duas colunas (132px + 1fr no desktop; 78px + 1fr no celular; 64px +
  1fr no paisagem): arte da carta de Gust à esquerda com a meta (“Chaos · Spell · 1 Energy”); à
  direita a regra impressa de Gust, o rótulo “You can respond with” e a lista de respostas legais.
- **Lista de respostas** `.response-row`: botões de 52px (48px no celular, 44px no paisagem) com
  mini-arte 28px, nome “Defy”/“Flash”, linha “Reaction · resumo”, chip verde “Payable” e círculo de
  check. `aria-pressed` marca a selecionada, com contorno dourado de 2px e fundo
  `--color-primary-soft`. Clicar em Flash muda o primário para “Respond with Flash”; o foco inicial
  é a resposta selecionada (Defy), nunca Pass.
- **Rodapé** `.response-footer`: botão primário dourado `.response-primary` (44px, ícone raio,
  “Respond with Defy”); botão secundário `.response-pass` **transparente**, borda
  `--color-border-hover`, texto “Pass — let Gust resolve” (44px); abaixo, em desktop, o hint 10px
  “Gust resolves without a response.” Distância entre primário e Pass: 10px no desktop/celular,
  8px no paisagem.
- **Minimizado** `.response-reopen-bar`: faixa no fluxo logo abaixo do header (não é overlay e não
  cobre cartas) com o pill `.response-pill` “Respond to Gust · 0:18” (185×44) e o hint “Your
  Priority · Chain 1”. O painel da Chain mostra “Respond…” (238×44) em vez de “Resolve”; ambos
  reabrem o modal. O pill não tem Pass.
- **Estados**: `response` (janela com timer), `response-notimer` (“No timer”),
  `minimized`, `reconnect` (faixa “Reconnecting… Actions are paused…”, timer “Paused”, ações
  `disabled`), `no-response` (sem modal/pill; “No legal response.” no painel; botão atual
  “Resolve” 104×44), `own-action` (sem modal/pill; header “Waiting for Bia”; Chain “Controller:
  You”), `responded` (Defy entra na Chain, log registra) e `passed` (Gust resolve, fecha).

### Medidas observadas no mockup

- Desktop 1440×900: diálogo 620×392 em x=410 y=253.8 (delta central X = 0); primário 166×44;
  Pass 142×44; timer 62×28; 7 alvos visíveis no estado `response`, todos ≥ 44px.
- Celular 390×844: diálogo 374×323.8 em x=8 y=260.1 (delta 0); primário 181.5×44; Pass 160.5×44;
  8 alvos visíveis, todos ≥ 44px.
- Paisagem 844×390: diálogo 620×254.4 em x=112 y=67.8 (delta 0); primário 307.5×44; Pass 286.5×44;
  6 alvos visíveis, todos ≥ 44px.
- Fora do modal (`minimized`, `no-response`, `own-action`): 0 sobreposição entre pill/painel/
  ação/Spotlight e cartas/mão/battlefields/controles do header ou rail.

## Comportamento específico

- **Pass**: um clique no botão neutro “Pass — let Gust resolve” despacha `passPriority` e fecha o
  modal; o resultado está no próprio rótulo e no hint. Não é dourado, não é foco inicial, não tem
  atalho Enter que o acione.
- **Responder**: “Respond with Defy” (ou Flash, se selecionado) despacha o intent legal da carta
  escolhida. O modal fecha e o estado segue pelo engine (Defy entra na Chain; se houver escolha de
  alvo/modo, o `DecisionHost` existente aparece).
- **Minimizar**: “View board” ou Escape colapsam para o pill no fluxo; foco vai para o pill; ao
  reabrir, foco volta para a resposta selecionada. Minimizar nunca passa.
- **Timer/Sem Tempo**: chip mostra o deadline de `MatchClocks.actionDeadlineAt[seat]`; sem deadline
  mostra “No timer”; expiração é do servidor e fecha o modal pelo snapshot.
- **Reconnect**: mantém o diálogo com a faixa de reconexão e ações desabilitadas; timer “Paused”;
  ao voltar, re-deriva (fecha se a janela sumiu; mantém minimizado se já estava).
- **Undo (Practice)**: Ctrl+Z/Undo global continua ativo; no celular, minimizar libera o rail.
  Undo que remove a janela fecha o modal; Redo que a traz de volta abre de novo.
- **Spotlight #988 / PriorityNotice**: o modal é a camada de decisão; Spotlight continua atrás do
  scrim e reaparece intacto ao minimizar/fechar; live region do Spotlight é suprimida enquanto o
  diálogo está aberto; o `Resolve` antigo vira “Respond…”.

## Prós / contras

**Prós**: atende o pedido literalmente (modal central em todos os viewports); uma decisão de
layout; texto inequívoco (“Respond with Defy” vs “Pass — let Gust resolve”); um único primário
dourado; Pass impossível de confundir com Resolve; barato de implementar/testar; sem sobreposição
fora do modal; acessível (foco/teclado/AA/44px) e sem scroll nos três viewports.

**Contras / riscos**: o scrim cobre o tabuleiro enquanto aberto (mitigado por “View board”
reversível e pelo timeout do servidor); a lista é textual, menos “carta” que a Opção C; se o
jogador clicar rápido em “Pass” por engano, ainda é um clique único (a B cobre isso).

## Aceite específico

- Unit: `deriveResponseWindow` devolve respostas ordenadas por carta (Defy/Flash no mockup) com o
  intent legal canonical; muda o rótulo primário ao mudar a seleção; `responseWindowKey` estável;
  minimizado por chave; Pass nunca é o primeiro foco; “Respond…” substitui “Resolve” na janela.
- E2E: em 1440×900, 390×844 e 844×390 o diálogo abre centralizado (delta X = 0) só com resposta
  legal, com título/carta e lista corretos; Respond with Defy despacha e fecha; Pass único fecha;
  “View board”/Escape minimizam com foco no pill e reabertura foca Defy; sem scroll/overflow
  interno; alvos ≥ 44px; contraste AA dark/light; texto não cortado; reconnect/Undo/rematch/
  espectador conforme o contrato compartilhado.
- Visual: revisar screenshots (desktop/mobile/paisagem, dark/light, timer/no timer/minimized/
  reconnect/no-response/own-action) antes do merge da implementação.
