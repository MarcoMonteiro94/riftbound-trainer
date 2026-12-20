# #989 — Modal central para responder à ação do adversário (janela de resposta/Chain, ex.: Defy)

Proposta de craft (exploração de design). **Nenhuma mudança de produção foi feita neste PR**:
só documentos, mockups HTML estáticos, screenshots de revisão, ferramenta de captura e evidências
em texto dentro de `factory/proposals/response-modal/`.

- Galeria navegável: [`mockups/index.html`](./mockups/index.html)
- Opção A — Respond dialog (recomendada): [`mockups/option-a.html`](./mockups/option-a.html)
- Opção B — Resolve guard: [`mockups/option-b.html`](./mockups/option-b.html)
- Opção C — Card-first sheet: [`mockups/option-c.html`](./mockups/option-c.html)
- Detalhe por opção: [`options/option-a.md`](./options/option-a.md),
  [`options/option-b.md`](./options/option-b.md), [`options/option-c.md`](./options/option-c.md)
- Evidências de craft (audit + snapshots ARIA): [`evidence.md`](./evidence.md)
- Dados brutos: [`evidence/audit.json`](./evidence/audit.json),
  [`evidence/summary.json`](./evidence/summary.json)
- Screenshots (46 PNGs): [`screenshots/`](./screenshots/)

Dentro de um mockup, o botão **“Proposal demo”** troca estado, opção e tema claro/escuro. O botão
“View board” (ou Escape) minimiza sem passar; o pill “Respond to Gust” reabre; clicar numa resposta
legal muda o rótulo do botão primário (“Respond with Defy” → “Respond with Flash”); Pass demonstra
o fluxo de cada opção. Use `?capture=1` para esconder os controles de revisão.

## Recomendação curta

**Opção A — Respond dialog**, com dois complementos conservadores:

1. manter o **pill de reabertura** no fluxo (não overlay) quando a pessoa minimiza para ver o
   tabuleiro ou usar Undo — minimizar nunca passa; e
2. adotar a regra de foco/teclado da B sem o segundo clique: foco inicial na resposta legal
   selecionada (nunca em Pass), `aria-modal="true"`, Escape minimiza, nunca resolve.

A Opção A atende diretamente o pedido do Marco: modal no centro da tela quando o oponente age e o
viewer tem resposta legal; mostra a carta/ação do oponente, as respostas legais com custo
“Payable”, um botão primário dourado explícito **“Respond with Defy”** e um Pass claramente
secundário (**“Pass — let Gust resolve”**). O Resolve atual deixa de ser o clique default: enquanto
a janela de resposta existe, o botão antigo do painel/coluna vira **“Respond…”** (neutro, só
reabre o modal) e o único caminho para passar é dentro do modal, num botão neutro e com o
resultado escrito por extenso.

A Opção B (confirmação extra ao passar) é a mais segura contra clique por hábito, mas cobra um
clique a mais de toda pessoa que legitimamente quer passar. A Opção C (cartas grandes em tiles,
bottom sheet no celular retrato) é a mais “cartas como estrela” e a mais confortável para o polegar,
mas no celular deixa de ser um modal central e gasta mais altura no paisagem. O Marco escolhe;
minha recomendação é **A**.

## O problema hoje (código atual)

- `src/components/table/ChainPanel.tsx` (`useMainAction`, `passResolves`, `ChainAction`): com o
  oponente já tendo passado, o passe do viewer vira o botão primário **“Resolve”** no painel da
  Chain (e na coluna/ação). É um clique só, dourado, no lugar onde a pessoa está olhando — o mesmo
  gesto que encerra a janela sem jogar Defy.
- `src/app/online/slots/priority-notice.tsx` + `src/lib/sim/client/online/priority-state.ts`: o
  único sinal de prioridade/decisão é um painel textual com `aria-live="polite"` (“You have
  Priority … Respond, or Resolve the top item.”). Não existe superfície que liste as respostas
  legais nem destaque a mão elegível.
- `src/app/practice/match-table.module.css:568`: abaixo de 900px
  `.panel > .panelSection:not(.sheet)` é escondido — no celular e no paisagem o `PriorityNotice`
  nem aparece. O sinal fica no chip curto do header, na placa e no botão primário, exatamente o
  cenário em que se perde o momento do Defy.
- **#988 (Spotlight, em implementação)**: a Opção B do estudo #983/#987 troca o header por um chip
  de estado, adiciona bloco “Focus” no painel desktop, halo na placa ativa, luz no lado ativo e
  beacon na ação primária, além dos cues de som “Rift Motif”. O modal precisa **coexistir** com
  isso, não duplicar nem brigar: ver “Coexistência com Spotlight (#988) e PriorityNotice”.
- **#983 / #987 (sound-plan)**: 11 cues WebAudio sintetizados (`your-turn`, `your-priority`,
  `your-focus`, `your-decision`, `opponent-pass`, `opponent-play`, `chain-resolve`,
  `showdown-open`, `result-win`, `result-loss`, `rematch`), opt-in de haptics, unlock no primeiro
  gesto e `prefers-reduced-motion` só no visual.

## Design brief (do `DESIGN.md`)

- **Público**: jogadores de Riftbound de aprendendo a competitivo, no notebook e no celular com o
  mesmo peso; a dor veio de partidas online 2 humanos.
- **Voz**: UI em inglês com vocabulário oficial (Priority, Chain, Reaction, Action, Showdown,
  Focus, Might, Energy, Power). Textos curtos: “Respond to Bia's spell”, “You can respond with”,
  “Respond with Defy”, “Pass — let Gust resolve”.
- **Mood**: ferramenta limpa, cartas como estrela, toques temáticos só nos momentos fortes
  (Showdown/Contested/vitória). O modal de resposta é um momento forte — por isso o dourado é
  permitido, em **um** botão primário por ecrã.
- **Tokens**: “Rune gold” (`--color-primary` #d6a446 dark / #875a13 light) sobre petróleo escuro
  (#0f171c); dark padrão e light coerente; Archivo (display), Barlow (texto), JetBrains Mono
  (números/chips), tokens de domínio separados do acento.
- **Restrições**: toque ≥ 44px; WCAG AA; motion curto, pulável e que nunca bloqueia a jogada;
  `prefers-reduced-motion`; página nunca rola (mesa 100dvh); cartas/controles nunca cobertos por
  superfícies de status fora do modal; Vaadin/dark+light; “no modal in the way” do DESIGN.md.

### Tensão com o DESIGN.md (“no modal in the way”)

O `DESIGN.md` registra que decisões (combate, `DecisionHost`) ficam no painel/sheet, sem modal no
meio do caminho, porque não bloqueiam a leitura. Esta issue é um caso diferente: o Marco pediu
explicitamente um modal **para o momento de responder à ação do oponente**, porque o passe
acidental (Resolve) encerra a janela sem perceber. Proposta conservadora:

- o modal existe **só** quando há resposta legal a uma ação do oponente (janela rara e decisiva);
- nunca abre para Priority comum, turno, Focus sem ação, decisão pendente ou auto-pass;
- `DecisionHost` continua no painel/sheet como hoje; depois de “Respond with Defy”, o alvo/efeito
  que o engine pedir segue no Decision host existente;
- minimizar devolve o tabuleiro inteiro na hora (não prende a pessoa no modal) e reabrir é um
  clique.

Registrar essa exceção em `DESIGN.md` (decisões) quando a opção escolhida for implementada.

## As três opções

|                       | **A · Respond dialog** (recomendada)                                                                                                      | **B · Resolve guard**                                                                                                                                        | **C · Card-first sheet**                                                                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Superfície            | Modal central com scrim, largura 620px (374px no celular), em todos os viewports.                                                         | Mesma superfície da A.                                                                                                                                       | Sheet de 560px centrada no desktop/paisagem; **bottom sheet** de largura total no celular retrato (72dvh), com o tabuleiro visível acima.             |
| Como mostra respostas | Linhas de resposta (mini-arte, nome, timing, resumo, chip “Payable”, check); clicar seleciona; um botão dourado **“Respond with Defy”**.  | Igual à A.                                                                                                                                                   | Tiles grandes de carta (arte 5:7, nome, “Payable”, check); clicar seleciona; botão dourado **“Respond with Defy”**.                                   |
| Pass / Resolve        | Botão secundário neutro “Pass — let Gust resolve” + hint “Gust resolves without a response.” Foco inicial nunca nele.                     | Botão neutro “Pass…” abre um bloco de confirmação dentro do modal: “Let Gust resolve?” com **“Keep responding”** dourado e “Pass — let Gust resolve” neutro. | Igual à A: “Pass — let Gust resolve” neutro.                                                                                                          |
| Melhor para           | Resolver a dor com previsibilidade, clareza textual e menor esforço; desktop + celular + paisagem iguais.                                 | Quem tem medo de clique por hábito/músculo; o custo é um clique extra em todo passe legítimo.                                                                | “Cartas são a estrela”, toque no polegar no celular (bottom sheet) e leitura visual da mão elegível.                                                  |
| Prós                  | Uma decisão de layout só; textos inequívocos; um primário dourado; pass nunca default; fácil de testar/E2E; 0 sobreposição fora do modal. | Proteção máxima contra “Resolve” acidental; mantém o vocabulário e a superfície da A.                                                                        | Aproveita a arte das respostas em tamanho grande; bottom sheet fica perto do polegar; ótimo para reconhecer a carta.                                  |
| Contras / riscos      | Scrim cobre o tabuleiro enquanto aberto (minimizar resolve); lista textual é menos “carta” que a C.                                       | Mais um passo a cada passe; risco de fadiga/“só mais um clique”; mais estados e testes de foco; pode irritar quem joga rápido.                               | No celular não é modal central (é sheet); no paisagem tiles gastam mais altura; menos texto por resposta; scrim mais leve precisa garantir contraste. |
| Esforço               | Baixo–médio.                                                                                                                              | Médio (estado extra de confirmação + foco/voltar).                                                                                                           | Médio (responsive sheet + tiles + teclado/foco).                                                                                                      |
| Contraste (mockup)    | Dark mínimo **5.34:1**; light **4.51:1**.                                                                                                 | Dark **5.34:1**; light **4.51:1**.                                                                                                                           | Dark **5.82:1**; light **4.98:1**.                                                                                                                    |
| Altura do diálogo     | Desktop 392px; celular 324px; paisagem 254px (0 scroll interno).                                                                          | Desktop 392px / confirmação 372px; celular 324px; paisagem 254px.                                                                                            | Desktop 392px; celular 388px (bottom sheet 72dvh); paisagem 274px.                                                                                    |

### Opção A — Respond dialog (recomendada)

Screenshots: [`desktop response`](./screenshots/option-a/desktop-1440-response.png),
[`desktop light`](./screenshots/option-a/desktop-1440-response-light.png),
[`desktop no timer`](./screenshots/option-a/desktop-1440-response-notimer.png),
[`desktop minimized`](./screenshots/option-a/desktop-1440-minimized.png),
[`desktop reconnect`](./screenshots/option-a/desktop-1440-reconnect.png),
[`desktop no response`](./screenshots/option-a/desktop-1440-no-response.png),
[`mobile response`](./screenshots/option-a/mobile-390-response.png),
[`landscape response`](./screenshots/option-a/landscape-844-response.png).

Anatomia: cabeçalho com kicker dourado “Respond to Bia's spell”, título “Gust”, sub “Chaos · Spell
· 1 Energy · Bia has the Chain”, chip de timer (`0:18` ou “No timer”; “Paused” no reconnect) e
botão “View board” (44px). Corpo em duas colunas: arte da carta do oponente + meta à esquerda;
regras impressas de Gust, rótulo “You can respond with” e linhas de resposta à direita (Defy e
Flash, ambos “Payable”). Rodapé: primário dourado “Respond with Defy” e secundário neutro
“Pass — let Gust resolve” com hint “Gust resolves without a response.” (10px de separação).
Fundo fica `inert` + `aria-hidden` enquanto o modal está aberto.

Mais detalhes e aceite: [`options/option-a.md`](./options/option-a.md).

### Opção B — Resolve guard

Screenshots: [`desktop response`](./screenshots/option-b/desktop-1440-response.png),
[`desktop pass confirm`](./screenshots/option-b/desktop-1440-pass-confirm.png),
[`mobile response`](./screenshots/option-b/mobile-390-response.png),
[`landscape response`](./screenshots/option-b/landscape-844-response.png).

Mesmo modal e mesma lista da A, mas o botão de passe é “Pass…” (neutro). Clicar abre, dentro do
modal, o bloco “Let Gust resolve?” — “No response will be played. Gust resolves and your Defy
stays in your hand.” — com **“Keep responding”** como primário dourado (foco inicial) e
“Pass — let Gust resolve” como secundário neutro. Escape nessa confirmação volta para a lista de
respostas, não minimiza nem passa. Só o segundo clique explícito (“Pass — let Gust resolve”)
encerra a janela.

Mais detalhes: [`options/option-b.md`](./options/option-b.md).

### Opção C — Card-first sheet

Screenshots: [`desktop response`](./screenshots/option-c/desktop-1440-response.png),
[`mobile response`](./screenshots/option-c/mobile-390-response.png),
[`mobile minimized`](./screenshots/option-c/mobile-390-minimized.png),
[`landscape response`](./screenshots/option-c/landscape-844-response.png).

As respostas legais viram tiles de carta grandes (arte 5:7, nome, “Payable”, check dourado no
canto); clicar no tile seleciona e o rodapé dourado diz “Respond with Defy”. No desktop e no
paisagem o sheet fica centralizado (560px) com scrim mais leve; no celular retrato ele vira um
**bottom sheet** de largura total (72dvh) com o tabuleiro visível acima e os botões na zona do
polegar. Pass continua neutro e por extenso.

Mais detalhes: [`options/option-c.md`](./options/option-c.md).

## Contrato de comportamento (compartilhado pelas 3 opções)

### Quando abre (derivação pura, sem relógio/React)

A janela é derivada só da **view projetada do próprio assento** e dos **`legalIntents` do próprio
assento** (a mesma fonte que `derivePriorityState` usa), nunca da view do oponente:

```
deriveResponseWindow({ seat, view, legalIntents }):
  null se view.status.kind !== "playing"
  null se view.pendingDecision !== null
  null se view.chain.items.length === 0
  null se view.chain.priority !== seat
  top = view.chain.items[last]
  null se top.controller === seat            // sua própria ação: não é responder ao oponente
  responses = legalIntents do seat do tipo playCard | hide | activateAbility
              (o engine já filtrou timing Reaction/Action, alvos e pagamento; nunca re-derivar regra na UI)
  null se responses.length === 0             // sem resposta legal: nenhum modal, nenhum pill
  senão: { key, topItemId, topLabel, topDefinition, responses por cardId, ... }
```

- **Só com resposta legal/jogável**: Defy só aparece se o engine o devolver como `playCard` legal
  (custo ≤ 4 e ≤ 1 Power, pagável, alvo legal). Defy na mão contra Firestorm (custo 6) não gera
  `playCard` legal → sem modal; o estado `no-response` mostra o fluxo atual de Resolve intacto.
- **Alvos/pagamento**: o modal lista a carta elegível uma vez, com custo “Payable” vindo do intent
  legal (canonical payment do engine). Ao clicar “Respond with Defy”, despacha o intent legal
  selecionado pelo caminho normal de dispatch; se o engine abrir `chooseMode`/alvo depois, quem
  responde é o `DecisionHost` existente.
- **Turno seu vs do oponente**: se o topo da Chain é seu (você jogou algo e o oponente tem
  Priority), não há modal — estado `own-action` “Waiting for Bia”. Se o oponente responde à sua
  ação, o topo passa a ser dele e o modal abre para você quando a Priority volta e você tem
  resposta legal.
- **Showdown/Focus além da Chain**: nesta proposta o modal cobre **itens na Chain**. Um Showdown
  com item de oponente na Chain já é coberto pela mesma regra; um Showdown sem itens (passar Focus)
  continua com Spotlight/PriorityNotice e botão “Pass Focus”, sem modal (não há carta de ação do
  oponente para mostrar). Abrir modal no Focus vazio fica fora de escopo / pergunta em aberto para
  uma entrega separada.
- **Sem auto-pass escondido**: o modal não altera o engine. Quando não há resposta legal, não abre
  e o fluxo atual (Pass/Resolve) continua. Se o produto quiser auto-pass real sem interrupção,
  isso é mudança de comportamento do engine/servidor (fora deste PR e desta issue).
- **Decisão pendente**: se `pendingDecision` existe, o `DecisionHost`/sheet já é o dono da
  interação; o modal desce/espera e volta a derivar quando a decisão é respondida.

### Quando some / minimizar / anti-fadiga

- **Responder**: o intent escolhido é despachado; o novo snapshot remove a resposta legal antiga
  (novo topo Defy seu) → `deriveResponseWindow` devolve `null` → modal fecha.
- **Pass**: despacha `passPriority` (o mesmo intent de Resolve); o snapshot resolve/avança →
  modal fecha. O rótulo nunca é só “Resolve”; o resultado é escrito (“Pass — let Gust resolve”).
- **Minimizar**: “View board” ou Escape colapsam o modal para um pill no fluxo (“Respond to
  Gust · 0:18”), que **não** tem botão de Pass. O pill reabre o modal; o “Respond…” do painel da
  Chain também reabre. O `Resolve` antigo não fica disponível como clique default enquanto a janela
  existir. O foco volta ao pill e, ao reabrir, para a resposta selecionada.
- **Anti-fadiga / não repetir**: a janela tem uma chave estável (`topItemId` + assento + prioridade
  - conjunto de respostas legais). Minimizar guarda essa chave em memória de sessão; reconnect,
    resync ou re-render com a mesma janela não reabrem o modal que a pessoa minimizou nem
    re-anunciam o cue. Nova ação do oponente = novo item na Chain = nova chave = abre de novo. Um
    snapshot inicial de mount/reconnect com a mesma janela nunca abre sozinho se já tinha sido
    minimizado; pass automático/sem resposta nunca abre.
- **Scrim**: clicar no fundo escuro não faz nada (não minimiza nem passa). Não há clique fácil fora
  do modal que encerre a janela.

### Timer e “Sem Tempo”

- Com timer online: o chip do modal mostra o deadline de ação do próprio assento
  (`MatchClocks.actionDeadlineAt[seat]`), contado como `formatClock` já faz nas placas. O relógio é
  do servidor; o cliente não resolve/expira nada localmente. Se o servidor aplicar o timeout
  (`chooseTimeoutIntent` = pass legal), o snapshot novo remove a janela e o modal fecha.
- **Sem Tempo** (prática/offline ou sala sem deadline): quando não há `actionDeadlineAt[seat]`, o
  chip mostra **“No timer”** discreto (sem relógio falso nem countdown); o resto do modal é igual.
  O estado de mockup `response-notimer` cobre isso.
- O timer não muda o foco inicial nem o botão primário; passar continua exigindo o botão neutro
  (e, na B, confirmação).

### Reconnect, resume, rematch e Undo (Practice)

- **Reconnect**: a view pode ficar stale e os intents aguardam. O modal permanece aberto com a
  faixa `role="status"` “Reconnecting… Actions are paused until the table reconnects.”; timer fica
  “Paused”; “Respond with …” e Pass ficam `disabled` (e sem hover). “View board” continua
  disponível. Ao receber o snapshot novo: se a janela ainda é legal e não foi minimizada, o modal
  fica/volta com o timer atual; se a janela sumiu (timeout, undo, oponente agiu de novo), fecha; se
  foi minimizada e a mesma janela continua, permanece minimizada. Nenhum modal é aberto por
  reconexão em estado sem resposta.
- **Rematch / partida encerrada**: `status.kind === "finished"` → derivação devolve `null`; modal e
  pill somem e o overlay de resultado existente assume.
- **Undo (Practice, #980)**: o modal é só projeção do estado; não guarda intents nem estado de
  jogo. Ctrl+Z/Undo global continua funcionando com o modal aberto (o handler global de teclado
  continua ativo); no celular, minimizar libera o rail com Undo. Se o Undo remover a ação do
  oponente, a janela some e o modal fecha; se Redo/Undo voltar a uma janela legal, ela é derivada de
  novo (chave nova) e abre. Nunca aplica Pass/Resolve por stale state.

### Espectador, privacidade e “não esconder informação nova”

- **Espectador não recebe modal nem pill**: a tela de espectador não tem assento com controles nem
  `legalIntents` (o núcleo online já projeta `legal: []`); o componente do modal só é montado na
  mesa do assento, nunca em `spectator-table.tsx`. O espectador continua vendo a mesa somente
  leitura e o visual de foco/agente quando #988 existir.
- **Privacidade**: o modal usa apenas o que a projeção do assento já vê — a carta do topo da Chain
  (pública), seu texto/custo do catálogo, quem controla, alvos já públicos e a **sua** mão via
  `legalIntents`. Nunca lê mão/baralho do oponente, nunca mostra carta oculta; para item oculto usa
  o mesmo rótulo/ocultação que o `ChainPanel` já usa. Se o engine esconder o topo, o modal não
  revela origem.
- **Mão destacada**: atrás do scrim, as cartas da sua mão que são resposta legal ganham o outline
  teal/playable existente (e as não elegíveis ficam dessaturadas) — na C elas também viram tiles
  no modal. Isso ajuda quem estava olhando a mão, sem duplicar o texto das regras.

### Coexistência com Spotlight (#988) e PriorityNotice

- **#988 Spotlight continua sendo o estado ambiente**: chip de estado no header, bloco “Focus” no
  painel, halo na placa, luz no lado ativo, beacon na ação primária e cues “Rift Motif” seguem
  valendo para ouro, prioridade, foco, decisão, espera, resultado. O modal é uma camada de
  decisão **acima** desse palco, não um segundo indicador concorrente:
  - com o modal aberto, o fundo fica `inert`/`aria-hidden`; a região `aria-live` do Spotlight é
    suprimida para não anunciar duas vezes (o `role="dialog"` anuncia título, regra, timer e
    ações); visualmente o Spotlight continua atrás do scrim e reaparece intacto ao minimizar/fechar;
  - com o modal minimizado, o Spotlight permanece visível e o pill fica no fluxo logo abaixo do
    header, acima do campo, sem cobrir chip/placa/cartas; o pill é a única superfície nova e diz
    “Respond to Gust”;
  - #988 não deve transformar o beacon dourado da ação primária em “Resolve” durante a janela:
    quando `deriveResponseWindow` não é null, a ação do painel/coluna vira “Respond…” (neutro) e o
    primário dourado é o “Respond with …” do modal. Assim o beacon/Spotlight apontam para o lugar
    certo.
- **PriorityNotice**: continua como texto informativo de prioridade/foco (útil no desktop e como
  fallback quando não há resposta), mas durante a janela de resposta não é o CTA: o hint passa a
  “Respond to Gust or Pass.” e, com o modal aberto, sua live region não duplica o anúncio. No
  celular/paisagem ele continua escondido como hoje — o modal e o pill são a garantia que faltava.
- **Cues (#983/#988)**: o modal entrada usa o cue de Priority já existente (`your-priority`) ou um
  cue dedicado `response-window` no vocabulário Rift Motif (2 notas curtas glass/pluck), **um por
  janela** (chave estável, sem spam); não toca de novo em resize/re-render/reconnect minimizado, e
  nunca substitui o visual. Haptics opt-in usa o mesmo padrão quando existir. `prefers-reduced-motion`
  desliga a animação de entrada do diálogo/scrim; estados, foco e contraste continuam. O diálogo de
  settings de som de #988 não muda e não ganha novo controle obrigatório.
- **Sound e “testar sem ouvir”**: a derivação da janela é pura (teste unitário); o gatilho de cue
  pode expor `data-last-cue` como no #987. O modal não depende de som.

### Acessibilidade, teclado e layout

- `role="dialog"` + `aria-modal="true"` + `aria-labelledby` (título “Gust”) + `aria-describedby`
  (regras de Gust / texto da confirmação). Fundo `inert` e `aria-hidden="true"` enquanto aberto.
- **Foco inicial**: na resposta legal selecionada (Defy) ou, na confirmação da B, em “Keep
  responding”. **Nunca** em Pass/Resolve. Tab preso dentro do diálogo (cycle para o primeiro/último);
  Escape minimiza (na B, dentro da confirmação, volta para as respostas); ao minimizar, foco vai
  para o pill; ao reabrir, volta para a resposta selecionada.
- **Alvos ≥ 44px**: botões, linhas de resposta, tiles, pill e “View board” medidos em todos os
  viewports (mínimo 44×44). Cabeçalhos/linhas podem ser só texto; nada clickable abaixo de 44.
- **Contraste AA**: tokens existentes; dark e light testados no audit (mínimo 5.34:1 dark,
  4.51:1 light nas opções A/B; C 5.82/4.98). Texto nunca depende só de cor: ícone + rótulo
  (“Pass — let Gust resolve”), chip “Payable” com texto, outline de seleção + `aria-pressed` + check.
- **Sem scroll/overflow**: página `100dvh` sem scroll; diálogo dentro do viewport com 0 overflow
  interno nos três viewports (desktop 1440×900, mobile 390×844, paisagem 844×390); texto não
  cortado nem fora do container; botões do modal não se sobrepõem (gap ≥ 8px). No celular retrato,
  o sheet da C ocupa 72dvh e deixa o campo visível acima.
- **Dark + light**: tokens de `src/app/tokens.css`; ambos os temas com contraste AA e sem overflow.
- **Paisagem**: layout compacto (carta 64px, regras/linhas em 44px), diálogo 254–274px de altura,
  cabeçalho/timer/rodapé visíveis sem scroll.
- **Toque acidental**: scrim não fecha; Pass é secundário neutro e com resultado explícito; B exige
  confirmação; minimizar é seguro e reversível; o auto-foco nunca está em Pass.

## Evidência e revisão de craft (texto, sem abrir imagens)

Conforme a restrição do ambiente, **nenhum PNG foi aberto/lido** nesta tarefa. O script
[`tools/capture.mjs`](./tools/capture.mjs) gera **46 screenshots**, **46 snapshots ARIA** e audita
**46 páginas** (`evidence/audit.json`, `evidence/summary.json`):

- **0 problemas**: sem scroll de página, 0 alvos < 44px, 0 texto cortado/fora do limite, 0
  overflow interno do diálogo, 0 sobreposição de botões, 0 sobreposição de superfícies novas com
  cartas/controles fora do modal (estados minimized/no-response/own-action), 0 erros de página.
- **Centralização**: delta X = 0 em A/B em 1440/390/844; C delta 0 no desktop/paisagem e bottom
  sheet intencional (y=455.7, altura 388.3, 390×844) no celular.
- **Pass ≠ primário**: em todas as opções/estados o Pass tem `background-color: rgba(0,0,0,0)`
  (secundário), rótulo começa com “Pass” e nunca é “Resolve”; distância do primário ≥ 8px; foco
  inicial na opção Defy (ou “Keep responding” na confirmação da B).
- **Interações reais**: selecionar Flash muda o primário para “Respond with Flash”; foco preso no
  diálogo em 12 Tabs; scrim não passa; “View board”/Escape minimizam com foco no pill; pill reabre
  focando Defy; “Respond with Defy” → estado respondido com Defy na Chain e log; Pass direto (A/C)
  ou confirmação + “Pass anyway” (B); reconnect desabilita ações e pausa timer; sem timer mostra “No
  timer”; no-response e own-action não abrem modal/pill.
- **Reduced motion**: `animationName: none` e `transitionDuration: 0s` para diálogo e camada nas
  3 opções.
- **Light theme**: 0 falhas de contraste e 0 overflow nas 3 opções.

Detalhes completos, matriz, tabela de interações e limitações: [`evidence.md`](./evidence.md).

## Aceite e testes (compartilhados; específicos por opção em `options/option-*.md`)

### Unit (Vitest, camada `client/online` pura)

- `deriveResponseWindow({ seat, view, legalIntents })`:
  - abre só com `status="playing"`, `pendingDecision=null`, Chain com item de controlador ≠ seat,
    `priority === seat` e ≥ 1 intent de resposta (`playCard`/`hide`/`activateAbility`) do assento;
  - não abre com Chain vazia, sua própria ação no topo, sem intents além de `passPriority`/`concede`,
    com `status="finished"`, com `pendingDecision` ou em Showdown vazio;
  - nunca lê intents do outro assento; devolve respostas agrupadas por carta com o intent legal e o
    custo canonical do engine (sem recalcular custo/regra);
  - para Defy: contra Gust (custo ≤ 4 e ≤ 1 Power, pagável) → elegível; contra Firestorm (custo 6)
    ou sem pagamento → sem resposta legal;
  - `responseWindowKey` estável por item do topo + assento + prioridade + conjunto de respostas.
- Anti-fadiga: minimizar guarda a chave; mesmo snapshot/reconnect mantém minimizado; nova ação
  (novo item) reabre; janela que sumiu limpa a chave; nunca autopassa.
- Timer: com `actionDeadlineAt[seat]` formata mm:ss; sem deadline → “No timer”; reconnect pausa;
  o componente não chama relógio/`setTimeout` para resolver (expiração é do servidor).
- Componente (jsdom): `role="dialog"`, `aria-modal`, `aria-labelledby/describedby`, fundo
  `inert`/`aria-hidden`, foco inicial na resposta/“Keep responding” (nunca Pass), Tab preso, Escape
  minimiza (e na B volta da confirmação), foco no pill/reabertura, botões 44px/classes, Pass não é
  primário, `Respond with <carta>` muda ao selecionar, reconnect desabilita ações, finished fecha,
  `prefers-reduced-motion` remove animação.
- Coexistência: com janela ativa a ação antiga não é “Resolve” (vira “Respond…”); `PriorityNotice`
  não duplica live region com modal aberto; `derivePriorityState` continua igual fora da janela;
  cue dispara 1× por chave (sem repetir em re-render/reconnect minimizado).

### E2E (Playwright, fluxo real de jogo, sem estado injetado)

- Fluxo online 2 contextos (`tests/e2e/online/`), decks/seed fixos que garantam uma Reaction pagável
  (ex. Defy) na mão do viewer e uma ação do oponente na Chain; abrir a janela nas 3 larguras
  (1440×900, 390×844, 844×390):
  - modal aparece exatamente quando há resposta legal: título/carta do oponente, respostas
    elegíveis, “Respond with Defy” dourado e Pass neutro (nunca “Resolve” default);
  - responder com Defy a partir do modal despacha o intent real, coloca Defy na Chain e fecha o
    modal; a mão/energia pagam como o engine mandar (seguir para o Decision host se houver alvo);
  - passar pelo modal (na B, exigindo a confirmação) encerra a janela e avança conforme o engine;
  - sem resposta legal (ex. oponente jogou feitiço caro/não pagável): nenhum modal nem pill, e o
    fluxo anterior de Resolve continua; auto-pass/sem interrupção sem modal;
  - no seu turno/ação sua: sem modal; quando o oponente responde à sua ação, o modal só abre se
    você tiver resposta legal ao item dele;
  - Showdown/Focus: sem modal para Focus vazio; comportamento de Chain do Showdown coberto;
  - timer: chip conta com deadline real; sem timer (subir servidor/fixture sem deadline ou prática)
    mostra “No timer”; timeout do servidor fecha a janela sem o cliente decidir;
  - reconnect: banner/pill coerente; ações pausadas; ao voltar, fecha se a janela sumiu, mantém
    minimizado se já estava, nunca abre em estado sem resposta; sem scroll/overlap;
  - Practice Undo/Redo (#980): Undo remove a ação e fecha o modal; Redo/volta reabre; Ctrl+Z não
    deixa modal stale; rematch/finished fecha;
  - espectador: nenhum `role="dialog"` de resposta, nenhum pill, sem vazamento de mão/oculta;
  - acessibilidade: foco inicial na resposta (nunca Pass), Tab preso, Escape minimiza sem passar,
    foco no pill/reabertura, `aria-modal`, fundo inerte, `prefers-reduced-motion` sem animação
    mantendo estado, 0 scroll, 0 alvo <44px, contraste AA dark/light, texto não cortado;
  - Spotlight #988: chip/hero/halo/beacon continuam corretos nos estados de espera/own-action;
    com modal aberto não há anúncio duplicado; ao minimizar/fechar o Spotlight volta a comandar;
    o primário durante a janela é o do modal, não o Resolve antigo.
- E2E de prática/bot (se aplicável na entrega): mesmo fluxo no `/practice` contra bot com deck/seed
  fixos, garantindo que só aparece quando é a vez/decisão do viewer e nunca pede ação do bot.

### Craft checks antes do merge da implementação

- Renderizar as telas afetadas em desktop 1440×900, mobile 390×844 e paisagem 844×390 com
  `getComputedStyle`/boundingBox/ariaSnapshot (sem depender de abrir imagens no agente), rodar
  `craft-critique`, e deixar a garantia final para CI/E2E + revisão humana dos screenshots.

## Plano de implementação (fora deste PR; só depois da escolha do Marco)

1. **Puro**: novo `src/lib/sim/client/online/response-window.ts` (sem React/DOM/clock) com
   `deriveResponseWindow`, `responseWindowKey`, agrupamento de respostas legais e helpers de
   rótulo em inglês; testes unitários cobrindo todos os critérios. Atualizar `docs/CODEMAP.md`.
2. **Superfície**: componente `ResponseModal` (Opção A recomendada) com `<dialog>` nativo ou
   portal equivalente, foco preso/Escape/minimizar, scrim não interativo, `inert` no fundo, slot
   próprio na mesa online e integração no `/practice` (se aprovado para prática/bot). Minimized
   store em memória por chave de janela (sem persistir em storage). Encaixe via slots existentes
   (`online-room-slots.tsx`/`MatchTable`), preservando `PriorityNotice` como fallback informativo.
3. **Regra de ação**: em `useMainAction`/`ChainAction`, quando `deriveResponseWindow` não é null,
   não renderizar o botão dourado “Resolve”; renderizar “Respond…” neutro que abre o modal (e o
   pill quando minimizado). Responder despacha o intent legal escolhido; Pass despacha
   `passPriority`. Nada muda no engine/regras.
4. **Cues/acessibilidade**: integrar com o provider de cues de #988 (um cue `your-priority` ou
   `response-window` por chave, sem duplicar live region do Spotlight; `prefers-reduced-motion`).
   Garantir foco/teclado/44px/AA dark+light nos três viewports; atualizar `DESIGN.md` (decisão de
   exceção do modal).
5. **Testes**: unit + E2E real-play online (2 contextos + espectador), prática/bot se incluído,
   reconnect/timeout/Undo/rematch/spotlight, craft checks; CI verde e revisão humana dos PNGs.

## Perguntas para o Marco

1. **Opção**: A (Respond dialog, recomendada), B (Resolve guard com confirmação extra) ou C
   (Card-first sheet com bottom sheet no celular)? A recomendação é A + pill de reabertura/foco
   seguro (já incluídos).
2. **Confirmação de Pass**: aceita o Pass único da A (neutro, com resultado por extenso, foco
   inicial nunca nele) ou quer a trava extra da B para todas as janelas?
3. **Som (#988)**: reutilizar `your-priority` uma vez por janela ou adicionar um cue dedicado
   `response-window` no vocabulário Rift Motif? A recomendação é um cue curto por janela, sem som
   obrigatório para notar (o modal é a garantia).
4. **Escopo de telas**: só online 2 humanos na primeira entrega (recomendado, como #988) ou aplicar
   também no `/practice` contra bot já na primeira? A lógica pura já serve os dois.
5. **Showdown sem Chain**: manter sem modal (Focus continua no Spotlight/PriorityNotice) e só
   considerar um modal de Focus numa entrega futura, se o Marco sentir a mesma dor?

## Fora de escopo / o que ficou de fora

- **Nenhum arquivo de produção foi alterado**: as mudanças deste PR são apenas docs, mockups HTML,
  screenshots, ferramenta de captura e evidências em `factory/proposals/response-modal/`.
- Não implementei a Opção B de Spotlight (#988) nem o som/cues (#983) — só defini a coexistência.
- Não mexi no engine, regras, auto-pass, timeout do servidor ou `DecisionHost`.
- Não há modal para Showdown sem Chain (Focus vazio), para decisões comuns, para o turno normal,
  para o seu próprio item no topo da Chain, para espectador ou em pass automático.
- Não implementei persistência de “minimizado” em storage (só memória de sessão por chave de
  janela); não adicionei novos assets de arte/áudio; não criei teste E2E de produção porque a
  implementação não está neste PR.

## Arquivos

```
factory/proposals/response-modal/
├── README.md
├── evidence.md
├── options/
│   ├── option-a.md
│   ├── option-b.md
│   └── option-c.md
├── mockups/
│   ├── index.html, option-a.html, option-b.html, option-c.html
│   ├── mockup.css
│   └── board.js
├── screenshots/
│   ├── option-a/ (15 PNGs)
│   ├── option-b/ (16 PNGs; inclui pass-confirm)
│   └── option-c/ (15 PNGs)
├── evidence/
│   ├── audit.json, summary.json
│   └── aria/ (46 snapshots de acessibilidade)
└── tools/
    └── capture.mjs (gera screenshots + audit; rodar: node factory/proposals/response-modal/tools/capture.mjs)
```
